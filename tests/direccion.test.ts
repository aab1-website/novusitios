import { describe, expect, it } from "vitest";
import { decodeSearchHeader, encodeSearchHeader, isCanonicalQuery } from "@/lib/http/direccion";

describe("texto buscado en una cabecera", () => {
  it.each(["niño &%", "", "chal 🧣"])("ida y vuelta: %j", (q) => {
    const value = encodeSearchHeader(q);
    expect(value).toMatch(/^[\x20-\x7e]*$/);
    expect(decodeSearchHeader(value)).toBe(q);
  });

  it("un corte a mitad de un emoji no lanza", () => {
    const q = `${"a".repeat(399)}🧣`;
    expect(decodeSearchHeader(encodeSearchHeader(q))).toBe(`${"a".repeat(399)}\ufffd`);
  });

  it("un valor mal codificado o ausente cuenta como vacío", () => {
    expect(decodeSearchHeader("%E0%A4")).toBe("");
    expect(decodeSearchHeader(null)).toBe("");
  });
});

describe("consulta canónica", () => {
  it.each([
    ["", false, true],
    ["", true, true],
    ["_rsc=abc", true, true],
    ["_rsc=abc", false, false],
    ["_rsc=a&_rsc=b", true, false],
    ["_rsc=a&utm_source=x", true, false],
    ["q=chal", false, false],
  ])("%j (React: %s) es canónica: %s", (query, isRsc, expected) => {
    expect(isCanonicalQuery(new URLSearchParams(query), isRsc)).toBe(expected);
  });
});
