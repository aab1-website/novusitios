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
    ["name", "Ana\r\nBcc: v@x.example"],
    ["name", "Ana\u0000Prueba"],
    ["name", "Ana\u202EPrueba"],
    ["name", "Ana\u2066Prueba"],
    ["phone", "123\r\nX: y"],
    ["phone", "70000000\u0000"],
    ["phone", "7000\u202E0000"],
    ["phone", "abc no telefono"],
    ["phone", "12345"],
    ["phone", "(+-) 12 3"],
    ["message", "Mensaje ficticio\u0000 de prueba."],
    ["message", "Mensaje ficticio\r de prueba."],
    ["message", "Mensaje ficticio\u001b[31m de prueba."],
  ])("rechaza %s = %s", (field, value) => {
    expect(ok({ [field]: value })).toBe(false);
  });

  it("admite en el mensaje saltos de línea y tabulaciones", () => {
    expect(ContactInputSchema.parse({ ...valid, message: "Primera línea\r\n\tSegunda línea" }).message).toBe("Primera línea\n\tSegunda línea");
    expect(ok({ phone: "+591 (7) 000-0000" })).toBe(true);
  });

  it.each(["subject", "tenantId"])("rechaza el campo ajeno %s", (field) => {
    expect(ok({ [field]: "x" })).toBe(false);
  });

  it("cuenta un salto de línea CRLF como un solo carácter", () => {
    const message = `${"a\r\n".repeat(999)}ab`;
    expect(ContactInputSchema.parse({ ...valid, message }).message).toHaveLength(2000);
  });
});
