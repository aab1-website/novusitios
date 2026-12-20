import { BLOCK_TYPES, markdownLinkTargets, type Block, type BlockType, type Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB, fakeMediaRef } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demoCatalogA } from "../fixtures/index.ts";
import { emptyCatalog, emptyPageData, loadPageData, type PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { linkHref, systemHref } from "../links.ts";
import { nullMediaResolver, type MediaResolver } from "../media.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { BLOCK_COMPONENTS, BlockRenderer } from "./BlockRenderer.tsx";

type Page = Site["pages"][number];

// Datos de la página de A que tiene los bloques de tienda, con el catálogo ficticio (así los 17 tipos se dibujan).
const PAGE_WITH_FEATURED = demoSiteA.pages.find((p) => p.blocks.some((b) => b.type === "featuredProducts"))!;
const DATA: PageData = await loadPageData(demoSiteA, { kind: "page", page: PAGE_WITH_FEATURED }, demoCatalogA);
const ctxFor = (site: Site, media: MediaResolver = nullMediaResolver, currentPath = ""): RenderContext => ({ site, media, env: "staging", currentPath });
const fileMedia: MediaResolver = { resolve: (ref) => ({ src: `/archivos/${ref.slice(-4)}.png`, width: 200, height: 100, alt: "" }) };

const pageOf = (blocks: Block[], seoTitle?: string): Page => ({ id: "p", path: "/p/", seo: seoTitle === undefined ? { index: true } : { title: seoTitle, index: true }, blocks });
const draw = (blocks: Block[], ctx: RenderContext, seoTitle?: string): string => renderToStaticMarkup(<BlockRenderer page={pageOf(blocks, seoTitle)} ctx={ctx} data={DATA} />);
const count = (html: string, re: RegExp): number => (html.match(re) ?? []).length;
const h1Count = (html: string): number => count(html, /<h1[\s>]/g);
const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
/** Fuera de Next (sin `trailingSlash`) `next/link` quita la barra final: se normaliza para comparar. */
const normalize = (href: string): string => {
  if (!href.startsWith("/")) return href;
  const [path = "", anchor] = href.split("#");
  const withSlash = path.endsWith("/") ? path : `${path}/`;
  return anchor === undefined ? withSlash : `${withSlash}#${anchor}`;
};
const hrefsOf = (html: string): string[] => [...html.matchAll(/href="([^"]*)"/g)].map((m) => normalize((m[1] ?? "").replace(/&amp;/g, "&")));

/** Primer ejemplar de cada tipo de bloque en las páginas de A. */
const EXAMPLES = new Map<BlockType, Block>();
for (const page of demoSiteA.pages) for (const block of page.blocks) if (!EXAMPLES.has(block.type)) EXAMPLES.set(block.type, block);
const example = <K extends BlockType>(type: K): Extract<Block, { type: K }> => {
  const found = EXAMPLES.get(type);
  if (found === undefined) throw new Error(`Sin ejemplar de ${type}`);
  return found as Extract<Block, { type: K }>;
};

/** Textos del dato que deben aparecer al dibujar el bloque. */
function keyTexts(block: Block, site: Site): string[] {
  switch (block.type) {
    case "hero":
      return [block.title, block.subtitle, block.action?.label].filter((t): t is string => t !== undefined);
    case "carousel":
      return [block.title, block.action?.label, ...block.slides.map((s) => s.caption)].filter((t): t is string => t !== undefined);
    case "mediaText":
      return [block.title, block.action?.label].filter((t): t is string => t !== undefined);
    case "band":
      return [block.title, block.subtitle].filter((t): t is string => t !== undefined);
    case "text":
    case "gallery":
    case "news":
    case "locations":
      return block.title === undefined ? [] : [block.title];
    case "cards":
      return [block.title, ...block.items.flatMap((i) => [i.title, i.summary])].filter((t): t is string => t !== undefined);
    case "list":
      return [block.title, block.subtitle, ...block.items.flatMap((i) => [i.title, i.text])].filter((t): t is string => t !== undefined);
    case "linkBar":
      return [block.label, ...block.items.map((i) => i.label)];
    case "contact":
      return [
        block.title,
        block.form?.title,
        block.form?.submitLabel,
        ...block.phoneIds.flatMap((id) => site.contact.phones.filter((p) => p.id === id).map((p) => p.display)),
        ...block.emailIds.flatMap((id) => site.contact.emails.filter((e) => e.id === id).map((e) => e.label ?? e.address)),
        ...block.locationIds.flatMap((id) => site.locations.filter((l) => l.id === id).map((l) => l.name)),
      ].filter((t): t is string => t !== undefined);
    case "legalDocument":
      return site.legal.documents.filter((d) => d.kind === block.document).map((d) => d.title);
    case "faq":
      return [block.title, ...block.items.map((i) => i.question)].filter((t): t is string => t !== undefined);
    case "categories":
      return DATA.rootCategories.map((c) => c.name);
    case "featuredProducts":
      return (DATA.featured.get(block.id) ?? []).flatMap((p) => [p.name, p.priceLabel]);
    case "image":
      return [];
    default:
      return [];
  }
}

/** Destinos que el bloque puede producir: salen de `linkHref` o de los enlaces con formato del propio texto. */
function expectedHrefs(block: Block, site: Site): string[] {
  const of = (link: Parameters<typeof linkHref>[0]): string => normalize(linkHref(link).href);
  const locationPhones = (ids: readonly string[]): string[] =>
    ids.flatMap((id) => site.locations.filter((l) => l.id === id)).flatMap((l) => l.phoneIds.flatMap((id) => site.contact.phones.filter((p) => p.id === id).map((p) => of({ type: "phone", number: p.number }))));
  switch (block.type) {
    case "hero":
      return block.action === undefined ? [] : [of(block.action.link)];
    case "carousel":
      return block.action === undefined ? [] : [of(block.action.link)];
    case "mediaText":
      return [...(block.action === undefined ? [] : [of(block.action.link)]), ...markdownLinkTargets(block.body).map(normalize)];
    case "text":
      return markdownLinkTargets(block.body).map(normalize);
    case "cards":
    case "linkBar":
      return block.items.map((i) => of(i.link));
    case "news": {
      const sorted = [...site.news].sort((a, b) => (a.date < b.date ? 1 : -1));
      return (block.limit === undefined ? sorted : sorted.slice(0, block.limit)).map((n) => of(n.link));
    }
    case "contact":
      return [
        ...markdownLinkTargets(block.body ?? "").map(normalize),
        ...block.phoneIds.flatMap((id) => site.contact.phones.filter((p) => p.id === id).map((p) => of({ type: "phone", number: p.number }))),
        ...block.emailIds.flatMap((id) => site.contact.emails.filter((e) => e.id === id).map((e) => of({ type: "email", address: e.address }))),
        ...locationPhones(block.locationIds),
      ];
    case "locations":
      return locationPhones(site.locations.map((l) => l.id));
    case "faq":
      return block.items.flatMap((i) => markdownLinkTargets(i.answer).map(normalize));
    case "categories":
      return DATA.rootCategories.map((c) => normalize(systemHref(site.routes, "productCategoryPrefix", c.slug)));
    case "featuredProducts":
      return (DATA.featured.get(block.id) ?? []).map((p) => normalize(systemHref(site.routes, "productPrefix", p.slug)));
    case "legalDocument":
      return site.legal.documents.filter((d) => d.kind === block.document).flatMap((d) => markdownLinkTargets(d.body).map(normalize));
    default:
      return [];
  }
}

describe("D1: cada tipo de bloque en el contexto de A y de B", () => {
  it("hay un ejemplar de cada uno de los 17 tipos", () => {
    expect([...EXAMPLES.keys()].sort()).toEqual([...BLOCK_TYPES].sort());
  });

  // Dependen de los datos del sitio (noticias, documentos, ubicaciones): en B pueden no dibujar nada.
  const SITE_DEPENDENT = new Set<BlockType>(["news", "legalDocument", "locations"]);

  for (const type of BLOCK_TYPES) {
    it(`${type}: no lanza, lleva su data-block, sus textos y solo destinos conocidos`, () => {
      const block = example(type);
      const htmlA = draw([block], ctxFor(demoSiteA));
      expect(htmlA).toContain(`data-block="${type}"`);
      for (const text of keyTexts(block, demoSiteA)) expect(htmlA).toContain(esc(text));
      const expectedA = new Set(expectedHrefs(block, demoSiteA));
      const hrefsA = new Set(hrefsOf(htmlA));
      for (const href of hrefsA) expect(expectedA, `href inesperado ${href}`).toContain(href);
      // Salvo el documento legal (el aviso de plazo pendiente reemplaza el párrafo), todo destino esperado aparece.
      if (type !== "legalDocument") for (const href of expectedA) expect(hrefsA, `falta ${href}`).toContain(href);

      const htmlB = draw([block], ctxFor(demoSiteB));
      if (!SITE_DEPENDENT.has(type)) expect(htmlB).toContain(`data-block="${type}"`);
      const expectedB = new Set(expectedHrefs(block, demoSiteB));
      for (const href of hrefsOf(htmlB)) expect(expectedB, `href inesperado en B ${href}`).toContain(href);
    });
  }

  it("los destinos del carrusel, las tarjetas y las noticias son los de `linkHref`", () => {
    const html = draw([example("cards"), example("news"), example("carousel")], ctxFor(demoSiteA));
    expect(hrefsOf(html)).toEqual(expect.arrayContaining(["/product/chal-demo/", "/noticias/", "/nosotros/", "/tienda/"]));
  });
});

describe("D1: casos límite", () => {
  it("carousel con una diapositiva no muestra botones; con varias, sí", () => {
    const carousel = example("carousel");
    const one = draw([{ ...carousel, slides: carousel.slides.slice(0, 1) }], ctxFor(demoSiteA));
    expect(one).not.toContain("<button");
    const many = draw([carousel], ctxFor(demoSiteA));
    // Flechas anterior y siguiente, un punto por diapositiva y el botón de pausa.
    expect(count(many, /<button/g)).toBe(3 + carousel.slides.length);
    expect(many).toContain("Pausar el avance automático");
    expect(many).toContain('aria-roledescription="carrusel"');
  });

  it("news respeta `limit`, ordena de la más reciente a la más antigua y con `news: []` no dibuja nada", () => {
    const news = example("news");
    const limited = draw([{ ...news, limit: 1 }], ctxFor(demoSiteA));
    expect(count(limited, /<article/g)).toBe(1);
    expect(limited).toContain("Taller abierto"); // 2026-04-02 es posterior a 2026-03-10
    expect(limited).not.toContain("Nueva colección de ejemplo");
    const all = draw([news], ctxFor(demoSiteA));
    expect(all.indexOf("Taller abierto")).toBeLessThan(all.indexOf("Nueva colección de ejemplo"));
    expect(all).toContain('dateTime="2026-04-02"');
    expect(all).toContain("2 de abril de 2026");
    const none = draw([news], ctxFor({ ...demoSiteA, news: [] }));
    expect(none).not.toContain('data-block="news"');
  });

  it("contact omite un identificador inexistente", () => {
    const contact = example("contact");
    const html = draw([{ ...contact, phoneIds: ["phone-1", "no-existe"], emailIds: ["no-existe"], locationIds: ["no-existe"] }], ctxFor(demoSiteA));
    expect(html).toContain("+591 70000001");
    expect(html).not.toContain("hola@demo-a.example");
    expect(html).not.toContain("Tienda central");
    expect(hrefsOf(html).sort()).toEqual(["/contacto/", "tel:+59170000001"]);
  });

  it("contact: el formulario solo se dibuja, sin envío", () => {
    const html = draw([{ ...example("contact"), form: { title: "Formulario", subject: "Asunto", submitLabel: "Enviar" } }], ctxFor(demoSiteA));
    expect(html).toContain("<form");
    expect(html).not.toMatch(/<form[^>]*\saction=/);
    expect(html).not.toContain("onsubmit");
    expect(html).toMatch(/<button[^>]*type="button"[^>]*disabled/);
    expect(html).toContain("El envío de mensajes aún no está disponible");
    // El asunto del dato no se vuelca en ningún campo oculto.
    expect(html).not.toContain("Asunto");
  });

  it("contact sin formulario no dibuja `<form`", () => {
    expect(draw([{ ...example("contact"), form: undefined }], ctxFor(demoSiteA))).not.toContain("<form");
  });

  it("legalDocument sin el documento pedido no dibuja nada", () => {
    const html = draw([example("legalDocument")], ctxFor({ ...demoSiteA, legal: { ...demoSiteA.legal, documents: [] } }));
    expect(html).not.toContain('data-block="legalDocument"');
  });

  it("legalDocument con plazo pendiente muestra el aviso del comercio y con número, el plazo", () => {
    const pending = draw([example("legalDocument")], ctxFor(demoSiteA));
    expect(pending).toContain("El plazo de devolución se informará pronto.");
    expect(pending).not.toContain("{{returnWindow}}");
    const withNumber = draw([example("legalDocument")], ctxFor({ ...demoSiteA, legal: { ...demoSiteA.legal, returnWindow: 15 } }));
    expect(withNumber).toContain("dentro de 15 días");
  });

  it("gallery con 24 imágenes dibuja 24 marcadores", () => {
    const gallery = example("gallery");
    const images = Array.from({ length: 24 }, (_, i) => ({ media: fakeMediaRef(500 + i), alt: `Imagen ${i}` }));
    const html = draw([{ ...gallery, images }], ctxFor(demoSiteA));
    expect(count(html, /data-media-placeholder/g)).toBe(24);
  });

  it("faq con 20 ítems dibuja 20 `details`", () => {
    const faq = example("faq");
    const items = Array.from({ length: 20 }, (_, i) => ({ id: `q-${i}`, question: `Pregunta ${i}`, answer: `Respuesta **${i}**` }));
    const html = draw([{ ...faq, items }], ctxFor(demoSiteA));
    expect(count(html, /<details/g)).toBe(20);
    expect(count(html, /<summary/g)).toBe(20);
    expect(html).toContain("<strong>19</strong>");
  });

  it("image `full` no usa el contenedor y `container` sí", () => {
    const image = example("image");
    expect(draw([{ ...image, width: "full" }], ctxFor(demoSiteA))).not.toContain("contenedor");
    expect(draw([{ ...image, width: "container" }], ctxFor(demoSiteA))).toContain("contenedor");
  });

  it("mediaText con la imagen a la derecha pone el texto primero en el documento", () => {
    const mediaText = example("mediaText");
    const left = draw([{ ...mediaText, imageSide: "left" }], ctxFor(demoSiteA));
    const right = draw([{ ...mediaText, imageSide: "right" }], ctxFor(demoSiteA));
    expect(left.indexOf("data-media-placeholder")).toBeLessThan(left.indexOf("Quiénes somos"));
    expect(right.indexOf("Quiénes somos")).toBeLessThan(right.indexOf("data-media-placeholder"));
  });

  it("mediaText: en una columna la imagen va arriba, el texto a la derecha se centra y la imagen 1:1 tiene tope", () => {
    const mediaText = example("mediaText");
    const right = draw([{ ...mediaText, imageSide: "right", textAlign: "right", imageAspect: "1:1" }], ctxFor(demoSiteA));
    expect(right).toContain("order-first md:order-none");
    expect(right).toContain("text-center md:text-right");
    expect(right).toContain("max-w-imagen-cuadrada");
    const left = draw([{ ...mediaText, imageSide: "left", textAlign: "left", imageAspect: "4:3" }], ctxFor(demoSiteA));
    expect(left).not.toContain("order-first");
    expect(left).not.toContain("max-w-imagen-cuadrada");
  });

  it("contact: el nombre de la ubicación se omite si repite el de la marca y los horarios llevan su rótulo", () => {
    const contact = example("contact");
    const own = { ...demoSiteA, locations: demoSiteA.locations.map((l) => ({ ...l, name: demoSiteA.brand.name })) };
    const withBrandName = draw([{ ...contact, locationIds: ["loc-1"] }], ctxFor(own));
    expect(withBrandName).not.toContain(`font-semibold">${demoSiteA.brand.name}`);
    expect(withBrandName).toContain(PLATFORM_TEXTS.hoursLabel);
    const other = draw([{ ...contact, locationIds: ["loc-1"] }], ctxFor(demoSiteA));
    expect(other).toContain('font-semibold">Tienda central');
  });

  it("contact: con dos o más ubicaciones cada grupo lleva su nombre, aunque repita el de la marca, y sus horarios", () => {
    const contact = example("contact");
    const brand = demoSiteA.brand.name;
    const site: Site = {
      ...demoSiteA,
      locations: [
        { id: "loc-1", name: brand, address: "Calle Uno 1", hours: ["Lun a Vie 9:00"], phoneIds: ["phone-2"] },
        { id: "loc-2", name: "Sucursal Dos", address: "Calle Dos 2", hours: ["Sáb 10:00"], phoneIds: [] },
      ],
    };
    const html = draw([{ ...contact, locationIds: ["loc-1", "loc-2"], phoneIds: [], emailIds: [] }], ctxFor(site));
    const groups = [...html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]!);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toContain(`font-semibold">${brand}`);
    expect(groups[0]).toContain("Calle Uno 1");
    expect(groups[0]).toContain("Lun a Vie 9:00");
    expect(groups[0]).toContain('href="tel:+59122000001"');
    expect(groups[0]).not.toContain("Sáb 10:00");
    expect(groups[1]).toContain('font-semibold">Sucursal Dos');
    expect(groups[1]).toContain("Sáb 10:00");
  });

  it("contact: una ubicación única que solo tiene teléfonos y repite el nombre de la marca conserva sus teléfonos", () => {
    const site: Site = { ...demoSiteA, locations: [{ id: "loc-1", name: demoSiteA.brand.name, hours: [], phoneIds: ["phone-1", "phone-2"] }] };
    const html = draw([{ ...example("contact"), locationIds: ["loc-1"], phoneIds: [], emailIds: [] }], ctxFor(site));
    expect(html).toContain('href="tel:+59170000001"');
    expect(html).toContain('href="tel:+59122000001"');
    expect(html).not.toContain(`font-semibold">${demoSiteA.brand.name}`);
    expect(html).not.toContain("<p><br/>");
  });

  it("contact: nunca deja un `<li>` vacío en el sitio A", () => {
    for (const page of demoSiteA.pages) {
      const html = draw(page.blocks, ctxFor(demoSiteA));
      expect(html).not.toMatch(/<li[^>]*>\s*(?:<div[^>]*>\s*<\/div>)?\s*<\/li>/);
    }
    const contact = draw([{ ...example("contact"), locationIds: ["loc-1", "loc-2", "no-existe"] }], ctxFor(demoSiteA));
    expect(contact).not.toMatch(/<li[^>]*>\s*(?:<div[^>]*>\s*<\/div>)?\s*<\/li>/);
  });

  it("showBrandLogo muestra el nombre sin archivo y el logotipo con archivo", () => {
    const text = { ...example("text"), showBrandLogo: true };
    expect(draw([text], ctxFor(demoSiteA))).toContain(demoSiteA.brand.name);
    const withFile = draw([text], ctxFor(demoSiteA, fileMedia));
    expect(withFile).toContain("<img");
    expect(withFile).toContain(`alt="${demoSiteA.brand.name}"`);
  });

  it("linkBar marca como activo solo el enlace interno sin ancla de la página actual", () => {
    const bar = example("linkBar");
    expect(draw([bar], ctxFor(demoSiteA, nullMediaResolver, "/materiales/lana/"))).toContain('aria-current="page"');
    expect(draw([bar], ctxFor(demoSiteA, nullMediaResolver, "/otra/"))).not.toContain("aria-current");
    expect(draw([bar], ctxFor(demoSiteA, nullMediaResolver, ""))).not.toContain("aria-current");
  });

  it("locations sin ubicaciones no dibuja nada, y el aviso sin dirección se muestra", () => {
    expect(draw([example("locations")], ctxFor({ ...demoSiteA, locations: [] }))).not.toContain('data-block="locations"');
    expect(draw([example("locations")], ctxFor(demoSiteA))).toContain("Muy pronto");
  });
});

