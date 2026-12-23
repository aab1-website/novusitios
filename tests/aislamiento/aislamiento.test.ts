import { describe, expect, it, vi } from "vitest";
import { checkIsolation, testMedia } from "./suite";

// Criterio 4: cero lecturas cruzadas entre los comercios de prueba. `server-only` solo existe dentro de Next.
vi.mock("server-only", () => ({}));
// El registro de medios de los datos de prueba está vacío: aquí se le agrega uno por comercio.
vi.mock("@/lib/tenancy/datos-prueba", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/tenancy/datos-prueba")>();
  return { testRecords: async (env: "staging") => (await original.testRecords(env)).map((r) => ({ ...r, media: testMedia(r.config.tenantId) })) };
});

describe("aislamiento entre comercios", () => {
  it("contenido, catálogo, medios, secretos y configuración: ninguna fuga", async () => {
    const repo = { ...(await import("@/lib/tenancy/repositorio")), resolveTenantByHost: (await import("@/lib/tenancy/resolucion")).resolveTenantByHost };
    expect(await checkIsolation(repo)).toEqual([]);
  }, 60_000);
});
