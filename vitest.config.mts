import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "paquetes/*/src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["lib/**/*.ts", "paquetes/*/src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      thresholds: { lines: 70 },
    },
  },
});
