// JSON canónico: subconjunto de RFC 8785 que solo admite enteros.
// No normaliza ni corrige nada en silencio: rechaza lo que no es canónico.

export const CANONICAL_MAX_DEPTH = 64;

export type CanonicalErrorCode =
  | "NON_NFC_STRING"
  | "LONE_SURROGATE"
  | "NON_INTEGER_NUMBER"
  | "UNSAFE_INTEGER"
  | "NULL_VALUE"
  | "UNDEFINED_IN_ARRAY"
  | "UNSUPPORTED_TYPE"
  | "TOO_DEEP";

export class CanonicalJsonError extends Error {
  readonly code: CanonicalErrorCode;
  /** JSON Pointer (RFC 6901) del valor que falló; "" es la raíz. */
  readonly path: string;

  constructor(code: CanonicalErrorCode, path: string, message: string) {
    super(message);
    this.name = "CanonicalJsonError";
    this.code = code;
    this.path = path;
  }
}

function escapeSegment(segment: string): string {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}

function compareUtf16(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPlainObject(value: object): value is Record<string, unknown> {
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function serializeString(value: string, path: string): string {
  if (!value.isWellFormed()) {
    throw new CanonicalJsonError("LONE_SURROGATE", path, "La cadena contiene un sustituto UTF-16 suelto.");
  }
  if (value !== value.normalize("NFC")) {
    throw new CanonicalJsonError("NON_NFC_STRING", path, "La cadena no está normalizada en NFC.");
  }
  return JSON.stringify(value);
}

function serializeNumber(value: number, path: string): string {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new CanonicalJsonError("NON_INTEGER_NUMBER", path, "Solo se admiten números enteros finitos.");
  }
  if (!Number.isSafeInteger(value)) {
    throw new CanonicalJsonError("UNSAFE_INTEGER", path, "El entero está fuera del rango seguro de JavaScript.");
  }
  return String(value);
}

function serialize(value: unknown, path: string, depth: number, allowNull: boolean): string {
  switch (typeof value) {
    case "string":
      return serializeString(value, path);
    case "number":
      return serializeNumber(value, path);
    case "boolean":
      return value ? "true" : "false";
    case "object":
      break;
    default:
      throw new CanonicalJsonError("UNSUPPORTED_TYPE", path, `Tipo no admitido: ${typeof value}.`);
  }

  if (value === null) {
    if (allowNull) return "null";
    throw new CanonicalJsonError("NULL_VALUE", path, "No se admite null; omita la propiedad.");
  }
  if (depth > CANONICAL_MAX_DEPTH) {
    throw new CanonicalJsonError("TOO_DEEP", path, `Anidación superior a ${CANONICAL_MAX_DEPTH} niveles.`);
  }

  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const itemPath = `${path}/${i}`;
      const item: unknown = i in value ? value[i] : undefined;
      if (item === undefined) {
        throw new CanonicalJsonError("UNDEFINED_IN_ARRAY", itemPath, "Un arreglo no puede tener huecos ni undefined.");
      }
      parts.push(serialize(item, itemPath, depth + 1, allowNull));
    }
    return `[${parts.join(",")}]`;
  }

  if (!isPlainObject(value) || Object.getOwnPropertySymbols(value).length > 0) {
    throw new CanonicalJsonError("UNSUPPORTED_TYPE", path, "Solo se admiten objetos planos sin claves símbolo.");
  }

  const keys = Object.keys(value).sort(compareUtf16);
  const parts: string[] = [];
  for (const key of keys) {
    const member = value[key];
    if (member === undefined) continue;
    const memberPath = `${path}/${escapeSegment(key)}`;
    parts.push(`${serializeString(key, memberPath)}:${serialize(member, memberPath, depth + 1, allowNull)}`);
  }
  return `{${parts.join(",")}}`;
}

/**
 * Serializa `value` en JSON canónico (sin espacios, claves ordenadas, solo enteros). `null` se rechaza salvo con
 * `allowNull`, para datos que lo llevan como valor (el catálogo); el sitio no lo admite.
 */
export function canonicalJson(value: unknown, options: { allowNull?: boolean } = {}): string {
  return serialize(value, "", 1, options.allowNull === true);
}
