import { createHash } from "node:crypto";

// Criterio 3 (DP4): el repositorio es público y no puede contener datos del comercio de referencia. Se guardan solo
// huellas SHA-256 de sus datos (nombre, dominio, teléfonos, correos, dirección, colores y archivos) y la prueba
// busca esas huellas en todo el repositorio. Este módulo es el único que define cómo se normaliza y se huella un
// texto: lo usan la prueba y la herramienta que genera `huellas.json`.

export const FINGERPRINT_KINDS = ["name", "domain", "phone", "email", "address", "color", "file"] as const;
export type FingerprintKind = (typeof FINGERPRINT_KINDS)[number];
export type Fingerprint = { kind: FingerprintKind; hash: string };
export type FingerprintFile = { version: 1; algorithm: "sha256"; entries: Fingerprint[] };

/** Un término del comercio tiene a lo sumo este número de palabras; las coincidencias se buscan hasta ese tamaño. */
export const MAX_NGRAM = 6;
/** Los teléfonos se buscan como cifras de 7 a 11 dígitos (fijo local hasta celular con prefijo de país). */
export const PHONE_DIGITS_MIN = 7;
export const PHONE_DIGITS_MAX = 11;
/** Una racha de cifras más larga que esto no se explora (evita trabajo cuadrático en datos numéricos largos). */
const MAX_DIGIT_RUN = 64;

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Letras, cifras y los signos `.@#_-`, en minúsculas y NFC. */
const WORD_PATTERN = "[\\p{L}\\p{N}.@#_-]+";
const EDGE_PUNCTUATION = /^[.\-_]+|[.\-_]+$/g;
const PIECE_SEPARATORS = /[@._#-]+/;

function rawTokens(text: string): string[] {
  return text.normalize("NFC").toLowerCase().match(new RegExp(WORD_PATTERN, "gu")) ?? [];
}

/** Palabras de un texto, sin signos de puntuación en los bordes (un punto final no cambia la palabra). */
export function wordsOf(text: string): string[] {
  return rawTokens(text)
    .map((t) => t.replace(EDGE_PUNCTUATION, ""))
    .filter((t) => t !== "");
}

function digitsOf(text: string): string {
  return text.replace(/\D/g, "");
}

/**
 * Huella de un término del comercio. Los teléfonos se huellan como cifras; el resto, como palabras unidas por un
 * espacio; un archivo, por sus bytes (aquí, el contenido tal cual).
 */
export function fingerprintOf(kind: FingerprintKind, term: string | Uint8Array): Fingerprint {
  if (typeof term !== "string") return { kind, hash: sha256Hex(term) };
  if (kind === "file") return { kind, hash: sha256Hex(term) };
  return { kind, hash: sha256Hex(kind === "phone" ? digitsOf(term) : wordsOf(term).join(" ")) };
}

/** Todas las huellas que un texto podría tener: palabras, partes de palabras, grupos de 2 a 6 palabras y rachas de cifras. */
export function candidateHashes(text: string): Set<string> {
  const out = new Set<string>();
  const tokens = rawTokens(text);
  const words: string[] = [];
  for (const raw of tokens) {
    out.add(sha256Hex(raw));
    const trimmed = raw.replace(EDGE_PUNCTUATION, "");
    if (trimmed !== "") {
      words.push(trimmed);
      out.add(sha256Hex(trimmed));
    }
    for (const piece of raw.split(PIECE_SEPARATORS)) {
      if (piece !== "") out.add(sha256Hex(piece));
    }
  }
  for (let n = 2; n <= MAX_NGRAM; n += 1) {
    for (let i = 0; i + n <= words.length; i += 1) out.add(sha256Hex(words.slice(i, i + n).join(" ")));
  }
  for (const run of text.match(/\d[\d \-+]*/g) ?? []) {
    const digits = digitsOf(run).slice(0, MAX_DIGIT_RUN);
    for (let length = PHONE_DIGITS_MIN; length <= PHONE_DIGITS_MAX; length += 1) {
      for (let i = 0; i + length <= digits.length; i += 1) out.add(sha256Hex(digits.slice(i, i + length)));
    }
  }
  return out;
}
