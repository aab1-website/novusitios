import { describe, expect, it } from "vitest";
import { ESTADO_PLATAFORMA, versionDesplegada } from "@/lib/estado";

describe("estado de la plataforma", () => {
  it("declara la fase 0 y un mensaje sin datos de clientes", () => {
    expect(ESTADO_PLATAFORMA.fase).toBe(0);
    expect(ESTADO_PLATAFORMA.mensaje).not.toMatch(/walisuma/i);
  });

  it("devuelve la versión del pipeline o «desconocido»", () => {
    expect(versionDesplegada({ APP_VERSION: " abc123 " })).toBe("abc123");
    expect(versionDesplegada({})).toBe("desconocido");
    expect(versionDesplegada({ APP_VERSION: "  " })).toBe("desconocido");
  });
});
