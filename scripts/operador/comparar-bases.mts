// Criterio 7: compara la base de contenido de un comercio con otra (la restaurada de un respaldo). Solo lee.
//
//   node scripts/operador/comparar-bases.mts --comercio <id> --restaurada <base> [--origen <base>] [--hasta <ISO>]
//     [--salida <ruta.json>]
//
// --origen es `sitio-<id>` por omisión; ambas bases deben ser del comercio (`sitio-<id>` o `sitio-<id>--r<n>`).
// --hasta es la hora del respaldo, con zona (2026-01-31T04:00:00Z): lo creado después solo en el origen se informa y no
// cuenta. Lo que solo está en la base restaurada cuenta siempre, porque un respaldo no puede traer lo que el origen no tenía.
// Un documento cuyo contenido no corresponde a su identificador cuenta siempre.
// --salida no sobrescribe un archivo y, dentro del repositorio, solo admite una ruta que git ignore.
//
// Códigos de salida: 0 sin diferencias, 1 con diferencias o sin nada que comparar, 2 uso incorrecto.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { contentDatabaseId, isContentDatabaseOf, type ContentKind, type Deps } from "../../paquetes/almacen/src/index.ts";
import { ContentDoc } from "../../paquetes/almacen/src/modelo.ts";
import { TENANT_ID_REGEX } from "../../paquetes/esquema/src/index.ts";
import { sha256Hex } from "../../paquetes/esquema/src/hash.ts";
import { checkOutput, writeEvidence } from "./criterio5.mts";
import { connect, describeError, EXIT_OK, EXIT_REJECTED, preflight, UsageError } from "./comun.mts";

const KINDS: readonly ContentKind[] = ["revisiones", "catalogos", "medios"];

export type CollectionResult = {
  coleccion: ContentKind;
  enOrigen: number;
  enRestaurada: number;
  /** Identificadores presentes en las dos bases. */
  enAmbas: number;
  soloEnOrigen: string[];
  /** De las anteriores, las creadas después de `--hasta`: no cuentan. */
  posteriores: string[];
  soloEnRestaurada: string[];
  /** Mismo identificador y distinto documento. */
  distintos: string[];
  /** El contenido no corresponde al identificador, no cumple el modelo o es de otro comercio. */
  hashInvalido: { base: string; id: string }[];
};

export type Comparison = {
  criterio: 7;
  fecha: string;
  comercio: string;
  origen: string;
  restaurada: string;
  hasta: string | null;
  colecciones: CollectionResult[];
  diferencias: number;
  /** Documentos presentes en las dos bases. */
  comparados: number;
  /** Por qué la comparación no demuestra la restauración, además de las diferencias. */
  motivos: string[];
  veredicto: "SI" | "NO";
};

export type Options = { tenantId: string; source: string; restored: string; until: Date | null };

type Stored = { data: unknown; created: number };

async function readAll(deps: Pick<Deps, "content">, databaseId: string, kind: ContentKind): Promise<Map<string, Stored>> {
  const { docs } = await deps.content(databaseId).collection(kind).get();
  return new Map(docs.map((doc) => [doc.id, { data: doc.data() as unknown, created: doc.createTime.toMillis() }]));
}

function isIntact(tenantId: string, id: string, data: unknown): boolean {
  const parsed = ContentDoc.safeParse(data);
  return parsed.success && parsed.data.tenantId === tenantId && sha256Hex(parsed.data.json) === id;
}

