import { afterEach, describe, expect, it, vi } from "vitest";
import { ipCliente, permitir } from "@/lib/http/limite";
import { BodyError, isJsonRequest, leerJson, leerTexto, sameOrigin, sameOriginStrict } from "@/lib/http/solicitud";

const request = (headers: Record<string, string>, body?: BodyInit) => new Request("http://interno.invalid/", { method: "POST", headers, body, duplex: "half" } as RequestInit);

describe("sameOrigin", () => {
  it.each([
    [{ host: "demo-a.example", origin: "https://demo-a.example" }, true],
    [{ host: "DEMO-A.example", origin: "https://demo-a.example" }, true],
    [{ host: "demo-a.localhost:3000", origin: "http://demo-a.localhost:3000" }, true],
    [{ host: "demo-a.example", origin: "https://demo-c.example" }, false],
    [{ host: "demo-a.example", origin: "no es una dirección" }, false],
    [{ host: "demo-a.example", origin: "https://otro.example", "x-forwarded-host": "otro.example" }, false],
    [{ origin: "https://demo-a.example" }, false],
    [{ host: "demo-a.example" }, true],
    [{ host: "demo-a.example", "sec-fetch-site": "same-origin" }, true],
    [{ host: "demo-a.example", "sec-fetch-site": "cross-site" }, false],
    [{ host: "demo-a.example", "sec-fetch-site": "same-site" }, false],
  ])("%j → %s", (headers, expected) => {
    expect(sameOrigin(request(headers))).toBe(expected);
  });
});

describe("sameOriginStrict", () => {
  it.each([
    [{ host: "demo-a.example", origin: "https://demo-a.example" }, true],
    [{ host: "demo-a.example", "sec-fetch-site": "same-origin" }, true],
    [{ host: "demo-a.example" }, false],
    [{ host: "demo-a.example", "sec-fetch-site": "none" }, false],
    [{ host: "demo-a.example", "sec-fetch-site": "same-site" }, false],
    [{ host: "demo-a.example", "sec-fetch-site": "cross-site" }, false],
    [{ host: "demo-a.example", origin: "https://demo-c.example" }, false],
    [{ host: "demo-a.example", origin: "https://demo-c.example", "sec-fetch-site": "same-origin" }, false],
    [{ host: "demo-a.example", origin: "null" }, false],
    [{ host: "demo-a.example", origin: "https://demo-a.example:8443" }, false],
    [{ host: "demo-a.localhost:3000", origin: "http://demo-a.localhost:4000" }, false],
    [{ host: "DEMO-A.EXAMPLE", origin: "HTTPS://Demo-A.example" }, true],
    // Solo se compara el host: el esquema lo fija el despliegue (HTTPS en Cloud Run).
    [{ host: "demo-a.example", origin: "http://demo-a.example" }, true],
    // Lo que declara el navegador pesa más que la coincidencia del host.
    [{ host: "demo-a.example", origin: "http://demo-a.example", "sec-fetch-site": "cross-site" }, false],
    [{ host: "demo-a.example", origin: "https://demo-a.example", "sec-fetch-site": "same-site" }, false],
    [{ host: "demo-a.example", origin: "https://demo-a.example", "sec-fetch-site": "none" }, false],
    [{ host: "demo-a.example", origin: "https://demo-a.example", "sec-fetch-site": "same-origin" }, true],
  ])("%j → %s", (headers, expected) => {
    expect(sameOriginStrict(request(headers))).toBe(expected);
  });
});

describe("leerTexto y leerJson", () => {
  const chunks = (...parts: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
        controller.close();
      },
    });

  it("leerTexto entrega el cuerpo crudo, partido y sin interpretar, hasta el máximo", async () => {
    expect(await leerTexto(request({}, chunks("nombre=Ana+", "P%C3%A9rez")), 32)).toBe("nombre=Ana+P%C3%A9rez");
    expect(await leerTexto(request({}), 16)).toBe("");
    // El máximo se mide en bytes, no en caracteres.
    expect(await leerTexto(request({}, "ñ".repeat(8)), 16)).toHaveLength(8);
    await expect(leerTexto(request({}, "ñ".repeat(9)), 16)).rejects.toMatchObject({ status: 413 });
  });

  it("corta un cuerpo sin longitud declarada que pasa del máximo", async () => {
    await expect(leerTexto(request({}, chunks("x".repeat(10), "x".repeat(10))), 16)).rejects.toMatchObject({ status: 413 });
  });

  it("rechaza una longitud declarada mayor sin leer", async () => {
    await expect(leerTexto(request({ "content-length": "100" }, "{}"), 16)).rejects.toMatchObject({ status: 413 });
  });

  it("leerJson interpreta el texto y rechaza uno vacío o que no es JSON", () => {
    expect(leerJson('{"a":1}')).toEqual({ a: 1 });
    expect(() => leerJson("")).toThrow(BodyError);
    expect(() => leerJson("no")).toThrow("Cuerpo JSON inválido");
  });

  it("reconoce el tipo de contenido JSON", () => {
    expect(isJsonRequest(request({ "content-type": "Application/JSON; charset=utf-8" }))).toBe(true);
    expect(isJsonRequest(request({ "content-type": "application/x-www-form-urlencoded" }))).toBe(false);
    expect(isJsonRequest(request({}))).toBe(false);
  });
});

