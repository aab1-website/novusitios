// Variables CSS del tema. Los valores salen solo de estas tablas y de colores #rrggbb
// verificados aquí: el tema nunca inyecta texto libre en el estilo de la página.

import type { Site } from "@novusitios/esquema";

type Theme = Site["theme"];

/** Pilas tipográficas. Los nombres de familia son los de `@fontsource-variable/*`. */
export const FONT_STACKS: Readonly<Record<Theme["font"], string>> = Object.freeze({
  "nunito-sans": '"Nunito Sans Variable", ui-sans-serif, system-ui, sans-serif',
  lora: '"Lora Variable", ui-serif, Georgia, serif',
  montserrat: '"Montserrat Variable", ui-sans-serif, system-ui, sans-serif',
  "source-serif": '"Source Serif 4 Variable", ui-serif, Georgia, serif',
});

export const RADIUS: Readonly<Record<Theme["radius"], string>> = Object.freeze({
  none: "0px",
  soft: "4px",
  rounded: "12px",
});

/** Factor que multiplica el espacio vertical de las secciones. */
export const DENSITY: Readonly<Record<Theme["density"], string>> = Object.freeze({
  compact: "0.75",
  normal: "1",
  spacious: "1.25",
});

export const BODY_WEIGHT: Readonly<Record<Theme["bodyWeight"], string>> = Object.freeze({
  light: "300",
  regular: "400",
});

const HEX_COLOR = /^#[0-9a-f]{6}$/;

function safeColor(value: unknown): string {
  // Un objeto con `toString()` o un arreglo no deben pasar por la conversión implícita a texto.
  if (typeof value !== "string" || !HEX_COLOR.test(value)) throw new RangeError("Color de tema inválido: use #rrggbb en minúsculas");
  return value;
}

function lookup<K extends string>(table: Readonly<Record<K, string>>, key: unknown): string {
  // Una clave fuera de la tabla (datos sin validar) no puede producir texto libre.
  if (typeof key !== "string" || !Object.prototype.hasOwnProperty.call(table, key)) throw new RangeError("Valor de tema desconocido");
  return table[key as K];
}

/** Las 14 variables `--t-*` que `ThemeStyle` escribe en la hoja `:root`. */
export function themeCssVars(theme: Theme): Record<`--t-${string}`, string> {
  const c = theme.colors;
  return {
    "--t-background": safeColor(c.background),
    "--t-text": safeColor(c.text),
    "--t-ink": safeColor(c.ink),
    "--t-primary": safeColor(c.primary),
    "--t-primary-dark": safeColor(c.primaryDark),
    "--t-primary-soft": safeColor(c.primarySoft),
    "--t-surface": safeColor(c.surface),
    "--t-accent": safeColor(c.accent),
    "--t-line": safeColor(c.line),
    "--t-success": safeColor(c.success),
    "--t-font": lookup(FONT_STACKS, theme.font),
    "--t-body-weight": lookup(BODY_WEIGHT, theme.bodyWeight),
    "--t-radius": lookup(RADIUS, theme.radius),
    "--t-density": lookup(DENSITY, theme.density),
  };
}

/**
 * Texto de la hoja `:root{--t-…:…;}` con las mismas 14 variables. Los valores ya salen verificados de `themeCssVars`
 * (colores `#rrggbb` y tablas cerradas): se comprueba además que ninguno pueda cerrar la regla ni la etiqueta.
 */
export function themeCssText(theme: Theme): string {
  const body = Object.entries(themeCssVars(theme))
    .map(([name, value]) => {
      if (/[;{}<>]/.test(value)) throw new RangeError("Valor de tema no admitido en la hoja de estilo");
      return `${name}:${value};`;
    })
    .join("");
  return `:root{${body}}`;
}
