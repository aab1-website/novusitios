import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

async function cargar() {
  vi.resetModules();
  return import("@/lib/exp/gcp");
}

describe("acceso REST del experimento", () => {
  beforeEach(() => {
    vi.stubEnv("EXP_PROYECTO", "proyecto-prueba");
    vi.stubEnv("EXP_BASE_PUNTEROS", "base-prueba");
    vi.stubEnv("EXP_TOKEN", "token-de-prueba");
    vi.stubEnv("EXP_PUNTERO_FIJO", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("devuelve el puntero fijo sin llamar a la red", async () => {
    vi.stubEnv("EXP_PUNTERO_FIJO", "fijo");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const { leerPuntero } = await cargar();
    expect(await leerPuntero("demo-a")).toBe("fijo");
    expect(f).not.toHaveBeenCalled();
  });

  it("lee la revisión del documento", async () => {
    const f = vi.fn(async () => Response.json({ fields: { revision: { stringValue: "abc" } } }));
    vi.stubGlobal("fetch", f);
    const { leerPuntero } = await cargar();
    expect(await leerPuntero("demo-a")).toBe("abc");
    const url = String((f.mock.calls[0] as unknown[])[0]);
    expect(url).toContain("/databases/base-prueba/documents/tenants/demo-a/punteros/publicado");
  });

  it("devuelve null si el documento no existe y falla ante otros errores", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    const { leerPuntero } = await cargar();
    expect(await leerPuntero("demo-a")).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    await expect(leerPuntero("demo-a")).rejects.toThrow();
  });

  it("exige la configuración de proyecto y base", async () => {
    vi.stubEnv("EXP_PROYECTO", "");
    const { leerPuntero } = await cargar();
    await expect(leerPuntero("demo-a")).rejects.toThrow();
  });

  it("obtiene y reutiliza el token del servidor de metadatos", async () => {
    vi.stubEnv("EXP_TOKEN", "");
    const f = vi.fn(async () => Response.json({ access_token: "t1", expires_in: 3600 }));
    vi.stubGlobal("fetch", f);
    const { obtenerToken } = await cargar();
    expect(await obtenerToken()).toBe("t1");
    expect(await obtenerToken()).toBe("t1");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("usa EXP_TOKEN local y falla si el servidor de metadatos responde error", async () => {
    const { obtenerToken } = await cargar();
    expect(await obtenerToken()).toBe("token-de-prueba");
    vi.stubEnv("EXP_TOKEN", "");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    const otro = await cargar();
    await expect(otro.obtenerToken()).rejects.toThrow();
  });

  it("identifica la instancia o responde local", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("1234567890")));
    const a = await cargar();
    expect(await a.idInstancia()).toBe("1234567890");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("sin red"))));
    const b = await cargar();
    expect(await b.idInstancia()).toBe("local");
  });
});
