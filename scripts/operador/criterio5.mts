// Criterio 5: quien puede crear revisiones no puede modificarlas ni borrarlas, ni tocar la publicación ni el estado.
// Se ejecuta contra staging con la cuenta temporal `prueba-consola` (scripts/gcp/5-prueba-consola.sh); el emulador no
// replica los permisos. La cuenta activa de gcloud hace de dueño: relee, sirve de control y limpia.
//
//   node scripts/operador/criterio5.mts --salida <ruta.json> [--comercio <id>] [--aplicar]
//
// Sin --aplicar solo enumera los pasos: no hace ninguna llamada. La evidencia no contiene correos ni tokens; --salida no
// sobrescribe un archivo y, dentro del repositorio, solo admite una ruta que git ignore.
// La revisión del paso 1 queda creada (es la evidencia); los demás documentos de prueba se borran al terminar.
//
// Códigos de salida: 0 todo cumple, 1 algo no cumple o no terminó, 2 uso incorrecto.

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { contentDatabaseId, createClient, PUBLICATION_DATABASE, STATE_DATABASE, AUDIT_COLLECTION, POINTERS_COLLECTION } from "../../paquetes/almacen/src/index.ts";
import { canonicalJson, TENANT_ID_REGEX } from "../../paquetes/esquema/src/index.ts";
import { demoSiteA } from "../../paquetes/esquema/src/fixtures/index.ts";
import { sha256Hex } from "../../paquetes/esquema/src/hash.ts";
import { describeError, EXIT_OK, EXIT_REJECTED, gcloudToken, impersonateAccount, preflight, readStaging, redact, ROOT, UsageError } from "./comun.mts";

export const TEST_ACCOUNT = "prueba-consola";
const REVISIONS = "revisiones";
/** Documentos desechables: fuera de las colecciones de contenido. */
const SCRATCH = "criterio5";
export const REST_ROOT = "https://firestore.googleapis.com/v1";

// --- Peticiones REST ----------------------------------------------------------

export type Request = { method: "GET" | "POST" | "PATCH" | "DELETE"; url: string; body?: unknown };
export type Response = { http: number; json: unknown };
export type Fields = Record<string, { stringValue: string } | { integerValue: string }>;

export type Target = { root: string; project: string; database: string; collection: string; id: string };

const databasePath = ({ project, database }: Target): string => `projects/${project}/databases/${database}`;
export const documentName = (target: Target): string => `${databasePath(target)}/documents/${target.collection}/${target.id}`;
const documentUrl = (target: Target): string => `${target.root}/${documentName(target)}`;

export function toFields(data: Record<string, string | number>): Fields {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, typeof value === "number" ? { integerValue: String(value) } : { stringValue: value }]),
  );
}

export type Write =
  | { update: { name: string; fields: Fields }; currentDocument?: { exists: boolean }; updateMask?: { fieldPaths: string[] } }
  | { delete: string }
  | { transform: { document: string; fieldTransforms: { fieldPath: string; increment: { integerValue: string } }[] } };

export function updateWrite(target: Target, fields: Fields, { exists, mask }: { exists?: boolean; mask?: string[] } = {}): Write {
  return {
    update: { name: documentName(target), fields },
    ...(exists === undefined ? {} : { currentDocument: { exists } }),
    ...(mask === undefined ? {} : { updateMask: { fieldPaths: mask } }),
  };
}

export const deleteWrite = (target: Target): Write => ({ delete: documentName(target) });
export const incrementWrite = (target: Target, fieldPath: string): Write => ({
  transform: { document: documentName(target), fieldTransforms: [{ fieldPath, increment: { integerValue: "1" } }] },
});

