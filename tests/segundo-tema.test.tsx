// @vitest-environment jsdom
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { BLOCK_TYPES, checkThemeContrast, type Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { BlockRenderer, loadPageData, nullMediaResolver, themeCssVars, type RenderContext } from "@novusitios/render";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { catalogOf, viewsOf } from "./ayuda-documentos.tsx";

// F2 (criterio 9): el segundo comercio de ejemplo se dibuja con los mismos componentes, y el tema es lo único que cambia.

const root = path.resolve(import.meta.dirname, "..");

/** Documento sin la hoja `<style>` del tema (donde van las variables): lo demás debe ser idéntico. */
function withoutRootStyle(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const style of doc.querySelectorAll("style[data-precedence=tema]")) style.remove();
  return doc.documentElement.outerHTML;
}

describe("segundo tema (F2)", () => {
  // Ambos temas cumplen el contraste que la plataforma exige; el de B se comprueba aquí con los mismos pares.
  it("los dos temas de ejemplo pasan el contraste y son distintos", () => {
    expect(checkThemeContrast(demoSiteA.theme)).toEqual([]);
    expect(checkThemeContrast(demoSiteB.theme)).toEqual([]);
    expect(themeCssVars(demoSiteA.theme)).not.toEqual(themeCssVars(demoSiteB.theme));
  });

  it("A con el tema de B: cada página y vista es idéntica a la de A salvo el `<style>` del tema", async () => {
    const swapped: Site = { ...demoSiteA, theme: demoSiteB.theme };
    const original = await viewsOf(demoSiteA);
    // `catalogOf` elige por identidad del sitio: el sitio con el tema cambiado usa el catálogo de A, como el original.
    const withTheme = await viewsOf(swapped);
    expect(withTheme.map((v) => v.label)).toEqual(original.map((v) => v.label));
    expect(original.length).toBeGreaterThan(15);
    for (const [i, view] of original.entries()) {
      const other = withTheme[i];
      expect(other, view.label).toBeDefined();
      // El `<style>` del tema sí cambia: lleva las variables del tema de B.
      expect(other?.html, view.label).toContain(`--t-primary:${demoSiteB.theme.colors.primary}`);
      expect(view.html, view.label).toContain(`--t-primary:${demoSiteA.theme.colors.primary}`);
      expect(withoutRootStyle(other?.html ?? ""), view.label).toBe(withoutRootStyle(view.html));
    }
  }, 30_000);

  it("B dibuja todas sus páginas con los mismos componentes: cada bloque sale con su `data-block`", async () => {
    const ctx: RenderContext = { site: demoSiteB, media: nullMediaResolver, env: "staging", currentPath: "" };
    const seen = new Set<string>();
    for (const page of demoSiteB.pages) {
      const data = await loadPageData(demoSiteB, { kind: "page", page }, catalogOf(demoSiteB));
      const html = renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} />);
      const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
      const drawn = [...doc.body.querySelectorAll("[data-block]")].map((el) => el.getAttribute("data-block"));
      for (const block of page.blocks) {
        expect(drawn, `${page.path}: ${block.type}`).toContain(block.type);
        seen.add(block.type);
      }
    }
    // Los tipos de bloque que B usa están todos entre los 17 que existen; B no inventa ninguno.
    for (const type of seen) expect(BLOCK_TYPES as readonly string[]).toContain(type);
    expect(seen.size).toBeGreaterThan(3);
  }, 30_000);

  it("las vistas de tienda de B salen con sus direcciones y su catálogo", async () => {
    const views = await viewsOf(demoSiteB);
    expect(views.length).toBe(demoSiteB.pages.length + 10);
    for (const view of views) expect(view.html, view.label).toContain("<main");
  }, 30_000);
});

/** Archivos de la vista y del armazón que no son de prueba ni datos de ejemplo. */
function sourceFiles(): Record<string, string> {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "app", "lib", "paquetes/render/src"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => f !== "" && existsSync(path.join(root, f)));
  const files: Record<string, string> = {};
  for (const file of listed) {
    if (!(file.endsWith(".ts") || file.endsWith(".tsx") || file.endsWith(".css"))) continue;
    if (file.includes(".test.") || file.includes("/fixtures/")) continue;
    files[file] = readFileSync(path.join(root, file), "utf8");
  }
  return files;
}

/** Única excepción: los datos de prueba de los comercios ficticios (el almacén en memoria del bloque 4). */
const FIXTURE_EXCEPTION = "lib/tenancy/datos-prueba.ts";
const FORBIDDEN_WORDS = ["fixtures", "demoSite", "Demo Telares", "Demo Cerámica"];

/** Archivos que nombran datos de ejemplo, por `archivo (palabra)`. */
export function findFixtureUses(files: Record<string, string>, exception: string): string[] {
  const found: string[] = [];
  for (const [file, content] of Object.entries(files)) {
    if (file === exception) continue;
    for (const word of FORBIDDEN_WORDS) if (content.includes(word)) found.push(`${file} (${word})`);
  }
  return found;
}

