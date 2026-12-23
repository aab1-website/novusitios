import { demoSiteA } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";
import { MAX_SEARCH_QUERY_LENGTH, emptyCatalog, emptyPageData, loadPageData, loadSitemapData, normalizeSearchQuery, type CatalogCategory, type CatalogProduct, type CatalogReader } from "./catalog.ts";
import { demoCatalogA, demoCatalogB } from "./fixtures/index.ts";

const cat = (slug: string): CatalogCategory => ({ slug, name: slug, parentSlug: null, description: null, image: null });
const prod = (slug: string, categorySlugs: string[]): CatalogProduct => ({ slug, name: slug, sku: slug.toUpperCase(), priceLabel: "Bs 1,00", inStock: true, categorySlugs, images: [] });

describe("emptyCatalog", () => {
  it("no tiene nada y está congelado", async () => {
    expect(Object.isFrozen(emptyCatalog)).toBe(true);
    expect(await emptyCatalog.rootCategories()).toEqual([]);
    expect(await emptyCatalog.childCategories("x")).toEqual([]);
    expect(await emptyCatalog.allProducts()).toEqual([]);
    expect(await emptyCatalog.categoryBySlug("x")).toBeNull();
    expect(await emptyCatalog.productsByCategory("x")).toEqual([]);
    expect(await emptyCatalog.productBySlug("x")).toBeNull();
    expect(await emptyCatalog.productsBySkus(["A"])).toEqual([]);
    expect(await emptyCatalog.search("x")).toEqual([]);
  });
});

describe("loadPageData y loadSitemapData", () => {
  const reader: CatalogReader = {
    ...emptyCatalog,
    rootCategories: async () => [cat("uno"), cat("Mala Dirección"), cat("dos")],
    productsByCategory: async (slug) => (slug === "uno" ? [prod("p1", ["uno"]), prod("p2", ["uno", "dos"])] : [prod("p2", ["uno", "dos"])]),
    allProducts: async () => [prod("p1", ["uno"]), prod("p2", ["uno", "dos"]), prod("suelto", [])],
    // `hija` cuelga de «uno»; su hija vuelve a nombrar a «uno»: el ciclo no repite ni cuelga.
    childCategories: async (slug) => (slug === "uno" ? [cat("hija")] : slug === "hija" ? [cat("uno")] : []),
  };

  it("la página carga las categorías raíz", async () => {
    expect((await loadPageData(demoSiteA, { kind: "notFound" }, reader)).rootCategories.map((c) => c.slug)).toEqual(["uno", "Mala Dirección", "dos"]);
  });

  it("el mapa toma las categorías válidas, sus descendientes y todos los productos", async () => {
    const data = await loadSitemapData(reader);
    expect(data.categories.map((c) => c.slug)).toEqual(["uno", "dos", "hija"]);
    expect(data.products.map((p) => p.slug)).toEqual(["p1", "p2", "suelto"]);
  });

  it("la tienda lista todos los productos, también los que no tienen categoría, con un tope de 48", async () => {
    const many = Array.from({ length: 60 }, (_, i) => prod(`p${i}`, []));
    const data = await loadPageData(demoSiteA, { kind: "system", key: "shop" }, { ...reader, allProducts: async () => many });
    expect(data.view.kind === "shop" && data.view.products.map((p) => p.slug)).toEqual(many.slice(0, 48).map((p) => p.slug));
  });
});

