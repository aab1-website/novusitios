import type { ReactNode } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";

/** Enlace de salto al contenido principal (`<main id="contenido">`). Solo se ve al recibir el foco. */
export function SkipLink(): ReactNode {
  return (
    <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-background focus:px-4 focus:py-2 focus:text-ink">
      {PLATFORM_TEXTS.skipToContent}
    </a>
  );
}
