import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SiteObjectSchema } from "./site.ts";

describe("SiteObjectSchema", () => {
  it("se convierte a JSON Schema sin errores (no usa transformaciones)", () => {
    const json = z.toJSONSchema(SiteObjectSchema, { io: "input", unrepresentable: "throw" });
    expect(json).toHaveProperty("properties.routes");
  });
});
