import { describe, expect, it } from "vitest";
import { parseCommand } from "../../scripts/operador/cli.mts";
import { UsageError } from "../../scripts/operador/comun.mts";
import { parseSeedArguments } from "../../scripts/operador/sembrar-demo.mts";

describe("argumentos de las órdenes", () => {
  it("simula por omisión y toma el alias de --por o de la variable", () => {
    expect(parseCommand(["revertir", "--comercio", "demo-a", "--por", "ana"])).toMatchObject({ apply: false, by: "sitios-operador.ana" });
    expect(parseCommand(["revertir", "--comercio", "demo-a", "--aplicar"], { NOVUSITIOS_OPERADOR: "eva" })).toMatchObject({
      apply: true,
      by: "sitios-operador.eva",
    });
    expect(parseCommand(["listar", "--comercio", "demo-a"])).toMatchObject({ by: null });
  });

  it.each([
    [[]],
    [["borrar", "--comercio", "demo-a"]],
    [["toString", "--comercio", "demo-a"]],
    [["listar"]],
    [["listar", "--comercio", "../x"]],
    [["listar", "--comercio", "demo-a", "--aplicar"]],
    [["revertir", "--comercio", "demo-a"]],
    [["revertir", "--comercio", "demo-a", "--por", "ana", "--base", "x"]],
    [["revertir", "--comercio", "demo-a", "--por", "ana", "sobrante"]],
  ])("rechaza %j", (argv) => {
    expect(() => parseCommand(argv)).toThrow(UsageError);
  });

  it("sembrar-demo valida lo suyo", () => {
    expect(parseSeedArguments(["--por", "ana"])).toEqual({ by: "sitios-operador.ana", apply: false });
    expect(() => parseSeedArguments(["--otra"])).toThrow(UsageError);
    expect(() => parseSeedArguments([])).toThrow(UsageError);
  });
});
