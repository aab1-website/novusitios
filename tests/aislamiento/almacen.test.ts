import { CommerceAuthError } from "@novusitios/comercio/simulado";
import { RESERVED_TENANT_IDS } from "@novusitios/esquema";
import { demoSiteA } from "@novusitios/esquema/fixtures";
import { hashSite } from "@novusitios/esquema/hash";
import { describe, expect, it, vi } from "vitest";
import { createMemoryStore, type TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { testRecords } from "@/lib/tenancy/datos-prueba";
import { belongsTo } from "@/lib/tenancy/filtro";
import { SECRET_NAMES, secretName, type SecretName } from "@/lib/tenancy/secretos";

vi.mock("server-only", () => ({}));

const records = await testRecords("staging");
const [a, b] = records as [TenantRecord, TenantRecord, TenantRecord];

describe("secretName", () => {
  it("separa con «--» y la lista de nombres es cerrada", () => {
    expect(SECRET_NAMES).toEqual(["commerce-api-key"]);
    expect(secretName("demo-a", "commerce-api-key")).toBe("tenant-demo-a--commerce-api-key");
    // Dos pares distintos nunca dan el mismo nombre.
    expect(secretName("demo", "x-commerce-api-key" as SecretName)).not.toBe(secretName("demo-x", "commerce-api-key"));
  });

  it("el repositorio rechaza un nombre fuera de la lista", async () => {
    const { getSecret } = await import("@/lib/tenancy/repositorio");
    const { resolveTenantByHost } = await import("@/lib/tenancy/resolucion");
    const ctx = (await resolveTenantByHost("demo-a.example", "staging"))!;
    await expect(getSecret(ctx, "otro-secreto" as SecretName)).rejects.toThrow("fuera de la lista");
  });
});

describe("belongsTo", () => {
  it("compara el identificador completo", () => {
    expect(belongsTo(a, "demo-a")).toBe(true);
    expect(belongsTo(a, "demo-b")).toBe(false);
    expect(belongsTo(a, "demo")).toBe(false);
  });
});

describe("createMemoryStore", () => {
  it("entrega cada dato por comercio y null para uno desconocido", () => {
    const store = createMemoryStore(records);
    expect(store.byId("demo-b")?.domains).toEqual(["demo-b.example"]);
    expect(store.byDomain("demo-c.example")?.tenantId).toBe("demo-c");
    expect(store.site("demo-c")?.hash).toBe(hashSite(demoSiteA));
    expect(store.byId("nadie")).toBeNull();
    expect(store.byDomain("nadie.example")).toBeNull();
    expect(store.site("nadie")).toBeNull();
    expect(store.commerceData("nadie")).toBeNull();
    expect(store.media("nadie").size).toBe(0);
    expect(store.secret("tenant-nadie--commerce-api-key")).toBeNull();
  });

  it("falla si un dominio está en dos comercios", () => {
    const copy = { ...b, config: { ...b.config, domains: ["demo-b.example", "demo-a.example"] } };
    expect(() => createMemoryStore([a, copy])).toThrow("El dominio demo-a.example está en dos comercios");
  });

  it("falla si se repite un identificador", () => {
    const copy = { ...a, config: { ...a.config, domains: ["otro.example"], canonicalOrigin: "https://otro.example" } };
    expect(() => createMemoryStore([a, copy])).toThrow("Identificador de comercio repetido");
  });

  it("valida la configuración y el sitio, y descarta los registros inválidos del catálogo", () => {
    expect(() => createMemoryStore([{ ...a, config: { ...a.config, canonicalOrigin: "https://ajeno.example" } }])).toThrow("configuración");
    expect(() => createMemoryStore([{ ...a, site: {} }])).toThrow("El sitio del comercio demo-a");
    const store = createMemoryStore([{ ...a, commerce: { catalog: { categories: [], products: [{ slug: "x" }] }, expectedApiKey: "k" } }]);
    expect(store.commerceData("demo-a")?.catalog.products).toEqual([]);
  });
});

describe("secretos al crear el almacén", () => {
  it.each([secretName("demo-a", "commerce-api-key"), "tenant-demo-b--otro", "commerce-api-key"])("falla si demo-b declara «%s»", (name) => {
    const intruder = { ...b, secrets: { ...b.secrets, [name]: "valor-ficticio-intruso" } };
    expect(() => createMemoryStore([a, intruder])).toThrow("El comercio demo-b declara un secreto que no le corresponde");
  });
});

describe("registros de catálogo descartados", () => {
  it("avisa con la cantidad y sin el contenido; sin descartes no avisa", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    createMemoryStore([a]);
    expect(warn).not.toHaveBeenCalled();
    createMemoryStore([{ ...a, commerce: { catalog: { categories: [], products: [{ slug: "oculto" }, 3] }, expectedApiKey: "k" } }]);
    expect(warn.mock.calls).toEqual([[JSON.stringify({ severity: "WARNING", message: "Registros de catálogo descartados", tenantId: "demo-a", count: 2 })]]);
    warn.mockRestore();
  });
});

