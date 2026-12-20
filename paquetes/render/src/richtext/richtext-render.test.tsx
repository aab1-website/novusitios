import { RICH_LINK_TARGET_REGEX, RICH_TEXT_LIMITS, markdownLinkTargets, richText, richTextComplexityIssue, type Site } from "@novusitios/esquema";
import { LITERAL_CORPUS, collectTexts, demoSiteA, demoSiteB, generatedCorpus } from "@novusitios/esquema/fixtures";
import type { Root } from "mdast";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RichText, renderWholeForTest } from "./RichText.tsx";
import { sweepValues } from "./returnWindow.ts";

// Pruebas contra el intérprete real del render (mdast-util-from-markdown + traductor con lista blanca).

const schema = richText(8000);
const PENDING_TEXT = "El plazo de devolución se informará pronto.";
const PENDING = { returnWindow: "pending", returnWindowPendingText: PENDING_TEXT } as const;
const WITH_NUMBER = { returnWindow: 15, returnWindowPendingText: PENDING_TEXT } as const;

const ALLOWED_TAGS = new Set(["p", "a", "em", "strong", "ul", "ol", "li", "h3", "h4", "blockquote", "code", "pre", "hr", "br", "div"]);
/** Lista de etiquetas admitidas: `h2` solo cuando el texto se dibuja con `headingBase` 2. */
const allowedTags = (headingBase: 2 | 3): Set<string> => (headingBase === 2 ? new Set([...ALLOWED_TAGS, "h2"]) : ALLOWED_TAGS);
const ALLOWED_ATTRIBUTES: Record<string, readonly string[]> = {
  a: ["href"],
  div: ["class"],
  p: ["data-return-window"],
};

function render(text: string, legal: Pick<Site["legal"], "returnWindow" | "returnWindowPendingText"> = PENDING): string {
  return renderToStaticMarkup(<RichText text={text} legal={legal} />) as string;
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1;
}

/** Texto que queda fuera de las etiquetas `<…>`, recorrido carácter a carácter (sin quitar etiquetas con `replace`). */
function textOutsideTags(html: string): string {
  let out = "";
  let inTag = false;
  for (const ch of html) {
    if (ch === "<") inTag = true;
    else if (ch === ">" && inTag) inTag = false;
    else if (!inTag) out += ch;
  }
  return out;
}

/** Devuelve el motivo del fallo del HTML dibujado para un texto aceptado, o null si cumple. */
function violation(text: string, html: string, headingBase: 2 | 3 = 3): string | null {
  const tags = allowedTags(headingBase);
  for (const m of html.matchAll(/<\/?([A-Za-z][A-Za-z0-9-]*)((?:\s[^>]*)?)>/g)) {
    // Solo las etiquetas reales: el texto escapado (`&lt;img src=x&gt;`) es inofensivo.
    if (/^<(?:img|script|iframe|style)\b/i.test(m[0]) || /\s(?:src|style|on\w+)=/i.test(m[0])) return "imagen, script, estilo o manejador";
    const tag = (m[1] ?? "").toLowerCase();
    if (!tags.has(tag)) return `etiqueta fuera de la lista: ${tag}`;
    const allowed = ALLOWED_ATTRIBUTES[tag] ?? [];
    for (const a of (m[2] ?? "").matchAll(/\s([^\s=]+)(?:=|\s|$)/g)) {
      if (!allowed.includes(a[1] ?? "")) return `atributo no permitido en ${tag}: ${a[1]}`;
    }
  }
  // Toda «<» del HTML es una etiqueta de la lista: el resto debe haberse escapado.
  if (new RegExp(`<(?!/?(?:${[...tags].join("|")})[\\s>/])`, "i").test(html)) return "«<» sin escapar";
  const expected = new Set(markdownLinkTargets(text));
  for (const m of html.matchAll(/href="([^"]*)"/g)) {
    const href = m[1] ?? "";
    if (!RICH_LINK_TARGET_REGEX.test(href)) return `href no validado: ${href}`;
    if (!expected.has(href)) return `href que markdownLinkTargets no validó: ${href}`;
  }
  return null;
}

