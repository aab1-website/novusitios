import { canonicalJson } from "@novusitios/esquema";
import { sha256Hex } from "@novusitios/esquema/hash";
import { describe, expect, it } from "vitest";
import { versionOf } from "./version.ts";

const parts = { config: "{}", revision: "a".repeat(64), catalogo: "b".repeat(64), medios: "c".repeat(64) };

describe("versionOf", () => {
  it("es el SHA-256 de los cuatro hashes", () => {
    const expected = sha256Hex(canonicalJson({ v: 1, config: sha256Hex("{}"), site: parts.revision, catalog: parts.catalogo, media: parts.medios }));
    expect(versionOf(parts)).toBe(expected);
  });

  it("cambia si cambia cualquiera de ellos", () => {
    const changed = { config: '{"a":1}', revision: "d".repeat(64), catalogo: "d".repeat(64), medios: "d".repeat(64) };
    for (const [key, value] of Object.entries(changed)) expect(versionOf({ ...parts, [key]: value }), key).not.toBe(versionOf(parts));
  });
});
