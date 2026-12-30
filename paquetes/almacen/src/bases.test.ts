import { describe, expect, it } from "vitest";
import { contentDatabaseId, isContentDatabaseOf, isDatabaseId, PUBLICATION_DATABASE, STATE_DATABASE } from "./bases.ts";

describe("bases", () => {
  it("nombra una base por comercio, distinta de las de la plataforma", () => {
    expect(contentDatabaseId("demo-a")).toBe("sitio-demo-a");
    expect([PUBLICATION_DATABASE, STATE_DATABASE]).toEqual(["plataforma-publicacion", "plataforma-estado"]);
  });

  it("rechaza identificadores que no son de un comercio", () => {
    for (const id of ["", "a", "demo--a", "Demo-a", "demo-a/x", "demo-a-"]) {
      expect(() => contentDatabaseId(id), id).toThrow();
      expect(isContentDatabaseOf(id, `sitio-${id}`), id).toBe(false);
    }
  });

  it("reconoce solo el formato de sus bases", () => {
    for (const id of [PUBLICATION_DATABASE, STATE_DATABASE, "sitio-demo-a", "sitio-demo-a--r12"]) expect(isDatabaseId(id), id).toBe(true);
    for (const id of ["", "(default)", "otra", "sitio-", "sitio-demo-a/x", "sitio-Demo", "sitio-demo-a--r0", "plataforma-otra"]) expect(isDatabaseId(id), id).toBe(false);
  });

  it("admite la base propia y sus restauraciones, y ninguna otra", () => {
    for (const base of ["sitio-demo-a", "sitio-demo-a--r1", "sitio-demo-a--r999"]) expect(isContentDatabaseOf("demo-a", base), base).toBe(true);
    for (const base of ["sitio-demo-b", "sitio-demo-ab", "sitio-demo-a--r0", "sitio-demo-a--r1000", "sitio-demo-a--r1x", "sitio-demo-a-r1", "plataforma-publicacion"]) {
      expect(isContentDatabaseOf("demo-a", base), base).toBe(false);
    }
  });
});