describe("RichText frente al corpus del esquema", () => {
  it("(a) el corpus literal y los datos de prueba cumplen la lista blanca", () => {
    const fixtureTexts: string[] = [];
    collectTexts(demoSiteA, fixtureTexts);
    collectTexts(demoSiteB, fixtureTexts);
    let accepted = 0;
    for (const text of [...LITERAL_CORPUS, ...fixtureTexts]) {
      if (!schema.safeParse(text).success) continue;
      accepted += 1;
      for (const legal of [PENDING, WITH_NUMBER]) {
        expect(violation(text, render(text, legal)), JSON.stringify(text)).toBeNull();
      }
    }
    expect(accepted).toBeGreaterThan(10);
  });

  it("(a) y (e) los 20 000 textos generados cumplen la lista blanca en menos de 30 s", () => {
    const corpus = generatedCorpus(20000);
    expect(corpus.length).toBe(20000);
    let accepted = 0;
    let withLinks = 0;
    for (const text of corpus) {
      if (!schema.safeParse(text).success) continue;
      accepted += 1;
      const html = render(text);
      if (html.includes("<a ")) withLinks += 1;
      expect(violation(text, html), JSON.stringify(text)).toBeNull();
    }
    console.info(`RichText recorrió ${accepted} de ${corpus.length} textos aceptados (${withLinks} con enlace dibujado)`);
    expect(accepted).toBe(9689);
    expect(withLinks).toBeGreaterThan(20);
  }, 30_000);
});

describe("RichText sin GFM", () => {
  it("(b) no autoenlaza correos ni direcciones sueltas", () => {
    expect(count(render("escriba a alguien@demo-a.example"), "<a")).toBe(0);
    expect(count(render("visite www.x.example"), "<a")).toBe(0);
    expect(count(render("http://x.example"), "<a")).toBe(0);
  });
});

describe("RichText ante textos que el esquema rechaza (defensa propia)", () => {
  it("(c) no dibuja enlaces externos ni peligrosos", () => {
    expect(count(render("<https://malo.example>"), "<a")).toBe(0);
    expect(count(render("[a](javascript:alert(1))"), "<a")).toBe(0);
    expect(count(render("[a](//malo/)"), "<a")).toBe(0);
    expect(count(render("[a](/x/ \"t\")"), "title")).toBe(0);
  });

  it("(c) escapa el HTML en crudo", () => {
    const html = render("<script>x</script>");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
  });

  it("(c) una imagen deja solo su texto", () => {
    const html = render("![a](/x/)");
    expect(count(html, "<img")).toBe(0);
    expect(html).toContain("a");
  });

  it("un enlace interno válido dibuja solo href y el enlace externo conserva el texto", () => {
    expect(render("ver [aquí](/nosotros/#equipo)")).toContain('<a href="/nosotros/#equipo">aquí</a>');
    expect(render("ver [aquí](https://malo.example)")).toBe('<div class="prosa"><p>ver aquí</p></div>');
  });

  it("con headingBase 2 dibuja h2 y h3 y la lista blanca admite h2 solo entonces", () => {
    const html = renderToStaticMarkup(<RichText text={"# a\n\n### b\n\n#### c"} legal={PENDING} headingBase={2} />) as string;
    expect(html).toBe('<div class="prosa"><h2>a</h2><h3>b</h3><h3>c</h3></div>');
    expect(violation("", html, 2)).toBeNull();
    expect(violation("", html)).not.toBeNull();
  });

  it("los encabezados hermanos conservan su nivel: el menor nivel visto va en la base y los más profundos, uno debajo", () => {
    const levels = (text: string, headingBase: 2 | 3): string =>
      [...(renderToStaticMarkup(<RichText text={text} legal={PENDING} headingBase={headingBase} />) as string).matchAll(/<h(\d)>/g)].map((m) => m[1]).join(",");
    expect(levels("#### A\n\n#### B", 2)).toBe("2,2");
    expect(levels("# A\n\n#### B\n\n# C\n\n### D", 2)).toBe("2,3,2,3");
    expect(levels("## A\n\n### B\n\n### C", 2)).toBe("2,3,3");
    expect(levels("### A\n\n## B\n\n### C", 2)).toBe("2,2,3");
    expect(levels("#### A\n\n#### B", 3)).toBe("3,3");
    expect(levels("# A\n\n#### B\n\n# C\n\n### D", 3)).toBe("3,4,3,4");
  });

  it("traduce el formato admitido y limita los encabezados a h3 y h4", () => {
    expect(render("# a\n\n## b\n\n#### c\n\n###### d")).toBe(
      '<div class="prosa"><h3>a</h3><h4>b</h4><h4>c</h4><h4>d</h4></div>',
    );
    const html = render("**a** *b* `c`\\\nd\n\n- x\n- y\n\n1. u\n2. v\n\n> q\n\n---\n\n    codigo <b>");
    for (const tag of ["<strong>a</strong>", "<em>b</em>", "<code>c</code>", "<br/>", "<ul>", "<ol>", "<blockquote>", "<hr/>"]) {
      expect(html).toContain(tag);
    }
    expect(html).toContain("<pre><code>codigo &lt;b&gt;</code></pre>");
  });

  it("las referencias y definiciones se dibujan como texto, sin enlaces", () => {
    const html = render("[llamar][r]\n\n[r]: /nosotros/");
    expect(count(html, "<a")).toBe(0);
    expect(html).toContain("llamar");
  });

  it("usa el componente de enlace recibido solo para destinos internos", () => {
    const html = renderToStaticMarkup(
      <RichText
        text="[a](/x/) [b](//malo/)"
        legal={PENDING}
        linkComponent={({ href, children }: { href: string; children: ReactNode }) => <a href={href}>[{children}]</a>}
      />,
    );
    expect(html).toContain('<a href="/x/">[a]</a>');
    expect(html).not.toContain("malo");
  });
});

