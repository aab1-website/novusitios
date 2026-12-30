import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createMemoryOrderStore, MAX_ORDERS, type TenantOrderState } from "./almacen-pedidos.ts";
import { demoCommerceA } from "./fixtures/index.ts";
import { createSimulatedPayments } from "./pagos-simulado.ts";
import { PlaceOrderRequestSchema } from "./pedido.ts";
import { placeOrder, readOrder, simulatePayment, type CheckoutDeps } from "./servicio.ts";
import { createSimulatedCommerce } from "./simulado.ts";

const customer = { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" };
const request = (slug = "chal-demo", quantity = 2) => PlaceOrderRequestSchema.parse({ items: [{ slug, quantity }], customer });

function setup() {
  let now = Date.parse("2026-01-01T00:00:00Z");
  const clock = () => now;
  const state: TenantOrderState = { orders: new Map(), idempotency: new Map() };
  const commerce = createSimulatedCommerce({ data: demoCommerceA, apiKey: "valor-ficticio-a", expectedApiKey: "valor-ficticio-a", env: "staging", tenantId: "demo-a", orders: createMemoryOrderStore("demo-a", state, clock), clock });
  const deps: CheckoutDeps = { commerce, payments: createSimulatedPayments({ env: "staging", clock }), tenantId: "demo-a", clock, random: randomBytes };
  return { deps, state, advance: (ms: number) => (now += ms) };
}

const error = async (promise: Promise<unknown>) => promise.then(
  () => null,
  (e: Error & { status?: number; issues?: unknown }) => ({ message: e.message, status: e.status, issues: e.issues }),
);

describe("servicio de pedidos", () => {
  it("el total lo decide el servidor", async () => {
    const { deps, state } = setup();
    const { placed, replayed } = await placeOrder(deps, request(), "k1");
    expect(replayed).toBe(false);
    expect(placed.order.totalCents).toBe(20000);
    expect(placed.order.payment.amountCents).toBe(20000);
    expect(placed.order.ref).toMatch(/^ped-[0-9a-hjkmnp-tv-z]{12}$/);
    expect(placed.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(state.orders.get(placed.order.ref))).not.toContain(placed.token);
  });

  it("un producto agotado impide el pedido con 409 e issues", async () => {
    const { deps, state } = setup();
    expect(await error(placeOrder(deps, request("manta-demo", 1), "k1"))).toEqual({
      message: "Hay productos del carrito que requieren atención",
      status: 409,
      issues: [{ slug: "manta-demo", message: "El producto no está a la venta en este momento." }],
    });
    expect(state.orders.size).toBe(0);
  });

  it("un total en cero no es cobrable", async () => {
    const { deps } = setup();
    const free = createSimulatedCommerce({ data: { ...demoCommerceA, products: [{ ...demoCommerceA.products[0]!, priceCents: 0 }] }, apiKey: "x", expectedApiKey: "x", env: "staging", tenantId: "demo-a", orders: createMemoryOrderStore("demo-a") });
    expect(await error(placeOrder({ ...deps, commerce: free }, request(), "k1"))).toMatchObject({ message: "El total del pedido no es cobrable", status: 422 });
  });

  it("sin líneas responde que el carrito está vacío", async () => {
    const { deps } = setup();
    expect(await error(placeOrder(deps, { items: [], customer }, "k1"))).toMatchObject({ message: "El carrito está vacío", status: 422 });
  });

  it("la misma clave y el mismo cuerpo devuelven el mismo pedido", async () => {
    const { deps, state } = setup();
    const first = await placeOrder(deps, request(), "k1");
    const second = await placeOrder(deps, request(), "k1");
    expect(second.replayed).toBe(true);
    expect(second.placed).toEqual(first.placed);
    expect(state.orders.size).toBe(1);
  });

  it("la misma clave con otro cuerpo da 409", async () => {
    const { deps } = setup();
    await placeOrder(deps, request(), "k1");
    expect(await error(placeOrder(deps, request("chal-demo", 3), "k1"))).toMatchObject({ message: "La clave de idempotencia ya se usó con otro pedido", status: 409 });
  });

  it("dos llamadas concurrentes con la misma clave crean un solo pedido", async () => {
    const { deps, state } = setup();
    const [a, b] = await Promise.all([placeOrder(deps, request(), "k1"), placeOrder(deps, request(), "k1")]);
    expect(a.placed).toEqual(b.placed);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(state.orders.size).toBe(1);
  });

  it("un fallo de cotización libera la clave", async () => {
    const { deps, state } = setup();
    const failing = { ...deps.commerce, quote: () => Promise.reject(new Error("fallo")) };
    await expect(placeOrder({ ...deps, commerce: failing }, request(), "k1")).rejects.toThrow("fallo");
    expect(state.idempotency.size).toBe(0);
    expect((await placeOrder(deps, request(), "k1")).replayed).toBe(false);
  });

  it("una referencia repetida se reintenta y, si sigue ocupada, falla", async () => {
    const { deps } = setup();
    const fixed = (n: number) => Buffer.alloc(n, 1);
    await placeOrder({ ...deps, random: fixed }, request(), "k1");
    await expect(placeOrder({ ...deps, random: fixed }, request(), "k2")).rejects.toThrow("referencia de pedido libre");
  });

  it("token ajeno y referencia inexistente dan el mismo 404", async () => {
    const { deps } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    const other = await placeOrder(deps, request(), "k2");
    const wrongToken = await error(readOrder(deps, placed.order.ref, other.placed.token));
    const missing = await error(readOrder(deps, "ped-zzzzzzzzzzzz", placed.token));
    const foreign = await error(readOrder({ ...deps, tenantId: "demo-c" }, placed.order.ref, placed.token));
    expect(wrongToken).toEqual({ message: "Pedido no encontrado", status: 404, issues: undefined });
    expect(missing).toEqual(wrongToken);
    expect(foreign).toEqual(wrongToken);
    expect(await error(simulatePayment(deps, placed.order.ref, other.placed.token))).toEqual(wrongToken);
    expect((await readOrder(deps, placed.order.ref, placed.token)).status).toBe("pending_payment");
  });

  it("el pedido vence a los 15 minutos", async () => {
    const { deps, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    advance(15 * 60_000);
    expect((await readOrder(deps, placed.order.ref, placed.token)).status).toBe("pending_payment");
    advance(1);
    expect((await readOrder(deps, placed.order.ref, placed.token)).status).toBe("expired");
    expect(await error(simulatePayment(deps, placed.order.ref, placed.token))).toMatchObject({ message: "El código de pago venció.", status: 409 });
  });

  it("un pedido pagado queda pagado y no vence", async () => {
    const { deps, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    expect((await simulatePayment(deps, placed.order.ref, placed.token)).status).toBe("paid");
    advance(60 * 60_000);
    expect(await simulatePayment(deps, placed.order.ref, placed.token)).toMatchObject({ status: "paid", totalCents: 20000 });
  });

  it("al leer no sirve un pedido de más de 24 horas y purga las claves vencidas", async () => {
    const { deps, state, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    advance(10 * 60_000);
    await readOrder(deps, placed.order.ref, placed.token);
    expect(state.idempotency.size).toBe(0);
    advance(24 * 60 * 60_000 - 10 * 60_000);
    expect(await error(readOrder(deps, placed.order.ref, placed.token))).toMatchObject({ status: 404 });
    expect(state.orders.size).toBe(0);
  });

  /** Comercio cuya siguiente lectura autorizada ejecuta `between` antes de entregar la copia, ya antigua. */
  function interleaved(deps: CheckoutDeps, between: () => Promise<unknown>): CheckoutDeps {
    let pending = true;
    const getOrder = async (ref: string) => {
      const copy = await deps.commerce.getOrder(ref);
      if (pending) {
        pending = false;
        await between();
      }
      return copy;
    };
    return { ...deps, commerce: { ...deps.commerce, getOrder } };
  }

  it("una lectura tardía no devuelve a vencido un pedido pagado entretanto", async () => {
    const { deps, state, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    const { ref } = placed.order;
    const late = interleaved(deps, async () => {
      await simulatePayment(deps, ref, placed.token);
      advance(15 * 60_000 + 1);
    });
    // La lectura tardía toma la copia pendiente; el pago ocurre antes del vencimiento y ella decide y escribe después.
    expect((await readOrder(late, ref, placed.token)).status).toBe("paid");
    expect(state.orders.get(ref)!.status).toBe("paid");
  });

  it("un pago que se escribe después del vencimiento no revive el pedido vencido", async () => {
    const { deps, state, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    const { ref } = placed.order;
    const saveOrder: CheckoutDeps["commerce"]["saveOrder"] = async (order) => {
      advance(15 * 60_000 + 1);
      await readOrder(deps, ref, placed.token);
      await deps.commerce.saveOrder(order);
    };
    expect(await error(simulatePayment({ ...deps, commerce: { ...deps.commerce, saveOrder } }, ref, placed.token))).toMatchObject({ message: "El código de pago venció.", status: 409 });
    expect(state.orders.get(ref)!.status).toBe("expired");
  });

  it("dos pagos cruzados conservan el primero", async () => {
    const { deps, state, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    const { ref } = placed.order;
    let first: string | null = null;
    const late = interleaved(deps, async () => {
      first = (await simulatePayment(deps, ref, placed.token)).payment.paidAt;
      advance(1000);
    });
    expect((await simulatePayment(late, ref, placed.token)).payment.paidAt).toBe(first);
    expect(state.orders.get(ref)!.payment.paidAt).toBe(first);
  });

  it.each([
    ["al pagar", (deps: CheckoutDeps, ref: string, token: string) => simulatePayment(deps, ref, token), 0],
    ["al vencer en una lectura", (deps: CheckoutDeps, ref: string, token: string) => readOrder(deps, ref, token), 15 * 60_000 + 1],
  ])("un pedido desalojado entre leerlo y guardarlo, %s, da 404", async (_case, act, later) => {
    const { deps, state, advance } = setup();
    const { placed } = await placeOrder(deps, request(), "k1");
    advance(later);
    const evicting = interleaved(deps, async () => state.orders.clear());
    expect(await error(act(evicting, placed.order.ref, placed.token))).toMatchObject({ message: "Pedido no encontrado", status: 404 });
    expect(state.orders.size).toBe(0);
  });

  it("no guarda el token ni la clave de idempotencia, y aun así repite la respuesta", async () => {
    const { deps, state } = setup();
    const key = crypto.randomUUID();
    const first = await placeOrder(deps, request(), key);
    const stored = JSON.stringify([[...state.idempotency], [...state.orders]]);
    expect(state.idempotency.size).toBe(1);
    expect(stored).not.toContain(first.placed.token);
    expect(stored).not.toContain(key);
    expect((await placeOrder(deps, request(), key)).placed.token).toBe(first.placed.token);
    expect((await placeOrder(deps, request(), crypto.randomUUID())).placed.token).not.toBe(first.placed.token);
  });

  it("la misma clave de idempotencia en dos comercios, y en dos pedidos del mismo, da tokens distintos", async () => {
    const { deps, advance } = setup();
    const key = crypto.randomUUID();
    const first = (await placeOrder(deps, request(), key)).placed;
    const otherTenant = (await placeOrder(setup().deps, request(), key)).placed;
    // Vencida la clave, la misma vuelve a crear un pedido.
    advance(10 * 60_000);
    const second = (await placeOrder(deps, request(), key)).placed;
    expect(second.order.ref).not.toBe(first.order.ref);
    expect(new Set([first.token, otherTenant.token, second.token]).size).toBe(3);
  });

  it("al llegar a 200 pedidos vigentes rechaza con 429 y no desaloja a ninguno", async () => {
    const { deps, state, advance } = setup();
    const first = (await placeOrder(deps, request(), "k0")).placed;
    for (let i = 1; i < MAX_ORDERS; i++) await placeOrder(deps, request(), `k${i}`);
    expect(await error(placeOrder(deps, request(), "otra"))).toMatchObject({ message: "Hay demasiados pedidos de prueba. Intente más tarde.", status: 429 });
    expect(state.orders.size).toBe(MAX_ORDERS);
    expect(state.orders.has(first.order.ref)).toBe(true);
    // Con el cupo lleno, repetir una clave vigente sigue devolviendo su pedido.
    expect((await placeOrder(deps, request(), "k0")).placed).toEqual(first);
    advance(24 * 60 * 60_000);
    expect((await placeOrder(deps, request(), "otra")).replayed).toBe(false);
  });

  it("repetir cuando el producto ya se agotó devuelve el pedido creado; con otro cuerpo, 409", async () => {
    const { deps, state } = setup();
    const first = await placeOrder(deps, request(), "k1");
    const soldOut = { ...deps, commerce: { ...deps.commerce, quote: async () => ({ lines: [], totalCents: 0, issues: [{ slug: "chal-demo", message: "Agotado" }] }) } };
    expect(await placeOrder(soldOut, request(), "k1")).toEqual({ placed: first.placed, replayed: true });
    expect(await error(placeOrder(soldOut, request("chal-demo", 3), "k1"))).toMatchObject({ message: "La clave de idempotencia ya se usó con otro pedido", status: 409 });
    expect(await error(placeOrder(soldOut, request(), "k2"))).toMatchObject({ message: "Hay productos del carrito que requieren atención", status: 409 });
    expect(state.orders.size).toBe(1);
  });

  it("repetir tras pagar devuelve la respuesta original", async () => {
    const { deps } = setup();
    const first = await placeOrder(deps, request(), "k1");
    await simulatePayment(deps, first.placed.order.ref, first.placed.token);
    expect((await placeOrder(deps, request(), "k1")).placed).toEqual(first.placed);
  });

  it("al escribir purga claves de 10 minutos y pedidos de 24 horas", async () => {
    const { deps, state, advance } = setup();
    const first = (await placeOrder(deps, request(), "k1")).placed;
    advance(10 * 60_000);
    expect((await placeOrder(deps, request(), "k1")).replayed).toBe(false);
    expect(state.idempotency.size).toBe(1);
    advance(24 * 60 * 60_000);
    await placeOrder(deps, request(), "k3");
    expect(state.orders.has(first.order.ref)).toBe(false);
    expect(state.orders.size).toBe(1);
  });
});
