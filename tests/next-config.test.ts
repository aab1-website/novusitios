import { describe, expect, it } from "vitest";
import nextConfig from "@/next.config";

// Valores de la configuración de Next que protegen la memoria y el disco del servicio.

describe("next.config", () => {
  it("limita a 16 KiB el cuerpo que el proxy copia en memoria, por encima del tope de 8 KiB de las rutas", () => {
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe("16kb");
  });
});