describe("teléfonos de una ubicación", () => {
  it("locations y contact dibujan los teléfonos de `phoneIds` como enlaces tel:", () => {
    const locations = draw([example("locations")], ctxFor(demoSiteA));
    expect(locations).toContain('href="tel:+59122000001"');
    expect(locations).toContain("+591 2 2000001");
    const contact = draw([{ ...example("contact"), locationIds: ["loc-1", "loc-2"] }], ctxFor(demoSiteA));
    expect(contact).toContain('href="tel:+59122000001"');
  });

  it("un identificador de teléfono inexistente se omite y una ubicación sin teléfonos no dibuja `tel:`", () => {
    const site: Site = { ...demoSiteA, locations: [{ id: "loc-x", name: "Sucursal X", hours: [], phoneIds: ["no-existe"] }] };
    const html = draw([example("locations")], ctxFor(site));
    expect(html).toContain("Sucursal X");
    expect(html).not.toContain("tel:");
  });

  it("varios teléfonos se separan con un punto medio y en el orden del dato", () => {
    const site: Site = { ...demoSiteA, locations: [{ id: "loc-x", name: "Sucursal X", hours: [], phoneIds: ["phone-2", "phone-1"] }] };
    const html = draw([example("locations")], ctxFor(site));
    expect(html.indexOf("tel:+59122000001")).toBeLessThan(html.indexOf("tel:+59170000001"));
    expect(html).toContain(" · ");
  });
});

