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

/**
 * Nivel base de los subtítulos de un texto con formato dentro de un bloque: uno por debajo del título del bloque, acotado a
 * 2 o 3; sin título de bloque cuelga del título de página o de sección anterior (nivel 1 o 2), así que usa `h2`.
 */
export function proseHeadingBase(headingLevel: 1 | 2, hasTitle: boolean): 2 | 3 {
  return hasTitle && headingLevel === 2 ? 3 : 2;
}
