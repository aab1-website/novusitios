import { loadPageData, type CatalogReader } from "@novusitios/render";
import { demoCatalogA, demoCatalogB } from "@novusitios/render/fixtures";
import { describe, expect, it, vi } from "vitest";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { getCatalogReader, getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

// El catálogo de los comercios de prueba entrega lo mismo que se veía antes del acceso único a datos (`demoCatalogA` y
// `demoCatalogB`), y todo SKU que un sitio de prueba destaca existe en el catálogo de su comercio.

vi.mock("server-only", () => ({}));

const open = async (tenant: string) => (await resolveTenantByHost(`${tenant}.example`, "staging"))!;

async function snapshot(catalog: CatalogReader) {
  const roots = await catalog.rootCategories();
  const listed = await Promise.all(roots.map((c) => catalog.productsByCategory(c.slug)));
  return {
    roots,
    categories: await Promise.all(roots.map((c) => catalog.categoryBySlug(c.slug))),
    listed,
    products: await Promise.all(listed.flat().map((p) => catalog.productBySlug(p.slug))),
    bySku: await catalog.productsBySkus(listed.flat().map((p) => p.sku)),
  };
}

describe("catálogo de los comercios de prueba", () => {
  it.each([
    ["demo-a", demoCatalogA],
    ["demo-b", demoCatalogB],
  ])("%s entrega las mismas categorías, productos y precios que el catálogo del render", async (tenant, expected) => {
    const actual = await snapshot(await getCatalogReader(await open(tenant)));
    expect(actual.roots.length).toBeGreaterThan(0);
    expect(actual).toEqual(await snapshot(expected));
  });

  it("los destacados de cada página de A se cargan igual que con el catálogo del render", async () => {
    const ctx = await open("demo-a");
    const site = await getSite(ctx);
    let featured = 0;
    for (const page of site.pages) {
      const actual = await loadPageData(site, { kind: "page", page }, await getCatalogReader(ctx));
      expect(actual.featured, page.path).toEqual((await loadPageData(site, { kind: "page", page }, demoCatalogA)).featured);
      featured += [...actual.featured.values()].flat().length;
    }
    expect(featured).toBeGreaterThan(0);
  });

  it("todo SKU citado por un bloque de destacados existe en el catálogo del mismo comercio", async () => {
    let cited = 0;
    for (const { config } of await testRecords("staging")) {
      const ctx = await open(config.tenantId);
      const catalog = await getCatalogReader(ctx);
      for (const page of (await getSite(ctx)).pages) {
        for (const block of page.blocks) {
          if (block.type !== "featuredProducts") continue;
          const found = (await catalog.productsBySkus(block.skus)).map((p) => p.sku);
          expect(block.skus.filter((sku) => !found.includes(sku)), `${config.tenantId} ${page.path}`).toEqual([]);
          cited += block.skus.length;
        }
      }
    }
    expect(cited).toBeGreaterThan(0);
  });
});
