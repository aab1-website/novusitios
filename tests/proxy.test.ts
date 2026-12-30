import { getRewrittenUrl, isRewrite, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@/lib/tenancy/almacen";
import { config, proxy } from "@/proxy";

// El `proxy`: resuelve el comercio por `Host`, reescribe a la ruta interna y nunca deja pedirla desde fuera.

const store = await getStore("staging");
const [VERSION_A, VERSION_B, VERSION_C] = ["demo-a", "demo-b", "demo-c"].map((id) => store.version(id)!) as [string, string, string];
const MARK_HEADER = "x-novusitios-interno";

function request(path: string, host: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(new URL(path, "http://interno.invalid"), { headers: { host, ...headers }, nextConfig: { trailingSlash: true } });
}

async function run(path: string, host = "demo-a.example", headers: Record<string, string> = {}, env = "staging") {
  vi.stubEnv("APP_ENV", env);
  vi.stubEnv("PORT", "3000");
  return proxy(request(path, host, headers));
}

const rewrittenPath = (response: Awaited<ReturnType<typeof run>>): string | null =>
  isRewrite(response) ? new URL(getRewrittenUrl(response)!).pathname : null;

const SELF = "http://127.0.0.1:3000";

/** Destino de un salto al propio servidor (ruta y consulta); `null` si la respuesta no salta. */
const jump = (response: Awaited<ReturnType<typeof run>>): string | null => {
  const destination = isRewrite(response) ? getRewrittenUrl(response)! : "";
  return destination.startsWith(`${SELF}/`) ? destination.slice(SELF.length) : null;
};

/** Cabecera de petición que el `proxy` reenvía en la reescritura. */
const forwarded = (response: Awaited<ReturnType<typeof run>>, name: string): string | null => response.headers.get(`x-middleware-request-${name}`);

/** La marca del proceso, tal como la reenvía el `proxy` en una reescritura. */
const forwardedMark = (response: Awaited<ReturnType<typeof run>>): string | null => response.headers.get(`x-middleware-request-${MARK_HEADER}`);

afterEach(() => vi.unstubAllEnvs());

describe("reescritura a la ruta interna", () => {
  it.each([
    ["demo-a.example", "demo-a", VERSION_A, "/nosotros/"],
    ["demo-b.example", "demo-b", VERSION_B, "/contacto/"],
    ["demo-c.example", "demo-c", VERSION_C, "/nosotros/"],
  ])("%s va a la ruta de %s", async (host, tenant, version, path) => {
    expect(rewrittenPath(await run(path, host))).toBe(`/sitio-interno/${tenant}/${version}${path}`);
    expect(rewrittenPath(await run("/", host))).toBe(`/sitio-interno/${tenant}/${version}/`);
  });

  it("A y C comparten el sitio y aun así tienen versiones y rutas distintas", async () => {
    expect(store.site("demo-a")!.hash).toBe(store.site("demo-c")!.hash);
    expect(VERSION_A).not.toBe(VERSION_C);
    expect(rewrittenPath(await run("/nosotros/", "demo-a.example"))).not.toBe(rewrittenPath(await run("/nosotros/", "demo-c.example")));
  });

  it("la búsqueda salta sin consulta y el texto viaja en una cabecera", async () => {
    const response = await run("/buscar/?q=chal");
    expect(jump(response)).toBe("/buscar/");
    expect(forwarded(response, "x-novusitios-consulta")).toBe("chal");
  });

  it("usa solo `Host`: la cabecera reenviada no cambia el comercio", async () => {
    const response = await run("/", "demo-a.example", { "x-forwarded-host": "demo-c.example" });
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${VERSION_A}/`);
  });

  it("host desconocido: respaldo fuera de producción y 404 en producción", async () => {
    expect(rewrittenPath(await run("/", "evil.example"))).toBe(`/sitio-interno/demo-a/${VERSION_A}/`);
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
  const internal = `/sitio-interno/demo-a/${VERSION_A}`;

  it.each([
    "/sitio-interno",
    "/sitio-interno/",
    internal,
    `${internal}/`,
    `${internal}/nosotros/`,
    `/SITIO-INTERNO/demo-a/${VERSION_A}/`,
    `/Sitio-Interno/demo-a/${VERSION_A}/`,
    `/%73itio-interno/demo-a/${VERSION_A}/`,
    `/%53ITIO-INTERNO/demo-a/${VERSION_A}/`,
    `/%2573itio-interno/demo-a/${VERSION_A}/`,
    `/%252573itio-interno/demo-a/${VERSION_A}/`,
    `//sitio-interno/demo-a/${VERSION_A}/`,
    `/./sitio-interno/demo-a/${VERSION_A}/`,
    `/%2Fsitio-interno/demo-a/${VERSION_A}/`,
    `/%2F%2Fsitio-interno%2Fdemo-a%2F${VERSION_A}%2F`,
    `/x%2F..%2Fsitio-interno/demo-a/${VERSION_A}/`,
    `/%2e%2Fsitio-interno/demo-a/${VERSION_A}/`,
    `/%5Csitio-interno/demo-a/${VERSION_A}/`,
    `/sitio-interno%2Fdemo-a%2F${VERSION_A}`,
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
    const response = await run(`${internal}/`, "demo-a.example", { [MARK_HEADER]: mark, "x-novusitios-dominio": "demo-a.example" });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("con la marca del proceso, el `Host` de A no abre la ruta interna de B", async () => {
    const mark = forwardedMark(await run("/"))!;
    for (const path of [`/sitio-interno/demo-b/${VERSION_B}/`, `/sitio-interno/demo-c/${VERSION_C}/`, `/sitio-interno/demo-a/${VERSION_B}/`, `/sitio-interno/demo-a/${"f".repeat(64)}/`]) {
      const response = await run(path, "demo-a.example", { [MARK_HEADER]: mark, "x-novusitios-dominio": "demo-a.example" });
      expect(response.status, path).toBe(404);
      expect(response.headers.get("x-middleware-next"), path).toBeNull();
    }
  });

  it("una marca del mismo largo que la del proceso, o con otro largo en bytes, da 404", async () => {
    const mark = forwardedMark(await run("/"))!;
    const sameLength = `${mark.slice(0, -1)}${mark.endsWith("0") ? "1" : "0"}`;
    for (const forged of [sameLength, "é".repeat(mark.length), `${mark}0`]) {
      expect((await run(`${internal}/`, "demo-a.example", { [MARK_HEADER]: forged, "x-novusitios-dominio": "demo-a.example" })).status, forged).toBe(404);
    }
  });

  it.each(["/%", "/%E0%A4%A/", "/%2525252573itio-interno/"])("%s, que no se puede decodificar del todo, da 404", async (path) => {
    expect((await run(path)).status).toBe(404);
  });

  it("una dirección parecida no es la ruta interna", async () => {
    expect(isRewrite(await run("/sitio-internos/"))).toBe(true);
  });
});

describe("cabecera de instancia", () => {
  const HEADER = "x-novusitios-instancia";
  const paths = ["/", "/nosotros/", "/api/x/", "/no-existe/", "/sitio-interno/x/", "/%"];

  it.each(["staging", "local"])("en %s toda respuesta lleva el mismo identificador del proceso, distinto de la marca", async (env) => {
    const seen = new Set<string>();
    for (const path of paths) seen.add((await run(path, "demo-a.example", {}, env)).headers.get(HEADER)!);
    expect([...seen]).toEqual([expect.stringMatching(/^[0-9a-f-]{36}$/)]);
    expect(seen.has(forwardedMark(await run("/"))!)).toBe(false);
  });

  it("no existe en producción", async () => {
    for (const path of paths) expect((await run(path, "demo-a.example", {}, "production")).headers.get(HEADER), path).toBeNull();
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
  const missing = (tenant: string, version: string) => `/sitio-interno/${tenant}/${version}/_no-encontrada/`;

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
  ])("%s salta a la dirección fija de «no encontrada»", async (path) => {
    const response = await run(path);
    expect(jump(response)).toBe("/_no-encontrada/");
  });

  it("la dirección fija va a la ruta interna del comercio, con estado 404", async () => {
    const response = await run("/_no-encontrada/");
    expect(rewrittenPath(response)).toBe(missing("demo-a", VERSION_A));
    expect(response.status).toBe(404);
  });

  it.each(["/", "/nosotros/", "/tienda/", "/carrito/", "/pago/", "/buscar/", "/product/chal-demo/", "/product-category/chales/"])("%s existe y conserva su ruta", async (path) => {
    const response = await run(path);
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${VERSION_A}${path}`);
    expect(response.status).toBe(200);
  });

  it.each([
    ["/%6Eosotros/", "/nosotros/"],
    ["/%256Eosotros/", "/nosotros/"],
    ["/product/chal%2Ddemo/", "/product/chal-demo/"],
    ["/product%2Fchal-demo/", "/product/chal-demo/"],
  ])("%s existe y salta a %s, es decir, a la misma entrada de caché", async (encoded, path) => {
    const response = await run(encoded);
    expect(jump(response)).toBe(path);
    expect(response.status).toBe(200);
  });

  it("cada comercio responde según sus páginas, sus direcciones y su catálogo", async () => {
    expect(jump(await run("/product/chal-demo/", "demo-b.example"))).toBe("/_no-encontrada/");
    expect(jump(await run("/tienda/", "demo-b.example"))).toBe("/_no-encontrada/");
    expect(rewrittenPath(await run("/articulo/jarra-demo/", "demo-b.example"))).toBe(`/sitio-interno/demo-b/${VERSION_B}/articulo/jarra-demo/`);
    expect(jump(await run("/product/jarra-demo/", "demo-a.example"))).toBe("/_no-encontrada/");
  });

  it("200 rutas inventadas producen un solo destino, es decir, una sola entrada de caché por comercio", async () => {
    for (const host of ["demo-a.example", "demo-b.example"]) {
      const destinations = new Set<string | null>();
      for (let i = 0; i < 200; i++) {
        const random = crypto.randomUUID();
        for (const path of [`/${random}/`, `/product/${random}/`, `/product-category/${random}/`, `/${random}.php`]) {
          destinations.add(jump(await run(path, host)));
        }
      }
      expect([...destinations]).toEqual(["/_no-encontrada/"]);
    }
  }, 60_000);
});

describe("pedidos de prueba", () => {
  const path = "/pago/pedido/ped-0123456789ab/";

  it("toda referencia bien formada salta a la ruta fija del comercio, sin la referencia", async () => {
    const destinations = new Set<string | null>();
    for (let i = 0; i < 200; i++) destinations.add(jump(await run(`/pago/pedido/ped-${String(i).padStart(12, "0")}/`)));
    expect([...destinations]).toEqual(["/_pedido/"]);
    expect(rewrittenPath(await run("/_pedido/"))).toBe(`/sitio-interno/demo-a/${VERSION_A}/_pedido/`);
  });

  it("da 404 en producción, también en la ruta fija", async () => {
    expect((await run(path, "demo-a.example", {}, "production")).status).toBe(404);
    expect((await run("/_pedido/", "demo-a.example", {}, "production")).status).toBe(404);
  });

  it.each(["/pago/pedido/abc/", "/pago/pedido/ped-0123456789ai/", "/pago/pedido/", `${path}otra/`])("una referencia mal formada da 404 (%s)", async (bad) => {
    expect(jump(await run(bad))).toBe("/_no-encontrada/");
  });
});

describe("salto a la dirección canónica", () => {
  const HOST = "x-novusitios-dominio";
  const QUERY = "x-novusitios-consulta";

  it.each(["?utm_source=x", "?gclid=x", "?fbclid=x", "?token=x"])("una consulta no llega a la página: %s", async (query) => {
    expect(jump(await run(`/nosotros/${query}`))).toBe("/nosotros/");
  });

  it.each(["/", "/nosotros/", "/product/chal-demo/"])("la dirección canónica no salta: %s", async (path) => {
    const response = await run(path);
    expect(jump(response)).toBeNull();
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${VERSION_A}${path}`);
  });

  it("`_rsc` sin la cabecera RSC salta; con ella, no", async () => {
    expect(jump(await run("/nosotros/?_rsc=abc"))).toBe("/nosotros/");
    expect(jump(await run("/nosotros/?_rsc=abc", "demo-a.example", { rsc: "1" }))).toBeNull();
  });

  it("el salto lleva el dominio y la marca, y ninguno es cabecera de respuesta", async () => {
    const response = await run("/nosotros/?a=1", "demo-b.example", { [HOST]: "demo-c.example" });
    expect(forwarded(response, HOST)).toBe("demo-b.example");
    expect(forwardedMark(response)).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get(HOST)).toBeNull();
    expect(response.headers.get(MARK_HEADER)).toBeNull();
  });

  it("el texto buscado solo viaja cuando la página es la búsqueda", async () => {
    expect(forwarded(await run("/nosotros/?q=chal"), QUERY)).toBeNull();
    expect(forwarded(await run("/buscar/?q="), QUERY)).toBeNull();
  });

  it("el salto resuelve el comercio por el dominio anotado", async () => {
    const mark = forwardedMark(await run("/"))!;
    const response = await run("/contacto/", "127.0.0.1:3000", { [MARK_HEADER]: mark, [HOST]: "demo-b.example" });
    expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-b/${VERSION_B}/contacto/`);
  });

  it.each(["/nosotros/", "/api/x/", "/robots.txt"])("sin la marca, el dominio y la consulta anotados se ignoran y se borran: %s", async (path) => {
    const response = await run(path, "demo-a.example", { [MARK_HEADER]: "inventada", [HOST]: "demo-b.example", [QUERY]: "inventada" });
    expect(response.status).toBe(200);
    if (path === "/nosotros/") expect(rewrittenPath(response)).toBe(`/sitio-interno/demo-a/${VERSION_A}/nosotros/`);
    const names = response.headers.get("x-middleware-override-headers")!;
    expect(names).not.toContain(HOST);
    expect(names).not.toContain(QUERY);
  });

  it("el salto no se repite", async () => {
    const mark = forwardedMark(await run("/"))!;
    const response = await run("/nosotros/?a=1", "127.0.0.1:3000", { [MARK_HEADER]: mark, [HOST]: "demo-a.example" });
    expect(response.status).toBe(404);
    expect(isRewrite(response)).toBe(false);
  });

  it("sin `PORT` falla con un mensaje claro", async () => {
    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("PORT", "");
    await expect(proxy(request("/nosotros/?a=1", "demo-a.example"))).rejects.toThrow("PORT debe ser el puerto del servidor");
  });
});
