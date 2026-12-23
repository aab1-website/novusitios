import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/pedidos/route";

// Mutante M1: el candado siempre abierto. La comprobación de producción (la de `pedidos.test.ts`: 404 en las tres rutas) tiene
// que notarlo.

vi.mock("server-only", () => ({}));
vi.mock("../../paquetes/comercio/src/candado.ts", () => ({ simulatedPaymentsAllowed: () => true }));

describe("mutante del candado del pago simulado", () => {
  it("con el candado abierto, la ruta de pedidos en producción deja de responder 404", async () => {
    vi.stubEnv("APP_ENV", "PRODUCTION");
    const request = new Request("http://interno.invalid/api/pedidos/", { method: "POST", headers: { host: "demo-a.example" } });
    const status = await POST(request).then(
      (response) => response.status,
      () => "excepción",
    );
    expect(status).not.toBe(404);
  });
});
