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
  /** Subcategorías directas de una categoría. */
  childCategories(slug: string): Promise<CatalogCategory[]>;
  /** Todos los productos del catálogo, sin repetir. */
  allProducts(): Promise<CatalogProduct[]>;
  categoryBySlug(slug: string): Promise<CatalogCategory | null>;
  productsByCategory(slug: string): Promise<CatalogProduct[]>;
  productBySlug(slug: string): Promise<CatalogProduct | null>;
  productsBySkus(skus: readonly string[]): Promise<CatalogProduct[]>;
  search(q: string): Promise<CatalogProduct[]>;
};

/** Catálogo sin categorías ni productos. */
export const emptyCatalog: CatalogReader = Object.freeze({
  rootCategories: async () => [],
  childCategories: async () => [],
  allProducts: async () => [],
  categoryBySlug: async () => null,
  productsByCategory: async () => [],
  productBySlug: async () => null,
  productsBySkus: async () => [],
  search: async () => [],
});

/** Longitud máxima del texto de búsqueda que se usa y se muestra (en caracteres). */
export const MAX_SEARCH_QUERY_LENGTH = 80;

/** Productos que se muestran como relacionados en la ficha de un producto. */
const MAX_RELATED_PRODUCTS = 4;

/** Productos que se dibujan como máximo en la tienda. */
const MAX_SHOP_PRODUCTS = 48;

/** Resultados que se dibujan como máximo para una búsqueda. */
const MAX_SEARCH_RESULTS = 48;

/** Unidades UTF-16 que se examinan como máximo: un múltiplo del máximo, para no recorrer una entrada de tamaño arbitrario. */
const SEARCH_SCAN_UNITS = MAX_SEARCH_QUERY_LENGTH * 4;

/**
 * Texto de búsqueda a partir del valor crudo de `?q=` (no confiable): toma el primer valor, lo acota antes de recorrerlo,
 * quita los caracteres de formato Unicode (categoría Cf: marcas de dirección, anchos cero, BOM, guion blando)
 * y los sustitutos sueltos (categoría Cs: mitades de par sin su pareja),
 * reemplaza los de control por un espacio, normaliza a NFC, compacta los espacios y acota la longitud a puntos de código.
 * Nunca se arma una dirección con él; solo se muestra escapado y se consulta.
 */
export function normalizeSearchQuery(raw: string | readonly string[] | undefined): string {
  // El valor llega de la dirección y no es confiable: lo que no sea cadena (o lista cuyo primer valor no lo sea) cuenta como vacío.
  const candidate: unknown = Array.isArray(raw) ? raw[0] : raw;
  const first = typeof candidate === "string" ? candidate : "";
  let head = first.slice(0, SEARCH_SCAN_UNITS);
  // Un corte que deja medio par sustituto al final deja un carácter huérfano: se descarta.
  const last = head.charCodeAt(head.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1);
  let clean = "";
  for (const ch of head.replace(/[\p{Cf}\p{Cs}]/gu, "")) {
    const code = ch.codePointAt(0) ?? 0;
    clean += code < 0x20 || (code >= 0x7f && code < 0xa0) ? " " : ch;
  }
  return Array.from(clean.normalize("NFC").replace(/\s+/g, " ").trim())
    .slice(0, MAX_SEARCH_QUERY_LENGTH)
    .join("")
    .trim();
}

/** Lo que una vista de tienda necesita del catálogo, ya cargado. `missing`: el producto o la categoría no existen. */
export type PageView =
  | { kind: "none" }
  | { kind: "missing" }
  | { kind: "shop"; categories: CatalogCategory[]; products: CatalogProduct[] }
  | { kind: "category"; category: CatalogCategory; children: CatalogCategory[]; products: CatalogProduct[] }
  | { kind: "product"; product: CatalogProduct; category: CatalogCategory | null; related: CatalogProduct[] }
  | { kind: "search"; query: string; results: CatalogProduct[] };

export type PageData = {
  rootCategories: CatalogCategory[];
  /** Productos de cada bloque `featuredProducts` de la página (por id de bloque): solo los SKU encontrados, en orden. */
  featured: ReadonlyMap<string, CatalogProduct[]>;
  view: PageView;
};

