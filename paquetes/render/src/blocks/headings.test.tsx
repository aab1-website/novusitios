// @vitest-environment jsdom
import type { Block, Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoCatalogA, demoCatalogB } from "../fixtures/index.ts";
import { emptyCatalog, emptyPageData, loadPageData, type CatalogCategory, type CatalogProduct, type CatalogReader, type PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { nullMediaResolver } from "../media.tsx";
import { resolveRenderable, settleResolution } from "../resolve.ts";
import { SystemView } from "../system/SystemView.tsx";
import { NotFoundContent } from "../system/NotFoundContent.tsx";
import { BlockRenderer } from "./BlockRenderer.tsx";

type Page = Site["pages"][number];

const DATA: PageData = emptyPageData();
const catalogOf = (site: Site) => (site === demoSiteB ? demoCatalogB : demoCatalogA);
const ctxFor = (site: Site): RenderContext => ({ site, media: nullMediaResolver, env: "staging", currentPath: "" });

/** Secuencia de niveles de título (1 a 6) en el orden del documento, leída del HTML con un analizador, no con expresiones. */
function headingLevels(html: string): number[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  return [...doc.body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((el) => Number(el.tagName.slice(1)));
}

const drawPage = (page: Page, site: Site, data: PageData = DATA): string => renderToStaticMarkup(<BlockRenderer page={page} ctx={ctxFor(site)} data={data} />);

/** Afirma: exactamente un h1, es el primer título y ningún salto mayor que 1 hacia abajo. */
function expectValidSequence(levels: number[], label: string): void {
  expect(levels.filter((l) => l === 1), `${label}: un solo h1 (${levels.join(",")})`).toHaveLength(1);
  expect(levels[0], `${label}: el h1 es el primero (${levels.join(",")})`).toBe(1);
  for (let i = 1; i < levels.length; i++) {
    const previous = levels[i - 1] ?? 0;
    expect(levels[i] ?? 0, `${label}: salto de h${previous} a h${levels[i]} (${levels.join(",")})`).toBeLessThanOrEqual(previous + 1);
  }
}

const firstOf = <T extends Block["type"]>(site: Site, type: T): Extract<Block, { type: T }> => {
  for (const page of site.pages) for (const block of page.blocks) if (block.type === type) return block as Extract<Block, { type: T }>;
  throw new Error(`Sin ejemplar de ${type}`);
};

const pageOf = (blocks: Block[]): Page => ({ id: "p", path: "/p/", seo: { index: true }, blocks });

describe("jerarquía de títulos: sin saltos y con un solo h1 al principio", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    it(`todas las páginas de ${name}`, () => {
      for (const page of site.pages) expectValidSequence(headingLevels(drawPage(page, site)), `${name} ${page.path}`);
    });

    it(`todas las páginas de ${name}, con el catálogo ficticio (categorías y destacados incluidos)`, async () => {
      for (const page of site.pages) {
        const data = await loadPageData(site, { kind: "page", page }, catalogOf(site));
        expectValidSequence(headingLevels(drawPage(page, site, data)), `${name} ${page.path}`);
      }
    });
  }

  const cards = { ...firstOf(demoSiteA, "cards"), title: undefined };
  const news = { ...firstOf(demoSiteA, "news"), title: undefined };
  const contact = firstOf(demoSiteA, "contact");
  const contactNoTitle: Block = { ...contact, title: undefined, form: { ...(contact.form ?? { subject: "Asunto", submitLabel: "Enviar" }), title: "Escríbanos" } };
  const text = { ...firstOf(demoSiteA, "text"), title: "Texto con título" };

  const categoriesBlock = firstOf(demoSiteA, "categories");
  const featuredBlock = firstOf(demoSiteA, "featuredProducts");
  const shopCases: [string, Page][] = [
    ["categorías con título como primer bloque", pageOf([categoriesBlock])],
    ["categorías sin título como primer bloque", pageOf([{ ...categoriesBlock, title: undefined }])],
    ["destacados con título como primer bloque", pageOf([featuredBlock])],
    ["destacados sin título como primer bloque", pageOf([{ ...featuredBlock, title: undefined }])],
    ["héroe, categorías y destacados", pageOf([firstOf(demoSiteA, "hero"), categoriesBlock, featuredBlock])],
    ["texto, categorías sin título y destacados sin título", pageOf([{ ...firstOf(demoSiteA, "text"), title: undefined }, { ...categoriesBlock, title: undefined }, { ...featuredBlock, title: undefined }])],
  ];
  for (const [label, page] of shopCases) {
    it(`${label}`, async () => {
      const data = await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA);
      expectValidSequence(headingLevels(drawPage(page, demoSiteA, data)), label);
    });
  }

  const cases: [string, Page, Site][] = [
    ["solo tarjetas sin título", pageOf([cards]), demoSiteA],
    ["noticias sin título", pageOf([news]), demoSiteA],
    ["contacto sin título con form.title", pageOf([contactNoTitle]), demoSiteA],
    ["tarjetas sin título y luego texto con título", pageOf([cards, text]), demoSiteA],
    ["página vacía", pageOf([]), demoSiteA],
    ["primer bloque que devuelve null", pageOf([{ ...firstOf(demoSiteA, "news"), title: "Sin noticias" }, cards]), { ...demoSiteA, news: [] }],
  ];
  for (const [label, page, site] of cases) {
    it(label, () => expectValidSequence(headingLevels(drawPage(page, site)), label));
  }

  describe("subtítulos del texto con formato", () => {
    const body = "## Sub\n\nx";
    const hero = firstOf(demoSiteA, "hero");
    const textBlock = firstOf(demoSiteA, "text");
    const plain: Block = { ...textBlock, id: "t-plain", title: undefined, body };
    const titled: Block = { ...textBlock, id: "t-titled", title: "Título", body };
    const media = { ...firstOf(demoSiteA, "mediaText"), id: "m-1", body };
    const mediaUntitled = { ...media, id: "m-2", title: undefined };
    const faqBlock = { ...firstOf(demoSiteA, "faq"), id: "f-1" };
    const faq: Block = { ...faqBlock, items: faqBlock.items.map((item) => ({ ...item, answer: body })) };
    const faqUntitled: Block = { ...faq, id: "f-2", title: undefined };
    const legalSite: Site = {
      ...demoSiteA,
      legal: { ...demoSiteA.legal, documents: demoSiteA.legal.documents.map((d) => (d.kind === "returns" ? { ...d, body } : d)) },
    };
    const legal: Block = { id: "l-1", type: "legalDocument", document: "returns" };

    const proseCases: [string, Page, Site, string][] = [
      ["(a) texto sin título como primer bloque", pageOf([plain]), demoSiteA, "1,2"],
      ["(b) texto con título como primer bloque", pageOf([titled]), demoSiteA, "1,2"],
      ["(c) héroe y texto sin título", pageOf([hero, plain]), demoSiteA, "1,2"],
      ["(d) héroe y texto con título", pageOf([hero, titled]), demoSiteA, "1,2,3"],
      ["(e) mediaText con título como primer bloque", pageOf([media]), demoSiteA, "1,2"],
      ["(e) mediaText con título tras héroe", pageOf([hero, media]), demoSiteA, "1,2,3"],
      ["(e) mediaText sin título", pageOf([mediaUntitled]), demoSiteA, "1,2"],
      ["(f) documento legal como primer bloque", pageOf([legal]), legalSite, "1,2"],
      ["(f) documento legal tras héroe", pageOf([hero, legal]), legalSite, "1,2,3"],
      ["(f) preguntas frecuentes con título como primer bloque", pageOf([faq]), demoSiteA, "1,2,2"],
      ["(f) preguntas frecuentes con título tras héroe", pageOf([hero, faq]), demoSiteA, "1,2,3,3"],
      ["(f) preguntas frecuentes sin título", pageOf([faqUntitled]), demoSiteA, "1,2,2"],
      ["cuerpo con ## y ###", pageOf([hero, { ...plain, id: "t-ab", body: "## A\n\n### B" }]), demoSiteA, "1,2,3"],
    ];
    // Texto cuyo primer encabezado es de cuarto nivel: el primero sale siempre en la base, sin saltar un nivel.
    const solo = "#### Solo\n\nx";
    const plainSolo: Block = { ...plain, id: "t-solo", body: solo };
    const titledSolo: Block = { ...titled, id: "t-titled-solo", body: solo };
    const mediaSolo = { ...media, id: "m-solo", body: solo };
    const mediaSoloUntitled = { ...mediaUntitled, id: "m-solo-2", body: solo };
    const faqSolo: Block = { ...faqBlock, id: "f-solo", items: faqBlock.items.map((item) => ({ ...item, answer: solo })) };
    const faqSoloUntitled: Block = { ...faqSolo, id: "f-solo-2", title: undefined };
    const legalSoloSite: Site = {
      ...demoSiteA,
      legal: { ...demoSiteA.legal, documents: demoSiteA.legal.documents.map((d) => (d.kind === "returns" ? { ...d, body: solo } : d)) },
    };
    const soloCases: [string, Page, Site, string][] = [
      ["#### Solo: texto sin título como primer bloque", pageOf([plainSolo]), demoSiteA, "1,2"],
      ["#### Solo: texto con título como primer bloque", pageOf([titledSolo]), demoSiteA, "1,2"],
      ["#### Solo: héroe y texto sin título", pageOf([hero, plainSolo]), demoSiteA, "1,2"],
      ["#### Solo: héroe y texto con título", pageOf([hero, titledSolo]), demoSiteA, "1,2,3"],
      ["#### Solo: mediaText con título como primer bloque", pageOf([mediaSolo]), demoSiteA, "1,2"],
      ["#### Solo: mediaText con título tras héroe", pageOf([hero, mediaSolo]), demoSiteA, "1,2,3"],
      ["#### Solo: mediaText sin título", pageOf([mediaSoloUntitled]), demoSiteA, "1,2"],
      ["#### Solo: documento legal como primer bloque", pageOf([legal]), legalSoloSite, "1,2"],
      ["#### Solo: documento legal tras héroe", pageOf([hero, legal]), legalSoloSite, "1,2,3"],
      ["#### Solo: preguntas frecuentes con título como primer bloque", pageOf([faqSolo]), demoSiteA, "1,2,2"],
      ["#### Solo: preguntas frecuentes con título tras héroe", pageOf([hero, faqSolo]), demoSiteA, "1,2,3,3"],
      ["#### Solo: preguntas frecuentes sin título", pageOf([faqSoloUntitled]), demoSiteA, "1,2,2"],
      ["cuerpo con # y luego ####", pageOf([{ ...plain, id: "t-ab2", body: "# A\n\n#### B" }]), demoSiteA, "1,2,3"],
      ["cuerpo con #### repetidos: nunca baja más de un nivel", pageOf([{ ...plain, id: "t-4x", body: "#### A\n\n#### B\n\n# C\n\n#### D" }]), demoSiteA, "1,2,2,2,3"],
      // Hermanos conservan su nivel; el nivel más alto visto hasta ahora fija la base (casos del plan, base 2).
      ["#### A y #### B son hermanos", pageOf([{ ...plain, id: "t-h1", body: "#### A\n\n#### B" }]), demoSiteA, "1,2,2"],
      ["# A, #### B, # C, ### D", pageOf([{ ...plain, id: "t-h2", body: "# A\n\n#### B\n\n# C\n\n### D" }]), demoSiteA, "1,2,3,2,3"],
      ["## A, ### B, ### C", pageOf([{ ...plain, id: "t-h3", body: "## A\n\n### B\n\n### C" }]), demoSiteA, "1,2,3,3"],
      ["### A, ## B, ### C", pageOf([{ ...plain, id: "t-h4", body: "### A\n\n## B\n\n### C" }]), demoSiteA, "1,2,2,3"],
    ];
    for (const [label, page, site, expected] of [...proseCases, ...soloCases]) {
      it(label, () => {
        const levels = headingLevels(drawPage(page, site));
        expectValidSequence(levels, label);
        expect(levels.join(",")).toBe(expected);
      });
    }
  });

  it("el analizador de la prueba detecta un salto h1 a h3", () => {
    expect(() => expectValidSequence(headingLevels("<h1>a</h1><h3>b</h3>"), "x")).toThrow();
    expect(() => expectValidSequence(headingLevels("<h3>b</h3><h1>a</h1>"), "x")).toThrow();
  });
});

