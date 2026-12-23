"use client";

import { useEffect } from "react";

/** Pasa a `true` después de la primera carga del documento. */
let firstLoadDone = false;

/** Oculto por sí mismo o por un ancestro: React oculta con `display: none` las páginas que conserva. */
function isHidden(element: Element | null): boolean {
  for (let node = element; node !== null; node = node.parentElement) {
    if (node instanceof HTMLElement && node.style.display === "none") return true;
  }
  return false;
}

/**
 * Al mostrarse por una navegación (no en la primera carga), si el foco quedó en `<body>` o en una página oculta, lo lleva al
 * contenido principal visible para que el teclado siga desde allí.
 */
export function NavigationFocus(): null {
  useEffect(() => {
    if (!firstLoadDone) {
      // Diferido: React en desarrollo ejecuta el efecto dos veces seguidas en la primera carga.
      setTimeout(() => (firstLoadDone = true));
      return;
    }
    const active = document.activeElement;
    if (active !== null && active !== document.body && !isHidden(active)) return;
    const main = [...document.querySelectorAll<HTMLElement>("main#contenido")].find((element) => !isHidden(element));
    main?.focus({ preventScroll: true });
  }, []);
  return null;
}
