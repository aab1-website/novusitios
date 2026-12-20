import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// Comparación visual de las páginas de contenido (DP5): fotos y catálogo tapados en ambos lados. La lista de rutas sale de
// `.referencia/rutas.json` (fuera del repositorio). Con `--update-snapshots` se capturan las bases del sitio de
// referencia; sin él, se compara el sitio propio contra esas bases.

const WIDTHS = [375, 768, 1440] as const;
const ROUTE = /^\/([a-z0-9-]+\/)*$/;
const MASK_SELECTOR = 'img, [data-media-placeholder], [data-block="categories"], [data-block="featuredProducts"]';
/** Tolerancia fijada por el plan: 0,5 % de píxeles distintos. No se ajusta para hacer pasar una página. */
const MAX_DIFF_PIXEL_RATIO = 0.005;

function readRoutes(): string[] {
  const parsed: unknown = JSON.parse(readFileSync(path.join(process.cwd(), ".referencia", "rutas.json"), "utf8"));
  const list = typeof parsed === "object" && parsed !== null ? (parsed as { contenido?: unknown }).contenido : undefined;
  if (!Array.isArray(list) || !list.every((r): r is string => typeof r === "string" && ROUTE.test(r))) {
    throw new Error("`.referencia/rutas.json` debe tener `contenido`: una lista de direcciones internas terminadas en «/»");
  }
  return list;
}

/** Nombre de archivo de la captura: la dirección con guiones, o «inicio» para la portada. */
function shotName(route: string, width: number): string {
  const slug = route.split("/").filter((s) => s !== "").join("-");
  return `${slug === "" ? "inicio" : slug}-${width}.png`;
}

for (const width of WIDTHS) {
  for (const route of readRoutes()) {
    test(`${route} a ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const response = await page.goto(route, { waitUntil: "load" });
      expect(response?.status()).toBe(200);
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(shotName(route, width), {
        fullPage: true,
        animations: "disabled",
        mask: [page.locator(MASK_SELECTOR)],
        maxDiffPixelRatio: MAX_DIFF_PIXEL_RATIO,
      });
    });
  }
}