describe("RichText y el plazo de devolución", () => {
  const returns = demoSiteA.legal.documents.find((d) => d.kind === "returns");

  it("(d) con «pending» reemplaza el párrafo entero por el aviso del comercio", () => {
    expect(returns).toBeDefined();
    expect(demoSiteA.legal.returnWindow).toBe("pending");
    const html = render(returns?.body ?? "", demoSiteA.legal);
    expect(html).toContain(`<p data-return-window="pending">${demoSiteA.legal.returnWindowPendingText}</p>`);
    expect(html).not.toContain("{{returnWindow}}");
    expect(html).not.toMatch(/\d/);
  });

  it("(d) con un número sustituye el marcador", () => {
    const html = render(returns?.body ?? "", { ...demoSiteA.legal, returnWindow: 15 });
    expect(html).toContain("dentro de 15 días");
    expect(html).not.toContain("{{returnWindow}}");
    expect(html).not.toContain("data-return-window");
  });

  it("(d) el párrafo sin marcador no cambia, con o sin plazo", () => {
    const text = "Primero.\n\nPlazo: {{returnWindow}} días.\n\nFinal con [enlace](/x/).";
    const pending = render(text, PENDING);
    expect(pending).toBe(
      `<div class="prosa"><p>Primero.</p><p data-return-window="pending">${PENDING_TEXT}</p><p>Final con <a href="/x/">enlace</a>.</p></div>`,
    );
    const numeric = render(text, WITH_NUMBER);
    expect(numeric).toContain("<p>Plazo: 15 días.</p>");
    expect(numeric).toContain("<p>Primero.</p>");
  });

  it("reemplaza el párrafo con el marcador dentro de una lista o una cita", () => {
    expect(render("- {{returnWindow}} días", PENDING)).toContain(`<li><p data-return-window="pending">${PENDING_TEXT}</p></li>`);
    expect(render("> {{returnWindow}} días", PENDING)).toContain(`<blockquote><p data-return-window="pending">`);
  });

  it("con un marcador partido por el formato lo aplana sin dejar el marcador", () => {
    const html = render("a {{return*W*indow}} b", WITH_NUMBER);
    expect(html).toBe('<div class="prosa"><p>a 15 b</p></div>');
  });

  it("con «pending» nunca aparece un número inventado ni el marcador", () => {
    const html = render("Devuelva dentro de {{returnWindow}} días.\n\n`{{returnWindow}}`", PENDING);
    expect(html).not.toMatch(/\b\d+\b/);
    expect(html).toContain(PENDING_TEXT);
  });

  it("con «pending» el HTML en crudo no deja marcador visible ni forma un número nuevo", () => {
    const anidado = render("<div>\n{{{{returnWindow}}returnWindow}}\n</div>", PENDING);
    expect(anidado).not.toContain("returnWindow");
    expect(anidado).not.toContain("{{");
    const unido = render("<div>1{{returnWindow}}5</div>", PENDING);
    expect(unido).not.toContain("15");
    expect(unido).not.toContain("returnWindow");
  });

  it("sweepValues repite el barrido hasta que no queda marcador (texto anidado)", () => {
    const tree: Root = {
      type: "root",
      children: [{ type: "paragraph", children: [{ type: "text", value: "a{{{{returnWindow}}returnWindow}}b" }] }],
    };
    sweepValues(tree, PENDING);
    expect(JSON.stringify(tree)).not.toContain("returnWindow");
    expect(JSON.stringify(tree)).toContain("ab");
    const conNumero: Root = {
      type: "root",
      children: [{ type: "paragraph", children: [{ type: "text", value: "a{{{{returnWindow}}returnWindow}}b" }] }],
    };
    sweepValues(conNumero, WITH_NUMBER);
    expect(JSON.stringify(conNumero)).not.toContain("{{returnWindow}}");
  });

  it("sweepValues reemplaza un nodo html con el marcador por el aviso, con «pending»", () => {
    const tree: Root = { type: "root", children: [{ type: "html", value: "<div>1{{returnWindow}}5</div>" }] };
    sweepValues(tree, PENDING);
    expect(JSON.stringify(tree)).toContain(PENDING_TEXT);
    expect(JSON.stringify(tree)).not.toContain("15");
  });

  it("con un número también sustituye el marcador en código en línea y en bloques de código", () => {
    const html = render("`{{returnWindow}}`\n\n    {{returnWindow}}", WITH_NUMBER);
    expect(html).not.toContain("{{returnWindow}}");
    expect(html).toContain("<code>15</code>");
  });
});

