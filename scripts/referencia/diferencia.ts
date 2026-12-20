import type { Page } from "@playwright/test";

// Comparación píxel a píxel de dos capturas de página completa, aunque sus alturas difieran. Sin dependencias: las
// imágenes se decodifican en un `<canvas>` del propio Chromium. Criterio de color igual al de Playwright
// (`toHaveScreenshot`, umbral 0,2 sobre la distancia YIQ).

export type ImageDifference = {
  referenceHeight: number;
  ownHeight: number;
  /** Píxeles distintos dentro del área común (ancho común por altura común). */
  differentPixels: number;
  /** Tamaño del área común, en píxeles. */
  commonPixels: number;
  /** Imagen de diferencia (PNG): rojo = distinto; franja azul = altura que una captura tiene y la otra no. */
  diffPng: Buffer;
};

type CanvasResult = Omit<ImageDifference, "diffPng"> & { png: string };

/** Compara `reference` (base) con `own` (captura propia), ambas PNG, recortadas a la altura común. */
export async function compareScreenshots(page: Page, reference: Buffer, own: Buffer): Promise<ImageDifference> {
  await page.setContent("<canvas></canvas>");
  const out = await page.evaluate(
    async ([a, b]): Promise<CanvasResult> => {
      const load = (b64: string): Promise<HTMLImageElement> =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("No se pudo decodificar una captura"));
          img.src = `data:image/png;base64,${b64}`;
        });
      const pixels = (img: HTMLImageElement): ImageData => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (ctx === null) throw new Error("Sin contexto de canvas");
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      };
      const [imgA, imgB] = await Promise.all([load(a), load(b)]);
      const dataA = pixels(imgA);
      const dataB = pixels(imgB);
      const width = Math.min(imgA.width, imgB.width);
      const commonHeight = Math.min(imgA.height, imgB.height);
      const maxHeight = Math.max(imgA.height, imgB.height);
      const output = new ImageData(width, maxHeight);
      const yiq = (r: number, g: number, bl: number): number => 0.299 * r + 0.587 * g + 0.114 * bl;
      let different = 0;
      for (let y = 0; y < maxHeight; y++) {
        for (let x = 0; x < width; x++) {
          const o = (y * width + x) * 4;
          if (y >= commonHeight) {
            output.data.set([120, 160, 255, 255], o);
            continue;
          }
          const pa = (y * imgA.width + x) * 4;
          const pb = (y * imgB.width + x) * 4;
          const dr = dataA.data[pa]! - dataB.data[pb]!;
          const dg = dataA.data[pa + 1]! - dataB.data[pb + 1]!;
          const db = dataA.data[pa + 2]! - dataB.data[pb + 2]!;
          const dy = yiq(dr, dg, db);
          const di = 0.596 * dr - 0.274 * dg - 0.322 * db;
          const dq = 0.211 * dr - 0.523 * dg + 0.312 * db;
          const delta = 0.5053 * dy * dy + 0.299 * di * di + 0.1957 * dq * dq;
          if (delta > 35215 * 0.2 * 0.2) {
            different++;
            output.data.set([255, 0, 0, 255], o);
          } else {
            const grey = 255 - (255 - yiq(dataB.data[pb]!, dataB.data[pb + 1]!, dataB.data[pb + 2]!)) * 0.25;
            output.data.set([grey, grey, grey, 255], o);
          }
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = maxHeight;
      canvas.getContext("2d")?.putImageData(output, 0, 0);
      return {
        referenceHeight: imgA.height,
        ownHeight: imgB.height,
        differentPixels: different,
        commonPixels: width * commonHeight,
        png: canvas.toDataURL("image/png").split(",")[1] ?? "",
      };
    },
    [reference.toString("base64"), own.toString("base64")] as const,
  );
  const { png, ...rest } = out;
  return { ...rest, diffPng: Buffer.from(png, "base64") };
}
