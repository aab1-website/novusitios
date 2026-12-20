import { readdirSync, readFileSync } from "node:fs";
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

describe("estilos: escala de títulos y tope de imagen", () => {
  it("las utilidades con nombre existen y llevan los valores de la escala", async () => {
    const css = await build(["text-titulo", "md:text-titulo-grande", "max-w-imagen-cuadrada"]);
    expect(css).toMatch(/\.text-titulo\s*\{[^}]*font-size:\s*var\(--text-titulo\)/);
    expect(css).toContain("--text-titulo: 26px");
    expect(css).toContain("--text-titulo-grande: 30px");
    expect(css).toMatch(/\.max-w-imagen-cuadrada\s*\{[^}]*max-width:\s*var\(--container-imagen-cuadrada\)/);
    expect(css).toContain("--container-imagen-cuadrada: 520px");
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

/**
 * Transparencia aplicada a un texto: `text-<color>/NN` (o `/[.x]`) y `opacity-NN` fuera de 0 y 100. Rebaja el contraste
 * efectivo bajo el mínimo de 4,5:1 (WCAG 1.4.3), que el verificador de pares de `contrast.ts` no ve. Quedan fuera:
 * `disabled:` (los controles inactivos están exentos del criterio) y los iconos (`<Icon…`), que no llevan texto.
 * La transparencia sigue permitida en bordes y divisorias (`border-…/NN`).
 */
export function findTextTransparency(line: string): string[] {
  // Solo las etiquetas de icono quedan exentas; el resto de la línea se analiza.
  const text = line.replaceAll(/<Icon[A-Za-z]*\b[^>]*>/g, "");
  const found: string[] = [];
  for (const m of text.matchAll(/(?<![\w-])((?:[a-z-]+:)*)(text-[a-z-]+\/(?:\d+|\[[^\]]+\])|opacity-(?!0\b|100\b)(?:\d+|\[[^\]]+\]))/g)) {
    if (!m[1]!.split(":").includes("disabled")) found.push(m[0]);
  }
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(?:tsx?|css)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name))
    .map((e) => path.join(e.parentPath, e.name));
}

describe("la transparencia no se aplica al texto", () => {
  it("el detector reconoce los casos de riesgo y respeta las excepciones", () => {
    expect(findTextTransparency('<p className="text-background/50">')).toEqual(["text-background/50"]);
    expect(findTextTransparency('<p className="md:hover:text-ink/[.6]">')).toHaveLength(1);
    expect(findTextTransparency('<a className="hover:opacity-70">')).toEqual(["hover:opacity-70"]);
    expect(findTextTransparency('<a className="opacity-[.4]">')).toHaveLength(1);
    expect(findTextTransparency('<p className="border-background/10 transition-opacity opacity-0 group-hover:opacity-100">')).toEqual([]);
    expect(findTextTransparency('<p className="disabled:opacity-40">')).toEqual([]);
    expect(findTextTransparency('<IconBag className="h-6 hover:opacity-70" />')).toEqual([]);
    expect(findTextTransparency('<IconPin className="h-4" /><span className="opacity-60">x</span>')).toEqual(["opacity-60"]);
  });

  it("ningún archivo del render ni de la app aplica opacidad a un color de texto", () => {
    const files = [...sourceFiles(path.join(root, "paquetes", "render", "src")), ...sourceFiles(path.join(root, "app"))];
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.flatMap((file) =>
      readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line, i) => findTextTransparency(line).map((hit) => `${path.relative(root, file)}:${i + 1} ${hit}`)),
    );
    expect(offenders).toEqual([]);
  });
});
