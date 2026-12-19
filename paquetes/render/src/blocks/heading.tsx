import type { ReactNode } from "react";

/** Nivel de un título: `1` solo lo usa el primer bloque con título de la página. */
export type HeadingLevel = 1 | 2 | 3;

const HEADING_TAGS = Object.freeze({ 1: "h1", 2: "h2", 3: "h3" } as const);

export function Heading({ level, className, children }: { level: HeadingLevel; className?: string; children: ReactNode }): ReactNode {
  const Tag = HEADING_TAGS[level];
  return <Tag className={className}>{children}</Tag>;
}

/**
 * Nivel de los títulos de los elementos de un bloque (tarjetas, noticias, formulario): un nivel por debajo del título del
 * bloque; sin título de bloque, el elemento cuelga del título anterior de la página (`h3`).
 */
export function itemLevel(headingLevel: 1 | 2, hasTitle: boolean): HeadingLevel {
  return hasTitle && headingLevel === 1 ? 2 : 3;
}