describe("loadPageData: vistas de la tienda", () => {
  const route = (key: "shop" | "productPrefix" | "productCategoryPrefix" | "search" | "cart", slug?: string) => ({ kind: "system" as const, key, ...(slug === undefined ? {} : { slug }) });

  it("la tienda trae las categorías raíz y sus productos sin repetir", async () => {
    const data = await loadPageData(demoSiteA, route("shop"), demoCatalogA);
    expect(data.view.kind).toBe("shop");
    if (data.view.kind === "shop") {
      expect(data.view.categories.map((c) => c.slug)).toEqual(["chales", "mantas"]);
      expect(data.view.products.map((p) => p.slug)).toEqual(["chal-demo", "manta-demo"]);
    }
  });

  it("con el catálogo vacío la tienda no trae nada", async () => {
    const data = await loadPageData(demoSiteA, route("shop"), emptyCatalog);
    expect(data.view).toEqual({ kind: "shop", categories: [], products: [] });
  });

  it("una categoría y un producto desconocidos son «missing»; los conocidos traen su contenido (E2)", async () => {
    expect((await loadPageData(demoSiteA, route("productCategoryPrefix", "no-existe"), demoCatalogA)).view).toEqual({ kind: "missing" });
    expect((await loadPageData(demoSiteA, route("productPrefix", "no-existe"), demoCatalogA)).view).toEqual({ kind: "missing" });
    const category = (await loadPageData(demoSiteA, route("productCategoryPrefix", "chales"), demoCatalogA)).view;
    expect(category.kind === "category" && category.products.map((p) => p.slug)).toEqual(["chal-demo", "manta-demo"]);
    const product = (await loadPageData(demoSiteA, route("productPrefix", "chal-demo"), demoCatalogA)).view;
    expect(product.kind === "product" && product.product.priceLabel).toBe("Bs 100,00");
    expect(product.kind === "product" && product.category?.slug).toBe("chales");
    expect(product.kind === "product" && product.related.map((p) => p.slug)).toEqual(["manta-demo"]);
  });

  it("un producto sin categoría conocida no tiene relacionados ni categoría", async () => {
    const lonely: CatalogReader = { ...emptyCatalog, productBySlug: async () => prod("solo", ["no-existe"]) };
    const view = (await loadPageData(demoSiteA, route("productPrefix", "solo"), lonely)).view;
    expect(view).toMatchObject({ kind: "product", category: null, related: [] });
  });

  it("la búsqueda normaliza `q`, no consulta con un texto vacío y acota los resultados", async () => {
    const calls: string[] = [];
    const reader: CatalogReader = { ...emptyCatalog, search: async (q) => (calls.push(q), Array.from({ length: 60 }, (_, i) => prod(`p${i}`, []))) };
    expect((await loadPageData(demoSiteA, route("search"), reader)).view).toEqual({ kind: "search", query: "", results: [] });
    expect((await loadPageData(demoSiteA, route("search"), reader, "   ")).view).toMatchObject({ query: "", results: [] });
    expect(calls).toEqual([]);
    const view = (await loadPageData(demoSiteA, route("search"), reader, "  chal   demo ")).view;
    expect(view.kind === "search" && view.query).toBe("chal demo");
    expect(view.kind === "search" && view.results).toHaveLength(48);
    expect(calls).toEqual(["chal demo"]);
  });

  it("el carrito y el pago no cargan nada", async () => {
    expect((await loadPageData(demoSiteA, route("cart"), demoCatalogA)).view).toEqual({ kind: "none" });
    expect(emptyPageData().view).toEqual({ kind: "none" });
    // Cada llamada devuelve objetos propios: mutar uno no afecta a otro.
    const a = emptyPageData();
    a.rootCategories.push(cat("x"));
    expect(emptyPageData().featured).not.toBe(a.featured);
    expect(emptyPageData().rootCategories).toEqual([]);
  });

  it("los destacados salen de los SKU encontrados, en el orden pedido, sin repetir ni inventar", async () => {
    const page = { ...demoSiteA.pages[0]!, blocks: [{ id: "dest", type: "featuredProducts" as const, skus: ["DEMO-002", "NO-EXISTE", "DEMO-001", "DEMO-002"] }] };
    const data = await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA);
    expect(data.featured.get("dest")?.map((p) => p.sku)).toEqual(["DEMO-002", "DEMO-001"]);
    expect(data.view).toEqual({ kind: "none" });
    expect((await loadPageData(demoSiteA, { kind: "page", page }, emptyCatalog)).featured.get("dest")).toEqual([]);
  });
});