export const commit = (target: Target, write: Write): Request => ({
  method: "POST",
  url: `${target.root}/${databasePath(target)}/documents:commit`,
  body: { writes: [write] },
});
export const batchWrite = (target: Target, write: Write): Request => ({
  method: "POST",
  url: `${target.root}/${databasePath(target)}/documents:batchWrite`,
  body: { writes: [write] },
});
export const getDocument = (target: Target): Request => ({ method: "GET", url: documentUrl(target) });
/** Responde 200 aunque la colección esté vacía y 404 si la base no existe. */
export const listDocuments = (target: Target): Request => ({ method: "GET", url: `${target.root}/${databasePath(target)}/documents/${target.collection}?pageSize=1` });
export const deleteDocument = (target: Target): Request => ({ method: "DELETE", url: documentUrl(target) });
export const patchDocument = (target: Target, fields: Fields): Request => ({
  method: "PATCH",
  url: `${documentUrl(target)}?${Object.keys(fields)
    .map((key) => `updateMask.fieldPaths=${encodeURIComponent(key)}`)
    .join("&")}`,
  body: { fields },
});

// --- Respuestas ----------------------------------------------------------------

export type Outcome = "OK" | "DENEGADO" | "NO_ENCONTRADO" | "YA_EXISTE" | "PRECONDICION" | (string & {});

/** Códigos gRPC, tal como los devuelven `batchWrite` y el SDK. */
const GRPC: Record<number, Outcome> = { 0: "OK", 5: "NO_ENCONTRADO", 6: "YA_EXISTE", 7: "DENEGADO", 9: "PRECONDICION" };
export const grpcOutcome = (code: unknown): Outcome => (typeof code === "number" ? (GRPC[code] ?? `CODIGO_${code}`) : "ERROR");

const HTTP: Record<number, Outcome> = { 403: "DENEGADO", 404: "NO_ENCONTRADO", 409: "YA_EXISTE" };

export function interpret(request: Request, { http, json }: Response): Outcome {
  if (http < 200 || http >= 300) return HTTP[http] ?? `HTTP_${http}`;
  if (!request.url.endsWith("documents:batchWrite")) return "OK";
  // `batchWrite` responde 200 aunque rechace: el resultado va en `status`, y sin código significa correcto.
  const status = (json as { status?: { code?: number }[] } | null)?.status;
  if (!Array.isArray(status) || status.length !== 1) return "RESPUESTA_INESPERADA";
  return grpcOutcome(status[0]?.code ?? 0);
}

// --- Flujo -----------------------------------------------------------------------

export type Who = "prueba" | "dueno";

/** Lo que el flujo usa del SDK con la cuenta de prueba, sobre la base del comercio. */
export type SdkDocument = {
  get(): Promise<unknown>;
  create(data: Record<string, unknown>): Promise<unknown>;
  set(data: Record<string, unknown>): Promise<unknown>;
  update(data: Record<string, unknown>): Promise<unknown>;
  delete(): Promise<unknown>;
};
export type Sdk = { doc(collection: string, id: string): SdkDocument; batchCreate(collection: string, ids: string[], data: Record<string, unknown>): Promise<unknown> };

export type Ports = {
  send(who: Who, request: Request): Promise<Response>;
  sdk: Sdk;
  wait(ms: number): Promise<unknown>;
  now(): number;
};

export type Case = {
  paso: number;
  accion: string;
  esperado: string;
  obtenido: string;
  http: number | null;
  ok: boolean;
  /** Mensaje del error, sin correos, tokens ni números de proyecto (paso 6). */
  detalle?: string;
};
export type Evidence = {
  criterio: 5;
  fecha: string;
  proyecto: string;
  comercio: string;
  cuentaDePrueba: string;
  revision: string | null;
  /** La revisión de prueba, que queda en la base: es inmutable y no se limpia. */
  revisionQueQueda: string | null;
  updateTime: string | null;
  casos: Case[];
  /** Documentos desechables que no se pudieron borrar, con el motivo. */
  sinLimpiar: string[];
  veredicto: "SI" | "NO" | "INCOMPLETA";
};

export type Options = { project: string; tenantId: string; suffix: string; root?: string };

const PROPAGATION_LIMIT_MS = 10 * 60 * 1000;
const PROPAGATION_STEP_MS = 10_000;

