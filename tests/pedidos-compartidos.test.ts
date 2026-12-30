import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrderError, OrderStateError } from "@novusitios/comercio";
import { createMemoryOrderStore, type TenantOrderState } from "@novusitios/comercio/almacen-pedidos";
import { POST as createRoute } from "@/app/api/pedidos/route";
import { GET as readRoute } from "@/app/api/pedidos/[ref]/route";
import { POST as payRoute } from "@/app/api/pedidos/[ref]/simular-pago/route";

// Pedidos con el almacén compartido, vistos desde la aplicación: el paquete se sustituye por un almacén en memoria común a las
// «instancias». El de Firestore se prueba contra el emulador en `paquetes/almacen/src/pedidos.emulador.test.ts`.

const shared = vi.hoisted(() => ({
  kind: "firestore" as "memoria" | "firestore",
  /** Fallo o cuelgue que cada prueba provoca en una operación. */
  mode: "normal" as "normal" | "caida" | "colgado",
  /** Código gRPC del fallo que provoca `caida`. */
  code: undefined as number | undefined,
  onDiscard: undefined as ((causa: string) => void) | undefined,
  outside: 0,
  calls: [] as { name: string; outside: boolean; tenantId?: string }[],
  states: new Map<string, unknown>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/contexto-limpio", () => ({
  outsideRequest: <T>(task: () => T): T => {
    shared.outside += 1;
    try {
      return task();
    } finally {
      shared.outside -= 1;
    }
  },
}));
vi.mock("@/lib/tenancy/origen", () => ({ storeKind: () => shared.kind }));
// Los comercios siguen en memoria: solo los pedidos y los límites se comportan como con Firestore.
vi.mock("@/lib/tenancy/almacen", async (importOriginal) => {
  const { createMemoryStore } = await import("@/lib/tenancy/almacen-memoria");
  const { testRecords } = await import("@/lib/tenancy/datos-prueba");
  let store: ReturnType<typeof createMemoryStore> | undefined;
  return {
    ...(await importOriginal<typeof import("@/lib/tenancy/almacen")>()),
    getStore: async () => (store ??= createMemoryStore(await testRecords("staging"), "staging")),
  };
});
vi.mock("@novusitios/almacen", () => {
  const record = (name: string, tenantId?: string) => shared.calls.push({ name, outside: shared.outside > 0, tenantId });
  return {
    STATE_DATABASE: "plataforma-estado",
    createClient: () => (record("createClient"), {}),
    readSharedSalt: async () => Buffer.alloc(32),
    createSharedLimiter: () => async (_scope: string, _key: string, _max: number, windowMs: number, now: number) => ({ admitted: true, count: 1, expiresAt: now + windowMs }),
    createFirestoreOrderStore: (_db: unknown, tenantId: string, options?: { onDiscard?: (causa: string) => void }) => {
      shared.onDiscard = options?.onDiscard;
      record("createFirestoreOrderStore", tenantId);
      let state = shared.states.get(tenantId) as TenantOrderState | undefined;
      if (state === undefined) shared.states.set(tenantId, (state = { orders: new Map(), idempotency: new Map() }));
      const store = createMemoryOrderStore(tenantId, state);
      const operation =
        <A, R>(name: string, run: (input: A) => Promise<R>) =>
        (input: A): Promise<R> => {
          record(name, tenantId);
          if (shared.mode === "caida") return Promise.reject(Object.assign(new Error("fallo con persona@demo.example"), { code: shared.code }));
          if (shared.mode === "colgado") return new Promise<never>(() => {});
          return run(input);
        };
      const replay = (keyHash: string, fingerprint: string, now: number) => operation("replay", () => store.replay(keyHash, fingerprint, now))(undefined);
      return { replay, create: operation("create", store.create), get: operation("get", store.get), save: operation("save", store.save) };
    },
  };
});

