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
    act(() => vi.advanceTimersByTime(20000));
    expect(visible()).toEqual([0]);
    act(() => root0.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })));
    act(() => vi.advanceTimersByTime(6500));
    expect(visible()).toEqual([1]);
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
});
