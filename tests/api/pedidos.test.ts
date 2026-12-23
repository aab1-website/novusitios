import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/pedidos/[ref]/route";
import { POST as SIMULATE } from "@/app/api/pedidos/[ref]/simular-pago/route";
import { POST } from "@/app/api/pedidos/route";

// API de pedidos de prueba: candado de producción, comercio por `Host`, montos del servidor y sin datos personales.

vi.mock("server-only", () => ({}));
const stateSpy = vi.fn();
vi.mock("@/lib/tenancy/pedidos-memoria", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/tenancy/pedidos-memoria")>();
  return {
    stateFor: (tenantId: string) => {
      stateSpy(tenantId);
      return original.stateFor(tenantId);
    },
  };
});
// Simula que producción ya tiene comercios (llegan con el bloque 5): así solo el candado cierra las rutas.
const forced = vi.hoisted(() => ({ productionTenant: false }));
vi.mock("@/lib/tenancy/resolucion", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/tenancy/resolucion")>();
  return {
    ...original,
    resolveTenantByHost: async (host: string | null, env?: "staging") =>
      forced.productionTenant ? { ...(await original.resolveTenantByHost(host, "staging"))!, env: "production" } : original.resolveTenantByHost(host, env),
  };
});

const customer = { name: "Persona Ficticia", email: "persona@demo.example", phone: "+591 70000000" };
const ITEMS = [{ slug: "chal-demo", quantity: 1 }];

type Options = { host?: string; body?: unknown; raw?: string; ip?: string; key?: string | null; headers?: Record<string, string> };

let ips = 0;
/** Una IP distinta por llamada, para que el límite de una prueba no alcance a otra. */
const freshIp = () => `198.51.100.${++ips}`;

function base(host: string, ip: string, headers: Record<string, string>): Record<string, string> {
  return { host, origin: `https://${host}`, "content-type": "application/json", "x-forwarded-for": ip, ...headers };
}

function create({ host = "demo-a.example", body = { items: ITEMS, customer }, raw, ip = freshIp(), key = crypto.randomUUID(), headers = {} }: Options = {}): Promise<Response> {
  return POST(
    new Request("http://interno.invalid/api/pedidos/", {
      method: "POST",
      headers: base(host, ip, { ...(key === null ? {} : { "idempotency-key": key }), ...headers }),
      body: raw ?? JSON.stringify(body),
    }),
  );
}

const context = (ref: string) => ({ params: Promise.resolve({ ref }) });
const read = (ref: string, token: string, { host = "demo-a.example", ip = freshIp() }: Options = {}) =>
  GET(new Request(`http://interno.invalid/api/pedidos/${ref}/`, { headers: { host, "x-forwarded-for": ip, "x-pedido-token": token } }), context(ref));
const simulate = (ref: string, token: string, { host = "demo-a.example", ip = freshIp(), headers = {}, raw = "{}" }: Options = {}) =>
  SIMULATE(new Request(`http://interno.invalid/api/pedidos/${ref}/simular-pago/`, { method: "POST", headers: base(host, ip, { "x-pedido-token": token, ...headers }), body: raw }), context(ref));

type Created = { order: { ref: string; totalCents: number; totalLabel: string; status: string }; token: string };
const placed = async (options: Options = {}): Promise<Created> => (await (await create(options)).json()) as Created;

const REF = "ped-000000000000";
const TOKEN = "a".repeat(43);

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("APP_ENV", "staging");
  forced.productionTenant = false;
  stateSpy.mockClear();
});

