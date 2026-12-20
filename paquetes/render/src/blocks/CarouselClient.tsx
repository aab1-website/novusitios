"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { Heading } from "./heading.tsx";

export type CarouselSlide = { id: string; caption: string | null; image: ReactNode };

export type CarouselClientProps = {
  title: string;
  headingLevel: 1 | 2;
  action: { label: string; href: string; external: boolean } | null;
  slides: CarouselSlide[];
};

const INTERVAL_MS = 6500;

/*
 * Avance automático: se detiene con el puntero o el foco y no corre con `prefers-reduced-motion`.
 * Un botón permite pausarlo y reanudarlo (WCAG 2.2.2); esa pausa manual no se anula al salir el puntero o el foco.
 * Con una sola diapositiva no hay avance ni botones; con movimiento reducido no hay avance y el botón de pausa no se dibuja.
 */
export function CarouselClient({ title, headingLevel, action, slides }: CarouselClientProps): ReactNode {
  const [current, setCurrent] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [manuallyPaused, setManuallyPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const paused = hovered || focused || manuallyPaused;
  const count = slides.length;
  const many = count > 1;

  // La preferencia se lee en el cliente (el servidor dibuja el botón); si cambia, se actualiza.
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = (): void => setReducedMotion(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!many || paused || reducedMotion) return;
    const timer = setInterval(() => setCurrent((i) => (i + 1) % count), INTERVAL_MS);
    return () => clearInterval(timer);
  }, [many, paused, reducedMotion, count]);

  const go = (delta: number): void => setCurrent((i) => (i + delta + count) % count);

  return (
    <div
      className="relative h-[86vh] min-h-[520px] w-full overflow-hidden bg-primary"
      role="region"
      aria-roledescription="carrusel"
      aria-label={title}
      onMouseEnter={() => setHovered(true)}
      // Al salir el puntero no se reanuda el avance si el foco sigue dentro (y viceversa).
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        // El foco que pasa a otro elemento del mismo carrusel no cuenta como salida.
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      {slides.map((slide, i) => (
        <div
          key={slide.id}
          className={`absolute inset-0 transition-opacity duration-1000 motion-reduce:transition-none ${i === current ? "opacity-100" : "opacity-0"}`}
          aria-hidden={i !== current}
          role="group"
          aria-roledescription="diapositiva"
          aria-label={`${i + 1} ${PLATFORM_TEXTS.slideOf} ${count}`}
        >
          {slide.image}
          {slide.caption !== null && (
            <p className="absolute bottom-14 left-0 right-0 px-5 text-center text-[12px] uppercase tracking-[0.25em] text-background">{slide.caption}</p>
          )}
        </div>
      ))}
      <div className="absolute inset-0 bg-ink/15" />
      <div className="absolute inset-0 flex items-center justify-center px-5">
        <div className="bg-ink/35 px-10 py-10 text-center md:px-20">
          <Heading level={headingLevel} className="mx-auto max-w-[9em] text-[38px] uppercase leading-[1.1] text-background md:text-[52px]">
            {title}
          </Heading>
          {action !== null && (
            <SiteLink href={action.href} external={action.external} className="boton-claro mt-8">
              {action.label}
            </SiteLink>
          )}
        </div>
      </div>
      {many && (
        <>
          <button type="button" onClick={() => go(-1)} aria-label={PLATFORM_TEXTS.slidePrevious} className="absolute left-4 top-1/2 -translate-y-1/2 p-3 text-3xl font-thin text-background">
            ‹
          </button>
          <button type="button" onClick={() => go(1)} aria-label={PLATFORM_TEXTS.slideNext} className="absolute right-4 top-1/2 -translate-y-1/2 p-3 text-3xl font-thin text-background">
            ›
          </button>
          <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 gap-2">
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => setCurrent(i)}
                aria-label={`${PLATFORM_TEXTS.slideGoTo} ${i + 1}`}
                aria-current={i === current}
                className={`h-2 w-2 rounded-full ${i === current ? "bg-background" : "bg-background/40"}`}
              />
            ))}
          </div>
          {!reducedMotion && (
            <button
              type="button"
              onClick={() => {
                // Reanudar es una decisión explícita: el puntero o el foco que quedan sobre el botón no deben frenar de nuevo el avance.
                if (manuallyPaused) {
                  setHovered(false);
                  setFocused(false);
                }
                setManuallyPaused((v) => !v);
              }}
              aria-label={manuallyPaused ? PLATFORM_TEXTS.carouselResume : PLATFORM_TEXTS.carouselPause}
              className="absolute bottom-3 right-4 p-3 text-xl text-background"
            >
              <span aria-hidden="true">{manuallyPaused ? "▶" : "❚❚"}</span>
            </button>
          )}
        </>
      )}
    </div>
  );
}
