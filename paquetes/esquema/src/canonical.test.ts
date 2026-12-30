import { describe, expect, it } from "vitest";
import { CANONICAL_MAX_DEPTH, CanonicalJsonError, canonicalJson } from "./canonical.ts";
import type { CanonicalErrorCode } from "./canonical.ts";
import { sha256Hex } from "./hash.ts";

describe("vectores canónicos", () => {
  const vectors: { name: string; input: unknown; canonical: string; hash: string }[] = [
    { name: "V1", input: { b: 2, a: 1 }, canonical: '{"a":1,"b":2}', hash: "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777" },
    {
      name: "V2",
      input: { z: [3, 1, 2], "ñ": "café", a: { y: true, x: false } },
      canonical: '{"a":{"x":false,"y":true},"z":[3,1,2],"ñ":"café"}',
      hash: "b045bdb7a844ddc18bec3c62d30594603db42848278c2c42c5f7f53c01f57157",
    },
    {
      name: "V3",
      input: { s: 'línea\n"comillas" \\ \u0001 / \u{1F600}' },
      canonical: '{"s":"línea\\n\\"comillas\\" \\\\ \\u0001 / 😀"}',
      hash: "bbedbc724de47daddf19d5561588ca1cdba0c88342eb52666127ad82d4c47d2f",
    },
    { name: "V4", input: {}, canonical: "{}", hash: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a" },
    { name: "V5", input: { a: 1, b: undefined }, canonical: '{"a":1}', hash: "015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862" },
    {
      name: "V6",
      input: { n: -0, m: 9007199254740991, k: [] },
      canonical: '{"k":[],"m":9007199254740991,"n":0}',
      hash: "8fc0f5bde084e469395b136bd3367c24ce3b1e54505324d87d2e6d24c29bf89b",
    },
    {
      name: "V7",
      input: { B: 1, a: 2, _: 3, "á": 4 },
      canonical: '{"B":1,"_":3,"a":2,"á":4}',
      hash: "45ad0c4d2f8935e328c8c8077b11a011766691de624521f46ebe9cce834accde",
    },
  ];

  for (const v of vectors) {
    it(`${v.name}: forma canónica y SHA-256`, () => {
      const out = canonicalJson(v.input);
      expect(out).toBe(v.canonical);
      expect(sha256Hex(out)).toBe(v.hash);
    });
  }
});

function nested(levels: number): unknown {
  let value: unknown = [];
  for (let i = 1; i < levels; i += 1) value = [value];
  return value;
}

function catchError(fn: () => unknown): CanonicalJsonError {
  try {
    fn();
  } catch (error) {
    if (error instanceof CanonicalJsonError) return error;
    throw error;
  }
  throw new Error("Se esperaba un CanonicalJsonError");
}

describe("errores", () => {
  const cases: { name: string; input: unknown; code: CanonicalErrorCode; path: string }[] = [
    { name: "null", input: { a: null }, code: "NULL_VALUE", path: "/a" },
    { name: "undefined en arreglo", input: [1, undefined], code: "UNDEFINED_IN_ARRAY", path: "/1" },
    { name: "decimal", input: { a: 1.5 }, code: "NON_INTEGER_NUMBER", path: "/a" },
    { name: "NaN", input: { a: Number.NaN }, code: "NON_INTEGER_NUMBER", path: "/a" },
    { name: "entero inseguro", input: { a: 2 ** 53 }, code: "UNSAFE_INTEGER", path: "/a" },
    { name: "valor no NFC", input: { a: "café" }, code: "NON_NFC_STRING", path: "/a" },
    { name: "clave no NFC", input: { "café": 1 }, code: "NON_NFC_STRING", path: "/café" },
    { name: "sustituto suelto", input: { a: "\uD800" }, code: "LONE_SURROGATE", path: "/a" },
    { name: "Date", input: { a: new Date() }, code: "UNSUPPORTED_TYPE", path: "/a" },
    { name: "bigint", input: { a: BigInt(1) }, code: "UNSUPPORTED_TYPE", path: "/a" },
    { name: "65 arreglos anidados", input: nested(65), code: "TOO_DEEP", path: `${"/0".repeat(64)}` },
  ];

  for (const c of cases) {
    it(`${c.name} da ${c.code}`, () => {
      const error = catchError(() => canonicalJson(c.input));
      expect(error.code).toBe(c.code);
      expect(error.path).toBe(c.path);
    });
  }

  it("64 niveles de anidación son admitidos", () => {
    expect(canonicalJson(nested(CANONICAL_MAX_DEPTH))).toBe(`${"[".repeat(64)}${"]".repeat(64)}`);
  });

  it("undefined en la raíz es UNSUPPORTED_TYPE con ruta vacía", () => {
    const error = catchError(() => canonicalJson(undefined));
    expect(error.code).toBe("UNSUPPORTED_TYPE");
    expect(error.path).toBe("");
  });

  it("un hueco en un arreglo es UNDEFINED_IN_ARRAY", () => {
    expect(catchError(() => canonicalJson([1, , 3])).code).toBe("UNDEFINED_IN_ARRAY");
  });

  it("rechaza claves símbolo, funciones y prototipos propios", () => {
    expect(catchError(() => canonicalJson({ [Symbol("s")]: 1 })).code).toBe("UNSUPPORTED_TYPE");
    expect(catchError(() => canonicalJson({ f: () => 1 })).code).toBe("UNSUPPORTED_TYPE");
    expect(catchError(() => canonicalJson(new Map())).code).toBe("UNSUPPORTED_TYPE");
  });

  it("escapa ~ y / en la ruta del error", () => {
    expect(catchError(() => canonicalJson({ "a/b~c": null })).path).toBe("/a~1b~0c");
  });
});

describe("propiedades", () => {
  it("admite objetos sin prototipo y booleanos", () => {
    const o = Object.create(null) as Record<string, unknown>;
    o.b = true;
    o.a = false;
    expect(canonicalJson(o)).toBe('{"a":false,"b":true}');
  });

  it("no muta la entrada", () => {
    const input = { b: [2, { y: 1, x: 2 }], a: "t" };
    const before = JSON.stringify(input);
    canonicalJson(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("es idempotente: canonicalJson(JSON.parse(canonicalJson(x))) es igual", () => {
    const input = { z: [1, { b: "é", a: [true] }], a: { k: "x\ny" } };
    const once = canonicalJson(input);
    expect(canonicalJson(JSON.parse(once))).toBe(once);
  });

  it("no emite espacios fuera de las cadenas", () => {
    const out = canonicalJson({ a: [1, 2, { b: true }], c: {} });
    expect(out).toBe('{"a":[1,2,{"b":true}],"c":{}}');
    expect(out).not.toMatch(/\s/);
  });
});

describe("regresiones", () => {
  it("conserva una clave __proto__ propia venida de JSON.parse", () => {
    const input: unknown = JSON.parse('{"__proto__":{"x":1},"a":1}');
    expect(canonicalJson(input)).toBe('{"__proto__":{"x":1},"a":1}');
  });

  it("rechaza Infinity como número no entero", () => {
    expect(catchError(() => canonicalJson({ a: Infinity })).code).toBe("NON_INTEGER_NUMBER");
  });

  it("rechaza -(2**53) como entero inseguro", () => {
    expect(catchError(() => canonicalJson({ a: -(2 ** 53) })).code).toBe("UNSAFE_INTEGER");
  });

  it("ordena las claves numéricas como texto (unidades de código UTF-16)", () => {
    expect(canonicalJson({ "10": 1, "9": 1, "1": 1, a: 1 })).toBe('{"1":1,"10":1,"9":1,"a":1}');
  });

  it("rechaza 65 objetos anidados con TOO_DEEP", () => {
    let value: unknown = {};
    for (let i = 1; i < 65; i += 1) value = { a: value };
    expect(catchError(() => canonicalJson(value)).code).toBe("TOO_DEEP");
  });

  it("corta un ciclo de objetos con TOO_DEEP", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(catchError(() => canonicalJson(a)).code).toBe("TOO_DEEP");
  });

  it("corta un ciclo de arreglos con TOO_DEEP", () => {
    const a: unknown[] = [];
    a.push(a);
    expect(catchError(() => canonicalJson(a)).code).toBe("TOO_DEEP");
  });

  it("rechaza un sustituto suelto en una clave", () => {
    const error = catchError(() => canonicalJson({ "\uD800": 1 }));
    expect(error.code).toBe("LONE_SURROGATE");
  });

  it("rechaza instancias de clase y objetos con prototipo propio", () => {
    class Point {
      x = 1;
    }
    expect(catchError(() => canonicalJson(new Point())).code).toBe("UNSUPPORTED_TYPE");
    expect(catchError(() => canonicalJson(Object.create({}))).code).toBe("UNSUPPORTED_TYPE");
  });
});

describe("canonicalJson con `allowNull`", () => {
  const allow = { allowNull: true };

  it("serializa `null` en objetos, arreglos y en la raíz", () => {
    expect(canonicalJson({ b: [null, 1], a: null }, allow)).toBe('{"a":null,"b":[null,1]}');
    expect(canonicalJson(null, allow)).toBe("null");
  });

  it("sin la opción, o con `false`, `null` se sigue rechazando", () => {
    for (const options of [undefined, {}, { allowNull: false }]) expect(catchError(() => canonicalJson({ a: [null] }, options)).code).toBe("NULL_VALUE");
  });

  it("los decimales y `undefined` en arreglos se rechazan en ambos modos", () => {
    for (const options of [{}, allow]) {
      expect(catchError(() => canonicalJson({ a: 1.5 }, options)).code).toBe("NON_INTEGER_NUMBER");
      expect(catchError(() => canonicalJson([undefined], options)).code).toBe("UNDEFINED_IN_ARRAY");
      expect(catchError(() => canonicalJson(undefined, options)).code).toBe("UNSUPPORTED_TYPE");
    }
  });
});