/** Catálogo propio de la prueba: una categoría con productos, otra existente sin productos y un producto sin categoría. */
const category = (slug: string): CatalogCategory => ({ slug, name: `Categoría ${slug}`, parentSlug: null, description: null, image: null });
const product = (slug: string, categorySlugs: string[]): CatalogProduct => ({ slug, name: `Producto ${slug}`, sku: slug.toUpperCase(), priceLabel: "Bs 1,00", inStock: true, categorySlugs, images: [] });
const PRODUCTS = [product("uno", ["llena"]), product("dos", ["llena"]), product("tres", ["llena"]), product("huerfano", [])];
const SAMPLE: CatalogReader = {
  rootCategories: async () => [category("llena"), category("vacia")],
  childCategories: async (slug) => (slug === "llena" ? [category("hija")] : []),
  allProducts: async () => PRODUCTS,
  categoryBySlug: async (slug) => (slug === "llena" || slug === "vacia" ? category(slug) : null),
  productsByCategory: async (slug) => PRODUCTS.filter((p) => p.categorySlugs.includes(slug)),
  productBySlug: async (slug) => PRODUCTS.find((p) => p.slug === slug) ?? null,
  productsBySkus: async () => [],
  search: async (q) => PRODUCTS.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())),
};

/** Dibuja la ruta como la página: resolver, cargar, confirmar y dibujar; devuelve los niveles de título y lo que se dibujó. */
async function drawSystem(site: Site, path: string, catalog: CatalogReader, q?: string): Promise<{ levels: number[]; kind: string }> {
  const requested = resolveRenderable(site, path);
  const data = await loadPageData(site, requested, catalog, q);
  const resolution = settleResolution(requested, data);
  const ctx = ctxFor(site);
  if (resolution.kind === "system") return { levels: headingLevels(renderToStaticMarkup(<SystemView ctx={ctx} routeKey={resolution.key} data={data} />)), kind: data.view.kind };
  return { levels: headingLevels(renderToStaticMarkup(<NotFoundContent ctx={ctx} />)), kind: resolution.kind };
}