describe("imágenes y seguridad del dibujo", () => {
  it("con archivos, todo `src` sale del resolutor", () => {
    for (const site of [demoSiteA, demoSiteB]) {
      for (const page of site.pages) {
        const html = draw(page.blocks, ctxFor(site, fileMedia));
        for (const m of html.matchAll(/\ssrc="([^"]*)"/g)) expect(m[1]).toMatch(/^\/archivos\/[0-9a-f]{4}\.png$/);
        expect(html).not.toMatch(/\ssrcSet=/i);
      }
    }
  });

  it("ninguna página de A ni de B lleva `style`, `<script`, `javascript:` ni manejadores de eventos", () => {
    for (const site of [demoSiteA, demoSiteB]) {
      for (const page of site.pages) {
        const html = draw(page.blocks, ctxFor(site));
        expect(html).not.toMatch(/\sstyle=/);
        expect(html).not.toContain("<script");
        expect(html).not.toContain("javascript:");
        expect(html).not.toMatch(/\son[a-z]+=/);
      }
    }
  });

  it("el texto de un dato con etiquetas sale escapado", () => {
    const hero = { ...example("hero"), title: "<script>alert(1)</script>" };
    const html = draw([hero], ctxFor(demoSiteA));
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
  });

  it("los enlaces con formato peligrosos dentro de un bloque de texto no producen enlace", () => {
    const text = { ...example("text"), body: "[a](javascript:alert(1)) y [b](//malo.example/) y ![c](/x/)" };
    const html = draw([text], ctxFor(demoSiteA));
    expect(html).not.toContain("<a");
    expect(html).not.toContain("<img");
  });

  it("todo texto con formato pasa por `RichText` (clase `prosa`)", () => {
    // El texto centrado lleva además `prosa-tight` (párrafos más juntos): la clase `prosa` sigue siendo la primera.
    expect(draw([example("text")], ctxFor(demoSiteA))).toMatch(/class="prosa( prosa-tight)?"/);
    expect(draw([example("faq")], ctxFor(demoSiteA))).toContain('class="prosa"');
  });
});

