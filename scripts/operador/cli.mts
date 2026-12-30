// Herramienta de operador: publicar, revertir y revisar el estado de un comercio en staging.
//
//   node scripts/operador/cli.mts <orden> --comercio <id> [opciones] [--aplicar]
//
//   importar      --tipo sitio|catalogo|medios --archivo <json>
//   alta          --config <json> --revision <hash> --catalogo <hash> --medios <hash> [--motivo <texto>]
//   publicar      [--revision <hash>] [--catalogo <hash>] [--medios <hash>] --motivo <texto>
//   revertir      [--a <hash>] --motivo <texto>
//   configurar    --config <json> --motivo <texto>
//   cambiar-base  --base <id> --motivo <texto>
//   listar | auditoria | verificar
//
// Las órdenes que escriben simulan por omisión: sin --aplicar muestran qué cambiaría y no escriben nada. Exigen además
// --por <alias> (o NOVUSITIOS_OPERADOR). El motivo no lleva datos personales.
//
// Códigos de salida: 0 bien, 1 rechazado, 2 uso incorrecto.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  applyChange,
  AUDIT_COLLECTION,
  AuditDoc,
  contentDatabaseId,
  createContent,
  isContentDatabaseOf,
  MAX_CONTENT_BYTES,
  planChange,
  PointerDoc,
  POINTERS_COLLECTION,
  shapeProblem,
  type Change,
  type ContentKind,
  type Deps,
  type Plan,
  type SnapshotDoc,
} from "../../paquetes/almacen/src/index.ts";
import { canonicalJson, TENANT_ID_REGEX, type TenantConfig } from "../../paquetes/esquema/src/index.ts";
import { hashJson, sha256Hex } from "../../paquetes/esquema/src/hash.ts";
import { connect, describeError, EXIT_OK, EXIT_REJECTED, operatorId, preflight, redact, UsageError, type Environment } from "./comun.mts";

const KINDS: Readonly<Record<string, ContentKind>> = { sitio: "revisiones", catalogo: "catalogos", medios: "medios" };

/** Opciones con valor de cada orden, además de `--comercio`; las que escriben admiten `--por` y `--aplicar`. */
const ORDERS = {
  importar: { writes: true, options: ["tipo", "archivo"] },
  alta: { writes: true, options: ["config", "revision", "catalogo", "medios", "motivo"] },
  publicar: { writes: true, options: ["revision", "catalogo", "medios", "motivo"] },
  revertir: { writes: true, options: ["a", "motivo"] },
  configurar: { writes: true, options: ["config", "motivo"] },
  "cambiar-base": { writes: true, options: ["base", "motivo"] },
  listar: { writes: false, options: [] },
  auditoria: { writes: false, options: [] },
  verificar: { writes: false, options: [] },
} as const satisfies Record<string, { writes: boolean; options: readonly string[] }>;

type Order = keyof typeof ORDERS;
type Values = Record<string, string | undefined>;
export type Command = { order: Order; tenantId: string; values: Values; apply: boolean; by: string | null };

const EMAIL_SHAPE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

export const USAGE = `Uso: node scripts/operador/cli.mts <${Object.keys(ORDERS).join("|")}> --comercio <id> [opciones] [--aplicar]`;

export function parseCommand(argv: readonly string[], environment: Environment = {}): Command {
  const [order, ...rest] = argv;
  if (order === undefined || !Object.hasOwn(ORDERS, order)) throw new UsageError(USAGE);
  const spec = ORDERS[order as Order];
  const names: string[] = ["comercio", ...spec.options, ...(spec.writes ? ["por"] : [])];
  const options = Object.fromEntries(names.map((name) => [name, { type: "string" as const }]));
  let values: Record<string, unknown>;
  try {
    ({ values } = parseArgs({ args: rest, options: { ...options, ...(spec.writes ? { aplicar: { type: "boolean" as const } } : {}) }, strict: true }));
  } catch {
    // El mensaje de `parseArgs` puede repetir lo escrito.
    throw new UsageError(`Opciones no válidas para «${order}». ${USAGE}`);
  }
  const { aplicar, ...strings } = values as Values & { aplicar?: boolean };
  const tenantId = strings.comercio;
  if (tenantId === undefined || !TENANT_ID_REGEX.test(tenantId)) throw new UsageError("Indique un comercio válido con --comercio <id>");
  if (strings.motivo !== undefined && EMAIL_SHAPE.test(strings.motivo)) {
    throw new UsageError("El motivo parece contener un correo: se guarda en la auditoría y no lleva datos personales");
  }
  return {
    order: order as Order,
    tenantId,
    values: strings,
    apply: aplicar === true,
    by: spec.writes ? operatorId(strings.por ?? environment.NOVUSITIOS_OPERADOR) : null,
  };
}