describe("RichText: el marcador del plazo nunca queda visible", () => {
  const inputs = ["## Plazo {{returnWindow}} días\n\nTexto", "Plazo {{returnWindow}}\n===", "```\n{{returnWindow}}\n```"];

  it("con «pending» reemplaza encabezados y bloques de código por el aviso", () => {
    for (const text of inputs) {
      const html = render(text, PENDING);
      expect(html, text).toContain(`<p data-return-window="pending">${PENDING_TEXT}</p>`);
      expect(html, text).not.toContain("returnWindow}}");
      expect(html, text).not.toMatch(/<h[34]|<pre/);
    }
    expect(render("## Plazo {{returnWindow}} días\n\nTexto", PENDING)).toBe(
      `<div class="prosa"><p data-return-window="pending">${PENDING_TEXT}</p><p>Texto</p></div>`,
    );
  });

  it("con un número sustituye el marcador en encabezados y bloques de código", () => {
    expect(render(inputs[0] ?? "", WITH_NUMBER)).toBe('<div class="prosa"><h3>Plazo 15 días</h3><p>Texto</p></div>');
    expect(render(inputs[1] ?? "", WITH_NUMBER)).toBe('<div class="prosa"><h3>Plazo 15</h3></div>');
    expect(render(inputs[2] ?? "", WITH_NUMBER)).toBe('<div class="prosa"><pre><code>15</code></pre></div>');
  });

  it("aplana un encabezado con el marcador partido por el formato", () => {
    expect(render("# a {{return*W*indow}}", { ...WITH_NUMBER, returnWindow: 3 })).toBe('<div class="prosa"><h3>a 3</h3></div>');
    expect(render("# a {{return*W*indow}}", PENDING)).toContain('data-return-window="pending"');
  });

  it("propiedad: ningún texto aceptado deja el marcador ni inventa un número con «pending»", () => {
    const fixtureTexts: string[] = [];
    collectTexts(demoSiteA, fixtureTexts);
    collectTexts(demoSiteB, fixtureTexts);
    const corpus = [...LITERAL_CORPUS, ...fixtureTexts, ...generatedCorpus(20000)];
    let accepted = 0;
    for (const text of corpus) {
      if (!schema.safeParse(text).success) continue;
      accepted += 1;
      for (const legal of [PENDING, WITH_NUMBER]) {
        const html = render(text, legal);
        expect(html.includes("{{returnWindow}}") || html.includes("returnWindow}}"), JSON.stringify(text)).toBe(false);
      }
      // El aviso de prueba no tiene dígitos: todo número visible (fuera de las etiquetas) ya estaba en el texto.
      // Se descartan las etiquetas (h3, h4) y las entidades numéricas que React escribe al escapar comillas.
      const visible = textOutsideTags(render(text, PENDING)).replace(/&#x?[0-9a-f]+;/gi, "");
      for (const digits of visible.match(/\d+/g) ?? []) {
        expect(text.includes(digits), JSON.stringify(text)).toBe(true);
      }
    }
    expect(accepted).toBeGreaterThan(9689);
  }, 60_000);
});

describe("RichText: la rama de nodos desconocidos no produce etiquetas", () => {
  const rejected = [
    "<script>x</script>",
    "![a](/x/)",
    "[llamar][r]\n\n[r]: /nosotros/",
    "<img src=x onerror=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
  ];

  it("las entradas rechazadas por el esquema también cumplen etiquetas y atributos", () => {
    for (const text of rejected) {
      expect(schema.safeParse(text).success, JSON.stringify(text)).toBe(false);
      for (const legal of [PENDING, WITH_NUMBER]) {
        expect(violation(text, render(text, legal)), JSON.stringify(text)).toBeNull();
      }
    }
  });
});

describe("RichText: topes de análisis y de profundidad", () => {
  function timed(text: string, legal = WITH_NUMBER): { html: string; ms: number } {
    const t0 = performance.now();
    const html = render(text, legal);
    return { html, ms: performance.now() - t0 };
  }

  const finding: Record<string, string> = {
    "citas anidadas": `${">".repeat(4500)} a`,
    "listas anidadas": `${"- ".repeat(4500)}a`,
    "listas anidadas (3999)": `${"- ".repeat(3999)}a`,
    "asteriscos": `${"*".repeat(20000)}a${"*".repeat(9999)}`,
    "énfasis alternado": `${"_*".repeat(14999)}a`,
    "citas muy largas": `${">".repeat(30000)} a`,
  };
  for (const [name, text] of Object.entries(finding)) {
    it(`el texto del hallazgo «${name}» se dibuja en menos de 1 s, como texto plano`, () => {
      const { html, ms } = timed(text);
      expect(ms).toBeLessThan(1000);
      expect(violation(text, html)).toBeNull();
      expect(html.startsWith('<div class="prosa"><p>')).toBe(true);
    });
  }

  it("un texto de más de 30 000 caracteres se dibuja como texto plano", () => {
    const text = `**negrita** ${"x".repeat(30001)}`;
    const html = render(text);
    expect(html).toBe(`<div class="prosa"><p>${text}</p></div>`);
  });

  it("un texto plano por tope conserva la regla del plazo", () => {
    const text = `${">".repeat(5000)} plazo {{returnWindow}} días`;
    const pending = render(text, PENDING);
    expect(pending).toContain('data-return-window="pending"');
    expect(pending).toContain(PENDING_TEXT);
    expect(pending).not.toContain("returnWindow");
    const withNumber = render(text, WITH_NUMBER);
    expect(withNumber).toContain("plazo 15 días");
    expect(withNumber).not.toContain("returnWindow");
  });

  it("una anidación de más de 16 niveles que pasa los topes del esquema no desborda y se aplana", () => {
    const text = Array.from({ length: 40 }, (_, i) => `${"  ".repeat(i)}- nivel ${i}`).join("\n");
    expect(schema.safeParse(text).success).toBe(true);
    const html = render(text);
    expect(violation(text, html)).toBeNull();
    expect(count(html, "<ul>")).toBeLessThanOrEqual(8);
    expect(html).toContain("nivel 0");
    expect(html).toContain("nivel 39");
  });

  it("la cursiva y la negrita anidadas muy hondo no desbordan", () => {
    const text = `${"*a **b ".repeat(10)}fin`;
    expect(() => render(text)).not.toThrow();
  });

  const lists: Record<string, string> = {
    "1. 1. 1. 1.": "1. 1. 1. 1. a\n",
    "> > - -": "> > - - a\n",
    "tres niveles": "- a\n  - b\n    - c\n",
  };
  for (const [name, unit] of Object.entries(lists)) {
    it(`listas «${name}» repetidas hasta 30 000 caracteres: texto plano en menos de 3 s`, () => {
      const text = unit.repeat(Math.ceil(30000 / unit.length)).slice(0, 30000);
      const { html, ms } = timed(text);
      expect(ms).toBeLessThan(3000);
      expect(html.startsWith('<div class="prosa"><p>')).toBe(true);
      expect(violation(text, html)).toBeNull();
    });
    it(`listas «${name}» dentro del tope se analizan en menos de 15 s a 30 000 caracteres`, () => {
      const markers = unit.split(/[>\-.)]/).length; // cota gruesa; se comprueba abajo con el propio tope
      const repeats = Math.floor(1900 / Math.max(markers, 1));
      const text = `${unit.repeat(repeats)}\n${"Texto normal de relleno en un parrafo.\n\n".repeat(900)}`.slice(0, 30000);
      expect([null, "chunk-length"]).toContain(richTextComplexityIssue(text));
      const { ms } = timed(text);
      expect(ms).toBeLessThan(15000);
    });
  }

  it("el patrón de énfasis alternado en rachas de 32 se dibuja en menos de 3 s a 20 000 y a 30 000", () => {
    for (const n of [20000, 30000]) {
      const text = "*_".repeat(16).concat("a").repeat(Math.ceil(n / 33)).slice(0, n);
      const { ms } = timed(text);
      console.info(`énfasis alternado a ${n}: ${Math.round(ms)} ms`);
      expect(ms).toBeLessThan(3000);
    }
  });
});