describe("D2: cobertura de los 17 tipos", () => {
  it("el conjunto de data-block de las páginas de A es BLOCK_TYPES y la tabla de componentes también", () => {
    const seen = new Set<string>();
    for (const page of demoSiteA.pages) {
      for (const m of draw(page.blocks, ctxFor(demoSiteA)).matchAll(/data-block="([^"]+)"/g)) seen.add(m[1] ?? "");
    }
    expect([...seen].sort()).toEqual([...BLOCK_TYPES].sort());
    expect(Object.keys(BLOCK_COMPONENTS).sort()).toEqual([...BLOCK_TYPES].sort());
  });

  it("la tabla de componentes está congelada", () => {
    expect(Object.isFrozen(BLOCK_COMPONENTS)).toBe(true);
  });

  it("un tipo desconocido se omite sin romper la página", () => {
    const unknown = { id: "raro", type: "no-existe", title: "Texto raro" } as unknown as Block;
    const html = draw([unknown, example("text")], ctxFor(demoSiteA));
    expect(html).toContain('data-block="text"');
    expect(html).not.toContain("no-existe");
    expect(html).not.toContain("Texto raro");
    expect(draw([unknown], ctxFor(demoSiteA))).not.toContain("data-block");
  });

  it("categories y featuredProducts se omiten con un catálogo vacío y se dibujan con el ficticio (E1)", () => {
    const empty = renderToStaticMarkup(<BlockRenderer page={pageOf([example("categories"), example("featuredProducts"), example("text")])} ctx={ctxFor(demoSiteA)} data={emptyPageData()} />);
    expect(empty).not.toContain('data-block="categories"');
    expect(empty).not.toContain('data-block="featuredProducts"');
    expect(empty).not.toContain("Categorías");
    expect(empty).toContain('data-block="text"');
    const drawn = draw([example("categories"), example("featuredProducts")], ctxFor(demoSiteA));
    expect(drawn).toContain('data-block="categories"');
    expect(drawn).toContain('data-block="featuredProducts"');
    expect(drawn).not.toContain("data-provisional");
  });

  it("featuredProducts solo muestra los SKU encontrados (E3)", async () => {
    const block = { ...example("featuredProducts"), skus: ["DEMO-001", "NO-EXISTE"] };
    const data = await loadPageData(demoSiteA, { kind: "page", page: pageOf([block]) }, demoCatalogA);
    const html = renderToStaticMarkup(<BlockRenderer page={pageOf([block])} ctx={ctxFor(demoSiteA)} data={data} />);
    expect(count(html, /<article/g)).toBe(1);
    expect(html).toContain("Bs 100,00");
    const none = await loadPageData(demoSiteA, { kind: "page", page: pageOf([block]) }, emptyCatalog);
    expect(renderToStaticMarkup(<BlockRenderer page={pageOf([block])} ctx={ctxFor(demoSiteA)} data={none} />)).not.toContain("data-block");
  });

  it("la disposición de las categorías: fila deslizante (carousel) o cuadrícula (grid)", () => {
    const carousel = draw([{ ...example("categories"), layout: "carousel" }], ctxFor(demoSiteA));
    expect(carousel).toContain("overflow-x-auto");
    const grid = draw([{ ...example("categories"), layout: "grid" }], ctxFor(demoSiteA));
    expect(grid).not.toContain("overflow-x-auto");
    expect(grid).toContain("grid-cols-2");
  });
});

