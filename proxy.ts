import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { MAX_API_BODY_BYTES } from "@/lib/http/solicitud";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";
import { NOT_FOUND_PATH, currentSiteHash, internalPath, routeExists } from "@/lib/tenancy/ruta-interna";

// Resolución del comercio por dominio: reescribe cada petición a la ruta interna `/sitio-interno/<comercio>/<hash>/…`,
// que nunca se sirve desde fuera.

/**
 * Marca secreta por proceso. Next vuelve a ejecutar el `proxy` sobre la ruta ya reescrita; esa segunda pasada se reconoce
 * por este valor, que un cliente no puede conocer ni fijar. La marca entrante se borra siempre antes de reenviar.
 */
const MARK_HEADER = "x-novusitios-interno";
const processScope = globalThis as { __novusitiosMarca?: string };
const MARK = (processScope.__novusitiosMarca ??= crypto.randomUUID());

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

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  const decoded = fullyDecoded(pathname);
  if (decoded === null) return notFound();
  const secondPass = pointsToInternalRoute(decoded);
  if (secondPass && request.headers.get(MARK_HEADER) !== MARK) return notFound();

  // Solo `Host`: nunca la cabecera reenviada.
  const tenant = await resolveTenantByHost(request.headers.get("host"));
  if (tenant === null) return notFound();
  // La segunda pasada solo entra a la ruta interna del comercio de ese `Host`.
  if (secondPass) return pathname.startsWith(internalPath(tenant.tenantId, await currentSiteHash(tenant), "/")) ? NextResponse.next() : notFound();

  const headers = new Headers(request.headers);
  headers.delete(MARK_HEADER);
  if (pathname.startsWith("/api/")) {
    const rejected = rejectedBody(request);
    if (rejected !== null) return rejected;
  }
  if (passesThrough(pathname)) return NextResponse.next({ request: { headers } });

  const hash = await currentSiteHash(tenant);
  let destination: URL;
  let status: number | undefined;
  // Con la ruta decodificada, una dirección con caracteres codificados responde como la normal y comparte su entrada de caché.
  if (await routeExists(tenant, decoded)) {
    destination = request.nextUrl.clone();
    destination.pathname = internalPath(tenant.tenantId, hash, decoded);
  } else {
    // Una dirección inexistente no viaja en la ruta interna: todas van a la misma, que dibuja «no encontrada» con el armazón
    // del comercio y sin almacenarse; el estado 404 se fija aquí. Es un `URL` nuevo: `nextUrl` quitaría la barra final si la
    // dirección pedida no la tenía.
    destination = new URL(internalPath(tenant.tenantId, hash, NOT_FOUND_PATH), request.url);
    status = 404;
  }
  headers.set(MARK_HEADER, MARK);
  return NextResponse.rewrite(destination, { request: { headers }, status });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|health(?:/|$)).*)"],
};
