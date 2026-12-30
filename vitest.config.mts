import path from "node:path";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}", "paquetes/*/src/**/*.test.{ts,tsx}"],
    // Las que necesitan el emulador van aparte (`npm run test:rules`).
    exclude: [...configDefaults.exclude, "**/*.emulador.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: ["lib/**/*.{ts,tsx}", "paquetes/*/src/**/*.{ts,tsx}"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.contrato.ts"],
      thresholds: { lines: 70 },
    },
  },
});
