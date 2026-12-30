import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./cliente.ts";

const settings = vi.hoisted((): unknown[] => []);
vi.mock("@google-cloud/firestore", () => ({
  Firestore: class {
    constructor(options: unknown) {
      settings.push(options);
    }
  },
}));

describe("createClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("rechaza un identificador de base con otro formato", () => {
    for (const databaseId of ["(default)", "sitio-demo-a/documents/x", "otra-base"]) {
      expect(() => createClient({ databaseId, env: "local", projectId: "demo-pruebas" }), databaseId).toThrow("Identificador de base inválido");
    }
  });

  it("usa REST salvo con el emulador", () => {
    settings.length = 0;
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "");
    createClient({ databaseId: "sitio-demo-a", env: "staging", projectId: "demo-pruebas" });
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    createClient({ databaseId: "sitio-demo-a", env: "local" });
    expect(settings).toEqual([
      { databaseId: "sitio-demo-a", preferRest: true, projectId: "demo-pruebas" },
      { databaseId: "sitio-demo-a", preferRest: false },
    ]);
  });

  it("no admite el emulador fuera del ambiente local", () => {
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    for (const env of ["staging", "production"] as const) {
      expect(() => createClient({ databaseId: "sitio-demo-a", env, projectId: "demo-pruebas" }), env).toThrow("FIRESTORE_EMULATOR_HOST");
    }
  });
});
