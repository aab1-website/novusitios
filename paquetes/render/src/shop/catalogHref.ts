import { ROUTE_SLUG_REGEX, type Routes } from "@novusitios/esquema";
import { systemHref } from "../links.ts";

/**
 * Dirección de un producto o una categoría del catálogo, o `null` si su identificador no cumple la regla de direcciones
 * (el catálogo no es de confianza: un identificador raro no debe romper la página ni armar una dirección).
 */
export function catalogHref(routes: Routes, key: "productPrefix" | "productCategoryPrefix", slug: string): string | null {
  return ROUTE_SLUG_REGEX.test(slug) ? systemHref(routes, key, slug) : null;
}