/** Datos de una página que no depende del catálogo: un objeto nuevo en cada llamada, sin estado compartido que alguien pueda mutar. */
export function emptyPageData(): PageData {
  return { rootCategories: [], featured: new Map<string, CatalogProduct[]>(), view: { kind: "none" } };
}

/** Solo los SKU pedidos que el catálogo devolvió, en el orden pedido y sin repetir. */
function pickSkus(skus: readonly string[], found: readonly CatalogProduct[]): CatalogProduct[] {
  const picked: CatalogProduct[] = [];
  for (const sku of skus) {
    const product = found.find((p) => p.sku === sku);
    if (product !== undefined && !picked.includes(product)) picked.push(product);
  }
  return picked;
}

async function loadView(resolution: RouteResolution, catalog: CatalogReader, rootCategories: CatalogCategory[], q: string | readonly string[] | undefined): Promise<PageView> {
  if (resolution.kind !== "system") return { kind: "none" };
  switch (resolution.key) {
    case "shop":
      return { kind: "shop", categories: rootCategories, products: (await catalog.allProducts()).slice(0, MAX_SHOP_PRODUCTS) };
    case "productCategoryPrefix": {
      const slug = resolution.slug;
      const category = slug === undefined ? null : await catalog.categoryBySlug(slug);
      if (category === null) return { kind: "missing" };
      return { kind: "category", category, children: await catalog.childCategories(category.slug), products: await catalog.productsByCategory(category.slug) };
    }
    case "productPrefix": {
      const slug = resolution.slug;
      const product = slug === undefined ? null : await catalog.productBySlug(slug);
      if (product === null) return { kind: "missing" };
      let category: CatalogCategory | null = null;
      for (const categorySlug of product.categorySlugs) {
        category = await catalog.categoryBySlug(categorySlug);
        if (category !== null) break;
      }
      const siblings = category === null ? [] : await catalog.productsByCategory(category.slug);
      return { kind: "product", product, category, related: siblings.filter((p) => p.slug !== product.slug).slice(0, MAX_RELATED_PRODUCTS) };
    }
    case "search": {
      const query = normalizeSearchQuery(q);
      return { kind: "search", query, results: query === "" ? [] : (await catalog.search(query)).slice(0, MAX_SEARCH_RESULTS) };
    }
    // PLAN: no existen pedidos en el bloque 3 (la confirmación se resuelve como «no encontrado» antes de llegar aquí).
    case "orderPrefix":
    case "cart":
    case "checkout":
      return { kind: "none" };
  }
}

/**
 * Datos asíncronos de una página, cargados antes de dibujarla (los componentes son síncronos): categorías raíz para la
 * cabecera, los productos destacados de la página y lo que pide la vista de tienda. `q` es el valor crudo y no confiable de
 * `?q=`; aquí se normaliza.
 */
export async function loadPageData(_site: Site, resolution: RouteResolution, catalog: CatalogReader, q?: string | readonly string[]): Promise<PageData> {
  const rootCategories = await catalog.rootCategories();
  const featured = new Map<string, CatalogProduct[]>();
  if (resolution.kind === "page") {
    for (const block of resolution.page.blocks) {
      if (block.type === "featuredProducts") featured.set(block.id, pickSkus(block.skus, await catalog.productsBySkus(block.skus)));
    }
  }
  return { rootCategories, featured, view: await loadView(resolution, catalog, rootCategories, q) };
}

export type SitemapData = { categories: CatalogCategory[]; products: CatalogProduct[] };

/** Categorías raíz con todas sus descendientes, sin repetir (un ciclo en los datos no repite ni cuelga). */
async function categoryTree(catalog: CatalogReader): Promise<CatalogCategory[]> {
  const bySlug = new Map<string, CatalogCategory>();
  // Copia: la lista del lector no se altera.
  const pending = [...(await catalog.rootCategories())];
  for (let i = 0; i < pending.length; i++) {
    const category = pending[i]!;
    if (bySlug.has(category.slug) || !ROUTE_SLUG_REGEX.test(category.slug)) continue;
    bySlug.set(category.slug, category);
    pending.push(...(await catalog.childCategories(category.slug)));
  }
  return [...bySlug.values()];
}

/** Todas las categorías alcanzables desde las raíz y todos los productos del catálogo. */
export async function loadSitemapData(catalog: CatalogReader): Promise<SitemapData> {
  return { categories: await categoryTree(catalog), products: await catalog.allProducts() };
}
