import { demoCommerceA } from "@novusitios/comercio/fixtures";
import { canonicalJson } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { sha256Hex } from "@novusitios/esquema/hash";
import { describe, expect, it } from "vitest";
import { hashContent, serializeContent } from "./serializado.ts";

describe("serializeContent", () => {
  it("sin null, produce lo mismo que canonicalJson", () => {
    for (const value of [demoSiteA, demoSiteB, { b: [1, true, "x"], a: undefined, Z: {} }]) {
      expect(serializeContent(value)).toBe(canonicalJson(value));
    }
  });

  it("conserva los null, con las claves ordenadas", () => {
    expect(serializeContent({ b: null, a: [null, 2] })).toBe('{"a":[null,2],"b":null}');
    expect(JSON.parse(serializeContent(demoCommerceA))).toEqual(demoCommerceA);
    expect(hashContent({ a: null })).toBe(sha256Hex('{"a":null}'));
  });

  it("rechaza lo que no es canónico", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const invalid = [1.5, Number.MAX_SAFE_INTEGER + 1, "e\u0301", "\ud800", [undefined], new Array(1), new Date(0), () => 0, { [Symbol("s")]: 1 }, cyclic];
    for (const [index, value] of invalid.entries()) expect(() => serializeContent({ value }), String(index)).toThrow();
  });
});
