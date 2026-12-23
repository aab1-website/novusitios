import { demoSiteA } from "@novusitios/esquema/fixtures";
import { BlockRenderer, emptyPageData, nullMediaResolver } from "@novusitios/render";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/contacto/route";
import * as almacen from "@/lib/tenancy/almacen";
import { getCommerce, getRenderFeatures } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

// Envío del formulario de contacto: llega solo al comercio del `Host` y ningún dato de la persona queda en los registros.

vi.mock("server-only", () => ({}));

const PERSON = { name: "Persona Inventada Zeta", email: "zeta.inventada@correo.example", phone: "+591 70000123", message: "Texto reservado que no debe registrarse." };
const VALID = { blockId: "contact-block", ...PERSON };

const logged: unknown[][] = [];
let visitor = 0;

beforeEach(() => {
  vi.stubEnv("APP_ENV", "staging");
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
  // Cada prueba usa otra dirección de visitante: el límite no se comparte entre pruebas.
  visitor += 1;
  // Las ventanas del límite viven en el proceso: cada prueba empieza de cero.
  (globalThis as { __novusitiosAmbitos?: Map<string, unknown> }).__novusitiosAmbitos?.clear();
});

afterEach(() => {
  // Ni el contenido ni la clave de cada campo llegan a los registros.
  const all = JSON.stringify(logged);
  for (const value of Object.values(PERSON)) expect(all).not.toContain(value);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

type Options = { host?: string; origin?: string | null; type?: string; ip?: string; headers?: Record<string, string> };

function post(body: unknown, { host = "demo-a.example", origin = `https://${host}`, type = "application/json", ip, headers = {} }: Options = {}) {
  const text = typeof body === "string" ? body : type === "application/json" ? JSON.stringify(body) : new URLSearchParams(body as Record<string, string>).toString();
  return POST(
    new Request("http://interno.invalid/api/contacto/", {
      method: "POST",
      headers: { host, ...(origin === null ? {} : { origin }), "content-type": type, "x-forwarded-for": ip ?? `198.51.100.${visitor}`, ...headers },
      body: text,
    }),
  );
}

async function commerceOf(tenant: string) {
  return getCommerce((await resolveTenantByHost(`${tenant}.example`, "staging"))!);
}

const counts = async () => Promise.all(["demo-a", "demo-c"].map(async (t) => (await commerceOf(t)).leadCount()));

/** Sustituye la configuración de todos los comercios por una sin recepción de mensajes. */
async function withoutLeads() {
  const store = await almacen.getStore("staging");
  vi.spyOn(almacen, "getStore").mockResolvedValue({ ...store, byId: (id) => ({ ...store.byId(id)!, commerce: { provider: "simulated", leads: false } }) });
}

describe("POST /api/contacto/", () => {
  it("entrega el mensaje solo al comercio del Host, con el asunto del sitio", async () => {
    const commerce = await commerceOf("demo-c");
    const sent = vi.spyOn(commerce, "createLead");
    const [a, c] = await counts();
    const response = await post(VALID, { host: "demo-c.example" });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await counts()).toEqual([a, c! + 1]);
    expect(sent).toHaveBeenCalledWith({ subject: "Consulta desde el sitio de ejemplo", ...PERSON });
    expect(logged).toContainEqual([JSON.stringify({ severity: "INFO", message: "Contacto recibido", tenantId: "demo-c" })]);
  });

  it("el navegador no puede elegir el comercio ni el asunto", async () => {
    const before = await counts();
    expect((await post({ ...VALID, tenantId: "demo-c" })).status).toBe(422);
    expect((await post({ ...VALID, subject: "Otro" })).status).toBe(422);
    expect(await counts()).toEqual(before);
    // La cabecera reenviada no cambia el comercio.
    expect((await post(VALID, { headers: { "x-forwarded-host": "demo-c.example" } })).status).toBe(201);
    expect(await counts()).toEqual([before[0]! + 1, before[1]]);
  });

  it.each([
    ["ajeno", "https://atacante.invalid"],
    ["de otro comercio", "https://demo-c.example"],
    ["nulo", "null"],
    ["con otro puerto", "https://demo-a.example:8443"],
    ["ausente", null],
  ])("un Origin %s da 403", async (_name, origin) => {
    const before = await counts();
    const response = await post(VALID, { origin });
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await counts()).toEqual(before);
  });

  it("el sexto envío en la ventana da 429, por comercio y dirección", async () => {
    for (let i = 0; i < 5; i++) expect((await post(VALID)).status).toBe(201);
    expect((await post(VALID)).status).toBe(429);
    // Otra dirección y otro comercio tienen su propia cuenta; anteponer un valor a X-Forwarded-For no la cambia.
    expect((await post(VALID, { headers: { "x-forwarded-for": `203.0.113.9, 198.51.100.${visitor}` } })).status).toBe(429);
    expect((await post(VALID, { ip: "203.0.113.9" })).status).toBe(201);
    expect((await post(VALID, { host: "demo-c.example" })).status).toBe(201);
  });

  it("sin Origin admite solo Sec-Fetch-Site: same-origin", async () => {
    for (const site of ["same-site", "none", "cross-site"]) expect((await post(VALID, { origin: null, headers: { "sec-fetch-site": site } })).status).toBe(403);
    expect((await post(VALID, { origin: null, headers: { "sec-fetch-site": "same-origin" } })).status).toBe(201);
  });

  it.each(["name", "email", "message", "blockId", "website"])("el campo %s repetido da 422 y no envía nada", async (field) => {
    const before = await counts();
    const form = new URLSearchParams({ ...VALID, website: "" });
    form.append(field, form.get(field)!);
    const response = await post(form.toString(), { type: "application/x-www-form-urlencoded" });
    expect(response.status).toBe(422);
    expect(await counts()).toEqual(before);
  });

  it("el comercio admite 60 mensajes en la ventana, aunque vengan de direcciones distintas", async () => {
    const send = (i: number, host = "demo-a.example") => post(VALID, { host, ip: `203.0.113.${i}` });
    // Los rechazados no gastan el cupo del comercio.
    expect((await post({ ...VALID, message: "corto" }, { ip: "192.0.2.1" })).status).toBe(422);
    for (let i = 1; i <= 60; i++) expect((await send(i)).status).toBe(201);
    expect((await send(61)).status).toBe(429);
    expect((await send(62, "demo-c.example")).status).toBe(201);
  });

  it("al alcanzar el tope del comercio registra una sola advertencia por ventana, sin datos del visitante", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const warning = [JSON.stringify({ severity: "WARNING", message: "Tope de mensajes de contacto alcanzado", tenantId: "demo-a" })];
      const warnings = () => logged.filter((args) => String(args[0]).includes("WARNING"));
      const fill = async () => {
        for (let i = 1; i <= 60; i++) expect((await post(VALID, { ip: `203.0.113.${i}` })).status).toBe(201);
      };
      await fill();
      expect(warnings()).toEqual([]);
      for (const i of [61, 62]) expect((await post(VALID, { ip: `203.0.113.${i}` })).status).toBe(429);
      expect(warnings()).toEqual([warning]);
      // Ventana siguiente: vuelve a avisar, una vez.
      vi.advanceTimersByTime(10 * 60 * 1000);
      await fill();
      expect((await post(VALID, { ip: "203.0.113.63" })).status).toBe(429);
      expect(warnings()).toEqual([warning, warning]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("una configuración de saltos inválida da 500 sin almacenar y sin detalle", async () => {
    vi.stubEnv("NOVUSITIOS_TRUSTED_PROXY_HOPS", "0");
    const response = await post(VALID);
    expect(response.status).toBe(500);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ ok: false });
    expect(logged).toEqual([[JSON.stringify({ severity: "ERROR", message: "Fallo al recibir un contacto", tenantId: "demo-a" })]]);
  });

  it("un cuerpo de más de 8 KiB da 413, aunque no declare su largo", async () => {
    expect((await post({ ...VALID, message: "a".repeat(9000) })).status).toBe(413);
  });

  it("otro tipo de contenido da 415", async () => {
    expect((await post("hola", { type: "text/plain" })).status).toBe(415);
  });

  it("un JSON roto da 400", async () => {
    expect((await post("{")).status).toBe(400);
  });

  it.each([
    ["un arreglo", []],
    ["sin correo", { ...VALID, email: undefined }],
    ["mensaje corto", { ...VALID, message: "corto" }],
    ["un nombre con salto de línea", { ...VALID, name: "Ana\r\nBcc: v@x.example" }],
    ["un nombre con nulo", { ...VALID, name: "Ana\u0000Prueba" }],
    ["un nombre con control de dirección", { ...VALID, name: "Ana\u202EPrueba" }],
    ["un teléfono con salto de línea", { ...VALID, phone: "123\r\nX: y" }],
    ["un teléfono con letras", { ...VALID, phone: "abc no telefono" }],
  ])("%s da 422", async (_name, body) => {
    const response = await post(body);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ ok: false });
  });

  it("el campo trampa lleno da 200 y no envía nada", async () => {
    const before = await counts();
    for (const type of ["application/json", "application/x-www-form-urlencoded"]) {
      expect((await post({ ...VALID, website: "https://spam.invalid" }, { type })).status).toBe(200);
    }
    expect(await counts()).toEqual(before);
    expect(logged).toEqual([]);
  });

  it("un formulario sin JavaScript vuelve a la página del bloque, no a la del Referer", async () => {
    const before = await counts();
    const response = await post({ ...VALID, phone: "", website: "" }, { type: "application/x-www-form-urlencoded", headers: { referer: "https://atacante.invalid/" } });
    expect(response.status).toBe(303);
    const page = demoSiteA.pages.find((p) => p.blocks.some((b) => b.id === "contact-block"))!;
    expect(response.headers.get("location")).toBe(`${page.path}#enviado-contact-block`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await counts()).toEqual([before[0]! + 1, before[1]]);
  });

  describe("errores de un formulario sin JavaScript", () => {
    const navigation = { type: "application/x-www-form-urlencoded", headers: { accept: "text/html,application/xhtml+xml" } };

    async function expectErrorNotice(response: Response) {
      expect(response.status).toBe(303);
      // Ni consulta ni datos del visitante en la dirección: solo la página del sitio y el fragmento.
      expect(response.headers.get("location")).toBe("/contacto/#error-contact-block");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }

    it.each([
      ["datos inválidos", { ...VALID, message: "corto" }],
      ["un bloque inexistente", { ...VALID, blockId: "no-existe" }],
      ["un cuerpo demasiado grande", { ...VALID, message: "a".repeat(9000) }],
      ["un campo repetido", `${new URLSearchParams(VALID).toString()}&name=otro`],
    ])("con %s vuelve a la página con #error", async (_name, body) => {
      const before = await counts();
      await expectErrorNotice(await post(body, navigation));
      expect(await counts()).toEqual(before);
    });

    it("el sexto envío y un fallo de entrega también", async () => {
      vi.spyOn(await commerceOf("demo-a"), "createLead").mockRejectedValueOnce(new Error("falló"));
      await expectErrorNotice(await post(VALID, navigation));
      for (let i = 0; i < 4; i++) expect((await post(VALID, navigation)).headers.get("location")).toBe("/contacto/#enviado-contact-block");
      await expectErrorNotice(await post(VALID, navigation));
    });

    it("el campo trampa lleno se ve como un envío correcto y no envía nada", async () => {
      const before = await counts();
      expect((await post({ ...VALID, website: "x" }, navigation)).headers.get("location")).toBe("/contacto/#enviado-contact-block");
      expect(await counts()).toEqual(before);
    });

    it("un envío desde otro sitio sigue dando 403", async () => {
      expect((await post(VALID, { ...navigation, origin: "https://atacante.invalid" })).status).toBe(403);
    });
  });

  it.each(["no-existe", "home-contact"])("el bloque %s (inexistente o sin formulario) da 404", async (blockId) => {
    expect((await post({ ...VALID, blockId })).status).toBe(404);
  });

  it("un comercio que no recibe mensajes da 409 y su bloque muestra el aviso", async () => {
    await withoutLeads();
    const before = await counts();
    expect((await post(VALID, { host: "demo-b.example" })).status).toBe(404);
    expect((await post(VALID)).status).toBe(409);
    expect(await counts()).toEqual(before);
    const ctx = (await resolveTenantByHost("demo-a.example", "staging"))!;
    expect((await getRenderFeatures(ctx)).contactForm).toBe(false);
  });

  it("si la entrega falla, da 502 y el registro no cita el error", async () => {
    vi.spyOn(await commerceOf("demo-a"), "createLead").mockRejectedValue(new Error(`falló con ${PERSON.email}`));
    expect((await post(VALID)).status).toBe(502);
    expect(logged).toEqual([[JSON.stringify({ severity: "ERROR", message: "Contacto no entregado", tenantId: "demo-a" })]]);
  });

  it("en producción, un Host desconocido da 404", async () => {
    vi.stubEnv("APP_ENV", "production");
    expect((await post(VALID, { host: "atacante.invalid" })).status).toBe(404);
  });
});

