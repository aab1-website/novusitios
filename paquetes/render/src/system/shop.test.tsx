// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { emptyCatalog, loadPageData, normalizeSearchQuery, type CatalogProduct, type CatalogReader, type PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { demoCatalogA, demoCatalogB } from "../fixtures/index.ts";
import { nullMediaResolver } from "../media.tsx";
import { resolveRenderable, settleResolution } from "../resolve.ts";
import { CartPage, CheckoutPage } from "./CartPage.tsx";
import { SearchPage } from "./SearchPage.tsx";
import { SystemView } from "./SystemView.tsx";

const ctxFor = (site: Site): RenderContext => ({ site, media: nullMediaResolver, env: "staging", currentPath: "" });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const catalogOf = (site: Site): CatalogReader => (site === demoSiteB ? demoCatalogB : demoCatalogA);

/** Dibuja la ruta de sistema como lo hace la página: resolver, cargar datos, confirmar y dibujar. */
async function drawRoute(site: Site, path: string, catalog: CatalogReader = catalogOf(site), q?: string): Promise<{ html: string; resolution: ReturnType<typeof settleResolution>; data: PageData }> {
  const requested = resolveRenderable(site, path);
  const data = await loadPageData(site, requested, catalog, q);
  const resolution = settleResolution(requested, data);
  if (resolution.kind !== "system") return { html: "", resolution, data };
  return { html: renderToStaticMarkup(<SystemView ctx={ctxFor(site)} routeKey={resolution.key} data={data} />), resolution, data };
}

