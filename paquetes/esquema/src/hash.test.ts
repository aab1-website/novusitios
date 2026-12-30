import { describe, expect, it } from "vitest";
import { canonicalJson } from "./canonical.ts";
import { demoSiteA, demoSiteB } from "./fixtures/index.ts";
import { hashJson, hashSite, mediaRefFromBytes, sha256Hex, snapshotVersion } from "./hash.ts";
import { parseSite } from "./parse.ts";
import { MediaRefSchema } from "./primitives.ts";

/** Generador pseudoaleatorio determinista (mulberry32) para barajar con semilla fija. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Reordena de forma recursiva las claves de todos los objetos. */
function shuffleKeys(value: unknown, rnd: () => number): unknown {
  if (Array.isArray(value)) return value.map((v) => shuffleKeys(v, rnd));
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value);
    for (let i = entries.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rnd() * (i + 1));
      [entries[i], entries[j]] = [entries[j]!, entries[i]!];
    }
    return Object.fromEntries(entries.map(([k, v]) => [k, shuffleKeys(v, rnd)]));
  }
  return value;
}

describe("hash", () => {
  it("E: SHA-256 de la cadena vacía", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("M1: referencia de medio de unos bytes conocidos", () => {
    const ref = mediaRefFromBytes(Buffer.from("NovuSitios"));
    expect(ref).toBe("med_6bd0cd1bfb8c16518b615825a8ac5312dfcfa9bfc21de02990e3b4349a5a9dc3");
    expect(MediaRefSchema.safeParse(ref).success).toBe(true);
  });

  it("V1: el SHA-256 del JSON canónico no depende del orden de las claves", () => {
    expect(sha256Hex(canonicalJson({ b: 2, a: 1 }))).toBe("43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777");
  });

  it("`hashJson` resume el JSON canónico y la versión de instantánea lleva su formato", () => {
    expect(hashJson({ b: 2, a: 1 })).toBe(sha256Hex('{"a":1,"b":2}'));
    const parts = { config: "1", site: "2", catalog: "3", media: "4" };
    expect(snapshotVersion(parts)).toBe(hashJson({ v: 1, ...parts }));
  });

  it("los hashes de los sitios de prueba no cambian", () => {
    expect(hashSite(demoSiteA)).toBe("23be5ce7a610dec79cddae6f357f4bdb55da448dfb31e977c84e9cca399deeab");
    expect(hashSite(demoSiteB)).toBe("b0fdb46faa3453b1e07b25b1a2f210502d3ca58e48d1bea1c0cdac74c6d4c84d");
  });

  it("`hashJson` distingue un `null` de una propiedad ausente y rechaza decimales", () => {
    expect(hashJson({ a: null })).not.toBe(hashJson({}));
    expect(() => hashJson({ a: 1.5 })).toThrow("enteros");
  });

  it("mismo contenido, mismo hash; otro carácter, otro hash", () => {
    expect(hashSite(structuredClone(demoSiteA))).toBe(hashSite(demoSiteA));
    expect(hashSite(demoSiteA)).not.toBe(hashSite(demoSiteB));
    const changed = structuredClone(demoSiteA);
    changed.brand.name = "Demo Telares B";
    expect(hashSite(changed)).not.toBe(hashSite(demoSiteA));
  });

  it("claves reordenadas de forma recursiva dan el mismo hash", () => {
    const shuffled = shuffleKeys(demoSiteA, seeded(42));
    expect(Object.keys(shuffled as object)).not.toEqual(Object.keys(demoSiteA));
    const parsed = parseSite(shuffled);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(hashSite(parsed.site)).toBe(hashSite(demoSiteA));
  });

  it("el hash se mantiene tras JSON.parse(JSON.stringify()), como en Firestore", () => {
    const parsed = parseSite(JSON.parse(JSON.stringify(demoSiteA)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(hashSite(parsed.site)).toBe(hashSite(demoSiteA));
  });
});
