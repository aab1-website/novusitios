import { NotFoundTextsProvider, SiteFrame, ThemeStyle, pathFromSegments, systemHref } from "@novusitios/render";
import type { Viewport } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { getCatalogReader, getMediaResolver, getSite } from "@/lib/tenancy/repositorio";
import { isSample, routeTenant } from "./comercio-ruta";
import { NavigationFocus } from "./foco-navegacion";

export const instant = false;

type Props = LayoutProps<"/sitio-interno/[tenant]/[hash]/[[...ruta]]">;

/**
 * Datos del armazón. La clave y las etiquetas de la caché llevan siempre el comercio: la versión publicada (`hash`) no lo
 * sustituye, porque el aislamiento no depende de que dos comercios tengan versiones distintas.
 */
async function loadFrame(tenantId: string, hash: string) {
  "use cache";
  cacheLife("sitio");
  cacheTag(`t:${tenantId}:contenido`, `t:${tenantId}:catalogo`);
  const tenant = await routeTenant(tenantId, hash);
  const [site, catalog] = await Promise.all([getSite(tenant), getCatalogReader(tenant)]);
  return { site, env: tenant.env, categories: await catalog.rootCategories() };
}

export async function generateViewport({ params }: Props): Promise<Viewport> {
  const { tenant, hash } = await params;
  if (isSample(tenant, hash)) return {};
  await routeTenant(tenant, hash);
  const { site } = await loadFrame(tenant, hash);
  return { themeColor: site.theme.colors.primary };
}

export default async function TenantLayout({ children, params }: Props) {
  const { tenant: tenantId, hash, ruta } = await params;
  // El ejemplar de compilación no dibuja armazón: la página responde «no encontrado».
  if (isSample(tenantId, hash)) return children;
  const media = await getMediaResolver(await routeTenant(tenantId, hash));
  const { site, env, categories } = await loadFrame(tenantId, hash);
  const { notFound: texts, shop } = site.systemPages;
  // Una dirección con segmentos no válidos no marca ningún enlace.
  const ctx = { site, media, env, currentPath: pathFromSegments(ruta) ?? "" };
  return (
    <NotFoundTextsProvider texts={{ eyebrow: texts.eyebrow, title: texts.title, body: texts.body, shopTitle: shop.title, shopHref: systemHref(site.routes, "shop") }}>
      <ThemeStyle theme={site.theme} />
      <SiteFrame ctx={ctx} categories={categories}>
        {children}
      </SiteFrame>
      <NavigationFocus />
    </NotFoundTextsProvider>
  );
}
