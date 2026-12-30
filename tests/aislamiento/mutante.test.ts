import { afterEach, describe, expect, it, vi } from "vitest";
import { checkIsolation, testMedia } from "./suite";

// Pruebas mutantes: se rompe una defensa a propósito y la comprobación de aislamiento tiene que ver la fuga.
vi.mock("server-only", () => ({}));

async function leaksWith(mutate: () => void) {
  vi.resetModules();
  // `contextFromInternalRoute` toma el ambiente del proceso: el mismo que el de la resolución.
  vi.stubEnv("APP_ENV", "staging");
  vi.doMock("@/lib/tenancy/datos-prueba", async () => {
    const original = await vi.importActual<typeof import("@/lib/tenancy/datos-prueba")>("@/lib/tenancy/datos-prueba");
    return { testRecords: async (env: "staging") => (await original.testRecords(env)).map((r) => ({ ...r, media: testMedia(r.config.tenantId) })) };
  });
  mutate();
  const repo = {
    ...(await import("@/lib/tenancy/repositorio")),
    ...(await import("@/lib/tenancy/resolucion")),
    ...(await import("@/lib/tenancy/ruta-interna")),
  };
  return checkIsolation(repo);
}

afterEach(() => {
  vi.doUnmock("@/lib/tenancy/filtro");
  vi.doUnmock("@/lib/tenancy/secretos");
  vi.doUnmock("@/lib/tenancy/ruta-interna");
  vi.doUnmock("@/lib/tenancy/almacen");
  vi.doUnmock("@novusitios/comercio/simulado");
  vi.unstubAllEnvs();
});

describe("mutantes de aislamiento", () => {
  it("sin mutar, la comprobación no ve fugas (control)", async () => {
    expect(await leaksWith(() => {})).toEqual([]);
  }, 60_000);

  const withoutFilter = () => vi.doMock("@/lib/tenancy/filtro", () => ({ belongsTo: () => true }));

  it("sin el filtro por comercio hay fugas de contenido, medios y configuración; el precio falla por la clave", async () => {
    const leaks = await leaksWith(withoutFilter);
    const areas = new Set(leaks.filter((l) => l.kind === "fuga").map((l) => l.area));
    for (const area of ["contenido: marca", "medios: referencia de A", "configuración: dominios"]) expect(areas).toContain(area);
    expect(leaks).toContainEqual({ kind: "error", area: "catálogo: precio", tenant: "demo-c", detail: "Clave de comercio inválida" });
  }, 60_000);

  it("sin el filtro y sin la comprobación de la clave, un comercio ve el precio ajeno", async () => {
    const leaks = await leaksWith(() => {
      withoutFilter();
      vi.doMock("@novusitios/comercio/simulado", async () => {
        const original = await vi.importActual<typeof import("@novusitios/comercio/simulado")>("@novusitios/comercio/simulado");
        return { ...original, createSimulatedCommerce: (o: Parameters<typeof original.createSimulatedCommerce>[0]) => original.createSimulatedCommerce({ ...o, expectedApiKey: o.apiKey }) };
      });
    });
    expect(leaks).toContainEqual({ kind: "fuga", area: "catálogo: precio", tenant: "demo-c", detail: '"Bs 100,00"' });
  }, 60_000);

  it("con el nombre del secreto sin el comercio, el almacén no carga y ningún comercio recibe datos", async () => {
    const leaks = await leaksWith(() =>
      vi.doMock("@/lib/tenancy/secretos", () => ({ SECRET_NAMES: ["commerce-api-key"], secretName: (_tenantId: string, name: string) => `tenant---${name}` })),
    );
    expect(leaks).toEqual(["demo-a", "demo-b", "demo-c"].map((tenant) => ({ kind: "error", area: "resolución", tenant, detail: "Nombre de secreto repetido entre comercios" })));
  }, 60_000);

  it("si el almacén entrega el secreto de otro comercio, la comprobación ve la fuga", async () => {
    const leaks = await leaksWith(() =>
      vi.doMock("@/lib/tenancy/almacen", async () => {
        const original = await vi.importActual<typeof import("@/lib/tenancy/almacen")>("@/lib/tenancy/almacen");
        return {
          getStore: async (env: "staging") => {
            const store = await original.getStore(env);
            return { ...store, secret: () => store.secret("tenant-demo-c--commerce-api-key") };
          },
        };
      }),
    );
    expect(leaks).toContainEqual({ kind: "fuga", area: "secretos: clave", tenant: "demo-a", detail: '"valor-ficticio-demo-c"' });
  }, 60_000);

  // A y C ya no coinciden solos (sus catálogos difieren): se les fuerza la misma versión.
  const withSameVersion = () =>
    vi.doMock("@/lib/tenancy/almacen", async () => {
      const original = await vi.importActual<typeof import("@/lib/tenancy/almacen")>("@/lib/tenancy/almacen");
      const { sameVersionStore } = await import("./dobles-almacen");
      return { getStore: async (env: "staging") => sameVersionStore(await original.getStore(env)) };
    });

  it("con la misma versión en A y C y la ruta interna completa, no hay fugas (control)", async () => {
    expect(await leaksWith(withSameVersion)).toEqual([]);
  }, 60_000);

  it("con la ruta interna sin el comercio y la misma versión, A y C chocan", async () => {
    const leaks = await leaksWith(() => {
      withSameVersion();
      vi.doMock("@/lib/tenancy/ruta-interna", async () => ({
        ...(await vi.importActual<typeof import("@/lib/tenancy/ruta-interna")>("@/lib/tenancy/ruta-interna")),
        internalPath: (_tenantId: string, version: string, path: string) => `/sitio-interno/${version}${path}`,
      }));
    });
    expect(leaks).toContainEqual({ kind: "fuga", area: "ruta interna: colisión", tenant: "demo-c", detail: "misma ruta que demo-a" });
  }, 60_000);
});
