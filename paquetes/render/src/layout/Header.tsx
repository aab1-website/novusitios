import { ROUTE_SLUG_REGEX } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { CatalogCategory } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { linkHref, systemHref } from "../links.ts";
import { PLATFORM_TEXTS } from "../texts.ts";
import { HeaderClient, type HeaderNavItem } from "./HeaderClient.tsx";

export type HeaderProps = { ctx: RenderContext; categories: readonly CatalogCategory[] };

/** El enlace activo se calcula en el servidor con la dirección recibida; «/» solo coincide consigo misma y un destino inerte («») nunca es activo. */
function isActive(href: string, currentPath: string): boolean {
  if (href === "") return false;
  return href === "/" ? currentPath === "/" : currentPath.startsWith(href);
}

/** Cabecera del sitio: arma los datos (enlaces, logotipo, categorías) y deja el comportamiento al componente de cliente. */
export function Header({ ctx, categories }: HeaderProps): ReactNode {
  const { site, media, currentPath } = ctx;
  const categoryChildren = categories
    .filter((c) => ROUTE_SLUG_REGEX.test(c.slug))
    .map((c) => ({ id: `category-${c.slug}`, label: c.name, href: systemHref(site.routes, "productCategoryPrefix", c.slug) }));
  const items: HeaderNavItem[] = site.navigation.map((n) => {
    const href = linkHref(n.link).href;
    const own = n.children.map((child) => ({ id: child.id, label: child.label, href: linkHref(child.link).href }));
    // PLAN: con `autoChildren` se suman las categorías raíz a los hijos escritos a mano (no los reemplazan).
    const children = n.autoChildren === "productCategories" ? [...own, ...categoryChildren] : own;
    return { id: n.id, label: n.label, href, active: isActive(href, currentPath), children };
  });
  return (
    <HeaderClient
      brandName={site.brand.name}
      homeHref="/"
      logoLight={media.resolve(site.brand.logoOnLight)}
      logoDark={site.brand.logoOnDark === undefined ? null : media.resolve(site.brand.logoOnDark)}
      items={items}
      searchHref={systemHref(site.routes, "search")}
      cartHref={systemHref(site.routes, "cart")}
      texts={{
        homeLabel: `${site.brand.name}, ${PLATFORM_TEXTS.home}`,
        mainNav: PLATFORM_TEXTS.mainNav,
        mobileNav: PLATFORM_TEXTS.mobileNav,
        openMenu: PLATFORM_TEXTS.openMenu,
        closeMenu: PLATFORM_TEXTS.closeMenu,
        search: PLATFORM_TEXTS.searchLink,
        cart: PLATFORM_TEXTS.cartLink,
      }}
    />
  );
}