describe("los datos de ejemplo no entran en el código de producción (F2)", () => {
  it("la prueba detecta usos sembrados y respeta la única excepción", () => {
    expect(findFixtureUses({ "a.ts": 'import { demoSiteA } from "x";' }, FIXTURE_EXCEPTION)).toEqual(["a.ts (demoSite)"]);
    expect(findFixtureUses({ "a.ts": 'const n = "Demo Cerámica";' }, FIXTURE_EXCEPTION)).toEqual(["a.ts (Demo Cerámica)"]);
    expect(findFixtureUses({ [FIXTURE_EXCEPTION]: "demoSiteA fixtures" }, FIXTURE_EXCEPTION)).toEqual([]);
  });

  it("solo `lib/tenancy/datos-prueba.ts` los nombra", () => {
    const files = sourceFiles();
    expect(Object.keys(files).length).toBeGreaterThan(40);
    expect(Object.keys(files)).toContain(FIXTURE_EXCEPTION);
    expect(findFixtureUses(files, FIXTURE_EXCEPTION)).toEqual([]);
  });
});

// Ninguna clase de color fuera del tema: las utilidades de color de Tailwind solo pueden usar los nombres del tema
// (`@theme` de globals.css anula la paleta por defecto) y nunca un valor escrito a mano.
const COLOR_PREFIXES = "bg|text|border|border-[trblxyse]|ring|ring-offset|outline|fill|stroke|from|to|via|divide|placeholder|decoration|accent|caret|shadow";
const PALETTE = "white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const NAMED_COLOR = new RegExp(`^!?-?(?:${COLOR_PREFIXES})-(?:${PALETTE})(?:-\\d{2,3})?(?:/\\d{1,3})?$`);
const ARBITRARY_COLOR = new RegExp(`^!?-?(?:${COLOR_PREFIXES})-\\[(?:#[0-9a-fA-F]|rgb|hsl|oklch|oklab|lab\\(|lch|color\\()`);

/** Utilidad sin variantes: lo que sigue al último `:` que queda fuera de corchetes. */
function utilityOf(token: string): string {
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[") depth++;
    else if (ch === "]") depth = Math.max(0, depth - 1);
    else if (ch === ":" && depth === 0) start = i + 1;
  }
  return token.slice(start);
}

