import type { CatalogCategory, CatalogProduct, CatalogReader } from "../catalog.ts";
import { formatBobCents } from "../currency.ts";

type StaticCatalogData = { categories: readonly CatalogCategory[]; products: readonly CatalogProduct[] };

/** Catálogo en memoria para las pruebas y el demo: no consulta nada y no cambia. */
function createStaticCatalog({ categories, products }: StaticCatalogData): CatalogReader {
  return Object.freeze({
    rootCategories: async () => categories.filter((c) => c.parentSlug === null),
    childCategories: async (slug: string) => categories.filter((c) => c.parentSlug === slug),
    allProducts: async () => [...products],
    categoryBySlug: async (slug: string) => categories.find((c) => c.slug === slug) ?? null,
    productsByCategory: async (slug: string) => products.filter((p) => p.categorySlugs.includes(slug)),
    productBySlug: async (slug: string) => products.find((p) => p.slug === slug) ?? null,
    productsBySkus: async (skus: readonly string[]) => products.filter((p) => skus.includes(p.sku)),
    search: async (q: string) => {
      const needle = q.toLowerCase();
      return products.filter((p) => p.name.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle));
    },
  });
}

const category = (slug: string, name: string, description: string | null): CatalogCategory => ({ slug, name, parentSlug: null, description, image: null });

const product = (slug: string, name: string, sku: string, cents: number, inStock: boolean, categorySlugs: string[]): CatalogProduct => ({
  slug,
  name,
  sku,
  priceLabel: formatBobCents(cents),
  inStock,
  categorySlugs,
  images: [],
});

/** Catálogo ficticio del dato de prueba A: nombres, precios y existencias inventados. */
export const demoCatalogA: CatalogReader = createStaticCatalog({
  categories: [category("chales", "Chales", "Piezas de ejemplo"), category("mantas", "Mantas", null)],
  products: [
    product("chal-demo", "Chal de ejemplo", "DEMO-001", 10000, true, ["chales"]),
    product("manta-demo", "Manta de ejemplo", "DEMO-002", 25050, false, ["mantas", "chales"]),
  ],
});

/** Catálogo ficticio del dato de prueba B. */
export const demoCatalogB: CatalogReader = createStaticCatalog({
  categories: [category("tazas", "Tazas", null)],
  products: [product("jarra-demo", "Jarra de ejemplo", "DEMO-003", 12345, true, ["tazas"])],
});
