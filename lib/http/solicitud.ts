// Comprobaciones comunes de los manejadores de `/api/`. El comercio y el origen salen solo de `Host`, nunca de una
// cabecera reenviada.

/**
 * Tope común del cuerpo de `/api/`: lo aplica el `proxy` a la longitud declarada y cada ruta a los bytes que lee. Debe ser
 * menor que `proxyClientMaxBodySize` (`next.config.ts`).
 */
export const MAX_API_BODY_BYTES = 8192;

/** Cuerpo que no se puede aceptar: demasiado grande (413) o que no es JSON (400). */
export class BodyError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413,
  ) {
    super(message);
    this.name = "BodyError";
  }
}

const tooLarge = () => new BodyError("Solicitud demasiado grande", 413);

/**
 * Texto crudo del cuerpo, de hasta `maxBytes` (lanza `BodyError` 413): corta la lectura en cuanto pasa del máximo, porque la
 * longitud declarada no es de fiar.
 */
export async function leerTexto(request: Request, maxBytes: number): Promise<string> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) throw tooLarge();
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
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Interpreta un cuerpo ya leído como JSON; lanza `BodyError` 400. No valida la forma: eso lo hace el esquema de cada ruta. */
export function leerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    throw new BodyError("Cuerpo JSON inválido", 400);
  }
}

/** Indica si el cuerpo se declara como `application/json` (con o sin parámetros). */
export function isJsonRequest(request: Request): boolean {
  return request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json";
}

/**
 * Defensa contra peticiones de otro sitio: el `Origin` debe tener el mismo host que `Host`. Sin `Origin` (clientes que no
 * son navegadores) solo se admite una petición que el navegador no marque como ajena.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin === null) {
    const site = request.headers.get("sec-fetch-site");
    return site === null || site === "same-origin" || site === "none";
  }
  const host = request.headers.get("host")?.toLowerCase();
  try {
    return host !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Modo estricto para lo que escribe o envía datos (contacto, pedidos): exige una señal positiva del navegador, el `Origin`
 * del mismo host o `Sec-Fetch-Site: same-origin`. Sin ambas se rechaza, y también si `Sec-Fetch-Site` llega con otro valor,
 * aunque el `Origin` coincida.
 */
export function sameOriginStrict(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") return false;
  if (request.headers.get("origin") === null) return site === "same-origin";
  return sameOrigin(request);
}
