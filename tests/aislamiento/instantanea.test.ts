import { fakeMediaRef } from "@novusitios/esquema/fixtures";
import { getRewrittenUrl } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantStore } from "@/lib/tenancy/almacen";
import type { TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { sameVersionStore } from "./dobles-almacen";

// Almacén que cambia: cada petición lee de una sola instantánea y la ruta interna sigue valiendo si el puntero se mueve.
vi.mock("server-only", () => ({}));

const MEDIA = fakeMediaRef(1);

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("APP_ENV", "staging");
  vi.stubEnv("PORT", "3000");
  vi.stubEnv("NOVUSITIOS_DEMO_SITE", "");
});
afterEach(() => {
  vi.doUnmock("@/lib/tenancy/almacen");
  vi.doUnmock("@/lib/tenancy/contexto");
  vi.unstubAllEnvs();
});

/** Las dos publicaciones de `demo-a` difieren en todo lo que una petición puede leer: sitio, rutas, catálogo, medios, secreto y configuración. */
async function publications(): Promise<{ before: TenantStore; after: TenantStore }> {
  const { createMemoryStore } = await import("@/lib/tenancy/almacen-memoria");
  const { testRecords } = await import("@/lib/tenancy/datos-prueba");
  const records = await testRecords("staging");
  records[0]!.media = new Map([[MEDIA, { width: 10, height: 10, alt: "medio anterior" }]]);
  const changed = records.map((original): TenantRecord => {
    if (original.config.tenantId !== "demo-a") return original;
    const record = structuredClone(original);
    const site = record.site as { brand: { name: string }; routes: { search: string } };
    site.brand.name = "Marca nueva ficticia";
    site.routes.search = "/hallar/";
    const { products } = record.commerce.catalog as { products: { slug: string; sku: string; priceCents: number }[] };
    products[0]!.priceCents = 30000;
    products.push({ ...products[0]!, slug: "producto-nuevo", sku: "NUEVO-1" });
    record.media = new Map([[MEDIA, { width: 10, height: 10, alt: "medio nuevo" }]]);
    record.commerce.expectedApiKey = "valor-ficticio-nuevo";
    record.secrets = Object.fromEntries(Object.keys(record.secrets).map((name) => [name, "valor-ficticio-nuevo"]));
    record.config.commerce.leads = false;
    return record;
  });
  return { before: createMemoryStore(records, "staging"), after: createMemoryStore(changed, "staging") };
}

/** Origen mutable. Como el almacén que vendrá, `at` atiende también las versiones retenidas. */
function source(first: TenantStore) {
  const state = { current: first, fresh: first, retained: [] as TenantStore[], freshReads: 0 };
  const view = (store: TenantStore): TenantStore => ({
    ...store,
    at: (id, version) => [store, ...state.retained].find((s) => s.version(id) === version) ?? null,
  });
  vi.doMock("@/lib/tenancy/almacen", () => ({
    getStore: async (_env: string, options?: { fresh?: boolean }) => {
      if (options?.fresh) {
        state.freshReads += 1;
        state.current = state.fresh;
      }
      return view(state.current);
    },
  }));
  return {
    state,
    move(next: TenantStore) {
      state.retained.push(state.current);
      state.current = state.fresh = next;
    },
  };
}

/** Lo que una petición lee después de que el puntero se movió. */
async function readAfterMove(origin: ReturnType<typeof source>, next: TenantStore) {
  const { resolveTenantByHost } = await import("@/lib/tenancy/resolucion");
  const repo = await import("@/lib/tenancy/repositorio");
  const route = await import("@/lib/tenancy/ruta-interna");
  const ctx = (await resolveTenantByHost("demo-a.example", "staging"))!;
  origin.move(next);
  return {
    brand: (await repo.getSite(ctx)).brand.name,
    price: (await (await repo.getCatalogReader(ctx)).productBySlug("chal-demo"))?.priceLabel,
    leads: (await repo.getTenantConfig(ctx)).commerce.leads,
    media: (await repo.getMediaResolver(ctx)).resolve(MEDIA)?.alt,
    secret: await repo.getSecret(ctx, "commerce-api-key"),
    version: await route.currentVersion(ctx),
    newProduct: await route.routeExists(ctx, "/product/producto-nuevo/"),
    search: (await route.canonicalPage(ctx, "/buscar/")).search,
  };
}

const BEFORE = { brand: "Demo Telares A", price: "Bs 100,00", leads: true, media: "medio anterior", secret: "valor-ficticio-demo-a", newProduct: false, search: true };
const AFTER = { brand: "Marca nueva ficticia", price: "Bs 300,00", leads: false, media: "medio nuevo", secret: "valor-ficticio-nuevo", newProduct: true, search: false };