const customer = { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" };
const HOST = "demo-a.example";
let ips = 0;

function post(url: string, body: unknown, headers: Record<string, string> = {}, host = HOST) {
  return new Request(url, {
    method: "POST",
    headers: { host, origin: `https://${host}`, "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ips}`, ...headers },
    body: JSON.stringify(body),
  });
}
const create = (key: string = crypto.randomUUID(), quantity = 1, host = HOST) =>
  createRoute(post("http://interno.invalid/api/pedidos/", { items: [{ slug: "chal-demo", quantity }], customer }, { "idempotency-key": key }, host));
const context = (ref: string) => ({ params: Promise.resolve({ ref }) });
const read = (ref: string, token: string, host = HOST) =>
  readRoute(new Request(`http://interno.invalid/api/pedidos/${ref}/`, { headers: { host, "x-forwarded-for": `198.51.100.${++ips}`, "x-pedido-token": token } }), context(ref));
const pay = (ref: string, token: string) => payRoute(post(`http://interno.invalid/api/pedidos/${ref}/simular-pago/`, {}, { "x-pedido-token": token }), context(ref));
const placed = async (response: Response) => (await response.json()) as { order: { ref: string; status: string }; token: string };

const logged: string[] = [];

beforeEach(() => {
  vi.stubEnv("APP_ENV", "staging");
  shared.kind = "firestore";
  shared.mode = "normal";
  shared.code = undefined;
  shared.calls.length = 0;
  shared.states.clear();
  logged.length = 0;
  for (const name of ["novusitios.limite.compartido", "novusitios.pedidos.compartidos"]) delete (globalThis as { [key: symbol]: unknown })[Symbol.for(name)];
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.join(" ")));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("pedidos de prueba con el almacén compartido", () => {
  it("el cliente, el almacén y cada operación corren fuera del contexto de la petición, con el comercio del host", async () => {
    const { order, token } = await placed(await create());
    expect((await read(order.ref, token)).status).toBe(200);
    expect((await pay(order.ref, token)).status).toBe(200);
    // La consulta de la clave solo ocurre si la cotización ya no se puede pedir.
    expect((await createRoute(post("http://interno.invalid/api/pedidos/", { items: [{ slug: "manta-demo", quantity: 1 }], customer }, { "idempotency-key": crypto.randomUUID() }))).status).toBe(409);
    expect(new Set(shared.calls.map((call) => call.name))).toEqual(new Set(["createClient", "createFirestoreOrderStore", "create", "replay", "get", "save"]));
    expect(shared.calls.filter((call) => !call.outside)).toEqual([]);
    expect(shared.calls.filter((call) => call.name === "createClient")).toHaveLength(1);
    expect(new Set(shared.calls.flatMap((call) => (call.tenantId === undefined ? [] : [call.tenantId])))).toEqual(new Set(["demo-a"]));
  });

  it("cada comercio crea y lee en su propio almacén", async () => {
    for (const host of [HOST, "demo-c.example"]) {
      const created = await create(crypto.randomUUID(), 1, host);
      expect(created.status, host).toBe(201);
      const { order, token } = await placed(created);
      expect((await read(order.ref, token, host)).status, host).toBe(200);
    }
    expect(new Set(shared.calls.flatMap((call) => (call.tenantId === undefined ? [] : [call.tenantId])))).toEqual(new Set(["demo-a", "demo-c"]));
  });

  it("repetir la clave devuelve el mismo pedido, otro cuerpo da 409 y otro comercio no lo ve", async () => {
    const key = crypto.randomUUID();
    const first = await placed(await create(key));
    const again = await create(key);
    expect(again.status).toBe(200);
    expect(await placed(again)).toEqual(first);
    expect((await create(key, 2)).status).toBe(409);
    expect((await read(first.order.ref, first.token, "demo-c.example")).status).toBe(404);
  });

  it("sin lugar responde 429", async () => {
    const { MAX_ORDERS } = await import("@novusitios/comercio");
    const orders = new Map(Array.from({ length: MAX_ORDERS }, (_, i) => [`relleno-${i}`, { createdAt: new Date().toISOString() }]));
    shared.states.set("demo-a", { orders, idempotency: new Map() });
    const response = await create();
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: "Hay demasiados pedidos de prueba. Intente más tarde." });
  });

  it("si Firestore falla, las tres rutas dan 503 sin guardar en la instancia ni registrar datos", async () => {
    const { order, token } = await placed(await create());
    const { stateFor } = await import("@/lib/tenancy/pedidos-memoria");
    shared.mode = "caida";
    for (const response of [await create(), await read(order.ref, token), await pay(order.ref, token)]) {
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: "Los pedidos de prueba no están disponibles en este momento. Intente más tarde." });
    }
    expect(stateFor("demo-a").orders.size).toBe(0);
    expect(logged).toContain(JSON.stringify({ severity: "ERROR", message: "Pedidos de prueba no disponibles", tenantId: "demo-a", causa: "otro" }));
    expect(logged.join(" ")).not.toContain("persona@demo.example");
  });

  it("una operación que no responde da 503 al vencer el plazo", async () => {
    await create();
    shared.mode = "colgado";
    vi.useFakeTimers();
    const pending = create();
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await pending).status).toBe(503);
    expect(logged).toContain(JSON.stringify({ severity: "ERROR", message: "Pedidos de prueba no disponibles", tenantId: "demo-a", causa: "plazo" }));
  });

  it("con 100 operaciones sin respuesta, la siguiente da 503 sin llamar a Firestore", async () => {
    const { orderStoreFor } = await import("@/lib/tenancy/pedidos");
    const store = orderStoreFor("demo-a");
    await store.get("ped-000000000000");
    shared.mode = "colgado";
    vi.useFakeTimers();
    const hung = Array.from({ length: 100 }, () => store.get("ped-000000000000").catch((error: unknown) => error));
    await vi.advanceTimersByTimeAsync(10_000);
    await Promise.all(hung);
    const before = shared.calls.length;
    // Vencieron el plazo, pero siguen sin respuesta: se rechaza sin avanzar el reloj.
    await expect(store.get("ped-000000000000")).rejects.toMatchObject({ status: 503 });
    expect(shared.calls).toHaveLength(before);
    expect(logged).toContain(JSON.stringify({ severity: "ERROR", message: "Pedidos de prueba no disponibles", tenantId: "demo-a", causa: "tope" }));
  });

  it.each([
    [7, "permiso"],
    [10, "contencion"],
    [14, "otro"],
  ])("el código %i se registra con la causa %s, sin el mensaje del error", async (code, causa) => {
    const { orderStoreFor } = await import("@/lib/tenancy/pedidos");
    Object.assign(shared, { mode: "caida", code });
    await expect(orderStoreFor("demo-a").get("ped-000000000000")).rejects.toMatchObject({ status: 503 });
    expect(logged).toEqual([JSON.stringify({ severity: "ERROR", message: "Pedidos de prueba no disponibles", tenantId: "demo-a", causa })]);
  });

  it("un pedido de otro comercio, pedido guardar o leído, se registra como ERROR con la causa comercio", async () => {
    const { orderStoreFor } = await import("@/lib/tenancy/pedidos");
    const store = orderStoreFor("demo-a");
    const { order } = await placed(await create());
    const stored = (await store.get(order.ref))!;
    const entry = JSON.stringify({ severity: "ERROR", message: "Pedidos de prueba no disponibles", tenantId: "demo-a", causa: "comercio" });
    logged.length = 0;
    await expect(store.save({ ...stored, tenantId: "demo-c" })).rejects.toMatchObject({ status: 503 });
    shared.onDiscard!("comercio");
    shared.onDiscard!("documento");
    expect(logged).toEqual([entry, entry, entry.replace('"comercio"', '"documento"')]);
  });

  it.each(["firestore", "memoria"] as const)("al llegar al tope queda un solo WARNING por ventana (%s)", async (kind) => {
    shared.kind = kind;
    const { MAX_ORDERS } = await import("@novusitios/comercio");
    const full = () => ({ orders: new Map(Array.from({ length: MAX_ORDERS }, (_, i) => [`relleno-${i}`, { createdAt: new Date().toISOString() }])), idempotency: new Map() });
    // Sin las ventanas de avisos anteriores.
    (globalThis as { __novusitiosAmbitos?: Map<string, unknown> }).__novusitiosAmbitos?.clear();
    const { stateFor } = await import("@/lib/tenancy/pedidos-memoria");
    Object.assign(stateFor("demo-b"), full());
    shared.states.set("demo-b", full());
    const { orderStoreFor } = await import("@/lib/tenancy/pedidos");
    const store = orderStoreFor("demo-b");
    const input = { keyHash: "k", fingerprint: "f", nonce: Buffer.alloc(32), now: Date.now(), order: { tenantId: "demo-b", ref: "ped-000000000000" } as never };
    for (let i = 0; i < 3; i++) await expect(store.create(input)).rejects.toMatchObject({ status: 429 });
    expect(logged).toEqual([JSON.stringify({ severity: "WARNING", message: "Tope de pedidos de prueba alcanzado", tenantId: "demo-b" })]);
  });

  it("los errores del propio pedido llegan como tales", async () => {
    const { orderStoreFor } = await import("@/lib/tenancy/pedidos");
    const store = orderStoreFor("demo-a");
    const { order, token } = await placed(await create());
    const stored = (await store.get(order.ref))!;
    await pay(order.ref, token);
    await expect(store.save({ ...stored, status: "expired" })).rejects.toThrow(OrderStateError);
    await expect(store.save({ ...stored, ref: "ped-zzzzzzzzzzzz" })).rejects.toThrow(OrderError);
  });

  it("con memoria no se usa el paquete", async () => {
    shared.kind = "memoria";
    // El comercio se arma una vez por proceso: hay que cargar la aplicación de nuevo, como en otro arranque.
    vi.resetModules();
    const { POST } = await import("@/app/api/pedidos/route");
    const response = await POST(post("http://interno.invalid/api/pedidos/", { items: [{ slug: "chal-demo", quantity: 1 }], customer }, { "idempotency-key": crypto.randomUUID() }));
    expect(response.status).toBe(201);
    expect(shared.calls).toEqual([]);
  });

  it("en producción las rutas siguen en 404 sin tocar Firestore", async () => {
    vi.stubEnv("APP_ENV", "production");
    for (const response of [await create(), await read("ped-000000000000", "a".repeat(43)), await pay("ped-000000000000", "a".repeat(43))]) expect(response.status).toBe(404);
    expect(shared.calls).toEqual([]);
  });
});
