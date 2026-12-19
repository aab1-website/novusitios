import { micromark } from "micromark";
import { describe, expect, it } from "vitest";
import { LITERAL_CORPUS, collectTexts, demoSiteA, demoSiteB, generatedCorpus } from "./fixtures/index.ts";
import { RICH_LINK_TARGET_REGEX, markdownLinkTargets, richText } from "./primitives.ts";

// Compara lo que acepta `richText` con lo que produce un intérprete CommonMark real (micromark,
// sin extensiones): todo enlace del HTML resultante es interno y figura entre los destinos que
// `markdownLinkTargets` validó, y el HTML en crudo no llega a la salida.

const schema = richText(8000);

const ALLOWED_TAGS = new Set([
  "p", "a", "em", "strong", "ul", "ol", "li", "blockquote", "code", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "br",
]);

function hrefs(html: string): string[] {
  return [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1] ?? "");
}

/** Devuelve el motivo del fallo de un texto aceptado, o null si cumple (a), (b) y (c). */
function violation(text: string): string | null {
  const html = micromark(text);
  const found = hrefs(html);
  for (const h of found) {
    if (!RICH_LINK_TARGET_REGEX.test(h)) return `href no permitido: ${h}`;
  }
  // Dirección segura de la diferencia: `markdownLinkTargets` puede ver más destinos que CommonMark
  // (p. ej. un corchete escapado, un bloque de código o un código en línea), nunca menos; el
  // validador es entonces más estricto que el intérprete. Lo inadmisible es lo contrario.
  const expected = new Set(markdownLinkTargets(text));
  for (const h of found) {
    if (!expected.has(h)) return `href ${JSON.stringify(h)} que markdownLinkTargets no validó (${JSON.stringify([...expected])})`;
  }
  if (/<img/i.test(html) || /src=/i.test(html)) return "contiene imagen o src";
  for (const m of html.matchAll(/<a\b[^>]*>/g)) {
    if (!/^<a href="[^"]*">$/.test(m[0])) return `<a> sin href validado: ${m[0]}`;
  }
  // Con HTML en crudo habilitado, tampoco debe aparecer ninguna etiqueta fuera de la lista blanca.
  const raw = micromark(text, { allowDangerousHtml: true });
  for (const m of raw.matchAll(/<\/?([A-Za-z][A-Za-z0-9-]*)/g)) {
    if (!ALLOWED_TAGS.has((m[1] ?? "").toLowerCase())) return `etiqueta en crudo: ${m[0]}`;
  }
  if (raw !== html && /<(?!\/?(?:p|a|em|strong|ul|ol|li|blockquote|code|pre|h[1-6]|hr|br)\b)/i.test(raw)) {
    return "HTML en crudo en la salida";
  }
  return null;
}

describe("richText frente a un intérprete CommonMark (micromark)", () => {
  it("el corpus literal y los fixtures cumplen (a), (b) y (c)", () => {
    const fixtureTexts: string[] = [];
    collectTexts(demoSiteA, fixtureTexts);
    collectTexts(demoSiteB, fixtureTexts);
    expect(fixtureTexts.length).toBeGreaterThan(5);
    let accepted = 0;
    for (const text of [...LITERAL_CORPUS, ...fixtureTexts]) {
      if (!schema.safeParse(text).success) continue;
      accepted += 1;
      expect(violation(text), JSON.stringify(text)).toBeNull();
    }
    expect(accepted).toBeGreaterThan(10);
  });

  it("el corpus generado (semilla fija) cumple (a), (b) y (c)", () => {
    const corpus = generatedCorpus(20000);
    expect(corpus.length).toBe(20000);
    let accepted = 0;
    let withLinks = 0;
    for (const text of corpus) {
      if (!schema.safeParse(text).success) continue;
      accepted += 1;
      if (text.includes("](")) withLinks += 1;
      expect(violation(text), JSON.stringify(text)).toBeNull();
    }
    console.info(`richText aceptó ${accepted} de ${corpus.length} textos generados (${withLinks} con enlace en línea)`);
    expect(accepted).toBeGreaterThan(500);
    expect(withLinks).toBeGreaterThan(20);
  }, 30_000);

  it("sin HTML en crudo habilitado, un «<» aceptado no genera etiquetas", () => {
    expect(micromark("a < b")).toBe("<p>a &lt; b</p>");
    expect(micromark("<script>")).not.toContain("<script");
  });
});
