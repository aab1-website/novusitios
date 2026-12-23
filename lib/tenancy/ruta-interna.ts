import { INTERNAL_ROUTE_PREFIX } from "@novusitios/esquema";
import { getStore } from "./almacen";
import type { TenantContext } from "./contexto";

// Sin `server-only`: lo importa el `proxy`.

/**
 * Ruta interna a la que el `proxy` reescribe una petición. El identificador y el hash llegan ya validados (salen del
 * contexto resuelto y del almacén), nunca del texto de la petición; `path` es la ruta pública, con barra inicial.
 */
export function internalPath(tenantId: string, hash: string, path: string): string {
  return `${INTERNAL_ROUTE_PREFIX}${tenantId}/${hash}${path}`;
}

/** Hash del sitio vigente del comercio. */
export async function currentSiteHash(ctx: TenantContext): Promise<string> {
  const stored = (await getStore(ctx.env)).site(ctx.tenantId);
  if (stored === null) throw new Error("El comercio no tiene sitio");
  return stored.hash;
}
