import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const globalsPath = path.join(root, "app", "globals.css");
const source = readFileSync(globalsPath, "utf8");

/** Compila `globals.css` con Tailwind y genera el CSS de los candidatos dados. */
async function build(candidates: string[]): Promise<string> {
  const compiler = await compile(source, {
    base: path.join(root, "app"),
    loadStylesheet: async (id, base) => {
      // `@import "tailwindcss"` se resuelve al `index.css` del paquete instalado.
      const file = id === "tailwindcss" ? path.join(root, "node_modules", "tailwindcss", "index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: readFileSync(file, "utf8") };
    },
  });
  return compiler.build(candidates);
}

describe("estilos: todo color sale del tema", () => {
  it("genera reglas para los colores del tema y ninguna para la paleta por defecto", async () => {
    const css = await build(["bg-primary", "text-background", "border-line", "bg-red-500", "text-white", "border-black", "bg-blue-600", "text-gray-900"]);
    expect(css).toContain(".bg-primary");
    expect(css).toContain(".text-background");
    expect(css).toContain(".border-line");
    for (const clase of ["bg-red-500", "text-white", "border-black", "bg-blue-600", "text-gray-900"]) {
      expect(css).not.toContain(`.${clase}`);
    }
  });
});

describe("globals.css (fuente)", () => {
  it("no escribe colores fijos", () => {
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(source).not.toMatch(/\b(?:rgb|rgba|hsl|hsla|oklch)\(/i);
  });

  it("no usa white ni black como utilidades", () => {
    expect(source).not.toMatch(/\b(?:text|bg|border|ring|outline|fill|stroke|from|to|via|divide|placeholder)-(?:white|black)\b/);
    expect(source).not.toMatch(/-(?:white|black)\b/);
  });

  it("anula la paleta por defecto", () => {
    expect(source).toMatch(/--color-\*:\s*initial;/);
  });
});
