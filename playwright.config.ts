import { defineConfig } from "@playwright/test";

// Comparación visual con el sitio de referencia (solo en el equipo; no corre en CI). Las capturas de base y la lista de
// rutas viven en `.referencia/` (ignorada por git: el repositorio es público). Procedimiento: `ESTADO.md`.
//
// Variables de entorno:
// - COMPARAR_URL (obligatoria): dirección base del sitio que se captura o se compara.
// - REFERENCIA_TOKEN (opcional): token de identidad para un sitio de referencia privado.
// - REFERENCIA_CHROMIUM (opcional): ruta de un ejecutable de Chromium, si el instalado por Playwright no está disponible.
const baseURL = process.env.COMPARAR_URL;
if (baseURL === undefined || baseURL === "") {
  throw new Error("Defina COMPARAR_URL con la dirección base del sitio que se captura o se compara");
}
const token = process.env.REFERENCIA_TOKEN;
const executablePath = process.env.REFERENCIA_CHROMIUM;

export default defineConfig({
  testDir: "scripts/referencia",
  testMatch: "comparar.spec.ts",
  // Las capturas de base quedan fuera del repositorio.
  snapshotPathTemplate: ".referencia/capturas/{arg}{ext}",
  // Resultados e informes de la corrida: carpeta ignorada por git, se borra al terminar.
  outputDir: "test-results",
  reporter: [["list"]],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  use: {
    baseURL,
    ...(token === undefined || token === "" ? {} : { extraHTTPHeaders: { Authorization: `Bearer ${token}` } }),
    ...(executablePath === undefined || executablePath === "" ? {} : { launchOptions: { executablePath } }),
  },
});
