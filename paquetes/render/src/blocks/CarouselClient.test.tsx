// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CarouselClient } from "./CarouselClient.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const slides = [1, 2, 3].map((n) => ({ id: `s${n}`, caption: n === 1 ? "Pie uno" : null, image: <i data-img={n} /> }));

let host: HTMLDivElement;
let root: Root;

function mount(node: ReactNode): void {
  act(() => root.render(node));
}

const visible = (): number[] => [...host.querySelectorAll('[role="group"]')].flatMap((el, i) => (el.getAttribute("aria-hidden") === "false" ? [i] : []));
const reduceMotion = (matches: boolean): void => {
  window.matchMedia = ((query: string) => ({ matches, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
};

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  reduceMotion(false);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const props = { title: "Título", headingLevel: 1 as const, action: null, slides };

describe("CarouselClient", () => {
  it("avanza solo cada 6,5 s y vuelve al principio", () => {
    mount(<CarouselClient {...props} />);
    expect(visible()).toEqual([0]);
    act(() => vi.advanceTimersByTime(6500));
    expect(visible()).toEqual([1]);
    act(() => vi.advanceTimersByTime(13000));
    expect(visible()).toEqual([0]);
  });

  it("se detiene con el puntero y con el foco, y sigue al soltarlos", () => {
    mount(<CarouselClient {...props} />);
    const root0 = host.firstElementChild as HTMLElement;
    act(() => root0.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    // Un solo paso (6,5 s): un múltiplo de la vuelta completa daría la vuelta y no detectaría la falta de pausa.
    act(() => vi.advanceTimersByTime(6500));
    expect(visible()).toEqual([0]);
    act(() => root0.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    act(() => vi.advanceTimersByTime(6500));
    expect(visible()).toEqual([1]);
  });

  it("al salir el puntero no se reanuda el avance si el foco sigue dentro; al salir el foco, sí", () => {
    mount(<CarouselClient {...props} />);
    const container = host.firstElementChild as HTMLElement;
    const next = host.querySelector<HTMLButtonElement>('button[aria-label="Diapositiva siguiente"]');
    if (next === null) throw new Error("Falta el botón siguiente");
    act(() => container.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
    act(() => next.focus());
    act(() => container.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    // Un solo paso (6,5 s): con 3 diapositivas, 20 s darían la vuelta a la 0 aunque no hubiera pausa.
    act(() => vi.advanceTimersByTime(6500));
    expect(visible()).toEqual([0]);
    act(() => next.blur());
    act(() => vi.advanceTimersByTime(6500));
    expect(visible()).toEqual([1]);
  });

  it("el contenedor es una región con rótulo y nombre de rol, y la transición respeta movimiento reducido", () => {
    mount(<CarouselClient {...props} />);
    const container = host.firstElementChild as HTMLElement;
    expect(container.getAttribute("role")).toBe("region");
    expect(container.getAttribute("aria-label")).toBe("Título");
    expect(container.getAttribute("aria-roledescription")).toBe("carrusel");
    expect(host.querySelector('[role="group"]')?.className).toContain("motion-reduce:transition-none");
  });

  it("no avanza con prefers-reduced-motion", () => {
    reduceMotion(true);
    mount(<CarouselClient {...props} />);
    act(() => vi.advanceTimersByTime(30000));
    expect(visible()).toEqual([0]);
  });

  it("los botones y los puntos cambian la diapositiva", () => {
    mount(<CarouselClient {...props} />);
    const next = host.querySelector<HTMLButtonElement>('button[aria-label="Diapositiva siguiente"]');
    const previous = host.querySelector<HTMLButtonElement>('button[aria-label="Diapositiva anterior"]');
    act(() => next?.click());
    expect(visible()).toEqual([1]);
    act(() => previous?.click());
    act(() => previous?.click());
    expect(visible()).toEqual([2]);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Ir a la diapositiva 2"]')?.click());
    expect(visible()).toEqual([1]);
  });

  it("con una sola diapositiva no hay botones ni avance", () => {
    mount(<CarouselClient {...props} slides={slides.slice(0, 1)} />);
    expect(host.querySelectorAll("button")).toHaveLength(0);
    act(() => vi.advanceTimersByTime(30000));
    expect(visible()).toEqual([0]);
  });

  it("limpia el temporizador al desmontarse", () => {
    mount(<CarouselClient {...props} />);
    act(() => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    root = createRoot(host);
  });

  describe("botón de pausa (WCAG 2.2.2)", () => {
    const pauseButton = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('button[aria-label="Pausar el avance automático"]');
    const resumeButton = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('button[aria-label="Reanudar el avance automático"]');

    it("hay un botón de tipo button con nombre accesible que cambia con el estado", () => {
      mount(<CarouselClient {...props} />);
      const button = pauseButton();
      expect(button).not.toBeNull();
      expect(button?.type).toBe("button");
      expect(button?.textContent).not.toBe("");
      expect(button?.querySelector("[aria-hidden='true']")).not.toBeNull();
      act(() => button?.click());
      expect(pauseButton()).toBeNull();
      expect(resumeButton()).not.toBeNull();
      act(() => resumeButton()?.click());
      expect(pauseButton()).not.toBeNull();
    });

    it("pausar detiene el avance y la pausa sigue al salir el puntero y el foco; reanudar lo continúa", () => {
      mount(<CarouselClient {...props} />);
      const container = host.firstElementChild as HTMLElement;
      act(() => pauseButton()?.click());
      // Un solo paso (6,5 s): un múltiplo del ciclo completo daría la vuelta y no detectaría la falta de pausa.
      act(() => vi.advanceTimersByTime(6500));
      expect(visible()).toEqual([0]);
      // Entrar y salir el puntero y el foco no anula la pausa manual.
      act(() => container.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
      act(() => container.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
      const next = host.querySelector<HTMLButtonElement>('button[aria-label="Diapositiva siguiente"]');
      act(() => next?.focus());
      act(() => next?.blur());
      act(() => vi.advanceTimersByTime(6500));
      expect(visible()).toEqual([0]);
      act(() => resumeButton()?.click());
      act(() => vi.advanceTimersByTime(6500));
      expect(visible()).toEqual([1]);
    });

    it("reanudar con el puntero y el foco sobre el botón sí continúa el avance", () => {
      mount(<CarouselClient {...props} />);
      const container = host.firstElementChild as HTMLElement;
      act(() => pauseButton()?.click());
      act(() => container.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
      act(() => resumeButton()?.focus());
      act(() => resumeButton()?.click());
      act(() => vi.advanceTimersByTime(6500));
      expect(visible()).toEqual([1]);
    });

    it("con una sola diapositiva o con movimiento reducido no se dibuja", () => {
      mount(<CarouselClient {...props} slides={slides.slice(0, 1)} />);
      expect(pauseButton()).toBeNull();
      act(() => root.unmount());
      root = createRoot(host);
      reduceMotion(true);
      mount(<CarouselClient {...props} />);
      expect(pauseButton()).toBeNull();
      expect(resumeButton()).toBeNull();
    });
  });
});