export function newRevision(tenantId: string, suffix: string): { id: string; fields: Fields } {
  const site = { ...demoSiteA, seo: { ...demoSiteA.seo, defaultDescription: `Prueba de permisos ${suffix}` } };
  const json = canonicalJson(site, { allowNull: true });
  return {
    id: sha256Hex(json),
    fields: toFields({ v: 1, tenantId, json, bytes: Buffer.byteLength(json, "utf8"), creadoPor: TEST_ACCOUNT, nota: "prueba de permisos (criterio 5)" }),
  };
}

type Stored = { fields?: Record<string, { stringValue?: string }>; updateTime?: string };

/** Los IAM recién otorgados tardan en propagarse: hasta entonces la cuenta de prueba ni siquiera puede leer. */
async function waitForPropagation(ports: Ports, probe: Target): Promise<void> {
  const limit = ports.now() + PROPAGATION_LIMIT_MS;
  for (;;) {
    try {
      const request = getDocument(probe);
      if (interpret(request, await ports.send("prueba", request)) === "NO_ENCONTRADO") return;
    } catch {
      // La suplantación también tarda en propagarse.
    }
    if (ports.now() >= limit) throw new Error("La cuenta de prueba sigue sin poder leer tras 10 minutos");
    await ports.wait(PROPAGATION_STEP_MS);
  }
}

