import { afterEach, describe, expect, it, vi } from "vitest";

// La sonda de salud: falla (503, sin detalle) cuando la configuración del servicio haría fallar todo lo demás.

vi.mock("next/server", () => ({ connection: async () => {} }));

/** Importa la ruta de nuevo: el almacén se guarda por proceso. */
async function health(env: Record<string, string>) {
  vi.resetModules();
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  return (await import("@/app/health/route")).GET();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("/health/", () => {
  it.each(["local", "staging", "production"])("con APP_ENV=%s responde 200 sin caché", async (env) => {
    const response = await health({ APP_ENV: env });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ status: "ok" });
  });

  it.each([
    ["APP_ENV vacío", "entorno", { APP_ENV: "" }],
    ["APP_ENV desconocido", "entorno", { APP_ENV: "produccion" }],
    ["el almacén no carga", "almacen", { APP_ENV: "local", NOVUSITIOS_SITE_FILE: "no-existe-privado.json" }],
    ["el comercio de respaldo no existe", "respaldo", { APP_ENV: "staging", NOVUSITIOS_DEMO_SITE: "nadie-privado" }],
    ["los saltos de confianza no son válidos", "saltos", { APP_ENV: "staging", NOVUSITIOS_TRUSTED_PROXY_HOPS: "0-privado" }],
    ["los saltos de confianza están vacíos", "saltos", { APP_ENV: "production", NOVUSITIOS_TRUSTED_PROXY_HOPS: "" }],
  ])("%s: 503 sin caché y sin detalle (causa %s)", async (_case, causa, env) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await health(env);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe('{"status":"error"}');
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({ severity: "ERROR", message: "Configuración no válida: la salud falla", causa });
  });
});
