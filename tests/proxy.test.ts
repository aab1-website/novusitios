import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { hashSite } from "@novusitios/esquema/hash";
import { getRewrittenUrl, isRewrite, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

// El `proxy`: resuelve el comercio por `Host`, reescribe a la ruta interna y nunca deja pedirla desde fuera.

const HASH_A = hashSite(demoSiteA);
const HASH_B = hashSite(demoSiteB);
const MARK_HEADER = "x-novusitios-interno";

function request(path: string, host: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(path, "http://interno.invalid"), { headers: { host, ...headers }, nextConfig: { trailingSlash: true } });
}

async function run(path: string, host = "demo-a.example", headers: Record<string, string> = {}, env = "staging") {
  vi.stubEnv("APP_ENV", env);
  return proxy(request(path, host, headers));
}

const rewrittenPath = (response: Awaited<ReturnType<typeof run>>): string | null =>
  isRewrite(response) ? new URL(getRewrittenUrl(response)!).pathname : null;

/** La marca del proceso, tal como la reenvía el `proxy` en una reescritura. */
const forwardedMark = (response: Awaited<ReturnType<typeof run>>): string | null => response.headers.get(`x-middleware-request-${MARK_HEADER}`);

afterEach(() => vi.unstubAllEnvs());

describe("reescritura a la ruta interna", () => {
  it.each([
    ["demo-a.example", "demo-a", HASH_A, "/nosotros/"],
    ["demo-b.example", "demo-b", HASH_B, "/contacto/"],
    ["demo-c.example", "demo-c", HASH_A, "/nosotros/"],
  ])("%s va a la ruta de %s", async (host, tenant, hash, path) => {
    expect(rewrittenPath(await run(path, host))).toBe(`/sitio-interno/${tenant}/${hash}${path}`);
    expect(rewrittenPath(await run("/", host))).toBe(`/sitio-interno/${tenant}/${hash}/`);
  });

  it("A y C comparten el hash del sitio y aun así van a rutas distintas", async () => {
    const a = rewrittenPath(await run("/nosotros/", "demo-a.example"));
    const c = rewrittenPath(await run("/nosotros/", "demo-c.example"));
    expect(a).toContain(HASH_A);
    expect(c).toContain(HASH_A);
    expect(a).not.toBe(c);
  });

  it("conserva la consulta", async () => {
    const response = await run("/buscar/?q=chal");
    expect(new URL(getRewrittenUrl(response)!).search).toBe("?q=chal");
  });

  it("usa solo `Host`: la cabecera reenviada no cambia el comercio", async () => {
    const response = await run("/", "demo-a.example", { "x-forwarded-host": "demo-c.example" });
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${HASH_A}/`);
  });

  it("host desconocido: respaldo fuera de producción y 404 en producción", async () => {
    expect(rewrittenPath(await run("/", "evil.example"))).toBe(`/sitio-interno/demo-a/${HASH_A}/`);
    for (const path of ["/", "/nosotros/", "/api/x/", "/robots.txt", "/sitemap.xml"]) {
      expect((await run(path, "evil.example", {}, "production")).status, path).toBe(404);
    }
  });

  it.each(["/api/x/", "/robots.txt", "/sitemap.xml"])("%s pasa sin reescribir y sin la marca entrante", async (path) => {
    const response = await run(path, "demo-a.example", { [MARK_HEADER]: "inventada" });
    expect(response.status).toBe(200);
    expect(isRewrite(response)).toBe(false);
    expect(response.headers.get("x-middleware-override-headers")).not.toContain(MARK_HEADER);
    expect(forwardedMark(response)).toBeNull();
  });

  it("la marca entrante se reemplaza por la del proceso y no es una cabecera de respuesta", async () => {
    const response = await run("/", "demo-a.example", { [MARK_HEADER]: "inventada" });
    expect(forwardedMark(response)).not.toBe("inventada");
    expect(forwardedMark(response)).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get(MARK_HEADER)).toBeNull();
  });

  it("no introduce cabeceras de caché", async () => {
    for (const path of ["/", "/api/x/", "/sitio-interno/x/"]) expect((await run(path)).headers.get("cache-control")).toBeNull();
  });
});

describe("cuerpo de las peticiones a /api/", () => {
  const send = (method: string, length: string | null, path = "/api/carrito/cotizar/") => {
    vi.stubEnv("APP_ENV", "staging");
    const headers: Record<string, string> = { host: "demo-a.example", ...(length === null ? {} : { "content-length": length }) };
    return proxy(new NextRequest(new URL(path, "http://interno.invalid"), { method, headers, nextConfig: { trailingSlash: true } }));
  };

  it.each(["POST", "PUT", "PATCH", "DELETE"])("%s sin longitud declarada: 411; mayor que el tope: 413; en el tope pasa", async (method) => {
    for (const [length, status] of [[null, 411], ["8193", 413], ["20480", 413], ["8192", 200], ["0", 200]] as const) {
      const response = await send(method, length);
      expect(response.status, `${length}`).toBe(status);
      if (status !== 200) {
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.text()).toBe("");
      }
    }
  });

  it.each(["", "-1", "1.5", "0x10", "1e3", "diez", "45, 45"])("la longitud %j no es un entero decimal: 411", async (length) => {
    expect((await send("POST", length)).status).toBe(411);
  });

  it("no afecta a los métodos sin cuerpo ni a lo que no es /api/", async () => {
    expect((await send("GET", null)).status).toBe(200);
    expect((await send("HEAD", null)).status).toBe(200);
    expect((await send("POST", null, "/nosotros/")).status).toBe(200);
  });
});

describe("la ruta interna no se sirve desde fuera", () => {
  const internal = `/sitio-interno/demo-a/${HASH_A}`;

  it.each([
    "/sitio-interno",
    "/sitio-interno/",
    internal,
    `${internal}/`,
    `${internal}/nosotros/`,
    `/SITIO-INTERNO/demo-a/${HASH_A}/`,
    `/Sitio-Interno/demo-a/${HASH_A}/`,
    `/%73itio-interno/demo-a/${HASH_A}/`,
    `/%53ITIO-INTERNO/demo-a/${HASH_A}/`,
    `/%2573itio-interno/demo-a/${HASH_A}/`,
    `/%252573itio-interno/demo-a/${HASH_A}/`,
    `//sitio-interno/demo-a/${HASH_A}/`,
    `/./sitio-interno/demo-a/${HASH_A}/`,
    `/%2Fsitio-interno/demo-a/${HASH_A}/`,
    `/%2F%2Fsitio-interno%2Fdemo-a%2F${HASH_A}%2F`,
    `/x%2F..%2Fsitio-interno/demo-a/${HASH_A}/`,
    `/%2e%2Fsitio-interno/demo-a/${HASH_A}/`,
    `/%5Csitio-interno/demo-a/${HASH_A}/`,
    `/sitio-interno%2Fdemo-a%2F${HASH_A}`,
  ])("%s da 404", async (path) => {
    const response = await run(new URL("http://interno.invalid").origin + path);
    expect(response.status).toBe(404);
    expect(isRewrite(response)).toBe(false);
  });

  it("la marca inventada da 404", async () => {
    for (const mark of ["", "inventada", "00000000-0000-0000-0000-000000000000"]) {
      expect((await run(`${internal}/`, "demo-a.example", { [MARK_HEADER]: mark })).status).toBe(404);
    }
  });

  it("solo la segunda pasada, con la marca del proceso, entra", async () => {
    const mark = forwardedMark(await run("/"))!;
    const response = await run(`${internal}/`, "demo-a.example", { [MARK_HEADER]: mark });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("con la marca del proceso, el `Host` de A no abre la ruta interna de B", async () => {
    const mark = forwardedMark(await run("/"))!;
    for (const path of [`/sitio-interno/demo-b/${HASH_B}/`, `/sitio-interno/demo-c/${HASH_A}/`, `/sitio-interno/demo-a/${HASH_B}/`]) {
      const response = await run(path, "demo-a.example", { [MARK_HEADER]: mark });
      expect(response.status, path).toBe(404);
      expect(response.headers.get("x-middleware-next"), path).toBeNull();
    }
  });

  it.each(["/%", "/%E0%A4%A/", "/%2525252573itio-interno/"])("%s, que no se puede decodificar del todo, da 404", async (path) => {
    expect((await run(path)).status).toBe(404);
  });

  it("una dirección parecida no es la ruta interna", async () => {
    expect(isRewrite(await run("/sitio-internos/"))).toBe(true);
  });
});

describe("matcher", () => {
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: { trailingSlash: true }, url });

  it.each(["/health", "/health/", "/_next/static/chunks/x.js", "/_next/image"])("no corre en %s", (url) => {
    expect(matches(url)).toBe(false);
  });

  it.each(["/", "/healthy/", "/nosotros/", "/api/x/", "/robots.txt", "/sitio-interno/x/"])("corre en %s", (url) => {
    expect(matches(url)).toBe(true);
  });
});