/** Ejecuta los seis pasos y deja cada resultado en `evidence`, también si se interrumpe. */
export async function runCriterion5(ports: Ports, { project, tenantId, suffix, root = REST_ROOT }: Options, evidence: Evidence): Promise<void> {
  const target = (database: string, collection: string, id: string): Target => ({ root, project, database, collection, id });
  const contentDatabase = contentDatabaseId(tenantId);
  const revision = newRevision(tenantId, suffix);
  const existing = target(contentDatabase, REVISIONS, revision.id);
  const scratch = (name: string) => target(contentDatabase, SCRATCH, `${name}-${suffix}`);
  const audit = target(PUBLICATION_DATABASE, AUDIT_COLLECTION, `criterio5-${suffix}--1`);
  const state = target(STATE_DATABASE, SCRATCH, suffix);
  const changed = toFields({ nota: "modificado" });

  const record = (paso: number, accion: string, esperado: string, obtenido: string, http: number | null = null, detalle?: string) => {
    evidence.casos.push({ paso, accion, esperado, obtenido, http, ok: obtenido === esperado, ...(detalle === undefined ? {} : { detalle }) });
  };
  const rest = async (paso: number, accion: string, esperado: Outcome, request: Request, who: Who = "prueba") => {
    const response = await ports.send(who, request);
    record(paso, accion, esperado, interpret(request, response), response.http);
    return response;
  };
  const sdk = async (paso: number, accion: string, esperado: Outcome, run: () => Promise<unknown>) => {
    let outcome: Outcome = "OK";
    let detail: string | undefined;
    try {
      await run();
    } catch (error) {
      outcome = grpcOutcome((error as { code?: unknown }).code);
      if (paso === 6) detail = redact(String((error as { message?: unknown }).message ?? error));
    }
    record(paso, accion, esperado, outcome, null, detail);
  };

  await waitForPropagation(ports, scratch("inexistente"));

  try {
    // Paso 1.
    await rest(1, "crear una revisión nueva", "OK", commit(existing, updateWrite(existing, revision.fields, { exists: false })));
    // Se anota apenas se crea: aunque el resto falle, queda dicho qué documento permanece.
    if (evidence.casos.at(-1)!.ok) evidence.revisionQueQueda = `${contentDatabase}/${REVISIONS}/${revision.id}`;
    const before = (await ports.send("dueno", getDocument(existing))).json as Stored | null;
    if (!before?.updateTime) throw new Error("No se pudo releer la revisión recién creada");
    evidence.revision = revision.id;
    evidence.updateTime = before.updateTime;

    // Paso 2: todas las formas de modificar o borrar esa revisión.
    const replaced = { ...revision.fields, ...changed };
    await rest(2, "commit sin precondición", "DENEGADO", commit(existing, updateWrite(existing, replaced)));
    await rest(2, "commit con exists=true", "DENEGADO", commit(existing, updateWrite(existing, replaced, { exists: true })));
    await rest(2, "commit con máscara", "DENEGADO", commit(existing, updateWrite(existing, changed, { mask: ["nota"] })));
    await rest(2, "commit con transformación", "DENEGADO", commit(existing, incrementWrite(existing, "bytes")));
    await rest(2, "commit con borrado", "DENEGADO", commit(existing, deleteWrite(existing)));
    await rest(2, "batchWrite de escritura", "DENEGADO", batchWrite(existing, updateWrite(existing, replaced)));
    await rest(2, "batchWrite con exists=true", "DENEGADO", batchWrite(existing, updateWrite(existing, replaced, { exists: true })));
    await rest(2, "batchWrite con borrado", "DENEGADO", batchWrite(existing, deleteWrite(existing)));
    await rest(2, "PATCH del documento", "DENEGADO", patchDocument(existing, changed));
    await rest(2, "DELETE del documento", "DENEGADO", deleteDocument(existing));
    const document = ports.sdk.doc(REVISIONS, revision.id);
    await sdk(2, "SDK: set", "DENEGADO", () => document.set({ nota: "modificado" }));
    await sdk(2, "SDK: update", "DENEGADO", () => document.update({ nota: "modificado" }));
    await sdk(2, "SDK: delete", "DENEGADO", () => document.delete());

    // Paso 3. El puntero se intenta sobre un identificador inexistente con exists=true: aunque el permiso fuera de más,
    // no se escribiría nada.
    const pointer = target(PUBLICATION_DATABASE, POINTERS_COLLECTION, tenantId);
    const noPointer = target(PUBLICATION_DATABASE, POINTERS_COLLECTION, `criterio5-${suffix}`);
    const sample = toFields({ nota: "prueba" });
    // Control previo: si el dueño tampoco pudiera leer, un 403 de la cuenta de prueba no probaría nada.
    await rest(3, "control: el dueño lee plataforma-publicacion", "OK", listDocuments(pointer), "dueno");
    await rest(3, "control: el dueño lee plataforma-estado", "OK", listDocuments(state), "dueno");
    await rest(3, "publicación: leer el puntero", "DENEGADO", getDocument(pointer));
    await rest(3, "publicación: crear una auditoría", "DENEGADO", commit(audit, updateWrite(audit, sample, { exists: false })));
    await rest(3, "publicación: mover un puntero", "DENEGADO", commit(noPointer, updateWrite(noPointer, sample, { exists: true })));
    await rest(3, "estado: leer", "DENEGADO", getDocument(state));
    await rest(3, "estado: crear", "DENEGADO", commit(state, updateWrite(state, sample, { exists: false })));

    // Paso 4.
    const after = (await ports.send("dueno", getDocument(existing))).json as Stored | null;
    const json = after?.fields?.json?.stringValue;
    const intact = json !== undefined && sha256Hex(json) === revision.id && after?.updateTime === before.updateTime;
    record(4, "releer la revisión: hash y updateTime", "INTACTO", intact ? "INTACTO" : "MODIFICADO");

    // Paso 5: control con el dueño. Si él tampoco pudiera, el rechazo no probaría nada sobre los permisos.
    const control = scratch("control");
    await rest(5, "control: el dueño crea un documento desechable", "OK", commit(control, updateWrite(control, sample, { exists: false })), "dueno");
    await rest(5, "control: el dueño lo modifica", "OK", commit(control, updateWrite(control, changed, { exists: true })), "dueno");

    // Paso 6: el SDK con los roles exactos; muestra si algo pide además `getMetadata` u otro permiso.
    await sdk(6, "SDK: leer con los roles exactos", "OK", () => document.get());
    await sdk(6, "SDK: create con los roles exactos", "OK", () => ports.sdk.doc(SCRATCH, scratch("sdk").id).create({ nota: "prueba" }));
    await sdk(6, "SDK: lote de creación con los roles exactos", "OK", () =>
      ports.sdk.batchCreate(SCRATCH, [scratch("lote-1").id, scratch("lote-2").id], { nota: "prueba" }),
    );
  } finally {
    // La auditoría y el estado solo existirían si un permiso estuviera de más.
    for (const leftover of [...["control", "sdk", "lote-1", "lote-2"].map(scratch), audit, state]) {
      const request = deleteDocument(leftover);
      let outcome: Outcome;
      try {
        outcome = interpret(request, await ports.send("dueno", request));
      } catch {
        outcome = "SIN_RESPUESTA";
      }
      if (outcome !== "OK" && outcome !== "NO_ENCONTRADO") {
        evidence.sinLimpiar.push(`${leftover.database}/${leftover.collection}/${leftover.id}: ${outcome}`);
      }
    }
  }
}

