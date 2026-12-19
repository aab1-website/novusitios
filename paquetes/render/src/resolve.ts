import { matchSystemRoute, type Site, type SystemRouteKey } from "@novusitios/esquema";
import { systemPageTitle } from "./system/SystemPlaceholder.tsx";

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
 * Qué se dibuja para una dirección (o `null` si sus segmentos no son válidos, p. ej. mayúsculas): una ruta de sistema que
 * todavía no tiene vista (producto, categoría, pedido) se trata como «no encontrado». PLAN: el PR E dibuja esas vistas y el
 * `proxy` del bloque 4 da el 404 real.
 */
export function resolveRenderable(site: Site, path: string | null): RouteResolution {
  if (path === null) return { kind: "notFound" };
  const resolution = resolveRoute(site, path);
  if (resolution.kind === "system" && systemPageTitle({ site }, resolution.key) === null) return { kind: "notFound" };
  return resolution;
}
