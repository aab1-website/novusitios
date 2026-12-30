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

  it("rechaza un motivo con forma de correo, sin repetirlo", () => {
    const argv = (motivo: string) => ["revertir", "--comercio", "demo-a", "--por", "ana", "--motivo", motivo];
    for (const motivo of ["pedido de persona@example.com", "a.b+c@sub.example.bo"]) {
      expect(() => parseCommand(argv(motivo))).toThrow("parece contener un correo");
      expect(() => parseCommand(argv(motivo))).not.toThrow("example");
    }
    expect(parseCommand(argv("Precio @ 2 x 1.5")).values.motivo).toBe("Precio @ 2 x 1.5");
  });

  it("sembrar-demo valida lo suyo", () => {
    expect(parseSeedArguments(["--por", "ana"])).toEqual({ by: "sitios-operador.ana", apply: false });
    expect(() => parseSeedArguments(["--otra"])).toThrow(UsageError);
    expect(() => parseSeedArguments([])).toThrow(UsageError);
  });
});
