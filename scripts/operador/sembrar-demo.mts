// Importa y da de alta los comercios ficticios `demo-a`, `demo-b` y `demo-c`. Idempotente: el contenido se identifica
// por su hash y un comercio que ya tiene puntero no se toca: si lo publicado no es lo de prueba o falta contenido, avisa
// y sale con 1.
//
//   node scripts/operador/sembrar-demo.mts [--por <alias>] [--aplicar]
//
// Sin --aplicar no escribe. Códigos de salida: 0 bien, 1 rechazado, 2 uso incorrecto.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  applyChange,
  ContentError,
  contentDatabaseId,
  createContent,
  isContentDatabaseOf,
  planChange,
  PointerDoc,
  POINTERS_COLLECTION,
  readContent,
  type ContentKind,
  type Deps,
} from "../../paquetes/almacen/src/index.ts";
import { versionOf } from "../../paquetes/almacen/src/version.ts";
import { canonicalJson } from "../../paquetes/esquema/src/index.ts";
import { hashJson } from "../../paquetes/esquema/src/hash.ts";
import { connect, describeError, EXIT_OK, EXIT_REJECTED, operatorId, preflight, UsageError, type Environment } from "./comun.mts";
import { DEMO_TENANTS, type DemoTenant } from "./datos-demo.mts";

/** La versión publicada que debe tener un comercio recién sembrado. */
export function expectedVersion({ config, site, catalog, media }: DemoTenant): string {
  return versionOf({ config: canonicalJson(config), revision: hashJson(site), catalogo: hashJson(catalog), medios: hashJson(media) });
}

/** Qué impide dar por sembrado un comercio que ya tiene puntero, o `null`. Solo lee. */
async function seededProblem(deps: Deps, tenant: DemoTenant, data: unknown): Promise<string | null> {
  const { tenantId } = tenant.config;
  const pointer = PointerDoc.safeParse(data);
  if (!pointer.success || pointer.data.tenantId !== tenantId || !isContentDatabaseOf(tenantId, pointer.data.base)) {
    return "el puntero no cumple el modelo";
  }
  if (versionOf(pointer.data) !== expectedVersion(tenant)) return "la versión publicada no es la de los datos de prueba";
  const { base, revision, catalogo, medios } = pointer.data;
  const db = deps.content(base);
  try {
    await Promise.all([
      readContent(db, "revisiones", tenantId, revision),
      readContent(db, "catalogos", tenantId, catalogo),
      readContent(db, "medios", tenantId, medios),
    ]);
  } catch (error) {
    if (!(error instanceof ContentError)) throw error;
    return error.message;
  }
  return null;
}

export async function seed(deps: Deps, tenants: readonly DemoTenant[], { by, apply }: { by: string; apply: boolean }, out: (line: string) => void): Promise<number> {
  let code = EXIT_OK;
  for (const tenant of tenants) {
    const { config, site, catalog, media } = tenant;
    const { tenantId } = config;
    const stored = await deps.publication.collection(POINTERS_COLLECTION).doc(tenantId).get();
    if (stored.exists) {
      const problem = await seededProblem(deps, tenant, stored.data());
      if (problem === null) out(`${tenantId}: ya está dado de alta; no se toca`);
      else {
        out(`AVISO ${tenantId}: ${problem}; no se toca`);
        code = EXIT_REJECTED;
      }
      continue;
    }
    const contents: [ContentKind, unknown][] = [["revisiones", site], ["catalogos", catalog], ["medios", media]];
    if (!apply) {
      for (const [kind, value] of contents) out(`${tenantId}: se importaría ${kind}/${hashJson(value)}`);
      out(`${tenantId}: se daría de alta`);
      continue;
    }
    const db = deps.content(contentDatabaseId(tenantId));
    const [revision, catalogo, medios] = await Promise.all(
      contents.map(async ([kind, value]) => (await createContent(db, kind, { tenantId, value, createdBy: by, note: "datos de prueba" })).hash),
    );
    const plan = await planChange(deps, { action: "alta", tenantId, config, revision, catalogo, medios, by, reason: "Alta del comercio de prueba" });
    await applyChange(deps, plan);
    out(`${tenantId}: dado de alta, versión ${plan.version}`);
  }
  if (!apply) out("Simulación: no se escribió nada (use --aplicar).");
  return code;
}

export function parseSeedArguments(argv: readonly string[], environment: Environment = {}): { by: string; apply: boolean } {
  let values: { por?: string; aplicar?: boolean };
  try {
    ({ values } = parseArgs({ args: [...argv], options: { por: { type: "string" }, aplicar: { type: "boolean" } }, strict: true }));
  } catch {
    throw new UsageError("Uso: node scripts/operador/sembrar-demo.mts [--por <alias>] [--aplicar]");
  }
  return { by: operatorId(values.por ?? environment.NOVUSITIOS_OPERADOR), apply: values.aplicar === true };
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseSeedArguments(process.argv.slice(2), process.env);
    console.log(preflight(process.env));
    process.exitCode = await seed(connect().deps, DEMO_TENANTS, options, (line) => console.log(line));
  } catch (error) {
    const { code, message } = describeError(error);
    console.error(message);
    process.exitCode = code;
  }
}
