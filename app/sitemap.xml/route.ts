import { buildSitemapXml, loadSitemapData } from "@novusitios/render";
import { connection } from "next/server";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

// Sin `cache-control` a mano: el plazo de la CDN lo gobernará `cacheLife` en el bloque 4 (hallazgo 3 del bloque 1).
export async function GET(request: Request) {
  await connection();
  const { site, catalog } = await obtenerSitioActual();
  // PLAN: el origen sale de la petición; en el bloque 4 se fija el dominio del comercio (dato del sitio), antes de cualquier producción.
  const origin = new URL(request.url).origin;
  const data = await loadSitemapData(catalog);
  return new Response(buildSitemapXml(site, data, origin), { headers: { "content-type": "application/xml; charset=utf-8" } });
}
