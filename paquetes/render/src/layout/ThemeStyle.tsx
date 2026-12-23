import type { Site } from "@novusitios/esquema";
import { createHash } from "node:crypto";
import type { ReactNode } from "react";
import { themeCssText } from "../theme.ts";

/**
 * Hoja de estilo del tema como `<style href precedence>` de React 19: se lleva a `<head>` y se repite sin duplicarse.
 * La clave es el hash del texto: dos comercios con distinto tema nunca comparten hoja. Solo se usa en el servidor.
 */
export function ThemeStyle({ theme }: { theme: Site["theme"] }): ReactNode {
  const css = themeCssText(theme);
  const key = createHash("sha256").update(css).digest("hex").slice(0, 16);
  return (
    <style href={`tema-${key}`} precedence="tema">
      {css}
    </style>
  );
}
