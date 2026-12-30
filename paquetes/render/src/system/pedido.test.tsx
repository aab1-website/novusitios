// @vitest-environment jsdom
import { demoSiteA } from "@novusitios/esquema/fixtures";
import axe from "axe-core";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderContext } from "../context.ts";
import { nullMediaResolver } from "../media.tsx";
import { CART_STORAGE_KEY, subscribeCart } from "../shop/cartStore.ts";
import { FakeQr } from "../shop/FakeQr.tsx";
import { CheckoutPage } from "./CartPage.tsx";
import { SystemView } from "./SystemView.tsx";

// Pedido de prueba en el navegador: formulario sin montos, estado solo con las etiquetas del servidor y un QR que no es QR.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const REF = "ped-0123456789ab";
const TOKEN = "t".repeat(43);

let root: Root;
let container: HTMLElement;
const assign = vi.fn<(url: string) => void>();

const ctx = (testPayments?: boolean): RenderContext => ({ site: demoSiteA, media: nullMediaResolver, env: "staging", currentPath: "", features: { contactForm: false, shopActions: true, testPayments } });

const CART = JSON.stringify([{ slug: "chal-demo", quantity: 2, name: "Chal de ejemplo" }]);
const QUOTE = { lines: [{ slug: "chal-demo", name: "Chal de ejemplo", quantity: 2, unitPriceLabel: "Bs 7,00", subtotalLabel: "Bs 9,99" }], issues: [], totalLabel: "Bs 123,00" };
// Etiquetas deliberadamente incoherentes: si el navegador calculara algo, no coincidirían.
const ORDER = { ref: REF, status: "pending_payment", lines: QUOTE.lines, totalLabel: "Bs 123,00", totalCents: 1, payment: { simulated: true } };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

function stubFetch(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const spy = vi.fn<Fetch>(async (url, init) => respond(url, init));
  vi.stubGlobal("fetch", spy);
  return spy;
}

async function render(node: ReactNode): Promise<void> {
  await act(async () => root.render(node));
}

const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);

const click = async (text: string): Promise<void> => {
  await act(async () => button(text)!.click());
};

async function fill(name: string, value: string): Promise<void> {
  await act(async () => {
    container.querySelector<HTMLInputElement>(`input[name=${name}]`)!.value = value;
  });
}

async function fillForm(): Promise<void> {
  await fill("name", "Persona Ficticia");
  await fill("email", "persona@demo.example");
  await fill("phone", "70000000");
}

const submit = async (): Promise<void> => {
  await act(async () => {
    container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve));
  });
};

