import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SEARCH_HEADER, encodeSearchHeader, isCanonicalQuery } from "@/lib/http/direccion";
import { MAX_API_BODY_BYTES } from "@/lib/http/solicitud";
import { admitsInternalPath, resolveTenantByHost } from "@/lib/tenancy/resolucion";
import { canonicalPage, currentVersion, internalPath } from "@/lib/tenancy/ruta-interna";

// Resolución del comercio por dominio: reescribe cada petición a la ruta interna `/sitio-interno/<comercio>/<versión>/…`,
// que nunca se sirve desde fuera.

/**
 * Marca secreta por proceso. Next vuelve a ejecutar el `proxy` sobre la ruta ya reescrita; esa segunda pasada se reconoce
 * por este valor, que un cliente no puede conocer ni fijar. Identifica también el salto interno (la petición que el `proxy`
 * hace a su propio servidor con la dirección canónica). La marca entrante se borra siempre antes de reenviar.
 */
const MARK_HEADER = "x-novusitios-interno";
/** Dominio del visitante en el salto interno, donde Next cambia `Host`. Solo se lee con la marca válida. */
const HOST_HEADER = "x-novusitios-dominio";
/** Identifica al proceso que respondió, fuera de producción. No es la marca: aquella es secreta. */
const INSTANCE_HEADER = "x-novusitios-instancia";
const processScope = globalThis as { __novusitiosMarca?: string; __novusitiosInstancia?: string };
const MARK = (processScope.__novusitiosMarca ??= crypto.randomUUID());

const INSTANCE = (processScope.__novusitiosInstancia ??= crypto.randomUUID());

const MARK_BYTES = Buffer.from(MARK);

/** Compara la marca entrante en tiempo constante; el largo (en bytes) no es secreto. El `proxy` corre en Node. */
function isProcessMark(value: string | null): boolean {
  if (value === null) return false;
  const bytes = Buffer.from(value);
  return bytes.length === MARK_BYTES.length && timingSafeEqual(bytes, MARK_BYTES);
}

const INTERNAL_SEGMENT = "sitio-interno";
const MAX_DECODING_ROUNDS = 4;

/** Decodifica hasta que el valor deje de cambiar; `null` si es inválido o sigue codificado tras el máximo de vueltas. */
function fullyDecoded(pathname: string): string | null {
  let current = pathname;
  for (let round = 0; round < MAX_DECODING_ROUNDS; round++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return null;
    }
    if (next === current) return current;
    current = next;
  }
  return null;
}

/**
 * Indica si la ruta, ya decodificada, apunta a la ruta interna: en minúsculas, con `\` como `/` y con las barras
 * repetidas y los segmentos `.` y `..` resueltos.
 */
function pointsToInternalRoute(decoded: string): boolean {
  const segments: string[] = [];
  for (const segment of decoded.toLowerCase().replaceAll("\\", "/").split("/")) {
    if (segment === "..") segments.pop();
    else if (segment !== "" && segment !== ".") segments.push(segment);
  }
  return segments[0] === INTERNAL_SEGMENT;
}