function required(values: Values, name: string): string {
  const value = values[name];
  if (value === undefined || value === "") throw new UsageError(`Falta --${name}`);
  return value;
}

function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Sin detalle: el mensaje de `JSON.parse` puede citar un fragmento del contenido.
    throw new UsageError("No se pudo leer el archivo como JSON");
  }
}

type Out = (line: string) => void;

/** Base vigente del comercio (puede ser una restaurada) o, sin puntero, la suya. */
async function currentBase(deps: Deps, tenantId: string): Promise<string> {
  const snapshot = await deps.publication.collection(POINTERS_COLLECTION).doc(tenantId).get();
  const base: unknown = snapshot.data()?.base;
  return typeof base === "string" && isContentDatabaseOf(tenantId, base) ? base : contentDatabaseId(tenantId);
}

async function importContent(deps: Deps, { tenantId, values, apply, by }: Command, out: Out): Promise<number> {
  const type = required(values, "tipo");
  if (!Object.hasOwn(KINDS, type)) throw new UsageError("--tipo admite sitio, catalogo o medios");
  const kind = KINDS[type]!;
  const value = readJsonFile(required(values, "archivo"));
  const problem = shapeProblem(kind, value);
  if (problem !== null) {
    out(`Rechazado: ${redact(problem)}`);
    return EXIT_REJECTED;
  }
  const bytes = Buffer.byteLength(canonicalJson(value, { allowNull: true }), "utf8");
  if (bytes > MAX_CONTENT_BYTES) {
    out(`Rechazado: el contenido supera ${MAX_CONTENT_BYTES} bytes`);
    return EXIT_REJECTED;
  }
  const hash = hashJson(value);
  const base = await currentBase(deps, tenantId);
  if (!apply) {
    const exists = (await deps.content(base).collection(kind).doc(hash).get()).exists;
    out(`Simulación: ${exists ? "ya existe" : "se crearía"} ${base}/${kind}/${hash} (${bytes} bytes). No se escribió nada.`);
    return EXIT_OK;
  }
  const { created } = await createContent(deps.content(base), kind, {
    tenantId,
    value,
    createdBy: by!,
    note: "importado con la herramienta de operador",
  });
  out(`${created ? "Creado" : "Ya existía"} ${base}/${kind}/${hash} (${bytes} bytes)`);
  return EXIT_OK;
}

export function changeOf({ order, tenantId, values, by }: Command): Change {
  const reason = order === "alta" ? (values.motivo ?? "Alta del comercio") : required(values, "motivo");
  const change: Change = { action: order as Change["action"], tenantId, by: by!, reason };
  if (order === "alta" || order === "configurar") change.config = readJsonFile(required(values, "config")) as TenantConfig;
  if (order === "alta") {
    for (const field of ["revision", "catalogo", "medios"] as const) change[field] = required(values, field);
  }
  if (order === "publicar") {
    for (const field of ["revision", "catalogo", "medios"] as const) if (values[field] !== undefined) change[field] = values[field];
    if (change.revision === undefined && change.catalogo === undefined && change.medios === undefined) {
      throw new UsageError("«publicar» exige --revision, --catalogo o --medios");
    }
  }
  if (order === "revertir" && values.a !== undefined) change.revision = values.a;
  if (order === "cambiar-base") change.base = required(values, "base");
  return change;
}

