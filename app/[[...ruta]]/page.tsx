import { BlockRenderer, NotFoundContent, SystemPlaceholder, loadPageData, pageMetadata, pathFromSegments, resolveRenderable, systemPageTitle } from "@novusitios/render";
import type { Metadata } from "next";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

export const instant = false;

async function resolveRequest(params: PageProps<"/[[...ruta]]">["params"]) {
  const { ruta } = await params;
  const path = pathFromSegments(ruta);
  const current = await obtenerSitioActual();
  return { ...current, resolution: resolveRenderable(current.site, path) };
}

export async function generateMetadata({ params }: PageProps<"/[[...ruta]]">): Promise<Metadata> {
  const { site, env, resolution } = await resolveRequest(params);
  return pageMetadata(site, resolution, env);
}

export default async function Page({ params }: PageProps<"/[[...ruta]]">) {
  const { site, catalog, media, env, resolution } = await resolveRequest(params);
  // La dirección de la página de contenido la usan los bloques (por ejemplo, el enlace activo de una barra de enlaces).
  const ctx = { site, media, env, currentPath: resolution.kind === "page" ? resolution.page.path : "" };
  // PLAN: decidido el 2026-12-19, una dirección inexistente responde 200 con `noindex` (lo da `pageMetadata`) y se dibuja
  // aquí, completa y dentro del diseño del sitio, porque `notFound()` en la página deja un cuerpo vacío que solo se pinta en
  // el cliente. Al llegar el `proxy` del bloque 4 se vuelve a `notFound()` con 404 real.
  if (resolution.kind === "notFound") return <NotFoundContent ctx={ctx} />;
  const data = await loadPageData(site, resolution, catalog);
  if (resolution.kind === "page") return <BlockRenderer page={resolution.page} ctx={ctx} data={data} />;
  // PLAN: dibujo provisional; el PR E dibuja las vistas de tienda.
  const title = systemPageTitle(ctx, resolution.key);
  if (title === null) return <NotFoundContent ctx={ctx} />; // inalcanzable: `resolveRenderable` ya lo descarta
  return <SystemPlaceholder title={title} routeKey={resolution.key} />;
}
