import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";
import { pathFromSegments, resolveRoute } from "./resolve.ts";

describe("pathFromSegments", () => {
  it("sin segmentos da la portada", () => {
    expect(pathFromSegments(undefined)).toBe("/");
    expect(pathFromSegments([])).toBe("/");
  });

  it("une los segmentos con barra final", () => {
    expect(pathFromSegments(["nosotros"])).toBe("/nosotros/");
    expect(pathFromSegments(["product-category", "chales-1"])).toBe("/product-category/chales-1/");
  });

  it("rechaza mayúsculas, guion bajo, puntos, vacíos y codificaciones", () => {
    for (const bad of [["Nosotros"], ["a_b"], ["a.b"], [""], ["a b"], ["%2e%2e"], ["ñ"], ["a", ""]]) {
      expect(pathFromSegments(bad)).toBeNull();
    }
  });
});

describe("resolveRoute", () => {
  it("una página de contenido de A", () => {
    const r = resolveRoute(demoSiteA, "/nosotros/");
    expect(r.kind).toBe("page");
    if (r.kind === "page") expect(r.page.path).toBe("/nosotros/");
  });

  it("la portada es una página", () => {
    expect(resolveRoute(demoSiteA, "/").kind).toBe("page");
    expect(resolveRoute(demoSiteB, "/").kind).toBe("page");
  });

  it("una dirección desconocida y una reservada dan notFound", () => {
    expect(resolveRoute(demoSiteA, "/no-existe/")).toEqual({ kind: "notFound" });
    expect(resolveRoute(demoSiteA, "/api/x/")).toEqual({ kind: "notFound" });
  });

  it("las rutas de sistema salen de `routes` de cada comercio", () => {
    expect(resolveRoute(demoSiteB, "/catalogo/")).toEqual({ kind: "system", key: "shop" });
    expect(resolveRoute(demoSiteB, "/catalogo/tazas/")).toEqual({ kind: "system", key: "productCategoryPrefix", slug: "tazas" });
    expect(resolveRoute(demoSiteB, "/articulo/jarra-demo/")).toEqual({ kind: "system", key: "productPrefix", slug: "jarra-demo" });
    expect(resolveRoute(demoSiteA, "/tienda/")).toEqual({ kind: "system", key: "shop" });
    // La dirección de la tienda de A no existe en B.
    expect(resolveRoute(demoSiteB, "/tienda/")).toEqual({ kind: "notFound" });
  });

  it("una página de contenido gana sobre una ruta de sistema con la misma dirección", () => {
    const site = { ...demoSiteA, pages: [{ ...demoSiteA.pages[0]!, path: demoSiteA.routes.shop }] };
    expect(resolveRoute(site, demoSiteA.routes.shop).kind).toBe("page");
  });
});
