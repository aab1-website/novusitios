/** Puntero JSON (RFC 6901) de una ruta de claves e índices; la raíz es la cadena vacía. */
export function toJsonPointer(path: readonly PropertyKey[]): string {
  return path.map((seg) => `/${String(seg).replace(/~/g, "~0").replace(/\//g, "~1")}`).join("");
}

/** Operación inversa de `toJsonPointer`; los segmentos numéricos vuelven a ser índices. */
export function fromJsonPointer(pointer: string): (string | number)[] {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((seg) => {
      const plain = seg.replace(/~1/g, "/").replace(/~0/g, "~");
      return /^(0|[1-9][0-9]*)$/.test(plain) ? Number(plain) : plain;
    });
}
