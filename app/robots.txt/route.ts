import { buildRobotsTxt } from "@novusitios/render";
import { headers } from "next/headers";
import { getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

// Sin `cache-control` a mano: el plazo de la CDN lo gobernará `cacheLife` en el bloque 4 (hallazgo 3 del bloque 1).
export async function GET(request: Request) {
  const tenant = await resolveTenantByHost((await headers()).get("host"));
  if (tenant === null) return new Response("No encontrado", { status: 404 });
  const site = await getSite(tenant);
  const origin = new URL(request.url).origin;
  return new Response(buildRobotsTxt(site, origin, tenant.env), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
