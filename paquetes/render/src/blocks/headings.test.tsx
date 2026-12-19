// @vitest-environment jsdom
import type { Block, Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { nullMediaResolver } from "../media.tsx";
import { BlockRenderer } from "./BlockRenderer.tsx";

type Page = Site["pages"][number];

const DATA: PageData = { rootCategories: [] };
const ctxFor = (site: Site): RenderContext => ({ site, media: nullMediaResolver, env: "staging", currentPath: "" });

/** Secuencia de niveles de título (1 a 6) en el orden del documento, leída del HTML con un analizador, no con expresiones. */
function headingLevels(html: string): number[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  return [...doc.body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((el) => Number(el.tagName.slice(1)));
}

const drawPage = (page: Page, site: Site): string => renderToStaticMarkup(<BlockRenderer page={page} ctx={ctxFor(site)} data={DATA} />);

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
  }

  const cards = { ...firstOf(demoSiteA, "cards"), title: undefined };
  const news = { ...firstOf(demoSiteA, "news"), title: undefined };
  const contact = firstOf(demoSiteA, "contact");
  const contactNoTitle: Block = { ...contact, title: undefined, form: { ...(contact.form ?? { subject: "Asunto", submitLabel: "Enviar" }), title: "Escríbanos" } };
  const text = { ...firstOf(demoSiteA, "text"), title: "Texto con título" };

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

  it("el analizador de la prueba detecta un salto h1 a h3", () => {
    expect(() => expectValidSequence(headingLevels("<h1>a</h1><h3>b</h3>"), "x")).toThrow();
    expect(() => expectValidSequence(headingLevels("<h3>b</h3><h1>a</h1>"), "x")).toThrow();
  });
});
