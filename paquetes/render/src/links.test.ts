import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";
import type { Link } from "@novusitios/esquema";
import { INERT_LINK, linkHref, systemHref } from "./links.ts";

describe("systemHref", () => {
  it("una ruta fija devuelve su dirección sin tocar el identificador", () => {
    expect(systemHref(demoSiteA.routes, "shop")).toBe("/tienda/");
    expect(systemHref(demoSiteB.routes, "cart")).toBe("/canasta/");
    expect(systemHref(demoSiteB.routes, "search", "x")).toBe("/busqueda/");
  });

  it("un prefijo arma la dirección con el identificador", () => {
    expect(systemHref(demoSiteA.routes, "productPrefix", "chal-demo")).toBe("/product/chal-demo/");
    expect(systemHref(demoSiteB.routes, "productCategoryPrefix", "tazas")).toBe("/catalogo/tazas/");
  });

  it("un prefijo sin identificador válido lanza RangeError", () => {
    for (const slug of [undefined, "", "A", "a/b", "a b", "../x", "x".repeat(101)]) {
      expect(() => systemHref(demoSiteA.routes, "productPrefix", slug)).toThrow(RangeError);
    }
  });
});

describe("linkHref", () => {
  it("enlace interno con y sin ancla", () => {
    expect(linkHref({ type: "internal", path: "/nosotros/" })).toEqual({ href: "/nosotros/", external: false });
    expect(linkHref({ type: "internal", path: "/materiales/lana/", anchor: "cuidados" })).toEqual({ href: "/materiales/lana/#cuidados", external: false });
  });

  it("enlaces externos", () => {
    expect(linkHref({ type: "whatsapp", number: "59170000001" })).toEqual({ href: "https://wa.me/59170000001", external: true });
    expect(linkHref({ type: "phone", number: "59122000001" })).toEqual({ href: "tel:+59122000001", external: true });
    expect(linkHref({ type: "email", address: "hola@demo-a.example" })).toEqual({ href: "mailto:hola@demo-a.example", external: true });
  });

  it("redes sociales", () => {
    expect(linkHref({ type: "social", network: "facebook", user: "demo.a" }).href).toBe("https://www.facebook.com/demo.a");
    expect(linkHref({ type: "social", network: "instagram", user: "demo_a" }).href).toBe("https://www.instagram.com/demo_a/");
    expect(linkHref({ type: "social", network: "tiktok", user: "demo_a" }).href).toBe("https://www.tiktok.com/@demo_a");
  });
});

describe("linkHref con datos que se saltaron el esquema", () => {
  const unknownType = { type: "telegrama", user: "x" } as unknown as Link;
  const unknownNetwork = { type: "social", network: "myspace", user: "x" } as unknown as Link;
  const inheritedNetwork = { type: "social", network: "toString", user: "x" } as unknown as Link;

  it("un tipo o una red desconocidos devuelven el destino inerte, sin lanzar", () => {
    for (const link of [unknownType, unknownNetwork, inheritedNetwork]) expect(linkHref(link)).toEqual(INERT_LINK);
  });
});
