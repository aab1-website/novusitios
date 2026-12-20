import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { compareScreenshots } from "./diferencia.ts";

// Comparación visual de las páginas de contenido (DP5). La lista de rutas sale de `.referencia/rutas.json` y las bases,
// las diferencias y el resultado viven en `.referencia/` (todo fuera del repositorio).
// - `pnpm run referencia:capturas` (REFERENCIA_MODO=capturas, REFERENCIA_URL): captura las bases del sitio de referencia.
// - `pnpm run referencia:comparar` (COMPARAR_URL): captura el sitio propio a página completa, la recorta a la altura
//   común con la base y cuenta los píxeles distintos. Falla si la proporción supera la tolerancia o si las alturas
//   difieren, e informa ambas cifras.
// Máscaras (iguales en ambos lados): se tapan las imágenes (`img`), los marcadores de medios (`data-media-placeholder`) y
// los bloques de catálogo (`categories` y `featuredProducts`); el texto no se tapa.
// La marca también se tapa: en la referencia es una imagen (ya cubierta por `img`) y en el sitio propio puede ser texto,
// que lleva el atributo `data-brand` para quedar tapado igual y medir parejo.

const WIDTHS = [375, 768, 1440] as const;
const ROUTE = /^\/([a-z0-9-]+\/)*$/;
const MASK_SELECTOR = 'img, [data-media-placeholder], [data-brand], [data-block="categories"], [data-block="featuredProducts"]';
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

/** Nombre de archivo de la captura: los segmentos unidos por «__» (así `/a-b/` y `/a/b/` no chocan), o «inicio». */
function shotName(route: string, width: number): string {
  const slug = route.split("/").filter((s) => s !== "").join("__");
  return `${slug === "" ? "inicio" : slug}-${width}.png`;
}

/** Modo de capturas de base (`pnpm run referencia:capturas`): solo ahí se envía el token, y solo al sitio de referencia. */
const CAPTURE_MODE = process.env.REFERENCIA_MODO === "capturas";

/** Tope de saltos internos que se siguen con el token antes de entregar la respuesta tal cual. */
const MAX_SAME_ORIGIN_REDIRECTS = 10;

test.beforeEach(async ({ context, baseURL }) => {
  const token = process.env.REFERENCIA_TOKEN;
  if (!CAPTURE_MODE || token === undefined || token === "" || baseURL === undefined) return;
  const reference = new URL(baseURL);
  const allowedOrigin = reference.origin;
  const isLoopback = reference.hostname === "127.0.0.1" || reference.hostname === "localhost";
  // Sin cifrado el token viajaría en claro: solo se envía por https (o a la propia máquina).
  if (reference.protocol !== "https:" && !isLoopback) {
    throw new Error("REFERENCIA_TOKEN solo se envía por https: use una REFERENCIA_URL con https o quite el token.");
  }
  // El encabezado se añade solo a las peticiones del origen exacto de la referencia; las de terceros siguen sin tocar.
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin !== allowedOrigin) {
      await route.continue();
      return;
    }
    // `route.continue({ headers })` aplicaría el encabezado también a las redirecciones que inicie la petición,
    // aunque salgan a otro origen, y un salto que el navegador sigue por su cuenta ya no vuelve a pasar por aquí.
    // Por eso las redirecciones se siguen a mano mientras se queden en el origen de la referencia (con el token)
    // y, si una sale a otro origen, se entrega el 30x tal cual: el navegador la sigue sin token.
    // Limitación: tras un salto interno la dirección del navegador queda en la URL pedida, no en la final.
    const headers = { ...request.headers(), authorization: `Bearer ${token}` };
    let url = request.url();
    let response = await route.fetch({ url, headers, maxRedirects: 0 });
    for (let hop = 0; hop < MAX_SAME_ORIGIN_REDIRECTS; hop += 1) {
      const status = response.status();
      const location = status >= 300 && status < 400 ? response.headers()["location"] : undefined;
      if (location === undefined) break;
      const next = new URL(location, url);
      if (next.origin !== allowedOrigin) break;
      url = next.href;
      response = await route.fetch({ url, headers, maxRedirects: 0 });
    }
    await route.fulfill({ response });
  });
});

const REFERENCE_DIR = path.join(process.cwd(), ".referencia");
const SHOTS_DIR = path.join(REFERENCE_DIR, "capturas");
const DIFF_DIR = path.join(REFERENCE_DIR, "diferencias");
const RESULT_FILE = path.join(REFERENCE_DIR, "comparacion-resultado.json");

type ResultEntry = {
  ruta: string;
  ancho: number;
  alturaRef: number;
  alturaPropia: number;
  difAltura: number;
  proporcion: number;
  pctComun: number;
};

function readResults(): ResultEntry[] {
  try {
    const parsed: unknown = JSON.parse(readFileSync(RESULT_FILE, "utf8"));
    return Array.isArray(parsed) ? (parsed as ResultEntry[]) : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** Escribe o actualiza la entrada de la página y el ancho (las corridas parciales no borran las demás). */
function saveResult(entry: ResultEntry): void {
  const rest = readResults().filter((r) => !(r.ruta === entry.ruta && r.ancho === entry.ancho));
  writeFileSync(RESULT_FILE, JSON.stringify([...rest, entry], null, 1));
}

for (const width of WIDTHS) {
  for (const route of readRoutes()) {
    test(`${route} a ${width}px`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const response = await page.goto(route, { waitUntil: "load" });
      expect(response?.status()).toBe(200);
      await page.evaluate(() => document.fonts.ready);
      const name = shotName(route, width);
      const own = await page.screenshot({ fullPage: true, animations: "disabled", mask: [page.locator(MASK_SELECTOR)] });
      if (CAPTURE_MODE) {
        mkdirSync(SHOTS_DIR, { recursive: true });
        writeFileSync(path.join(SHOTS_DIR, name), own);
        return;
      }
      const reference = readFileSync(path.join(SHOTS_DIR, name));
      const result = await compareScreenshots(await context.newPage(), reference, own);
      const ratio = result.differentPixels / result.commonPixels;
      const heightDiff = result.ownHeight - result.referenceHeight;
      const percent = Number((100 * ratio).toFixed(2));
      test.info().annotations.push(
        { type: "diferencia de píxeles", description: `${percent} %` },
        { type: "diferencia de altura", description: `${heightDiff} px (referencia ${result.referenceHeight}, propia ${result.ownHeight})` },
      );
      mkdirSync(DIFF_DIR, { recursive: true });
      writeFileSync(path.join(DIFF_DIR, name), result.diffPng);
      saveResult({
        ruta: route,
        ancho: width,
        alturaRef: result.referenceHeight,
        alturaPropia: result.ownHeight,
        difAltura: heightDiff,
        proporcion: ratio,
        pctComun: percent,
      });
      expect(
        ratio <= MAX_DIFF_PIXEL_RATIO && heightDiff === 0,
        `${percent} % de píxeles distintos (tolerancia ${100 * MAX_DIFF_PIXEL_RATIO} %) y ${heightDiff} px de diferencia de altura`,
      ).toBe(true);
    });
  }
}