describe("normalizeSearchQuery", () => {
  it("toma el primer valor, quita controles, compacta espacios y acota la longitud", () => {
    expect(normalizeSearchQuery(undefined)).toBe("");
    expect(normalizeSearchQuery(["uno", "dos"])).toBe("uno");
    expect(normalizeSearchQuery([])).toBe("");
    expect(normalizeSearchQuery("  a\u0000b\u007f\tc\n\nd  ")).toBe("a b c d");
    expect(Array.from(normalizeSearchQuery("x".repeat(500)))).toHaveLength(MAX_SEARCH_QUERY_LENGTH);
    // Cortar por caracteres, no por unidades de código: un emoji no se parte.
    expect(normalizeSearchQuery("😀".repeat(200))).toBe("😀".repeat(MAX_SEARCH_QUERY_LENGTH));
  });

  it("quita los sustitutos sueltos, también en medio del texto, y conserva los pares válidos", () => {
    expect(normalizeSearchQuery("a\uD800b")).toBe("ab");
    expect(normalizeSearchQuery("a\uDC00b")).toBe("ab");
    expect(normalizeSearchQuery("\uDE00\uD83D")).toBe("");
    expect(normalizeSearchQuery("x\uD83D\uD83D\uDE00y")).toBe("x😀y");
    expect(normalizeSearchQuery("😀\uDC00")).toBe("😀");
  });

  it("no lanza si el valor no es una cadena: lo trata como vacío", () => {
    const loose = normalizeSearchQuery as (raw: unknown) => string;
    for (const value of [null, 42, true, {}, Symbol("x"), () => "x", [42], [null], [{}], [[]]]) {
      expect(loose(value), String(typeof value)).toBe("");
    }
    expect(loose(["ok", 42])).toBe("ok");
  });

  it("quita los caracteres de formato Unicode (Cf), también los de dirección", () => {
    expect(normalizeSearchQuery("\u202Echal")).toBe("chal");
    expect(normalizeSearchQuery("ch\u200Bal\u200D")).toBe("chal");
    expect(normalizeSearchQuery("\uFEFFchal\u00AD")).toBe("chal");
    expect(normalizeSearchQuery("\u2066chal\u2069\u2060")).toBe("chal");
  });

  it("normaliza a NFC: la «á» descompuesta es igual a la compuesta", () => {
    expect(normalizeSearchQuery("a\u0301")).toBe("\u00e1");
    expect(normalizeSearchQuery("a\u0301")).toBe(normalizeSearchQuery("\u00e1"));
  });

  it("una entrada de 1 MB se acota antes de recorrerla", () => {
    const huge = "x".repeat(1024 * 1024);
    const result = normalizeSearchQuery(huge);
    expect(result).toBe("x".repeat(MAX_SEARCH_QUERY_LENGTH));
    expect(normalizeSearchQuery("\u200B".repeat(1024 * 1024) + "chal")).toBe("");
  });

  it("un emoji en el borde del corte no deja un carácter huérfano", () => {
    for (const pad of [0, 1]) {
      const input = " ".repeat(pad) + "😀".repeat(400);
      const result = normalizeSearchQuery(input);
      expect(result).toBe("😀".repeat(MAX_SEARCH_QUERY_LENGTH));
    }
    // Corte exacto sobre un par sustituto: 319 unidades de relleno y luego el emoji.
    expect(normalizeSearchQuery("a".repeat(319) + "😀")).toBe("a".repeat(MAX_SEARCH_QUERY_LENGTH));
  });

  it("no altera el texto de un intento de inyección: se escapa al dibujarlo", () => {
    expect(normalizeSearchQuery('"><script>alert(1)</script>')).toBe('"><script>alert(1)</script>');
  });
});

describe("catálogos ficticios", () => {
  it("A y B tienen sus categorías, productos y precios con el formato de bolivianos", async () => {
    expect((await demoCatalogA.productBySlug("chal-demo"))?.sku).toBe("DEMO-001");
    expect((await demoCatalogA.productBySlug("manta-demo"))?.inStock).toBe(false);
    expect((await demoCatalogB.productBySlug("jarra-demo"))?.priceLabel).toBe("Bs 123,45");
    expect(await demoCatalogB.productBySlug("chal-demo")).toBeNull();
    expect((await demoCatalogA.search("MANTA")).map((p) => p.slug)).toEqual(["manta-demo"]);
    expect((await demoCatalogA.search("demo-001")).map((p) => p.slug)).toEqual(["chal-demo"]);
    expect(await demoCatalogA.search("zzz")).toEqual([]);
    expect(Object.isFrozen(demoCatalogA)).toBe(true);
  });
});