describe("API de pedidos de prueba", () => {
  it.each(["production", undefined, "PRODUCTION"])("en producción las tres rutas dan 404 y no tocan el estado (APP_ENV %s)", async (env) => {
    vi.stubEnv("APP_ENV", env);
    for (const response of [await create(), await read(REF, TOKEN), await simulate(REF, TOKEN)]) {
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(stateSpy).not.toHaveBeenCalled();
  });

  it("con comercios en producción, las tres rutas siguen en 404 por el candado", async () => {
    vi.stubEnv("APP_ENV", "production");
    forced.productionTenant = true;
    for (const response of [await create(), await read(REF, TOKEN), await simulate(REF, TOKEN)]) expect(response.status).toBe(404);
    expect(stateSpy).not.toHaveBeenCalled();
  });

  it("host desconocido en producción da 404", async () => {
    vi.stubEnv("APP_ENV", "production");
    expect((await create({ host: "ajeno.invalid" })).status).toBe(404);
  });

  it("Host de C cobra 20000 por chal-demo y Host de A 10000", async () => {
    const a = await create({ host: "demo-a.example" });
    const c = await create({ host: "demo-c.example", headers: { "x-forwarded-host": "demo-a.example" } });
    expect([a.status, c.status]).toEqual([201, 201]);
    expect(((await a.json()) as Created).order).toMatchObject({ totalCents: 10000, totalLabel: "Bs 100,00" });
    expect(((await c.json()) as Created).order).toMatchObject({ totalCents: 20000, totalLabel: "Bs 200,00" });
  });

  it("repetir con la misma clave devuelve el mismo pedido con 200", async () => {
    const key = crypto.randomUUID();
    const first = await create({ key });
    const second = await create({ key });
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.headers.get("idempotent-replayed")).toBe("true");
    expect(((await second.json()) as Created).order.ref).toBe(((await first.json()) as Created).order.ref);
    expect((await create({ key, body: { items: [{ slug: "chal-demo", quantity: 2 }], customer } })).status).toBe(409);
  });

  it("un producto agotado da 409 con los problemas", async () => {
    const response = await create({ body: { items: [{ slug: "manta-demo", quantity: 1 }], customer } });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ issues: [{ slug: "manta-demo" }] });
  });

  it.each(["https://ajeno.invalid", "null"])("Origin ajeno da 403 (%s)", async (origin) => {
    expect((await create({ headers: { origin } })).status).toBe(403);
    expect((await simulate(REF, TOKEN, { headers: { origin } })).status).toBe(403);
  });

  it("sin Origin solo pasa una petición marcada como del mismo origen", async () => {
    const without = (site: string | null) => {
      const headers = new Headers({ host: "demo-a.example", "content-type": "application/json", "x-forwarded-for": freshIp(), "idempotency-key": crypto.randomUUID(), "x-pedido-token": TOKEN });
      if (site !== null) headers.set("sec-fetch-site", site);
      return headers;
    };
    const post = (site: string | null) => POST(new Request("http://interno.invalid/api/pedidos/", { method: "POST", headers: without(site), body: JSON.stringify({ items: ITEMS, customer }) }));
    const pay = (site: string | null) => SIMULATE(new Request(`http://interno.invalid/api/pedidos/${REF}/simular-pago/`, { method: "POST", headers: without(site), body: "{}" }), context(REF));
    for (const site of [null, "none", "same-site", "cross-site"]) {
      expect((await post(site)).status, String(site)).toBe(403);
      expect((await pay(site)).status, String(site)).toBe(403);
    }
    expect((await post("same-origin")).status).toBe(201);
    expect((await pay("same-origin")).status).toBe(404);
  });

  it("sin idempotency-key da 400", async () => {
    for (const key of [null, "no-es-un-uuid"]) {
      const response = await create({ key });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Falta la clave de idempotencia" });
    }
  });

  it("la petición 7 en 10 minutos da 429", async () => {
    const ip = "192.0.2.60";
    for (let i = 0; i < 6; i++) expect((await create({ ip })).status).toBe(201);
    expect((await create({ ip })).status).toBe(429);
    expect((await create({ ip, host: "demo-c.example" })).status).toBe(201);
  });

  it("el estado admite 60 por minuto y simular 10 cada 10 minutos", async () => {
    for (let i = 0; i < 60; i++) expect((await read(REF, TOKEN, { ip: "192.0.2.61" })).status).toBe(404);
    expect((await read(REF, TOKEN, { ip: "192.0.2.61" })).status).toBe(429);
    for (let i = 0; i < 10; i++) expect((await simulate(REF, TOKEN, { ip: "192.0.2.62" })).status).toBe(404);
    expect((await simulate(REF, TOKEN, { ip: "192.0.2.62" })).status).toBe(429);
  });

  it("con la configuración de saltos inválida, las tres rutas dan 500 sin detalle y sin almacenarse", async () => {
    vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", "cero");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const response of [await create(), await read(REF, TOKEN), await simulate(REF, TOKEN)]) {
      expect(response.status).toBe(500);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ error: "Error interno" });
    }
    expect(JSON.stringify(error.mock.calls)).not.toContain("NOVUSITIOS");
    expect(stateSpy).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it("un cuerpo de 9 KiB da 413", async () => {
    expect((await create({ raw: "x".repeat(9 * 1024) })).status).toBe(413);
  });

  it("un cuerpo que no es JSON da 400", async () => {
    expect((await create({ raw: "{" })).status).toBe(400);
  });

  it("text/plain da 415", async () => {
    expect((await create({ headers: { "content-type": "text/plain" } })).status).toBe(415);
  });

  it("simular pago exige JSON y un objeto vacío, y sin él no paga", async () => {
    const { order, token } = await placed();
    expect((await simulate(order.ref, token, { headers: { "content-type": "text/plain" } })).status).toBe(415);
    for (const raw of ['{"amountCents":1}', "[]", "null", '"{}"']) expect((await simulate(order.ref, token, { raw })).status, raw).toBe(422);
    for (const raw of ["", "{"]) expect((await simulate(order.ref, token, { raw })).status, raw).toBe(400);
    expect((await simulate(order.ref, token, { raw: " ".repeat(9 * 1024) })).status).toBe(413);
    expect(((await (await read(order.ref, token)).json()) as Created).order.status).toBe("pending_payment");
  });

  it("priceCents en el cuerpo da 422", async () => {
    const response = await create({ body: { items: [{ ...ITEMS[0], priceCents: 1 }], customer } });
    expect(response.status).toBe(422);
    const data = (await response.json()) as { issues: object[] };
    expect(data.issues.map((issue) => Object.keys(issue).sort())).toEqual([["message", "path"]]);
    expect((await create({ body: { items: ITEMS, customer, totalCents: 1 } })).status).toBe(422);
  });

  it("simular pago deja el pedido en paid y el total no cambia", async () => {
    const { order, token } = await placed({ host: "demo-c.example" });
    const host = "demo-c.example";
    const paid = await simulate(order.ref, token, { host });
    expect(paid.status).toBe(200);
    expect(((await paid.json()) as Created).order).toMatchObject({ status: "paid", totalCents: order.totalCents });
    expect(((await (await read(order.ref, token, { host })).json()) as Created).order.status).toBe("paid");
  });

  it("referencia o token mal formados, ajenos o de otro comercio dan el mismo 404", async () => {
    const { order, token } = await placed();
    const responses = [
      await read("ped-mal", token),
      await read(order.ref, "corto"),
      await read(order.ref, TOKEN),
      await read(REF, token),
      await read(order.ref, token, { host: "demo-c.example" }),
      await simulate("ped-mal", token),
      await simulate(order.ref, TOKEN),
    ];
    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Pedido no encontrado" });
    }
  });

  it("un pedido desalojado entre leerlo y pagarlo da 404, no 500", async () => {
    const { order, token } = await placed();
    const { stateFor } = await import("@/lib/tenancy/pedidos-memoria");
    const orders = stateFor("demo-a").orders;
    const original = orders.get.bind(orders);
    // La primera consulta (la lectura autorizada) lo entrega y lo quita: al guardar ya no está.
    const get = vi.spyOn(orders, "get").mockImplementationOnce((ref) => {
      const found = original(ref);
      orders.delete(ref);
      return found;
    });
    const response = await simulate(order.ref, token);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Pedido no encontrado" });
    get.mockRestore();
  });

  it("la respuesta GET no contiene el correo ni el nombre", async () => {
    const { order, token } = await placed();
    const text = await (await read(order.ref, token)).text();
    for (const value of [customer.email, customer.name, customer.phone, token, "accessTokenHash", "tenantId", "customer"]) expect(text).not.toContain(value);
  });

  it("los registros no contienen nombre, correo, teléfono, token ni clave", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const key = crypto.randomUUID();
    const { order, token } = await placed({ key });
    await read(order.ref, token);
    await simulate(order.ref, token);
    const repository = await import("@/lib/tenancy/repositorio");
    const failing = vi.spyOn(repository, "getCheckout").mockImplementationOnce(() => {
      throw new Error(customer.email);
    });
    expect((await create()).status).toBe(500);
    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    for (const value of [customer.name, customer.email, customer.phone, token, key]) expect(logged).not.toContain(value);
    expect(spies[0]!.mock.calls).toEqual([[JSON.stringify({ severity: "INFO", message: "Pedido de prueba creado", tenantId: "demo-a", ref: order.ref, totalCents: 10000 })]]);
    expect(spies[3]!.mock.calls).toEqual([[JSON.stringify({ severity: "ERROR", message: "Fallo en pedidos", tenantId: "demo-a" })]]);
    failing.mockRestore();
    spies.forEach((spy) => spy.mockRestore());
  });
});