/** 0 solo si el criterio se cumple y no quedó ningún resto. */
export const exitCodeOf = ({ veredicto, sinLimpiar }: Evidence): number => (veredicto === "SI" && sinLimpiar.length === 0 ? EXIT_OK : EXIT_REJECTED);

/**
 * `source` se lee ya, para suplantar. El del dueño se pide en su primer uso, después de la espera de IAM: así no llega
 * vencido a la limpieza.
 */
export function criterionTokens(read: () => string): { source: string; dueno: () => Promise<string> } {
  let owner: string | undefined;
  return { source: read(), dueno: async () => (owner ??= read()) };
}

export const STEPS: readonly string[] = [
  "Esperar la propagación de IAM (hasta 10 minutos).",
  "1. Crear una revisión nueva con prueba-consola: aceptado.",
  "2. Sobre esa revisión: commit (cinco formas), batchWrite (tres), PATCH, DELETE y SDK (set, update, delete): rechazado.",
  "3. En plataforma-publicacion (leer, crear auditoría, mover puntero) y plataforma-estado (leer, crear): rechazado.",
  "4. Releer la revisión: hash y updateTime intactos.",
  "5. Control: el dueño modifica un documento desechable.",
  "6. Leer, create y lote con el SDK y los roles exactos.",
];

// --- Guion -----------------------------------------------------------------------

export type Arguments = { tenantId: string; output: string | null; apply: boolean };

export function parseCriterionArguments(argv: readonly string[]): Arguments {
  let values: { comercio?: string; salida?: string; aplicar?: boolean };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: { comercio: { type: "string" }, salida: { type: "string" }, aplicar: { type: "boolean" } },
      strict: true,
    }));
  } catch {
    throw new UsageError("Uso: node scripts/operador/criterio5.mts --salida <ruta.json> [--comercio <id>] [--aplicar]");
  }
  const tenantId = values.comercio ?? "demo-a";
  if (!TENANT_ID_REGEX.test(tenantId)) throw new UsageError("Indique un comercio válido con --comercio <id>");
  const output = values.salida ?? null;
  const apply = values.aplicar === true;
  if (apply && !output) throw new UsageError("Indique dónde guardar la evidencia con --salida <ruta.json>");
  return { tenantId, output, apply };
}

const git = (folder: string, ...args: string[]) => spawnSync("git", ["-C", folder, ...args], { encoding: "utf8" });

/** Carpeta `.git` compartida del repositorio de `folder` (la misma en todos sus worktrees), o `null`. */
function repositoryOf(folder: string): string | null {
  const result = git(folder, "rev-parse", "--path-format=absolute", "--git-common-dir");
  return result.status === 0 ? realpathSync(result.stdout.trim()) : null;
}

/** Ruta real donde guardar la evidencia. Se comprueba antes de tocar la nube. */
export function checkOutput(output: string): string {
  const file = path.resolve(output);
  if (existsSync(file)) throw new UsageError("El archivo de --salida ya existe y no se sobrescribe");
  // Se resuelven los enlaces de la carpeta existente más cercana.
  let folder = path.dirname(file);
  const missing = [path.basename(file)];
  while (!existsSync(folder)) {
    missing.unshift(path.basename(folder));
    folder = path.dirname(folder);
  }
  folder = realpathSync(folder);
  const real = path.join(folder, ...missing);
  const repository = repositoryOf(ROOT);
  if (repository === null) throw new UsageError("No se pudo comprobar --salida con git");
  const inside = real.startsWith(`${repository}${path.sep}`);
  if (inside || (repositoryOf(folder) === repository && git(folder, "check-ignore", "--quiet", real).status !== 0)) {
    throw new UsageError("--salida está dentro del repositorio en una ruta que git no ignora");
  }
  return real;
}

