import { micromark } from "micromark";
import { describe, expect, it } from "vitest";
import { demoSiteA, demoSiteB } from "./fixtures/index.ts";
import { RICH_LINK_TARGET_REGEX, markdownLinkTargets, richText } from "./primitives.ts";

// Compara lo que acepta `richText` con lo que produce un intérprete CommonMark real (micromark,
// sin extensiones): todo enlace del HTML resultante es interno y figura entre los destinos que
// `markdownLinkTargets` validó, y el HTML en crudo no llega a la salida.

const schema = richText(8000);

const LITERAL_CORPUS: string[] = [
  // Entradas adversarias de primitives.test.ts
  "<script>",
  "<img src=x>",
  "<!-- x -->",
  "![a](/x/)",
  "[a](https://x.example)",
  "visite www.x.example",
  "[a](javascript:alert(1))",
  "[a](/x)",
  "[a]: /x/ definición",
  "[llamar][r]\n\n[r]:tel:59170000009",
  "[escribir][r]\n\n> [r]: mailto:otro@malo.example",
  "[r]\n\n- [r]: //malo.example/",
  "[x][a\\]b]\n\n[a\\]b]: javascript:alert(1)",
  "[x][r]\n\n[r]:javascript:alert(1)",
  "[a][r]\n\n[r]:/product/x/",
  "mailto:otro@malo.example",
  "llame a tel:59170000009",
  "un [corchete suelto",
  "otro ] suelto",
  '[a](/x/ "t")',
  "<1x@malo.example>",
  "<+59170000009@malo.example>",
  "<_x@malo.example>",
  "<.x@malo.example>",
  "<a@malo.example>",
  "<https://malo.example>",
  "tel:59170000009",
  "MAILTO:a@b.example",
  "**a** [b](/nosotros/)",
  "[c](/materiales/#cuidados)",
  "a < b",
  "Precio < 100 Bs",
  "Tel: 70000001",
  "SMS: 70000001",
  "Data: 2026",
  "linea 1\nlinea 2",
  "Plazo: {{returnWindow}} días",
  "[inicio](/)",
  "dos [a](/x/) y [b](/y/z/)",
  "escriba a alguien@demo-a.example",
  // Entradas adicionales
  "[a](/x/)(//malo.example/)",
  "*[a](/x/)*",
  "[a\\](/x/)(//malo/)",
  "\\[a](/x/)",
  "x&#91;r&#93;",
  "[a](</x/>)",
  "[a](/x/ 'título')",
  "[a](&#47;&#47;malo.example)",
  "[a](/x/\n)",
  "[a [b](/x/)](/y/)",
  "[a`](/x/)`](//m/)",
  "[a<](/x/)>](//m/)",
  "ventas@demo-a.example",
  "www.malo.example",
  "http://malo.example",
];

/** Recoge los textos `body` y `answer` de un valor anidado. */
function collectTexts(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const v of value) collectTexts(v, out);
  } else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if ((k === "body" || k === "answer") && typeof v === "string") out.push(v);
      else collectTexts(v, out);
    }
  }
}

const FRAGMENTS = [
  "[", "]", "(", ")", "<", ">", ":", "/", "//", "\\", "!", "`", "*", "_", "&#58;", "&colon;", "\n", "\n\n", "> ", "- ",
  "    ", " ", '"', "'", "a", "r", "x@malo.example", "malo.example", "tel", "mailto", "javascript", "https", "/x/",
  "/y/z/", "#a", "[a](/x/)", "[r]:", "{{returnWindow}}",
];

/** Generador pseudoaleatorio mulberry32 de semilla fija. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generatedCorpus(count: number): string[] {
  const rand = mulberry32(20260719);
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const n = 1 + Math.floor(rand() * 8);
    let text = "";
    for (let j = 0; j < n; j += 1) text += FRAGMENTS[Math.floor(rand() * FRAGMENTS.length)] ?? "";
    out.push(text);
  }
  return out;
}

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
