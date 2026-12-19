import { z } from "zod";
import { CANONICAL_MAX_DEPTH, CanonicalJsonError, canonicalJson } from "./canonical.ts";
import { toJsonPointer } from "./pointer.ts";
import { SiteSchema, type Site } from "./site.ts";

export { toJsonPointer };

/** Problema de validación; `path` es un puntero JSON con índices y "" es la raíz. */
export type SchemaIssue = { path: string; message: string };
export type ParseResult = { ok: true; site: Site } | { ok: false; issues: SchemaIssue[] };

/** 900 KiB, por debajo del límite de un documento de Firestore. */
export const MAX_SITE_CANONICAL_BYTES = 921_600;

/** Normaliza a NFC, en profundidad, las claves y los valores de texto. No muta la entrada. */
export function normalizeUnicode(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.normalize("NFC");
  // Más allá de la profundidad máxima se devuelve tal cual: `canonicalJson` lo rechazará con TOO_DEEP.
  if (depth > CANONICAL_MAX_DEPTH) return value;
  if (Array.isArray(value)) return value.map((v) => normalizeUnicode(v, depth + 1));
  if (typeof value === "object" && value !== null) {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k.normalize("NFC")] = normalizeUnicode(v, depth + 1);
    return out;
  }
  return value;
}

/** Tamaño en bytes UTF-8 del JSON canónico del valor. */
export function canonicalSize(value: unknown): number {
  return new TextEncoder().encode(canonicalJson(value)).length;
}

/** Valida un sitio: normaliza a NFC, valida con el esquema en español y comprueba el tamaño. */
export function parseSite(input: unknown): ParseResult {
  const result = SiteSchema.safeParse(normalizeUnicode(input), { error: z.locales.es().localeError });
  if (!result.success) {
    return { ok: false, issues: result.error.issues.map((i) => ({ path: toJsonPointer(i.path), message: i.message })) };
  }
  try {
    if (canonicalSize(result.data) > MAX_SITE_CANONICAL_BYTES) {
      return { ok: false, issues: [{ path: "", message: "El sitio supera 900 KiB; divídalo" }] };
    }
  } catch (e) {
    if (e instanceof CanonicalJsonError) return { ok: false, issues: [{ path: e.path, message: e.message }] };
    throw e;
  }
  return { ok: true, site: result.data };
}
