// Datos y funciones comunes de la herramienta de operador. Proyecto y región salen de «ambientes.staging» de
// .devsecops.yml (como scripts/gcp/comun.sh) y solo se admite un proyecto terminado en «-staging».
//
// Contra la nube, la identidad es siempre la cuenta indicada, por suplantación desde la cuenta activa de gcloud.
// Con FIRESTORE_EMULATOR_HOST no hay credenciales y el proyecto (GCLOUD_PROJECT) debe empezar con «demo-».

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient, PUBLICATION_DATABASE, type Deps } from "../../paquetes/almacen/src/index.ts";
import { impersonate, type Impersonation } from "../../paquetes/almacen/src/suplantacion.ts";

export type Environment = Record<string, string | undefined>;

export const ROOT = path.resolve(import.meta.dirname, "../..");
export const OPERATOR_ACCOUNT = "sitios-operador";

export const EXIT_OK = 0;
export const EXIT_REJECTED = 1;
export const EXIT_USAGE = 2;

/** Uso incorrecto: termina con código 2. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

/** Lee proyecto y región del primer bloque «staging:» del manifiesto. */
export function parseStaging(manifest: string): { project: string; region: string } {
  const found: Record<string, string> = {};
  let base: number | null = null;
  for (const line of manifest.split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    const indent = line.length - line.trimStart().length;
    const [key, value] = line.trim().split(/\s+/);
    if (base === null) {
      if (key === "staging:") base = indent;
      continue;
    }
    if (indent <= base) break;
    if ((key === "proyecto:" || key === "region:") && value !== undefined) found[key.slice(0, -1)] ??= value.replace(/["']/g, "");
  }
  const { proyecto: project, region } = found;
  if (project === undefined || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) {
    throw new UsageError("No se pudo leer el proyecto de staging en .devsecops.yml");
  }
  if (region === undefined || !/^[a-z]+-[a-z]+[0-9]+$/.test(region)) throw new UsageError("No se pudo leer la región de staging en .devsecops.yml");
  return { project, region };
}

export function requireStagingProject(project: string): void {
  if (!project.endsWith("-staging")) throw new UsageError("La herramienta solo trabaja con un proyecto terminado en «-staging»");
}

export function readStaging(): { project: string; region: string } {
  const staging = parseStaging(readFileSync(path.join(ROOT, ".devsecops.yml"), "utf8"));
  requireStagingProject(staging.project);
  return staging;
}

/** Alias corto de la persona: sin «@» ni puntos, para que nunca sea un correo. */
const ALIAS = /^[a-z][a-z0-9-]{1,19}$/;

/** Identificador que se guarda en la base: la cuenta suplantada más el alias de la persona. No se imprime. */
export function operatorId(alias: string | undefined): string {
  if (alias === undefined || alias === "") throw new UsageError("Indique quién opera con --por <alias> o NOVUSITIOS_OPERADOR");
  if (!ALIAS.test(alias)) throw new UsageError("El alias debe tener de 2 a 20 caracteres entre minúsculas, cifras y guiones, y empezar con letra");
  return `${OPERATOR_ACCOUNT}.${alias}`;
}

export const serviceAccountEmail = (account: string, project: string): string => `${account}@${project}.iam.gserviceaccount.com`;

/** Token de la cuenta activa de gcloud. Es una lectura; no se imprime ni se guarda. */
export function gcloudToken(): string {
  try {
    const token = execFileSync("gcloud", ["auth", "print-access-token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, CLOUDSDK_CORE_DISABLE_PROMPTS: "1" },
    }).trim();
    if (token !== "") return token;
  } catch {
    // Se informa abajo, sin el detalle de gcloud.
  }
  throw new Error("No se pudo obtener el token de la cuenta activa de gcloud");
}

export const impersonateAccount = (account: string, project: string, sourceToken: string): Impersonation =>
  impersonate({ sourceToken, targetPrincipal: serviceAccountEmail(account, project) });

/**
 * Lo primero de toda orden. Se niega si la biblioteca de Google registraría las peticiones (incluido el token suplantado)
 * y devuelve la línea que dice contra qué se va a trabajar.
 */
export function preflight(environment: Environment): string {
  if (environment.GOOGLE_SDK_NODE_LOGGING !== undefined) {
    throw new UsageError("Quite la variable GOOGLE_SDK_NODE_LOGGING: el registro de la biblioteca imprimiría el token suplantado");
  }
  return `Destino: ${environment.FIRESTORE_EMULATOR_HOST ? "emulador" : `proyecto ${readStaging().project}`}`;
}

export type Connection = { project: string; deps: Deps };

/** Clientes de las bases, contra el emulador o contra staging como `sitios-operador`. */
export function connect(environment: Environment = process.env): Connection {
  let project: string;
  let env: "local" | "staging";
  let auth: Impersonation["auth"] | undefined;
  if (environment.FIRESTORE_EMULATOR_HOST) {
    project = environment.GCLOUD_PROJECT ?? "demo-pruebas";
    if (!project.startsWith("demo-")) throw new UsageError("Con el emulador, GCLOUD_PROJECT debe empezar con «demo-»");
    env = "local";
  } else {
    project = readStaging().project;
    env = "staging";
    auth = impersonateAccount(OPERATOR_ACCOUNT, project, gcloudToken()).auth;
  }
  const clients = new Map<string, ReturnType<Deps["content"]>>();
  const content = (databaseId: string) => {
    let client = clients.get(databaseId);
    if (client === undefined) {
      client = createClient({ databaseId, env, projectId: project, ...(auth === undefined ? {} : { auth }) });
      clients.set(databaseId, client);
    }
    return client;
  };
  return { project, deps: { publication: content(PUBLICATION_DATABASE), content } };
}

/** Quita correos, tokens y números de proyecto de un texto antes de imprimirlo o guardarlo. Los hashes se conservan. */
export function redact(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<correo>")
    .replace(/ya29\.[A-Za-z0-9._-]+/g, "<token>")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer <token>")
    .replace(/\b\d{8,}\b/g, "<numero>");
}

/** Mensaje y código de salida de un error. */
export function describeError(error: unknown): { code: number; message: string } {
  if (error instanceof UsageError) return { code: EXIT_USAGE, message: redact(error.message) };
  const { code, name, message } = error as { code?: unknown; name?: string; message?: string };
  if (name === "RejectedChangeError" || name === "ContentError") return { code: EXIT_REJECTED, message: `Rechazado: ${redact(message ?? "")}` };
  // Códigos gRPC: ALREADY_EXISTS y FAILED_PRECONDITION son las precondiciones del lote.
  if (code === 6 || code === 9) return { code: EXIT_REJECTED, message: "Rechazado: otro cambio se adelantó; no se escribió nada. Vuelva a ejecutar." };
  if (code === 7) return { code: EXIT_REJECTED, message: "Permiso denegado por IAM" };
  return { code: EXIT_REJECTED, message: `Error: ${redact(message ?? String(error))}` };
}
