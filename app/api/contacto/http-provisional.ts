// PROVISIONAL: lo reemplaza lib/http del PR G (`leerJson`, `sameOrigin`, `ipCliente`, `permitir`). Al integrar, se borra
// este archivo; `leerTexto` es lo único de más (el formulario sin JavaScript llega como `x-www-form-urlencoded`).

/** Cuerpo como texto, o `null` si pasa de `maxBytes`. Corta la lectura sin fiarse de `Content-Length`. */
export async function leerTexto(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** JSON del texto, o `undefined` si no lo es. */
export function leerJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** `Origin` y `Host` nombran el mismo servidor. Solo `Host`, nunca una cabecera reenviada; sin `Origin` es falso. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin === null || host === null || /[@/\\?#\s,]/.test(host)) return false;
  try {
    const { protocol, host: originHost } = new URL(origin);
    return (protocol === "https:" || protocol === "http:") && originHost === new URL(`${protocol}//${host}`).host;
  } catch {
    return false;
  }
}

/** Dirección del visitante: el último valor de `X-Forwarded-For`, el que agrega Cloud Run. */
export function ipCliente(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "desconocida";
}

/** Tope de claves en memoria; al llenarse se descarta la más antigua. */
const MAX_KEYS = 10_000;
const windows = new Map<string, { count: number; until: number }>();

/** Admite hasta `max` solicitudes por clave en cada ventana de `windowMs`. El contador vive en la instancia. */
export function permitir(key: string, max: number, windowMs: number, now: number = Date.now()): boolean {
  const current = windows.get(key);
  if (current !== undefined && current.until > now) {
    if (current.count >= max) return false;
    current.count += 1;
    return true;
  }
  windows.delete(key);
  if (windows.size >= MAX_KEYS) windows.delete(windows.keys().next().value!);
  windows.set(key, { count: 1, until: now + windowMs });
  return true;
}
