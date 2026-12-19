import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// C4: fuente de datos del bloque 3. `server-only` y `connection()` solo existen dentro de Next: se sustituyen.
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));

async function load() {
  vi.resetModules();
  return (await import("@/lib/sitio/fuente")).obtenerSitioActual();
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "fuente-"));
  vi.stubEnv("APP_ENV", "local");
  vi.stubEnv("NOVUSITIOS_DEMO_SITE", "");
  vi.stubEnv("NOVUSITIOS_SITE_FILE", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("obtenerSitioActual", () => {
  it("por omisión devuelve el dato de prueba A con su catálogo ficticio, sin archivos", async () => {
    vi.stubEnv("NOVUSITIOS_DEMO_SITE", "");
    vi.stubEnv("APP_ENV", "staging");
    const current = await load();
    expect(current.site).toEqual(demoSiteA);
    expect(current.env).toBe("staging");
    expect((await current.catalog.rootCategories()).map((c) => c.slug)).toEqual(["chales", "mantas"]);
    expect(current.media.resolve(demoSiteA.brand.logoOnLight)).toBeNull();
    // Límite explícito: es la primera importación de la fuente y con la máquina cargada agotó los 5 s por omisión (sola tarda 1,4 s).
  }, 20_000);

  it("demo-b devuelve el dato de prueba B", async () => {
    vi.stubEnv("NOVUSITIOS_DEMO_SITE", "demo-b");
    const current = await load();
    expect(current.site).toEqual(demoSiteB);
    expect((await current.catalog.rootCategories()).map((c) => c.slug)).toEqual(["tazas"]);
  });

  it("un valor de demo desconocido es un error", async () => {
    vi.stubEnv("NOVUSITIOS_DEMO_SITE", "demo-c");
    await expect(load()).rejects.toThrow("NOVUSITIOS_DEMO_SITE");
  });

  it("en producción lanza el error y no sirve datos de prueba", async () => {
    vi.stubEnv("APP_ENV", "production");
    await expect(load()).rejects.toThrow("Los datos de prueba no se sirven en producción");
  });

  it("un APP_ENV ausente o desconocido es un error", async () => {
    vi.stubEnv("APP_ENV", "");
    await expect(load()).rejects.toThrow("APP_ENV");
    vi.stubEnv("APP_ENV", "prod");
    await expect(load()).rejects.toThrow("APP_ENV");
  });

  it("en local lee un archivo de sitio válido", async () => {
    const file = path.join(dir, "sitio.json");
    writeFileSync(file, JSON.stringify(demoSiteB));
    vi.stubEnv("NOVUSITIOS_SITE_FILE", file);
    const current = await load();
    expect(current.site).toEqual(demoSiteB);
    expect(current.env).toBe("local");
    // Un sitio leído de archivo no hereda el catálogo ficticio de ningún dato de prueba.
    expect(await current.catalog.rootCategories()).toEqual([]);
  });

  it("fuera de local el archivo de sitio se ignora", async () => {
    const file = path.join(dir, "sitio.json");
    writeFileSync(file, JSON.stringify(demoSiteB));
    vi.stubEnv("NOVUSITIOS_SITE_FILE", file);
    vi.stubEnv("APP_ENV", "staging");
    expect((await load()).site).toEqual(demoSiteA);
  });

  it("un archivo inválido da error sin volcar su contenido", async () => {
    const file = path.join(dir, "sitio.json");
    vi.stubEnv("NOVUSITIOS_SITE_FILE", file);
    writeFileSync(file, '{"campo-x": "CONTENIDO-OCULTO-123", ');
    await expect(load()).rejects.toThrow("no se pudo leer como JSON");
    await load().catch((e: Error) => expect(e.message).not.toContain("CONTENIDO-OCULTO-123"));
    writeFileSync(file, JSON.stringify({ schemaVersion: 1, brand: { name: "CONTENIDO-OCULTO-123" } }));
    await expect(load()).rejects.toThrow("no cumple el esquema");
    await load().catch((e: Error) => expect(e.message).not.toContain("CONTENIDO-OCULTO-123"));
    vi.stubEnv("NOVUSITIOS_SITE_FILE", path.join(dir, "no-existe.json"));
    await expect(load()).rejects.toThrow("no se pudo leer como JSON");
  });
});
