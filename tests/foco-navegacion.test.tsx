// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Foco del teclado tras navegar: al mostrarse la página nueva, el foco no se queda en `<body>` ni en la página oculta.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let NavigationFocus: () => null;
let root: Root;

/** Una página conservada (oculta) y la visible, como las deja React al navegar. */
const PAGES = `
  <main id="contenido" tabindex="-1" style="display: none !important"><a href="/uno/">anterior</a></main>
  <main id="contenido" tabindex="-1"><a href="/dos/">actual</a></main>`;

const visibleMain = (): HTMLElement => document.querySelectorAll("main")[1]!;

/** Muestra el componente, como al aparecer una página. */
function show(): void {
  root = createRoot(document.createElement("div"));
  act(() => root.render(<NavigationFocus />));
}

/** Primera carga del documento, ya terminada. */
function firstLoad(): void {
  show();
  vi.runAllTimers();
  act(() => root.unmount());
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  ({ NavigationFocus } = await import("@/app/sitio-interno/[tenant]/[hash]/[[...ruta]]/foco-navegacion"));
  document.body.innerHTML = PAGES;
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("foco tras navegar", () => {
  it("en la primera carga no mueve el foco", () => {
    show();
    expect(document.activeElement).toBe(document.body);
  });

  it("si el foco quedó en <body>, enfoca el contenido visible", () => {
    firstLoad();
    show();
    expect(document.activeElement).toBe(visibleMain());
  });

  it("si el foco quedó en una página oculta, enfoca el contenido visible", () => {
    firstLoad();
    const hidden = document.querySelector("main")!;
    // Como en la navegación: el enlace recibe el foco antes de que su página se oculte.
    hidden.style.display = "";
    hidden.querySelector("a")!.focus();
    hidden.style.display = "none";
    expect(hidden.contains(document.activeElement)).toBe(true);
    show();
    expect(document.activeElement).toBe(visibleMain());
  });

  it("si el foco está en un elemento visible, no lo mueve", () => {
    firstLoad();
    const link = visibleMain().querySelector("a")!;
    link.focus();
    show();
    expect(document.activeElement).toBe(link);
  });
});
