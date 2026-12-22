import { demoSiteA } from "@novusitios/esquema/fixtures";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { loadPageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { demoCatalogA } from "../fixtures/index.ts";
import { nullMediaResolver } from "../media.tsx";
import { BlockRenderer } from "./BlockRenderer.tsx";

// Un bloque que lanza al dibujarse no tumba la página: se omite, se avisa una vez y los demás siguen.
vi.mock("./Hero.tsx", () => ({
  Hero: () => {
    throw new Error("fallo simulado del héroe");
  },
}));

const ctx: RenderContext = { site: demoSiteA, media: nullMediaResolver, env: "staging", currentPath: "/" };

describe("BlockRenderer: barrera de errores por bloque", () => {
  it("omite el bloque que lanza, avisa una vez y deja un solo h1 (el sr-only)", async () => {
    const page = demoSiteA.pages.find((p) => p.blocks.length > 1 && p.blocks[0]?.type === "hero");
    expect(page, "A debe tener una página que empiece por un héroe").toBeDefined();
    if (page === undefined) return;
    const data = await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA);
    const onBlockError = vi.fn();
    const html = renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} onBlockError={onBlockError} />);
    const heroes = page.blocks.filter((b) => b.type === "hero");
    expect(onBlockError).toHaveBeenCalledTimes(heroes.length);
    expect(onBlockError.mock.calls[0]?.[0]).toMatchObject({ blockId: heroes[0]?.id, blockType: "hero" });
    expect(html).not.toContain('data-block="hero"');
    expect(html).toContain('data-block="');
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
  });

  it("si el héroe es el único bloque y falla, queda el h1 sr-only", async () => {
    const full = demoSiteA.pages.find((p) => p.blocks[0]?.type === "hero");
    const hero = full?.blocks[0];
    if (full === undefined || hero === undefined) throw new Error("A debe tener una página con héroe");
    const page = { ...full, blocks: [hero] };
    const data = await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA);
    const onBlockError = vi.fn();
    const html = renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} onBlockError={onBlockError} />);
    expect(onBlockError).toHaveBeenCalledTimes(1);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toContain('<h1 class="sr-only">');
  });

  it("sin onBlockError también se omite sin lanzar", async () => {
    const page = demoSiteA.pages.find((p) => p.blocks[0]?.type === "hero");
    if (page === undefined) throw new Error("A debe tener una página con héroe");
    const data = await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA);
    expect(() => renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} />)).not.toThrow();
  });
});
