import { describe, expect, it } from "vitest";
import { IdempotencyKeySchema, PlaceOrderRequestSchema, toPublicOrder, type Order } from "./pedido.ts";

const customer = { name: "Persona Ficticia", email: "persona@demo.example", phone: "+591 70000000" };
const items = [{ slug: "chal-demo", quantity: 2 }];
const parse = (value: unknown) => PlaceOrderRequestSchema.safeParse(value).success;

describe("esquemas del pedido", () => {
  it("rechaza campos de monto en la entrada", () => {
    expect(parse({ items, customer })).toBe(true);
    expect(parse({ items: [{ ...items[0], priceCents: 1 }], customer })).toBe(false);
    expect(parse({ items, customer, totalCents: 1 })).toBe(false);
  });

  it("valida nombre, correo y teléfono en sus bordes", () => {
    const withCustomer = (change: Partial<typeof customer>) => parse({ items, customer: { ...customer, ...change } });
    expect(withCustomer({ name: "ab" })).toBe(false);
    expect(withCustomer({ name: "abc" })).toBe(true);
    expect(withCustomer({ name: "a".repeat(120) })).toBe(true);
    expect(withCustomer({ name: "a".repeat(121) })).toBe(false);
    const email = (length: number) => `${"a".repeat(60)}@${"b".repeat(length - 61 - ".example".length - 62)}.${"c".repeat(61)}.example`;
    expect(email(161)).toHaveLength(161);
    expect(withCustomer({ email: email(160) })).toBe(true);
    expect(withCustomer({ email: email(161) })).toBe(false);
    expect(withCustomer({ email: "sin-arroba" })).toBe(false);
    expect(withCustomer({ phone: "70000abc" })).toBe(false);
    expect(withCustomer({ phone: "12345" })).toBe(false);
  });

  it("agrupa las líneas repetidas y rechaza más de 10 unidades de un producto", () => {
    const repeated = (a: number, b: number) => ({ items: [{ slug: "chal-demo", quantity: a }, { slug: "chal-demo", quantity: b }], customer });
    expect(PlaceOrderRequestSchema.parse(repeated(2, 3)).items).toEqual([{ slug: "chal-demo", quantity: 5 }]);
    expect(parse(repeated(5, 6))).toBe(false);
  });

  it("la clave de idempotencia es un UUID v4", () => {
    expect(IdempotencyKeySchema.safeParse("3f0c8d2e-1b4a-4c5d-8e9f-0a1b2c3d4e5f").success).toBe(true);
    expect(IdempotencyKeySchema.safeParse("clave").success).toBe(false);
  });

  it("toPublicOrder no expone datos personales ni el hash", () => {
    const order: Order = {
      ref: "ped-000000000000",
      tenantId: "demo-a",
      status: "pending_payment",
      createdAt: new Date(0).toISOString(),
      lines: [],
      totalCents: 100,
      customer,
      accessTokenHash: "0".repeat(64),
      payment: { transactionId: "sim-0", amountCents: 100, expiresAt: new Date(0).toISOString(), paidAt: null, simulated: true },
    };
    expect(Object.keys(toPublicOrder(order)).sort()).toEqual(["createdAt", "lines", "payment", "ref", "status", "totalCents"]);
  });
});
