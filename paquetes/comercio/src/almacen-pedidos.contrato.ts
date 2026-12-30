// Contrato común de `OrderStore`: lo corren la implementación en memoria y la de Firestore.
import { describe, expect, it } from "vitest";
import { IDEMPOTENCY_TTL_MS, MAX_ORDERS, ORDER_TTL_MS, type NewOrder, type OrderStore } from "./almacen-pedidos.ts";
import type { Order } from "./pedido.ts";

export const NOW = 1_800_000_000_000;

/** Referencia ficticia con la forma válida; `n` la hace distinta. */
export const orderRef = (n: number) => `ped-${String(n).padStart(12, "0")}`;

export function newOrder(tenantId: string, n: number, { keyHash = `clave-${n}`, fingerprint = "cuerpo", now = NOW }: { keyHash?: string; fingerprint?: string; now?: number } = {}): NewOrder {
  const order: Order = {
    ref: orderRef(n),
    tenantId,
    status: "pending_payment",
    createdAt: new Date(now).toISOString(),
    lines: [{ slug: "chal-demo", name: "Chal de ejemplo", quantity: 1, unitPriceCents: 10000, subtotalCents: 10000 }],
    totalCents: 10000,
    customer: { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" },
    accessTokenHash: "0".repeat(64),
    payment: { transactionId: `sim-${n}`, amountCents: 10000, expiresAt: new Date(now + 60_000).toISOString(), paidAt: null, simulated: true },
  };
  return { keyHash, fingerprint, order, nonce: Buffer.alloc(32, n % 256), now };
}

const paid = (order: Order, at: number): Order => ({ ...order, status: "paid", payment: { ...order.payment, paidAt: new Date(at).toISOString() } });

/**
 * `open` entrega una implementación del comercio sobre datos comunes (cada llamada, como otra instancia); `fill` deja al
 * comercio con `count` pedidos vigentes.
 */
export function orderStoreContract(open: (tenantId: string, clock: () => number) => OrderStore, fill: (tenantId: string, count: number) => Promise<void>) {
  const at = (now: number) => () => now;

  describe("contrato de OrderStore", () => {
    it("crea y otra instancia lee y paga el mismo pedido", async () => {
      const input = newOrder("demo-a", 1);
      expect(await open("demo-a", at(NOW)).create(input)).toEqual({ order: input.order, nonce: input.nonce, replayed: false });
      const other = open("demo-a", at(NOW));
      expect(await other.get(input.order.ref)).toEqual(input.order);
      await other.save(paid(input.order, NOW));
      expect((await open("demo-a", at(NOW)).get(input.order.ref))?.status).toBe("paid");
    });

    it("con una clave vigente devuelve el pedido como se creó; con otro cuerpo, 409", async () => {
      const first = newOrder("demo-a", 1);
      const store = open("demo-a", at(NOW));
      await store.create(first);
      await store.save(paid(first.order, NOW));
      const again = await open("demo-a", at(NOW)).create(newOrder("demo-a", 2, { keyHash: first.keyHash }));
      expect(again).toEqual({ order: first.order, nonce: first.nonce, replayed: true });
      await expect(store.create(newOrder("demo-a", 3, { keyHash: first.keyHash, fingerprint: "otro" }))).rejects.toMatchObject({ status: 409 });
      expect(await store.get(orderRef(2))).toBeNull();
      expect(await store.get(orderRef(3))).toBeNull();
    });

    it("`replay` devuelve el pedido de una clave vigente sin crear nada", async () => {
      const first = newOrder("demo-a", 1);
      expect(await open("demo-a", at(NOW)).replay(first.keyHash, "cuerpo", NOW)).toBeNull();
      await open("demo-a", at(NOW)).create(first);
      const other = open("demo-a", at(NOW));
      expect(await other.replay(first.keyHash, "cuerpo", NOW)).toEqual({ order: first.order, nonce: first.nonce, replayed: true });
      await expect(other.replay(first.keyHash, "otro", NOW)).rejects.toMatchObject({ status: 409 });
      expect(await open("demo-b", at(NOW)).replay(first.keyHash, "cuerpo", NOW)).toBeNull();
      const later = NOW + IDEMPOTENCY_TTL_MS;
      expect(await open("demo-a", at(later)).replay(first.keyHash, "cuerpo", later)).toBeNull();
    });

    it("la clave vence a los 10 minutos, aunque el pedido siga", async () => {
      const first = newOrder("demo-a", 1);
      await open("demo-a", at(NOW)).create(first);
      const later = NOW + IDEMPOTENCY_TTL_MS;
      const second = newOrder("demo-a", 2, { keyHash: first.keyHash, fingerprint: "otro", now: later });
      expect((await open("demo-a", at(later)).create(second)).replayed).toBe(false);
      expect(await open("demo-a", at(later)).get(first.order.ref)).not.toBeNull();
    });

    it("10 creaciones simultáneas con la misma clave dejan un solo pedido", async () => {
      const inputs = Array.from({ length: 10 }, (_, i) => newOrder("demo-a", i + 1, { keyHash: "misma" }));
      const settled = await Promise.allSettled(inputs.map((input) => open("demo-a", at(NOW)).create(input)));
      const done = settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      // Las que la contención abortó (código gRPC 10) repiten con su clave y reciben el mismo pedido.
      for (const result of settled) if (result.status === "rejected") expect(result.reason).toMatchObject({ code: 10 });
      expect(done.filter((result) => !result.replayed)).toHaveLength(1);
      const [winner] = done;
      expect(new Set(done.map((result) => result.order.ref))).toEqual(new Set([winner!.order.ref]));
      const again = await open("demo-a", at(NOW)).create(newOrder("demo-a", 11, { keyHash: "misma" }));
      expect(again.order.ref).toBe(winner!.order.ref);
      const found = await Promise.all(inputs.map((input) => open("demo-a", at(NOW)).get(input.order.ref)));
      expect(found.filter((order) => order !== null)).toHaveLength(1);
    });

    it("pagar y vencer a la vez dejan un solo estado final", async () => {
      const input = newOrder("demo-a", 1);
      const store = open("demo-a", at(NOW));
      await store.create(input);
      const settled = await Promise.allSettled([store.save(paid(input.order, NOW)), open("demo-a", at(NOW)).save({ ...input.order, status: "expired" })]);
      expect(settled.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const final = (await store.get(input.order.ref))!.status;
      expect(final).toBe(settled[0]!.status === "fulfilled" ? "paid" : "expired");
      for (const status of ["pending_payment", "expired", "paid"] as const) await expect(store.save({ ...input.order, status })).rejects.toThrow("El pedido ya no admite cambios");
    });

    it("un pedido de 24 horas no se sirve ni admite cambios", async () => {
      const input = newOrder("demo-a", 1);
      await open("demo-a", at(NOW)).create(input);
      expect(await open("demo-a", at(NOW + ORDER_TTL_MS - 1)).get(input.order.ref)).not.toBeNull();
      const late = open("demo-a", at(NOW + ORDER_TTL_MS));
      expect(await late.get(input.order.ref)).toBeNull();
      await expect(late.save(paid(input.order, NOW))).rejects.toMatchObject({ status: 404 });
    });

    it("cada comercio tiene sus pedidos y sus claves, aunque coincidan la clave y la referencia", async () => {
      const a = newOrder("demo-a", 1, { keyHash: "misma" });
      const b = newOrder("demo-b", 1, { keyHash: "misma", fingerprint: "otro" });
      expect((await open("demo-a", at(NOW)).create(a)).replayed).toBe(false);
      expect((await open("demo-b", at(NOW)).create(b)).replayed).toBe(false);
      expect((await open("demo-a", at(NOW)).get(a.order.ref))?.tenantId).toBe("demo-a");
      expect((await open("demo-b", at(NOW)).get(b.order.ref))?.tenantId).toBe("demo-b");
      const only = newOrder("demo-a", 2);
      await open("demo-a", at(NOW)).create(only);
      expect(await open("demo-b", at(NOW)).get(only.order.ref)).toBeNull();
      await expect(open("demo-b", at(NOW)).save(paid(only.order, NOW))).rejects.toThrow("El pedido no es de este comercio");
      await expect(open("demo-b", at(NOW)).save({ ...paid(only.order, NOW), tenantId: "demo-b" })).rejects.toThrow();
      await expect(open("demo-b", at(NOW)).create(newOrder("demo-a", 3))).rejects.toThrow("El pedido no es de este comercio");
      expect((await open("demo-a", at(NOW)).get(only.order.ref))?.status).toBe("pending_payment");
    });

    it("con 200 pedidos vigentes rechaza uno nuevo con 429, repite los que hay y no afecta a otro comercio", async () => {
      const first = newOrder("demo-a", 1);
      await open("demo-a", at(NOW)).create(first);
      await fill("demo-a", MAX_ORDERS - 1);
      const store = open("demo-a", at(NOW));
      await expect(store.create(newOrder("demo-a", 900))).rejects.toMatchObject({ status: 429 });
      expect((await store.create(newOrder("demo-a", 901, { keyHash: first.keyHash }))).replayed).toBe(true);
      expect(await store.get(first.order.ref)).not.toBeNull();
      expect((await open("demo-b", at(NOW)).create(newOrder("demo-b", 900))).replayed).toBe(false);
      // Vencidos, dejan lugar aunque sus documentos sigan.
      const later = NOW + ORDER_TTL_MS;
      expect((await open("demo-a", at(later)).create(newOrder("demo-a", 902, { now: later }))).replayed).toBe(false);
    });
  });
}
