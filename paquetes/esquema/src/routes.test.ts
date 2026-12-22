import { describe, expect, it } from "vitest";
import { demoSiteA, demoSiteB } from "./fixtures/index.ts";
import {
  LINKABLE_SYSTEM_ROUTES,
  INTERNAL_ROUTE_PREFIX,
  PLATFORM_RESERVED_PREFIXES,
  RoutesSchema,
  SYSTEM_ROUTE_KEYS,
  SYSTEM_ROUTE_KIND,
  SystemRoutePathSchema,
  isPlatformReserved,
  isUnderPrefix,
  matchSystemRoute,
} from "./routes.ts";

describe("SystemRoutePathSchema", () => {
  it("rechaza formatos inválidos", () => {
    for (const bad of ["/", "/tienda", "tienda/", "/Tienda/", "/a_b/", "/a/b/c/d/", `/${"a".repeat(59)}/`]) {
      expect(SystemRoutePathSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
  it("acepta de 1 a 3 segmentos", () => {
    expect(SystemRoutePathSchema.safeParse("/a/").success).toBe(true);
    expect(SystemRoutePathSchema.safeParse("/a/b/c/").success).toBe(true);
  });
  it("los mensajes están en español", () => {
    expect(SystemRoutePathSchema.safeParse("/Tienda/").error?.issues[0]?.message).toContain("de 1 a 3 segmentos");
    expect(SystemRoutePathSchema.safeParse(`/${"a".repeat(59)}/`).error?.issues[0]?.message).toBe("Máximo 60 caracteres");
  });
  it("RoutesSchema rechaza una clave de más y una faltante", () => {
    expect(RoutesSchema.safeParse({ ...demoSiteA.routes, extra: "/x/" }).success).toBe(false);
    const missing = Object.fromEntries(Object.entries(demoSiteA.routes).filter(([k]) => k !== "search"));
    expect(RoutesSchema.safeParse(missing).success).toBe(false);
    expect(RoutesSchema.safeParse(demoSiteA.routes).success).toBe(true);
  });
});

describe("matchSystemRoute", () => {
  const a = demoSiteA.routes;
  const b = demoSiteB.routes;
  it("con las rutas de A", () => {
    expect(matchSystemRoute(a, "/tienda/")).toEqual({ key: "shop" });
    expect(matchSystemRoute(a, "/product/x-1/")).toEqual({ key: "productPrefix", slug: "x-1" });
    expect(matchSystemRoute(a, "/product/")).toBeNull();
    expect(matchSystemRoute(a, "/product/a/b/")).toBeNull();
    expect(matchSystemRoute(a, "/product/A/")).toBeNull();
    expect(matchSystemRoute(a, "/pago/pedido/abc/")).toEqual({ key: "orderPrefix", slug: "abc" });
    expect(matchSystemRoute(a, "/pago/")).toEqual({ key: "checkout" });
    expect(matchSystemRoute(a, "/otra/")).toBeNull();
    expect(matchSystemRoute(a, "/")).toBeNull();
  });
  it("con las rutas de B", () => {
    expect(matchSystemRoute(b, "/catalogo/")).toEqual({ key: "shop" });
    expect(matchSystemRoute(b, "/catalogo/tazas/")).toEqual({ key: "productCategoryPrefix", slug: "tazas" });
  });
  it("las claves coinciden entre constantes y esquema", () => {
    expect([...SYSTEM_ROUTE_KEYS]).toEqual(Object.keys(RoutesSchema.shape));
    expect(Object.keys(SYSTEM_ROUTE_KIND)).toEqual([...SYSTEM_ROUTE_KEYS]);
    expect(LINKABLE_SYSTEM_ROUTES).not.toContain("orderPrefix");
    expect(LINKABLE_SYSTEM_ROUTES).toHaveLength(SYSTEM_ROUTE_KEYS.length - 1);
  });
});

describe("prefijos", () => {
  it("isPlatformReserved", () => {
    expect([...PLATFORM_RESERVED_PREFIXES]).toEqual(["/api/", "/health/", "/sitio-interno/"]);
    expect(Object.isFrozen(PLATFORM_RESERVED_PREFIXES)).toBe(true);
    expect(INTERNAL_ROUTE_PREFIX).toBe("/sitio-interno/");
    expect(isPlatformReserved("/sitio-interno/demo-a/x/")).toBe(true);
    expect(isPlatformReserved("/sitio-interno/")).toBe(true);
    expect(isPlatformReserved("/sitio-interno")).toBe(false);
    expect(isPlatformReserved("/api/x/")).toBe(true);
    expect(isPlatformReserved("/health/")).toBe(true);
    expect(isPlatformReserved("/apix/")).toBe(false);
    expect(isPlatformReserved("/interno/x/", ["/interno/"])).toBe(true);
  });
  it("isUnderPrefix", () => {
    expect(isUnderPrefix("/a/b/", "/a/")).toBe(true);
    expect(isUnderPrefix("/a/", "/a/")).toBe(false);
    expect(isUnderPrefix("/b/", "/a/")).toBe(false);
  });
});
