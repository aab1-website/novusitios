import { describe, expect, it } from "vitest";
import { createMemoryOrderStore } from "./almacen-pedidos.ts";
import { demoCommerceA } from "./fixtures/index.ts";
import { CommerceAuthError, createSimulatedCommerce } from "./simulado.ts";

const base = { data: demoCommerceA, apiKey: "valor-ficticio-a", expectedApiKey: "valor-ficticio-a", env: "staging", tenantId: "demo-a", orders: createMemoryOrderStore("demo-a") };
const lead = { subject: "Consulta", name: "Persona Ficticia", email: "persona@example.com", message: "Mensaje de prueba" };

describe("createSimulatedCommerce", () => {
  it("lanza en producción", () => {
    expect(() => createSimulatedCommerce({ ...base, env: "production" })).toThrow("El comercio simulado no se usa en producción");
    for (const env of ["PRODUCTION", "prod", "", " staging", "otro"]) {
      expect(() => createSimulatedCommerce({ ...base, env })).toThrow("El comercio simulado no se usa en producción");
    }
    expect(() => createSimulatedCommerce({ ...base, env: "local" })).not.toThrow();
  });

  it("lanza CommerceAuthError con la clave vacía, aunque la esperada también lo esté", () => {
    expect(() => createSimulatedCommerce({ ...base, apiKey: "", expectedApiKey: "" })).toThrow(CommerceAuthError);
    expect(() => createSimulatedCommerce({ ...base, apiKey: "valor-ficticio-a2" })).toThrow(CommerceAuthError);
  });

  it("lanza CommerceAuthError con una clave ajena", () => {
    expect(() => createSimulatedCommerce({ ...base, apiKey: "valor-ficticio-c" })).toThrow(CommerceAuthError);
  });

  it("entrega el catálogo y cotiza", async () => {
    const commerce = createSimulatedCommerce(base);
    expect(await commerce.catalog()).toBe(demoCommerceA);
    expect((await commerce.quote([{ slug: "chal-demo", quantity: 3 }])).totalCents).toBe(30000);
  });

  it("cuenta los mensajes sin guardarlos", async () => {
    const commerce = createSimulatedCommerce(base);
    const other = createSimulatedCommerce(base);
    expect(commerce.leadCount()).toBe(0);
    await commerce.createLead(lead);
    await commerce.createLead({ ...lead, phone: "59170000000" });
    expect(commerce.leadCount()).toBe(2);
    expect(other.leadCount()).toBe(0);
  });

  it("guarda copias del pedido y solo entrega y cambia los de su comercio", async () => {
    const orders = { orders: new Map(), idempotency: new Map() };
    const commerce = createSimulatedCommerce({ ...base, orders: createMemoryOrderStore("demo-a", orders, () => 0), clock: () => 0 });
    const other = createSimulatedCommerce({ ...base, orders: createMemoryOrderStore("demo-c", orders, () => 0), tenantId: "demo-c" });
    const quote = await commerce.quote([{ slug: "chal-demo", quantity: 1 }]);
    const customer = { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" };
    const payment = { transactionId: "sim-0", amountCents: 10000, expiresAt: new Date(1000).toISOString(), paidAt: null, simulated: true as const };
    const input = { ref: "ped-000000000000", quote, customer, accessTokenHash: "0".repeat(64), payment, idempotency: { keyHash: "k1", fingerprint: "f", nonce: Buffer.alloc(32), now: 0 } };
    const { order: created } = await commerce.createOrder(input);
    expect(created).toMatchObject({ tenantId: "demo-a", status: "pending_payment", totalCents: 10000, createdAt: new Date(0).toISOString() });
    await expect(commerce.createOrder({ ...input, idempotency: { ...input.idempotency, keyHash: "k2" } })).rejects.toThrow("La referencia del pedido ya existe");
    created.totalCents = 1;
    expect((await commerce.getOrder(input.ref))?.totalCents).toBe(10000);
    expect(await other.getOrder(input.ref)).toBeNull();
    await expect(other.saveOrder(created)).rejects.toThrow("El pedido no es de este comercio");
    await expect(other.saveOrder({ ...created, tenantId: "demo-c" })).rejects.toThrow("El pedido no es de este comercio");
    await commerce.saveOrder({ ...created, status: "paid" });
    for (const status of ["expired", "pending_payment", "paid"] as const) await expect(commerce.saveOrder({ ...created, status })).rejects.toThrow("El pedido ya no admite cambios");
    expect((await commerce.getOrder(input.ref))?.status).toBe("paid");
  });
});
