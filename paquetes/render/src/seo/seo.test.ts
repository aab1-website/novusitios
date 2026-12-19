import type { Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";
import type { SitemapData } from "../catalog.ts";
import { demoCatalogA, demoCatalogB } from "../fixtures/index.ts";
import { loadPageData, loadSitemapData } from "../catalog.ts";
import { pageMetadata } from "./metadata.ts";
import { buildRobotsTxt } from "./robots.ts";
import { buildSitemapXml } from "./sitemap.ts";

const ORIGIN = "https://sitio.example";

describe("buildRobotsTxt", () => {
  it("fuera de producción bloquea todo", () => {
    for (const env of ["local", "staging"] as const) expect(buildRobotsTxt(demoSiteA, ORIGIN, env)).toBe("User-agent: *\nDisallow: /\n");
  });

  it("en producción excluye exactamente carrito, pago, búsqueda y pedido de cada comercio", () => {
    for (const site of [demoSiteA, demoSiteB]) {
      const disallowed = buildRobotsTxt(site, ORIGIN, "production")
        .split("\n")
        .filter((l) => l.startsWith("Disallow: "))
        .map((l) => l.slice("Disallow: ".length));
      const r = site.routes;
      expect(disallowed).toEqual(["/api/", r.cart, r.checkout, r.search, r.orderPrefix]);
    }
    const txt = buildRobotsTxt(demoSiteA, ORIGIN, "production");
    expect(txt).toContain("Allow: /\n");
    expect(txt).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  });
});

const dataB: SitemapData = {
  categories: [{ slug: "tazas", name: "Tazas", parentSlug: null, description: null, image: null }],
  products: [{ slug: "jarra-demo", name: "Jarra", sku: "DEMO-B", priceLabel: "Bs 100,00", inStock: true, categorySlugs: ["tazas"], images: [] }],
};

describe("buildSitemapXml", () => {
  it("lista las páginas indexables, la tienda, las categorías y los productos con las direcciones del comercio", () => {
    const xml = buildSitemapXml(demoSiteB, dataB, ORIGIN);
    expect(xml).toContain(`<loc>${ORIGIN}/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/catalogo/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/catalogo/tazas/</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/articulo/jarra-demo/</loc>`);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it("no repite direcciones y omite las páginas con `seo.index` falso", () => {
    const hidden: Site = { ...demoSiteA, pages: demoSiteA.pages.map((p, i) => (i === 1 ? { ...p, seo: { ...p.seo, index: false } } : p)) };
    const xml = buildSitemapXml(hidden, { categories: [], products: [] }, ORIGIN);
    expect(xml).not.toContain(`${ORIGIN}${demoSiteA.pages[1]!.path}<`);
    const locs = xml.match(/<loc>[^<]*<\/loc>/g) ?? [];
    expect(new Set(locs).size).toBe(locs.length);
  });

  it("escapa el XML y omite identificadores inválidos", () => {
    const xml = buildSitemapXml(demoSiteA, { categories: [{ slug: "a&b", name: "x", parentSlug: null, description: null, image: null }], products: [] }, "https://x.example/?a=1&b=<2>");
    expect(xml).toContain("&amp;");
    expect(xml).toContain("&lt;2&gt;");
    expect(xml).not.toContain("a&b");
  });

  it("no contiene direcciones de otro comercio", () => {
    const xml = buildSitemapXml(demoSiteB, dataB, ORIGIN);
    for (const old of ["/tienda/", "/carrito/", "/pago/", "/buscar/", "/product/", "/product-category/"]) expect(xml).not.toContain(old);
  });
});

describe("pageMetadata", () => {
  const index = (m: ReturnType<typeof pageMetadata>) => (m.robots as { index: boolean }).index;
  const page = demoSiteA.pages.find((p) => p.seo.title !== undefined)!;

  it("el título es absoluto y sale de la plantilla del comercio", () => {
    const m = pageMetadata(demoSiteA, { kind: "page", page }, "production");
    expect(m.title).toEqual({ absolute: demoSiteA.seo.titleTemplate.replace("%s", () => page.seo.title!) });
    expect(m.description).toBe(page.seo.description ?? demoSiteA.seo.defaultDescription);
  });

  it("una página sin título usa el título por omisión", () => {
    const bare = { ...page, seo: { index: true } };
    expect(pageMetadata(demoSiteA, { kind: "page", page: bare }, "production").title).toEqual({ absolute: demoSiteA.seo.defaultTitle });
  });

  it("un título con «$&» no se interpreta como patrón de reemplazo", () => {
    const tricky = { ...page, seo: { ...page.seo, title: "Oferta $& $1" } };
    const m = pageMetadata({ ...demoSiteA, seo: { ...demoSiteA.seo, titleTemplate: "%s | Demo" } }, { kind: "page", page: tricky }, "production");
    expect(m.title).toEqual({ absolute: "Oferta $& $1 | Demo" });
  });

  it("solo se indexa en producción y si la página lo pide", () => {
    const indexable = { ...page, seo: { ...page.seo, index: true } };
    const hidden = { ...page, seo: { ...page.seo, index: false } };
    expect(index(pageMetadata(demoSiteA, { kind: "page", page: indexable }, "production"))).toBe(true);
    expect(index(pageMetadata(demoSiteA, { kind: "page", page: indexable }, "staging"))).toBe(false);
    expect(index(pageMetadata(demoSiteA, { kind: "page", page: indexable }, "local"))).toBe(false);
    expect(index(pageMetadata(demoSiteA, { kind: "page", page: hidden }, "production"))).toBe(false);
  });

  it("las rutas de sistema y «no encontrada»", () => {
    expect(pageMetadata(demoSiteA, { kind: "system", key: "shop" }, "production").title).toEqual({
      absolute: demoSiteA.seo.titleTemplate.replace("%s", () => demoSiteA.systemPages.shop.seo.title ?? demoSiteA.systemPages.shop.title),
    });
    expect(index(pageMetadata(demoSiteA, { kind: "system", key: "shop" }, "production"))).toBe(true);
    for (const key of ["cart", "checkout", "search", "orderPrefix", "productPrefix", "productCategoryPrefix"] as const) {
      expect(index(pageMetadata(demoSiteA, { kind: "system", key }, "production"))).toBe(false);
    }
    const nf = pageMetadata(demoSiteA, { kind: "notFound" }, "production");
    expect(nf.title).toEqual({ absolute: demoSiteA.seo.defaultTitle });
    expect(index(nf)).toBe(false);
  });
});

describe("producto y categoría: metadatos y mapa del sitio", () => {
  const index = (m: ReturnType<typeof pageMetadata>) => (m.robots as { index: boolean }).index;
  const productRoute = { kind: "system" as const, key: "productPrefix" as const, slug: "chal-demo" };
  const categoryRoute = { kind: "system" as const, key: "productCategoryPrefix" as const, slug: "chales" };

  it("el producto lleva su nombre como título y se indexa solo en producción", async () => {
    const { view } = await loadPageData(demoSiteA, productRoute, demoCatalogA);
    const m = pageMetadata(demoSiteA, productRoute, "production", view);
    expect(m.title).toEqual({ absolute: demoSiteA.seo.titleTemplate.replace("%s", () => "Chal de ejemplo") });
    expect(m.description).toBe(demoSiteA.seo.defaultDescription);
    expect(index(m)).toBe(true);
    for (const env of ["staging", "local"] as const) expect(index(pageMetadata(demoSiteA, productRoute, env, view))).toBe(false);
  });

  it("la categoría lleva su nombre y la descripción de la plantilla del comercio", async () => {
    const { view } = await loadPageData(demoSiteA, categoryRoute, demoCatalogA);
    const m = pageMetadata(demoSiteA, categoryRoute, "production", view);
    expect(m.title).toEqual({ absolute: demoSiteA.seo.titleTemplate.replace("%s", () => "Chales") });
    expect(m.description).toBe(demoSiteA.systemPages.productCategory.descriptionTemplate.replace("{category}", () => "Chales"));
    expect(index(m)).toBe(true);
  });

  it("sin los datos del catálogo, o «no encontrado», no se indexa y usa el título por omisión", () => {
    expect(index(pageMetadata(demoSiteA, productRoute, "production"))).toBe(false);
    expect(index(pageMetadata(demoSiteA, categoryRoute, "production", { kind: "none" }))).toBe(false);
    const nf = pageMetadata(demoSiteA, { kind: "notFound" }, "production", { kind: "missing" });
    expect(nf.title).toEqual({ absolute: demoSiteA.seo.defaultTitle });
    expect(index(nf)).toBe(false);
  });

  it("la búsqueda nunca se indexa ni lleva el texto buscado en el título", async () => {
    const route = { kind: "system" as const, key: "search" as const };
    const { view } = await loadPageData(demoSiteA, route, demoCatalogA, "chal");
    const m = pageMetadata(demoSiteA, route, "production", view);
    expect(index(m)).toBe(false);
    expect(JSON.stringify(m)).not.toContain("chal");
  });

  it("el mapa del sitio de cada comercio lista su catálogo con sus direcciones", async () => {
    const xmlA = buildSitemapXml(demoSiteA, await loadSitemapData(demoCatalogA), ORIGIN);
    for (const p of ["/tienda/", "/product-category/chales/", "/product-category/mantas/", "/product/chal-demo/", "/product/manta-demo/"]) expect(xmlA).toContain(`<loc>${ORIGIN}${p}</loc>`);
    const xmlB = buildSitemapXml(demoSiteB, await loadSitemapData(demoCatalogB), ORIGIN);
    for (const p of ["/catalogo/", "/catalogo/tazas/", "/articulo/jarra-demo/"]) expect(xmlB).toContain(`<loc>${ORIGIN}${p}</loc>`);
    expect(xmlB).not.toContain("/product/");
  });
});
