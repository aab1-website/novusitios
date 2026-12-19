import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION, SUPPORTED_SCHEMA_VERSIONS } from "./index.ts";

describe("versión del esquema", () => {
  it("la versión actual es 1", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });
  it("las versiones soportadas son [1]", () => {
    expect(SUPPORTED_SCHEMA_VERSIONS).toEqual([1]);
  });
});
