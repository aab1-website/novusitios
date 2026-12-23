import { describe, expect, it } from "vitest";
import type { CartItems } from "./cotizacion.ts";
import { CartItemsSchema, GroupedCartItemsSchema, QuoteRequestSchema, quoteCart } from "./cotizacion.ts";
import { demoCommerceA, demoCommerceC } from "./fixtures/index.ts";

describe("CartItemsSchema", () => {
  it("acepta líneas válidas", () => {
    expect(CartItemsSchema.safeParse([{ slug: "chal-demo", quantity: 2 }]).success).toBe(true);
  });

  it.each([0, 11, 1.5, -1])("rechaza la cantidad %s", (quantity) => {
    expect(CartItemsSchema.safeParse([{ slug: "chal-demo", quantity }]).success).toBe(false);
  });

  it("rechaza 31 líneas y un carrito vacío", () => {
    const line = { slug: "chal-demo", quantity: 1 };
    expect(CartItemsSchema.safeParse(Array.from({ length: 31 }, () => line)).success).toBe(false);
    expect(CartItemsSchema.safeParse(Array.from({ length: 30 }, () => line)).success).toBe(true);
    expect(CartItemsSchema.safeParse([]).success).toBe(false);
  });

  // Mutante documentado: si `quoteCart` tomara el precio de la entrada, el navegador podría fijarlo.
  // Esta prueba lo impide en el borde: cualquier campo extra (por ejemplo `priceCents`) se rechaza.
  it("rechaza un precio enviado por el navegador", () => {
    expect(CartItemsSchema.safeParse([{ slug: "chal-demo", quantity: 1, priceCents: 1 }]).success).toBe(false);
  });
});

describe("GroupedCartItemsSchema: el tope de 10 es por producto, no por línea", () => {
  const line = (slug: string, quantity: number) => ({ slug, quantity });

  it("suma las líneas que repiten un producto y conserva el orden", () => {
    expect(GroupedCartItemsSchema.parse([line("chal-demo", 4), line("manta-demo", 1), line("chal-demo", 6)])).toEqual([line("chal-demo", 10), line("manta-demo", 1)]);
  });

  it.each([
    ["dos líneas", [line("chal-demo", 6), line("chal-demo", 5)]],
    ["once líneas de una unidad", Array.from({ length: 11 }, () => line("chal-demo", 1))],
  ])("rechaza más de 10 unidades repartidas en %s", (_name, items) => {
    expect(CartItemsSchema.safeParse(items).success).toBe(true);
    expect(GroupedCartItemsSchema.safeParse(items).success).toBe(false);
  });

  it("sigue rechazando lo que rechaza CartItemsSchema", () => {
    for (const items of [[], [line("chal-demo", 11)], Array.from({ length: 31 }, (_, i) => line(`p${i}`, 1))]) expect(GroupedCartItemsSchema.safeParse(items).success).toBe(false);
  });

  it("el cuerpo de la petición no admite montos", () => {
    const items = [line("chal-demo", 1)];
    expect(QuoteRequestSchema.safeParse({ items }).success).toBe(true);
    expect(QuoteRequestSchema.safeParse({ items, totalCents: 1 }).success).toBe(false);
    expect(QuoteRequestSchema.safeParse({ items: [{ ...items[0], priceCents: 1 }] }).success).toBe(false);
  });
});

describe("quoteCart", () => {
  it("ignora un precio que llegue en la entrada: el precio sale solo del catálogo", () => {
    const items = [{ slug: "chal-demo", quantity: 2, priceCents: 1 }] as unknown as CartItems;
    const quote = quoteCart(demoCommerceA, items);
    expect(quote.lines[0]?.unitPriceCents).toBe(demoCommerceA.products.find((p) => p.slug === "chal-demo")?.priceCents);
    expect(quote.totalCents).toBe(quote.lines[0]!.unitPriceCents * 2);
  });

  it("lanza si el total deja de ser un entero seguro o es negativo", () => {
    const huge = { ...demoCommerceA, products: demoCommerceA.products.map((p) => ({ ...p, inStock: true, priceCents: Number.MAX_SAFE_INTEGER })) };
    expect(() => quoteCart(huge, [{ slug: "chal-demo", quantity: 10 }])).toThrow("entero válido");
    expect(() => quoteCart(demoCommerceA, [{ slug: "chal-demo", quantity: -3 }])).toThrow("entero válido");
  });

  it("cotiza en centavos y avisa del producto agotado", () => {
    const items = CartItemsSchema.parse([
      { slug: "chal-demo", quantity: 2 },
      { slug: "manta-demo", quantity: 1 },
    ]);
    const quote = quoteCart(demoCommerceA, items);
    expect(quote.totalCents).toBe(20000);
    expect(quote.lines).toEqual([{ slug: "chal-demo", name: "Chal de ejemplo", quantity: 2, unitPriceCents: 10000, subtotalCents: 20000 }]);
    expect(quote.issues).toEqual([{ slug: "manta-demo", message: "El producto no está a la venta en este momento." }]);
  });

  it("avisa de un producto inexistente", () => {
    const quote = quoteCart(demoCommerceA, [{ slug: "no-existe", quantity: 1 }]);
    expect(quote).toEqual({ lines: [], issues: [{ slug: "no-existe", message: "El producto ya no está disponible." }], totalCents: 0 });
  });

  it("usa el precio del catálogo de cada comercio", () => {
    const items = [{ slug: "chal-demo", quantity: 1 }];
    expect(quoteCart(demoCommerceA, items).totalCents).toBe(10000);
    expect(quoteCart(demoCommerceC, items).totalCents).toBe(20000);
  });

  it("no pierde precisión con 30 líneas de 10 unidades", () => {
    const catalog = { ...demoCommerceA, products: [{ ...demoCommerceA.products[0]!, priceCents: 99_999_999_999 }] };
    const items = CartItemsSchema.parse(Array.from({ length: 30 }, () => ({ slug: "chal-demo", quantity: 10 })));
    const quote = quoteCart(catalog, items);
    expect(quote.totalCents).toBe(99_999_999_999 * 300);
    expect(Number.isSafeInteger(quote.totalCents)).toBe(true);
  });
});