async function expectNoViolations(): Promise<void> {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(CART_STORAGE_KEY, CART);
  subscribeCart(() => {})();
  assign.mockClear();
  container = document.createElement("div");
  document.body.replaceChildren(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

const posts = (spy: ReturnType<typeof stubFetch>) => spy.mock.calls.filter(([url]) => url === "/api/pedidos/");
const keyOf = (init: RequestInit) => (init.headers as Record<string, string>)["idempotency-key"];

function checkoutFetch(order: () => Response | Promise<Response>) {
  return stubFetch((url) => (url === "/api/pedidos/" ? order() : Response.json(QUOTE)));
}

/** `location` de prueba: `jsdom` no permite espiar `assign`. */
function stubLocation(path: string, hash = ""): void {
  vi.stubGlobal("location", { pathname: path, hash, assign });
}

describe("pago de prueba", () => {
  it("sin testPayments el pago muestra el aviso y no hay formulario", async () => {
    stubFetch(() => Response.json(QUOTE));
    for (const value of [undefined, false]) {
      await render(<CheckoutPage ctx={ctx(value)} />);
      expect(container.textContent).toContain("El pago en línea aún no está disponible en este sitio.");
      expect(container.querySelector("form, input")).toBeNull();
    }
  });

  it("con testPayments el formulario usa POST y no envía montos", async () => {
    stubLocation("/pago/");
    const spy = checkoutFetch(() => Response.json({ order: { ref: REF }, token: TOKEN }, { status: 201 }));
    await render(<CheckoutPage ctx={ctx(true)} />);
    expect(container.textContent).toContain("Use datos ficticios.");
    expect(container.querySelector("form")?.getAttribute("method")).toBe("post");
    expect(container.querySelector("form")?.noValidate).toBe(false);
    // Es un formulario de prueba: el navegador no ofrece los datos reales de la persona.
    for (const name of ["name", "email", "phone"]) expect(container.querySelector(`input[name="${name}"]`)?.getAttribute("autocomplete"), name).toBe("off");
    expect([...container.querySelectorAll("input")].map((i) => [i.name, i.required, i.closest("label") !== null])).toEqual([
      ["name", true, true],
      ["email", true, true],
      ["phone", true, true],
    ]);
    // Todo campo obligatorio lo dice en su etiqueta.
    for (const label of container.querySelectorAll("form label")) expect(label.textContent).toContain("(requerido)");
    await fillForm();
    await submit();
    const [[, init]] = posts(spy) as [[string, RequestInit]];
    expect(init.method).toBe("POST");
    expect(keyOf(init)).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(init.body as string)).toEqual({ items: [{ slug: "chal-demo", quantity: 2 }], customer: { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" } });
    expect(assign).toHaveBeenCalledExactlyOnceWith(`/pago/pedido/${REF}/#t=${TOKEN}`);
    expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY)!)).toEqual([]);
  });

  it("reutiliza la clave solo al reintentar lo mismo tras un fallo de red o un 5xx", async () => {
    const answers: (() => Response)[] = [
      () => {
        throw new TypeError("sin red");
      },
      () => new Response("{}", { status: 500 }),
      () => new Response("{}", { status: 429 }),
      () => new Response("{}", { status: 500 }),
      () => new Response("{}", { status: 500 }),
    ];
    const spy = checkoutFetch(() => answers.shift()!());
    await render(<CheckoutPage ctx={ctx(true)} />);
    await fillForm();
    for (let i = 0; i < 4; i++) await submit();
    await fill("name", "Otra Persona");
    await submit();
    const keys = posts(spy).map(([, init]) => keyOf(init));
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[0]);
    expect(keys[4]).not.toBe(keys[3]);
    expect(container.textContent).toContain("No pudimos crear el pedido.");
  });

  it("con un 201 de cuerpo cortado, el reintento usa la misma clave y no duplica el pedido", async () => {
    stubLocation("/pago/");
    const answers = [new Response('{"order":{"ref":', { status: 201 }), Response.json({ order: { ref: REF }, token: TOKEN }, { status: 200 })];
    const spy = checkoutFetch(() => answers.shift()!);
    await render(<CheckoutPage ctx={ctx(true)} />);
    await fillForm();
    await submit();
    expect(container.textContent).toContain("No pudimos crear el pedido.");
    expect(assign).not.toHaveBeenCalled();
    await submit();
    const keys = posts(spy).map(([, init]) => keyOf(init));
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
    expect(assign).toHaveBeenCalledExactlyOnceWith(`/pago/pedido/${REF}/#t=${TOKEN}`);
  });

  it("con un 409 muestra los productos que requieren atención", async () => {
    checkoutFetch(() => Response.json({ error: "x", issues: [{ slug: "chal-demo", message: "El producto ya no está disponible." }] }, { status: 409 }));
    await render(<CheckoutPage ctx={ctx(true)} />);
    await fillForm();
    await submit();
    expect(container.querySelector("form [role=status]")?.textContent).toContain("Chal de ejemplo: El producto ya no está disponible.");
    expect(container.textContent).toContain("Hay productos del carrito que requieren atención.");
    expect(button("Confirmar pedido de prueba")?.disabled).toBe(false);
  });

  it("con el carrito vacío no hay formulario", async () => {
    localStorage.clear();
    subscribeCart(() => {})();
    await render(<CheckoutPage ctx={ctx(true)} />);
    expect(container.querySelector("form")).toBeNull();
  });
});

const data = { rootCategories: [], featured: new Map(), view: { kind: "none" as const } };
const orderPage = (testPayments = true) => <SystemView ctx={ctx(testPayments)} routeKey="orderPrefix" data={data} />;

