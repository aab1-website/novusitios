import { buildRobotsTxt } from "@novusitios/render";
import { connection } from "next/server";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

// Sin `cache-control` a mano: el plazo de la CDN lo gobernará `cacheLife` en el bloque 4 (hallazgo 3 del bloque 1).
export async function GET(request: Request) {
  await connection();
  const { site, env } = await obtenerSitioActual();
  const origin = new URL(request.url).origin;
  return new Response(buildRobotsTxt(site, origin, env), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
