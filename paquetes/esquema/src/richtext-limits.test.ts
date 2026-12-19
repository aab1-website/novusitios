import { describe, expect, it } from "vitest";
import { RICH_TEXT_LIMITS, richText, richTextComplexityIssue, splitRichTextChunks } from "./primitives.ts";

const schema = richText(8000);

describe("richTextComplexityIssue: topes del texto con formato", () => {
  it("expone los topes congelados", () => {
    expect(RICH_TEXT_LIMITS).toEqual({
      maxBlockDepth: 4,
      maxDelimiterRun: 64,
      maxDelimiterCount: 2000,
      maxBlockMarkerCount: 2000,
      maxChunkLength: 4000,
      maxRenderLength: 30000,
    });
    expect(Object.isFrozen(RICH_TEXT_LIMITS)).toBe(true);
  });

  it("profundidad de bloque: 4 pasa y 5 falla", () => {
    expect(richTextComplexityIssue("> > > > a")).toBeNull();
    expect(richTextComplexityIssue(">>>> a")).toBeNull();
    expect(richTextComplexityIssue("1. 1. 1. 1. a")).toBeNull();
    expect(richTextComplexityIssue("> > > > > a")).toBe("block-depth");
    expect(richTextComplexityIssue(">>>>> a")).toBe("block-depth");
    expect(richTextComplexityIssue("- - - - - a")).toBe("block-depth");
    expect(richTextComplexityIssue("1) 1. - + * a")).toBe("block-depth");
    expect(richTextComplexityIssue("x\n  > - 1. > a")).toBeNull();
    expect(richTextComplexityIssue("x\n  > - 1. > > a")).toBe("block-depth");
  });

  it("racha de delimitadores: 64 pasa y 65 falla", () => {
    expect(richTextComplexityIssue(`${"*".repeat(64)}a`)).toBeNull();
    expect(richTextComplexityIssue(`${"_".repeat(65)}a`)).toBe("delimiter-run");
    expect(richTextComplexityIssue(`${"*_".repeat(32)}a`)).toBeNull();
    expect(richTextComplexityIssue(`${"*_".repeat(32)}*a`)).toBe("delimiter-run");
    expect(schema.safeParse(`Firma del cliente: ${"_".repeat(40)}`).success).toBe(true);
    expect(schema.safeParse(`Antes\n\n${"*".repeat(40)}\n\nDespués`).success).toBe(true);
  });

  it("total de delimitadores: 2 000 pasa y 2 001 falla", () => {
    expect(richTextComplexityIssue(["a*".repeat(1000), "a*".repeat(1000)].join("\n\n"))).toBeNull();
    expect(richTextComplexityIssue(["a*".repeat(1000), "a*".repeat(1001)].join("\n\n"))).toBe("delimiter-count");
  });

  it("total de marcadores de bloque: 2 000 pasa y 2 001 falla", () => {
    const unit = (marks: string): string => `${marks}a\n\nb`;
    expect(richTextComplexityIssue(Array(2000).fill(unit("- ")).join("\n\n"))).toBeNull();
    expect(richTextComplexityIssue(Array(2001).fill(unit("- ")).join("\n\n"))).toBe("block-marker-count");
    expect(richTextComplexityIssue(Array(500).fill(unit("1. 1. 1. 1. ")).join("\n\n"))).toBeNull();
    expect(richTextComplexityIssue(Array(501).fill(unit("1. 1. 1. 1. ")).join("\n\n"))).toBe("block-marker-count");
    expect(richTextComplexityIssue(`${Array(2000).fill(unit("> ")).join("\n\n")}\n\n    - c`)).toBe("block-marker-count");
  });

  it("textos normales pasan", () => {
    expect(richTextComplexityIssue("***negrita cursiva***")).toBeNull();
    expect(richTextComplexityIssue("- uno\n  - dos\n    - tres\n- cuatro")).toBeNull();
    expect(richTextComplexityIssue("> Cita\n> - a\n> - b")).toBeNull();
    expect(richTextComplexityIssue("Nombre: ________")).toBeNull();
    expect(richTextComplexityIssue("1999. un año\n2.5 litros\n-no es lista")).toBeNull();
    expect(richTextComplexityIssue("")).toBeNull();
  });
});

