import { describe, expect, it } from "vitest";
import { connect, describeError, operatorId, parseStaging, readStaging, redact, requireStagingProject, UsageError } from "../../scripts/operador/comun.mts";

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
    expect(describeError(new UsageError("x")).code).toBe(2);
    expect(describeError(Object.assign(new Error("persona@example.com"), { code: 7 }))).toEqual({ code: 1, message: "Permiso denegado por IAM" });
    expect(describeError(Object.assign(new Error("x"), { code: 9 })).message).toContain("se adelantó");
    expect(describeError(new Error("fallo de persona@example.com")).message).toBe("Error: fallo de <correo>");
  });
});
