import type { Site, SystemRouteKey } from "@novusitios/esquema";
import type { Metadata } from "next";
import type { RenderEnv } from "../context.ts";
import type { RouteResolution } from "../resolve.ts";

type Meta = { title: string | undefined; description: string | undefined; index: boolean };

function absoluteTitle(site: Site, title: string | undefined): string {
  // Reemplazo con función: un «$&» o similar dentro del título no debe interpretarse.
  return title === undefined ? site.seo.defaultTitle : site.seo.titleTemplate.replace("%s", () => title);
}

function systemMeta(site: Site, key: SystemRouteKey): Meta {
  const sp = site.systemPages;
  switch (key) {
    case "shop":
      return { title: sp.shop.seo.title ?? sp.shop.title, description: sp.shop.seo.description, index: true };
    case "cart":
      return { title: sp.cart.title, description: undefined, index: false };
    case "checkout":
      return { title: sp.checkout.title, description: undefined, index: false };
    case "search":
      return { title: sp.search.title, description: undefined, index: false };
    case "orderPrefix":
      return { title: sp.order.title, description: undefined, index: false };
    // PLAN: el título de producto y categoría lo definen las vistas del PR E; aquí quedan con el título por omisión y sin indexar.
    case "productPrefix":
    case "productCategoryPrefix":
      return { title: undefined, description: undefined, index: false };
  }
}

function metaOf(site: Site, resolution: RouteResolution): Meta {
  switch (resolution.kind) {
    case "page":
      return { title: resolution.page.seo.title, description: resolution.page.seo.description, index: resolution.page.seo.index };
    case "system":
      return systemMeta(site, resolution.key);
    case "notFound":
      return { title: undefined, description: undefined, index: false };
  }
}

/** Metadatos de una página: título absoluto (el de la plantilla del comercio), descripción e indexación. */
export function pageMetadata(site: Site, resolution: RouteResolution, env: RenderEnv): Metadata {
  const meta = metaOf(site, resolution);
  const index = env === "production" && meta.index;
  return {
    title: { absolute: absoluteTitle(site, meta.title) },
    description: meta.description ?? site.seo.defaultDescription,
    robots: { index, follow: index },
  };
}
