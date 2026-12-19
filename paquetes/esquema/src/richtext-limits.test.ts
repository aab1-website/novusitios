import { describe, expect, it } from "vitest";
import { RICH_TEXT_LIMITS, richText, richTextComplexityIssue } from "./primitives.ts";

const schema = richText(8000);

describe("richTextComplexityIssue: topes del texto con formato", () => {
  it("expone los topes congelados", () => {
    expect(RICH_TEXT_LIMITS).toEqual({
      maxBlockDepth: 4,
      maxDelimiterRun: 32,
      maxDelimiterCount: 2000,
      maxBlockMarkerCount: 2000,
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

  it("racha de delimitadores: 32 pasa y 33 falla", () => {
    expect(richTextComplexityIssue(`${"*".repeat(32)}a`)).toBeNull();
    expect(richTextComplexityIssue(`${"_".repeat(33)}a`)).toBe("delimiter-run");
    expect(richTextComplexityIssue(`${"*_".repeat(16)}a`)).toBeNull();
    expect(richTextComplexityIssue(`${"*_".repeat(16)}*a`)).toBe("delimiter-run");
  });

  it("total de delimitadores: 2 000 pasa y 2 001 falla", () => {
    expect(richTextComplexityIssue("a*".repeat(2000))).toBeNull();
    expect(richTextComplexityIssue("a*".repeat(2001))).toBe("delimiter-count");
  });

  it("total de marcadores de bloque: 2 000 pasa y 2 001 falla", () => {
    expect(richTextComplexityIssue(Array(2000).fill("- a").join("\n"))).toBeNull();
    expect(richTextComplexityIssue(Array(2001).fill("- a").join("\n"))).toBe("block-marker-count");
    expect(richTextComplexityIssue(Array(500).fill("1. 1. 1. 1. a").join("\n"))).toBeNull();
    expect(richTextComplexityIssue(Array(501).fill("1. 1. 1. 1. a").join("\n"))).toBe("block-marker-count");
    expect(richTextComplexityIssue(`${Array(2000).fill("> a").join("\n")}\n    - c`)).toBe("block-marker-count");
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
    "demasiados marcadores": Array(2001).fill("-").join("\n"),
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
