import type { Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { Breadcrumbs, Footer, Header, NotFoundContent, buildRobotsTxt, buildSitemapXml, nullMediaResolver, systemHref, type CatalogCategory, type CatalogProduct, type RenderContext } from "@novusitios/render";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

// C2: las direcciones salen de `routes` del comercio; los datos del catálogo son ficticios y locales a la prueba.

const category = (slug: string): CatalogCategory => ({ slug, name: "Tazas", parentSlug: null, description: null, image: null });
const product = (slug: string): CatalogProduct => ({ slug, name: "Jarra", sku: "DEMO-B", priceLabel: "Bs 100,00", inStock: true, categorySlugs: ["tazas"], images: [] });
const ctxFor = (site: Site): RenderContext => ({ site, media: nullMediaResolver, env: "production", currentPath: "" });

/** Todo el HTML y el texto que producen las piezas de direcciones para un comercio. */
function everything(site: Site, categorySlug: string, productSlug: string): string {
  const ctx = ctxFor(site);
  const crumbs = [
    { label: site.systemPages.shop.title, href: systemHref(site.routes, "shop") },
    { label: "Categoría", href: systemHref(site.routes, "productCategoryPrefix", categorySlug) },
    { label: "Producto", href: systemHref(site.routes, "productPrefix", productSlug) },
  ];
  return [
    renderToStaticMarkup(<Header ctx={ctx} categories={[category(categorySlug)]} />),
    renderToStaticMarkup(<Footer ctx={ctx} />),
    renderToStaticMarkup(<Breadcrumbs items={crumbs} />),
    renderToStaticMarkup(<NotFoundContent ctx={ctx} />),
    buildSitemapXml(site, { categories: [category(categorySlug)], products: [product(productSlug)] }, "https://sitio.example"),
    buildRobotsTxt(site, "https://sitio.example", "production"),
  ].join("\n");
}

// `next/link` quita la barra final fuera de Next: se comprueba el tramo sin ella.
const bare = (p: string): string => p.replace(/\/$/, "");

describe("direcciones de sistema: comportamiento (C2)", () => {
  it("el comercio B usa sus direcciones y ninguna de A", () => {
    const html = everything(demoSiteB, "tazas", "jarra-demo");
    for (const p of ["/catalogo/", "/canasta/", "/busqueda/", "/articulo/jarra-demo/", "/catalogo/tazas/"]) expect(html).toContain(bare(p));
    for (const p of ["/tienda/", "/carrito/", "/pago/", "/buscar/", "/product/", "/product-category/", "/pago/pedido/"]) expect(html).not.toContain(bare(p));
  });

  it("la prueba inversa con A", () => {
    const html = everything(demoSiteA, "chales", "chal-demo");
    for (const p of ["/tienda/", "/carrito/", "/pago/", "/buscar/", "/product/chal-demo/", "/product-category/chales/"]) expect(html).toContain(bare(p));
    for (const p of ["/catalogo/", "/canasta/", "/busqueda/", "/articulo/", "/pagar/"]) expect(html).not.toContain(bare(p));
  });

  it("el robots de producción excluye carrito, pago, búsqueda y pedido de cada comercio; fuera de producción, todo", () => {
    for (const site of [demoSiteA, demoSiteB]) {
      const robots = buildRobotsTxt(site, "https://sitio.example", "production");
      for (const key of ["cart", "checkout", "search", "orderPrefix"] as const) expect(robots).toContain(`Disallow: ${site.routes[key]}\n`);
      expect(robots).not.toContain(`Disallow: ${site.routes.shop}\n`);
      expect(buildRobotsTxt(site, "https://sitio.example", "staging")).toBe("User-agent: *\nDisallow: /\n");
    }
  });
});
