import type { Site } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RenderContext } from "../context.ts";
import { nullMediaResolver } from "../media.tsx";
import { ErrorContent } from "./ErrorContent.tsx";
import { ErrorTextsProvider } from "./ErrorTextsProvider.tsx";
import { NotFoundContent } from "./NotFoundContent.tsx";
import { SystemPlaceholder, systemPageTitle } from "./SystemPlaceholder.tsx";

const ctxFor = (site: Site): RenderContext => ({ site, media: nullMediaResolver, env: "staging", currentPath: "" });

describe("NotFoundContent", () => {
  it("usa los textos del comercio y un botón a su tienda", () => {
    for (const site of [demoSiteA, demoSiteB]) {
      const html = renderToStaticMarkup(<NotFoundContent ctx={ctxFor(site)} />);
      expect(html).toContain(site.systemPages.notFound.title);
      expect(html).toContain(site.systemPages.notFound.body);
      expect(html).toContain(`>${site.systemPages.shop.title}</a>`);
      expect(html).toContain(`href="${site.routes.shop.replace(/\/$/, "")}`);
      expect(html.split("<h1").length - 1).toBe(1);
    }
  });

  it("el rótulo es opcional", () => {
    const withEyebrow = { ...demoSiteA, systemPages: { ...demoSiteA.systemPages, notFound: { ...demoSiteA.systemPages.notFound, eyebrow: "Rótulo de prueba" } } };
    expect(renderToStaticMarkup(<NotFoundContent ctx={ctxFor(withEyebrow)} />)).toContain("Rótulo de prueba");
    const without = { ...demoSiteA, systemPages: { ...demoSiteA.systemPages, notFound: { title: "T", body: "B" } } };
    expect(renderToStaticMarkup(<NotFoundContent ctx={ctxFor(without)} />)).not.toContain("text-[12px]");
  });
});

describe("ErrorContent", () => {
  it("con proveedor muestra los textos de error del comercio", () => {
    const html = renderToStaticMarkup(
      <ErrorTextsProvider texts={demoSiteA.systemPages.error}>
        <ErrorContent retry={() => undefined} />
      </ErrorTextsProvider>,
    );
    expect(html).toContain(demoSiteA.systemPages.error.title);
    expect(html).toContain(demoSiteA.systemPages.error.body);
    expect(html).toContain("Reintentar");
    expect(html).toContain("Volver al inicio");
  });

  it("sin proveedor muestra los textos genéricos de la plataforma", () => {
    const html = renderToStaticMarkup(<ErrorContent retry={() => undefined} />);
    expect(html).toContain("No pudimos cargar esta página");
  });
});

describe("SystemPlaceholder", () => {
  it("el título sale de `systemPages` y las rutas con identificador no se dibujan aún", () => {
    const ctx = ctxFor(demoSiteB);
    expect(systemPageTitle(ctx, "shop")).toBe(demoSiteB.systemPages.shop.title);
    expect(systemPageTitle(ctx, "cart")).toBe(demoSiteB.systemPages.cart.title);
    expect(systemPageTitle(ctx, "checkout")).toBe(demoSiteB.systemPages.checkout.title);
    expect(systemPageTitle(ctx, "search")).toBe(demoSiteB.systemPages.search.title);
    for (const key of ["productPrefix", "productCategoryPrefix", "orderPrefix"] as const) expect(systemPageTitle(ctx, key)).toBeNull();
    const html = renderToStaticMarkup(<SystemPlaceholder title="Título" routeKey="shop" />);
    expect(html).toContain('data-system="shop"');
    expect(html).toContain("<h1");
  });
});
