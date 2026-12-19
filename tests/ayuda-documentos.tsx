// Ayuda de las pruebas F1 y F2: documentos completos de cada página y vista de un comercio, armados como `app/layout.tsx`
// y `app/[[...ruta]]/page.tsx` (el armazón real depende de Next y de la fuente de datos, que no se cargan en Vitest).
import type { Site } from "@novusitios/esquema";
import { demoSiteB } from "@novusitios/esquema/fixtures";
import {
  BlockRenderer,
  ErrorContent,
  ErrorTextsProvider,
  Footer,
  Header,
  NotFoundContent,
  SearchPage,
  SkipLink,
  SystemView,
  loadPageData,
  nullMediaResolver,
  pageMetadata,
  resolveRenderable,
  settleResolution,
  themeCssVars,
  type CatalogReader,
  type MediaResolver,
  type RenderContext,
} from "@novusitios/render";
import { demoCatalogA, demoCatalogB } from "@novusitios/render/fixtures";
import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export const fileMedia: MediaResolver = {
  resolve: (ref) => ({ src: `/archivos/${ref.slice(-4)}.png`, width: 640, height: 480, alt: "Descripción de la imagen" }),
};

export const catalogOf = (site: Site): CatalogReader => (site === demoSiteB ? demoCatalogB : demoCatalogA);
export const ctxFor = (site: Site, media: MediaResolver = nullMediaResolver): RenderContext => ({ site, media, env: "staging", currentPath: "" });

/** Documento completo como lo arma `app/layout.tsx`: idioma, variables del tema, enlace de salto, cabecera, contenido y pie. */
export function documentOf(site: Site, title: string, ctx: RenderContext, categories: Awaited<ReturnType<CatalogReader["rootCategories"]>>, children: ReactNode): string {
  const html = renderToStaticMarkup(
    <html lang={site.seo.locale} style={themeCssVars(site.theme) as CSSProperties}>
      <body className="flex min-h-screen flex-col">
        {/* React lo lleva a <head>, como hace Next con `generateMetadata`. */}
        <title>{title}</title>
        <SkipLink />
        <Header ctx={ctx} categories={categories} />
        <main id="contenido" className="flex-1">
          <ErrorTextsProvider texts={site.systemPages.error}>{children}</ErrorTextsProvider>
        </main>
        <Footer ctx={ctx} />
      </body>
    </html>,
  );
  return `<!DOCTYPE html>${html}`;
}

export type View = { label: string; html: string };

/** Todas las vistas de un comercio: sus páginas de contenido, las de sistema, «no encontrado» y el error. */
export async function viewsOf(site: Site, media: MediaResolver = nullMediaResolver): Promise<View[]> {
  const catalog = catalogOf(site);
  const ctx = ctxFor(site, media);
  const categories = await catalog.rootCategories();
  const firstCategory = categories[0];
  const firstProduct = (await catalog.productsByCategory(firstCategory?.slug ?? ""))[0];
  if (firstCategory === undefined || firstProduct === undefined) throw new Error("El catálogo de ejemplo no tiene categoría o producto");

  const titleOf = (path: string): string => {
    const requested = resolveRenderable(site, path);
    const meta = pageMetadata(site, requested, "staging");
    const title = meta.title;
    return typeof title === "object" && title !== null && "absolute" in title ? title.absolute : site.seo.defaultTitle;
  };
  const views: View[] = [];

  for (const page of site.pages) {
    const data = await loadPageData(site, { kind: "page", page }, catalog);
    views.push({ label: `página ${page.path}`, html: documentOf(site, titleOf(page.path), { ...ctx, currentPath: page.path }, categories, <BlockRenderer page={page} ctx={{ ...ctx, currentPath: page.path }} data={data} />) });
  }

  const routes = site.routes;
  const systemPaths: [string, string, string | undefined][] = [
    ["tienda", routes.shop, undefined],
    ["categoría", `${routes.productCategoryPrefix}${firstCategory.slug}/`, undefined],
    ["producto", `${routes.productPrefix}${firstProduct.slug}/`, undefined],
    ["búsqueda sin texto", routes.search, undefined],
    ["búsqueda con resultados", routes.search, firstProduct.name.slice(0, 3)],
    ["búsqueda sin resultados", routes.search, "zzzzzz"],
    ["carrito", routes.cart, undefined],
    ["pago", routes.checkout, undefined],
  ];
  for (const [label, path, q] of systemPaths) {
    const requested = resolveRenderable(site, path);
    const data = await loadPageData(site, requested, catalog, q);
    const resolution = settleResolution(requested, data);
    if (resolution.kind !== "system") throw new Error(`${label}: no se resolvió como vista de sistema`);
    const content = data.view.kind === "search" ? <SearchPage ctx={ctx} query={data.view.query} results={data.view.results} /> : <SystemView ctx={ctx} routeKey={resolution.key} data={data} />;
    views.push({ label, html: documentOf(site, titleOf(path), ctx, categories, content) });
  }

  views.push({ label: "no encontrado", html: documentOf(site, site.seo.defaultTitle, ctx, categories, <NotFoundContent ctx={ctx} />) });
  views.push({ label: "error", html: documentOf(site, site.seo.defaultTitle, ctx, categories, <ErrorContent retry={() => undefined} />) });
  return views;
}
