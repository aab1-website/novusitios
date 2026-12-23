import { afterEach, describe, expect, it, vi } from "vitest";
import type { TenantOrderState } from "@novusitios/comercio/servicio";
import { checkIsolation, testMedia } from "./suite";

// Aislamiento de los pedidos de prueba entre comercios.

vi.mock("server-only", () => ({}));

const customer = { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" };
const input = { items: [{ slug: "chal-demo", quantity: 1 }], customer };

async function load() {
  vi.resetModules();
  vi.stubEnv("APP_ENV", "staging");
  return {
    ...(await import("@/lib/tenancy/repositorio")),
    ...(await import("@/lib/tenancy/resolucion")),
    ...(await import("@/lib/tenancy/ruta-interna")),
  };
}

afterEach(() => {
  vi.doUnmock("@/lib/tenancy/pedidos-memoria");
  vi.doUnmock("@/lib/tenancy/datos-prueba");
  vi.unstubAllEnvs();
});

/** Los datos de prueba, con un registro de medios por comercio, como en `aislamiento.test.ts`. */
function withMedia() {
  vi.doMock("@/lib/tenancy/datos-prueba", async () => {
    const original = await vi.importActual<typeof import("@/lib/tenancy/datos-prueba")>("@/lib/tenancy/datos-prueba");
    return { testRecords: async (env: "staging") => (await original.testRecords(env)).map((r) => ({ ...r, media: testMedia(r.config.tenantId) })) };
  });
}

describe("aislamiento de los pedidos", () => {
  it("un pedido de A no se lee desde C con la misma referencia y token", async () => {
    const repo = await load();
    const a = (await repo.resolveTenantByHost("demo-a.example", "staging"))!;
    const c = (await repo.resolveTenantByHost("demo-c.example", "staging"))!;
    const { placed } = await repo.getCheckout(a).place(input, crypto.randomUUID());
    await expect(repo.getCheckout(c).read(placed.order.ref, placed.token)).rejects.toMatchObject({ status: 404, message: "Pedido no encontrado" });
    await expect(repo.getCheckout(c).pay(placed.order.ref, placed.token)).rejects.toMatchObject({ status: 404 });
    await expect(repo.getCheckout(a).read(placed.order.ref, placed.token)).resolves.toMatchObject({ status: "pending_payment" });
  }, 60_000);

  it("la misma clave de idempotencia en A y C crea dos pedidos distintos", async () => {
    const repo = await load();
    const key = crypto.randomUUID();
    const place = async (host: string) => repo.getCheckout((await repo.resolveTenantByHost(host, "staging"))!).place(input, key);
    const [a, c] = [await place("demo-a.example"), await place("demo-c.example")];
    expect(a.replayed || c.replayed).toBe(false);
    expect(a.placed.order.ref).not.toBe(c.placed.order.ref);
    expect([a.placed.order.totalCents, c.placed.order.totalCents]).toEqual([10000, 20000]);
  }, 60_000);

  // Mutante M2.
  it("si stateFor ignora el comercio, la prueba cruzada falla", async () => {
    withMedia();
    const shared: TenantOrderState = { orders: new Map(), idempotency: new Map() };
    vi.doMock("@/lib/tenancy/pedidos-memoria", () => ({ stateFor: () => shared }));
    const leaks = await checkIsolation(await load());
    expect(leaks).toContainEqual(expect.objectContaining({ kind: "fuga", area: "pedidos", tenant: "demo-c" }));
  }, 60_000);

  it("sin mutar, la comprobación no ve fugas de pedidos (control)", async () => {
    withMedia();
    expect(await checkIsolation(await load())).toEqual([]);
  }, 60_000);
});
