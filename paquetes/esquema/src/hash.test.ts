import { describe, expect, it } from "vitest";
import { MEDIA_REF_PATTERN, hashSite, mediaRefFromBytes, sha256Hex } from "./hash.ts";

describe("hash", () => {
  it("E: SHA-256 de la cadena vacía", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("M1: referencia de medio de unos bytes conocidos", () => {
    const ref = mediaRefFromBytes(Buffer.from("NovuSitios"));
    expect(ref).toBe("med_6bd0cd1bfb8c16518b615825a8ac5312dfcfa9bfc21de02990e3b4349a5a9dc3");
    expect(MEDIA_REF_PATTERN.test(ref)).toBe(true);
  });

  it("la expresión de referencia rechaza mayúsculas y largos distintos", () => {
    expect(MEDIA_REF_PATTERN.test(`med_${"A".repeat(64)}`)).toBe(false);
    expect(MEDIA_REF_PATTERN.test(`med_${"a".repeat(63)}`)).toBe(false);
    expect(MEDIA_REF_PATTERN.test(`${"a".repeat(64)}`)).toBe(false);
  });

  it("hashSite no depende del orden de las claves y cambia con el contenido", () => {
    expect(hashSite({ b: 2, a: 1 })).toBe("43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777");
    expect(hashSite({ a: 1, b: 2 })).toBe(hashSite({ b: 2, a: 1 }));
    expect(hashSite({ a: 1, b: 3 })).not.toBe(hashSite({ a: 1, b: 2 }));
  });

  it("el hash se mantiene tras JSON.parse(JSON.stringify())", () => {
    const doc = { z: [1, 2], a: { s: "café" } };
    expect(hashSite(JSON.parse(JSON.stringify(doc)))).toBe(hashSite(doc));
  });
});
