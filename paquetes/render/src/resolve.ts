import { matchSystemRoute, type Site, type SystemRouteKey } from "@novusitios/esquema";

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