export async function compareBases(deps: Pick<Deps, "content">, { tenantId, source, restored, until }: Options, date: string): Promise<Comparison> {
  const colecciones: CollectionResult[] = [];
  let compared = 0;
  let previousInSource = 0;
  let inSource = 0;
  const reasons: string[] = [];
  for (const kind of KINDS) {
    const [original, copy] = await Promise.all([readAll(deps, source, kind), readAll(deps, restored, kind)]);
    const common = [...original.keys()].filter((id) => copy.has(id)).length;
    const previous = [...original.values()].filter(({ created }) => until === null || created <= until.getTime()).length;
    compared += common;
    inSource += original.size;
    previousInSource += previous;
    if (previous > 0 && common === 0) reasons.push(`${kind}: ningún documento del origen está en la base restaurada`);
    const onlyOriginal = [...original.keys()].filter((id) => !copy.has(id)).sort();
    colecciones.push({
      coleccion: kind,
      enOrigen: original.size,
      enRestaurada: copy.size,
      enAmbas: common,
      soloEnOrigen: onlyOriginal,
      posteriores: until === null ? [] : onlyOriginal.filter((id) => original.get(id)!.created > until.getTime()),
      soloEnRestaurada: [...copy.keys()].filter((id) => !original.has(id)).sort(),
      distintos: [...original.keys()].filter((id) => copy.has(id) && !isDeepStrictEqual(original.get(id)!.data, copy.get(id)!.data)).sort(),
      hashInvalido: (
        [
          [source, original],
          [restored, copy],
        ] as const
      ).flatMap(([base, documents]) => [...documents].filter(([id, { data }]) => !isIntact(tenantId, id, data)).map(([id]) => ({ base, id }))),
    });
  }
  if (inSource > 0 && previousInSource === 0) {
    reasons.push("--hasta es anterior a todo el contenido del origen: no hay nada que demuestre la restauración");
  }
  // Dos bases sin nada en común no demuestran nada.
  if (compared === 0 && reasons.length === 0) reasons.push("No hay ningún documento presente en las dos bases");
  const differences = colecciones.reduce(
    (total, c) => total + c.soloEnOrigen.length - c.posteriores.length + c.soloEnRestaurada.length + c.distintos.length + c.hashInvalido.length,
    0,
  );
  return {
    criterio: 7,
    fecha: date,
    comercio: tenantId,
    origen: source,
    restaurada: restored,
    hasta: until?.toISOString() ?? null,
    colecciones,
    diferencias: differences,
    comparados: compared,
    motivos: reasons,
    veredicto: differences === 0 && reasons.length === 0 ? "SI" : "NO",
  };
}

export function describeComparison(comparison: Comparison): string[] {
  const lines = [`Comercio ${comparison.comercio}: ${comparison.origen} frente a ${comparison.restaurada}`];
  for (const c of comparison.colecciones) {
    lines.push(`${c.coleccion}: ${c.enOrigen} y ${c.enRestaurada}`);
    const later = new Set(c.posteriores);
    for (const id of c.soloEnOrigen) lines.push(`  solo en ${comparison.origen}: ${id}${later.has(id) ? " (posterior, no cuenta)" : ""}`);
    for (const id of c.soloEnRestaurada) lines.push(`  solo en ${comparison.restaurada}: ${id}`);
    for (const id of c.distintos) lines.push(`  documento distinto: ${id}`);
    for (const { base, id } of c.hashInvalido) lines.push(`  hash que no corresponde en ${base}: ${id}`);
  }
  lines.push(...comparison.motivos);
  lines.push(`Diferencias: ${comparison.diferencias}. Veredicto: ${comparison.veredicto}`);
  return lines;
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export const USAGE =
  "Uso: node scripts/operador/comparar-bases.mts --comercio <id> --restaurada <base> [--origen <base>] [--hasta <ISO>] [--salida <ruta.json>]";

export function parseCompareArguments(argv: readonly string[]): Options & { output: string | null } {
  let values: { comercio?: string; origen?: string; restaurada?: string; hasta?: string; salida?: string };
  try {
    const text = { type: "string" as const };
    ({ values } = parseArgs({
      args: [...argv],
      options: { comercio: text, origen: text, restaurada: text, hasta: text, salida: text },
      strict: true,
    }));
  } catch {
    throw new UsageError(USAGE);
  }
  const tenantId = values.comercio;
  if (tenantId === undefined || !TENANT_ID_REGEX.test(tenantId)) throw new UsageError("Indique un comercio válido con --comercio <id>");
  const source = values.origen ?? contentDatabaseId(tenantId);
  const restored = values.restaurada;
  if (restored === undefined) throw new UsageError(USAGE);
  if (!isContentDatabaseOf(tenantId, source) || !isContentDatabaseOf(tenantId, restored)) throw new UsageError("La base indicada no es de este comercio");
  if (source === restored) throw new UsageError("Las dos bases son la misma");
  let until: Date | null = null;
  if (values.hasta !== undefined) {
    until = new Date(values.hasta);
    if (!ISO_WITH_ZONE.test(values.hasta) || Number.isNaN(until.getTime())) {
      throw new UsageError("--hasta debe ser una fecha y hora ISO 8601 con zona, por ejemplo 2026-01-31T04:00:00Z");
    }
  }
  return { tenantId, source, restored, until, output: values.salida ?? null };
}

async function main(): Promise<number> {
  const { output, ...options } = parseCompareArguments(process.argv.slice(2));
  console.log(preflight(process.env));
  const file = output === null ? null : checkOutput(output);
  const comparison = await compareBases(connect().deps, options, new Date().toISOString());
  describeComparison(comparison).forEach((line) => console.log(line));
  if (file !== null) writeEvidence(file, comparison);
  return comparison.veredicto === "SI" ? EXIT_OK : EXIT_REJECTED;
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
