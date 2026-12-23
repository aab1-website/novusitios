// @vitest-environment jsdom
import { demoSiteA } from "@novusitios/esquema/fixtures";
import axe from "axe-core";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddToCartButton } from "../shop/AddToCartButton.tsx";
import { addToCart, CART_STORAGE_KEY, getCart, parseCart, removeFromCart, setCartQuantity, subscribeCart } from "../shop/cartStore.ts";
import { CartView } from "./CartView.tsx";

// Carrito en el navegador: guarda solo la selección y muestra solo los montos que devuelve el servidor.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;
let unsubscribe: () => void = () => {};

const stored = () => JSON.parse(localStorage.getItem(CART_STORAGE_KEY) ?? "[]") as unknown;

/** Deja el almacén sin copia en memoria, como en una página recién abierta. */
function reset(raw?: string): void {
  localStorage.clear();
  if (raw !== undefined) localStorage.setItem(CART_STORAGE_KEY, raw);
  subscribeCart(() => {})();
}

async function render(node: ReactNode): Promise<void> {
  await act(async () => root.render(node));
}

const click = async (element: Element | null): Promise<void> => {
  await act(async () => (element as HTMLElement).click());
};

async function choose(select: HTMLSelectElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  reset();
  container = document.createElement("div");
  document.body.replaceChildren(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  unsubscribe();
  unsubscribe = () => {};
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("cartStore", () => {
  it("agrupa por producto, con tope de 10 unidades y 30 líneas", () => {
    expect(addToCart("chal-demo", "Chal", 4)).toBe("added");
    expect(addToCart("chal-demo", "Chal", 6)).toBe("added");
    expect(addToCart("chal-demo", "Chal", 1)).toBe("capped");
    expect(stored()).toEqual([{ slug: "chal-demo", name: "Chal", quantity: 10 }]);
    for (let i = 1; i < 30; i++) expect(addToCart(`p${i}`, "P", 1)).toBe("added");
    expect(addToCart("otro", "Otro", 1)).toBe("full");
    expect(getCart()).toHaveLength(30);
    setCartQuantity("chal-demo", 99);
    expect(getCart()[0]?.quantity).toBe(10);
    setCartQuantity("chal-demo", 2);
    removeFromCart("p1");
    expect(getCart()).toHaveLength(29);
    expect(getCart()[0]).toEqual({ slug: "chal-demo", name: "Chal", quantity: 2 });
  });

  it("descarta lo guardado que no tiene la forma esperada", () => {
    const good = { slug: "chal-demo", quantity: 2, name: "Chal" };
    const raw = JSON.stringify([null, 7, { ...good, priceCents: 1 }, good, { ...good, slug: "Mala Ruta" }, { slug: "b", quantity: 11, name: "B" }, { slug: "c", quantity: 1.5, name: "C" }, { slug: "d", quantity: 1 }]);
    expect(parseCart(raw)).toEqual([good]);
    for (const bad of ["{", '"texto"', "{}", null]) expect(parseCart(bad)).toEqual([]);
  });

  it("con el almacenamiento bloqueado el carrito queda en memoria", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    subscribeCart(() => {})();
    expect(addToCart("chal-demo", "Chal", 1)).toBe("added");
    expect(getCart()).toHaveLength(1);
    // Ni el siguiente cambio ni una vista que se monta después pierden la copia en memoria.
    expect(addToCart("manta-demo", "Manta", 1)).toBe("added");
    subscribeCart(() => {})();
    expect(getCart()).toHaveLength(2);
    // Con el almacenamiento de vuelta, el siguiente cambio lo guarda todo.
    vi.restoreAllMocks();
    setCartQuantity("chal-demo", 2);
    expect(stored()).toHaveLength(2);
  });

  it("sin nadie escuchando, cada cambio parte de lo que otra pestaña dejó guardado", () => {
    const other = { slug: "b", quantity: 1, name: "B" };
    const elsewhere = (): void => localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([...getCart(), other]));
    addToCart("a", "A", 1);
    elsewhere();
    addToCart("c", "C", 1);
    expect(getCart().map((line) => line.slug)).toEqual(["a", "b", "c"]);
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([...getCart(), { ...other, slug: "d" }]));
    setCartQuantity("a", 2);
    expect(getCart().map((line) => line.slug)).toEqual(["a", "b", "c", "d"]);
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([...getCart(), { ...other, slug: "e" }]));
    removeFromCart("a");
    expect(getCart().map((line) => line.slug)).toEqual(["b", "c", "d", "e"]);
  });

  it("un cambio hecho en otra pestaña se vuelve a leer", () => {
    const listener = vi.fn();
    unsubscribe = subscribeCart(listener);
    expect(getCart()).toEqual([]);
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([{ slug: "a", quantity: 1, name: "A" }]));
    window.dispatchEvent(new StorageEvent("storage", { key: "otra-clave" }));
    expect(listener).not.toHaveBeenCalled();
    window.dispatchEvent(new StorageEvent("storage", { key: CART_STORAGE_KEY }));
    expect(listener).toHaveBeenCalledOnce();
    expect(getCart()).toHaveLength(1);
  });
});

