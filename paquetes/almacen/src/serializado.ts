// Serialización y hash del contenido guardado. Es el JSON canónico de `@novusitios/esquema` más `null`, que el
// catálogo necesita (`parentSlug`, `description`, `image`).
// Se reemplaza por hashJson de @novusitios/esquema al integrar con el PR A
import { CANONICAL_MAX_DEPTH, canonicalJson } from "@novusitios/esquema";
import { sha256Hex } from "@novusitios/esquema/hash";

function serialize(value: unknown, depth: number): string {
  if (value === null) return "null";
  const isArray = Array.isArray(value);
  const proto: unknown = typeof value === "object" ? Object.getPrototypeOf(value) : undefined;
  // Los valores simples, y los objetos que no son planos, los decide (y rechaza) `canonicalJson`.
  if (!isArray && ((proto !== Object.prototype && proto !== null) || Object.getOwnPropertySymbols(value).length > 0)) {
    return canonicalJson(value);
  }
  if (depth > CANONICAL_MAX_DEPTH) throw new Error(`Anidación superior a ${CANONICAL_MAX_DEPTH} niveles.`);
  if (isArray) {
    // `Array.from` convierte los huecos en `undefined`, que `canonicalJson` rechaza.
    return `[${Array.from(value as unknown[], (item) => serialize(item, depth + 1)).join(",")}]`;
  }
  const object = value as Record<string, unknown>;
  const members = Object.keys(object)
    .sort()
    .filter((key) => object[key] !== undefined)
    .map((key) => `${canonicalJson(key)}:${serialize(object[key], depth + 1)}`);
  return `{${members.join(",")}}`;
}

/** JSON canónico que admite `null`: claves ordenadas, solo enteros y textos en NFC. */
export function serializeContent(value: unknown): string {
  return serialize(value, 1);
}

/** Identificador de contenido: SHA-256 del texto que produce `serializeContent`. */
export function hashContent(value: unknown): string {
  return sha256Hex(serializeContent(value));
}