describe("formulario del bloque de contacto", () => {
  const page = demoSiteA.pages.find((p) => p.blocks.some((b) => b.id === "contact-block"))!;
  const draw = (contactForm: boolean): string =>
    renderToStaticMarkup(
      createElement(BlockRenderer, {
        page,
        data: emptyPageData(),
        ctx: { site: demoSiteA, media: nullMediaResolver, env: "staging", currentPath: page.path, features: { contactForm, shopActions: true } },
      }),
    );

  it("habilitado: se envía por POST a la API, con el bloque y sin el asunto", () => {
    const html = draw(true);
    const tag = html.match(/<form [^>]*>/)![0];
    expect(tag).toContain('method="post"');
    expect(tag).toContain('action="/api/contacto/"');
    expect(html).toContain('name="blockId" value="contact-block"');
    expect(html).toContain('name="website"');
    // Avisos del envío sin JavaScript: ocultos hasta que la dirección apunte a ellos.
    for (const [id, role] of [["enviado", "status"], ["error", "alert"]]) {
      expect(html).toMatch(new RegExp(`<p id="${id}-contact-block" role="${role}" tabindex="-1" class="hidden [^"]*target:block"`));
    }
    expect(html).not.toContain("Consulta desde el sitio de ejemplo");
    expect(html).not.toContain("disabled");
  });

  it("deshabilitado: sin destino, con el botón deshabilitado y su aviso", () => {
    const html = draw(false);
    expect(html).not.toMatch(/<form[^>]*\saction=/);
    expect(html).not.toContain('name="blockId"');
    expect(html).toContain("disabled");
    expect(html).toContain("El envío de mensajes aún no está disponible en este sitio.");
  });
});
