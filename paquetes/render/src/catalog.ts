import { ROUTE_SLUG_REGEX, type Site } from "@novusitios/esquema";
import type { RouteResolution } from "./resolve.ts";

export type CatalogImage = { src: string; alt: string; width: number; height: number };

export type CatalogCategory = {
  slug: string;
  name: string;
  parentSlug: string | null;
  description: string | null;
  image: CatalogImage | null;
};

export type CatalogProduct = {
  slug: string;
  name: string;
  sku: string;
  /** Precio ya formateado: el componente nunca calcula montos. */
  priceLabel: string;
  inStock: boolean;
  categorySlugs: string[];
  images: CatalogImage[];
};

/** Puerto de lectura del catálogo del comercio. El bloque 4 lo conecta a un comercio real. */
export type CatalogReader = {
  rootCategories(): Promise<CatalogCategory[]>;
  categoryBySlug(slug: string): Promise<CatalogCategory | null>;
  productsByCategory(slug: string): Promise<CatalogProduct[]>;
  productBySlug(slug: string): Promise<CatalogProduct | null>;
  productsBySkus(skus: readonly string[]): Promise<CatalogProduct[]>;
  search(q: string): Promise<CatalogProduct[]>;
};

/** Catálogo sin categorías ni productos. */
export const emptyCatalog: CatalogReader = Object.freeze({
  rootCategories: async () => [],
  categoryBySlug: async () => null,
  productsByCategory: async () => [],
  productBySlug: async () => null,
  productsBySkus: async () => [],
  search: async () => [],
});

export type PageData = { rootCategories: CatalogCategory[] };

/**
 * Datos asíncronos de una página, cargados antes de dibujarla (los componentes son síncronos).
 * PLAN: en este PR solo se carga `rootCategories` (cabecera y mapa del sitio); el PR E lo completa con `q` y las vistas de tienda.
 */
export async function loadPageData(_site: Site, _resolution: RouteResolution, catalog: CatalogReader): Promise<PageData> {
  return { rootCategories: await catalog.rootCategories() };
}

export type SitemapData = { categories: CatalogCategory[]; products: CatalogProduct[] };

/**
 * Categorías raíz y los productos de cada una, sin repetir.
 * PLAN: el puerto no tiene un listado completo; el mapa del sitio usa las categorías raíz y sus productos hasta que el bloque 4 lo defina.
 */
export async function loadSitemapData(catalog: CatalogReader): Promise<SitemapData> {
  const categories = (await catalog.rootCategories()).filter((c) => ROUTE_SLUG_REGEX.test(c.slug));
  const bySlug = new Map<string, CatalogProduct>();
  for (const category of categories) {
    for (const product of await catalog.productsByCategory(category.slug)) {
      if (!bySlug.has(product.slug)) bySlug.set(product.slug, product);
    }
  }
  return { categories, products: [...bySlug.values()] };
}
