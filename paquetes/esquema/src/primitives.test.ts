import { describe, expect, it } from "vitest";
import {
  AltTextSchema,
  AnchorSchema,
  BoMobileSchema,
  BoPhoneSchema,
  EmailSchema,
  HexColorSchema,
  IdSchema,
  InternalPathSchema,
  IsoDateSchema,
  MediaRefSchema,
  NitSchema,
  SkuSchema,
  SocialUserSchema,
  TEXT_LIMITS,
  markdownLinkTargets,
  plainText,
  richText,
} from "./primitives.ts";

const ok = (schema: { safeParse(v: unknown): { success: boolean } }, v: unknown): boolean => schema.safeParse(v).success;

describe("plainText", () => {
  const s = plainText(10);
  it("acepta texto simple y el largo máximo", () => {
    expect(ok(s, "a")).toBe(true);
    expect(ok(s, "a".repeat(10))).toBe(true);
  });
  it("rechaza vacío, espacios en los bordes, saltos de línea, NFD y max+1", () => {
    expect(ok(s, "")).toBe(false);
    expect(ok(s, " a")).toBe(false);
    expect(ok(s, "a ")).toBe(false);
    expect(ok(s, "a\n")).toBe(false);
    expect(ok(s, "a\nb")).toBe(false);
    expect(ok(s, "a\u007fb")).toBe(false);
    expect(ok(s, "café")).toBe(false);
    expect(ok(s, "a".repeat(11))).toBe(false);
  });
  it("da los mensajes en español", () => {
    expect(s.safeParse(" a").error?.issues[0]?.message).toBe("Sin espacios al inicio ni al final");
    expect(s.safeParse("a\tb").error?.issues[0]?.message).toBe("Sin saltos de línea ni caracteres de control");
    expect(s.safeParse("café").error?.issues[0]?.message).toBe("El texto debe estar normalizado (NFC)");
  });
  it("los límites de texto están fijados", () => {
    expect(TEXT_LIMITS.label).toBe(40);
    expect(TEXT_LIMITS.seoDescription).toBe(160);
  });
});

describe("richText", () => {
  const s = richText(200);
  it("acepta formato, enlaces internos y un signo menor suelto", () => {
    expect(ok(s, "**a** [b](/nosotros/)")).toBe(true);
    expect(ok(s, "[c](/materiales/#cuidados)")).toBe(true);
    expect(ok(s, "a < b")).toBe(true);
    expect(ok(s, "linea 1\nlinea 2")).toBe(true);
    expect(ok(s, "Plazo: {{returnWindow}} días")).toBe(true);
    expect(ok(s, "[inicio](/)")).toBe(true);
  });
  it("rechaza HTML, imágenes, URL externas, definiciones y destinos inválidos", () => {
    expect(ok(s, "<script>")).toBe(false);
    expect(ok(s, "<img src=x>")).toBe(false);
    expect(ok(s, "<!-- x -->")).toBe(false);
    expect(ok(s, "![a](/x/)")).toBe(false);
    expect(ok(s, "[a](https://x.example)")).toBe(false);
    expect(ok(s, "visite www.x.example")).toBe(false);
    expect(ok(s, "[a](javascript:alert(1))")).toBe(false);
    expect(ok(s, "[a](/x)")).toBe(false);
    expect(ok(s, "[a]: /x/ definición")).toBe(false);
  });
  it("rechaza enlaces por referencia, corchetes sueltos y esquemas externos", () => {
    const bad = [
      "[llamar][r]\n\n[r]:tel:59170000009",
      "[escribir][r]\n\n> [r]: mailto:otro@malo.example",
      "[r]\n\n- [r]: //malo.example/",
      "[x][a\\]b]\n\n[a\\]b]: javascript:alert(1)",
      "[x][r]\n\n[r]:javascript:alert(1)",
      "[a][r]\n\n[r]:/product/x/",
      "mailto:otro@malo.example",
      "llame a tel:59170000009",
      "un [corchete suelto",
      "otro ] suelto",
      '[a](/x/ "t")',
    ];
    for (const t of bad) expect(ok(s, t), t).toBe(false);
  });
  it("rechaza todo «<» pegado a texto, incluidos los autoenlaces", () => {
    const bad = [
      "<1x@malo.example>",
      "<+59170000009@malo.example>",
      "<_x@malo.example>",
      "<.x@malo.example>",
      "<a@malo.example>",
      "<https://malo.example>",
      "<script>",
      "<!-- x -->",
      "tel:59170000009",
      "MAILTO:a@b.example",
    ];
    for (const t of bad) expect(ok(s, t), t).toBe(false);
  });
  it("acepta etiquetas con dos puntos seguidas de espacio y un «<» aislado", () => {
    for (const t of ["Tel: 70000001", "SMS: 70000001", "Data: 2026", "Precio < 100 Bs", "a < b"]) expect(ok(s, t), t).toBe(true);
  });
  it("acepta varios enlaces, el marcador y correos como texto simple", () => {
    expect(ok(s, "dos [a](/x/) y [b](/y/z/)")).toBe(true);
    expect(ok(s, "plazo {{returnWindow}}")).toBe(true);
    expect(ok(s, "escriba a alguien@demo-a.example")).toBe(true);
  });
  it("rechaza espacios en los bordes, controles distintos de \\n, NFD y vacío", () => {
    expect(ok(s, " a")).toBe(false);
    expect(ok(s, "a\r\nb")).toBe(false);
    expect(ok(s, "a\tb")).toBe(false);
    expect(ok(s, "café")).toBe(false);
    expect(ok(s, "")).toBe(false);
    expect(ok(richText(3), "abcd")).toBe(false);
  });
  it("markdownLinkTargets devuelve los destinos en orden", () => {
    expect(markdownLinkTargets("[a](/x/) y [b](/y/#z)")).toEqual(["/x/", "/y/#z"]);
    expect(markdownLinkTargets("sin enlaces")).toEqual([]);
  });
});

