import { describe, expect, it } from "vitest";
import { demoCommerceA } from "./fixtures/index.ts";
import { CommerceAuthError, createSimulatedCommerce } from "./simulado.ts";

const base = { data: demoCommerceA, apiKey: "valor-ficticio-a", expectedApiKey: "valor-ficticio-a", env: "staging" };
const lead = { subject: "Consulta", name: "Persona Ficticia", email: "persona@example.com", message: "Mensaje de prueba" };

describe("createSimulatedCommerce", () => {
  it("lanza en producción", () => {
    expect(() => createSimulatedCommerce({ ...base, env: "production" })).toThrow("El comercio simulado no se usa en producción");
    for (const env of ["PRODUCTION", "prod", "", " staging", "otro"]) {
      expect(() => createSimulatedCommerce({ ...base, env })).toThrow("El comercio simulado no se usa en producción");
    }
    expect(() => createSimulatedCommerce({ ...base, env: "local" })).not.toThrow();
  });

  it("lanza CommerceAuthError con la clave vacía, aunque la esperada también lo esté", () => {
    expect(() => createSimulatedCommerce({ ...base, apiKey: "", expectedApiKey: "" })).toThrow(CommerceAuthError);
    expect(() => createSimulatedCommerce({ ...base, apiKey: "valor-ficticio-a2" })).toThrow(CommerceAuthError);
  });

  it("lanza CommerceAuthError con una clave ajena", () => {
    expect(() => createSimulatedCommerce({ ...base, apiKey: "valor-ficticio-c" })).toThrow(CommerceAuthError);
  });

  it("entrega el catálogo y cotiza", async () => {
    const commerce = createSimulatedCommerce(base);
    expect(await commerce.catalog()).toBe(demoCommerceA);
    expect((await commerce.quote([{ slug: "chal-demo", quantity: 3 }])).totalCents).toBe(30000);
  });

  it("cuenta los mensajes sin guardarlos", async () => {
    const commerce = createSimulatedCommerce(base);
    const other = createSimulatedCommerce(base);
    expect(commerce.leadCount()).toBe(0);
    await commerce.createLead(lead);
    await commerce.createLead({ ...lead, phone: "59170000000" });
    expect(commerce.leadCount()).toBe(2);
    expect(other.leadCount()).toBe(0);
  });
});
