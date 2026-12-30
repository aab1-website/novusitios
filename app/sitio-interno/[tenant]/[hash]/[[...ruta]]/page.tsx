import { BlockRenderer, SearchBody, SearchShell, SystemView, loadPageData, normalizeSearchQuery, pageMetadata, pathFromSegments, resolveRenderable, settleResolution } from "@novusitios/render";
import type { BlockErrorInfo, RenderContext, RouteResolution } from "@novusitios/render";
import type { Metadata } from "next";
import { cacheLife, cacheTag } from "next/cache";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { ORDER_PATH, SEARCH_HEADER, decodeSearchHeader } from "@/lib/http/direccion";
import { getCatalogReader, getMediaResolver, getRenderFeatures, getSite } from "@/lib/tenancy/repositorio";
import { SAMPLE_PARAMS, isSample, routeTenant } from "./comercio-ruta";

export const instant = false;

type Props = PageProps<"/sitio-interno/[tenant]/[hash]/[[...ruta]]">;

export function generateStaticParams() {
  return [SAMPLE_PARAMS];
}

/**
 * Datos de una página de contenido o de sistema. Recibe solo cadenas: la clave de la caché lleva el comercio, su versión
 * publicada (`hash`) y la dirección (o nulo si sus segmentos no son válidos).
 */
async function loadPage(tenantId: string, hash: string, path: string | null) {
  "use cache";
  cacheLife("sitio");
  cacheTag(`t:${tenantId}:contenido`, `t:${tenantId}:catalogo`);
  const tenant = await routeTenant(tenantId, hash);
  const [site, catalog] = await Promise.all([getSite(tenant), getCatalogReader(tenant)]);
  const found = resolveRenderable(site, path);
  // La confirmación de todo pedido llega por una ruta fija, sin referencia: se dibuja el mismo armazón.
  const requested: RouteResolution = path === ORDER_PATH ? { kind: "system", key: "orderPrefix" } : found;
  const data = await loadPageData(site, requested, catalog);
  // Un producto o una categoría que el catálogo no tiene se resuelven como «no encontrado».
  return { site, env: tenant.env, data, resolution: settleResolution(requested, data) };
}

async function resolveRequest(params: Props["params"]) {
  const { tenant: tenantId, hash, ruta } = await params;
  if (isSample(tenantId, hash)) notFound();
  const tenant = await routeTenant(tenantId, hash);
  // `ORDER_PATH` no cumple la forma de un segmento público, así que se reconoce antes.
  const path = `/${ruta?.join("/")}/` === ORDER_PATH ? ORDER_PATH : pathFromSegments(ruta);
  const page = await loadPage(tenantId, hash, path);
  // Evita guardar el HTML de «no encontrada», cuya ruta fija es común a toda dirección inexistente del comercio. De la
  // dirección del visitante, que Next incluye en los datos de React, se ocupa el `proxy`.
  if (page.resolution.kind === "notFound") await connection();
  return { tenantId, hash, tenant, ...page };
}

/**
 * Resultados de una búsqueda, por texto ya normalizado (cadena): una sola carga por petición. No lleva `'use cache'`: el
 * texto lo elige el visitante y no tiene límite de variantes.
 */
const loadSearch = cache(async (tenantId: string, hash: string, query: string) => {
  const tenant = await routeTenant(tenantId, hash);
  const [site, catalog] = await Promise.all([getSite(tenant), getCatalogReader(tenant)]);
  return loadPageData(site, { kind: "system", key: "search" }, catalog, query);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { site, env, data, resolution } = await resolveRequest(params);
  return pageMetadata(site, resolution, env, data.view);
}

/**
 * Buscador y resultados: leen `?q=` (texto no confiable, que `loadPageData` normaliza). Sin `<Suspense>`: la respuesta
 * espera y el formulario y los resultados llegan en el HTML, sin necesitar JavaScript para mostrarse.
 *
 * El texto llega en una cabecera que pone el `proxy`: con `searchParams` Next lo guardaría en el armazón compartido. Por lo
 * mismo, no se enlaza con `next/link` a una búsqueda con `?q=`; el texto se envía con un formulario GET.
 */
async function SearchResults({ ctx, tenantId, hash }: { ctx: RenderContext; tenantId: string; hash: string }) {
  const q = decodeSearchHeader((await headers()).get(SEARCH_HEADER));
  const data = await loadSearch(tenantId, hash, normalizeSearchQuery(q));
  if (data.view.kind !== "search") return null;
  return <SearchBody ctx={ctx} query={data.view.query} results={data.view.results} />;
}

/** Una línea JSON por bloque que falla, con el comercio; sin el error, su mensaje ni la pila. */
function logBlockError(tenantId: string) {
  return ({ blockId, blockType }: BlockErrorInfo) => console.error(JSON.stringify({ severity: "ERROR", message: "Bloque con error", tenantId, blockId, blockType }));
}

export default async function Page({ params }: Props) {
  const { tenantId, hash, tenant, site, env, data, resolution } = await resolveRequest(params);
  const [media, features] = await Promise.all([getMediaResolver(tenant), getRenderFeatures(tenant)]);
  // La dirección de la página de contenido la usan los bloques (por ejemplo, el enlace activo de una barra de enlaces).
  const ctx = { site, media, env, currentPath: resolution.kind === "page" ? resolution.page.path : "", features };
  // Una dirección inexistente dibuja `not-found.tsx` dentro del armazón del comercio; el estado 404 lo fija el `proxy`, porque
  // tras `connection()` `notFound()` ya no puede cambiarlo. El `proxy` envía todas a una sola ruta por comercio, para no
  // guardar una entrada de caché por dirección inventada. Limitación de Next: el armazón y los textos llegan en los datos de
  // React y se pintan en el navegador; el HTML inicial solo trae el `noindex`.
  if (resolution.kind === "notFound") notFound();
  if (resolution.kind === "page") return <BlockRenderer page={resolution.page} ctx={ctx} data={data} onBlockError={logBlockError(tenantId)} />;
  if (resolution.key === "search") {
    return (
      <SearchShell ctx={ctx}>
        <SearchResults ctx={ctx} tenantId={tenantId} hash={hash} />
      </SearchShell>
    );
  }
  return <SystemView ctx={ctx} routeKey={resolution.key} data={data} />;
}
