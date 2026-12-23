// Catálogos ficticios. Ningún dato real de un comercio.
import type { ValidCatalog } from "../catalogo.ts";

const image = (name: string) => ({ src: `/imagenes/${name}.jpg`, alt: name, width: 800, height: 1000 });

/** Comercio A: chales y mantas. `manta-demo` está agotada. */
export const demoCommerceA: ValidCatalog = {
  categories: [
    { slug: "chales", name: "Chales", parentSlug: null, description: "Chales de muestra", image: null },
    { slug: "mantas", name: "Mantas", parentSlug: null, description: null, image: null },
  ],
  products: [
    { slug: "chal-demo", name: "Chal de muestra", sku: "CHAL-001", priceCents: 10000, inStock: true, categorySlugs: ["chales"], images: [image("chal-demo")] },
    { slug: "manta-demo", name: "Manta de muestra", sku: "MANTA-001", priceCents: 25050, inStock: false, categorySlugs: ["mantas"], images: [image("manta-demo")] },
  ],
};

/** Comercio B: tazas y una jarra. */
export const demoCommerceB: ValidCatalog = {
  categories: [{ slug: "tazas", name: "Tazas", parentSlug: null, description: null, image: null }],
  products: [{ slug: "jarra-demo", name: "Jarra de muestra", sku: "JARRA-001", priceCents: 12345, inStock: true, categorySlugs: ["tazas"], images: [image("jarra-demo")] }],
};

/** Comercio C: los mismos identificadores que A con otros precios (la colisión más dura para caché y catálogo). */
export const demoCommerceC: ValidCatalog = {
  categories: demoCommerceA.categories.map((category) => ({ ...category })),
  products: [
    { ...demoCommerceA.products[0]!, priceCents: 20000 },
    { ...demoCommerceA.products[1]!, priceCents: 30000 },
  ],
};
