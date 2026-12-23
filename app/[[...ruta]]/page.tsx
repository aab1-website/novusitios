import { BlockRenderer, NotFoundContent, SearchBody, SearchShell, SystemView, loadPageData, normalizeSearchQuery, pageMetadata, pathFromSegments, resolveRenderable, settleResolution } from "@novusitios/render";
import type { RenderContext } from "@novusitios/render";
import type { Metadata } from "next";
import { Suspense, cache } from "react";
import { notFound } from "next/navigation";
import { getCatalogReader, getMediaResolver, getSite } from "@/lib/tenancy/repositorio";
import { currentTenant } from "../comercio-actual";

export const instant = false;

/** Datos del comercio de la petición. */
const loadTenant = cache(async () => {
  const tenant = await currentTenant();
  if (tenant === null) notFound();
  const [site, catalog, media] = await Promise.all([getSite(tenant), getCatalogReader(tenant), getMediaResolver(tenant)]);
  return { site, catalog, media, env: tenant.env };
});

/**
 * Carga los datos de la página una sola vez por petición: `generateMetadata` y `Page` la llaman con la misma ruta (cadena o nulo)
 * y comparten el resultado. `cache` de React vive solo durante la petición y se indexa por argumentos primitivos; no hay
 * estado de módulo ni `'use cache'` (los datos del comercio no se comparten entre peticiones).
 */
const loadRequest = cache(async (path: string | null) => {
  const current = await loadTenant();
  const requested = resolveRenderable(current.site, path);
  const data = await loadPageData(current.site, requested, current.catalog);
  // Un producto o una categoría que el catálogo no tiene se dibujan como «no encontrado».
  return { ...current, data, resolution: settleResolution(requested, data) };
});

async function resolveRequest(params: PageProps<"/[[...ruta]]">["params"]) {
  const { ruta } = await params;
  return loadRequest(pathFromSegments(ruta));
}

/** Resultados de una búsqueda, por texto ya normalizado (cadena): una sola carga por petición. */
const loadSearch = cache(async (query: string) => {
  const { site, catalog } = await loadTenant();
  return loadPageData(site, { kind: "system", key: "search" }, catalog, query);
});

export async function generateMetadata({ params }: PageProps<"/[[...ruta]]">): Promise<Metadata> {
  const { site, env, data, resolution } = await resolveRequest(params);
  return pageMetadata(site, resolution, env, data.view);
}

/** Resultados de la búsqueda: leen `?q=` (texto no confiable, que `loadPageData` normaliza) dentro de `<Suspense>`. */
async function SearchResults({ searchParams, ctx }: { searchParams: PageProps<"/[[...ruta]]">["searchParams"]; ctx: RenderContext }) {
  const { q } = await searchParams;
  const data = await loadSearch(normalizeSearchQuery(q));
  if (data.view.kind !== "search") return null;
  return <SearchBody ctx={ctx} query={data.view.query} results={data.view.results} />;
}

export default async function Page({ params, searchParams }: PageProps<"/[[...ruta]]">) {
  const { site, media, env, data, resolution } = await resolveRequest(params);
  // La dirección de la página de contenido la usan los bloques (por ejemplo, el enlace activo de una barra de enlaces).
  const ctx = { site, media, env, currentPath: resolution.kind === "page" ? resolution.page.path : "" };
  // PLAN: decidido el 2026-12-19, una dirección inexistente responde 200 con `noindex` (lo da `pageMetadata`) y se dibuja
  // aquí, completa y dentro del diseño del sitio, porque `notFound()` en la página deja un cuerpo vacío que solo se pinta en
  // el cliente. Al llegar el `proxy` del bloque 4 se vuelve a `notFound()` con 404 real.
  if (resolution.kind === "notFound") return <NotFoundContent ctx={ctx} />;
  if (resolution.kind === "page") return <BlockRenderer page={resolution.page} ctx={ctx} data={data} />;
  if (resolution.key === "search") {
    return (
      <SearchShell ctx={ctx}>
        <Suspense fallback={null}>
          <SearchResults searchParams={searchParams} ctx={ctx} />
        </Suspense>
      </SearchShell>
    );
  }
  return <SystemView ctx={ctx} routeKey={resolution.key} data={data} />;
}
