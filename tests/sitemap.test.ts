import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as robots } from "@/app/robots.txt/route";
import { GET as sitemap } from "@/app/sitemap.xml/route";
import { getStore } from "@/lib/tenancy/almacen";

// Mapa del sitio y robots: el origen es el de la configuración del comercio, nunca el de la petición.

const incoming = vi.hoisted(() => ({ host: "" }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: incoming.host, "x-forwarded-host": "reenviado.invalid", "x-forwarded-proto": "http" }) }));
// Producción todavía no tiene datos: se atiende con el almacén de prueba para comprobar su `robots.txt`.
vi.mock("@/lib/tenancy/almacen", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/tenancy/almacen")>();
  return { ...original, getStore: () => original.getStore("staging") };
});

const CACHE = "public, max-age=0, s-maxage=300";

async function fetchAs(route: () => Promise<Response>, host: string) {
  incoming.host = host;
  const response = await route();
  return { response, body: await response.text() };
}

const locations = (xml: string): string[] => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);

beforeAll(async () => {
  vi.stubEnv("APP_ENV", "staging");
  await getStore("staging");
});

beforeEach(() => {
  vi.stubEnv("APP_ENV", "staging");
});

describe("mapa del sitio", () => {
  it.each([
    ["demo-a.example", "https://demo-a.example"],
    ["demo-b.example", "https://demo-b.example"],
    ["demo-c.example", "https://demo-c.example"],
    ["demo-c---x.a.run.app", "https://demo-c.example"],
    // Un host desconocido fuera de producción cae en el comercio de respaldo, sin que su nombre aparezca.
    ["atacante.invalid", "https://demo-a.example"],
  ])("con Host %s usa %s en todas las direcciones", async (host, origin) => {
    const { response, body } = await fetchAs(sitemap, host);
    expect(response.status).toBe(200);
    const urls = locations(body);
    expect(urls.length).toBeGreaterThan(1);
    for (const url of urls) expect(url.startsWith(`${origin}/`), url).toBe(true);
    for (const foreign of ["run.app", "atacante", "reenviado", "localhost", "<loc>http://"]) expect(body).not.toContain(foreign);
  });

  it("en local, un host malicioso no aparece en el cuerpo", async () => {
    vi.stubEnv("APP_ENV", "local");
    const { body } = await fetchAs(sitemap, "atacante.localhost");
    expect(body).not.toContain("atacante");
    expect(body).toContain("<loc>https://demo-a.example/</loc>");
  });
});

describe("robots.txt", () => {
  it("fuera de producción bloquea todo", async () => {
    const { body } = await fetchAs(robots, "demo-a.example");
    expect(body).toBe("User-agent: *\nDisallow: /\n");
  });

  it.each(["demo-a", "demo-b", "demo-c"])("en producción, %s anuncia su propio mapa del sitio", async (tenant) => {
    vi.stubEnv("APP_ENV", "production");
    const { body } = await fetchAs(robots, `${tenant}.example:443`);
    expect(body).toContain(`Sitemap: https://${tenant}.example/sitemap.xml\n`);
    expect(body).not.toContain(":443");
  });
});

describe("caché compartida", () => {
  it.each([
    ["sitemap.xml", sitemap, "application/xml; charset=utf-8"],
    ["robots.txt", robots, "text/plain; charset=utf-8"],
  ])("%s lleva el plazo de la CDN y separa por dominio", async (_name, route, type) => {
    const { response } = await fetchAs(route, "demo-a.example");
    expect(response.headers.get("cache-control")).toBe(CACHE);
    expect(response.headers.get("vary")).toBe("Host");
    expect(response.headers.get("content-type")).toBe(type);
  });

  it.each([sitemap, robots])("un host desconocido en producción da 404 sin caché pública", async (route) => {
    vi.stubEnv("APP_ENV", "production");
    const { response } = await fetchAs(route, "atacante.invalid");
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBeNull();
  });
});