/** Direcciones que no se reescriben (ya con el dominio validado). */
function passesThrough(pathname: string): boolean {
  return pathname.startsWith("/api/") || pathname === "/robots.txt" || pathname === "/sitemap.xml";
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Next recorta sin error el cuerpo que pasa de `proxyClientMaxBodySize` y después ajusta `Content-Length`, así que la ruta
 * no puede notarlo. Aquí la cabecera aún es la original: un cuerpo de `/api/` solo entra con una longitud declarada que no
 * pase del tope, muy por debajo de ese recorte. Devuelve el rechazo (411 o 413, sin cuerpo) o `null`.
 */
function rejectedBody(request: NextRequest): NextResponse | null {
  if (!BODY_METHODS.has(request.method)) return null;
  const length = request.headers.get("content-length");
  const status = length === null || !/^\d+$/.test(length) ? 411 : Number(length) > MAX_API_BODY_BYTES ? 413 : null;
  return status === null ? null : new NextResponse(null, { status, headers: { "cache-control": "no-store" } });
}

function notFound(): NextResponse {
  return new NextResponse("No encontrado", { status: 404 });
}

/** El propio servidor. `127.0.0.1` a propósito: con otro origen, Next hace una petición nueva en vez de reescribir la actual. */
function ownServerUrl(path: string): URL {
  const port = process.env.PORT ?? "";
  if (!/^\d{1,5}$/.test(port)) throw new Error("PORT debe ser el puerto del servidor");
  return new URL(path, `http://127.0.0.1:${port}`);
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const response = await route(request);
  // Solo en los ambientes conocidos que no son producción: un valor ausente o desconocido no agrega la cabecera.
  const env = process.env.APP_ENV;
  if (env === "local" || env === "staging") response.headers.set(INSTANCE_HEADER, INSTANCE);
  return response;
}

async function route(request: NextRequest): Promise<NextResponse> {
  const url = new URL(request.url);
  const { pathname } = url;

  const decoded = fullyDecoded(pathname);
  if (decoded === null) return notFound();
  const inner = isProcessMark(request.headers.get(MARK_HEADER));
  const secondPass = pointsToInternalRoute(decoded);
  if (secondPass && !inner) return notFound();

  // Solo `Host`, nunca la cabecera reenviada. En el salto interno Next cambia `Host`: vale el que anotó este mismo `proxy`.
  const tenant = await resolveTenantByHost(request.headers.get(inner ? HOST_HEADER : "host"));
  if (tenant === null) return notFound();
  // La segunda pasada solo entra a la ruta interna del comercio de ese `Host`.
  // La versión puede haber dejado de ser la vigente entre las dos pasadas: vale cualquiera que el almacén conserve.
  if (secondPass) return (await admitsInternalPath(tenant, pathname)) ? NextResponse.next() : notFound();

  const headers = new Headers(request.headers);
  headers.delete(MARK_HEADER);
  if (!inner) {
    headers.delete(HOST_HEADER);
    headers.delete(SEARCH_HEADER);
  }
  if (pathname.startsWith("/api/")) {
    const rejected = rejectedBody(request);
    if (rejected !== null) return rejected;
  }
  if (passesThrough(pathname)) return NextResponse.next({ request: { headers } });

  // Con la ruta decodificada, una dirección con caracteres codificados responde como la normal y comparte su entrada de caché.
  // Una dirección inexistente no viaja en la ruta interna: todas van a la misma, que dibuja «no encontrada» con el armazón
  // del comercio y sin almacenarse; el estado 404 se fija aquí.
  const page = await canonicalPage(tenant, decoded);
  headers.set(MARK_HEADER, MARK);
  // Next guarda en la caché la dirección original de quien generó la entrada, no la reescrita. Si no es la canónica, se pide
  // de nuevo al propio servidor con la canónica: lo que el visitante escribió no llega a la página.
  if (pathname !== page.path || !isCanonicalQuery(url.searchParams, request.headers.get("rsc") === "1")) {
    if (inner) return notFound(); // La del salto ya es canónica; evita un ciclo.
    headers.set(HOST_HEADER, request.headers.get("host") ?? "");
    const q = page.search ? url.searchParams.get("q") : null;
    if (q) headers.set(SEARCH_HEADER, encodeSearchHeader(q));
    return NextResponse.rewrite(ownServerUrl(page.path), { request: { headers } });
  }
  // `URL` nuevo: `nextUrl` quitaría la barra final si la dirección pedida no la tenía.
  const destination = new URL(internalPath(tenant.tenantId, await currentVersion(tenant), page.path), request.url);
  return NextResponse.rewrite(destination, { request: { headers }, status: page.found ? undefined : 404 });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|health(?:/|$)).*)"],
};
