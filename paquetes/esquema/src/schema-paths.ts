// Enumera las rutas de un JSON Schema como patrones de puntero JSON (RFC 6901) con `*` por índice.
// Recorre el esquema como `unknown`: falla cerrado ante cualquier construcción que no conoce.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function escapeKey(key: string): string {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}

function visit(node: unknown, pointer: string, out: Set<string>): void {
  if (!isRecord(node)) return;
  if ("$ref" in node) {
    throw new Error(`El esquema contiene un $ref en «${pointer}»; no se puede enumerar sus rutas.`);
  }
  if ("prefixItems" in node) {
    // PLAN: el plan no define las tuplas; se rechazan (lectura más restrictiva).
    throw new Error(`El esquema contiene prefixItems en «${pointer}»; no se admite.`);
  }
  if (isRecord(node.additionalProperties)) {
    // PLAN: el plan no define los diccionarios (additionalProperties con esquema); se rechazan.
    throw new Error(`El esquema contiene un diccionario en «${pointer}»; no se admite.`);
  }
  if (pointer !== "") out.add(pointer);

  if (isRecord(node.properties)) {
    for (const [key, child] of Object.entries(node.properties)) visit(child, `${pointer}/${escapeKey(key)}`, out);
  }
  if (isRecord(node.items)) visit(node.items, `${pointer}/*`, out);
  for (const combinator of ["anyOf", "oneOf", "allOf"] as const) {
    const options = node[combinator];
    if (Array.isArray(options)) for (const option of options as unknown[]) visit(option, pointer, out);
  }
}

/** Patrones de ruta (ordenados, sin la raíz) de un JSON Schema: nodos contenedores y hojas. */
export function enumerateJsonSchemaPaths(jsonSchema: unknown): string[] {
  const out = new Set<string>();
  visit(jsonSchema, "", out);
  return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
