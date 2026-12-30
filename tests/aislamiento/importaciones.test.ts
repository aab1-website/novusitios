import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// Acceso único a datos: la regla de ESLint se prueba con código sembrado.

const root = path.resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: root });

async function violations(filePath: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, filePath) });
  return (result?.messages ?? []).filter((m) => m.ruleId === "no-restricted-imports" || m.ruleId === "no-restricted-syntax").length;
}

const use = (name: string, from: string): string => `import { ${name} } from "${from}";\nexport const x = ${name};\n`;

describe("regla de importaciones", () => {
  it.each([
    ["app/x.ts", "@/lib/tenancy/almacen-memoria"],
    ["app/x.ts", "@/lib/tenancy/almacen"],
    ["app/x.ts", "@/lib/tenancy/datos-prueba"],
    ["app/x.ts", "@/lib/tenancy/secretos"],
    ["app/x.ts", "@/lib/tenancy/filtro"],
    ["app/x.ts", "@/lib/tenancy/ruta-interna"],
    ["app/sitio-interno/x.ts", "@/lib/tenancy/ruta-interna"],
    ["app/x.js", "@/lib/tenancy/almacen"],
    ["app/x.mts", "@/lib/tenancy/almacen"],
    ["app/x.mjs", "@/lib/tenancy/almacen"],
    ["app/x.jsx", "@/lib/tenancy/datos-prueba"],
    ["app/x.cts", "@/lib/tenancy/secretos"],
    ["instrumentation.ts", "@/lib/tenancy/almacen"],
    ["components/x.tsx", "@/lib/tenancy/almacen"],
    ["next.config.ts", "@/lib/tenancy/almacen"],
    ["app/x.ts", "../lib/tenancy/almacen-memoria"],
    ["lib/x.ts", "./tenancy/almacen"],
    ["proxy.ts", "@/lib/tenancy/almacen"],
    ["app/sitio-interno/x.ts", "@/lib/tenancy/almacen-memoria"],
    ["app/x.ts", "@novusitios/esquema/fixtures"],
    ["paquetes/render/src/x.ts", "@novusitios/render/fixtures"],
    ["paquetes/render/src/x.ts", "./fixtures/index.ts"],
    ["app/x.ts", "@novusitios/comercio/simulado"],
    ["lib/x.ts", "../paquetes/comercio/src/simulado.ts"],
    ["app/x.ts", "@novusitios/comercio/servicio"],
    ["app/x.ts", "@novusitios/comercio/pagos-simulado"],
    ["proxy.ts", "@novusitios/comercio/servicio"],
    ["lib/x.ts", "../paquetes/comercio/src/pagos-simulado.ts"],
    ["app/x.ts", "@novusitios/comercio/almacen-pedidos"],
    ["lib/x.ts", "../paquetes/comercio/src/almacen-pedidos.ts"],
    ["proxy.ts", "@novusitios/comercio/almacen-pedidos"],
    ["app/x.ts", "@novusitios/almacen"],
    ["app/sitio-interno/x.ts", "@novusitios/almacen"],
    ["app/x.ts", "@novusitios/almacen/suplantacion"],
    ["proxy.ts", "@novusitios/almacen"],
    ["instrumentation.ts", "@novusitios/almacen"],
    ["lib/x.ts", "../paquetes/almacen/src/pedidos.ts"],
    ["lib/http/x.ts", "@novusitios/almacen"],
  ])("%s no puede importar %s", async (file, from) => {
    expect(await violations(file, use("y", from))).toBe(1);
  }, 120_000);

  it("contextFromInternalRoute solo se importa desde app/sitio-interno", async () => {
    const code = use("contextFromInternalRoute", "@/lib/tenancy/resolucion");
    expect(await violations("app/x.ts", code)).toBe(1);
    expect(await violations("lib/x.ts", code)).toBe(1);
    expect(await violations("proxy.ts", code)).toBe(1);
    expect(await violations("app/sitio-interno/x.ts", code)).toBe(0);
  }, 120_000);

  it.each([
    ["app/x.ts", "getSite", "@/lib/tenancy/repositorio"],
    ["app/x.ts", "resolveTenantByHost", "@/lib/tenancy/resolucion"],
    ["app/x.ts", "y", "@/lib/tenancy/contexto"],
    ["lib/tenancy/x.ts", "y", "@novusitios/esquema/fixtures"],
    ["app/x.ts", "y", "@novusitios/comercio"],
    ["proxy.ts", "internalPath", "@/lib/tenancy/ruta-interna"],
    ["tests/x.ts", "y", "@/lib/tenancy/almacen"],
    ["scripts/x.mts", "y", "@/lib/tenancy/almacen"],
    ["paquetes/render/src/fixtures/x.ts", "y", "@novusitios/esquema/fixtures"],
    ["paquetes/render/src/x.test.ts", "y", "@novusitios/esquema/fixtures"],
  ])("%s sí puede importar %s de %s", async (file, name, from) => {
    expect(await violations(file, use(name, from))).toBe(0);
  }, 120_000);
});

