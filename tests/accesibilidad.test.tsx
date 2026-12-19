// @vitest-environment jsdom
import type { Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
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
import axe from "axe-core";
import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { beforeEach, describe, expect, it } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// F1: accesibilidad del HTML completo de cada página y vista de los comercios de ejemplo A y B, evaluado con `axe-core` en jsdom.
//
// Reglas que NO se pueden evaluar aquí (jsdom no tiene motor de dibujo: no calcula estilos, tamaños ni posiciones):
//   - `color-contrast` y `color-contrast-enhanced`: se desactivan; el contraste de los pares del tema lo cubre `checkThemeContrast`
//     (paquetes/esquema) y las pruebas del tema.
//   - `landmark-one-main` y `page-has-heading-one` quedan «incompletas» en jsdom (axe no puede decidir su visibilidad sin diseño);
//     se comprueban aquí aparte: exactamente un `main` y exactamente un `h1` por vista.
//   - `label-content-name-mismatch` queda «incompleta» (revisión humana) en el enlace de inicio: su nombre accesible
//     («<marca>, inicio») contiene el texto visible de la marca, como pide el criterio 2.5.3.
//   - `target-size` (WCAG 2.2, fuera de las etiquetas que se ejecutan) y las reglas de reflujo, `scrollable-region-focusable`
//     y otras que axe deja «incompletas» sin tamaños reales: axe no las cuenta como violación; se informan aparte.
// Ninguna otra regla está desactivada: se ejecutan las etiquetas WCAG 2.0 y 2.1 A/AA y las buenas prácticas de axe.

/** Cada corrida de axe sobre un documento completo es lenta: se le da un límite holgado a cada prueba. */
const AXE_TIMEOUT_MS = 30_000;

const AXE_OPTIONS: axe.RunOptions = {
  runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
  rules: { "color-contrast": { enabled: false }, "color-contrast-enhanced": { enabled: false } },
};

const fileMedia: MediaResolver = {
  resolve: (ref) => ({ src: `/archivos/${ref.slice(-4)}.png`, width: 640, height: 480, alt: "Descripción de la imagen" }),
};

const catalogOf = (site: Site): CatalogReader => (site === demoSiteB ? demoCatalogB : demoCatalogA);
const ctxFor = (site: Site, media: MediaResolver = nullMediaResolver): RenderContext => ({ site, media, env: "staging", currentPath: "" });

/** Documento completo como lo arma `app/layout.tsx`: idioma, variables del tema, enlace de salto, cabecera, contenido y pie. */
function documentOf(site: Site, title: string, ctx: RenderContext, categories: Awaited<ReturnType<CatalogReader["rootCategories"]>>, children: ReactNode): string {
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

type View = { label: string; html: string };

/** Todas las vistas de un comercio: sus páginas de contenido, las de sistema, «no encontrado» y el error. */
async function viewsOf(site: Site, media: MediaResolver = nullMediaResolver): Promise<View[]> {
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
  // Una vista de tienda vacía (sin catálogo) también es una página real.
  return views;
}

/** Carga el documento en jsdom y corre axe; devuelve las violaciones como texto legible (vacío si no hay). */
async function violationsOf(html: string): Promise<string[]> {
  document.open();
  document.write(html);
  document.close();
  const result = await axe.run(document, AXE_OPTIONS);
  return result.violations.map((v) => `${v.id} (${v.impact ?? "?"}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
}

beforeEach(() => {
  // axe consulta el lienzo para medir texto; jsdom no lo implementa y escribe un aviso por cada llamada: se responde «sin contexto».
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  document.open();
  document.write("<!DOCTYPE html><html><head><title>x</title></head><body></body></html>");
  document.close();
});

describe("accesibilidad con axe-core (F1)", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    it(
      `${name}: ninguna página ni vista tiene violaciones`,
      async () => {
        const views = await viewsOf(site);
        // 15 páginas como mínimo entre contenido y sistema: la prueba no puede quedar vacía.
        expect(views.length).toBe(site.pages.length + 10);
        const failures: string[] = [];
        for (const view of views) {
          for (const v of await violationsOf(view.html)) failures.push(`${name} ${view.label}: ${v}`);
        }
        expect(failures).toEqual([]);
      },
      AXE_TIMEOUT_MS,
    );
  }

  it(
    "A: con imágenes con archivo (en lugar de marcadores) tampoco hay violaciones",
    async () => {
      const failures: string[] = [];
      for (const view of await viewsOf(demoSiteA, fileMedia)) {
        for (const v of await violationsOf(view.html)) failures.push(`${view.label}: ${v}`);
      }
      expect(failures).toEqual([]);
    },
    AXE_TIMEOUT_MS,
  );

  it(
    "la prueba detecta un defecto sembrado (imagen sin texto alternativo, sin idioma)",
    async () => {
      const bad = '<!DOCTYPE html><html><head><title>x</title></head><body><main><h1>t</h1><img src="/x.png"></main></body></html>';
      const found = await violationsOf(bad);
      expect(found.some((v) => v.startsWith("image-alt"))).toBe(true);
      expect(found.some((v) => v.startsWith("html-has-lang"))).toBe(true);
    },
    AXE_TIMEOUT_MS,
  );
});

describe("accesibilidad: comprobaciones puntuales (F1)", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    it(`${name}: idioma, enlace de salto, botón del menú, íconos e imágenes con nombre`, async () => {
      for (const media of [nullMediaResolver, fileMedia]) {
        for (const view of await viewsOf(site, media)) {
          document.open();
          document.write(view.html);
          document.close();
          const label = `${name} ${view.label}`;
          expect(document.documentElement.getAttribute("lang"), label).toBe("es-BO");
          // Enlace de salto: el primer enlace del cuerpo apunta al contenido principal, que existe y es único.
          expect(document.querySelector("body a")?.getAttribute("href"), label).toBe("#contenido");
          expect(document.querySelectorAll("main#contenido"), label).toHaveLength(1);
          expect(document.querySelectorAll("main"), label).toHaveLength(1);
          expect(document.querySelectorAll("h1"), `${label}: un solo h1`).toHaveLength(1);
          // Ningún identificador se repite en el documento.
          const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
          expect(new Set(ids).size, `${label}: identificadores repetidos`).toBe(ids.length);
          // El botón del menú anuncia su estado y lo que controla.
          const toggle = document.querySelector("header button[aria-controls]");
          expect(toggle?.getAttribute("aria-expanded"), label).toBe("false");
          // Todo svg decorativo está oculto a la tecnología de apoyo, o es una imagen con nombre.
          for (const svg of document.querySelectorAll("svg")) {
            const named = svg.getAttribute("aria-label") !== null || svg.getAttribute("aria-hidden") === "true";
            const insideNamed = svg.closest("[aria-label]") !== null;
            expect(named || insideNamed, `${label}: svg sin nombre ni aria-hidden`).toBe(true);
          }
          // Toda imagen o marcador tiene `alt`, `aria-label` o `aria-hidden`.
          for (const img of document.querySelectorAll("img")) expect(img.hasAttribute("alt"), `${label}: img sin alt`).toBe(true);
          for (const mark of document.querySelectorAll("[data-media-placeholder]")) {
            const ok = mark.getAttribute("aria-hidden") === "true" || (mark.getAttribute("role") === "img" && (mark.getAttribute("aria-label") ?? "") !== "");
            expect(ok, `${label}: marcador sin nombre ni aria-hidden`).toBe(true);
          }
        }
      }
    }, AXE_TIMEOUT_MS);
  }
});

describe("accesibilidad del menú móvil abierto (F1)", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    it(
      `${name}: con el menú abierto no hay violaciones y el botón y el menú son coherentes`,
      async () => {
        const categoriesNow = await catalogOf(site).rootCategories();
        const html = documentOf(site, site.seo.defaultTitle, ctxFor(site), categoriesNow, <h1>Contenido</h1>);
        document.open();
        document.write(html);
        document.close();
        // La cabecera estática se sustituye, en su lugar, por una dibujada en el cliente para poder abrir el menú.
        const host = document.createElement("div");
        document.querySelector("body > header")?.replaceWith(host);
        const root = createRoot(host);
        await act(async () => root.render(<Header ctx={ctxFor(site)} categories={categoriesNow} />));
        const toggle = host.querySelector("button[aria-controls]") as HTMLButtonElement;
        await act(async () => toggle.click());
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
        expect(host.querySelector(`#${toggle.getAttribute("aria-controls") ?? "x"}`)).not.toBeNull();
        const found = (await axe.run(document, AXE_OPTIONS)).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
        await act(async () => root.unmount());
        expect(found).toEqual([]);
      },
      AXE_TIMEOUT_MS,
    );
  }
});
