import { HostnameSchema, INTERNAL_ROUTE_PREFIX, TENANT_ID_REGEX } from "@novusitios/esquema";
import type { RenderEnv } from "@novusitios/render";
import { hasCleanContext } from "../contexto-limpio";
import { getStore, storeAgeSeconds, storeKind, type StoreKind, type TenantStore } from "./almacen";
import { REFERENCE_TENANT_ID } from "./almacen-memoria";
import { bindStore, type TenantContext } from "./contexto";

// Sin `server-only`: también lo importa el `proxy`.

/** Ambiente declarado por el despliegue; un valor ausente o desconocido es un error, no un valor por omisión. */
function readEnv(): RenderEnv {
  const value = process.env.APP_ENV;
  if (value === "local" || value === "staging" || value === "production") return value;
  throw new Error("APP_ENV debe ser local, staging o production");
}

function createContext(tenantId: string, env: RenderEnv, store: TenantStore): TenantContext {
  const ctx = Object.freeze({ tenantId, env }) as TenantContext;
  bindStore(ctx, store);
  return ctx;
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
    if (config !== null) return createContext(config.tenantId, env, store);
  }
  if (env === "production") return null;
  const fallback = store.byId(fallbackTenantId(env));
  if (fallback === null) throw new Error("NOVUSITIOS_DEMO_SITE no corresponde a un comercio de prueba");
  return createContext(fallback.tenantId, env, store);
}

/** Origen de los datos; lo usa el límite de solicitudes para saber si se comparte entre instancias. */
export { storeKind };

export type StoreStatus = { almacen: StoreKind; almacenEdadSegundos?: number };

/** Origen de los datos y su antigüedad, para la sonda de salud fuera de producción; `null` en producción o sin ambiente. */
export async function visibleStoreStatus(): Promise<StoreStatus | null> {
  const env = process.env.APP_ENV;
  if (env !== "local" && env !== "staging") return null;
  const age = await storeAgeSeconds(env);
  return { almacen: storeKind(), ...(age === null ? {} : { almacenEdadSegundos: age }) };
}

/** Parte de la configuración propia que no carga, para la sonda de salud: un código fijo, sin valores. */
export async function configurationFault(): Promise<"entorno" | "contexto" | "almacen" | "respaldo" | null> {
  let env: RenderEnv;
  try {
    env = readEnv();
  } catch {
    return "entorno";
  }
  try {
    // Firestore exige el contexto que captura `instrumentation.ts`: sin él, una lectura en el render rompería la página.
    if (env !== "production" && storeKind() === "firestore" && !hasCleanContext()) return "contexto";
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

/**
 * Almacén que conserva esa versión del comercio. Si lo que hay en memoria la tiene, se usa sin refrescar: la vigencia la
 * renueva solo el `proxy`, al resolver el comercio. Si no la tiene, se vuelve a leer una sola vez.
 */
async function pinnedStore(tenantId: string, version: string, env: RenderEnv): Promise<TenantStore | null> {
  if (!TENANT_ID_REGEX.test(tenantId) || !/^[0-9a-f]{64}$/.test(version)) return null;
  return (await getStore(env, { cached: true })).at(tenantId, version) ?? (await getStore(env, { fresh: true })).at(tenantId, version);
}

/** Contexto a partir de la ruta interna: el comercio existe y la versión es una que se conserva; si no, `null`. */
export async function contextFromInternalRoute(tenantId: string, version: string): Promise<TenantContext | null> {
  const env = readEnv();
  const store = await pinnedStore(tenantId, version, env);
  return store === null ? null : createContext(tenantId, env, store);
}

/** Indica si la ruta interna es del comercio del contexto y lleva una versión que se conserva. */
export async function admitsInternalPath(ctx: TenantContext, pathname: string): Promise<boolean> {
  if (!pathname.startsWith(INTERNAL_ROUTE_PREFIX)) return false;
  const [tenantId = "", version = "", ...rest] = pathname.slice(INTERNAL_ROUTE_PREFIX.length).split("/");
  // Sin nada tras la versión no hay ruta: se exige la barra que la sigue.
  if (rest.length === 0 || tenantId !== ctx.tenantId) return false;
  return (await pinnedStore(tenantId, version, ctx.env)) !== null;
}
