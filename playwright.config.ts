import { defineConfig } from "@playwright/test";

// Comparación visual con el sitio de referencia (solo en el equipo; no corre en CI). Las capturas de base y la lista de
// rutas viven en `.referencia/` (ignorada por git: el repositorio es público). Procedimiento: `ESTADO.md`.
//
// Variables de entorno:
// - COMPARAR_URL (obligatoria): dirección base del sitio que se captura o se compara.
// - REFERENCIA_TOKEN (opcional): token de identidad para un sitio de referencia privado. Lo añade `comparar.spec.ts`
//   solo a las peticiones al origen de `COMPARAR_URL` y solo al capturar las bases; nunca a terceros.
const baseURL = process.env.COMPARAR_URL;
if (baseURL === undefined || baseURL === "") {
  throw new Error("Defina COMPARAR_URL con la dirección base del sitio que se captura o se compara");
}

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
  },
});