const FIELDS = ["base", "config", "revision", "catalogo", "medios"] as const;

/** La configuración se muestra por su hash, como en la versión publicada. */
const shown = (snapshot: SnapshotDoc | null, field: (typeof FIELDS)[number]): string =>
  snapshot === null ? "(nada)" : field === "config" ? sha256Hex(snapshot.config) : snapshot[field];

export function describePlan(plan: Plan): string[] {
  const lines = [`Comercio ${plan.tenantId}: ${plan.action}, movimiento ${plan.numero}`];
  for (const field of FIELDS) {
    const from = shown(plan.from, field);
    const to = shown(plan.to, field);
    lines.push(from === to ? `  ${field}: ${to} (sin cambios)` : `  ${field}: ${from} -> ${to}`);
  }
  lines.push(`  versión: ${plan.version}`);
  return lines;
}

async function move(deps: Deps, command: Command, out: Out): Promise<number> {
  const plan = await planChange(deps, changeOf(command));
  describePlan(plan).forEach(out);
  if (!command.apply) {
    out("Simulación: no se escribió nada (use --aplicar).");
    return EXIT_OK;
  }
  await applyChange(deps, plan);
  out(`Aplicado: movimiento ${plan.numero}.`);
  return EXIT_OK;
}

async function list(deps: Deps, { tenantId }: Command, out: Out): Promise<number> {
  const stored = await deps.publication.collection(POINTERS_COLLECTION).doc(tenantId).get();
  const pointer = stored.exists ? PointerDoc.safeParse(stored.data()) : null;
  if (pointer === null) out(`Comercio ${tenantId}: sin puntero`);
  else if (!pointer.success) out(`Comercio ${tenantId}: el puntero no cumple el modelo`);
  else {
    out(`Comercio ${tenantId}: movimiento ${pointer.data.numero}, ${pointer.data.actualizado.toDate().toISOString()}`);
    for (const field of FIELDS) out(`  ${field}: ${shown(pointer.data, field)}`);
    out(`  revisión anterior: ${pointer.data.revisionAnterior ?? "(ninguna)"}`);
  }
  const base = await currentBase(deps, tenantId);
  for (const kind of Object.values(KINDS)) {
    const { docs } = await deps.content(base).collection(kind).select().get();
    out(`${base}/${kind}: ${docs.length}`);
    for (const doc of docs.sort((a, b) => a.createTime.toMillis() - b.createTime.toMillis())) {
      out(`  ${doc.id}  ${doc.createTime.toDate().toISOString()}`);
    }
  }
  return EXIT_OK;
}

async function auditDocs(deps: Deps, tenantId: string): Promise<{ id: string; data: unknown }[]> {
  const { docs } = await deps.publication.collection(AUDIT_COLLECTION).where("tenantId", "==", tenantId).get();
  return docs.map((doc) => ({ id: doc.id, data: doc.data() as unknown }));
}

async function audit(deps: Deps, { tenantId }: Command, out: Out): Promise<number> {
  const entries = (await auditDocs(deps, tenantId)).map(({ id, data }) => ({ id, parsed: AuditDoc.safeParse(data) }));
  out(`Comercio ${tenantId}: ${entries.length} movimiento(s)`);
  const valid = entries.flatMap(({ parsed }) => (parsed.success ? [parsed.data] : [])).sort((a, b) => a.numero - b.numero);
  // `por` no se imprime.
  for (const entry of valid) {
    out(`  ${entry.numero}  ${entry.cuando.toDate().toISOString()}  ${entry.accion}  revisión ${entry.a.revision}  ${redact(entry.motivo)}`);
  }
  for (const { id, parsed } of entries) if (!parsed.success) out(`  ${id}: no cumple el modelo`);
  return entries.every(({ parsed }) => parsed.success) ? EXIT_OK : EXIT_REJECTED;
}

const snapshotOf = ({ base, config, revision, catalogo, medios }: SnapshotDoc): SnapshotDoc => ({ base, config, revision, catalogo, medios });

