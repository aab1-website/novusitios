// Pruebas que necesitan el emulador de Firestore (`npm run test:rules`). Comparten el emulador: un archivo a la vez.
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  test: {
    environment: "node",
    include: ["tests/**/*.emulador.test.{ts,tsx}", "paquetes/*/src/**/*.emulador.test.{ts,tsx}"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