/** Clases de color que no vienen del tema, por `archivo: clase`. */
export function findOffThemeColors(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, content] of Object.entries(files)) {
    if (!(file.endsWith(".tsx") || file.endsWith(".css"))) continue;
    for (const token of content.split(/[\s"'`<>{}()=,;]+/)) {
      const utility = utilityOf(token);
      if (NAMED_COLOR.test(utility) || ARBITRARY_COLOR.test(utility)) found.push(`${file}: ${token}`);
    }
  }
  return found;
}

/**
 * Nombres de color de CSS que no vienen del tema: los 16 básicos de CSS 1/2 y `orange`, los colores de sistema de CSS Color 4 y
 * algunos extendidos de uso común. `transparent`, `currentColor` e `inherit` no son colores propios y se admiten.
 */
const NAMED_CSS_COLORS: ReadonlySet<string> = Object.freeze(
  new Set(
    [
      "black", "silver", "gray", "grey", "white", "maroon", "red", "purple", "fuchsia", "green", "lime", "olive", "yellow", "navy", "blue", "teal", "aqua",
      "orange", "pink", "brown", "gold", "magenta", "cyan", "indigo", "violet", "tan", "beige", "ivory", "coral", "salmon", "crimson", "khaki", "turquoise",
      "canvas", "canvastext", "linktext", "visitedtext", "activetext", "buttonface", "buttontext", "buttonborder", "field", "fieldtext", "highlight",
      "highlighttext", "selecteditem", "selecteditemtext", "mark", "marktext", "graytext", "accentcolor", "accentcolortext",
    ],
  ),
);

/** Propiedades CSS (en CSS o en camelCase de un objeto `style`) cuyo valor puede ser un color. */
const COLOR_PROPERTY = String.raw`(?:color|background(?:-color)?|backgroundColor|border(?:-(?:top|right|bottom|left))?(?:-color)?|border(?:Top|Right|Bottom|Left)?(?:Color)?|outline(?:-color)?|outline(?:Color)?|fill|stroke|text-decoration-color|textDecorationColor|caret-color|caretColor|accent-color|accentColor|column-rule-color)`;
/** Declaración CSS (`color: white`) o propiedad de objeto `style` (`color: "white"`); el valor llega hasta `;`, `}`, comilla de cierre o salto de línea. */
const COLOR_DECLARATION = new RegExp(String.raw`(?:^|[\s;{,"'])(${COLOR_PROPERTY})\s*:\s*["'\`]?([^;}"'\`\n]*)`, "gi");
/** Atributo JSX o SVG (`fill="white"`). */
const COLOR_ATTRIBUTE = /(?:^|\s)(?:fill|stroke|color)=["{'`]+([^"'`}]*)/gi;

/** `true` si el valor, partido en palabras, nombra un color propio (no del tema). */
function namesAColor(value: string): boolean {
  return value.split(/[\s,()/]+/).some((word) => NAMED_CSS_COLORS.has(word.toLowerCase()));
}

/** Clase arbitraria de Tailwind con un nombre de color: `bg-[red]`, `text-[color:white]`. */
const ARBITRARY_NAMED_COLOR = new RegExp(`^!?-?(?:${COLOR_PREFIXES})-\\[(?:color:)?([A-Za-z]+)\\]$`);

/** Colores con nombre CSS en declaraciones, estilos en línea, atributos o clases arbitrarias, por `archivo: fragmento`. */
export function findNamedCssColors(files: Record<string, string>): string[] {
  const found: string[] = [];
  for (const [file, content] of Object.entries(files)) {
    if (!(file.endsWith(".tsx") || file.endsWith(".css"))) continue;
    for (const match of content.matchAll(COLOR_DECLARATION)) if (namesAColor(match[2] ?? "")) found.push(`${file}: ${match[0].trim()}`);
    for (const match of content.matchAll(COLOR_ATTRIBUTE)) if (namesAColor(match[1] ?? "")) found.push(`${file}: ${match[0].trim()}`);
    for (const token of content.split(/[\s"'`<>{}()=,;]+/)) {
      const name = ARBITRARY_NAMED_COLOR.exec(utilityOf(token))?.[1];
      if (name !== undefined && NAMED_CSS_COLORS.has(name.toLowerCase())) found.push(`${file}: ${token}`);
    }
  }
  return found;
}

describe("ninguna clase de color fuera del tema (F2)", () => {
  it("la prueba detecta colores de la paleta por defecto y valores escritos a mano", () => {
    for (const bad of ["text-white", "bg-black", "bg-red-500", "border-gray-200", "md:hover:bg-blue-600/50", "bg-[#fff]", "text-[rgb(0,0,0)]", "border-t-slate-300", "from-pink-500"]) {
      expect(findOffThemeColors({ "x.tsx": `<div className="${bad}" />` }), bad).toHaveLength(1);
    }
  });

  it("la prueba acepta los nombres del tema y utilidades que no son de color", () => {
    const ok = "bg-background text-ink border-line text-primary hover:bg-surface text-[15px] bg-transparent shadow-[0_1px_0_var(--t-line)] border-t text-center outline-accent";
    expect(findOffThemeColors({ "x.tsx": `<div className="${ok}" />` })).toEqual([]);
  });

  it("el código de la vista y del armazón no escribe ninguna", () => {
    const files = sourceFiles();
    expect(Object.keys(files).length).toBeGreaterThan(40);
    expect(findOffThemeColors(files)).toEqual([]);
  });

  it("ninguna pieza escribe un color #rrggbb ni rgb(), hsl() u oklch() fuera de `theme.ts`", () => {
    const literal = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|\b(?:rgba?|hsla?|oklch|oklab)\(/;
    const offenders = Object.entries(sourceFiles())
      .filter(([file]) => !file.endsWith("theme.ts"))
      .filter(([, content]) => content.split("\n").some((line) => literal.test(line)))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  it("la prueba detecta colores con nombre CSS en estilos, CSS, atributos y clases arbitrarias", () => {
    const bad: [string, string][] = [
      ["x.css", "a { color: white; }"],
      ["x.css", ".a{background:red}"],
      ["x.css", "a { border: 1px solid Black; }"],
      ["x.css", "a { outline-color: CanvasText; }"],
      ["x.tsx", '<div style={{ color: "white" }} />'],
      ["x.tsx", "<div style={{ backgroundColor: 'red' }} />"],
      ["x.tsx", '<svg fill="white" />'],
      ["x.tsx", '<div className="bg-[red] p-2" />'],
      ["x.tsx", '<div className="md:hover:text-[color:white]" />'],
    ];
    for (const [file, code] of bad) expect(findNamedCssColors({ [file]: code }), code).toHaveLength(1);
  });

  it("la prueba admite variables del tema, transparent, currentColor, inherit y valores que no son de color", () => {
    const ok: [string, string][] = [
      ["x.css", "a { color: var(--t-ink); background: transparent; border: 1px solid var(--t-line); fill: currentColor; stroke: inherit; }"],
      ["x.tsx", '<div style={{ color: "var(--t-ink)", backgroundColor: "transparent" }} />'],
      ["x.tsx", '<svg fill="currentColor" stroke="none" />'],
      ["x.tsx", '<div className="bg-[var(--t-line)] text-[15px] bg-[length:10px]" />'],
      ["x.css", "a { font-family: Georgia, serif; border: 0; }"],
    ];
    for (const [file, code] of ok) expect(findNamedCssColors({ [file]: code }), code).toEqual([]);
  });

  it("el código de la vista y del armazón no escribe ningún color con nombre", () => {
    expect(findNamedCssColors(sourceFiles())).toEqual([]);
  });
});
