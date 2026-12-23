import { afterEach, describe, expect, it, vi } from "vitest";
import { checkIsolation, testMedia } from "./suite";

// Pruebas mutantes: se rompe una defensa a propósito y la comprobación de aislamiento tiene que ver la fuga.
vi.mock("server-only", () => ({}));

async function leaksWith(mutate: () => void) {
  vi.resetModules();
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
});

describe("mutantes de aislamiento", () => {
  it("sin mutar, la comprobación no ve fugas (control)", async () => {
    expect(await leaksWith(() => {})).toEqual([]);
  }, 60_000);

  it("sin el filtro por comercio hay fugas de contenido, catálogo, medios y configuración", async () => {
    const leaks = await leaksWith(() => vi.doMock("@/lib/tenancy/filtro", () => ({ belongsTo: () => true })));
    const areas = new Set(leaks.map((l) => l.area));
    for (const area of ["contenido: marca", "catálogo: precio", "medios: referencia de A", "configuración: dominios"]) expect(areas).toContain(area);
  }, 60_000);

  it("con el nombre del secreto sin el comercio, un comercio recibe la clave de otro", async () => {
    const leaks = await leaksWith(() =>
      vi.doMock("@/lib/tenancy/secretos", () => ({ SECRET_NAMES: ["commerce-api-key"], secretName: (_tenantId: string, name: string) => `tenant---${name}` })),
    );
    expect(leaks).toContainEqual({ area: "secretos: clave", tenant: "demo-a", detail: '"valor-ficticio-c"' });
  }, 60_000);

  it("con la ruta interna sin el comercio, A y C chocan (mismo hash de sitio)", async () => {
    const leaks = await leaksWith(() =>
      vi.doMock("@/lib/tenancy/ruta-interna", async () => ({
        ...(await vi.importActual<typeof import("@/lib/tenancy/ruta-interna")>("@/lib/tenancy/ruta-interna")),
        internalPath: (_tenantId: string, hash: string, path: string) => `/sitio-interno/${hash}${path}`,
      })),
    );
    expect(leaks).toContainEqual({ area: "ruta interna: colisión", tenant: "demo-c", detail: "misma ruta que demo-a" });
  }, 60_000);
});
