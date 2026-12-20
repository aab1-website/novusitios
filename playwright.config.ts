import { defineConfig } from "@playwright/test";

// Comparación visual con el sitio de referencia (solo en el equipo; no corre en CI). Las capturas de base y la lista de
// rutas viven en `.referencia/` (ignorada por git: el repositorio es público). Procedimiento: `ESTADO.md`.
//
// Variables de entorno:
// - REFERENCIA_MODO=capturas (lo fija `pnpm run referencia:capturas`): captura las bases del sitio de referencia, que se
//   lee de REFERENCIA_URL (obligatoria en ese modo).
// - Sin ese modo se compara el sitio propio contra las bases; su dirección se lee de COMPARAR_URL (obligatoria).
//   Son variables distintas a propósito: así una comparación nunca sobrescribe las bases.
// - REFERENCIA_TOKEN (opcional): token de identidad para un sitio de referencia privado. Lo añade `comparar.spec.ts`
//   solo a las peticiones al origen de REFERENCIA_URL y solo al capturar las bases; nunca a terceros.
const captureMode = process.env.REFERENCIA_MODO === "capturas";
const variable = captureMode ? "REFERENCIA_URL" : "COMPARAR_URL";
const baseURL = process.env[variable];
if (baseURL === undefined || baseURL === "") {
  throw new Error(
    captureMode
      ? "Para capturar las bases defina REFERENCIA_URL con la dirección del sitio de referencia"
      : "Para comparar defina COMPARAR_URL con la dirección del sitio propio",
  );
}

export default defineConfig({
  testDir: "scripts/referencia",
  testMatch: "comparar.spec.ts",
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