describe("límite de solicitudes", () => {
  it("cuenta por clave en una ventana fija", () => {
    expect([1, 2, 3].map(() => permitir("prueba", "a", 2, 1000, 0))).toEqual([true, true, false]);
    expect(permitir("prueba", "b", 2, 1000, 0)).toBe(true);
    expect(permitir("prueba", "a", 2, 1000, 1000)).toBe(true);
  });

  it("al pasar del tope de claves quita las más antiguas", () => {
    expect(permitir("tope", "primera", 1, 1000, 0)).toBe(true);
    for (let i = 0; i < 10_000; i++) permitir("tope", `${i}`, 1, 1000, 1);
    // La primera se descartó: vuelve a contar desde cero.
    expect(permitir("tope", "primera", 1, 1000, 2)).toBe(true);
  });

  it("10.000 claves nuevas en un ámbito no borran el límite agotado en otro", () => {
    expect([1, 2].map(() => permitir("ambito-a", "victima", 1, 60_000, 0))).toEqual([true, false]);
    // Con una ventana más corta y más adelante: la poda de este ámbito no alcanza al otro.
    for (let i = 0; i <= 10_000; i++) permitir("ambito-b", `${i}`, 1, 10, 5000);
    expect(permitir("ambito-a", "victima", 1, 60_000, 5001)).toBe(false);
  });

  it("la poda respeta el vencimiento de cada entrada, no la ventana de quien la provoca", () => {
    expect(permitir("mixto", "larga", 1, 60_000, 0)).toBe(true);
    for (let i = 0; i < 9999; i++) permitir("mixto", `${i}`, 1, 10, 1);
    permitir("mixto", "ultima", 1, 10, 5000);
    expect(permitir("mixto", "larga", 1, 60_000, 5001)).toBe(false);
  });

  it.each([
    [{}, "desconocida"],
    [{ "x-forwarded-for": "198.51.100.9, 203.0.113.7" }, "203.0.113.7"],
    [{ "x-forwarded-for": "::ffff:203.0.113.7" }, "203.0.113.7"],
    [{ "x-forwarded-for": "2001:db8:1:2:3:4:5:6" }, "2001:db8:1:2::/64"],
    [{ "x-forwarded-for": "2001:db8::1%eth0" }, "2001:db8:0:0::/64"],
  ])("ipCliente de %j es %s", (headers, expected) => {
    expect(ipCliente(request(headers as Record<string, string>))).toBe(expected);
  });

  it("solo cuenta el último valor de X-Forwarded-For: lo que anteponga el visitante no cambia la IP", () => {
    const seen = ["1.1.1.1", "2.2.2.2, 3.3.3.3"].map((forged) => ipCliente(request({ "x-forwarded-for": `${forged}, 203.0.113.7` })));
    expect(seen).toEqual(["203.0.113.7", "203.0.113.7"]);
  });

  describe("saltos de confianza", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    const forwarded = request({ "x-forwarded-for": "1.1.1.1, 198.51.100.9, 203.0.113.7" });

    it.each([
      ["1", "203.0.113.7"],
      ["2", "198.51.100.9"],
    ])("con %s toma %s", (hops, expected) => {
      vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", hops);
      expect(ipCliente(forwarded)).toBe(expected);
    });

    it("con menos valores que saltos no toma uno del visitante", () => {
      vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", "2");
      expect(ipCliente(request({ "x-forwarded-for": "203.0.113.7" }))).toBe("desconocida");
    });

    it("con menos valores que saltos advierte una vez por ventana y sin direcciones", () => {
      vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", "3");
      vi.useFakeTimers({ now: Date.now() + 24 * 60 * 60 * 1000 });
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const short = request({ "x-forwarded-for": "198.51.100.9, 203.0.113.7" });
      expect([ipCliente(short), ipCliente(short)]).toEqual(["desconocida", "desconocida"]);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0]?.[0]);
      expect(JSON.parse(line)).toMatchObject({ severity: "WARNING", hops: 3, values: 2 });
      expect(line).not.toContain("203.0.113.7");
      expect(line).not.toContain("198.51.100.9");
      vi.advanceTimersByTime(10 * 60 * 1000);
      ipCliente(short);
      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
      vi.useRealTimers();
    });

    it.each(["", "0", "-1", "1.5", "dos", " 2", "100"])("el valor inválido %j falla cerrado", (hops) => {
      vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", hops);
      expect(() => ipCliente(forwarded)).toThrow("NOVUSITIOS_TRUSTED_PROXY_HOPS");
    });
  });
});
