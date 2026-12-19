import { BlockRenderer, SystemPlaceholder, loadPageData, pageMetadata, pathFromSegments, resolveRoute, systemPageTitle } from "@novusitios/render";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

export const instant = false;

async function resolveRequest(params: PageProps<"/[[...ruta]]">["params"]) {
  const { ruta } = await params;
  const path = pathFromSegments(ruta);
  const current = await obtenerSitioActual();
  return { ...current, resolution: path === null ? ({ kind: "notFound" } as const) : resolveRoute(current.site, path) };
}

export async function generateMetadata({ params }: PageProps<"/[[...ruta]]">): Promise<Metadata> {
  const { site, env, resolution } = await resolveRequest(params);
  return pageMetadata(site, resolution, env);
}

export default async function Page({ params }: PageProps<"/[[...ruta]]">) {
  const { site, catalog, media, env, resolution } = await resolveRequest(params);
  if (resolution.kind === "notFound") notFound();
  const ctx = { site, media, env, currentPath: "" };
  // Se cargan los datos de la página aunque este PR solo dibuje bloques vacíos: fija el contrato con el PR D.
  await loadPageData(site, resolution, catalog);
  if (resolution.kind === "page") return <BlockRenderer blocks={resolution.page.blocks} />;
  // PLAN: dibujo provisional; el PR E dibuja las vistas de tienda.
  const title = systemPageTitle(ctx, resolution.key);
  if (title === null) notFound();
  return <SystemPlaceholder title={title} routeKey={resolution.key} />;
}
