import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/carrito/cotizar/route";

// API de cotización: el comercio sale de `Host`, el precio del servidor y la entrada no admite montos.

vi.mock("server-only", () => ({}));

const ITEMS = [{ slug: "chal-demo", quantity: 2 }];

type Options = { host?: string; body?: unknown; raw?: string; ip?: string; headers?: Record<string, string> };

function call({ host = "demo-a.example", body = { items: ITEMS }, raw, ip = "203.0.113.1", headers = {} }: Options = {}): Promise<Response> {
  return POST(
    new Request("http://interno.invalid/api/carrito/cotizar/", {
      method: "POST",
      headers: { host, origin: `https://${host}`, "content-type": "application/json", "x-forwarded-for": ip, ...headers },
      body: raw ?? JSON.stringify(body),
    }),
  );
}

let ips = 0;
/** Una IP distinta por llamada, para que el límite de una prueba no alcance a otra. */
const freshIp = () => `198.51.100.${++ips}`;

beforeEach(() => {
  vi.stubEnv("APP_ENV", "staging");
});

describe("POST /api/carrito/cotizar/", () => {
  it.each([
    ["demo-a.example", "Bs 100,00", "Bs 200,00"],
    ["demo-c.example", "Bs 200,00", "Bs 400,00"],
  ])("con Host %s cotiza con los precios de ese comercio", async (host, unit, total) => {
    const response = await call({ host, ip: freshIp() });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      lines: [{ slug: "chal-demo", name: "Chal de ejemplo", quantity: 2, unitPriceLabel: unit, subtotalLabel: total }],
      issues: [],
      totalLabel: total,
    });
  });

  it("ignora la cabecera reenviada: manda `Host`", async () => {
    const response = await call({ host: "demo-a.example", headers: { "x-forwarded-host": "demo-c.example" }, ip: freshIp() });
    expect((await response.json()).totalLabel).toBe("Bs 200,00");
  });

  it("devuelve los problemas sin sumar el producto agotado ni el inexistente", async () => {
    const response = await call({ body: { items: [{ slug: "manta-demo", quantity: 1 }, { slug: "no-existe", quantity: 1 }] }, ip: freshIp() });
    expect(await response.json()).toEqual({
      lines: [],
      issues: [
        { slug: "manta-demo", message: "El producto no está a la venta en este momento." },
        { slug: "no-existe", message: "El producto ya no está disponible." },
      ],
      totalLabel: "Bs 0,00",
    });
  });

  it.each([
    ["un precio en la línea", { items: [{ slug: "chal-demo", quantity: 1, priceCents: 1 }] }],
    ["un total en la raíz", { items: ITEMS, totalCents: 1 }],
    ["11 unidades repartidas en dos líneas", { items: [{ slug: "chal-demo", quantity: 5 }, { slug: "chal-demo", quantity: 6 }] }],
    ["un carrito vacío", { items: [] }],
    ["otra forma", [1]],
  ])("rechaza con 422 %s", async (_name, body) => {
    const response = await call({ body, ip: freshIp() });
    expect(response.status).toBe(422);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it.each(["https://ajeno.invalid", "null", "https://demo-a.example.ajeno.invalid"])("el Origin %s da 403", async (origin) => {
    expect((await call({ headers: { origin }, ip: freshIp() })).status).toBe(403);
  });

  it("un cuerpo de 9 KiB da 413 y uno que no es JSON da 400", async () => {
    expect((await call({ raw: "x".repeat(9 * 1024), ip: freshIp() })).status).toBe(413);
    expect((await call({ raw: "{", ip: freshIp() })).status).toBe(400);
  });

  it("sin content-type de JSON da 415", async () => {
    expect((await call({ headers: { "content-type": "text/plain" }, ip: freshIp() })).status).toBe(415);
  });

  it("la petición 121 de un minuto da 429, sin afectar a otro comercio ni a otra IP", async () => {
    const ip = "192.0.2.50";
    for (let i = 0; i < 120; i++) expect((await call({ ip })).status).toBe(200);
    expect((await call({ ip })).status).toBe(429);
    expect((await call({ host: "demo-c.example", ip })).status).toBe(200);
    expect((await call({ ip: "192.0.2.51" })).status).toBe(200);
  }, 60_000);

  it("en producción un host sin comercio da 404", async () => {
    vi.stubEnv("APP_ENV", "production");
    expect((await call({ ip: freshIp() })).status).toBe(404);
  });

  it("un fallo interno da 500 y registra una línea sin la entrada ni el error", async () => {
    const repository = await import("@/lib/tenancy/repositorio");
    const failing = vi.spyOn(repository, "getCommerce").mockRejectedValueOnce(new Error("detalle reservado"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await call({ ip: freshIp() });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Error interno" });
    expect(log.mock.calls).toEqual([[JSON.stringify({ severity: "ERROR", message: "Fallo al cotizar", tenantId: "demo-a" })]]);
    failing.mockRestore();
    log.mockRestore();
  });

  it("una configuración de saltos inválida da 500 sin almacenar y sin detalle", async () => {
    vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", "0");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await call({ ip: freshIp() });
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Error interno" });
    expect(log.mock.calls).toEqual([[JSON.stringify({ severity: "ERROR", message: "Fallo al cotizar", tenantId: "demo-a" })]]);
    log.mockRestore();
    vi.unstubAllEnvs();
  });
});
