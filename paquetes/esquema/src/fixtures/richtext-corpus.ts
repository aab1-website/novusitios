// Corpus de textos con formato compartido por las pruebas del esquema y del render: ficticio, sin datos de comercios.

export const LITERAL_CORPUS: string[] = [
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
export function collectTexts(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const v of value) collectTexts(v, out);
  } else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if ((k === "body" || k === "answer") && typeof v === "string") out.push(v);
      else collectTexts(v, out);
    }
  }
}

export const FRAGMENTS = [
  "[", "]", "(", ")", "<", ">", ":", "/", "//", "\\", "!", "`", "*", "_", "&#58;", "&colon;", "\n", "\n\n", "> ", "- ",
  "    ", " ", '"', "'", "a", "r", "x@malo.example", "malo.example", "tel", "mailto", "javascript", "https", "/x/",
  "/y/z/", "#a", "[a](/x/)", "[r]:", "{{returnWindow}}",
];

/** Generador pseudoaleatorio mulberry32 de semilla fija. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generatedCorpus(count: number): string[] {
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