describe("el paquete de Firestore y su cliente de estado", () => {
  const limiter = "@/lib/http/limite-compartido";
  const load = (from: string) => `export const x = () => import("${from}");\n`;

  it("solo lib/tenancy y limite-compartido importan @novusitios/almacen", async () => {
    for (const file of ["lib/tenancy/x.ts", "lib/http/limite-compartido.ts", "scripts/x.mts", "tests/x.ts"]) {
      expect(await violations(file, use("y", "@novusitios/almacen")), file).toBe(0);
      expect(await violations(file, load("@novusitios/almacen")), file).toBe(0);
    }
    for (const file of ["app/x.ts", "lib/x.ts", "proxy.ts", "instrumentation.ts", "app/sitio-interno/x.ts"]) expect(await violations(file, load("@novusitios/almacen")), file).toBe(1);
  }, 120_000);

  it("stateClient solo se importa en lib/tenancy, y el módulo solo se carga con import() desde instrumentation", async () => {
    for (const file of ["app/x.ts", "app/sitio-interno/x.ts", "lib/x.ts", "proxy.ts", "instrumentation.ts"]) expect(await violations(file, use("stateClient", limiter)), file).toBe(1);
    expect(await violations("lib/x.ts", use("stateClient", "./http/limite-compartido"))).toBe(1);
    expect(await violations("lib/tenancy/x.ts", use("stateClient", "../http/limite-compartido"))).toBe(0);
    expect(await violations("app/x.ts", use("permitirCompartido", limiter))).toBe(0);
    expect(await violations("app/x.ts", load(limiter))).toBe(1);
    expect(await violations("instrumentation.ts", load("./lib/http/limite-compartido"))).toBe(0);
  }, 120_000);
});

describe("el almacén ligado al contexto no sale de lib/tenancy", () => {
  const contexto = "@/lib/tenancy/contexto";
  const resolucion = "@/lib/tenancy/resolucion";

  it.each(["bindStore", "storeOf"])("%s no se importa fuera de lib/tenancy", async (name) => {
    for (const file of ["app/x.ts", "app/sitio-interno/x.ts", "lib/x.ts", "proxy.ts"]) expect(await violations(file, use(name, contexto)), file).toBe(1);
    expect(await violations("lib/tenancy/x.ts", use(name, contexto))).toBe(0);
    expect(await violations("app/x.ts", `export const x = () => import("${contexto}");\n`)).toBe(1);
  }, 120_000);

  it("admitsInternalPath solo se importa desde proxy.ts y lib/tenancy", async () => {
    const code = use("admitsInternalPath", resolucion);
    for (const file of ["app/x.ts", "app/sitio-interno/x.ts", "lib/x.ts"]) expect(await violations(file, code), file).toBe(1);
    for (const file of ["proxy.ts", "lib/tenancy/x.ts"]) expect(await violations(file, code), file).toBe(0);
  }, 120_000);
});

