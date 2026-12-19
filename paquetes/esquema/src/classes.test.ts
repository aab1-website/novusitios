import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  PARAM_CLASS_RANK,
  PATH_CLASS_RULES,
  UnknownSchemaPathError,
  classOfChange,
  classOfPath,
  findUnclassifiedPatterns,
  findUnusedRules,
  pointerToPattern,
  ruleMatches,
  schemaPathPatterns,
} from "./classes.ts";
import { SiteObjectSchema } from "./site.ts";

describe("ninguna ruta sin clase", () => {
  const patterns = schemaPathPatterns();

  it("enumera los patrones del esquema", () => {
    expect(patterns.length).toBeGreaterThan(100);
    expect(patterns).toContain("/routes");
    expect(patterns.filter((p) => p.startsWith("/routes/"))).toHaveLength(7);
  });

  it("todo patrón del esquema tiene regla", () => {
    expect(findUnclassifiedPatterns(patterns, PATH_CLASS_RULES)).toEqual([]);
  });

  it("toda regla cubre al menos un patrón", () => {
    expect(findUnusedRules(patterns, PATH_CLASS_RULES)).toEqual([]);
  });

  it("no existe la regla comodín global", () => {
    const rules = PATH_CLASS_RULES.map((r) => r.pattern);
    expect(rules).not.toContain("/**");
    expect(rules).not.toContain("**");
  });

  it("prueba mutante: un campo nuevo sin regla se detecta", () => {
    const mutated = schemaPathPatterns(SiteObjectSchema.extend({ extra: z.strictObject({ x: z.string() }) }));
    const unclassified = findUnclassifiedPatterns(mutated, PATH_CLASS_RULES);
    expect(unclassified).toEqual(["/extra", "/extra/x"]);
  });

  it("memoriza la enumeración del esquema por defecto", () => {
    expect(schemaPathPatterns()).toBe(schemaPathPatterns());
  });

  it("devuelve un arreglo congelado: mutarlo no baja la clase de una ruta", () => {
    const patterns = schemaPathPatterns() as string[];
    expect(Object.isFrozen(patterns)).toBe(true);
    expect(() => patterns.pop()).toThrow(TypeError);
    expect(() => patterns.splice(0, patterns.length)).toThrow(TypeError);
    expect(classOfPath("/pages/-")).toBe("protected");
  });
});

describe("ruleMatches", () => {
  it("un asterisco coincide con un solo segmento", () => {
    expect(ruleMatches("/a/*/c", "/a/b/c")).toBe(true);
    expect(ruleMatches("/a/*/c", "/a/b/d/c")).toBe(false);
    expect(ruleMatches("/a/*/c", "/a/c")).toBe(false);
  });

  it("un ** final coincide con el nodo y sus descendientes", () => {
    expect(ruleMatches("/a/**", "/a")).toBe(true);
    expect(ruleMatches("/a/**", "/a/b/c")).toBe(true);
    expect(ruleMatches("/a/**", "/ab")).toBe(false);
  });

  it("sin ** exige la misma longitud", () => {
    expect(ruleMatches("/a", "/a/b")).toBe(false);
    expect(ruleMatches("/a/b", "/a")).toBe(false);
  });

  it("rechaza ** fuera de la última posición", () => {
    expect(() => ruleMatches("/a/**/b", "/a/x/b")).toThrow(/\*\*/);
  });
});

describe("pointerToPattern", () => {
  it("convierte índices y guion en asterisco", () => {
    expect(pointerToPattern("/pages/0/blocks/12/title")).toBe("/pages/*/blocks/*/title");
    expect(pointerToPattern("/pages/-")).toBe("/pages/*");
    expect(pointerToPattern("/pages/01/path")).toBe("/pages/01/path");
    expect(pointerToPattern("")).toBe("");
  });

  it("rechaza lo que no empieza con barra y los comodines literales", () => {
    expect(() => pointerToPattern("pages")).toThrow(UnknownSchemaPathError);
    expect(() => pointerToPattern("/pages/*/path")).toThrow(UnknownSchemaPathError);
  });

  it("admite «-» solo como último segmento", () => {
    expect(pointerToPattern("/pages/0/blocks/-")).toBe("/pages/*/blocks/*");
    expect(() => pointerToPattern("/pages/-/path")).toThrow(UnknownSchemaPathError);
    expect(() => classOfPath("/pages/-/path")).toThrow(UnknownSchemaPathError);
  });
});