describe("richText rechaza los textos que cuelgan el intérprete", () => {
  const rejected: Record<string, string> = {
    "citas anidadas": `${">".repeat(4500)} a`,
    "listas anidadas": `${"- ".repeat(3999)}a`,
    "asteriscos": `${"*".repeat(4000)}a${"*".repeat(3000)}`,
    "énfasis alternado": `${"_*".repeat(3999)}a`,
    "demasiados marcadores": Array(2001).fill("-").join("\n\n"),
  };
  for (const [name, text] of Object.entries(rejected)) {
    it(name, () => {
      expect(text.length).toBeLessThanOrEqual(8000);
      const result = schema.safeParse(text);
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).toContain("Demasiada complejidad");
    });
  }

  it("acepta un texto normal con formato", () => {
    expect(schema.safeParse("***negrita cursiva***\n\n- uno\n  - dos\n    - tres\n\n> Cita\n> - a\n\nNombre: ________").success).toBe(true);
  });
});

describe("splitRichTextChunks", () => {
  it("parte en bloques de primer nivel y conserva listas, citas y continuaciones", () => {
    expect(splitRichTextChunks("a\n\nb")).toEqual(["a", "b"]);
    expect(splitRichTextChunks("a\n\n\n\nb\nc")).toEqual(["a", "b\nc"]);
    expect(splitRichTextChunks("- a\n\n- b\n\nc")).toEqual(["- a\n\n- b", "c"]);
    expect(splitRichTextChunks("1. a\n\n2. b")).toEqual(["1. a\n\n2. b"]);
    expect(splitRichTextChunks("> a\n\n> b\n\nc")).toEqual(["> a\n\n> b", "c"]);
    expect(splitRichTextChunks("- a\n\n  b\n\nc")).toEqual(["- a\n\n  b", "c"]);
    expect(splitRichTextChunks("a\n\n---\n\nb")).toEqual(["a", "---", "b"]);
  });

  it("no corta dentro de un bloque cercado", () => {
    expect(splitRichTextChunks("```\na\n\nb\n```\n\nc")).toEqual(["```\na\n\nb\n```", "c"]);
    expect(splitRichTextChunks("~~~~\na\n\n~~~\nb\n~~~~\n\nc")).toEqual(["~~~~\na\n\n~~~\nb\n~~~~", "c"]);
    expect(splitRichTextChunks("```\na\n\nb")).toEqual(["```\na\n\nb"]);
  });

  it("admite \\r\\n y \\r como saltos y descarta las líneas en blanco de los bordes", () => {
    expect(splitRichTextChunks("a\r\nb\r\n\r\nc\r\rd")).toEqual(["a\r\nb", "c", "d"]);
    expect(splitRichTextChunks("\n\n a\n\n")).toEqual([" a"]);
    expect(splitRichTextChunks("")).toEqual([]);
  });
});

describe("tope de tramo", () => {
  it("un bloque continuo de 4 000 caracteres pasa y de 4 001 falla", () => {
    expect(richTextComplexityIssue("a".repeat(4000))).toBeNull();
    expect(richTextComplexityIssue("a".repeat(4001))).toBe("chunk-length");
    expect(richTextComplexityIssue(`${"a".repeat(4000)}\n\n${"b".repeat(4000)}`)).toBeNull();
  });

  it("richText lo rechaza con un mensaje que dice qué hacer, y acepta el texto largo bien separado", () => {
    const bad = schema.safeParse("a\n=\n".repeat(1500).trim());
    expect(bad.success).toBe(false);
    expect(JSON.stringify(bad.error?.issues)).toContain("sepárelo con una línea en blanco");
    expect(schema.safeParse(Array(30).fill("a\n=\n".repeat(200).trim()).join("\n\n").slice(0, 8000)).success).toBe(true);
  });

  it("los textos lentos del hallazgo no pasan", () => {
    const slow = ["a\n=\n".repeat(7500).trim(), "a\n==\n".repeat(6000).trim(), `- a\n${"b\n".repeat(14998)}`.trim(), `${"- a\n".repeat(1999)}${"b\n".repeat(11000)}`.trim()];
    for (const text of slow) expect(richTextComplexityIssue(text), text.slice(0, 20)).not.toBeNull();
  });
});
