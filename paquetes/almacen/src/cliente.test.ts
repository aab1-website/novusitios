import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient } from "./cliente.ts";

describe("createClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("rechaza un identificador de base con otro formato", () => {
    for (const databaseId of ["(default)", "sitio-demo-a/documents/x", "otra-base"]) {
      expect(() => createClient({ databaseId, env: "local", projectId: "demo-pruebas" }), databaseId).toThrow("Identificador de base inválido");
    }
  });

  it("no admite el emulador fuera del ambiente local", () => {
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    for (const env of ["staging", "production"] as const) {
      expect(() => createClient({ databaseId: "sitio-demo-a", env, projectId: "demo-pruebas" }), env).toThrow("FIRESTORE_EMULATOR_HOST");
    }
  });
});
