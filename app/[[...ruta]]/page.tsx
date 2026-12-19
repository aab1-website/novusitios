import { BlockRenderer, NotFoundContent, SearchBody, SearchShell, SystemView, loadPageData, pageMetadata, pathFromSegments, resolveRenderable, settleResolution } from "@novusitios/render";
import type { RenderContext } from "@novusitios/render";
import type { Metadata } from "next";
import { Suspense } from "react";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

export const instant = false;

async function resolveRequest(params: PageProps<"/[[...ruta]]">["params"]) {
  const { ruta } = await params;
  const path = pathFromSegments(ruta);
  const current = await obtenerSitioActual();
  const requested = resolveRenderable(current.site, path);
  const data = await loadPageData(current.site, requested, current.catalog);
  // Un producto o una categoría que el catálogo no tiene se dibujan como «no encontrado».
  return { ...current, data, resolution: settleResolution(requested, data) };
}

export async function generateMetadata({ params }: PageProps<"/[[...ruta]]">): Promise<Metadata> {
  const { site, env, data, resolution } = await resolveRequest(params);
  return pageMetadata(site, resolution, env, data.view);
}

/** Resultados de la búsqueda: leen `?q=` (texto no confiable, que `loadPageData` normaliza) dentro de `<Suspense>`. */
async function SearchResults({ searchParams, ctx }: { searchParams: PageProps<"/[[...ruta]]">["searchParams"]; ctx: RenderContext }) {
  const { q } = await searchParams;
  const { site, catalog } = await obtenerSitioActual();
  const data = await loadPageData(site, { kind: "system", key: "search" }, catalog, q);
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
