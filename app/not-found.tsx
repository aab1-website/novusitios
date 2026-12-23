import { NotFoundContent } from "@novusitios/render";
import { getMediaResolver, getSite } from "@/lib/tenancy/repositorio";
import { currentTenant } from "./comercio-actual";

export default async function NotFound() {
  const tenant = await currentTenant();
  if (tenant === null) return null;
  const [site, media] = await Promise.all([getSite(tenant), getMediaResolver(tenant)]);
  return <NotFoundContent ctx={{ site, media, env: tenant.env, currentPath: "" }} />;
}
