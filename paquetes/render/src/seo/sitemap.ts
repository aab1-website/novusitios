import { ROUTE_SLUG_REGEX, type Site } from "@novusitios/esquema";
import type { SitemapData } from "../catalog.ts";
import { systemHref } from "../links.ts";

const XML_ESCAPES: Readonly<Record<string, string>> = Object.freeze({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" });

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => XML_ESCAPES[c] ?? c);
}

/** Mapa del sitio: páginas indexables, la tienda, y las categorías y los productos recibidos. */
export function buildSitemapXml(site: Site, data: SitemapData, origin: string): string {
  const paths: string[] = [];
  const add = (path: string): void => {
    if (!paths.includes(path)) paths.push(path);
  };
  for (const page of site.pages) {
    if (page.seo.index) add(page.path);
  }
  add(site.routes.shop);
  // Un identificador que no cumpla la regla de direcciones no se publica.
  for (const c of data.categories) {
    if (ROUTE_SLUG_REGEX.test(c.slug)) add(systemHref(site.routes, "productCategoryPrefix", c.slug));
  }
  for (const p of data.products) {
    if (ROUTE_SLUG_REGEX.test(p.slug)) add(systemHref(site.routes, "productPrefix", p.slug));
  }
  const urls = paths.map((p) => `  <url><loc>${escapeXml(origin + p)}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
