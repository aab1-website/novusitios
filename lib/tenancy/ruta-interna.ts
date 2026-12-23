import { simulatedPaymentsAllowed } from "@novusitios/comercio";
import { INTERNAL_ROUTE_PREFIX } from "@novusitios/esquema";
// Solo la resolución de rutas: el índice del paquete arrastraría los componentes al `proxy`.
import { pathFromSegments, resolveRenderable } from "@novusitios/render/resolve";
import { ORDER_PATH } from "../http/direccion";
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

/**
 * Ruta fija, por comercio, de toda dirección inexistente. El guion bajo no cumple la forma de un segmento, así que ninguna
 * página puede llamarse así y la página responde siempre «no encontrado».
 */
export const NOT_FOUND_PATH = "/_no-encontrada/";

/** Un pedido solo existe con el pago de prueba habilitado, tanto en el contexto como en el proceso. */
function testOrdersAllowed(ctx: TenantContext): boolean {
  return simulatedPaymentsAllowed(ctx.env) && simulatedPaymentsAllowed(process.env.APP_ENV);
}

const PUBLIC_PATH = /^\/(?:([a-z0-9-]+(?:\/[a-z0-9-]+)*)\/?)?$/;

/**
 * Indica si el comercio tiene algo que dibujar en esa dirección: una página, una vista de sistema o un producto o una
 * categoría de su catálogo. Sirve para que una dirección inventada no llegue a ser clave de ninguna caché.
 */
export async function routeExists(ctx: TenantContext, pathname: string): Promise<boolean> {
  const match = PUBLIC_PATH.exec(pathname);
  if (match === null) return false;
  const store = await getStore(ctx.env);
  const site = store.site(ctx.tenantId)?.site;
  const catalog = store.commerceData(ctx.tenantId)?.catalog;
  if (site === undefined || catalog === undefined) throw new Error("El comercio no tiene sitio o datos de venta");
  const resolution = resolveRenderable(site, pathFromSegments(match[1]?.split("/")));
  if (resolution.kind !== "system") return resolution.kind === "page";
  // No se consulta el estado del pedido: el `proxy` y la aplicación no comparten memoria; la referencia ya llega con su forma
  // comprobada.
  if (resolution.key === "orderPrefix") return testOrdersAllowed(ctx);
  if (resolution.key === "productPrefix") return catalog.products.some((p) => p.slug === resolution.slug);
  if (resolution.key === "productCategoryPrefix") return catalog.categories.some((c) => c.slug === resolution.slug);
  return true;
}

/** Dirección pública canónica de lo que se va a dibujar. Es lo único que llega a Next y, por tanto, a la caché. */
export type CanonicalPage = { path: string; found: boolean; search: boolean };

export async function canonicalPage(ctx: TenantContext, decoded: string): Promise<CanonicalPage> {
  const order: CanonicalPage = { path: ORDER_PATH, found: true, search: false };
  // La ruta fija se admite tal cual, también desde fuera: Next redirige ahí una petición de React sin `_rsc` válido.
  if (decoded === ORDER_PATH && testOrdersAllowed(ctx)) return order;
  if (!(await routeExists(ctx, decoded))) return { path: NOT_FOUND_PATH, found: false, search: false };
  const path = decoded.endsWith("/") ? decoded : `${decoded}/`;
  const site = (await getStore(ctx.env)).site(ctx.tenantId)?.site;
  if (site === undefined) throw new Error("El comercio no tiene sitio");
  const resolution = resolveRenderable(site, path);
  if (resolution.kind === "system" && resolution.key === "orderPrefix") return order;
  return { path, found: true, search: resolution.kind === "system" && resolution.key === "search" };
}
