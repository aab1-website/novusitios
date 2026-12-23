// Catálogos ficticios. Ningún dato real de un comercio. A y B repiten los datos de `@novusitios/render/fixtures`.
import type { ValidCatalog } from "../catalogo.ts";

/** Comercio A: chales y mantas. `manta-demo` está agotada. Sin imágenes: `public/` no tiene archivos. */
export const demoCommerceA: ValidCatalog = {
  categories: [
    { slug: "chales", name: "Chales", parentSlug: null, description: "Piezas de ejemplo", image: null },
    { slug: "mantas", name: "Mantas", parentSlug: null, description: null, image: null },
  ],
  products: [
    { slug: "chal-demo", name: "Chal de ejemplo", sku: "DEMO-001", priceCents: 10000, inStock: true, categorySlugs: ["chales"], images: [] },
    { slug: "manta-demo", name: "Manta de ejemplo", sku: "DEMO-002", priceCents: 25050, inStock: false, categorySlugs: ["mantas", "chales"], images: [] },
  ],
};

/** Comercio B: tazas y una jarra. */
export const demoCommerceB: ValidCatalog = {
  categories: [{ slug: "tazas", name: "Tazas", parentSlug: null, description: null, image: null }],
  products: [{ slug: "jarra-demo", name: "Jarra de ejemplo", sku: "DEMO-003", priceCents: 12345, inStock: true, categorySlugs: ["tazas"], images: [] }],
};

/** Comercio C: los mismos identificadores que A con otros precios (la colisión más dura para caché y catálogo). */
export const demoCommerceC: ValidCatalog = {
  categories: demoCommerceA.categories.map((category) => ({ ...category })),
  products: [
    { ...demoCommerceA.products[0]!, priceCents: 20000 },
    { ...demoCommerceA.products[1]!, priceCents: 30000 },
  ],
};
