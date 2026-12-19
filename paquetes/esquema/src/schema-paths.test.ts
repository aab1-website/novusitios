import { describe, expect, it } from "vitest";
import { z } from "zod";
import { enumerateJsonSchemaPaths } from "./schema-paths.ts";

describe("enumerateJsonSchemaPaths", () => {
  it("enumera propiedades y elementos de arreglo, ordenados y sin la raíz", () => {
    const schema = z.toJSONSchema(z.strictObject({ b: z.array(z.strictObject({ x: z.string() })), a: z.string() }), { io: "input" });
    expect(enumerateJsonSchemaPaths(schema)).toEqual(["/a", "/b", "/b/*", "/b/*/x"]);
  });

  it("fusiona las opciones de una unión en el mismo puntero", () => {
    const schema = z.toJSONSchema(
      z.strictObject({
        u: z.discriminatedUnion("type", [z.strictObject({ type: z.literal("p"), x: z.string() }), z.strictObject({ type: z.literal("q"), y: z.string() })]),
      }),
      { io: "input" },
    );
    expect(enumerateJsonSchemaPaths(schema)).toEqual(["/u", "/u/type", "/u/x", "/u/y"]);
  });

  it("escapa ~ y / en las claves", () => {
    const schema = z.toJSONSchema(z.strictObject({ "a/b~c": z.string() }), { io: "input" });
    expect(enumerateJsonSchemaPaths(schema)).toEqual(["/a~1b~0c"]);
  });

  it("falla cerrado ante un $ref", () => {
    expect(() => enumerateJsonSchemaPaths({ type: "object", properties: { a: { $ref: "#/x" } } })).toThrow(/\$ref/);
  });

  it("rechaza tuplas y diccionarios, y tolera entradas que no son esquemas", () => {
    expect(() => enumerateJsonSchemaPaths({ prefixItems: [{}] })).toThrow(/prefixItems/);
    expect(() => enumerateJsonSchemaPaths({ additionalProperties: { type: "string" } })).toThrow(/diccionario/);
    expect(enumerateJsonSchemaPaths(true)).toEqual([]);
  });
});