describe("regla de importaciones dinámicas", () => {
  const load = (from: string): string => `export const x = () => import(${from});\n`;

  it.each([
    ["app/x.ts", '"@/lib/tenancy/almacen-memoria"'],
    ["app/x.ts", "`@/lib/tenancy/datos-prueba`"],
    ["lib/x.ts", '"./tenancy/almacen"'],
    ["proxy.ts", '"@/lib/tenancy/secretos"'],
    ["app/sitio-interno/x.ts", '"@/lib/tenancy/filtro"'],
    ["app/x.ts", '"@novusitios/esquema/fixtures"'],
    ["paquetes/render/src/x.ts", '"./fixtures/index.ts"'],
    ["app/x.ts", '"@novusitios/comercio/simulado"'],
    ["app/x.ts", '"@novusitios/comercio/servicio"'],
    // Con `import()` se obtiene el módulo entero, incluido contextFromInternalRoute.
    ["app/x.ts", '"@/lib/tenancy/resolucion"'],
  ])("%s no puede cargar %s", async (file, from) => {
    expect(await violations(file, load(from))).toBe(1);
  }, 120_000);

  it.each([
    ["app/x.ts", "name"],
    ["app/x.js", "name"],
    ["app/x.mts", "`@/lib/${name}`"],
    ["app/x.ts", '"@/lib/" + name'],
    ["app/sitio-interno/x.ts", "name"],
    ["proxy.ts", "name"],
    ["instrumentation.ts", "name"],
    ["components/x.tsx", "name"],
  ])("%s no puede cargar %s, que no es un literal", async (file, argument) => {
    expect(await violations(file, `export const x = (name: string) => import(${argument});\n`.replace(/: string/, file.endsWith(".js") ? "" : ": string"))).toBe(1);
  }, 120_000);

  it.each([
    ["app/x.ts", '"@/lib/tenancy/repositorio"'],
    ["app/sitio-interno/x.ts", '"@/lib/tenancy/resolucion"'],
    ["lib/tenancy/x.ts", '"@novusitios/esquema/fixtures"'],
  ])("%s sí puede cargar %s", async (file, from) => {
    expect(await violations(file, load(from))).toBe(0);
  }, 120_000);
});

describe("el código de producción no importa de tests/ ni de scripts/", () => {
  it.each([
    ["app/x.ts", "@/tests/ayuda-documentos"],
    ["app/sitio-interno/x.ts", "../../tests/x"],
    ["lib/x.ts", "../scripts/criterio3/huellas.mts"],
    ["lib/tenancy/x.ts", "../../tests/x"],
    ["paquetes/render/src/x.ts", "../../../tests/x"],
    ["proxy.ts", "./scripts/x"],
  ])("%s no puede importar %s", async (file, from) => {
    expect(await violations(file, use("y", from))).toBe(1);
    expect(await violations(file, `export const x = () => import("${from}");\n`)).toBe(1);
  }, 120_000);

  it.each([
    ["tests/x.ts", "@/tests/ayuda-documentos"],
    ["paquetes/render/src/x.test.ts", "../../../tests/x"],
    ["paquetes/render/src/fixtures/x.ts", "../../../../tests/x"],
    ["scripts/x.mts", "./criterio3/huellas.mts"],
  ])("%s sí puede importar %s", async (file, from) => {
    expect(await violations(file, use("y", from))).toBe(0);
  }, 120_000);
});

describe("código de producción", () => {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "app", "lib", "proxy.ts"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => f !== "" && existsSync(path.join(root, f)));
  const naming = (word: string) => files.filter((f) => readFileSync(path.join(root, f), "utf8").includes(word));

  it("solo los datos de prueba nombran los datos de ejemplo", () => {
    expect(files).toContain("lib/tenancy/repositorio.ts");
    expect(naming("fixtures")).toEqual(["lib/tenancy/datos-prueba.ts"]);
  });

  it("el comercio se resuelve solo por `Host`: nadie lee la cabecera reenviada", () => {
    // Los comentarios pueden nombrarla para prohibirla; lo que no puede haber es una lectura.
    const reading = files.filter((f) => /(get|has)\(\s*["'`]x-forwarded-host/i.test(readFileSync(path.join(root, f), "utf8")));
    expect(reading).toEqual([]);
  });
});
