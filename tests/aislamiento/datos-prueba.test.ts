import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/** Módulos nuevos en cada llamada: el almacén del proceso no arrastra el entorno de otra prueba. */
async function load(host = "evil.example") {
  vi.resetModules();
  const repo = await import("@/lib/tenancy/repositorio");
  const { resolveTenantByHost } = await import("@/lib/tenancy/resolucion");
  const ctx = (await resolveTenantByHost(host))!;
  return {
    ctx,
    repo,
    site: await repo.getSite(ctx),
    categories: (await (await repo.getCatalogReader(ctx)).rootCategories()).map((c) => c.slug),
  };
}

let dir: string;
let siteFile: string;
let catalogFile: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "comercios-"));
  siteFile = path.join(dir, "sitio.json");
  catalogFile = path.join(dir, "catalogo.json");
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("NOVUSITIOS_DEMO_SITE", "");
  vi.stubEnv("NOVUSITIOS_SITE_FILE", "");
  vi.stubEnv("NOVUSITIOS_CATALOG_FILE", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("datos de prueba", () => {
  it("en producción lanza y no entrega datos", async () => {
    const { testRecords } = await import("@/lib/tenancy/datos-prueba");
    await expect(testRecords("production")).rejects.toThrow("Los datos de prueba no se sirven en producción");
  });

  it.each(["local", "staging"] as const)("con APP_ENV=production lanza aunque se pida «%s»", async (env) => {
    vi.stubEnv("APP_ENV", "production");
    const { testRecords } = await import("@/lib/tenancy/datos-prueba");
    await expect(testRecords(env)).rejects.toThrow("Los datos de prueba no se sirven en producción");
  });

  it("arma los tres comercios con dominios ficticios y secretos con el separador «--»", async () => {
    const { testRecords } = await import("@/lib/tenancy/datos-prueba");
    const records = await testRecords("staging");
    expect(records.map((r) => r.config.tenantId)).toEqual(["demo-a", "demo-b", "demo-c"]);
    expect(records.map((r) => r.config.domains)).toEqual([["demo-a.example"], ["demo-b.example"], ["demo-c.example"]]);
    expect(records.map((r) => Object.keys(r.secrets))).toEqual(records.map((r) => [`tenant-${r.config.tenantId}--commerce-api-key`]));
  });

  it("por omisión devuelve A con su catálogo, sin archivos", async () => {
    vi.stubEnv("APP_ENV", "staging");
    const current = await load();
    expect(current.ctx).toMatchObject({ tenantId: "demo-a", env: "staging" });
    expect(current.site).toEqual(demoSiteA);
    expect(current.categories).toEqual(["chales", "mantas"]);
    expect((await current.repo.getMediaResolver(current.ctx)).resolve(demoSiteA.brand.logoOnLight)).toBeNull();
  }, 20_000);

  it("demo-b como respaldo devuelve el dato de prueba B", async () => {
    vi.stubEnv("NOVUSITIOS_DEMO_SITE", "demo-b");
    const current = await load();
    expect(current.site).toEqual(demoSiteB);
    expect(current.categories).toEqual(["tazas"]);
  });

  it("en local, el archivo de sitio es el comercio «referencia», con el catálogo vacío", async () => {
    writeFileSync(siteFile, JSON.stringify(demoSiteB));
    vi.stubEnv("NOVUSITIOS_SITE_FILE", siteFile);
    for (const host of ["127.0.0.1:3000", "referencia.example", "referencia.localhost"]) {
      const current = await load(host);
      expect(current.ctx.tenantId, host).toBe("referencia");
      expect(current.site, host).toEqual(demoSiteB);
      expect(current.categories, host).toEqual([]);
      expect((await current.repo.getTenantConfig(current.ctx)).canonicalOrigin).toBe("https://referencia.example");
    }
  }, 20_000);

  it("con archivo de catálogo lo usa; si el archivo no existe, queda vacío", async () => {
    writeFileSync(siteFile, JSON.stringify(demoSiteB));
    writeFileSync(catalogFile, JSON.stringify({ categories: [{ slug: "cestas", name: "Cestas", parentSlug: null, description: null, image: null }], products: [] }));
    vi.stubEnv("NOVUSITIOS_SITE_FILE", siteFile);
    vi.stubEnv("NOVUSITIOS_CATALOG_FILE", catalogFile);
    expect((await load()).categories).toEqual(["cestas"]);
    vi.stubEnv("NOVUSITIOS_CATALOG_FILE", path.join(dir, "no-existe.json"));
    expect((await load()).categories).toEqual([]);
  }, 20_000);

  it("fuera de local el archivo de sitio se ignora", async () => {
    writeFileSync(siteFile, JSON.stringify(demoSiteB));
    vi.stubEnv("NOVUSITIOS_SITE_FILE", siteFile);
    vi.stubEnv("APP_ENV", "staging");
    const current = await load();
    expect(current.ctx.tenantId).toBe("demo-a");
    expect(current.site).toEqual(demoSiteA);
  });

  it("un archivo inválido da error sin volcar su contenido, y el fallo no se conserva", async () => {
    vi.stubEnv("NOVUSITIOS_SITE_FILE", siteFile);
    const failure = async (): Promise<string> => load().then(() => "", (e: Error) => e.message);
    writeFileSync(siteFile, '{"campo-x": "CONTENIDO-OCULTO-123", ');
    expect(await failure()).toBe("NOVUSITIOS_SITE_FILE no se pudo leer como JSON");
    writeFileSync(siteFile, JSON.stringify({ schemaVersion: 1, brand: { name: "CONTENIDO-OCULTO-123" } }));
    const invalid = await failure();
    expect(invalid).toContain("no cumple el esquema");
    expect(invalid).not.toContain("CONTENIDO-OCULTO-123");
    vi.stubEnv("NOVUSITIOS_SITE_FILE", path.join(dir, "no-existe.json"));
    expect(await failure()).toContain("no se pudo leer como JSON");
    writeFileSync(siteFile, JSON.stringify(demoSiteB));
    writeFileSync(catalogFile, "{CONTENIDO-OCULTO-123");
    vi.stubEnv("NOVUSITIOS_SITE_FILE", siteFile);
    vi.stubEnv("NOVUSITIOS_CATALOG_FILE", catalogFile);
    expect(await failure()).toBe("NOVUSITIOS_CATALOG_FILE no se pudo leer como JSON");

    // El mismo módulo vuelve a intentar después de un fallo.
    vi.resetModules();
    const { getStore } = await import("@/lib/tenancy/almacen");
    await expect(getStore("local")).rejects.toThrow("NOVUSITIOS_CATALOG_FILE");
    writeFileSync(catalogFile, JSON.stringify({ categories: [], products: [] }));
    expect((await getStore("local")).byId("referencia")).not.toBeNull();
  }, 30_000);
});