describe("excepción del comercio «referencia»", () => {
  // El secreto se renombra junto con el comercio: un registro solo puede declarar los suyos.
  const named = (tenantId: string): TenantRecord => ({
    ...a,
    config: { ...a.config, tenantId },
    secrets: { [secretName(tenantId, "commerce-api-key")]: "valor-ficticio-a" },
  });

  it.each(["local", "staging"] as const)("en %s se admite ese identificador exacto", (env) => {
    expect(createMemoryStore([named("referencia")], env).byId("referencia")?.tenantId).toBe("referencia");
  });

  it("en producción, y sin ambiente explícito, se rechaza", () => {
    expect(() => createMemoryStore([named("referencia")], "production")).toThrow("reservado");
    expect(() => createMemoryStore([named("referencia")])).toThrow("reservado");
  });

  it.each(RESERVED_TENANT_IDS.filter((id) => id !== "referencia"))("«%s» sigue reservado en todos los ambientes", (id) => {
    for (const env of ["local", "staging", "production"] as const) expect(() => createMemoryStore([named(id)], env), env).toThrow("configuración");
  });

  it.each(["Referencia", "referencia ", "referenci"])("«%s» no hereda la excepción ni se toma por «referencia»", (id) => {
    let store: ReturnType<typeof createMemoryStore> | null = null;
    try {
      store = createMemoryStore([named(id)], "local");
    } catch {
      // Rechazado por el esquema: también cumple.
    }
    expect(store?.byId("referencia") ?? null).toBeNull();
  });
});

describe("repositorio", () => {
  async function open(tenant: string) {
    const repo = await import("@/lib/tenancy/repositorio");
    const { resolveTenantByHost } = await import("@/lib/tenancy/resolucion");
    return { repo, ctx: (await resolveTenantByHost(`${tenant}.example`, "staging"))! };
  }

  it("el lector de catálogo pone el precio formateado y filtra por categoría, identificador, SKU y texto", async () => {
    const { repo, ctx } = await open("demo-c");
    const catalog = await repo.getCatalogReader(ctx);
    expect((await catalog.categoryBySlug("chales"))?.name).toBe("Chales");
    expect(await catalog.categoryBySlug("tazas")).toBeNull();
    expect((await catalog.allProducts()).map((p) => p.priceLabel)).toEqual(["Bs 200,00", "Bs 300,00"]);
    expect(await catalog.childCategories("chales")).toEqual([]);
    expect((await catalog.productsByCategory("mantas")).map((p) => p.slug)).toEqual(["manta-demo"]);
    expect(await catalog.productBySlug("chal-demo")).toMatchObject({ priceLabel: "Bs 200,00", inStock: true });
    expect(await catalog.productBySlug("chal-demo")).not.toHaveProperty("priceCents");
    expect(await catalog.productBySlug("jarra-demo")).toBeNull();
    expect((await catalog.productsBySkus(["DEMO-001"])).map((p) => p.slug)).toEqual(["chal-demo"]);
    expect((await catalog.search("MANTA")).map((p) => p.slug)).toEqual(["manta-demo"]);
    expect((await catalog.search("demo-001")).map((p) => p.slug)).toEqual(["chal-demo"]);
    expect(await catalog.search("zzz")).toEqual([]);
  });

  it("las capacidades salen de la configuración del comercio", async () => {
    const opened = await open("demo-a");
    const { repo } = opened;
    let { ctx } = opened;
    // Sin ambiente de proceso, el pago de prueba queda cerrado aunque el contexto sea de pruebas.
    vi.stubEnv("APP_ENV", "");
    expect(await repo.getRenderFeatures(ctx)).toEqual({ contactForm: true, shopActions: true, testPayments: false });
    expect(() => repo.getCheckout(ctx)).toThrow("El pago simulado no está habilitado en este ambiente");
    vi.stubEnv("APP_ENV", "staging");
    expect(await repo.getRenderFeatures(ctx)).toEqual({ contactForm: true, shopActions: true, testPayments: true });
    const { getStore } = await import("@/lib/tenancy/almacen");
    const store = await getStore("staging");
    const config = store.byId("demo-a")!;
    const spy = vi.spyOn(await import("@/lib/tenancy/almacen"), "getStore").mockResolvedValue({ ...store, byId: () => ({ ...config, commerce: { ...config.commerce, leads: false } }) });
    // El contexto conserva el almacén con que se resolvió: el cambio lo ve una petición nueva.
    expect((await repo.getRenderFeatures(ctx)).contactForm).toBe(true);
    ({ ctx } = await open("demo-a"));
    expect(await repo.getRenderFeatures(ctx)).toEqual({ contactForm: false, shopActions: true, testPayments: true });
    spy.mockRestore();
    vi.unstubAllEnvs();
  });

  it("el comercio rechaza un secreto distinto de la clave que espera", async () => {
    const { getStore } = await import("@/lib/tenancy/almacen");
    const store = await getStore("staging");
    const spy = vi.spyOn(await import("@/lib/tenancy/almacen"), "getStore").mockResolvedValue({ ...store, secret: () => "valor-ficticio-demo-a" });
    const { repo, ctx } = await open("demo-c");
    await expect(repo.getCommerce(ctx)).rejects.toThrow(CommerceAuthError);
    spy.mockRestore();
  });

  it("el comercio cotiza con el catálogo del propio comercio", async () => {
    const { repo, ctx } = await open("demo-c");
    const quote = await (await repo.getCommerce(ctx)).quote([{ slug: "chal-demo", quantity: 2 }]);
    expect(quote.totalCents).toBe(40000);
  });
});
