import { buildSitemapXml, loadSitemapData } from "@novusitios/render";
import { headers } from "next/headers";
import { getCatalogReader, getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

// Sin `cache-control` a mano: el plazo de la CDN lo gobernará `cacheLife` en el bloque 4 (hallazgo 3 del bloque 1).
export async function GET(request: Request) {
  const tenant = await resolveTenantByHost((await headers()).get("host"));
  if (tenant === null) return new Response("No encontrado", { status: 404 });
  const [site, catalog] = await Promise.all([getSite(tenant), getCatalogReader(tenant)]);
  // PLAN: el origen sale de la petición; en el bloque 4 se fija el dominio del comercio (dato del sitio), antes de cualquier producción.
  const origin = new URL(request.url).origin;
  const data = await loadSitemapData(catalog);
  return new Response(buildSitemapXml(site, data, origin), { headers: { "content-type": "application/xml; charset=utf-8" } });
}