describe("jerarquía de títulos de las vistas de tienda", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    const routes = site.routes;
    const cases: [string, string, CatalogReader, string | undefined, string][] = [
      ["tienda con catálogo", routes.shop, SAMPLE, undefined, "shop"],
      ["tienda con catálogo vacío", routes.shop, emptyCatalog, undefined, "shop"],
      ["categoría con productos", `${routes.productCategoryPrefix}llena/`, SAMPLE, undefined, "category"],
      ["categoría existente sin productos", `${routes.productCategoryPrefix}vacia/`, SAMPLE, undefined, "category"],
      ["producto con relacionados", `${routes.productPrefix}uno/`, SAMPLE, undefined, "product"],
      ["producto sin categoría", `${routes.productPrefix}huerfano/`, SAMPLE, undefined, "product"],
      ["búsqueda con resultados", routes.search, SAMPLE, "producto", "search"],
      ["búsqueda sin resultados", routes.search, SAMPLE, "zzz", "search"],
      ["búsqueda sin q", routes.search, SAMPLE, undefined, "search"],
      ["carrito", routes.cart, SAMPLE, undefined, "none"],
      ["pago", routes.checkout, SAMPLE, undefined, "none"],
      ["no encontrado", "/no-existe-nada/", SAMPLE, undefined, "notFound"],
      ["producto inexistente (no encontrado)", `${routes.productPrefix}no-existe/`, SAMPLE, undefined, "notFound"],
    ];
    for (const [label, path, catalog, q, kind] of cases) {
      it(`${name}: ${label}`, async () => {
        const drawn = await drawSystem(site, path, catalog, q);
        expect(drawn.kind).toBe(kind);
        expectValidSequence(drawn.levels, `${name} ${label}`);
      });
    }
  }
});
