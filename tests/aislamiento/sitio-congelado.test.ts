import { describe, expect, it, vi } from "vitest";
import { getCatalogReader, getSite } from "@/lib/tenancy/repositorio";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

// El sitio que entrega la puerta de datos es el objeto compartido del proceso: nadie puede alterarlo.
vi.mock("server-only", () => ({}));

/** Objetos y listas sin congelar dentro de `value`, por ruta. */
function mutablePaths(value: unknown, path = "$"): string[] {
  if (value === null || typeof value !== "object") return [];
  const own = Object.isFrozen(value) ? [] : [path];
  return own.concat(Object.entries(value).flatMap(([key, child]) => mutablePaths(child, `${path}.${key}`)));
}

describe("sitio congelado", () => {
  it.each(["demo-a", "demo-b", "demo-c"])("el de %s está congelado en profundidad", async (tenant) => {
    const ctx = (await resolveTenantByHost(`${tenant}.example`, "staging"))!;
    const site = await getSite(ctx);
    expect(mutablePaths(site)).toEqual([]);
    const brand = site.brand.name;
    expect(() => {
      site.brand.name = "otro";
    }).toThrow(TypeError);
    expect(() => site.pages.push(site.pages[0]!)).toThrow(TypeError);
    expect(() => {
      site.pages[0]!.path = "/otra/";
    }).toThrow(TypeError);
    expect((await getSite(ctx)).brand.name).toBe(brand);
  });
});

describe("catálogo congelado", () => {
  it.each(["demo-a", "demo-b", "demo-c"])("el de %s entrega categorías y productos congelados en profundidad", async (tenant) => {
    const ctx = (await resolveTenantByHost(`${tenant}.example`, "staging"))!;
    const reader = await getCatalogReader(ctx);
    const categories = await reader.rootCategories();
    expect(categories.length).toBeGreaterThan(0);
    const category = categories[0]!;
    const products = await reader.productsByCategory(category.slug);
    for (const item of [category, await reader.categoryBySlug(category.slug), ...products]) expect(mutablePaths(item)).toEqual([]);
    const name = category.name;
    expect(() => {
      category.name = "otro";
    }).toThrow(TypeError);
    expect((await (await getCatalogReader(ctx)).rootCategories())[0]!.name).toBe(name);
  });
});
