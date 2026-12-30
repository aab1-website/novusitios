// El hash del contenido y la versión publicada tienen un solo cálculo en el repositorio: el de `@novusitios/esquema`.
import type { Firestore } from "@google-cloud/firestore";
import { demoCommerceA } from "@novusitios/comercio/fixtures";
import { canonicalJson } from "@novusitios/esquema";
import { demoSiteA } from "@novusitios/esquema/fixtures";
import { hashJson, hashSite, snapshotVersion } from "@novusitios/esquema/hash";
import { describe, expect, it } from "vitest";
import { createContent, MAX_CONTENT_BYTES, readContent } from "./contenido.ts";
import type { ContentKind } from "./modelo.ts";
import { versionOf } from "./version.ts";

/** Doble mínimo de Firestore: anota lo que `createContent` intenta crear. */
function fakeDb(databaseId = "sitio-demo-a") {
  const created: { path: string; json: string }[] = [];
  const db = {
    databaseId,
    collection: (kind: string) => ({
      doc: (id: string) => ({
        create: async ({ json }: { json: string }) => void created.push({ path: `${kind}/${id}`, json }),
      }),
    }),
  } as unknown as Firestore;
  return { db, created };
}

const create = (db: Firestore, kind: ContentKind, value: unknown) =>
  createContent(db, kind, { tenantId: "demo-a", value, createdBy: "operador-prueba", note: "prueba" });

describe("un solo cálculo", () => {
  it("el contenido se guarda como JSON canónico y se identifica con hashJson", async () => {
    const { db, created } = fakeDb();
    const { hash } = await create(db, "catalogos", demoCommerceA);
    expect(hash).toBe(hashJson(demoCommerceA));
    expect(created).toEqual([{ path: `catalogos/${hash}`, json: canonicalJson(demoCommerceA, { allowNull: true }) }]);
    expect(JSON.parse(created[0]!.json)).toEqual(demoCommerceA);
    expect((await create(db, "revisiones", demoSiteA)).hash).toBe(hashSite(demoSiteA));
  });

  it("la versión es la de snapshotVersion", () => {
    const config = canonicalJson({ tenantId: "demo-a" });
    const parts = { revision: hashSite(demoSiteA), catalogo: hashJson(demoCommerceA), medios: hashJson({}) };
    expect(versionOf({ config, ...parts })).toBe(
      snapshotVersion({ config: hashJson({ tenantId: "demo-a" }), site: parts.revision, catalog: parts.catalogo, media: parts.medios }),
    );
  });

  it("rechaza antes de escribir lo que no es canónico", async () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const invalid = [1.5, Number.MAX_SAFE_INTEGER + 1, "e\u0301", "\ud800", [undefined], new Array(1), new Date(0), () => 0, { [Symbol("s")]: 1 }, cyclic];
    const { db, created } = fakeDb();
    for (const [index, value] of invalid.entries()) await expect(create(db, "catalogos", { value }), String(index)).rejects.toThrow();
    expect(created).toEqual([]);
  });
});

describe("forma del registro de medios", () => {
  const ref = `med_${"a".repeat(64)}`;
  const entry = { width: 640, height: 480, alt: "" };

  it("admite el vacío y las entradas completas", async () => {
    const { db } = fakeDb();
    await expect(create(db, "medios", {})).resolves.toMatchObject({ created: true });
    await expect(create(db, "medios", { [ref]: entry })).resolves.toMatchObject({ created: true });
  });

  it("rechaza antes de escribir cualquier otra forma", async () => {
    const invalid = [
      [],
      "medios",
      { logo: entry },
      { [ref]: { width: 640, height: 480 } },
      { [ref]: { ...entry, width: 0 } },
      { [ref]: { ...entry, alt: " con espacios " } },
      { [ref]: { ...entry, src: "/x.png" } },
    ];
    const { db, created } = fakeDb();
    for (const [index, value] of invalid.entries()) {
      await expect(create(db, "medios", value), String(index)).rejects.toThrow("El registro de medios no cumple el esquema");
    }
    expect(created).toEqual([]);
  });
});

