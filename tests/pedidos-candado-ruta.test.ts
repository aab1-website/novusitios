import { afterEach, describe, expect, it, vi } from "vitest";
import type { RenderEnv } from "@novusitios/render";
import { bindStore, storeOf, type TenantContext } from "@/lib/tenancy/contexto";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";
import { NOT_FOUND_PATH, canonicalPage } from "@/lib/tenancy/ruta-interna";

// La capa del `proxy` del candado: la página de un pedido solo existe si lo admiten el contexto **y** el proceso.

// Producción todavía no tiene comercios: se le prestan los de prueba para que solo el candado cierre la página.
vi.mock("@/lib/tenancy/almacen", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/tenancy/almacen")>();
  return { getStore: () => original.getStore("staging") };
});

afterEach(() => vi.unstubAllEnvs());

const PATHS = ["/pago/pedido/ped-0123456789ab/", "/_pedido/"];

/** Se arma antes de fijar `APP_ENV`: los datos de prueba no se cargan con el proceso en producción. */
async function context(env: RenderEnv): Promise<TenantContext> {
  const resolved = (await resolveTenantByHost("demo-a.example", "staging"))!;
  const ctx = { ...resolved, env };
  bindStore(ctx, storeOf(resolved));
  return ctx;
}

describe("candado de la página de pedido en la ruta interna", () => {
  it.each<[RenderEnv, string]>([
    ["staging", "production"],
    ["local", "production"],
    ["production", "staging"],
    ["production", "local"],
    ["production", "production"],
  ])("con el contexto en %s y el proceso en %s, la página de pedido no existe", async (env, process) => {
    const ctx = await context(env);
    vi.stubEnv("APP_ENV", process);
    for (const path of PATHS) expect(await canonicalPage(ctx, path), path).toEqual({ path: NOT_FOUND_PATH, found: false, search: false });
  });

  it.each<[RenderEnv, string]>([
    ["staging", "staging"],
    ["local", "local"],
  ])("con el contexto en %s y el proceso en %s, existe", async (env, process) => {
    const ctx = await context(env);
    vi.stubEnv("APP_ENV", process);
    for (const path of PATHS) expect(await canonicalPage(ctx, path), path).toEqual({ path: "/_pedido/", found: true, search: false });
  });
});
