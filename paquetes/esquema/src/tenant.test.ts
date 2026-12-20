import { describe, expect, it } from "vitest";
import { THEME_CONTRAST_PAIRS } from "./contrast.ts";
import { demoSiteA } from "./fixtures/index.ts";
import { HostnameSchema, RESERVED_TENANT_IDS, TENANT_ID_REGEX, TenantConfigSchema, isPlatformHost, parseTenantConfig } from "./tenant.ts";
import { SITE_LOCALE } from "./site.ts";

const valid = {
  tenantId: "demo-a",
  domains: ["demo-a.example", "www.demo-a.example"],
  canonicalOrigin: "https://www.demo-a.example",
  commerce: { provider: "simulated", leads: true },
  acceptedContrastPairs: ["text-on-surface"],
};

function issues(raw: unknown) {
  const r = parseTenantConfig(raw);
  return r.ok ? [] : r.issues;
}

describe("TENANT_ID_REGEX", () => {
  it("acepta identificadores válidos", () => {
    for (const ok of ["demo-a", "a1b", "abc", "a".repeat(40), "a-b-c"]) expect(TENANT_ID_REGEX.test(ok), ok).toBe(true);
  });
  it("rechaza identificadores inválidos", () => {
    for (const bad of ["a", "ab", "-a", "a-", "-ab", "1ab", "123", "a--b", "A-b", "a_b", "a b", "a.b", "a".repeat(41), "", "ñandú", "a1b\n"]) {
      expect(TENANT_ID_REGEX.test(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe("HostnameSchema", () => {
  it("acepta dominios de ejemplo", () => {
    for (const ok of ["demo-a.example", "www.demo-a.example", "a.b.c.example", "xn--caf-dma.example"]) {
      expect(HostnameSchema.safeParse(ok).success, ok).toBe(true);
    }
  });
  it("borde: 253 caracteres sí; 254 no", () => {
    const host = (last: number) => `${"a".repeat(63)}.${"a".repeat(63)}.${"a".repeat(63)}.${"a".repeat(last)}.com`;
    expect(host(57)).toHaveLength(253);
    expect(HostnameSchema.safeParse(host(57)).success).toBe(true);
    expect(host(58)).toHaveLength(254);
    expect(HostnameSchema.safeParse(host(58)).success).toBe(false);
  });
  it("borde: etiqueta de 63 sí; de 64 no", () => {
    expect(HostnameSchema.safeParse(`${"a".repeat(63)}.example`).success).toBe(true);
    expect(HostnameSchema.safeParse(`${"a".repeat(64)}.example`).success).toBe(false);
  });
  it("rechaza mayúsculas, punto final, puerto, ruta, esquema, espacios y vacíos", () => {
    for (const bad of ["Demo.example", "demo.example.", "demo.example:8080", "demo.example/x", "https://demo.example", " demo.example", "demo.example\n", "", ".example", "a..example", "-a.example", "a-.example", "a_b.example", "ñ.example"]) {
      expect(HostnameSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
  it("rechaza un solo nombre (sin punto), como localhost", () => {
    expect(HostnameSchema.safeParse("localhost").success).toBe(false);
  });
  it("decisión: rechaza direcciones IP literales (la última etiqueta es solo de letras)", () => {
    for (const bad of ["127.0.0.1", "10.0.0.1", "[::1]", "::1", "1.2.3.4.example.1"]) {
      expect(HostnameSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
  it("decisión: acepta punycode en etiquetas intermedias y lo rechaza como TLD", () => {
    expect(HostnameSchema.safeParse("xn--caf-dma.example").success).toBe(true);
    expect(HostnameSchema.safeParse("demo.xn--p1ai").success).toBe(false);
  });
});

describe("TenantConfigSchema", () => {
  it("acepta una configuración válida y la devuelve igual", () => {
    const r = parseTenantConfig(valid);
    expect(r).toEqual({ ok: true, config: valid });
  });
  it("acepta el mínimo: un dominio, sin pares, sin leads", () => {
    const r = parseTenantConfig({ ...valid, domains: ["demo-a.example"], canonicalOrigin: "https://demo-a.example", acceptedContrastPairs: [], commerce: { provider: "simulated", leads: false } });
    expect(r.ok).toBe(true);
  });
  it("es estricto: rechaza claves de más, también en commerce", () => {
    expect(parseTenantConfig({ ...valid, extra: 1 }).ok).toBe(false);
    expect(parseTenantConfig({ ...valid, commerce: { provider: "simulated", leads: true, extra: 1 } }).ok).toBe(false);
  });
  it("rechaza campos faltantes y entradas que no son objeto", () => {
    for (const key of Object.keys(valid)) {
      const rest: Record<string, unknown> = { ...valid };
      delete rest[key];
      expect(parseTenantConfig(rest).ok, key).toBe(false);
    }
    for (const bad of [null, undefined, "x", 1, []]) expect(parseTenantConfig(bad).ok).toBe(false);
  });
  it("rechaza un tenantId inválido", () => {
    for (const bad of ["a", "-a", "a--b", "A-b", "a".repeat(41)]) {
      expect(issues({ ...valid, tenantId: bad }).map((i) => i.path), bad).toContain("/tenantId");
    }
  });
  it("rechaza 0 y más de 10 dominios", () => {
    expect(issues({ ...valid, domains: [] }).map((i) => i.path)).toContain("/domains");
    const many = Array.from({ length: 11 }, (_, i) => `d${i}.example`);
    expect(issues({ ...valid, domains: many, canonicalOrigin: "https://d0.example" }).map((i) => i.path)).toContain("/domains");
    const ten = many.slice(0, 10);
    expect(parseTenantConfig({ ...valid, domains: ten, canonicalOrigin: "https://d0.example" }).ok).toBe(true);
  });
  it("rechaza dominios repetidos o con mayúsculas", () => {
    expect(issues({ ...valid, domains: ["demo-a.example", "demo-a.example"], canonicalOrigin: "https://demo-a.example" })).toContainEqual({ path: "/domains/1", message: "El dominio está repetido" });
    expect(parseTenantConfig({ ...valid, domains: ["Demo-a.example", "www.demo-a.example"] }).ok).toBe(false);
  });
  it("rechaza un origen con host fuera de los dominios", () => {
    expect(issues({ ...valid, canonicalOrigin: "https://otro.example" })).toContainEqual({ path: "/canonicalOrigin", message: "El dominio del origen debe estar en la lista de dominios" });
  });
  it("rechaza un origen http, sin esquema, con puerto, ruta, barra final, mayúsculas o credenciales", () => {
    for (const bad of ["http://demo-a.example", "demo-a.example", "https://demo-a.example:443", "https://demo-a.example/", "https://demo-a.example/x", "https://DEMO-A.example", "https://u@demo-a.example", "https://demo-a.example?x=1", "https://demo-a.example#x", "https://", "HTTPS://demo-a.example", " https://demo-a.example", "https://127.0.0.1"]) {
      const r = parseTenantConfig({ ...valid, canonicalOrigin: bad });
      expect(r.ok, bad).toBe(false);
    }
  });
  it("rechaza otro proveedor, p. ej. odoo, y un proveedor ausente", () => {
    expect(parseTenantConfig({ ...valid, commerce: { provider: "odoo", leads: true } }).ok).toBe(false);
    expect(parseTenantConfig({ ...valid, commerce: { leads: true } }).ok).toBe(false);
    expect(parseTenantConfig({ ...valid, commerce: { provider: "simulated", leads: "si" } }).ok).toBe(false);
  });
  it("rechaza un par de contraste desconocido o repetido, y más de 8", () => {
    expect(parseTenantConfig({ ...valid, acceptedContrastPairs: ["no-existe"] }).ok).toBe(false);
    expect(issues({ ...valid, acceptedContrastPairs: ["text-on-surface", "text-on-surface"] })).toContainEqual({ path: "/acceptedContrastPairs/1", message: "El par está repetido" });
  });
  it("acepta los 8 pares conocidos y no más", () => {
    const all = THEME_CONTRAST_PAIRS.map((p) => p.id);
    expect(all).toHaveLength(8);
    expect(parseTenantConfig({ ...valid, acceptedContrastPairs: all }).ok).toBe(true);
    expect(parseTenantConfig({ ...valid, acceptedContrastPairs: [...all, "text-on-surface"] }).ok).toBe(false);
  });
  it("no comparte campos con Site: la configuración no es parte de Site", () => {
    expect(TenantConfigSchema.safeParse(demoSiteA).success).toBe(false);
    expect(SITE_LOCALE).toBe("es-BO");
  });
  it("los mensajes están en español", () => {
    const msgs = issues({ ...valid, tenantId: "A" }).map((i) => i.message).join(" ");
    expect(msgs).toContain("Identificador inválido");
  });

  it("rechaza identificadores reservados y dominios de la plataforma", () => {
    const base = { tenantId: "demo-a", domains: ["demo-a.example"], canonicalOrigin: "https://demo-a.example", commerce: { provider: "simulated", leads: true }, acceptedContrastPairs: [] };
    expect(parseTenantConfig(base).ok).toBe(true);
    for (const id of RESERVED_TENANT_IDS) {
      const result = parseTenantConfig({ ...base, tenantId: id });
      expect(result.ok, id).toBe(false);
      if (!result.ok) expect(result.issues).toContainEqual({ path: "/tenantId", message: "El identificador está reservado por la plataforma" });
    }
    for (const host of ["demo-b---servicio-abc-ue.a.run.app", "servicio.a.run.app", "demo-b.localhost", "a---b.example"]) {
      expect(isPlatformHost(host), host).toBe(true);
      const result = parseTenantConfig({ ...base, domains: ["demo-a.example", host] });
      expect(result.ok, host).toBe(false);
      if (!result.ok) expect(result.issues).toContainEqual({ path: "/domains/1", message: "El dominio pertenece a la plataforma" });
    }
    expect(isPlatformHost("tienda.demo-a.example")).toBe(false);
    expect(isPlatformHost("run.app.example")).toBe(false);
  });
});
