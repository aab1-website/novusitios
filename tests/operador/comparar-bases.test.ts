// La comparación de bases con dobles; contra el emulador va en cierre.emulador.test.ts.
import { sha256Hex } from "@novusitios/esquema/hash";
import { describe, expect, it } from "vitest";
import type { Deps } from "../../paquetes/almacen/src/index.ts";
import { compareBases, describeComparison, parseCompareArguments, type Options } from "../../scripts/operador/comparar-bases.mts";
import { UsageError } from "../../scripts/operador/comun.mts";

type Doc = { id: string; created: number; data: unknown };

function doc(json: string, created = 0, extra: Record<string, unknown> = {}): Doc {
  return { id: sha256Hex(json), created, data: { v: 1, tenantId: "demo-a", json, bytes: json.length, creadoPor: "ana", nota: "n", ...extra } };
}

function fakeDeps(bases: Record<string, Partial<Record<string, Doc[]>>>): Pick<Deps, "content"> {
  return {
    content: ((base: string) => ({
      collection: (kind: string) => ({
        get: async () => ({
          docs: (bases[base]?.[kind] ?? []).map((d) => ({ id: d.id, data: () => d.data, createTime: { toMillis: () => d.created } })),
        }),
      }),
    })) as unknown as Deps["content"],
  };
}

const UNTIL = new Date("2026-01-10T00:00:00Z");
const before = UNTIL.getTime() - 1000;
const after = UNTIL.getTime() + 1000;
const OPTIONS: Options = { tenantId: "demo-a", source: "sitio-demo-a", restored: "sitio-demo-a--r1", until: UNTIL };

const one = doc('{"a":1}', before);
const two = doc('{"b":2}', before);
const late = doc('{"c":3}', after);

const compare = (original: Doc[], copy: Doc[], options: Options = OPTIONS) =>
  compareBases(fakeDeps({ "sitio-demo-a": { revisiones: original }, "sitio-demo-a--r1": { revisiones: copy } }), options, "f");

describe("comparar bases", () => {
  it("sin diferencias: informa lo posterior al respaldo sin contarlo", async () => {
    const result = await compare([one, two, late], [one, two]);
    expect(result).toMatchObject({ veredicto: "SI", diferencias: 0, comparados: 2 });
    expect(result.colecciones[0]).toMatchObject({ enOrigen: 3, enRestaurada: 2, soloEnOrigen: [late.id], posteriores: [late.id] });
    expect(describeComparison(result).join("\n")).toContain("posterior, no cuenta");
  });

  it("sin --hasta, todo lo que falta cuenta", async () => {
    expect(await compare([one, late], [one], { ...OPTIONS, until: null })).toMatchObject({ veredicto: "NO", diferencias: 1 });
  });

  it("falta lo anterior al respaldo", async () => {
    const result = await compare([one, two], [one]);
    expect(result).toMatchObject({ veredicto: "NO", diferencias: 1 });
    expect(describeComparison(result).join("\n")).toContain(`solo en sitio-demo-a: ${two.id}`);
  });

  it("lo que solo está en la restaurada cuenta, aunque su fecha sea posterior", async () => {
    const result = await compare([one], [one, late]);
    expect(result).toMatchObject({ veredicto: "NO", diferencias: 1 });
    expect(result.colecciones[0]!.soloEnRestaurada).toEqual([late.id]);
  });

  it("mismo identificador y documento distinto", async () => {
    const result = await compare([one], [{ ...one, data: { ...(one.data as object), nota: "otra" } }]);
    expect(result.colecciones[0]).toMatchObject({ distintos: [one.id], hashInvalido: [] });
    expect(result.veredicto).toBe("NO");
  });

  it.each([
    ["contenido alterado", { ...one, data: { ...(one.data as object), json: '{"a":9}' } }],
    ["otro comercio", doc('{"a":1}', before, { tenantId: "demo-b" })],
    ["fuera del modelo", { ...one, data: {} }],
  ])("recalcula el hash en las dos bases: %s", async (_name, bad) => {
    const result = await compare([bad], [bad]);
    expect(result.colecciones[0]!.hashInvalido).toEqual([
      { base: "sitio-demo-a", id: bad.id },
      { base: "sitio-demo-a--r1", id: bad.id },
    ]);
    expect(result.veredicto).toBe("NO");
  });

  it("no aprueba una base restaurada vacía", async () => {
    const result = await compare([one, two], []);
    expect(result).toMatchObject({ veredicto: "NO", comparados: 0 });
    expect(describeComparison(result).join("\n")).toContain("revisiones: ningún documento del origen está en la base restaurada");
  });

  it("no aprueba un --hasta anterior a todo el origen, y lo dice", async () => {
    for (const copy of [[], [one]]) {
      const result = await compare([one, two], copy, { ...OPTIONS, until: new Date(before - 60_000) });
      expect(result.veredicto).toBe("NO");
      expect(describeComparison(result).join("\n")).toContain("--hasta es anterior a todo el contenido del origen");
    }
  });

  it("exige documentos en común en cada colección que ya tenía alguno", async () => {
    const result = await compareBases(
      fakeDeps({ "sitio-demo-a": { revisiones: [one], medios: [late] }, "sitio-demo-a--r1": { revisiones: [one] } }),
      OPTIONS,
      "f",
    );
    // «medios» solo tiene contenido posterior al respaldo: no se le exige.
    expect(result).toMatchObject({ veredicto: "SI", comparados: 1, motivos: [] });
  });

  it("compara las tres colecciones y no aprueba dos bases vacías", async () => {
    const result = await compareBases(fakeDeps({ "sitio-demo-a": { medios: [one] }, "sitio-demo-a--r1": { catalogos: [one] } }), OPTIONS, "f");
    expect(result.colecciones.map((c) => c.coleccion)).toEqual(["revisiones", "catalogos", "medios"]);
    expect(result.diferencias).toBe(2);
    expect(await compare([], [])).toMatchObject({ veredicto: "NO", diferencias: 0, comparados: 0 });
  });
});

describe("argumentos", () => {
  const base = ["--comercio", "demo-a", "--restaurada", "sitio-demo-a--r1"];

  it("toma la base del comercio como origen y admite la restaurada", () => {
    expect(parseCompareArguments([...base, "--hasta", "2026-01-10T00:00:00-04:00"])).toMatchObject({
      source: "sitio-demo-a",
      restored: "sitio-demo-a--r1",
      until: new Date("2026-01-10T04:00:00Z"),
      output: null,
    });
  });

  it.each([
    [[]],
    [["--comercio", "demo-a"]],
    [["--comercio", "demo-a", "--restaurada", "sitio-demo-b"]],
    [["--comercio", "demo-a", "--restaurada", "sitio-demo-a"]],
    [[...base, "--hasta", "2026-01-10"]],
    [[...base, "--hasta", "2026-01-10T00:00:00"]],
    [[...base, "--hasta", "2026-13-10T00:00:00Z"]],
    [[...base, "--aplicar"]],
  ])("rechaza %j", (argv) => {
    expect(() => parseCompareArguments(argv)).toThrow(UsageError);
  });
});
