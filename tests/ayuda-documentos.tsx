// Ayuda de las pruebas F1 y F2: documentos completos de cada página y vista de un comercio, armados como el layout y la
// página de `app/sitio-interno/[tenant]/[hash]/[[...ruta]]/` (el armazón real depende de Next y de la fuente de datos, que no se cargan en Vitest).
import type { Site } from "@novusitios/esquema";
import { demoSiteB } from "@novusitios/esquema/fixtures";
import {
  BlockRenderer,
  DocumentShell,
  ErrorContent,
  NotFoundContent,
  SearchPage,
  SystemView,
  loadPageData,
  nullMediaResolver,
  pageMetadata,
  resolveRenderable,
  settleResolution,
  type CatalogCategory,
  type CatalogImage,
  type CatalogProduct,
  type CatalogReader,
  type MediaResolver,
  type RenderContext,
} from "@novusitios/render";
import { demoCatalogA, demoCatalogB } from "@novusitios/render/fixtures";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

export const fileMedia: MediaResolver = {
  resolve: (ref) => ({ src: `/archivos/${ref.slice(-4)}.png`, width: 640, height: 480, alt: "Descripción de la imagen" }),
};

export const catalogOf = (site: Site): CatalogReader => (site === demoSiteB ? demoCatalogB : demoCatalogA);
/** Catálogo de ejemplo con fotos del propio sitio en productos y categorías: así `CatalogMediaImage` dibuja `<img>` y no un marcador. */
export function withCatalogImages(base: CatalogReader): CatalogReader {
  const photo = (slug: string, alt: string): CatalogImage => ({ src: `/archivos/${slug}.png`, alt, width: 640, height: 480 });
  const category = (c: CatalogCategory): CatalogCategory => ({ ...c, image: photo(`categoria-${c.slug}`, `Foto de la categoría ${c.name}`) });
  const product = (p: CatalogProduct): CatalogProduct => ({ ...p, images: [photo(`producto-${p.slug}`, `Foto de ${p.name}`), photo(`producto-${p.slug}-detalle`, `Detalle de ${p.name}`)] });
  return Object.freeze({
    rootCategories: async () => (await base.rootCategories()).map(category),
    childCategories: async (slug: string) => (await base.childCategories(slug)).map(category),
    allProducts: async () => (await base.allProducts()).map(product),
    categoryBySlug: async (slug: string) => {
      const found = await base.categoryBySlug(slug);
      return found === null ? null : category(found);
    },
    productsByCategory: async (slug: string) => (await base.productsByCategory(slug)).map(product),
    productBySlug: async (slug: string) => {
      const found = await base.productBySlug(slug);
      return found === null ? null : product(found);
    },
    productsBySkus: async (skus: readonly string[]) => (await base.productsBySkus(skus)).map(product),
    search: async (q: string) => (await base.search(q)).map(product),
  });
}

export const ctxFor = (site: Site, media: MediaResolver = nullMediaResolver): RenderContext => ({ site, media, env: "staging", currentPath: "" });

/** Documento completo como el de la aplicación: `DocumentShell` dibuja el mismo armazón (`ThemeStyle` y `SiteFrame`), con el título que Next llevaría a `<head>`. */
export function documentOf(site: Site, title: string, ctx: RenderContext, categories: Awaited<ReturnType<CatalogReader["rootCategories"]>>, children: ReactNode): string {
  const html = renderToStaticMarkup(
    <DocumentShell ctx={ctx} categories={categories}>
      {/* React lo lleva a <head>, como hace Next con `generateMetadata`. */}
      <title>{title}</title>
      {children}
    </DocumentShell>,
  );
  return `<!DOCTYPE html>${html}`;
}

export type View = { label: string; html: string };

/** Todas las vistas de un comercio: sus páginas de contenido, las de sistema, «no encontrado» y el error. */
export async function viewsOf(site: Site, media: MediaResolver = nullMediaResolver, catalog: CatalogReader = catalogOf(site)): Promise<View[]> {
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
    // Como la página de la ruta interna: el contenido conoce la dirección de su página; la cabecera (layout) usa "".
    views.push({ label: `página ${page.path}`, html: documentOf(site, titleOf(page.path), ctx, categories, <BlockRenderer page={page} ctx={{ ...ctx, currentPath: page.path }} data={data} />) });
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