describe("AddToCartButton", () => {
  it("guarda identificador, cantidad y nombre, sin montos, y avisa", async () => {
    await render(<AddToCartButton slug="chal-demo" name="Chal de ejemplo" disabled={false} />);
    await choose(container.querySelector("select")!, "2");
    await click(container.querySelector("button"));
    expect(stored()).toEqual([{ slug: "chal-demo", name: "Chal de ejemplo", quantity: 2 }]);
    expect(container.querySelector("[role=status]")?.textContent).toBe("Agregado al carrito. En el carrito: 2");
    await click(container.querySelector("button"));
    expect(container.querySelector("[role=status]")?.textContent).toBe("Agregado al carrito. En el carrito: 4");
    await choose(container.querySelector("select")!, "10");
    await click(container.querySelector("button"));
    expect(container.querySelector("[role=status]")?.textContent).toBe("Máximo 10 unidades por producto.");
    // El aviso de tope repetido se dibuja en un nodo nuevo, para que el lector de pantalla lo vuelva a anunciar.
    const first = container.querySelector("[role=status] span");
    await click(container.querySelector("button"));
    const second = container.querySelector("[role=status] span");
    expect(second?.textContent).toBe("Máximo 10 unidades por producto.");
    expect(second).not.toBe(first);
  });

  it("deshabilitado no agrega nada", async () => {
    await render(<AddToCartButton slug="chal-demo" name="Chal" disabled />);
    await click(container.querySelector("button"));
    expect(stored()).toEqual([]);
  });
});

// Montos deliberadamente incoherentes: si el navegador calculara algo, no coincidirían.
const QUOTE = {
  lines: [{ slug: "chal-demo", name: "Chal de ejemplo", quantity: 2, unitPriceLabel: "Bs 7,00", subtotalLabel: "Bs 9,99" }],
  issues: [{ slug: "manta-demo", message: "El producto no está a la venta en este momento." }],
  totalLabel: "Bs 123,00",
};
const CART = JSON.stringify([
  { slug: "chal-demo", quantity: 2, name: "Chal de ejemplo" },
  { slug: "manta-demo", quantity: 1, name: "Manta de ejemplo" },
]);

const view = (mode: "cart" | "summary") => <CartView mode={mode} emptyText="Su carrito está vacío." checkoutHref={demoSiteA.routes.checkout} />;

function stubQuote(respond: () => Response = () => Response.json(QUOTE)) {
  const fetchSpy = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => respond());
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

const sent = (fetchSpy: ReturnType<typeof stubQuote>, call: number) => JSON.parse(fetchSpy.mock.calls[call]![1].body as string) as unknown;

describe("CartView", () => {
  it("pide la cotización sin montos y muestra solo las etiquetas del servidor", async () => {
    reset(CART);
    const fetchSpy = stubQuote();
    await render(view("cart"));
    expect(fetchSpy.mock.calls[0]![0]).toBe("/api/carrito/cotizar/");
    expect(fetchSpy.mock.calls[0]![1]).toMatchObject({ method: "POST", headers: { "content-type": "application/json" } });
    expect(sent(fetchSpy, 0)).toEqual({ items: [{ slug: "chal-demo", quantity: 2 }, { slug: "manta-demo", quantity: 1 }] });
    const text = container.textContent;
    expect(text.match(/Bs \d+,\d\d/g)).toEqual(["Bs 7,00", "Bs 9,99", "Bs 123,00"]);
    expect(text).toContain("El producto no está a la venta en este momento.");
    expect(container.querySelector("a")?.getAttribute("href")?.replace(/\/?$/, "/")).toBe(demoSiteA.routes.checkout);
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });

  it("cambiar la cantidad vuelve a cotizar y quitar todo deja el estado vacío", async () => {
    reset(CART);
    const fetchSpy = stubQuote();
    await render(view("cart"));
    await choose(container.querySelector("select")!, "5");
    expect(sent(fetchSpy, 1)).toEqual({ items: [{ slug: "chal-demo", quantity: 5 }, { slug: "manta-demo", quantity: 1 }] });
    for (const button of [...container.querySelectorAll("button")]) await click(button);
    expect(stored()).toEqual([]);
    expect(container.textContent).toBe("Su carrito está vacío.");
  });

  it("al quitar, el foco pasa al «Quitar» siguiente o al título, y el vacío se anuncia en la misma región", async () => {
    reset(JSON.stringify(["a", "b", "c"].map((slug) => ({ slug, quantity: 1, name: slug.toUpperCase() }))));
    stubQuote();
    await render(
      <section>
        <h1 tabIndex={-1}>Carrito</h1>
        {view("cart")}
      </section>,
    );
    const status = container.querySelector("[role=status]")!;
    const remove = (name: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="Quitar: ${name}"]`)!;
    const press = async (name: string): Promise<void> => {
      remove(name).focus();
      await click(remove(name));
    };
    await press("B");
    expect(document.activeElement).toBe(remove("C"));
    await press("C");
    expect(document.activeElement).toBe(remove("A"));
    await press("A");
    expect(document.activeElement).toBe(container.querySelector("h1"));
    expect(container.querySelector("[role=status]")).toBe(status);
    expect(status.textContent).toBe("Su carrito está vacío.");
  });

  it("el resumen no deja cambiar, quitar ni seguir", async () => {
    reset(CART);
    stubQuote();
    await render(view("summary"));
    expect(container.textContent).toContain("Total: Bs 123,00");
    expect(container.querySelectorAll("select, button, a, input, form")).toHaveLength(0);
  });

  it.each([
    ["un 429", () => new Response("{}", { status: 429 })],
    ["una respuesta con otra forma", () => Response.json({ total: 1 })],
  ])("con %s no muestra montos y deja reintentar", async (_name, respond) => {
    reset(CART);
    const fetchSpy = stubQuote(respond);
    await render(view("cart"));
    expect(container.textContent).toContain("No pudimos calcular el total.");
    expect(container.textContent).not.toContain("Bs ");
    expect(container.querySelector("a")).toBeNull();
    fetchSpy.mockImplementation(async () => Response.json(QUOTE));
    await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Reintentar")!);
    expect(container.textContent).toContain("Total: Bs 123,00");
  });

  it("vacío no llama al servidor", async () => {
    const fetchSpy = stubQuote();
    await render(view("cart"));
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
