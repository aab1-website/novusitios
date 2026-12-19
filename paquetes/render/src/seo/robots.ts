import type { Site } from "@novusitios/esquema";
import type { RenderEnv } from "../context.ts";

/** Fuera de producción se bloquea a todos los rastreadores; en producción, solo lo privado y transaccional. */
export function buildRobotsTxt(site: Site, origin: string, env: RenderEnv): string {
  if (env !== "production") return "User-agent: *\nDisallow: /\n";
  const r = site.routes;
  const lines = ["User-agent: *", "Allow: /", "Disallow: /api/", `Disallow: ${r.cart}`, `Disallow: ${r.checkout}`, `Disallow: ${r.search}`, `Disallow: ${r.orderPrefix}`];
  return `${lines.join("\n")}\n\nSitemap: ${origin}/sitemap.xml\n`;
}
