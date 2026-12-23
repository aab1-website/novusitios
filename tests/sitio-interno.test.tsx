import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { demoSiteA } from "@novusitios/esquema/fixtures";
import { hashSite } from "@novusitios/esquema/hash";
import type { BlockErrorInfo } from "@novusitios/render";
import { Suspense, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TenantLayout from "@/app/sitio-interno/[tenant]/[hash]/[[...ruta]]/layout";
import Page, { generateMetadata, generateStaticParams } from "@/app/sitio-interno/[tenant]/[hash]/[[...ruta]]/page";

// Armazón de la ruta interna: la dirección actual, las etiquetas de caché por comercio y la clave de cada función en caché.
const cacheTag = vi.fn();
const connection = vi.fn(async () => {});
vi.mock("next/server", () => ({ connection: () => connection() }));
vi.mock("server-only", () => ({}));
const requestHeaders = vi.fn(() => new Headers());
vi.mock("next/headers", () => ({ headers: async () => requestHeaders() }));
vi.mock("next/cache", () => ({ cacheTag: (...tags: string[]) => cacheTag(...tags), cacheLife: () => {} }));

const root = path.resolve(import.meta.dirname, "..");
const HASH = hashSite(demoSiteA);
const params = (tenant: string, ruta: string[] = []) => Promise.resolve({ tenant, hash: HASH, ruta });

async function frame(tenant: string, ruta: string[]): Promise<string> {
  return renderToStaticMarkup(await TenantLayout({ children: <p>contenido</p>, params: params(tenant, ruta) }));
}

beforeEach(() => {
  cacheTag.mockClear();
  connection.mockClear();
  vi.stubEnv("APP_ENV", "staging");
});

describe("armazón de la ruta interna", () => {
  it("marca el enlace de la página actual", async () => {
    const html = await frame("demo-a", ["nosotros"]);
    const current = [...html.matchAll(/<a\b[^>]*aria-current="page"[^>]*>/g)].map((m) => m[0]);
    expect(current.length).toBeGreaterThan(0);
    for (const link of current) expect(link).toMatch(/href="\/nosotros\/?"/);
  });

  it("una ruta que no es de ningún comercio responde «no encontrado»", async () => {
    await expect(TenantLayout({ children: null, params: params("demo-x") })).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });

  it("A y C tienen el mismo hash de sitio y las etiquetas llevan cada una su comercio", async () => {
    for (const tenant of ["demo-a", "demo-c"]) {
      cacheTag.mockClear();
      await frame(tenant, []);
      await generateMetadata({ params: params(tenant, ["nosotros"]), searchParams: Promise.resolve({}) });
      expect(cacheTag.mock.calls.length).toBeGreaterThanOrEqual(2);
      for (const call of cacheTag.mock.calls) expect(call).toEqual([`t:${tenant}:contenido`, `t:${tenant}:catalogo`]);
    }
  });

  it("el ejemplar de compilación responde sin leer el ambiente", async () => {
    vi.stubEnv("APP_ENV", "");
    const [sample] = generateStaticParams();
    const sampleParams = Promise.resolve(sample!);
    expect(renderToStaticMarkup(await TenantLayout({ children: <p>x</p>, params: sampleParams }))).toBe("<p>x</p>");
    await expect(generateMetadata({ params: sampleParams, searchParams: Promise.resolve({}) })).rejects.toMatchObject({ digest: expect.stringContaining("404") });
  });
});

describe("direcciones inexistentes", () => {
  const page = (tenant: string, ruta: string[]) => Page({ params: params(tenant, ruta), searchParams: Promise.resolve({}) });

  it.each([[["no-existe"]], [["product", "no-existe"]], [["product-category", "no-existe"]], [["pago", "pedido", "abc"]], [["Mayus"]], [["_no-encontrada"]]])(
    "%j responde «no encontrado» y sin indexar",
    async (ruta) => {
      await expect(page("demo-a", ruta)).rejects.toMatchObject({ digest: expect.stringContaining("404") });
      const metadata = await generateMetadata({ params: params("demo-a", ruta), searchParams: Promise.resolve({}) });
      expect(metadata.robots).toEqual({ index: false, follow: false });
    },
  );

  it.each([[[]], [["nosotros"]], [["product", "chal-demo"]], [["product-category", "chales"]]])("%j existe", async (ruta) => {
    await expect(page("demo-a", ruta)).resolves.toBeTruthy();
    expect(connection).not.toHaveBeenCalled();
  });

  // Next incluye en la respuesta la dirección pedida: la de la ruta fija no puede guardarse y servirse a otro visitante.
  it("la ruta fija espera a la petición antes de responder, así que no se guarda compartida", async () => {
    connection.mockImplementationOnce(() => Promise.reject(new Error("espera la petición")));
    await expect(page("demo-a", ["_no-encontrada"])).rejects.toThrow("espera la petición");
    connection.mockImplementationOnce(() => Promise.reject(new Error("espera la petición")));
    await expect(generateMetadata({ params: params("demo-a", ["_no-encontrada"]), searchParams: Promise.resolve({}) })).rejects.toThrow("espera la petición");
  });
});

describe("tienda en la ruta interna", () => {
  const page = async (ruta: string[]) => (await Page({ params: params("demo-a", ruta), searchParams: Promise.resolve({}) })) as ReactElement<Record<string, unknown>>;

  it("las vistas reciben las capacidades del comercio", async () => {
    const element = await page(["product", "chal-demo"]);
    expect((element.props.ctx as { features: unknown }).features).toEqual({ contactForm: true, shopActions: true, testPayments: true });
  });

  // La clave de la caché es el prefijo, sin referencia: aun así se dibuja el armazón del pedido.
  it("la confirmación de un pedido llega a su vista, sin la referencia en sus datos", async () => {
    const element = await page(["pago", "pedido", "ped-0123456789ab"]);
    expect(element.props.routeKey).toBe("orderPrefix");
    expect(JSON.stringify([element.props.data, (element.props.ctx as { currentPath: string }).currentPath])).not.toContain("ped-0123456789ab");
  });

  // Con `searchParams`, Next guardaría la consulta de un visitante en el armazón que comparten todos.
  it("la página no lee `searchParams`", async () => {
    const searchParams = {
      then: () => {
        throw new Error("la página leyó searchParams");
      },
    } as unknown as Promise<Record<string, string>>;
    for (const ruta of [["buscar"], ["nosotros"]]) {
      const element = (await Page({ params: params("demo-a", ruta), searchParams })) as ReactElement<{ children?: ReactElement }>;
      const results = element.props.children;
      if (ruta[0] === "buscar") await (results!.type as (props: unknown) => Promise<ReactNode>)(results!.props);
      else expect(element).toBeTruthy();
    }
  });

  // Con `<Suspense>` los resultados llegarían ocultos y solo JavaScript los mostraría.
  it("la búsqueda entrega el formulario y los resultados sin `<Suspense>`", async () => {
    requestHeaders.mockReturnValueOnce(new Headers({ "x-novusitios-consulta": "chal" }));
    const shell = await page(["buscar"]);
    const results = shell.props.children as ReactElement<Record<string, unknown>>;
    expect(results.type).not.toBe(Suspense);
    const html = renderToStaticMarkup((await (results.type as (props: unknown) => Promise<ReactNode>)(results.props)) as ReactElement);
    expect(html).toContain('action="/buscar/" method="get"');
    expect(html).toContain("Chal de ejemplo");
    expect(html).toContain("1 resultado");
  });
});

describe("registro de un bloque con error", () => {
  it("escribe una sola línea JSON con el comercio y el bloque, sin el error", async () => {
    const element = await Page({ params: params("demo-a", ["nosotros"]), searchParams: Promise.resolve({}) });
    const { onBlockError } = (element as ReactElement<{ onBlockError: (info: BlockErrorInfo) => void }>).props;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    onBlockError({ blockId: "bloque-1", blockType: "text", error: new Error("dato reservado") });
    expect(log.mock.calls).toEqual([[JSON.stringify({ severity: "ERROR", message: "Bloque con error", tenantId: "demo-a", blockId: "bloque-1", blockType: "text" })]]);
    log.mockRestore();
  });
});

// El hash del sitio no cubre el catálogo ni la configuración: la clave de caché tiene que llevar el comercio.
describe("claves de la caché", () => {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "app", "lib", "paquetes"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
  const cached = files.flatMap((file) => {
    const source = readFileSync(path.join(root, file), "utf8");
    return [...source.matchAll(/function (\w+)\(([^)]*)\)[^{\n]*\{\s*["']use cache/g)].map((m) => ({ file, name: m[1]!, args: m[2]! }));
  });

  it("toda función en caché recibe el comercio como primer argumento y lo etiqueta", () => {
    const directives = files.reduce((n, f) => n + [...readFileSync(path.join(root, f), "utf8").matchAll(/^\s*["']use cache[^"'\n]*["'];?\s*$/gm)].length, 0);
    expect(cached.map((c) => c.name).sort()).toEqual(["loadFrame", "loadPage"]);
    expect(directives).toBe(cached.length);
    for (const { file, args } of cached) {
      expect(args, file).toMatch(/^tenantId: string\b/);
      expect(readFileSync(path.join(root, file), "utf8"), file).toContain("cacheTag(`t:${tenantId}:contenido`, `t:${tenantId}:catalogo`)");
    }
  });
});