describe("forma del catálogo y del sitio", () => {
  it("rechaza antes de escribir un catálogo que no lo es", async () => {
    const { db, created } = fakeDb();
    const invalid = [demoSiteA, [], "catalogo", null, {}, { categories: [] }, { categories: [], products: {} }, { categories: [], products: [], extra: [] }];
    for (const [index, value] of invalid.entries()) {
      await expect(create(db, "catalogos", value), String(index)).rejects.toThrow("El catálogo debe ser un objeto");
    }
    expect(created).toEqual([]);
  });

  it("rechaza antes de escribir una revisión que no es un sitio", async () => {
    const { db, created } = fakeDb();
    for (const [index, value] of [demoCommerceA, [], {}, { ...demoSiteA, extra: 1 }].entries()) {
      await expect(create(db, "revisiones", value), String(index)).rejects.toThrow("El sitio no cumple el esquema");
    }
    expect(created).toEqual([]);
  });
});

describe("base del comercio", () => {
  it("no escribe ni lee en la base de otro comercio", async () => {
    for (const base of ["sitio-demo-b", "plataforma-publicacion", "(default)"]) {
      const { db, created } = fakeDb(base);
      await expect(create(db, "catalogos", demoCommerceA), base).rejects.toThrow("La base no es de este comercio");
      await expect(readContent(db, "catalogos", "demo-a", "0".repeat(64)), base).rejects.toThrow("La base no es de este comercio");
      expect(created).toEqual([]);
    }
  });

  it("ningún identificador de documento admite «/»", async () => {
    const { db, created } = fakeDb("sitio-demo-a/x");
    await expect(createContent(db, "medios", { tenantId: "demo-a/x", value: {}, createdBy: "operador-prueba", note: "prueba" })).rejects.toThrow("no es de este comercio");
    await expect(readContent(fakeDb().db, "medios", "demo-a", `${"0".repeat(62)}/a`)).rejects.toThrow("Hash inválido");
    expect(created).toEqual([]);
  });
});

describe("identidad de quien escribe", () => {
  it("rechaza antes de escribir un identificador sin el formato", async () => {
    const { db, created } = fakeDb();
    for (const createdBy of ["", "ab", "con espacio", "operador\n", "a/b/c", "ñandú", "x".repeat(129)]) {
      const attempt = createContent(db, "medios", { tenantId: "demo-a", value: {}, createdBy, note: "prueba" });
      await expect(attempt, createdBy).rejects.toThrow("Identificador de quien hace el cambio inválido");
    }
    expect(created).toEqual([]);
  });
});

describe("comprobaciones de createContent", () => {
  it("el tope se mide en bytes, no en caracteres", async () => {
    const { db, created } = fakeDb();
    const value = { categories: [], products: ["ñ".repeat(MAX_CONTENT_BYTES / 2)] };
    expect(canonicalJson(value).length).toBeLessThan(MAX_CONTENT_BYTES);
    await expect(create(db, "catalogos", value)).rejects.toThrow("supera 900000 bytes");
    expect(created).toEqual([]);
  });

  it("no da por creado un documento igual que declara otro comercio", async () => {
    const existing = { v: 1, tenantId: "demo-b", json: "{}", bytes: 2, creadoPor: "operador-prueba", nota: "prueba" };
    const db = {
      databaseId: "sitio-demo-a",
      collection: () => ({
        doc: () => ({
          create: () => Promise.reject(Object.assign(new Error("ALREADY_EXISTS"), { code: 6 })),
          get: async () => ({ data: () => existing }),
        }),
      }),
    } as unknown as Firestore;
    await expect(create(db, "medios", {})).rejects.toThrow("Ya existe un documento distinto");
  });
});
