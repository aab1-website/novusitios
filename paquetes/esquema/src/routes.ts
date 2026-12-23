import { z } from "zod";

/** Rutas de sistema que cada comercio puede nombrar (DP3 y DP4). */
export const SYSTEM_ROUTE_KEYS = ["shop", "cart", "checkout", "search", "productPrefix", "productCategoryPrefix", "orderPrefix"] as const;
export type SystemRouteKey = (typeof SYSTEM_ROUTE_KEYS)[number];
export type SystemRouteKind = "exact" | "prefix";

/** Una ruta fija atiende solo su dirección; un prefijo atiende `prefijo + slug + "/"`. */
export const SYSTEM_ROUTE_KIND: Readonly<Record<SystemRouteKey, SystemRouteKind>> = {
  shop: "exact",
  cart: "exact",
  checkout: "exact",
  search: "exact",
  productPrefix: "prefix",
  productCategoryPrefix: "prefix",
  orderPrefix: "prefix",
};

/** Rutas de sistema a las que un enlace interno puede apuntar (la confirmación de un pedido, no). */
export const LINKABLE_SYSTEM_ROUTES: readonly SystemRouteKey[] = SYSTEM_ROUTE_KEYS.filter((k) => k !== "orderPrefix");

/** Prefijo de la ruta interna a la que el `proxy` reescribe cada petición (nunca se sirve desde fuera). */
export const INTERNAL_ROUTE_PREFIX = "/sitio-interno/";

/** Prefijos que la plataforma se reserva; ningún comercio puede usarlos. */
export const PLATFORM_RESERVED_PREFIXES = Object.freeze(["/api/", "/health/", INTERNAL_ROUTE_PREFIX] as const);

export const ROUTE_SLUG_REGEX = /^[a-z0-9-]{1,100}$/;

// Formas de un pedido. Viven aquí porque las usan el comercio y el render, que no depende del comercio.
/** Referencia de un pedido: `ped-` y 12 caracteres de Crockford en minúsculas. */
export const ORDER_REF_REGEX = /^ped-[0-9a-hjkmnp-tv-z]{12}$/;
/** Token de acceso a un pedido: 32 bytes en base64url. */
export const ORDER_TOKEN_REGEX = /^[A-Za-z0-9_-]{43}$/;

export const SystemRoutePathSchema = z
  .string()
  .max(60, "Máximo 60 caracteres")
  .regex(/^\/([a-z0-9-]+\/){1,3}$/, 'La dirección debe tener de 1 a 3 segmentos en minúsculas, cifras o guiones, y terminar en "/"');

export const RoutesSchema = z.strictObject({
  shop: SystemRoutePathSchema,
  cart: SystemRoutePathSchema,
  checkout: SystemRoutePathSchema,
  search: SystemRoutePathSchema,
  productPrefix: SystemRoutePathSchema,
  productCategoryPrefix: SystemRoutePathSchema,
  orderPrefix: SystemRoutePathSchema,
});

export type Routes = z.infer<typeof RoutesSchema>;
export type SystemRouteMatch = { key: SystemRouteKey; slug?: string };

/** Primera ruta de sistema que atiende `path`, o `null` si ninguna. */
export function matchSystemRoute(routes: Routes, path: string): SystemRouteMatch | null {
  for (const key of SYSTEM_ROUTE_KEYS) {
    const base = routes[key];
    if (SYSTEM_ROUTE_KIND[key] === "exact") {
      if (path === base) return { key };
    } else if (path.startsWith(base)) {
      const rest = path.slice(base.length);
      if (rest.endsWith("/") && ROUTE_SLUG_REGEX.test(rest.slice(0, -1))) return { key, slug: rest.slice(0, -1) };
    }
  }
  return null;
}

/** Indica si la dirección cae bajo un prefijo reservado por la plataforma (más los `extra`). */
export function isPlatformReserved(path: string, extra: readonly string[] = []): boolean {
  return [...PLATFORM_RESERVED_PREFIXES, ...extra].some((p) => path.startsWith(p));
}

/** Indica si `path` está estrictamente dentro de `prefix`. */
export function isUnderPrefix(path: string, prefix: string): boolean {
  return path.startsWith(prefix) && path !== prefix;
}
