import { describe, expect, it } from "vitest";
import { z } from "zod";
import { canonicalJson } from "./canonical.ts";
import { demoSiteA } from "./fixtures/index.ts";
import { hashSite, sha256Hex } from "./hash.ts";
import { SITE_MIGRATIONS, SchemaVersionError, migrateDocument, parseAnyVersion, type Migration } from "./migrations.ts";
import { plainText } from "./primitives.ts";
import { FooterSchema, SiteObjectSchema, ThemeSchema } from "./site.ts";

// Ejemplo ficticio: vive solo en la prueba para no publicar una v2 falsa.
const SiteV2Example = SiteObjectSchema.extend({
  schemaVersion: z.literal(2),
  footer: FooterSchema.omit({ copyright: true }).extend({ legalNotice: plainText(160) }),
  theme: ThemeSchema.extend({ headingCase: z.enum(["uppercase", "normal"]) }),
});

const exampleV1toV2: Migration = {
  from: 1,
  to: 2,
  description: "Renombra footer.copyright a footer.legalNotice y agrega theme.headingCase",
  migrate(doc) {
    const footer = { ...(doc.footer as Record<string, unknown>) };
    footer.legalNotice = footer.copyright;
    delete footer.copyright;
    return { ...doc, schemaVersion: 2, footer, theme: { ...(doc.theme as Record<string, unknown>), headingCase: "uppercase" } };
  },
};

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof SchemaVersionError) return e.code;
    throw e;
  }
  return "NO_ERROR";
}

describe("migrateDocument", () => {
  it("migra demoSiteA a una v2 válida sin mutar la entrada", () => {
    const input = deepFreeze(structuredClone(demoSiteA));
    const before = canonicalJson(input);
    const out = migrateDocument(input, [exampleV1toV2], 2);
    expect(canonicalJson(input)).toBe(before);
    const parsed = SiteV2Example.safeParse(out);
    expect(parsed.success).toBe(true);
    const footer = out.footer as Record<string, unknown>;
    expect(footer.legalNotice).toBe(demoSiteA.footer.copyright);
    expect("copyright" in footer).toBe(false);
  });

  it("es determinista y su hash difiere del de la v1", () => {
    const a = canonicalJson(migrateDocument(demoSiteA, [exampleV1toV2], 2));
    const b = canonicalJson(migrateDocument(demoSiteA, [exampleV1toV2], 2));
    expect(sha256Hex(a)).toBe(sha256Hex(b));
    expect(sha256Hex(a)).not.toBe(hashSite(demoSiteA));
  });

  it("devuelve una copia si la versión ya es la de destino", () => {
    const v2 = migrateDocument(demoSiteA, [exampleV1toV2], 2);
    const same = migrateDocument(v2, [exampleV1toV2], 2);
    expect(same).toEqual(v2);
    expect(same).not.toBe(v2);
    const v1 = migrateDocument(demoSiteA, [], 1);
    expect(v1).toEqual(demoSiteA);
    expect(v1).not.toBe(demoSiteA);
  });

  it("rechaza una versión mayor que el destino", () => {
    const v2 = migrateDocument(demoSiteA, [exampleV1toV2], 2);
    expect(codeOf(() => migrateDocument(v2, [exampleV1toV2], 1))).toBe("UNSUPPORTED_VERSION");
  });

  it("detecta una migración faltante", () => {
    expect(codeOf(() => migrateDocument(demoSiteA, [exampleV1toV2], 3))).toBe("MISSING_MIGRATION");
    expect(codeOf(() => migrateDocument(demoSiteA, [], 2))).toBe("MISSING_MIGRATION");
    const overshoot: Migration = { from: 1, to: 3, description: "salta", migrate: (d) => ({ ...d, schemaVersion: 3 }) };
    expect(codeOf(() => migrateDocument(demoSiteA, [overshoot], 2))).toBe("MISSING_MIGRATION");
  });

  it("detecta una salida con versión incorrecta", () => {
    const bad: Migration = { from: 1, to: 2, description: "no fija la versión", migrate: (d) => ({ ...d }) };
    expect(codeOf(() => migrateDocument(demoSiteA, [bad], 2))).toBe("BAD_MIGRATION_OUTPUT");
    const backwards: Migration = { from: 1, to: 1, description: "no avanza", migrate: (d) => ({ ...d }) };
    expect(codeOf(() => migrateDocument(demoSiteA, [backwards], 2))).toBe("BAD_MIGRATION_OUTPUT");
    const notObject = { from: 1, to: 2, description: "no devuelve objeto", migrate: () => [] as unknown as Record<string, unknown> } satisfies Migration;
    expect(codeOf(() => migrateDocument(demoSiteA, [notObject], 2))).toBe("BAD_MIGRATION_OUTPUT");
  });

  it("exige un schemaVersion entero", () => {
    const without: Record<string, unknown> = structuredClone(demoSiteA);
    delete without.schemaVersion;
    expect(codeOf(() => migrateDocument(without, [], 1))).toBe("MISSING_VERSION");
    expect(codeOf(() => migrateDocument({ ...demoSiteA, schemaVersion: "1" }, [], 1))).toBe("MISSING_VERSION");
    expect(codeOf(() => migrateDocument({ ...demoSiteA, schemaVersion: 1.5 }, [], 1))).toBe("MISSING_VERSION");
    expect(codeOf(() => migrateDocument([], [], 1))).toBe("MISSING_VERSION");
    expect(codeOf(() => migrateDocument(null, [], 1))).toBe("MISSING_VERSION");
  });
});

describe("parseAnyVersion", () => {
  it("devuelve ok: false, sin lanzar, ante una entrada no clonable", () => {
    const result = parseAnyVersion({ ...demoSiteA, extra: () => 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.path).toBe("");
  });

  it("no hay migraciones registradas mientras la versión vigente sea la 1", () => {
    expect(SITE_MIGRATIONS).toHaveLength(0);
  });

  it("acepta demoSiteA", () => {
    const result = parseAnyVersion(demoSiteA);
    expect(result.ok).toBe(true);
  });

  it("rechaza schemaVersion 2 con un issue en /schemaVersion", () => {
    const result = parseAnyVersion({ ...demoSiteA, schemaVersion: 2 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.map((i) => i.path)).toEqual(["/schemaVersion"]);
  });

  it("rechaza un documento sin versión con un issue en /schemaVersion", () => {
    const result = parseAnyVersion("no es un objeto");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.path).toBe("/schemaVersion");
  });
});
