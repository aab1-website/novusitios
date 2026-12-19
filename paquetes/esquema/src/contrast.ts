// Contraste del tema (WCAG 2.x). Es una regla de validación aparte: no entra en `parseSite`
// (decisión 9 del bloque 2); la aplican la consola y la IA al proponer un cambio de tema.

import type { Site } from "./site.ts";

type Theme = Site["theme"];
type ThemeColor = keyof Theme["colors"];

/** Canal sRGB (0-255) a luminancia lineal, con el umbral 0,04045 de WCAG. */
function linearChannel(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) throw new RangeError("Color inválido: use #rrggbb");
  const [r, g, b] = [match[1], match[2], match[3]].map((part) => linearChannel(Number.parseInt(part, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razón de contraste WCAG entre dos colores `#rrggbb` (de 1 a 21). Es simétrica. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

type ContrastPair = { id: string; fg: ThemeColor; bg: ThemeColor; min: number };

/** Pares de colores que el tema debe cumplir. `min` es la razón mínima exigida. */
export const THEME_CONTRAST_PAIRS = Object.freeze([
  Object.freeze({ id: "text-on-background", fg: "text", bg: "background", min: 4.5 }),
  Object.freeze({ id: "text-on-surface", fg: "text", bg: "surface", min: 4.5 }),
  Object.freeze({ id: "ink-on-background", fg: "ink", bg: "background", min: 4.5 }),
  Object.freeze({ id: "primary-on-background", fg: "primary", bg: "background", min: 4.5 }),
  // Texto del botón sólido y su estado con el puntero encima.
  Object.freeze({ id: "background-on-primary", fg: "background", bg: "primary", min: 4.5 }),
  Object.freeze({ id: "background-on-primaryDark", fg: "background", bg: "primaryDark", min: 4.5 }),
  Object.freeze({ id: "success-on-background", fg: "success", bg: "background", min: 4.5 }),
  // Contorno de foco: componente gráfico, WCAG 1.4.11.
  Object.freeze({ id: "accent-on-background", fg: "accent", bg: "background", min: 3 }),
] as const satisfies readonly Readonly<ContrastPair>[]);

export type ContrastPairId = (typeof THEME_CONTRAST_PAIRS)[number]["id"];

export type ContrastIssue = {
  pair: ContrastPairId;
  /** Razón calculada, truncada a 2 decimales (nunca se redondea hacia arriba). */
  ratio: number;
  min: number;
  /** `true` si el comercio registró este par como excepción. */
  accepted: boolean;
};

/** Mensaje para la persona que edita el tema. */
export function contrastMessage(issue: ContrastIssue): string {
  const pair = THEME_CONTRAST_PAIRS.find((p) => p.id === issue.pair);
  if (pair === undefined) throw new RangeError("Par de contraste desconocido");
  return `El contraste entre «${pair.fg}» y «${pair.bg}» es ${issue.ratio}:1; se exige ${issue.min}:1`;
}

/** Pares del tema que no alcanzan su mínimo. `accepted` marca los registrados como excepción. */
export function checkThemeContrast(theme: Theme, accepted: readonly ContrastPairId[] = []): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  for (const pair of THEME_CONTRAST_PAIRS) {
    const ratio = contrastRatio(theme.colors[pair.fg], theme.colors[pair.bg]);
    if (ratio >= pair.min) continue;
    issues.push({
      pair: pair.id,
      ratio: Math.floor(ratio * 100) / 100,
      min: pair.min,
      accepted: accepted.includes(pair.id),
    });
  }
  return issues;
}
