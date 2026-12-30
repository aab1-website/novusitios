import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@/lib/tenancy/almacen";
import { contextFromInternalRoute, normalizeHost, resolveTenantByHost } from "@/lib/tenancy/resolucion";
import type { RenderEnv } from "@novusitios/render";

beforeEach(() => {
  vi.stubEnv("APP_ENV", "staging");
  vi.stubEnv("NOVUSITIOS_DEMO_SITE", "");
  vi.stubEnv("NOVUSITIOS_SITE_FILE", "");
});
afterEach(() => vi.unstubAllEnvs());

const tenantOf = async (host: string | null, env: RenderEnv) => (await resolveTenantByHost(host, env))?.tenantId ?? null;

describe("normalizeHost", () => {
  it.each(["DEMO-A.EXAMPLE", "demo-a.example.", "demo-a.example:443", "Demo-A.example.:8080", "demo-a.example"])("«%s» es demo-a.example", (raw) => {
    expect(normalizeHost(raw)).toBe("demo-a.example");
  });

  it.each([
    "demo-a.example..",
    "evil.example@demo-a.example",
    "demo-a.example@evil.example",
    "[::1]",
    "[demo-a.example]",
    "demo-a.example, evil.example",
    "demo-a.example,evil.example",
    " demo-a.example",
    "demo-a.example ",
    "demo-a .example",
    "demo-a.example\t",
    "demo-a.example:abc",
    "demo-a.example:",
    "demo-a.example:443:443",
    "demo-a.example/ruta",
    "demo-a.example\u212A",
    "127.0.0.1",
    "localhost",
    "",
    `${"a".repeat(300)}.example`,
  ])("rechaza «%s»", (raw) => {
    expect(normalizeHost(raw)).toBeNull();
  });

  it("rechaza la ausencia de cabecera y un dominio de más de 253 caracteres", () => {
    expect(normalizeHost(null)).toBeNull();
    expect(normalizeHost(undefined)).toBeNull();
    const label = "a".repeat(63);
    expect(normalizeHost(`${label}.${label}.${label}.${label}.example`)).toBeNull();
  });
});

describe("resolveTenantByHost", () => {
  it("resuelve por dominio exacto, sin distinguir mayúsculas, puerto ni punto final", async () => {
    for (const host of ["DEMO-A.example:443", "demo-a.example."]) expect(await tenantOf(host, "staging")).toBe("demo-a");
    expect(await tenantOf("demo-b.example", "staging")).toBe("demo-b");
    expect(await tenantOf("demo-c.example", "staging")).toBe("demo-c");
  });

  it("fuera de producción resuelve la etiqueta de Cloud Run", async () => {
    expect(await tenantOf("demo-c---x.a.run.app", "staging")).toBe("demo-c");
    expect(await tenantOf("demo-b---sitios-abc.a.run.app", "local")).toBe("demo-b");
    // Una etiqueta de un comercio inexistente, o «---» fuera de run.app, caen en el respaldo.
    expect(await tenantOf("nadie---x.a.run.app", "staging")).toBe("demo-a");
    expect(await tenantOf("demo-c---x.evil.example", "staging")).toBe("demo-a");
    expect(await tenantOf("x.demo-c---x.a.run.app", "staging")).toBe("demo-a");
  });

  it("`<id>.localhost` solo vale en local", async () => {
    expect(await tenantOf("demo-c.localhost:3000", "local")).toBe("demo-c");
    expect(await tenantOf("demo-c.localhost:3000", "staging")).toBe("demo-a");
  });

  it("fuera de producción, un host desconocido, inválido o ausente usa el respaldo", async () => {
    for (const host of ["evil.example", "127.0.0.1:3000", "localhost:3000", `${"a".repeat(300)}.example`, "evil.example@demo-b.example", null]) {
      expect(await tenantOf(host, "staging"), String(host)).toBe("demo-a");
    }
    vi.stubEnv("NOVUSITIOS_DEMO_SITE", "demo-b");
    expect(await tenantOf("evil.example", "staging")).toBe("demo-b");
  });

  it("un comercio de respaldo desconocido es un error", async () => {
    vi.stubEnv("NOVUSITIOS_DEMO_SITE", "demo-z");
    await expect(resolveTenantByHost("evil.example", "staging")).rejects.toThrow("NOVUSITIOS_DEMO_SITE");
  });

  it("sin ambiente explícito lee APP_ENV; uno ausente o desconocido es un error", async () => {
    expect((await resolveTenantByHost("demo-a.example"))?.env).toBe("staging");
    for (const value of ["", "prod"]) {
      vi.stubEnv("APP_ENV", value);
      await expect(resolveTenantByHost("demo-a.example")).rejects.toThrow("APP_ENV");
    }
  });

  it("en producción no hay datos de prueba: ningún host resuelve", async () => {
    for (const host of ["demo-a.example", "demo-c---x.a.run.app", "evil.example", "demo-a.localhost", null]) {
      expect(await tenantOf(host, "production"), String(host)).toBeNull();
    }
  });

  it("con datos en producción resuelve solo el dominio exacto, sin direcciones de plataforma ni respaldo", async () => {
    vi.resetModules();
    vi.doMock("@/lib/tenancy/almacen", async () => {
      const { createMemoryStore } = await vi.importActual<typeof import("@/lib/tenancy/almacen-memoria")>("@/lib/tenancy/almacen-memoria");
      const { testRecords } = await vi.importActual<typeof import("@/lib/tenancy/datos-prueba")>("@/lib/tenancy/datos-prueba");
      return { getStore: async () => createMemoryStore(await testRecords("staging")) };
    });
    const { resolveTenantByHost: resolve } = await import("@/lib/tenancy/resolucion");
    expect((await resolve("demo-c.example", "production"))?.tenantId).toBe("demo-c");
    for (const host of ["demo-c---x.a.run.app", "demo-c.localhost", "evil.example", "x-demo-c.example", "sub.demo-c.example"]) expect(await resolve(host, "production"), host).toBeNull();
    vi.doUnmock("@/lib/tenancy/almacen");
    vi.resetModules();
  });

  it("el contexto es inmutable", async () => {
    expect(Object.isFrozen(await resolveTenantByHost("demo-a.example", "staging"))).toBe(true);
  });
});

describe("contextFromInternalRoute", () => {
  it("exige un comercio existente y su versión publicada", async () => {
    const store = await getStore("staging");
    const [a, b, c] = ["demo-a", "demo-b", "demo-c"].map((id) => store.version(id)!) as [string, string, string];
    expect((await contextFromInternalRoute("demo-a", a))?.tenantId).toBe("demo-a");
    expect((await contextFromInternalRoute("demo-c", c))?.tenantId).toBe("demo-c");
    // A y C comparten el sitio, no la versión; y el hash del sitio ya no abre la ruta.
    for (const other of [b, c, store.site("demo-a")!.hash, "f".repeat(64)]) expect(await contextFromInternalRoute("demo-a", other)).toBeNull();
    expect(await contextFromInternalRoute("nadie", a)).toBeNull();
    expect(await contextFromInternalRoute("../demo-a", a)).toBeNull();
    expect(await contextFromInternalRoute("demo-a", a.toUpperCase())).toBeNull();
    expect(await contextFromInternalRoute("demo-a", "")).toBeNull();
  });
});
