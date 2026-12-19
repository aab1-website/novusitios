import type { ReactNode } from "react";

/** Nivel de un título: `1` solo lo usa el primer bloque dibujado de la página, si aporta título. */
export type HeadingLevel = 1 | 2 | 3;

const HEADING_TAGS = Object.freeze({ 1: "h1", 2: "h2", 3: "h3" } as const);

export function Heading({ level, className, children }: { level: HeadingLevel; className?: string; children: ReactNode }): ReactNode {
  const Tag = HEADING_TAGS[level];
  return <Tag className={className}>{children}</Tag>;
}

/**
 * Nivel de los títulos de los elementos de un bloque (tarjetas, noticias, formulario): un nivel por debajo del título del
 * bloque; sin título de bloque cuelgan del título de página o de sección anterior, que siempre es de nivel 1 o 2, así que
 * usan `h2`. Nunca saltan más de un nivel hacia abajo.
 */
export function itemLevel(headingLevel: 1 | 2, hasTitle: boolean): HeadingLevel {
  return hasTitle && headingLevel === 2 ? 3 : 2;
}
