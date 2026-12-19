import { describe, expect, it } from "vitest";
import { demoSiteA, demoSiteB } from "./fixtures/index.ts";
import { hashSite } from "./hash.ts";
import {
  MAX_SITE_CANONICAL_BYTES,
  canonicalSize,
  normalizeUnicode,
  parseSite,
  toJsonPointer,
} from "./parse.ts";
import { fromJsonPointer } from "./pointer.ts";
import { CURRENT_SCHEMA_VERSION } from "./site.ts";

describe("parseSite", () => {
  it("acepta demoSiteA y demoSiteB", () => {
    expect(parseSite(demoSiteA).ok).toBe(true);
    expect(parseSite(demoSiteB).ok).toBe(true);
  });

  it("rechaza una clave extra en la raíz", () => {
    const r = parseSite({ ...demoSiteA, extra: 1 });
    expect(r.ok).toBe(false);
  });

  it("rechaza schemaVersion 2", () => {
    const r = parseSite({ ...demoSiteA, schemaVersion: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.path === "/schemaVersion")).toBe(true);
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });

  it("rechaza un sitio sin routes", () => {
    const rest = Object.fromEntries(Object.entries(demoSiteA).filter(([k]) => k !== "routes"));
    const r = parseSite(rest);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.path === "/routes")).toBe(true);
  });

  it("acepta una entrada NFD y la devuelve en NFC con el mismo hash", () => {
    const nfd = structuredClone(demoSiteA);
    nfd.brand.name = "Café Demo";
    const nfc = structuredClone(demoSiteA);
    nfc.brand.name = "Café Demo";
    const r = parseSite(nfd);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.site.brand.name).toBe("Café Demo");
      expect(hashSite(r.site)).toBe(hashSite(nfc));
    }
    expect(nfd.brand.name).toBe("Café Demo");
  });

  it("da mensajes en español", () => {
    const rest = Object.fromEntries(Object.entries(demoSiteA).filter(([k]) => k !== "brand"));
    const r = parseSite(rest);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.find((i) => i.path === "/brand")?.message).toContain("se esperaba");
  });

  it("devuelve los issues de validaciones cruzadas con su puntero", () => {
    const site = structuredClone(demoSiteA);
    site.pages[1]!.id = "home";
    const r = parseSite(site);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toContainEqual({ path: "/pages/1/id", message: "El identificador de la página está repetido" });
  });

  it("rechaza un sitio de más de 900 KiB", () => {
    const site = structuredClone(demoSiteA);
    site.pages = Array.from({ length: 40 }, (_, i) => ({
      id: `p${i}`,
      path: i === 0 ? "/" : `/p${i}/`,
      seo: { index: true },
      blocks: Array.from({ length: 25 }, (_, j) => ({
        id: `b${i}-${j}`,
        type: "text" as const,
        body: Array(2).fill("a".repeat(3950)).join("\n\n"),
        align: "left" as const,
        showBrandLogo: false,
      })),
    }));
    site.navigation = [];
    site.legal.documents[0]!.body = "Texto de ejemplo.";
    site.footer.links = [];
    site.news = [];
    const r = parseSite(site);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toContainEqual({ path: "", message: "El sitio supera 900 KiB; divídalo" });
    expect(MAX_SITE_CANONICAL_BYTES).toBe(921_600);
  }, 20_000);

  it("un surrogate suelto da un issue en vez de una excepción", () => {
    const site = structuredClone(demoSiteA);
    site.brand.name = "a\uD800";
    const r = parseSite(site);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]?.path).toBe("/brand/name");
  });
});

describe("normalizeUnicode y canonicalSize", () => {
  it("normaliza claves y valores en profundidad sin mutar", () => {
    const input = { "café": ["á", { x: "ñ" }] };
    const out = normalizeUnicode(input);
    expect(out).toEqual({ "café": ["á", { x: "ñ" }] });
    expect(input["café"]![0]).toBe("á");
  });
  it("deja intactos números, null y objetos no planos", () => {
    const d = new Date(0);
    expect(normalizeUnicode(1)).toBe(1);
    expect(normalizeUnicode(null)).toBeNull();
    expect(normalizeUnicode(d)).toBe(d);
  });
  it("no se desborda ante un ciclo", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(() => normalizeUnicode(a)).not.toThrow();
  });
  it("canonicalSize cuenta bytes UTF-8", () => {
    expect(canonicalSize({ a: "é" })).toBe(new TextEncoder().encode('{"a":"é"}').length);
  });
});

describe("punteros JSON", () => {
  it("toJsonPointer escapa ~ y /", () => {
    expect(toJsonPointer(["a~b", "c/d", 2])).toBe("/a~0b/c~1d/2");
    expect(toJsonPointer([])).toBe("");
  });
  it("fromJsonPointer es la operación inversa", () => {
    expect(fromJsonPointer("/a~0b/c~1d/2")).toEqual(["a~b", "c/d", 2]);
    expect(fromJsonPointer("")).toEqual([]);
    expect(fromJsonPointer("/01")).toEqual(["01"]);
  });
});