describe("D3: un solo h1 por página", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    it(`cada página de ${name} tiene exactamente un h1`, () => {
      for (const page of site.pages) expect(h1Count(draw(page.blocks, ctxFor(site), page.seo.title)), page.path).toBe(1);
    });
  }

  it("el primer bloque dibujado, si lleva título, lleva el h1 y los demás h2", () => {
    const html = draw([{ ...example("text"), title: "Primero" }, { ...example("hero"), title: "Segundo" }], ctxFor(demoSiteA));
    expect(html).toMatch(/<h1[^>]*>Primero<\/h1>/);
    expect(html).toMatch(/<h2[^>]*>Segundo<\/h2>/);
    expect(h1Count(html)).toBe(1);
  });

  it("si el primer bloque dibujado no aporta título, el h1 solo para lectores de pantalla va antes y los títulos siguientes son h2", () => {
    const html = draw([example("image"), { ...example("text"), title: "Primero" }], ctxFor(demoSiteA));
    expect(html.indexOf('<h1 class="sr-only">')).toBeLessThan(html.indexOf("<section"));
    expect(html).toMatch(/<h2[^>]*>Primero<\/h2>/);
    expect(h1Count(html)).toBe(1);
  });

  it("un bloque con título que no dibuja nada no se queda con el h1", () => {
    const html = draw([{ ...example("news"), title: "Sin noticias" }, { ...example("text"), title: "Texto" }], ctxFor({ ...demoSiteA, news: [] }));
    expect(html).toMatch(/<h1[^>]*>Texto<\/h1>/);
  });

  it("sin ningún título se agrega un h1 solo para lectores de pantalla con el título de la página o el del sitio", () => {
    const blocks = [{ ...example("text"), title: undefined }];
    const withSeo = draw(blocks, ctxFor(demoSiteA), "Título de la página");
    expect(withSeo).toContain('<h1 class="sr-only">Título de la página</h1>');
    const fallback = draw(blocks, ctxFor(demoSiteA));
    expect(fallback).toContain(`<h1 class="sr-only">${demoSiteA.seo.defaultTitle}</h1>`);
    expect(h1Count(withSeo)).toBe(1);
  });

  it("los elementos de un bloque nunca usan h1", () => {
    const html = draw([example("cards"), example("news"), example("contact")], ctxFor(demoSiteA));
    expect(h1Count(html)).toBe(1);
  });
});

describe("espaciador y cabecera transparente", () => {
  it("si el primer bloque es héroe, carrusel o franja, no hay espaciador y la sección lleva data-heroe", () => {
    for (const type of ["hero", "carousel", "band"] as const) {
      const html = draw([example(type), example("text")], ctxFor(demoSiteA));
      expect(html).not.toContain("h-[76px]");
      expect(count(html, /data-heroe/g)).toBe(1);
      expect(html).toMatch(new RegExp(`<section data-block="${type}" data-heroe=""`));
    }
  });

  it("en otro caso se agrega el espaciador y no hay data-heroe, aunque haya un héroe más abajo", () => {
    const html = draw([example("text"), example("hero")], ctxFor(demoSiteA));
    expect(html).toContain("h-[76px]");
    expect(html).not.toContain("data-heroe");
  });

  it("el ancla del dato es el id de la sección", () => {
    const html = draw([example("list")], ctxFor(demoSiteA));
    expect(html).toContain('id="cuidados"');
  });
});

describe("segundo tema: los mismos componentes con otro comercio", () => {
  it("las páginas de B se dibujan con los componentes de A", () => {
    for (const page of demoSiteB.pages) expect(draw(page.blocks, ctxFor(demoSiteB))).toContain("data-block");
  });
});
