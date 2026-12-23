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

/** Indica si hay controles C0 o DEL; con `allowNewline`, el salto de línea no cuenta. */
export function hasControlChars(s: string, allowNewline: boolean): boolean {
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
export const RICH_TEXT_LIMITS = Object.freeze({
  maxBlockDepth: 4, maxDelimiterRun: 64,
  maxDelimiterCount: 2000,
  maxBlockMarkerCount: 2000,
  maxChunkLength: 4000,
  maxRenderLength: 30000,
});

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
 * También devuelve «chunk-length» si algún tramo de `splitRichTextChunks` supera `maxChunkLength` (se evalúa al final:
 * con ese valor, el resto de los topes se cumple).
 * Recorrido lineal de caracteres, sin expresiones regulares.
 */
export function richTextComplexityIssue(text: string): "block-depth" | "delimiter-run" | "delimiter-count" | "block-marker-count" | "chunk-length" | null {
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
  for (const chunk of splitRichTextChunks(text)) {
    if (chunk.length > RICH_TEXT_LIMITS.maxChunkLength) return "chunk-length";
  }
  return null;
}

function isBlankLine(text: string, start: number, end: number): boolean {
  for (let i = start; i < end; i += 1) {
    const c = text.charCodeAt(i);
    if (c !== 0x20 && c !== 0x09) return false;
  }
  return true;
}

/** Longitud y carácter de una cerca de código (``` o ~~~) tras 0 a 3 espacios, o null si la línea no la abre. */
function fenceOf(text: string, start: number, end: number): { char: number; length: number; closing: boolean } | null {
  let i = start;
  while (i < end && i - start < 3 && text.charCodeAt(i) === 0x20) i += 1;
  const c = text.charCodeAt(i);
  if (c !== 0x60 && c !== 0x7e) return null;
  let k = i;
  while (k < end && text.charCodeAt(k) === c) k += 1;
  if (k - i < 3) return null;
  return { char: c, length: k - i, closing: isBlankLine(text, k, end) };
}

/** Indica si la línea [start, end) empieza con un tramo nuevo de primer nivel: columna 0, sin cita ni marcador de lista. */
function startsTopLevelBlock(text: string, start: number, end: number): boolean {
  const c = text.charCodeAt(start);
  if (c === 0x20 || c === 0x09 || c === 0x3e) return false;
  const lineEnd = (index: number): boolean => index >= end;
  const blank = (index: number): boolean => lineEnd(index) || text.charCodeAt(index) === 0x20 || text.charCodeAt(index) === 0x09;
  if ((c === 0x2d || c === 0x2a || c === 0x2b) && blank(start + 1)) return false;
  if (c >= 0x30 && c <= 0x39) {
    let k = start;
    while (k < end && text.charCodeAt(k) >= 0x30 && text.charCodeAt(k) <= 0x39) k += 1;
    const d = text.charCodeAt(k);
    if (k < end && (d === 0x2e || d === 0x29) && blank(k + 1)) return false;
  }
  return true;
}

/**
 * Parte un texto con formato en tramos de primer nivel independientes. El corte va en una o más líneas en blanco,
 * fuera de un bloque cercado, cuando la línea siguiente empieza en la columna 0 y no es una cita ni un marcador de
 * lista: así una lista o una cita con sus continuaciones queda entera en su tramo. Unidos con una línea en blanco,
 * los tramos reproducen el texto salvo las líneas en blanco de los cortes. Recorrido lineal, sin expresiones
 * regulares.
 */
export function splitRichTextChunks(text: string): string[] {
  const n = text.length;
  const chunks: string[] = [];
  let chunkStart = -1;
  let lastEnd = 0;
  let pendingBlank = false;
  let fence: { char: number; length: number } | null = null;
  let start = 0;
  while (start < n) {
    let end = start;
    while (end < n && text.charCodeAt(end) !== 0x0a && text.charCodeAt(end) !== 0x0d) end += 1;
    let next = end;
    if (next < n) next += text.charCodeAt(next) === 0x0d && text.charCodeAt(next + 1) === 0x0a ? 2 : 1;
    const blank = isBlankLine(text, start, end);
    if (blank && fence === null) {
      if (chunkStart >= 0) pendingBlank = true;
    } else {
      if (chunkStart < 0) {
        chunkStart = start;
      } else if (pendingBlank && fence === null && startsTopLevelBlock(text, start, end)) {
        chunks.push(text.slice(chunkStart, lastEnd));
        chunkStart = start;
      }
      pendingBlank = false;
      lastEnd = end;
      const f = fenceOf(text, start, end);
      if (fence === null) {
        if (f !== null) fence = { char: f.char, length: f.length };
      } else if (f !== null && f.closing && f.char === fence.char && f.length >= fence.length) {
        fence = null;
      }
    }
    start = next;
  }
  if (chunkStart >= 0) chunks.push(text.slice(chunkStart, lastEnd));
  return chunks;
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
    .refine((s) => richTextComplexityIssue(s) !== "chunk-length", {
      message: `Un bloque continuo supera ${RICH_TEXT_LIMITS.maxChunkLength} caracteres: sepárelo con una línea en blanco seguida de un párrafo o un título`,
    })
    .refine((s) => {
      const issue = richTextComplexityIssue(s);
      return issue === null || issue === "chunk-length";
    }, {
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

/**
 * Anclas (`id` de HTML) que usa el armazón fijo de la página (contenido principal y menú móvil): un bloque no puede
 * usarlas porque duplicaría el `id` del documento. La regla cruzada R12 las rechaza; una prueba del render vigila que
 * los `id` fijos del armazón sean exactamente estos.
 */
export const RESERVED_ANCHORS: readonly string[] = Object.freeze(["contenido", "menu-movil"]);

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
