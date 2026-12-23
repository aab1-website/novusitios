/** Texto buscado, del `proxy` a la página. Nunca se acepta de fuera: el `proxy` borra la entrante. */
export const SEARCH_HEADER = "x-novusitios-consulta";
/** Mayor que el tope de lectura de `normalizeSearchQuery` (320), que es quien recorta y limpia. */
const MAX_UNITS = 400;

export function encodeSearchHeader(q: string): string {
  return encodeURIComponent(q.slice(0, MAX_UNITS).toWellFormed());
}

export function decodeSearchHeader(value: string | null): string {
  if (value === null) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

/** La consulta no aporta nada del visitante: vacía o, en una petición de React, solo el `_rsc` que Next valida. */
export function isCanonicalQuery(params: URLSearchParams, isRsc: boolean): boolean {
  const keys = [...params.keys()];
  return keys.length === 0 || (isRsc && keys.length === 1 && keys[0] === "_rsc");
}
