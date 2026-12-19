import { describe, expect, it } from "vitest";
import { BLOCK_TYPES } from "./blocks.ts";
import { demoSiteA, demoSiteB, fakeMediaRef } from "./fixtures/index.ts";
import { MediaRefSchema } from "./primitives.ts";

describe("datos de prueba", () => {
  it("no contienen datos de un comercio real", () => {
    const json = JSON.stringify([demoSiteA, demoSiteB]);
    // Las cadenas prohibidas se arman por partes para que este archivo tampoco las contenga.
    const forbidden = new RegExp(["walisu" + "ma", "alia" + "ga", "7676" + "7529", "2145" + "704", "4731" + "2f"].join("|"), "i");
    expect(json).not.toMatch(forbidden);
  });
  it("fakeMediaRef produce referencias válidas y distintas", () => {
    expect(MediaRefSchema.safeParse(fakeMediaRef(1)).success).toBe(true);
    expect(fakeMediaRef(255)).toBe(`med_${"0".repeat(62)}ff`);
    expect(fakeMediaRef(1)).not.toBe(fakeMediaRef(2));
  });
  it("demoSiteA usa los 17 tipos de bloque", () => {
    const used = new Set(demoSiteA.pages.flatMap((p) => p.blocks.map((b) => b.type)));
    expect([...used].sort()).toEqual([...BLOCK_TYPES].sort());
  });
  it("demoSiteB es distinto: otro tema, otra fuente y solo dos páginas", () => {
    expect(demoSiteB.pages.map((p) => p.path)).toEqual(["/", "/contacto/"]);
    expect(demoSiteB.theme.font).not.toBe(demoSiteA.theme.font);
    expect(demoSiteB.legal.returnWindow).toBe(15);
    expect(demoSiteA.legal.returnWindow).toBe("pending");
  });
});
