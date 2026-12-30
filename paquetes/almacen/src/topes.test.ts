import { describe, expect, it } from "vitest";
import type { Firestore } from "@google-cloud/firestore";
import { createContent, MAX_CONTENT_BYTES, readContent } from "./contenido.ts";
import { MAX_CONTENT_RECORDS, shapeProblem, tooManyRecords } from "./modelo.ts";

// Topes de tamaño antes de validar o interpretar el contenido.

const catalog = (count: number) => ({ categories: [], products: Array<number>(count).fill(0) });

describe("topes de contenido", () => {
  it("cuenta los registros de catálogo y de medios", () => {
    expect(tooManyRecords("catalogos", catalog(MAX_CONTENT_RECORDS))).toBe(false);
    expect(tooManyRecords("catalogos", catalog(MAX_CONTENT_RECORDS + 1))).toBe(true);
    expect(tooManyRecords("medios", Object.fromEntries(Array.from({ length: MAX_CONTENT_RECORDS + 1 }, (_, i) => [i, 0])))).toBe(true);
    expect(shapeProblem("catalogos", catalog(MAX_CONTENT_RECORDS + 1))).toBe(`El contenido supera ${MAX_CONTENT_RECORDS} registros`);
  });

  it("no crea un catálogo con demasiados registros", async () => {
    const db = { databaseId: "sitio-demo-a" } as Firestore;
    await expect(createContent(db, "catalogos", { tenantId: "demo-a", value: catalog(20_000), createdBy: "operador-prueba", note: "prueba" })).rejects.toThrow("registros");
  });

  it("no interpreta un documento guardado que supere el tope de bytes", async () => {
    const json = JSON.stringify("a".repeat(MAX_CONTENT_BYTES));
    const data = { v: 1, tenantId: "demo-a", json, bytes: 1, creadoPor: "operador-prueba", nota: "prueba" };
    const db = { databaseId: "sitio-demo-a", collection: () => ({ doc: () => ({ get: async () => ({ exists: true, data: () => data }) }) }) } as unknown as Firestore;
    await expect(readContent(db, "catalogos", "demo-a", "0".repeat(64))).rejects.toThrow("supera");
  });
});