describe("RichText por tramos: equivalencia con el análisis del texto entero", () => {
  type Legal = Pick<Site["legal"], "returnWindow" | "returnWindowPendingText">;
  function whole(text: string, legal: Legal): string {
    return renderToStaticMarkup(renderWholeForTest({ text, legal }) as ReactNode) as string;
  }

  it("el HTML por tramos es idéntico al del texto entero en todo el corpus aceptado", () => {
    const fixtureTexts: string[] = [];
    collectTexts(demoSiteA, fixtureTexts);
    collectTexts(demoSiteB, fixtureTexts);
    let compared = 0;
    let differences = 0;
    for (const text of [...LITERAL_CORPUS, ...fixtureTexts, ...generatedCorpus(20000)]) {
      if (!schema.safeParse(text).success) continue;
      for (const legal of [PENDING, WITH_NUMBER]) {
        compared += 1;
        if (render(text, legal) !== whole(text, legal)) {
          differences += 1;
          expect(render(text, legal), JSON.stringify(text)).toBe(whole(text, legal));
        }
      }
    }
    console.info(`Equivalencia por tramos: ${compared} comparaciones, ${differences} diferencias`);
    expect(differences).toBe(0);
    expect(compared).toBeGreaterThan(2 * 9689);
  }, 120_000);

  const manual: Record<string, string> = {
    "lista suelta": "- uno\n\n- dos\n\n- tres",
    "lista numerada suelta": "1. uno\n\n2. dos\n\n3. tres",
    "lista seguida de párrafo": "- uno\n- dos\n\nPárrafo final.",
    "lista con continuación sangrada": "- uno\n\n  sigue uno\n\nFin",
    "cita de varios párrafos": "> uno\n>\n> dos\n\n> tres\n\nFin",
    "bloque cercado con líneas en blanco": "```\nuno\n\n\ndos\n```\n\nFin",
    "bloque cercado con tildes": "Antes\n\n~~~\nuno\n\ndos\n~~~\n\nFin",
    "título, párrafo, lista y párrafo": "# Título\n\nPárrafo uno\ncon dos líneas.\n\n- a\n- b\n\nCierre.",
    "separadores": "Uno\n\n---\n\nDos\n\n***\n\nTres",
    "saltos CRLF": "# Título\r\n\r\nUno\r\ndos\r\n\r\n- a\r\n- b\r\n\r\nFin",
    "plazo": "Devolución en {{returnWindow}} días.\n\n- vale {{returnWindow}}\n\n**{{return**Window}}**",
  };
  for (const [name, text] of Object.entries(manual)) {
    it(`caso a mano: ${name}`, () => {
      for (const legal of [PENDING, WITH_NUMBER]) {
        expect(render(text, legal), JSON.stringify(text)).toBe(whole(text, legal));
      }
    });
  }
});

