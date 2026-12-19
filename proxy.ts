import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { idInstancia, ID_PROCESO, leerPuntero } from "@/lib/exp/gcp";
import { crearMemoriaPuntero } from "@/lib/exp/puntero-cache";

/**
 * Reescritura por host del experimento del bloque 1. La etiqueta de Cloud Run
 * (lo que va antes de «---» en el host) decide el tenant ficticio.
 */
const TENANTS: Record<string, string> = { "cliente-a": "demo-a", "cliente-b": "demo-b" };

const ttl = Number(process.env.EXP_PUNTERO_TTL_MS ?? "5000");
const memoria = crearMemoriaPuntero(leerPuntero, Number.isFinite(ttl) ? ttl : 5000);

// Marca secreta por proceso: Next vuelve a ejecutar el proxy sobre la ruta reescrita
// (con otro Host), y esa segunda pasada se reconoce por este valor, que un cliente no puede conocer.
const MARCA: string = ((globalThis as { __expMarca?: string }).__expMarca ??= crypto.randomUUID());
const CABECERA_MARCA = "x-exp-marca";

function noEncontrado(): NextResponse {
  return new NextResponse("No encontrado", { status: 404 });
}

// Rutas internas que un cliente nunca debe pedir directamente (producción y diagnóstico).
const INTERNAS = /^\/(_t|sitio-interno|exp-param-[^/]*|exp-estatica|_exp-f)(\/|$)/;
// Variantes públicas y su destino interno.
const DESTINOS: Record<string, (tenant: string, revision: string) => string> = {
  v1: (t, r) => `/_t/${t}/${r}/v1/`,
  v2: (t, r) => `/_t/${t}/${r}/v2/`,
  v3: (t, r) => `/_t/${t}/${r}/v3/`,
  v4: (t, r) => `/_t/${t}/${r}/v4/`,
  v5: (t, r) => `/_t/${t}/${r}/v5/`,
  v6: () => "/exp-estatica/",
  v7: () => "/exp-estatica/",
  v8: (t, r) => `/sitio-interno/${t}/${r}/`,
};

// Decodifica hasta que el valor deje de cambiar (cubre %73 y doble codificación) y pasa a minúsculas.
function normalizar(ruta: string): string | null {
  let actual = ruta;
  for (let i = 0; i < 4; i++) {
    let siguiente: string;
    try {
      siguiente = decodeURIComponent(actual);
    } catch {
      return null;
    }
    if (siguiente === actual) return actual.toLowerCase();
    actual = siguiente;
  }
  return null;
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Diagnóstico explícito: sin proxy. Sin la variable, el bloqueo siguiente siempre aplica.
  if (process.env.EXP_DIAG_SIN_PROXY === "1") return NextResponse.next();

  const normalizada = normalizar(pathname);
  if (normalizada === null) return noEncontrado();

  if (INTERNAS.test(normalizada)) {
    // Solo la segunda pasada de una reescritura propia, con la marca secreta, entra a una ruta interna.
    if (request.headers.get(CABECERA_MARCA) === MARCA) return NextResponse.next();
    return noEncontrado();
  }

  const host = request.headers.get("host") ?? "";
  const tenant = host.includes("---") ? TENANTS[host.split("---")[0] ?? ""] : undefined;
  if (!tenant) return noEncontrado();

  const coincidencia = /^\/(v[1-8])\/$/.exec(pathname);
  if (!coincidencia) return noEncontrado();
  const variante = coincidencia[1];

  const lectura = await memoria(tenant);
  if (!lectura.revision) return new NextResponse("Sin revisión publicada", { status: 503 });

  const destino = request.nextUrl.clone();
  destino.pathname = DESTINOS[variante](tenant, lectura.revision);
  // La cabecera entrante se sustituye siempre por la marca propia, para la segunda pasada.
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
