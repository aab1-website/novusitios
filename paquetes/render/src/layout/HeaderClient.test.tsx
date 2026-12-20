// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeaderClient, type HeaderClientProps } from "./HeaderClient.tsx";

// `next/link` necesita el enrutador de la aplicación para navegar; aquí solo importa el `onClick` del enlace del sitio.
vi.mock("next/link", () => ({
  default: ({ href, children, onClick, className, ...aria }: { href: string; children: React.ReactNode; onClick?: () => void; className?: string }) => (
    <a
      href={href}
      className={className}
      onClick={(event) => {
        // Sin enrutador no hay navegación: se evita la de jsdom, que no está implementada.
        event.preventDefault();
        onClick?.();
      }}
      {...aria}
    >
      {children}
    </a>
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const props: HeaderClientProps = {
  brandName: "Marca de prueba",
  homeHref: "/",
  logoLight: null,
  logoDark: null,
  items: [
    { id: "a", label: "Uno", href: "/uno/", active: true, children: [{ id: "a1", label: "Hijo", href: "/uno/hijo/" }] },
    { id: "b", label: "Dos", href: "/dos/", active: false, children: [] },
  ],
  searchHref: "/buscar/",
  cartHref: "/carrito/",
  texts: { homeLabel: "Inicio", mainNav: "Principal", mobileNav: "Móvil", openMenu: "Abrir menú", closeMenu: "Cerrar menú", search: "Buscar", cart: "Carrito" },
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<HeaderClient {...props} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const toggle = (): HTMLButtonElement => {
  const button = host.querySelector("button");
  if (button === null) throw new Error("Sin botón del menú");
  return button;
};
const mobileMenu = (): HTMLElement | null => host.querySelector("#menu-movil");

describe("menú móvil de la cabecera", () => {
  it("empieza cerrado: aria-expanded en false y sin el menú en el documento", () => {
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().getAttribute("aria-label")).toBe("Abrir menú");
    expect(mobileMenu()).toBeNull();
  });

  it("abre y cierra con el botón; aria-expanded, aria-controls y el nombre accesible son coherentes", () => {
    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(toggle().getAttribute("aria-label")).toBe("Cerrar menú");
    const menu = mobileMenu();
    expect(menu).not.toBeNull();
    // El botón apunta al elemento que existe, y ese elemento es una navegación con nombre.
    expect(toggle().getAttribute("aria-controls")).toBe(menu?.id);
    expect(menu?.tagName).toBe("NAV");
    expect(menu?.getAttribute("aria-label")).toBe("Móvil");
    expect(host.querySelector("header")?.hasAttribute("data-solida")).toBe(true);

    act(() => toggle().click());
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().getAttribute("aria-label")).toBe("Abrir menú");
    expect(mobileMenu()).toBeNull();
    expect(host.querySelector("header")?.hasAttribute("data-solida")).toBe(false);
  });

  it("lista los enlaces del sitio y marca el activo con aria-current", () => {
    act(() => toggle().click());
    const links = [...(mobileMenu()?.querySelectorAll("a") ?? [])];
    expect(links.map((a) => a.textContent)).toEqual(["Uno", "Hijo", "Dos"]);
    expect(links.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent)).toEqual(["Uno"]);
  });

  it("se cierra al elegir un enlace, sea de primer nivel o hijo", () => {
    for (const label of ["Dos", "Hijo"]) {
      act(() => toggle().click());
      const link = [...(mobileMenu()?.querySelectorAll("a") ?? [])].find((a) => a.textContent === label);
      expect(link, label).toBeDefined();
      act(() => link?.click());
      expect(mobileMenu(), label).toBeNull();
      expect(toggle().getAttribute("aria-expanded"), label).toBe("false");
    }
  });

  it("se cierra también al elegir el logotipo, la búsqueda o el carrito", () => {
    for (const name of ["Inicio", "Buscar", "Carrito"]) {
      act(() => toggle().click());
      const link = host.querySelector(`a[aria-label="${name}"]`) as HTMLAnchorElement | null;
      expect(link, name).not.toBeNull();
      act(() => link?.click());
      expect(mobileMenu(), name).toBeNull();
    }
  });

  it("el botón se puede enfocar y activar con el teclado (es un botón nativo de tipo button)", () => {
    expect(toggle().type).toBe("button");
    expect(toggle().disabled).toBe(false);
    expect(toggle().tabIndex).toBe(0);
  });

  it("Escape cierra el menú y devuelve el foco al botón que lo abrió", () => {
    act(() => toggle().click());
    const link = mobileMenu()?.querySelector("a");
    if (link === null || link === undefined) throw new Error("Sin enlaces en el menú");
    act(() => link.focus());
    expect(document.activeElement).toBe(link);
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(mobileMenu()).toBeNull();
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle());
  });

  it("otras teclas no cierran el menú, y con el menú cerrado Escape no mueve el foco", () => {
    act(() => toggle().click());
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(mobileMenu()).not.toBeNull();
    act(() => toggle().click());
    (document.activeElement as HTMLElement | null)?.blur();
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.activeElement).not.toBe(toggle());
  });

  it("al abrir y al cerrar con el botón el foco queda en él", () => {
    act(() => toggle().click());
    expect(document.activeElement).toBe(toggle());
    (document.activeElement as HTMLElement).blur();
    act(() => toggle().click());
    expect(mobileMenu()).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });
});