const doc = (html: string): Document => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
const levels = (html: string): number[] => [...doc(html).body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((el) => Number(el.tagName.slice(1)));
const hrefs = (html: string): string[] => [...doc(html).body.querySelectorAll("a[href]")].map((a) => a.getAttribute("href") ?? "");
/** Fuera de Next (sin `trailingSlash`) `next/link` quita la barra final. */
const withSlash = (href: string): string => (href.endsWith("/") ? href : `${href}/`);

function expectValidHeadings(html: string, label: string): void {
  const l = levels(html);
  expect(l.filter((x) => x === 1), `${label}: un solo h1 (${l.join(",")})`).toHaveLength(1);
  expect(l[0], `${label}: el h1 va primero (${l.join(",")})`).toBe(1);
  for (let i = 1; i < l.length; i++) expect(l[i] ?? 0, `${label}: salto (${l.join(",")})`).toBeLessThanOrEqual((l[i - 1] ?? 0) + 1);
}

const PATHS = (site: Site): string[] => [
  site.routes.shop,
  `${site.routes.productCategoryPrefix}${site === demoSiteB ? "tazas" : "chales"}/`,
  `${site.routes.productPrefix}${site === demoSiteB ? "jarra-demo" : "chal-demo"}/`,
  site.routes.search,
  site.routes.cart,
  site.routes.checkout,
];

describe("vistas de tienda de A y B (E1 a E3)", () => {
  for (const [name, site] of [["A", demoSiteA], ["B", demoSiteB]] as const) {
    it(`${name}: cada vista tiene un h1, es el primero y no salta niveles, con catálogo y sin él`, async () => {
      for (const catalog of [catalogOf(site), emptyCatalog]) {
        for (const p of PATHS(site)) {
          const { html, resolution } = await drawRoute(site, p, catalog);
          if (resolution.kind === "system") expectValidHeadings(html, `${name} ${p}`);
        }
      }
    });

    it(`${name}: todas las direcciones de las vistas salen de las rutas del comercio`, async () => {
      const own = new Set([site.routes.shop, site.routes.cart, site.routes.search].map(withSlash));
      for (const p of PATHS(site)) {
        const { html } = await drawRoute(site, p);
        for (const href of hrefs(html).map(withSlash)) {
          const known = own.has(href) || href.startsWith(site.routes.productPrefix) || href.startsWith(site.routes.productCategoryPrefix);
          expect(known, `${name} ${p}: dirección ajena ${href}`).toBe(true);
        }
      }
    });
  }

  it("la tienda muestra el héroe, las categorías y los productos con sus precios y «Agotado»", async () => {
    const { html } = await drawRoute(demoSiteA, "/tienda/");
    const d = doc(html);
    expect(d.querySelector("[data-heroe]")).not.toBeNull();
    expect(d.querySelector("h1")?.textContent).toBe(demoSiteA.systemPages.shop.title);
    const h2 = [...d.querySelectorAll("h2")].map((e) => e.textContent);
    expect(h2).toEqual([demoSiteA.systemPages.shop.categoriesTitle, demoSiteA.systemPages.shop.productsTitle]);
    expect(html).toContain("Chales");
    expect(html).toContain("Bs 100,00");
    expect(html).toContain("Bs 250,50");
    expect(d.querySelectorAll("article")).toHaveLength(2);
    expect(html.split("Agotado").length - 1).toBe(1);
    expect(hrefs(html).map(withSlash)).toEqual(expect.arrayContaining(["/product-category/chales/", "/product/chal-demo/"]));
  });

  it("con el catálogo vacío la tienda muestra el héroe y el texto vacío, sin categorías (E1)", async () => {
    const { html } = await drawRoute(demoSiteA, "/tienda/", emptyCatalog);
    const d = doc(html);
    expect(d.querySelector("[data-heroe]")).not.toBeNull();
    expect(html).toContain("No hay productos en esta sección por el momento.");
    expect(html).not.toContain(demoSiteA.systemPages.shop.categoriesTitle);
    expect(d.querySelectorAll("article")).toHaveLength(0);
  });

  it("B usa sus direcciones y nada de A", async () => {
    const { html } = await drawRoute(demoSiteB, "/catalogo/");
    expect(hrefs(html).map(withSlash)).toEqual(expect.arrayContaining(["/catalogo/tazas/", "/articulo/jarra-demo/"]));
    for (const old of ["/tienda", "/product/", "/product-category/"]) expect(html).not.toContain(old);
  });

  it("la categoría: héroe con su nombre, migas, descripción de la plantilla y sus productos", async () => {
    const { html } = await drawRoute(demoSiteA, "/product-category/chales/");
    const d = doc(html);
    expect(d.querySelector("h1")?.textContent).toBe("Chales");
    expect(d.querySelector("[data-heroe]")).not.toBeNull();
    const crumbs = [...d.querySelectorAll("nav[aria-label] li")].map((li) => li.textContent);
    expect(crumbs).toEqual([`${demoSiteA.systemPages.shop.title}`, "/Chales"]);
    expect(html).toContain(demoSiteA.systemPages.productCategory.descriptionTemplate.replace("{category}", "Chales"));
    expect(d.querySelectorAll("article")).toHaveLength(2);
  });

  it("el producto muestra el precio tal cual lo entrega el catálogo; sin capacidades, la compra queda deshabilitada (E2)", async () => {
    const { html } = await drawRoute(demoSiteA, "/product/chal-demo/");
    const d = doc(html);
    expect(d.querySelector("h1")?.textContent).toBe("Chal de ejemplo");
    expect(html).toContain("Bs 100,00");
    expect(d.querySelectorAll("form, input")).toHaveLength(0);
    expect(d.querySelectorAll("button, select")).toHaveLength(2);
    for (const control of d.querySelectorAll("button, select")) expect(control.hasAttribute("disabled")).toBe(true);
    // El producto está disponible: «Agotado» solo puede salir en la tarjeta de un relacionado.
    expect(d.querySelector("h1")?.parentElement?.textContent).not.toContain("Agotado");
    expect(d.querySelector("[data-media-placeholder]")?.getAttribute("aria-hidden")).toBe("true");
    expect(html).toContain(demoSiteA.systemPages.product.relatedTitle);
    expect(hrefs(html).map(withSlash)).toEqual(expect.arrayContaining(["/tienda/", "/product-category/chales/", "/product/manta-demo/"]));
    const soldOut = await drawRoute(demoSiteA, "/product/manta-demo/");
    expect(soldOut.html).toContain("Agotado");
  });

  it("el precio es el texto del catálogo: no se recalcula ni se reformatea", async () => {
    const odd: CatalogProduct = { slug: "raro", name: "Raro", sku: "X-1", priceLabel: "Bs 0,07 (oferta)", inStock: true, categorySlugs: [], images: [] };
    const { html } = await drawRoute(demoSiteA, "/product/raro/", { ...emptyCatalog, productBySlug: async () => odd });
    expect(html).toContain("Bs 0,07 (oferta)");
  });

  it("agregar al carrito se habilita solo en el navegador, con un producto disponible y la capacidad del comercio", async () => {
    const button = async (path: string, shopActions: boolean): Promise<HTMLButtonElement> => {
      const data = await loadPageData(demoSiteA, resolveRenderable(demoSiteA, path), demoCatalogA);
      const ctx = { ...ctxFor(demoSiteA), features: { contactForm: false, shopActions } };
      const view = <SystemView ctx={ctx} routeKey="productPrefix" data={data} />;
      const parsed = new DOMParser().parseFromString(`<div>${renderToString(view)}</div>`, "text/html");
      const container = document.body.appendChild(document.adoptNode(parsed.body.firstElementChild!));
      // Sin JavaScript no hay nada que responda al clic: el HTML del servidor siempre va deshabilitado.
      expect(container.querySelector("button")!.hasAttribute("disabled")).toBe(true);
      await act(async () => void hydrateRoot(container, view));
      return container.querySelector("button")!;
    };
    expect((await button("/product/chal-demo/", true)).textContent).toBe("Agregar al carrito");
    expect((await button("/product/chal-demo/", true)).hasAttribute("disabled")).toBe(false);
    expect((await button("/product/chal-demo/", false)).hasAttribute("disabled")).toBe(true);
    expect((await button("/product/manta-demo/", true)).hasAttribute("disabled")).toBe(true);
  });

  it("la categoría con subcategorías las enlaza; sin ellas no dibuja la sección", async () => {
    const child = { slug: "chales-largos", name: "Chales largos", parentSlug: "chales", description: null, image: null };
    const nested: CatalogReader = { ...demoCatalogA, childCategories: async (slug) => (slug === "chales" ? [child] : []) };
    const { html } = await drawRoute(demoSiteA, "/product-category/chales/", nested);
    expect([...doc(html).querySelectorAll("[data-subcategories] a")].map((a) => withSlash(a.getAttribute("href") ?? ""))).toEqual(["/product-category/chales-largos/"]);
    expect(doc(html).querySelector("[data-subcategories]")?.textContent).toBe("Chales largos");
    expectValidHeadings(html, "categoría con hijas");
    expect((await drawRoute(demoSiteA, "/product-category/chales/")).html).not.toContain("data-subcategories");
  });

  it("un producto o una categoría inexistentes se resuelven como «no encontrado» (E2)", async () => {
    for (const p of ["/product/no-existe/", "/product-category/no-existe/", "/pago/pedido/abc/"]) {
      const { resolution } = await drawRoute(demoSiteA, p);
      expect(resolution, p).toEqual({ kind: "notFound" });
    }
    expect((await drawRoute(demoSiteB, "/articulo/chal-demo/")).resolution).toEqual({ kind: "notFound" });
  });

  it("las imágenes del catálogo: solo archivos del propio sitio; lo demás se dibuja como marcador", async () => {
    const withImages = (srcs: string[]): CatalogReader => ({
      ...emptyCatalog,
      productBySlug: async () => ({ slug: "p", name: "P", sku: "S", priceLabel: "Bs 1,00", inStock: true, categorySlugs: [], images: srcs.map((src) => ({ src, alt: "Foto", width: 10, height: 10 })) }),
    });
    const local = (await drawRoute(demoSiteA, "/product/p/", withImages(["/archivos/uno.png", "/archivos/dos.png"]))).html;
    expect(doc(local).querySelectorAll("img")).toHaveLength(2);
    expect(doc(local).querySelectorAll("[data-media-placeholder]")).toHaveLength(0);
    const hostile = (await drawRoute(demoSiteA, "/product/p/", withImages(["https://malo.example/x.png", "//malo.example/x.png", "javascript:alert(1)", "/\\malo.example", "/a\u0001/evil", "/a\u009f/evil", "/a\u007f/evil"]))).html;
    expect(doc(hostile).querySelectorAll("img")).toHaveLength(0);
    expect(doc(hostile).querySelectorAll("[data-media-placeholder]")).toHaveLength(7);
  });

  it("un identificador de catálogo que no cumple la regla de direcciones no rompe la página ni arma una dirección", async () => {
    const bad: CatalogReader = {
      ...demoCatalogA,
      rootCategories: async () => [{ slug: "Mala Dirección", name: "Mala", parentSlug: null, description: null, image: null }],
      allProducts: async () => [{ slug: "a/b", name: "Malo", sku: "M", priceLabel: "Bs 1,00", inStock: true, categorySlugs: [], images: [] }],
    };
    const { html } = await drawRoute(demoSiteA, "/tienda/", bad);
    expect(html).not.toContain("Mala");
    expect(html).not.toContain("Malo");
    expect(html).toContain("No hay productos en esta sección por el momento.");
  });
});

describe("búsqueda", () => {
  const HOSTILE = '"><script>alert(1)</script>';

  it("con un texto normal muestra el conteo y los resultados", async () => {
    const { html } = await drawRoute(demoSiteA, "/buscar/", demoCatalogA, "chal");
    const d = doc(html);
    expect(d.querySelector("h1")?.textContent).toBe(demoSiteA.systemPages.search.title);
    expect(d.querySelector("[role=status]")?.textContent).toBe("1 resultado para «chal»");
    expect(d.querySelectorAll("article")).toHaveLength(1);
    expect(d.querySelector("input")?.getAttribute("placeholder")).toBe(demoSiteA.systemPages.search.placeholder);
    expectValidHeadings(html, "búsqueda");
  });

  it("sin resultados muestra el texto de «sin resultados»; sin texto no muestra conteo", async () => {
    expect((await drawRoute(demoSiteA, "/buscar/", demoCatalogA, "zzz")).html).toContain("No encontramos productos con esos términos.");
    const empty = (await drawRoute(demoSiteA, "/buscar/", demoCatalogA)).html;
    expect(empty).not.toContain("role=\"status\"");
  });

  it("un texto hostil sale escapado: ni etiquetas, ni atributos, ni direcciones con el texto", async () => {
    const { html } = await drawRoute(demoSiteA, "/buscar/", demoCatalogA, HOSTILE);
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    const d = doc(html);
    expect(d.querySelectorAll("script")).toHaveLength(0);
    expect(d.querySelector("input")?.getAttribute("value")).toBe(HOSTILE);
    expect(d.querySelector("[role=status]")?.textContent).toContain(HOSTILE);
    for (const href of hrefs(html)) expect(href).not.toContain("script");
  });

  it("el texto se acota y no pasa de la longitud máxima", async () => {
    const { data } = await drawRoute(demoSiteA, "/buscar/", demoCatalogA, "a".repeat(5000));
    expect(data.view.kind === "search" && data.view.query.length).toBe(80);
  });

  it("el buscador es un formulario GET a la ruta de búsqueda del comercio, sin necesitar JavaScript", async () => {
    for (const site of [demoSiteA, demoSiteB]) {
      const d = doc((await drawRoute(site, site.routes.search)).html);
      const form = d.querySelector("form");
      expect(form?.getAttribute("method")).toBe("get");
      expect(form?.getAttribute("action")).toBe(site.routes.search);
      expect(d.querySelector("input")?.getAttribute("name")).toBe("q");
      expect(d.querySelector("input")?.hasAttribute("disabled")).toBe(false);
      expect(d.querySelector("button")?.getAttribute("type")).toBe("submit");
      expect(d.querySelector("button")?.hasAttribute("disabled")).toBe(false);
    }
  });

  it("`SearchPage` completo es lo mismo que el marco con el cuerpo", () => {
    const html = renderToStaticMarkup(<SearchPage ctx={ctxFor(demoSiteB)} query={normalizeSearchQuery("taza")} results={[]} />);
    expect(html).toContain(demoSiteB.systemPages.search.title);
    expect(html).toContain("0 resultados para «taza»");
  });
});

describe("carrito y pago", () => {
  it("en el servidor dibujan su título y un estado vacío, sin formularios ni botones; el pago avisa que aún no cobra", () => {
    for (const site of [demoSiteA, demoSiteB]) {
      const cart = renderToStaticMarkup(<CartPage ctx={ctxFor(site)} />);
      const checkout = renderToStaticMarkup(<CheckoutPage ctx={ctxFor(site)} />);
      expect(doc(cart).querySelector("h1")?.textContent).toBe(site.systemPages.cart.title);
      expect(doc(checkout).querySelector("h1")?.textContent).toBe(site.systemPages.checkout.title);
      expect(cart).toContain("Su carrito está vacío.");
      expect(checkout).toContain("No hay productos para pagar todavía.");
      expect(checkout).toContain("El pago en línea aún no está disponible en este sitio.");
      for (const html of [cart, checkout]) expect(doc(html).querySelectorAll("form, button, input, a")).toHaveLength(0);
    }
  });

  it("la confirmación de un pedido y las combinaciones imposibles se dibujan como «no encontrado»", () => {
    const data = { rootCategories: [], featured: new Map(), view: { kind: "none" as const } };
    for (const key of ["orderPrefix", "shop", "search", "productPrefix", "productCategoryPrefix"] as const) {
      const html = renderToStaticMarkup(<SystemView ctx={ctxFor(demoSiteA)} routeKey={key} data={data} />);
      expect(html).toContain(demoSiteA.systemPages.notFound.title);
    }
  });
});

describe("fuera del carrito, las vistas de tienda no hacen nada del lado del navegador", () => {
  // Las únicas piezas de navegador de la tienda: el carrito (`cart.test.tsx`) y el pedido de prueba (`pedido.test.tsx`).
  const CART_FILES = ["AddToCartButton.tsx", "CartView.tsx", "cartStore.ts", "CheckoutFormClient.tsx", "OrderStatusClient.tsx"];
  const dirs = ["system", "shop"].map((d) => path.join(import.meta.dirname, "..", d));
  const files = dirs.flatMap((dir) => readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !f.includes(".test.") && !/^(Error|NotFound)/.test(f) && !CART_FILES.includes(f)).map((f) => path.join(dir, f)));

  it("sin red, sin estado de carrito, sin HTML en crudo y sin direcciones escritas", () => {
    expect(files.length).toBeGreaterThan(8);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      // El único `action=` es el del buscador, hacia la ruta de búsqueda del comercio.
      const checked = source.replace("action={ctx.site.routes.search}", "");
      for (const forbidden of ["fetch(", "XMLHttpRequest", "localStorage", "sessionStorage", "useState", "useEffect", "dangerouslySetInnerHTML", "action=", '"use client"']) {
        expect(checked.includes(forbidden), `${path.basename(file)} contiene ${forbidden}`).toBe(false);
      }
    }
  });
});

describe("lectura de las vistas: tabla de rutas", () => {
  it("el listado de páginas de sistema que se dibujan cubre carrito, pago, tienda, búsqueda, producto y categoría", () => {
    const keys = new Set<string>();
    for (const site of [demoSiteA, demoSiteB]) for (const p of PATHS(site)) {
      const r = resolveRenderable(site, p);
      if (r.kind === "system") keys.add(r.key);
    }
    expect([...keys].sort()).toEqual(["cart", "checkout", "productCategoryPrefix", "productPrefix", "search", "shop"]);
    expect(resolveRenderable(demoSiteA, demoSiteA.routes.orderPrefix + "abc/").kind).toBe("notFound");
  });
});
