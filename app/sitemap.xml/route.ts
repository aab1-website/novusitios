import { buildSitemapXml, loadSitemapData } from "@novusitios/render";
import { headers } from "next/headers";
import { getCatalogReader, getSite, getTenantConfig } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

// El origen sale de la configuración del comercio, nunca de la petición. El contenido depende del `Host`: la caché
// compartida separa por dominio (`Vary: Host`), y el navegador no lo conserva.
export async function GET() {
  const tenant = await resolveTenantByHost((await headers()).get("host"));
  if (tenant === null) return new Response("No encontrado", { status: 404 });
  const [site, config, catalog] = await Promise.all([getSite(tenant), getTenantConfig(tenant), getCatalogReader(tenant)]);
  const data = await loadSitemapData(catalog);
  return new Response(buildSitemapXml(site, data, config.canonicalOrigin), {
    headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=300", vary: "Host" },
  });
}
