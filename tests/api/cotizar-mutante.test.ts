import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/carrito/cotizar/route";

// Mutante: una resolución que ignora el `Host` y entrega siempre el mismo comercio. La comprobación de precios por dominio
// (la de `cotizar.test.ts`) tiene que notarlo.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenancy/resolucion", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/tenancy/resolucion")>();
  return { ...original, resolveTenantByHost: () => original.resolveTenantByHost("demo-a.example", "staging") };
});

describe("mutante de comercio fijo en la API", () => {
  it("con el comercio fijo, el Host de C ya no cobra los precios de C", async () => {
    vi.stubEnv("APP_ENV", "staging");
    const response = await POST(
      new Request("http://interno.invalid/api/carrito/cotizar/", {
        method: "POST",
        headers: { host: "demo-c.example", "content-type": "application/json" },
        body: JSON.stringify({ items: [{ slug: "chal-demo", quantity: 1 }] }),
      }),
    );
    expect((await response.json()).totalLabel).not.toBe("Bs 200,00");
  });
});
