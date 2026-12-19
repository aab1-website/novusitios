import { z } from "zod";

/** Límites de longitud de los textos del esquema, en caracteres. */
export const TEXT_LIMITS = {
  label: 40,
  short: 80,
  title: 120,
  subtitle: 160,
  summary: 300,
  item: 600,
  seoTitle: 70,
  seoDescription: 160,
} as const;

const MSG_TRIM = "Sin espacios al inicio ni al final";
const MSG_CONTROL = "Sin saltos de línea ni caracteres de control";
const MSG_NFC = "El texto debe estar normalizado (NFC)";

/** Destino permitido de un enlace dentro de un texto con formato: ruta interna con ancla opcional. */
export const RICH_LINK_TARGET_REGEX = /^\/([a-z0-9-]+\/)*(#[a-z][a-z0-9-]{0,39})?$/;

/** Marcador literal que el render del bloque 3 reemplaza por el plazo de devolución. */
export const RETURN_WINDOW_MARKER = "{{returnWindow}}";

function hasControlChars(s: string, allowNewline: boolean): boolean {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code === 0x0a && allowNewline) continue;
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

/** Forma única del enlace en línea `[texto](destino)`; el grupo 1 captura el destino. */
const INLINE_LINK_SOURCE = "\\[[^\\[\\]\\n]*\\]\\(([^)\\n]*)\\)";

/** Destinos `](destino)` de los enlaces con formato de un texto, en orden de aparición. */
export function markdownLinkTargets(text: string): string[] {
  const targets: string[] = [];
  const re = new RegExp(INLINE_LINK_SOURCE, "g");
  let m: RegExpExecArray | null = re.exec(text);
  while (m !== null) {
    targets.push(m[1] ?? "");
    m = re.exec(text);
  }
  return targets;
}

/**
 * Topes del texto con formato. El intérprete CommonMark es superlineal con la anidación y con las rachas de
 * delimitadores, y el dibujo recorre el árbol de forma recursiva: un texto que los supere se rechaza en el esquema
 * y, si llegara igual al render, se dibuja como texto plano.
 */
export const RICH_TEXT_LIMITS = Object.freeze({ maxBlockDepth: 4, maxDelimiterRun: 32, maxDelimiterCount: 2000, maxBlockMarkerCount: 2000, maxRenderLength: 30000 });

function isBlankOrEnd(text: string, index: number): boolean {
  if (index >= text.length) return true;
  const c = text.charCodeAt(index);
  return c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d;
}

/** Posición siguiente al marcador de bloque (cita o viñeta o número de lista) que empieza en `index`, o -1. */
function blockMarkerEnd(text: string, index: number): number {
  const c = text.charCodeAt(index);
  if (c === 0x3e) return index + 1; // «>»
  if ((c === 0x2d || c === 0x2a || c === 0x2b) && isBlankOrEnd(text, index + 1)) return index + 1; // «-», «*», «+»
  if (c >= 0x30 && c <= 0x39) {
    let k = index;
    while (k < text.length && k - index <= 9 && text.charCodeAt(k) >= 0x30 && text.charCodeAt(k) <= 0x39) k += 1;
    const d = text.charCodeAt(k);
    if (k - index <= 9 && (d === 0x2e || d === 0x29) && isBlankOrEnd(text, k + 1)) return k + 1; // «N.» o «N)»
  }
  return -1;
}

/**
 * Detecta la complejidad que cuelga el intérprete: más de `maxBlockDepth` marcadores de bloque seguidos al inicio
 * de una línea («block-depth»), una racha de más de `maxDelimiterRun` caracteres «*» o «_» («delimiter-run») o más de
 * `maxDelimiterCount` de esos caracteres en todo el texto («delimiter-count») o más de
 * `maxBlockMarkerCount` marcadores de bloque al inicio de línea en todo el texto («block-marker-count»). Un «*» de
 * lista cuenta en ambos totales: son controles independientes y conservadores.
 * Recorrido lineal de caracteres, sin expresiones regulares.
 */
export function richTextComplexityIssue(text: string): "block-depth" | "delimiter-run" | "delimiter-count" | "block-marker-count" | null {
  const n = text.length;
  let run = 0;
  let count = 0;
  for (let i = 0; i < n; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 0x2a || c === 0x5f) {
      run += 1;
      count += 1;
      if (count > RICH_TEXT_LIMITS.maxDelimiterCount) return "delimiter-count";
      if (run > RICH_TEXT_LIMITS.maxDelimiterRun) return "delimiter-run";
    } else {
      run = 0;
    }
  }
  let lineStart = 0;
  let markers = 0;
  while (lineStart <= n) {
    let j = lineStart;
    let depth = 0;
    for (;;) {
      while (j < n && (text.charCodeAt(j) === 0x20 || text.charCodeAt(j) === 0x09)) j += 1;
      const next = j < n ? blockMarkerEnd(text, j) : -1;
      if (next < 0) break;
      depth += 1;
      markers += 1;
      if (markers > RICH_TEXT_LIMITS.maxBlockMarkerCount) return "block-marker-count";
      if (depth > RICH_TEXT_LIMITS.maxBlockDepth) return "block-depth";
      j = next;
    }
    // Se salta el resto de la línea.
    while (j < n && text.charCodeAt(j) !== 0x0a && text.charCodeAt(j) !== 0x0d) j += 1;
    lineStart = j + 1;
  }
  return null;
}

