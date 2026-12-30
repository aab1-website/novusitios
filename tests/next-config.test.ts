import { describe, expect, it } from "vitest";
import { MAX_API_BODY_BYTES } from "@/lib/http/solicitud";
import nextConfig from "@/next.config";

// Valores de la configuración de Next que protegen la memoria y el disco del servicio.

describe("next.config", () => {
  it("no escribe en disco la caché de rutas: cada dirección inventada crearía una entrada sin límite", () => {
    expect(nextConfig.experimental?.isrFlushToDisk).toBe(false);
  });

  it("no empaqueta el SDK de Firestore", () => {
    expect(nextConfig.serverExternalPackages).toContain("@google-cloud/firestore");
  });

  it("limita a 16 KiB el cuerpo que el proxy copia en memoria, por encima del tope de 8 KiB de las rutas", () => {
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe("16kb");
    expect(MAX_API_BODY_BYTES).toBe(8192);
    expect(MAX_API_BODY_BYTES).toBeLessThan(16 * 1024);
  });
});
