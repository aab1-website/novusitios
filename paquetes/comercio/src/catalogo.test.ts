import { describe, expect, it } from "vitest";
import { validateCatalog } from "./catalogo.ts";
import { demoCommerceA, demoCommerceB, demoCommerceC } from "./fixtures/index.ts";

const clone = <T,>(value: T): T => structuredClone(value);

describe("validateCatalog", () => {
  it("acepta los catálogos ficticios sin descartar nada", () => {
    for (const data of [demoCommerceA, demoCommerceB, demoCommerceC]) {
      const result = validateCatalog(data);
      expect(result.discarded).toEqual([]);
      expect(result.catalog.products.length).toBe(data.products.length);
    }
  });

  it("acepta un producto sin foto (lista de imágenes vacía)", () => {
    const { catalog, discarded } = validateCatalog(demoCommerceA);
    expect(catalog.products[0]!.images).toEqual([]);
    expect(discarded).toEqual([]);
  });

  it("descarta un producto sin el campo de imágenes y conserva los demás", () => {
    const raw = clone(demoCommerceA);
    delete (raw.products[0] as { images?: unknown }).images;
    const { catalog, discarded } = validateCatalog(raw);
    expect(catalog.products.map((p) => p.slug)).toEqual(["manta-demo"]);
    expect(discarded).toHaveLength(1);
    expect(discarded[0]).toMatchObject({ kind: "product", index: 0 });
  });

  it.each([1.5, -1, Number.MAX_SAFE_INTEGER + 1, Number.NaN, 10_000_000_001])("descarta el precio %s", (priceCents) => {
    const raw = clone(demoCommerceA);
    raw.products[0]!.priceCents = priceCents;
    const { catalog, discarded } = validateCatalog(raw);
    expect(catalog.products.map((p) => p.slug)).toEqual(["manta-demo"]);
    expect(discarded).toHaveLength(1);
  });

  it("descarta un slug con mayúscula", () => {
    const raw = clone(demoCommerceA);
    raw.products[0]!.slug = "Chal-demo";
    expect(validateCatalog(raw).catalog.products).toHaveLength(1);
  });

  it("descarta campos extra (strictObject)", () => {
    const raw = { ...clone(demoCommerceA), products: [{ ...demoCommerceA.products[0]!, extra: 1 }] };
    expect(validateCatalog(raw).catalog.products).toHaveLength(0);
  });

  it("descarta slugs repetidos y deja el primero", () => {
    const raw = clone(demoCommerceA);
    raw.products.push({ ...raw.products[0]!, priceCents: 1 });
    raw.categories.push({ ...raw.categories[0]!, name: "Otra" });
    const { catalog, discarded } = validateCatalog(raw);
    expect(catalog.products).toHaveLength(2);
    expect(catalog.products[0]!.priceCents).toBe(10000);
    expect(catalog.categories).toHaveLength(2);
    expect(discarded.map((d) => d.kind)).toEqual(["category", "product"]);
  });

  it("descarta productos con categorías desconocidas", () => {
    const raw = clone(demoCommerceA);
    raw.products[0]!.categorySlugs = ["no-existe"];
    const { catalog, discarded } = validateCatalog(raw);
    expect(catalog.products.map((p) => p.slug)).toEqual(["manta-demo"]);
    expect(discarded[0]!.reason).toBe("Categoría desconocida");
  });

  it.each(["https://otro.example/x.jpg", "//otro.example/x.jpg", "/a b.jpg", "/a\\b.jpg"])("descarta la imagen %s", (src) => {
    const raw = clone(demoCommerceA);
    raw.products[0]!.images = [{ src: "/imagenes/muestra.jpg", alt: "muestra", width: 800, height: 1000 }];
    expect(validateCatalog(raw).catalog.products).toHaveLength(2);
    raw.products[0]!.images[0]!.src = src;
    expect(validateCatalog(raw).catalog.products).toHaveLength(1);
  });

  it("descarta la imagen con un `alt` sin NFC y conserva la que está en NFC", () => {
    const raw = clone(demoCommerceA);
    raw.products[0]!.images = [{ src: "/imagenes/muestra.jpg", alt: "cerámica".normalize("NFC"), width: 800, height: 1000 }];
    expect(validateCatalog(raw).discarded).toEqual([]);
    raw.products[0]!.images[0]!.alt = "cerámica".normalize("NFD");
    const { catalog, discarded } = validateCatalog(raw);
    expect(catalog.products.map((p) => p.slug)).toEqual(["manta-demo"]);
    expect(discarded[0]!.reason).toContain("NFC");
  });

  it("tolera entradas que no son un catálogo", () => {
    for (const raw of [null, undefined, 3, "x", [], { categories: "x", products: 4 }]) {
      expect(validateCatalog(raw).catalog).toEqual({ categories: [], products: [] });
    }
  });
});
