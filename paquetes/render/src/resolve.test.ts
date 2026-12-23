import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";
import { pageMetadata } from "./seo/metadata.ts";
import { emptyPageData } from "./catalog.ts";
import { cacheKeyPath, pathFromSegments, resolveRenderable, resolveRoute, settleResolution } from "./resolve.ts";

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

describe("resolveRenderable", () => {
  const cases: [string, string[] | undefined][] = [
    ["una dirección inexistente", ["no-existe"]],
    ["una dirección en mayúsculas", ["NOSOTROS"]],
    ["la confirmación de un pedido con una referencia mal formada", ["pago", "pedido", "abc"]],
  ];
  for (const [name, segments] of cases) {
    it(`${name} se resuelve como «no encontrado» y sus metadatos llevan noindex`, () => {
      const resolution = resolveRenderable(demoSiteA, pathFromSegments(segments));
      expect(resolution.kind).toBe("notFound");
      for (const env of ["production", "staging"] as const) {
        expect(pageMetadata(demoSiteA, resolution, env).robots).toEqual({ index: false, follow: false });
      }
    });
  }

  it("producto y categoría se resuelven como ruta de sistema y se confirman con el catálogo", () => {
    const product = resolveRenderable(demoSiteA, "/product/chal-demo/");
    expect(product).toEqual({ kind: "system", key: "productPrefix", slug: "chal-demo" });
    expect(settleResolution(product, emptyPageData())).toEqual(product);
    expect(settleResolution(product, { view: { kind: "missing" } })).toEqual({ kind: "notFound" });
    const category = resolveRenderable(demoSiteA, "/product-category/chales/");
    expect(settleResolution(category, { view: { kind: "missing" } })).toEqual({ kind: "notFound" });
    const page = resolveRenderable(demoSiteA, "/nosotros/");
    expect(settleResolution(page, { view: { kind: "missing" } })).toEqual(page);
  });

  it("las páginas y las rutas de sistema con vista se conservan", () => {
    expect(resolveRenderable(demoSiteA, "/nosotros/").kind).toBe("page");
    expect(resolveRenderable(demoSiteA, "/tienda/")).toMatchObject({ kind: "system", key: "shop" });
  });
});

describe("pedidos", () => {
  const ref = "ped-0123456789ab";

  it("orderPrefix con referencia válida resuelve como sistema e inválida como notFound", () => {
    expect(resolveRenderable(demoSiteA, `/pago/pedido/${ref}/`)).toEqual({ kind: "system", key: "orderPrefix", slug: ref });
    for (const bad of ["abc", "ped-0123456789a", "ped-0123456789abc", "ped-0123456789ai", `${ref}/otra`]) {
      expect(resolveRenderable(demoSiteA, `/pago/pedido/${bad}/`), bad).toEqual({ kind: "notFound" });
    }
  });

  it("cacheKeyPath colapsa toda referencia al prefijo", () => {
    const { routes } = demoSiteA;
    for (const other of [ref, "ped-zzzzzzzzzzzz"]) expect(cacheKeyPath(routes, `/pago/pedido/${other}/`)).toBe(routes.orderPrefix);
    for (const path of ["/", "/nosotros/", "/pago/", "/pago/pedido/abc/", "/product/chal-demo/"]) expect(cacheKeyPath(routes, path)).toBe(path);
  });
});