/** La última revisión distinta de la vigente, deducida de la cadena de auditorías; `null` si siempre fue la misma. */
function previousRevision(entries: readonly AuditDoc[]): string | null {
  let previous: string | null = null;
  for (const { de, a } of entries) if (de !== null && de.revision !== a.revision) previous = de.revision;
  return previous;
}

/**
 * Números consecutivos, `de`/`a` encadenados y puntero (estado, `anterior` y `revisionAnterior` incluidos) coherente con
 * las auditorías. Devuelve lo que no cuadra.
 */
export function findProblems(tenantId: string, pointerData: unknown, audits: { id: string; data: unknown }[]): string[] {
  const problems: string[] = [];
  const entries: AuditDoc[] = [];
  for (const { id, data } of audits) {
    const parsed = AuditDoc.safeParse(data);
    if (!parsed.success || parsed.data.tenantId !== tenantId || id !== `${tenantId}--${parsed.data.numero}`) {
      problems.push(`La auditoría ${id} no cumple el modelo`);
    } else entries.push(parsed.data);
  }
  entries.sort((a, b) => a.numero - b.numero);
  entries.forEach((entry, index) => {
    const previous = entries[index - 1];
    if (entry.numero !== (previous?.numero ?? 0) + 1) problems.push(`Falta la auditoría anterior a la ${entry.numero}`);
    else if (!isDeepStrictEqual(entry.de, previous === undefined ? null : previous.a)) {
      problems.push(`La auditoría ${entry.numero} no parte del estado que dejó la anterior`);
    }
  });
  const last = entries.at(-1);
  if (pointerData === undefined) {
    if (last !== undefined) problems.push("Hay auditoría y no hay puntero");
    return problems;
  }
  const pointer = PointerDoc.safeParse(pointerData);
  if (!pointer.success || pointer.data.tenantId !== tenantId) return [...problems, "El puntero no cumple el modelo"];
  if (last === undefined) return [...problems, "Hay puntero y no hay auditoría"];
  const { data } = pointer;
  if (data.numero !== last.numero) problems.push(`El puntero está en el movimiento ${data.numero} y la última auditoría es la ${last.numero}`);
  if (!isDeepStrictEqual(snapshotOf(data), last.a)) problems.push("El estado del puntero no es el de la última auditoría");
  if (!isDeepStrictEqual(data.anterior, last.de)) problems.push("El estado anterior del puntero no es el de la última auditoría");
  if (data.revisionAnterior !== previousRevision(entries)) problems.push("La revisión anterior del puntero no es la que dicen las auditorías");
  if (data.por !== last.por) problems.push("El autor del puntero no es el de la última auditoría");
  return problems;
}

async function verify(deps: Deps, { tenantId }: Command, out: Out): Promise<number> {
  const stored = await deps.publication.collection(POINTERS_COLLECTION).doc(tenantId).get();
  const audits = await auditDocs(deps, tenantId);
  if (!stored.exists && audits.length === 0) {
    out(`Rechazado: el comercio ${tenantId} no existe`);
    return EXIT_REJECTED;
  }
  const problems = findProblems(tenantId, stored.data(), audits);
  problems.forEach((problem) => out(`FALLA ${problem}`));
  out(problems.length === 0 ? `Comercio ${tenantId}: ${audits.length} movimiento(s), sin fallas` : `Comercio ${tenantId}: ${problems.length} falla(s)`);
  return problems.length === 0 ? EXIT_OK : EXIT_REJECTED;
}

export async function runCommand(deps: Deps, command: Command, out: Out): Promise<number> {
  switch (command.order) {
    case "importar":
      return importContent(deps, command, out);
    case "listar":
      return list(deps, command, out);
    case "auditoria":
      return audit(deps, command, out);
    case "verificar":
      return verify(deps, command, out);
    default:
      return move(deps, command, out);
  }
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out: Out = (line) => console.log(line);
  try {
    const command = parseCommand(process.argv.slice(2), process.env);
    out(preflight(process.env));
    process.exitCode = await runCommand(connect().deps, command, out);
  } catch (error) {
    const { code, message } = describeError(error);
    console.error(message);
    process.exitCode = code;
  }
}