describe("classOfPath", () => {
  const cases: [string, string][] = [
    ["/pages/0/blocks/1/title", "free"],
    ["/pages/0/path", "protected"],
    ["/pages/-", "protected"],
    ["/pages/0/blocks/-", "free"],
    ["/pages/0/seo/title", "protected"],
    ["/theme/colors/primary", "free"],
    ["/brand/name", "protected"],
    ["/contact/whatsapp", "protected"],
    ["/schemaVersion", "locked"],
    ["", "locked"],
    ["/routes", "protected"],
    ["/routes/shop", "protected"],
    ["/routes/productPrefix", "protected"],
    ["/systemPages/shop/title", "free"],
    ["/systemPages/shop/seo/title", "protected"],
  ];
  it.each(cases)("%s → %s", (pointer, expected) => {
    expect(classOfPath(pointer)).toBe(expected);
  });

  it.each(["/nope", "/pages/abc/path", "/pages/01/path", "pages", "/routes/nope"])("%s lanza UnknownSchemaPathError", (pointer) => {
    expect(() => classOfPath(pointer)).toThrow(UnknownSchemaPathError);
  });

  it("el error conserva el puntero", () => {
    try {
      classOfPath("/nope");
      expect.unreachable();
    } catch (e) {
      expect((e as UnknownSchemaPathError).pointer).toBe("/nope");
    }
  });
});

describe("classOfChange", () => {
  it("devuelve la clase más restrictiva", () => {
    expect(classOfChange(["/theme/colors/primary", "/brand/name"])).toBe("protected");
    expect(classOfChange(["/pages/0/blocks/1/title", "/routes/cart"])).toBe("protected");
    expect(classOfChange(["/theme/font"])).toBe("free");
    expect(classOfChange(["/theme/font", "/schemaVersion"])).toBe("locked");
  });

  it("lanza RangeError si no hay rutas", () => {
    expect(() => classOfChange([])).toThrow(RangeError);
  });
});

describe("las tablas exportadas no se pueden alterar en ejecución", () => {
  const sensitive = ["/pages/-", "/brand/name", "/routes/shop"];

  it("PARAM_CLASS_RANK está congelado", () => {
    expect(Object.isFrozen(PARAM_CLASS_RANK)).toBe(true);
    expect(() => {
      (PARAM_CLASS_RANK as Record<string, number>).protected = 0;
    }).toThrow(TypeError);
    for (const pointer of sensitive) expect(classOfPath(pointer)).toBe("protected");
  });

  it("PATH_CLASS_RULES y cada regla están congelados", () => {
    expect(Object.isFrozen(PATH_CLASS_RULES)).toBe(true);
    for (const rule of PATH_CLASS_RULES) {
      expect(Object.isFrozen(rule)).toBe(true);
      expect(() => {
        (rule as { class: string }).class = "free";
      }).toThrow(TypeError);
    }
    expect(() => {
      (PATH_CLASS_RULES as unknown[]).length = 0;
    }).toThrow(TypeError);
    for (const pointer of sensitive) expect(classOfPath(pointer)).toBe("protected");
  });
});

describe("la tabla de rutas se fija al cargar el módulo", () => {
  it("alterar el esquema después de importar no baja la clase de una ruta", async () => {
    vi.resetModules();
    const site = await import("./site.ts");
    const classes = await import("./classes.ts");
    // Ataque: quitar del esquema las rutas protegidas de una página antes del primer uso de `classOfPath`.
    const pageShape = site.SiteObjectSchema.shape.pages.element.shape as Record<string, unknown>;
    delete pageShape.path;
    delete pageShape.seo;
    expect(classes.classOfPath("/pages/-")).toBe("protected");
    expect(classes.classOfPath("/pages/0")).toBe("protected");
    expect(classes.classOfPath("/pages/0/path")).toBe("protected");
    vi.resetModules();
  });
});