describe("pedido de prueba", () => {
  it("el armazón del servidor no lleva ningún dato del pedido, y sin testPayments no existe", () => {
    const html = renderToStaticMarkup(orderPage());
    expect(html).toContain(demoSiteA.systemPages.order.title);
    expect(html).not.toContain("ped-");
    expect(renderToStaticMarkup(orderPage(false))).toContain(demoSiteA.systemPages.notFound.title);
  });

  it("el estado del pedido muestra solo las etiquetas del servidor", async () => {
    stubLocation(`/pago/pedido/${REF}/`, `#t=${TOKEN}`);
    let status = "pending_payment";
    const spy = stubFetch((url) => {
      if (url.endsWith("simular-pago/")) status = "paid";
      return Response.json({ order: { ...ORDER, status } });
    });
    await render(orderPage());
    expect(spy.mock.calls[0]![0]).toBe(`/api/pedidos/${REF}/`);
    expect(spy.mock.calls[0]![1]).toMatchObject({ method: "GET", headers: { "x-pedido-token": TOKEN } });
    expect(container.textContent.match(/Bs \d+,\d\d/g)).toEqual(["Bs 7,00", "Bs 9,99", "Bs 123,00"]);
    expect(container.textContent).toContain("Pendiente de pago");
    expect(container.querySelector("svg[role=img]")).not.toBeNull();
    await expectNoViolations();
    await click("Actualizar estado");
    expect(spy).toHaveBeenCalledTimes(2);
    await click("Simular pago aprobado");
    expect(spy.mock.calls[2]![0]).toBe(`/api/pedidos/${REF}/simular-pago/`);
    expect(spy.mock.calls[2]![1]).toMatchObject({ method: "POST", body: "{}", headers: { "content-type": "application/json", "x-pedido-token": TOKEN } });
    expect(container.textContent).toContain("Pago aprobado (simulado)");
    expect(container.querySelector("svg")).toBeNull();
    expect(button("Simular pago aprobado")).toBeUndefined();
  });

  it("un pago vencido vuelve a consultar y muestra lo que dice el servidor", async () => {
    stubLocation(`/pago/pedido/${REF}/`, `#t=${TOKEN}`);
    let status = "pending_payment";
    stubFetch((url) => {
      if (!url.endsWith("simular-pago/")) return Response.json({ order: { ...ORDER, status } });
      status = "expired";
      return new Response("{}", { status: 409 });
    });
    await render(orderPage());
    await click("Simular pago aprobado");
    expect(container.textContent).toContain("El código de pago venció.");
  });

  it.each([
    ["sin token", "", () => Response.json({ order: ORDER }), "Pedido no encontrado.", 0],
    ["con un 404", `#t=${TOKEN}`, () => new Response("{}", { status: 404 }), "Pedido no encontrado.", 1],
    ["con un 500", `#t=${TOKEN}`, () => new Response("{}", { status: 500 }), "Intente nuevamente", 1],
  ])("%s no muestra ningún pedido", async (_name, hash, respond, message, calls) => {
    stubLocation(`/pago/pedido/${REF}/`, hash);
    const spy = stubFetch(respond);
    await render(orderPage());
    expect(container.textContent).toContain(message);
    expect(container.textContent).not.toContain("Bs ");
    expect(spy).toHaveBeenCalledTimes(calls);
  });

  it("sin JavaScript, el pago y el pedido avisan que lo necesitan", () => {
    const notice = /<noscript><p[^>]*>El pago necesita JavaScript\.[^<]*<\/p><\/noscript>/;
    expect(renderToStaticMarkup(<CheckoutPage ctx={ctx(true)} />)).toMatch(notice);
    expect(renderToStaticMarkup(orderPage())).toMatch(notice);
    // Sin pago de prueba no hay nada que activar.
    expect(renderToStaticMarkup(<CheckoutPage ctx={ctx(false)} />)).not.toContain("<noscript>");
  });

  it("FakeQr tiene la franja PRUEBA, aria-label y ningún href ni script", () => {
    const html = renderToStaticMarkup(<FakeQr seed={REF} />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Código QR de prueba: no sirve para pagar"');
    expect(html).toContain(">PRUEBA</text>");
    expect(html).not.toMatch(/href|<script|onload|<image|<foreignObject/i);
    expect(renderToStaticMarkup(<FakeQr seed={REF} />)).toBe(html);
    expect(renderToStaticMarkup(<FakeQr seed="ped-zzzzzzzzzzzz" />)).not.toBe(html);
  });

  it("axe sin violaciones en pago y pedido", async () => {
    stubFetch(() => Response.json(QUOTE));
    await render(<CheckoutPage ctx={ctx(true)} />);
    await expectNoViolations();
    stubLocation(`/pago/pedido/${REF}/`, `#t=${TOKEN}`);
    stubFetch(() => Response.json({ order: ORDER }));
    await render(orderPage());
    await expectNoViolations();
  });
});
