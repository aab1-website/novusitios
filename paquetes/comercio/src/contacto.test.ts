import { describe, expect, it } from "vitest";
import { CONTACT_LIMITS, ContactInputSchema } from "./contacto.ts";

const valid = { blockId: "contact-block", name: "Persona Ficticia", email: "persona@correo.example", message: "Mensaje ficticio de prueba." };
const ok = (change: Record<string, unknown>) => ContactInputSchema.safeParse({ ...valid, ...change }).success;

describe("ContactInputSchema", () => {
  it("acepta lo mínimo, con o sin teléfono y con el campo trampa vacío", () => {
    expect(ok({})).toBe(true);
    expect(ok({ phone: "", website: "" })).toBe(true);
    expect(ok({ phone: "+591 70000000" })).toBe(true);
  });

  it.each([
    ["name", "ab"],
    ["name", "   a   "],
    ["name", "a".repeat(CONTACT_LIMITS.name.max + 1)],
    ["email", "no-es-correo"],
    ["email", `${"a".repeat(64)}@${"b".repeat(100)}.example`],
    ["phone", "1".repeat(CONTACT_LIMITS.phone.max + 1)],
    ["message", "corto"],
    ["message", "a".repeat(CONTACT_LIMITS.message.max + 1)],
    ["blockId", "../otro"],
    ["website", "https://spam.invalid"],
  ])("rechaza %s = %s", (field, value) => {
    expect(ok({ [field]: value })).toBe(false);
  });

  it.each(["subject", "tenantId"])("rechaza el campo ajeno %s", (field) => {
    expect(ok({ [field]: "x" })).toBe(false);
  });

  it("cuenta un salto de línea CRLF como un solo carácter", () => {
    const message = `${"a\r\n".repeat(999)}ab`;
    expect(ContactInputSchema.parse({ ...valid, message }).message).toHaveLength(2000);
  });
});