/** Texto simple de 1 a `max` caracteres: sin espacios en los bordes, sin controles y en NFC. */
export function plainText(max: number): z.ZodString {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s === s.trim(), { message: MSG_TRIM })
    .refine((s) => !hasControlChars(s, false), { message: MSG_CONTROL })
    .refine((s) => s === s.normalize("NFC"), { message: MSG_NFC });
}

/** Texto con formato (admite saltos de línea); rechaza HTML, imágenes, URL externas y destinos fuera del sitio. */
export function richText(max: number): z.ZodString {
  return z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s === s.trim(), { message: MSG_TRIM })
    .refine((s) => !hasControlChars(s, true), { message: "Sin caracteres de control (solo se admite el salto de línea)" })
    .refine((s) => s === s.normalize("NFC"), { message: MSG_NFC })
    .refine((s) => !/<\S/.test(s), { message: "No se admite HTML ni un «<» pegado a otro texto; escriba un espacio después de «<»" })
    .refine((s) => !s.includes("!["), { message: "No se admiten imágenes dentro del texto" })
    .refine((s) => !/https?:\/\/|www\./i.test(s), { message: "No se admiten direcciones externas" })
    .refine((s) => !/\b(mailto|tel|sms|xmpp|javascript|data|vbscript):(?!\s|$)/i.test(s), {
      message: "No se admiten enlaces a correos, teléfonos ni esquemas externos; use los datos de contacto",
    })
    .refine((s) => !/[[\]]/.test(s.replace(new RegExp(INLINE_LINK_SOURCE, "g"), "")), {
      message: "Solo se admiten enlaces con la forma [texto](/ruta/)",
    })
    .refine((s) => markdownLinkTargets(s).every((t) => RICH_LINK_TARGET_REGEX.test(t)), {
      message: "Los enlaces solo pueden apuntar a una dirección interna terminada en «/», con ancla opcional",
    })
    .refine((s) => richTextComplexityIssue(s) === null, {
      message: `Demasiada complejidad: máximo ${RICH_TEXT_LIMITS.maxBlockDepth} citas o listas seguidas en una línea, ${RICH_TEXT_LIMITS.maxDelimiterRun} «*» o «_» seguidos y ${RICH_TEXT_LIMITS.maxDelimiterCount} en todo el texto, y ${RICH_TEXT_LIMITS.maxBlockMarkerCount} marcadores de cita o lista en todo el texto`,
    });
}

export const IdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "Identificador inválido: minúsculas, cifras, «_» o «-», de 1 a 40 caracteres");

/** Texto alternativo; la cadena vacía marca una imagen decorativa. */
export const AltTextSchema = z
  .string()
  .max(300)
  .refine((s) => s === s.trim(), { message: MSG_TRIM })
  .refine((s) => !hasControlChars(s, false), { message: MSG_CONTROL })
  .refine((s) => s === s.normalize("NFC"), { message: MSG_NFC });

export const HexColorSchema = z.string().regex(/^#[0-9a-f]{6}$/, "Color inválido: use #rrggbb en minúsculas");

export const MediaRefSchema = z.string().regex(/^med_[0-9a-f]{64}$/, "Referencia de medio inválida");

export const InternalPathSchema = z
  .string()
  .max(200)
  .regex(/^\/([a-z0-9-]+\/)*$/, "Dirección inválida: minúsculas, cifras y guiones, entre barras");

export const AnchorSchema = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "Ancla inválida");

export const IsoDateSchema = z.iso.date();

export const EmailSchema = z
  .email()
  .max(254)
  .refine((s) => s === s.toLowerCase(), { message: "El correo debe estar en minúsculas" });

/** Teléfono boliviano con prefijo de país, fijo o celular. */
export const BoPhoneSchema = z.string().regex(/^591[2-467]\d{7}$/, "Teléfono inválido: 591 más 8 dígitos");

/** Celular boliviano con prefijo de país. */
export const BoMobileSchema = z.string().regex(/^591[67]\d{7}$/, "Celular inválido: 591 más un celular de 8 dígitos");

export const NitSchema = z
  .string()
  .min(5)
  .max(20)
  .regex(/^\d+(-\d+)*$/, "NIT inválido: dígitos separados por guiones simples");

export const SkuSchema = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/, "SKU inválido");

export const SocialUserSchema = z.string().regex(/^[\w.]{1,30}$/, "Usuario de red social inválido");

export type MediaRef = z.infer<typeof MediaRefSchema>;
export type InternalPath = z.infer<typeof InternalPathSchema>;
