import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { connect, describeError, operatorId, parseStaging, preflight, readStaging, redact, requireStagingProject, UsageError } from "../../scripts/operador/comun.mts";

const manifest = `componentes:
  - nombre: x
    ambientes:
      staging:
        proyecto: ejemplo-staging
        url: https://ejemplo.invalid
        region: us-east1
      production:
        proyecto: ejemplo-prod
        region: us-west1
`;

describe("datos comunes de la herramienta de operador", () => {
  it("toma proyecto y región del bloque de staging, no del de producción", () => {
    expect(parseStaging(manifest)).toEqual({ project: "ejemplo-staging", region: "us-east1" });
    expect(() => parseStaging(manifest.replace("        proyecto: ejemplo-staging\n", ""))).toThrow(UsageError);
    expect(() => parseStaging(manifest.replace("        region: us-east1\n", ""))).toThrow(UsageError);
    expect(readStaging().project.endsWith("-staging")).toBe(true);
  });

  it("se niega con un proyecto que no termina en -staging", () => {
    expect(() => requireStagingProject("ejemplo-prod")).toThrow(UsageError);
    expect(() => requireStagingProject("ejemplo-staging-2")).toThrow(UsageError);
  });

  it("con el emulador solo admite un proyecto de demostración", () => {
    expect(() => connect({ FIRESTORE_EMULATOR_HOST: "127.0.0.1:1", GCLOUD_PROJECT: "ejemplo-staging" })).toThrow(UsageError);
  });

  it("identifica a quien opera con la cuenta y un alias, nunca un correo", () => {
    expect(operatorId("ana")).toBe("sitios-operador.ana");
    for (const alias of [undefined, "", "a", "ana@example.com", "ana.perez", "Ana", "ana perez", "a".repeat(21)]) {
      expect(() => operatorId(alias)).toThrow(UsageError);
    }
  });

  it("quita correos y tokens y asigna el código de salida", () => {
    expect(redact("cuenta persona@example.com ya29.abc-def Bearer xyz.123")).toBe("cuenta <correo> <token> Bearer <token>");
    const hash = `ab${"1234567890".repeat(2)}cd`;
    expect(redact(`projects/123456789012/x 123456789012-compute ${hash}`)).toBe(`projects/<numero>/x <numero>-compute ${hash}`);
    expect(describeError(new Error("API off in project 123456789012")).message).toBe("Error: API off in project <numero>");
    expect(describeError(new UsageError("x")).code).toBe(2);
    expect(describeError(Object.assign(new Error("persona@example.com"), { code: 7 }))).toEqual({ code: 1, message: "Permiso denegado por IAM" });
    expect(describeError(Object.assign(new Error("x"), { code: 9 })).message).toContain("se adelantó");
    expect(describeError(new Error("fallo de persona@example.com")).message).toBe("Error: fallo de <correo>");
  });

  it("dice contra qué trabaja", () => {
    expect(preflight({ FIRESTORE_EMULATOR_HOST: "127.0.0.1:1" })).toBe("Destino: emulador");
    expect(preflight({})).toBe(`Destino: proyecto ${readStaging().project}`);
  });

  // El emulador apunta a un puerto cerrado: aunque la negativa fallara, nada llegaría a la nube.
  const script = (name: string, args: string[], extra: Record<string, string> = {}) =>
    spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../../scripts/operador", name), ...args], {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:1", GCLOUD_PROJECT: "demo-pruebas", ...extra },
    });

  it.each([
    ["cli.mts", ["listar", "--comercio", "demo-a"]],
    ["sembrar-demo.mts", ["--por", "ana"]],
    ["criterio5.mts", []],
  ])("%s se niega con GOOGLE_SDK_NODE_LOGGING definida", (name, args) => {
    const result = script(name, args, { GOOGLE_SDK_NODE_LOGGING: "" });
    expect([result.status, result.stdout]).toEqual([2, ""]);
    expect(result.stderr).toContain("GOOGLE_SDK_NODE_LOGGING");
  }, 70_000);

  it("criterio5.mts imprime primero el destino", () => {
    expect(script("criterio5.mts", []).stdout.split("\n")[0]).toBe("Destino: emulador");
  }, 70_000);
});
