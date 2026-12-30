// Importa y da de alta los comercios ficticios `demo-a`, `demo-b` y `demo-c`. Idempotente: el contenido se identifica
// por su hash y un comercio que ya tiene puntero no se toca.
//
//   node scripts/operador/sembrar-demo.mts [--por <alias>] [--aplicar]
//
// Sin --aplicar no escribe. Códigos de salida: 0 bien, 1 rechazado, 2 uso incorrecto.

import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  applyChange,
  contentDatabaseId,
  createContent,
  planChange,
  POINTERS_COLLECTION,
  type ContentKind,
  type Deps,
} from "../../paquetes/almacen/src/index.ts";
import { hashJson } from "../../paquetes/esquema/src/hash.ts";
import { connect, describeError, EXIT_OK, operatorId, preflight, UsageError, type Environment } from "./comun.mts";
import { DEMO_TENANTS, type DemoTenant } from "./datos-demo.mts";

export async function seed(deps: Deps, tenants: readonly DemoTenant[], { by, apply }: { by: string; apply: boolean }, out: (line: string) => void): Promise<number> {
  for (const { config, site, catalog, media } of tenants) {
    const { tenantId } = config;
    if ((await deps.publication.collection(POINTERS_COLLECTION).doc(tenantId).get()).exists) {
      out(`${tenantId}: ya está dado de alta; no se toca`);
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
  return EXIT_OK;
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