describe("RichText por tramos: tiempos", () => {
  const P = "Texto normal de relleno.";
  /** Repite `unit` (separada por una línea en blanco y un párrafo) hasta `n` caracteres. */
  function chunked(unit: string, n: number, maxUnits = Infinity): string {
    const parts: string[] = [];
    let len = 0;
    let units = 0;
    while (len < n) {
      parts.push(units < maxUnits ? unit : P, P);
      len += (units < maxUnits ? unit.length : P.length) + P.length + 4;
      units += 1;
    }
    return parts.join("\n\n").slice(0, n);
  }
  /** Mejor de tres corridas: descarta el ruido de una máquina cargada o de la cobertura. */
  function ms(text: string): number {
    let best = Infinity;
    for (let i = 0; i < 3; i += 1) {
      const t0 = performance.now();
      render(text, WITH_NUMBER);
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  }

  const slow: Record<string, string> = {
    "setext con =": "a\n=\n".repeat(7500).trim(),
    "setext con ==": "a\n==\n".repeat(6000).trim(),
    "continuación perezosa": `- a\n${"b\n".repeat(14998)}`.trim(),
    "lista y continuación": `${"- a\n".repeat(1999)}${"b\n".repeat(11000)}`.trim(),
  };
  for (const [name, text] of Object.entries(slow)) {
    it(`hallazgo «${name}» sin pasar por el esquema: menos de 1 s`, () => {
      const t = ms(text);
      console.info(`hallazgo ${name}: ${Math.round(t)} ms`);
      expect(t).toBeLessThan(1000);
    });
  }

  // Tramos de casi `maxChunkLength` caracteres: lo máximo que pasa el tope de tramo.
  // (se descuenta el párrafo previo, al que se une una lista que empieza tras él)
  const C = RICH_TEXT_LIMITS.maxChunkLength - 60;
  const worst: Record<string, string> = {
    "setext con =, tramos máximos": chunked("a\n=\n".repeat(Math.floor(C / 4)).trim(), 30000),
    "setext con ==, tramos máximos": chunked("a\n==\n".repeat(Math.floor(C / 5)).trim(), 30000),
    "continuación perezosa, tramos máximos": chunked(`- a\n${"b\n".repeat(Math.floor((C - 4) / 2))}`.trim(), 30000),
    "lista de ítems por tramo (2 000 en total)": chunked("- a\n".repeat(Math.floor(C / 4)).trim(), 30000, 2),
    "lista y continuación por tramo": chunked(`${"- a\n".repeat(100)}${"b\n".repeat(Math.floor((C - 400) / 2))}`.trim(), 30000),
  };
  for (const [name, text] of Object.entries(worst)) {
    it(`peor caso que pasa los topes «${name}»: menos de 15 s a 30 000`, () => {
      expect(text.length).toBe(30000);
      expect(richTextComplexityIssue(text)).toBeNull();
      const t = ms(text);
      console.info(`peor caso ${name}: ${Math.round(t)} ms`);
      // El valor medido suelto es cercano a 1 s (unos 2 s en el CI). El margen de 15 s cubre la cobertura
      // y una máquina cargada; la regresión que importa la vigilan las pruebas de los textos del hallazgo (< 1 s).
      expect(t).toBeLessThan(15000);
      expect(render(text)).not.toMatch(/^<div class="prosa"><p>[^<]*<\/p><\/div>$/);
    }, 60_000);
  }
});
