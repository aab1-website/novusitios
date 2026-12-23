import { matchSystemRoute, ORDER_REF_REGEX, type Routes, type Site, type SystemRouteKey } from "@novusitios/esquema";
import type { PageData } from "./catalog.ts";

type Page = Site["pages"][number];

export type RouteResolution =
  | { kind: "page"; page: Page }
  | { kind: "system"; key: SystemRouteKey; slug?: string }
  | { kind: "notFound" };

const SEGMENT_REGEX = /^[a-z0-9-]+$/;

/** Dirección con barra final a partir de los segmentos de la ruta; `null` si alguno no cumple. */
export function pathFromSegments(segments?: string[]): string | null {
  if (segments === undefined || segments.length === 0) return "/";
  if (!segments.every((s) => SEGMENT_REGEX.test(s))) return null;
  return `/${segments.join("/")}/`;
}

/** Orden: página de contenido, luego ruta de sistema, luego no encontrada. */
export function resolveRoute(site: Site, path: string): RouteResolution {
  const page = site.pages.find((p) => p.path === path);
  if (page !== undefined) return { kind: "page", page };
  const match = matchSystemRoute(site.routes, path);
  if (match !== null) return match.slug === undefined ? { kind: "system", key: match.key } : { kind: "system", key: match.key, slug: match.slug };
  return { kind: "notFound" };
}

/**
 * Qué se dibuja para una dirección (o `null` si sus segmentos no son válidos, p. ej. mayúsculas). La confirmación de un pedido
 * solo se resuelve si la referencia tiene su forma; que exista lo dice la API, no la página. Un producto o una categoría se
 * confirman al cargar el catálogo (`settleResolution`).
 */
export function resolveRenderable(site: Site, path: string | null): RouteResolution {
  if (path === null) return { kind: "notFound" };
  const resolution = resolveRoute(site, path);
  if (resolution.kind === "system" && resolution.key === "orderPrefix" && !ORDER_REF_REGEX.test(resolution.slug ?? "")) return { kind: "notFound" };
  return resolution;
}

/** Un producto o una categoría que el catálogo no tiene se resuelven como «no encontrado» (404 dentro del diseño, con `noindex`). */
export function settleResolution(resolution: RouteResolution, data: Pick<PageData, "view">): RouteResolution {
  return resolution.kind === "system" && data.view.kind === "missing" ? { kind: "notFound" } : resolution;
}

/**
 * Dirección con la que una página entra en la clave de su caché: la de un pedido no depende de la referencia, porque la
 * página no lleva ningún dato del pedido.
 */
export function cacheKeyPath(routes: Routes, path: string): string {
  const match = matchSystemRoute(routes, path);
  return match?.key === "orderPrefix" && ORDER_REF_REGEX.test(match.slug ?? "") ? routes.orderPrefix : path;
}
