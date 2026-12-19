import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { idInstancia, ID_PROCESO, leerPuntero } from "@/lib/exp/gcp";
import { crearMemoriaPuntero } from "@/lib/exp/puntero-cache";

/**
 * Reescritura por host del experimento del bloque 1. La etiqueta de Cloud Run
 * (lo que va antes de «---» en el host) decide el tenant ficticio.
 */
const TENANTS: Record<string, string> = { "cliente-a": "demo-a", "cliente-b": "demo-b" };
const RUTA = /^\/(v1|v2|v3|v4|v5)\/$/;

const ttl = Number(process.env.EXP_PUNTERO_TTL_MS ?? "5000");
const memoria = crearMemoriaPuntero(leerPuntero, Number.isFinite(ttl) ? ttl : 5000);

// Marca secreta por proceso: Next vuelve a ejecutar el proxy sobre la ruta reescrita
// (con otro Host), y esa segunda pasada se reconoce por este valor, que un cliente no puede conocer.
const MARCA: string = ((globalThis as { __expMarca?: string }).__expMarca ??= crypto.randomUUID());
const CABECERA_MARCA = "x-exp-marca";

function noEncontrado(): NextResponse {
  return new NextResponse("No encontrado", { status: 404 });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  let decodificada: string;
  try {
    decodificada = decodeURIComponent(pathname).toLowerCase();
  } catch {
    return noEncontrado();
  }
  // Diagnóstico (rama de experimento): sin proxy, o rutas estáticas sin reescritura.
  if (process.env.EXP_DIAG_SIN_PROXY === "1") return NextResponse.next();
  if (pathname === "/exp-estatica/") return NextResponse.next();
  if ((pathname.startsWith("/exp-param-") || pathname.startsWith("/_exp-f/"))) return NextResponse.next();
  if (pathname === "/v6/" || pathname === "/v7/") {
    const base = request.nextUrl.clone();
    base.pathname = "/exp-estatica/";
    if (pathname === "/v6/") {
      const cab = new Headers(request.headers);
      cab.set("x-exp-diag", "1");
      return NextResponse.rewrite(base, { request: { headers: cab } });
    }
    return NextResponse.rewrite(base);
  }
  if (pathname === "/v8/") {
    const t = TENANTS[(request.headers.get("host") ?? "").split("---")[0] ?? ""];
    const l = t ? await memoria(t) : null;
    if (!t || !l?.revision) return noEncontrado();
    const d = request.nextUrl.clone();
    d.pathname = `/exp-param-d/${t}/${l.revision}/`;
    return NextResponse.rewrite(d);
  }
  const marcaEntrante = request.headers.get(CABECERA_MARCA);
  if (marcaEntrante === MARCA && decodificada.startsWith("/_t/")) return NextResponse.next();
  if (decodificada === "/_t" || decodificada.startsWith("/_t/")) return noEncontrado();

  const host = request.headers.get("host") ?? "";
  const etiqueta = host.split("---")[0] ?? "";
  const tenant = host.includes("---") ? TENANTS[etiqueta] : undefined;
  if (!tenant) return noEncontrado();

  const coincidencia = RUTA.exec(pathname);
  if (!coincidencia) return noEncontrado();
  const variante = coincidencia[1];

  const lectura = await memoria(tenant);
  if (!lectura.revision) return new NextResponse("Sin revisión publicada", { status: 503 });

  const destino = request.nextUrl.clone();
  destino.pathname = `/_t/${tenant}/${lectura.revision}/${variante}/`;
  // Se descarta siempre la cabecera entrante y se fija la marca propia para la segunda pasada.
  const cabecerasInternas = new Headers(request.headers);
  cabecerasInternas.set(CABECERA_MARCA, MARCA);
  const respuesta = NextResponse.rewrite(destino, { request: { headers: cabecerasInternas } });
  const instancia = await idInstancia();
  respuesta.headers.set("x-exp-instancia", instancia.slice(-8));
  respuesta.headers.set("x-exp-proceso", ID_PROCESO);
  respuesta.headers.set("x-exp-puntero", lectura.revision);
  respuesta.headers.set("x-exp-leido-en", String(lectura.leidoEn));
  respuesta.headers.set("x-exp-lecturas", String(lectura.lecturas));
  respuesta.headers.set("x-exp-error", String(lectura.error));
  respuesta.headers.set("x-exp-host", host);
  respuesta.headers.set("x-exp-xfh", request.headers.get("x-forwarded-host") ?? "");
  if (variante === "v2") respuesta.headers.set("Cache-Control", "public, s-maxage=30");
  return respuesta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|health).*)"],
};
