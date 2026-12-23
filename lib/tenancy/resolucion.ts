import { HostnameSchema, TENANT_ID_REGEX } from "@novusitios/esquema";
import type { RenderEnv } from "@novusitios/render";
import { getStore } from "./almacen";
import { REFERENCE_TENANT_ID } from "./almacen-memoria";
import type { TenantContext } from "./contexto";

// Sin `server-only`: también lo importa el `proxy`.

/** Ambiente declarado por el despliegue; un valor ausente o desconocido es un error, no un valor por omisión. */
function readEnv(): RenderEnv {
  const value = process.env.APP_ENV;
  if (value === "local" || value === "staging" || value === "production") return value;
  throw new Error("APP_ENV debe ser local, staging o production");
}

function createContext(tenantId: string, env: RenderEnv): TenantContext {
  return Object.freeze({ tenantId, env }) as TenantContext;
}

/** Longitud máxima de una cabecera `Host` admisible: dominio, punto final y puerto. */
const MAX_RAW_HOST = 260;

/**
 * Dominio en minúsculas, sin puerto numérico ni el punto final, o `null` si no es un nombre de dominio. Es estricto: no
 * admite espacios, controles, caracteres fuera de ASCII, comas, `@` ni corchetes.
 */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw.length > MAX_RAW_HOST) return null;
  if (/[^\x21-\x7e]|[[\]@,]/.test(raw)) return null;
  let host = raw.toLowerCase().replace(/:\d{1,5}$/, "");
  if (host.endsWith(".")) host = host.slice(0, -1);
  return HostnameSchema.safeParse(host).success ? host : null;
}

/** Identificador de las direcciones propias de la plataforma: etiqueta de Cloud Run fuera de producción, `.localhost` en local. */
function platformTenantId(host: string, env: RenderEnv): string | null {
  if (env === "production") return null;
  if (host.endsWith(".run.app")) {
    const label = host.slice(0, host.indexOf("."));
    const separator = label.indexOf("---");
    return separator > 0 ? label.slice(0, separator) : null;
  }
  if (env === "local" && host.endsWith(".localhost")) return host.slice(0, -".localhost".length);
  return null;
}

function fallbackTenantId(env: RenderEnv): string {
  if (env === "local" && process.env.NOVUSITIOS_SITE_FILE) return REFERENCE_TENANT_ID;
  return process.env.NOVUSITIOS_DEMO_SITE || "demo-a";
}

/**
 * Comercio de una cabecera `Host` (nunca de `x-forwarded-host`): dominio exacto; fuera de producción, las direcciones de la
 * plataforma y, si nada coincide, el comercio de respaldo. En producción, un host desconocido da `null`.
 */
export async function resolveTenantByHost(rawHost: string | null | undefined, env: RenderEnv = readEnv()): Promise<TenantContext | null> {
  const store = await getStore(env);
  const host = normalizeHost(rawHost);
  if (host !== null) {
    const platformId = platformTenantId(host, env);
    const config = store.byDomain(host) ?? (platformId === null ? null : store.byId(platformId));
    if (config !== null) return createContext(config.tenantId, env);
  }
  if (env === "production") return null;
  const fallback = store.byId(fallbackTenantId(env));
  if (fallback === null) throw new Error("NOVUSITIOS_DEMO_SITE no corresponde a un comercio de prueba");
  return createContext(fallback.tenantId, env);
}

/** Parte de la configuración propia que no carga, para la sonda de salud: un código fijo, sin valores. */
export async function configurationFault(): Promise<"entorno" | "almacen" | "respaldo" | null> {
  let env: RenderEnv;
  try {
    env = readEnv();
  } catch {
    return "entorno";
  }
  try {
    await getStore(env);
  } catch {
    return "almacen";
  }
  try {
    // Sin dominio: fuera de producción comprueba el comercio de respaldo.
    await resolveTenantByHost(null, env);
  } catch {
    return "respaldo";
  }
  return null;
}

/** Contexto a partir de la ruta interna: el comercio existe y el hash es el de su sitio vigente; si no, `null`. */
export async function contextFromInternalRoute(tenantId: string, hash: string): Promise<TenantContext | null> {
  if (!TENANT_ID_REGEX.test(tenantId) || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const env = readEnv();
  const store = await getStore(env);
  return store.site(tenantId)?.hash === hash ? createContext(tenantId, env) : null;
}