describe("instantánea por petición", () => {
  it("toda lectura de la petición sale de la instantánea con que se resolvió", async () => {
    const { before, after } = await publications();
    expect(await readAfterMove(source(before), after)).toEqual({ ...BEFORE, version: before.version("demo-a") });
  });

  it("mutante: si `storeOf` entrega siempre el almacén más nuevo, la petición mezcla versiones", async () => {
    const { before, after } = await publications();
    const origin = source(before);
    vi.doMock("@/lib/tenancy/contexto", () => ({ bindStore: () => {}, storeOf: () => origin.state.current }));
    const read = await readAfterMove(origin, after);
    expect(read).toEqual({ ...AFTER, version: after.version("demo-a") });
  });

  it("un contexto armado fuera de la resolución no tiene almacén", async () => {
    const { storeOf } = await import("@/lib/tenancy/contexto");
    expect(() => storeOf({ tenantId: "demo-a", env: "staging" } as never)).toThrow("El contexto no tiene almacén");
  });
});

const request = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, "http://interno.invalid"), { headers: { host: "demo-a.example", ...headers }, nextConfig: { trailingSlash: true } });

/** Primera pasada del `proxy`, movimiento opcional y segunda pasada sobre la ruta ya reescrita. */
async function twoPasses(move: () => void = () => {}) {
  const { proxy } = await import("@/proxy");
  const first = await proxy(request("/nosotros/"));
  const path = new URL(getRewrittenUrl(first)!).pathname;
  const mark = first.headers.get("x-middleware-request-x-novusitios-interno")!;
  move();
  const second = (to: string = path) => proxy(request(to, { "x-novusitios-interno": mark, "x-novusitios-dominio": "demo-a.example" }));
  return { path, second };
}

describe("el puntero se mueve entre las dos pasadas del `proxy`", () => {
  it("la versión anterior sigue entrando: 200, no 404", async () => {
    const { before, after } = await publications();
    const origin = source(before);
    const { path, second } = await twoPasses(() => origin.move(after));
    expect(path).toBe(`/sitio-interno/demo-a/${before.version("demo-a")}/nosotros/`);
    expect((await second()).status).toBe(200);
    // Y la aplicación dibuja esa versión, no la nueva.
    const { contextFromInternalRoute } = await import("@/lib/tenancy/resolucion");
    const repo = await import("@/lib/tenancy/repositorio");
    expect((await repo.getSite((await contextFromInternalRoute("demo-a", before.version("demo-a")!))!)).brand.name).toBe(BEFORE.brand);
  });

  it("una versión desconocida o la ruta de otro comercio dan 404", async () => {
    const { before } = await publications();
    source(before);
    const { second } = await twoPasses();
    const version = (id: string) => before.version(id)!;
    for (const path of [
      `/sitio-interno/demo-a/${"f".repeat(64)}/nosotros/`,
      `/sitio-interno/demo-a/${version("demo-b")}/nosotros/`,
      `/sitio-interno/demo-b/${version("demo-b")}/nosotros/`,
      `/sitio-interno/demo-c/${version("demo-c")}/nosotros/`,
      `/sitio-interno/demo-a/${version("demo-a")}`,
    ]) {
      expect((await second(path)).status, path).toBe(404);
    }
  });

  it("una versión que el almacén aún no vio se busca una sola vez con datos recién leídos", async () => {
    const { before, after } = await publications();
    const origin = source(before);
    origin.state.fresh = after;
    const { contextFromInternalRoute } = await import("@/lib/tenancy/resolucion");
    expect(await contextFromInternalRoute("demo-a", "f".repeat(64))).toBeNull();
    expect(origin.state.freshReads).toBe(1);
    expect((await contextFromInternalRoute("demo-a", after.version("demo-a")!))?.tenantId).toBe("demo-a");
  });
});

describe("dos comercios con la misma versión forzada", () => {
  it("siguen separados en la ruta interna, el precio y la instancia de comercio", async () => {
    const { before } = await publications();
    source(sameVersionStore(before));
    const { proxy } = await import("@/proxy");
    const { contextFromInternalRoute } = await import("@/lib/tenancy/resolucion");
    const repo = await import("@/lib/tenancy/repositorio");
    const seen = [];
    for (const tenant of ["demo-a", "demo-c"]) {
      const response = await proxy(request("/nosotros/", { host: `${tenant}.example` }));
      const path = new URL(getRewrittenUrl(response)!).pathname;
      const [, , id = "", version = ""] = path.split("/");
      const ctx = (await contextFromInternalRoute(id, version))!;
      const price = (await (await repo.getCatalogReader(ctx)).productBySlug("chal-demo"))?.priceLabel;
      seen.push({ path, version, tenant: ctx.tenantId, price, commerce: await repo.getCommerce(ctx) });
    }
    const [a, c] = seen as [(typeof seen)[number], (typeof seen)[number]];
    expect(a.version).toBe(c.version);
    expect(a.path).not.toBe(c.path);
    expect([a.tenant, a.price, c.tenant, c.price]).toEqual(["demo-a", "Bs 100,00", "demo-c", "Bs 200,00"]);
    expect(a.commerce).not.toBe(c.commerce);
  });
});