describe("primitivos con formato", () => {
  it("IdSchema", () => {
    expect(ok(IdSchema, "a")).toBe(true);
    expect(ok(IdSchema, "a_b-1")).toBe(true);
    expect(ok(IdSchema, "_a")).toBe(false);
    expect(ok(IdSchema, "A")).toBe(false);
    expect(ok(IdSchema, "a".repeat(41))).toBe(false);
  });
  it("AltTextSchema admite vacío (decorativa) pero no bordes ni controles", () => {
    expect(ok(AltTextSchema, "")).toBe(true);
    expect(ok(AltTextSchema, "Una taza")).toBe(true);
    expect(ok(AltTextSchema, " a")).toBe(false);
    expect(ok(AltTextSchema, "a\nb")).toBe(false);
    expect(ok(AltTextSchema, "café")).toBe(false);
    expect(ok(AltTextSchema, "a".repeat(301))).toBe(false);
  });
  it("color", () => {
    expect(ok(HexColorSchema, "#ffffff")).toBe(true);
    for (const bad of ["#FFFFFF", "#fff", "fff"]) expect(ok(HexColorSchema, bad)).toBe(false);
  });
  it("MediaRef", () => {
    expect(ok(MediaRefSchema, `med_${"a".repeat(64)}`)).toBe(true);
    expect(ok(MediaRefSchema, `med_${"A".repeat(64)}`)).toBe(false);
    expect(ok(MediaRefSchema, `med_${"a".repeat(63)}`)).toBe(false);
    expect(ok(MediaRefSchema, "a".repeat(64))).toBe(false);
  });
  it("ruta interna", () => {
    expect(ok(InternalPathSchema, "/")).toBe(true);
    expect(ok(InternalPathSchema, "/a-b/c/")).toBe(true);
    for (const bad of ["/a", "a/", "/A/", "/a b/"]) expect(ok(InternalPathSchema, bad)).toBe(false);
    expect(ok(InternalPathSchema, `/${"a".repeat(200)}/`)).toBe(false);
  });
  it("ancla", () => {
    expect(ok(AnchorSchema, "cuidados")).toBe(true);
    expect(ok(AnchorSchema, "1a")).toBe(false);
    expect(ok(AnchorSchema, "a".repeat(41))).toBe(false);
  });
  it("fecha ISO", () => {
    expect(ok(IsoDateSchema, "2024-02-29")).toBe(true);
    expect(ok(IsoDateSchema, "2023-02-29")).toBe(false);
  });
  it("correo", () => {
    expect(ok(EmailSchema, "a@demo-a.example")).toBe(true);
    expect(ok(EmailSchema, "A@demo-a.example")).toBe(false);
    expect(ok(EmailSchema, "no-es-correo")).toBe(false);
  });
  it("teléfono y celular", () => {
    expect(ok(BoMobileSchema, "59170000001")).toBe(true);
    expect(ok(BoMobileSchema, "59120000001")).toBe(false);
    expect(ok(BoMobileSchema, "5917000000")).toBe(false);
    expect(ok(BoPhoneSchema, "59122000001")).toBe(true);
    expect(ok(BoPhoneSchema, "59170000001")).toBe(true);
    expect(ok(BoPhoneSchema, "59110000001")).toBe(false);
  });
  it("NIT", () => {
    expect(ok(NitSchema, "1000001")).toBe(true);
    expect(ok(NitSchema, "123-456")).toBe(true);
    for (const bad of ["-123", "12--3", "1234", "1".repeat(21)]) expect(ok(NitSchema, bad)).toBe(false);
  });
  it("SKU y usuario de red social", () => {
    expect(ok(SkuSchema, "DEMO-001.a_b")).toBe(true);
    expect(ok(SkuSchema, "con espacio")).toBe(false);
    expect(ok(SocialUserSchema, "demo_user.1")).toBe(true);
    expect(ok(SocialUserSchema, "a".repeat(31))).toBe(false);
    expect(ok(SocialUserSchema, "con-guion")).toBe(false);
  });
});