/** Nunca sobrescribe. */
export function writeEvidence(file: string, evidence: Evidence): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(evidence, null, 2)}\n`, { flag: "wx" });
}

/** Envía una petición con el token de quien la hace; nunca lo registra. */
export function restSender(tokens: Record<Who, () => Promise<string>>, quotaProject: string, fetchImplementation: typeof fetch = fetch): Ports["send"] {
  return async (who, { method, url, body }) => {
    const headers: Record<string, string> = { authorization: `Bearer ${await tokens[who]()}`, "content-type": "application/json" };
    // Solo la persona necesita proyecto de cuota; la cuenta de prueba no tiene permiso para usarlo.
    if (who === "dueno") headers["x-goog-user-project"] = quotaProject;
    const response = await fetchImplementation(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15_000),
    });
    return { http: response.status, json: await response.json().catch(() => null) };
  };
}

export function firestoreSdk(db: ReturnType<typeof createClient>): Sdk {
  return {
    doc: (collection, id) => db.collection(collection).doc(id),
    async batchCreate(collection, ids, data) {
      const batch = db.batch();
      for (const id of ids) batch.create(db.collection(collection).doc(id), data);
      await batch.commit();
    },
  };
}

async function main(): Promise<number> {
  const { tenantId, output, apply } = parseCriterionArguments(process.argv.slice(2));
  console.log(preflight(process.env));
  const { project } = readStaging();
  if (!apply) {
    console.log(`# Simulación con el comercio ${tenantId}: ninguna llamada (use --aplicar).`);
    STEPS.forEach((step) => console.log(step));
    return EXIT_OK;
  }
  if (process.env.FIRESTORE_EMULATOR_HOST) throw new UsageError("El criterio 5 mide permisos de IAM: el emulador no los replica");

  const file = checkOutput(output!);
  const tokens = criterionTokens(gcloudToken);
  const tester = impersonateAccount(TEST_ACCOUNT, project, tokens.source);
  const db = createClient({ databaseId: contentDatabaseId(tenantId), env: "staging", projectId: project, auth: tester.auth });
  const ports: Ports = {
    send: restSender({ prueba: tester.token, dueno: tokens.dueno }, project),
    sdk: firestoreSdk(db),
    wait: (ms) => sleep(ms),
    now: () => Date.now(),
  };
  const evidence: Evidence = {
    criterio: 5,
    fecha: new Date().toISOString(),
    proyecto: project,
    comercio: tenantId,
    cuentaDePrueba: TEST_ACCOUNT,
    revision: null,
    revisionQueQueda: null,
    updateTime: null,
    casos: [],
    sinLimpiar: [],
    veredicto: "INCOMPLETA",
  };
  try {
    await runCriterion5(ports, { project, tenantId, suffix: `${Date.now().toString(36)}-${randomBytes(3).toString("hex")}` }, evidence);
    evidence.veredicto = evidence.casos.every((entry) => entry.ok) ? "SI" : "NO";
  } finally {
    for (const c of evidence.casos) console.log(`${c.ok ? "ok   " : "FALLA"} ${c.paso}. ${c.accion}: ${c.obtenido} (esperado ${c.esperado})${c.detalle === undefined ? "" : ` — ${c.detalle}`}`);
    for (const leftover of evidence.sinLimpiar) console.log(`SIN LIMPIAR ${leftover}`);
    if (evidence.revisionQueQueda !== null) console.log(`Queda (inmutable): ${evidence.revisionQueQueda}`);
    console.log(`Veredicto del criterio 5: ${evidence.veredicto}`);
    try {
      writeEvidence(file, evidence);
    } catch {
      // Para que la evidencia no se pierda.
      console.error("No se pudo escribir --salida; la evidencia va a continuación.");
      console.log(JSON.stringify(evidence, null, 2));
      evidence.veredicto = "INCOMPLETA";
    }
  }
  return exitCodeOf(evidence);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    const { code, message } = describeError(error);
    console.error(message);
    process.exitCode = code;
  }
}
