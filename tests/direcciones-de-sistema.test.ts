import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { describe, expect, it } from "vitest";

// Requisito (b) del bloque 3: ninguna dirección de tienda, producto, carrito, pago o búsqueda
// se escribe a mano en el código; todas salen de `site.routes`.

const root = path.resolve(import.meta.dirname, "..");

/** Direcciones que un comercio puede nombrar; no pueden aparecer como literal en el código de la vista. */
const FIXED_ROUTES = ["/tienda/", "/carrito/", "/pago/", "/buscar/", "/product"];

function forbiddenLiterals(): string[] {
  const values = new Set<string>(FIXED_ROUTES);
  for (const site of [demoSiteA, demoSiteB]) for (const value of Object.values(site.routes)) values.add(value);
  return [...values];
}

/** Busca un literal que empiece con una de las direcciones prohibidas; informa `archivo:línea`. */
export function findHardcodedRoutes(files: Record<string, string>, forbidden: readonly string[]): string[] {
  const found: string[] = [];
  for (const [file, content] of Object.entries(files)) {
    content.split("\n").forEach((line, index) => {
      for (const value of forbidden) {
        for (const quote of ["\"", "'", "`"]) {
          if (line.includes(quote + value)) found.push(`${file}:${index + 1} (${value})`);
        }
      }
    });
  }
  return found;
}

function viewFiles(): Record<string, string> {
  const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "app", "lib", "paquetes/render/src"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => f !== "" && existsSync(path.join(root, f)));
  const files: Record<string, string> = {};
  for (const file of listed) {
    if (!/\.(ts|tsx|css)$/.test(file)) continue;
    if (/\.test\./.test(file) || file.includes("/fixtures/")) continue;
    files[file] = readFileSync(path.join(root, file), "utf8");
  }
  return files;
}

describe("direcciones de sistema escritas a mano (C1)", () => {
  it("la prueba detecta un literal sembrado", () => {
    expect(findHardcodedRoutes({ "x.ts": 'const a = "/carrito/";' }, forbiddenLiterals())).toEqual(["x.ts:1 (/carrito/)"]);
    expect(findHardcodedRoutes({ "x.ts": "const a = `/catalogo/${slug}/`;" }, forbiddenLiterals())).toHaveLength(1);
    expect(findHardcodedRoutes({ "x.ts": 'const a = "/nosotros/";' }, forbiddenLiterals())).toEqual([]);
  });

  it("el código de la vista no tiene ninguna", () => {
    const files = viewFiles();
    expect(Object.keys(files).length).toBeGreaterThan(10);
    expect(findHardcodedRoutes(files, forbiddenLiterals())).toEqual([]);
  });
});

/** Destino de un módulo `currency`: termina en `/currency`, `/currency.ts` o `/currency.js`, entre comillas. */
const CURRENCY_SPEC = String.raw`["'][^"'\n]*\/currency(?:\.(?:ts|js))?["']`;

/** Formas de traer el módulo: `from "…"`, `import "…"` sin `from`, `import("…")` y `require("…")`; los espacios y saltos de línea entre piezas valen (`\s`). */
const CURRENCY_FORMS: readonly RegExp[] = Object.freeze([
  new RegExp(String.raw`\bfrom\s+${CURRENCY_SPEC}`, "g"),
  new RegExp(String.raw`\bimport\s+${CURRENCY_SPEC}`, "g"),
  new RegExp(String.raw`\bimport\s*\(\s*${CURRENCY_SPEC}\s*\)`, "g"),
  new RegExp(String.raw`\brequire\s*\(\s*${CURRENCY_SPEC}\s*\)`, "g"),
]);

/** Archivos que importan el módulo de moneda (`currency`), por `archivo:línea` (la línea donde empieza la forma, aunque esté partida en varias). */
export function findCurrencyImports(files: Record<string, string>): string[] {
  const found = new Set<string>();
  for (const [file, content] of Object.entries(files)) {
    for (const form of CURRENCY_FORMS) {
      for (const match of content.matchAll(form)) found.add(`${file}:${content.slice(0, match.index).split("\n").length}`);
    }
  }
  return [...found];
}

describe("los componentes no calculan montos (el precio llega ya formateado)", () => {
  it("la prueba detecta una importación sembrada", () => {
    expect(findCurrencyImports({ "x.tsx": 'import { formatBobCents } from "../currency.ts";' })).toEqual(["x.tsx:1"]);
    expect(findCurrencyImports({ "x.tsx": 'import { a } from "../catalog.ts";' })).toEqual([]);
    expect(findCurrencyImports({ "x.tsx": 'import "../currency";' })).toEqual(["x.tsx:1"]);
    expect(findCurrencyImports({ "x.tsx": "import '../currency.ts'" })).toEqual(["x.tsx:1"]);
    expect(findCurrencyImports({ "x.tsx": 'const m = await import("../currency.ts");' })).toEqual(["x.tsx:1"]);
    expect(findCurrencyImports({ "x.tsx": 'const m = require( "../currency" );' })).toEqual(["x.tsx:1"]);
    expect(findCurrencyImports({ "x.tsx": 'import("../catalog.ts"); require("./monedas");' })).toEqual([]);
    expect(findCurrencyImports({ "x.tsx": 'import { a } from "../currency.js";' })).toEqual(["x.tsx:1"]);
    expect(findCurrencyImports({ "x.tsx": "x\nconst m = await import(\n  \"../currency.ts\"\n);" })).toEqual(["x.tsx:2"]);
    expect(findCurrencyImports({ "x.tsx": 'import {\n  a,\n} from\n  "../currency";' })).toEqual(["x.tsx:3"]);
    expect(findCurrencyImports({ "x.tsx": 'require(\n"./currency.js"\n)' })).toEqual(["x.tsx:1"]);
  });

  it("ningún archivo de blocks/, system/, shop/ ni layout/ importa currency", () => {
    const files = Object.fromEntries(Object.entries(viewFiles()).filter(([file]) => /^paquetes\/render\/src\/(?:blocks|system|shop|layout)\//.test(file)));
    expect(Object.keys(files).length).toBeGreaterThan(10);
    expect(findCurrencyImports(files)).toEqual([]);
  });
});