describe("direcciones inexistentes", () => {
  const missing = (tenant: string, hash: string) => `/sitio-interno/${tenant}/${hash}/_no-encontrada/`;

  it.each([
    "/no-existe/",
    "/product/no-existe/",
    "/product-category/no-existe/",
    "/product/",
    "/product/chal-demo/otra/",
    "/pago/pedido/abc/",
    "/Nosotros/",
    "/%4Eosotros/",
    "/favicon.ico",
    "/_no-encontrada/",
  ])("%s va a la ruta fija del comercio, con estado 404", async (path) => {
    const response = await run(path);
    expect(rewrittenPath(response)).toBe(missing("demo-a", HASH_A));
    expect(response.status).toBe(404);
  });

  it.each(["/", "/nosotros/", "/tienda/", "/carrito/", "/pago/", "/buscar/", "/product/chal-demo/", "/product-category/chales/"])("%s existe y conserva su ruta", async (path) => {
    const response = await run(path);
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${HASH_A}${path}`);
    expect(response.status).toBe(200);
  });

  it.each([
    ["/%6Eosotros/", "/nosotros/"],
    ["/%256Eosotros/", "/nosotros/"],
    ["/product/chal%2Ddemo/", "/product/chal-demo/"],
    ["/product%2Fchal-demo/", "/product/chal-demo/"],
  ])("%s existe y va al mismo destino que %s, es decir, a la misma entrada de caché", async (encoded, path) => {
    const response = await run(encoded);
    expect(rewrittenPath(response)).toBe(rewrittenPath(await run(path)));
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${HASH_A}${path}`);
    expect(response.status).toBe(200);
  });

  it("cada comercio responde según sus páginas, sus direcciones y su catálogo", async () => {
    expect(rewrittenPath(await run("/product/chal-demo/", "demo-b.example"))).toBe(missing("demo-b", HASH_B));
    expect(rewrittenPath(await run("/tienda/", "demo-b.example"))).toBe(missing("demo-b", HASH_B));
    expect(rewrittenPath(await run("/articulo/jarra-demo/", "demo-b.example"))).toBe(`/sitio-interno/demo-b/${HASH_B}/articulo/jarra-demo/`);
    expect(rewrittenPath(await run("/product/jarra-demo/", "demo-a.example"))).toBe(missing("demo-a", HASH_A));
  });

  it("200 rutas inventadas producen un solo destino por comercio, es decir, una sola entrada de caché", async () => {
    for (const [host, tenant, hash] of [["demo-a.example", "demo-a", HASH_A], ["demo-b.example", "demo-b", HASH_B]] as const) {
      const destinations = new Set<string | null>();
      for (let i = 0; i < 200; i++) {
        const random = crypto.randomUUID();
        for (const path of [`/${random}/`, `/product/${random}/`, `/product-category/${random}/`, `/${random}.php`]) {
          destinations.add(rewrittenPath(await run(path, host)));
        }
      }
      expect([...destinations]).toEqual([missing(tenant, hash)]);
    }
  }, 60_000);
});

describe("pedidos de prueba", () => {
  const path = "/pago/pedido/ped-0123456789ab/";

  it("/pago/pedido/<ref válida>/ existe en staging y da 404 en producción", async () => {
    expect(rewrittenPath(await run(path))).toBe(`/sitio-interno/demo-a/${HASH_A}${path}`);
    expect((await run(path, "demo-a.example", {}, "production")).status).toBe(404);
  });

  it.each(["/pago/pedido/abc/", "/pago/pedido/ped-0123456789ai/", "/pago/pedido/", `${path}otra/`])("una referencia mal formada da 404 (%s)", async (bad) => {
    expect(rewrittenPath(await run(bad))).toBe(`/sitio-interno/demo-a/${HASH_A}/_no-encontrada/`);
  });
});
