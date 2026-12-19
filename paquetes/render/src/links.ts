import { ROUTE_SLUG_REGEX, SYSTEM_ROUTE_KIND, type Link, type Routes, type SystemRouteKey } from "@novusitios/esquema";

export type ResolvedLink = { href: string; external: boolean };

/**
 * Dirección de una ruta de sistema del comercio. Una ruta fija devuelve su dirección; un prefijo exige un `slug`
 * válido y lanza `RangeError` si no lo es (nunca se arma una dirección con texto sin validar).
 */
export function systemHref(routes: Routes, key: SystemRouteKey, slug?: string): string {
  if (SYSTEM_ROUTE_KIND[key] === "exact") return routes[key];
  if (slug === undefined || !ROUTE_SLUG_REGEX.test(slug)) throw new RangeError("Identificador de dirección inválido");
  return `${routes[key]}${slug}/`;
}

const SOCIAL_URL: Readonly<Record<Extract<Link, { type: "social" }>["network"], (user: string) => string>> = Object.freeze({
  facebook: (user: string) => `https://www.facebook.com/${user}`,
  instagram: (user: string) => `https://www.instagram.com/${user}/`,
  tiktok: (user: string) => `https://www.tiktok.com/@${user}`,
});

/** Destino de un enlace del esquema. Los datos ya validados por el esquema no admiten otros caracteres. */
export function linkHref(link: Link): ResolvedLink {
  switch (link.type) {
    case "internal":
      return { href: link.anchor === undefined ? link.path : `${link.path}#${link.anchor}`, external: false };
    case "whatsapp":
      return { href: `https://wa.me/${link.number}`, external: true };
    case "phone":
      return { href: `tel:+${link.number}`, external: true };
    case "email":
      return { href: `mailto:${link.address}`, external: true };
    case "social":
      return { href: SOCIAL_URL[link.network](link.user), external: true };
  }
}
