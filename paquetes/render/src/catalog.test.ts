import { demoSiteA } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";
import { emptyCatalog, loadPageData, loadSitemapData, type CatalogCategory, type CatalogProduct, type CatalogReader } from "./catalog.ts";

const cat = (slug: string): CatalogCategory => ({ slug, name: slug, parentSlug: null, description: null, image: null });
const prod = (slug: string, categorySlugs: string[]): CatalogProduct => ({ slug, name: slug, sku: slug.toUpperCase(), priceLabel: "Bs 1,00", inStock: true, categorySlugs, images: [] });

describe("emptyCatalog", () => {
  it("no tiene nada y está congelado", async () => {
    expect(Object.isFrozen(emptyCatalog)).toBe(true);
    expect(await emptyCatalog.rootCategories()).toEqual([]);
    expect(await emptyCatalog.categoryBySlug("x")).toBeNull();
    expect(await emptyCatalog.productsByCategory("x")).toEqual([]);
    expect(await emptyCatalog.productBySlug("x")).toBeNull();
    expect(await emptyCatalog.productsBySkus(["A"])).toEqual([]);
    expect(await emptyCatalog.search("x")).toEqual([]);
  });
});

describe("loadPageData y loadSitemapData", () => {
  const reader: CatalogReader = {
    ...emptyCatalog,
    rootCategories: async () => [cat("uno"), cat("Mala Dirección"), cat("dos")],
    productsByCategory: async (slug) => (slug === "uno" ? [prod("p1", ["uno"]), prod("p2", ["uno", "dos"])] : [prod("p2", ["uno", "dos"])]),
  };

  it("la página carga las categorías raíz", async () => {
    expect((await loadPageData(demoSiteA, { kind: "notFound" }, reader)).rootCategories.map((c) => c.slug)).toEqual(["uno", "Mala Dirección", "dos"]);
  });

  it("el mapa toma las categorías válidas y sus productos sin repetir", async () => {
    const data = await loadSitemapData(reader);
    expect(data.categories.map((c) => c.slug)).toEqual(["uno", "dos"]);
    expect(data.products.map((p) => p.slug)).toEqual(["p1", "p2"]);
  });
});
