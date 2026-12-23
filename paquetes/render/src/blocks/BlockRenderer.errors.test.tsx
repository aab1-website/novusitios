import { demoSiteA } from "@novusitios/esquema/fixtures";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Suspense, use } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { demoCatalogA } from "../fixtures/index.ts";
import { nullMediaResolver } from "../media.tsx";
import { BlockRenderer } from "./BlockRenderer.tsx";

// Un bloque que lanza al dibujarse no tumba la página: se omite, se avisa una vez y los demás siguen.
const hero = vi.hoisted(() => ({ render: (): null => null }));
vi.mock("./Hero.tsx", () => ({ Hero: () => hero.render() }));

const fail = (): never => {
  throw new Error("fallo simulado del héroe");
};

const ctx: RenderContext = { site: demoSiteA, media: nullMediaResolver, env: "staging", currentPath: "/" };

async function heroPage() {
  const page = demoSiteA.pages.find((p) => p.blocks[0]?.type === "hero");
  if (page === undefined) throw new Error("A debe tener una página con héroe");
  return { page, data: await loadPageData(demoSiteA, { kind: "page", page }, demoCatalogA) };
}

describe("BlockRenderer: barrera de errores por bloque", () => {
  beforeEach(() => {
    hero.render = fail;
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it("sin onBlockError se omite y registra solo el tipo y la posición del bloque", async () => {
    const { page, data } = await heroPage();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} />)).not.toThrow();
    // Igualdad estricta: sin el mensaje del error, la pila ni contenido del bloque.
    expect(log.mock.calls).toStrictEqual(
      page.blocks.flatMap((b, index) => (b.type === "hero" ? [[JSON.stringify({ severity: "ERROR", message: "Bloque con error", blockType: "hero", index })]] : [])),
    );
  });

  it("un error común que solo menciona la suspensión en medio del mensaje se omite y se avisa", async () => {
    hero.render = (): never => {
      throw new Error("falló: Suspense Exception: x");
    };
    const { page, data } = await heroPage();
    const onBlockError = vi.fn();
    expect(() => renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} onBlockError={onBlockError} />)).not.toThrow();
    expect(onBlockError).toHaveBeenCalledTimes(1);
  });

  it("con onBlockError no escribe en la consola", async () => {
    const { page, data } = await heroPage();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderToStaticMarkup(<BlockRenderer page={page} ctx={ctx} data={data} onBlockError={vi.fn()} />);
    expect(log).not.toHaveBeenCalled();
  });

  const thenable = Object.assign(Promise.resolve(), { marca: "promesa lanzada" });
  it.each([
    ["notFound()", () => notFound()],
    ["redirect()", () => redirect("/otra/")],
    ["permanentRedirect()", () => permanentRedirect("/otra/")],
    [
      "una promesa",
      () => {
        throw thenable;
      },
    ],
    [
      "la suspensión de React minificada",
      () => {
        throw new Error("Minified React error #460; visit https://react.dev/errors/460 for details.");
      },
    ],
  ] as const)("vuelve a lanzar %s sin avisar un bloque con error", async (_name, signal) => {
    const { page, data } = await heroPage();
    let thrown: unknown;
    hero.render = () => {
      try {
        return signal();
      } catch (error) {
        thrown = error;
        throw error;
      }
    };
    const onBlockError = vi.fn();
    let caught: unknown;
    try {
      BlockRenderer({ page, ctx, data, onBlockError });
    } catch (error) {
      caught = error;
    }
    expect(thrown).toBeDefined();
    expect(caught).toBe(thrown);
    expect(onBlockError).not.toHaveBeenCalled();
  });

  it("deja suspender a un bloque que usa use()", async () => {
    const { page, data } = await heroPage();
    const pending = new Promise<null>(() => undefined);
    function useSuspendedHero(): null {
      return use(pending);
    }
    hero.render = useSuspendedHero;
    const onBlockError = vi.fn();
    const html = renderToStaticMarkup(
      <Suspense fallback={<p>cargando</p>}>
        <BlockRenderer page={page} ctx={ctx} data={data} onBlockError={onBlockError} />
      </Suspense>,
    );
    expect(html).toContain("<p>cargando</p>");
    expect(onBlockError).not.toHaveBeenCalled();
  });
});
