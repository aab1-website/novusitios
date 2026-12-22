import { SITE_LOCALE } from "@novusitios/esquema";
import { demoSiteA, demoSiteB } from "@novusitios/esquema/fixtures";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RenderContext } from "../context.ts";
import { nullMediaResolver } from "../media.tsx";
import { DocumentShell } from "./DocumentShell.tsx";

const draw = (site: typeof demoSiteA): string => {
  const ctx: RenderContext = { site, media: nullMediaResolver, env: "staging", currentPath: "" };
  return renderToStaticMarkup(
    <DocumentShell ctx={ctx} categories={[]}>
      <p>Contenido de prueba</p>
    </DocumentShell>,
  );
};

describe("DocumentShell", () => {
  it.each([
    ["A", demoSiteA],
    ["B", demoSiteB],
  ])("el comercio %s lleva idioma, variables del tema, enlace de salto y <main id=contenido>", (_label, site) => {
    const html = draw(site);
    expect(html).toContain(`<html lang="${SITE_LOCALE}"`);
    // El tema ya no va en `<html style>`: es una hoja `:root{…}` en `<head>`.
    expect(html).not.toMatch(/<html[^>]*style=/);
    expect(html).toMatch(/<head>.*<style data-precedence="tema" data-href="tema-[0-9a-f]{16}">:root\{/);
    expect(html).toContain(`--t-primary:${site.theme.colors.primary}`);
    // El enlace de salto apunta al <main> que sí existe, y ambos están en el orden esperado: salto, cabecera, contenido, pie.
    const skip = html.indexOf('href="#contenido"');
    const header = html.indexOf("<header");
    const main = html.indexOf('<main id="contenido"');
    const footer = html.indexOf("<footer");
    expect(skip).toBeGreaterThan(-1);
    expect(skip).toBeLessThan(header);
    expect(header).toBeLessThan(main);
    expect(main).toBeLessThan(footer);
    expect(html.slice(main, footer)).toContain("Contenido de prueba");
  });

  it("la aplicación usa este armazón en su layout raíz y no copia el suyo", () => {
    const layout = readFileSync(new URL("../../../../app/layout.tsx", import.meta.url), "utf8");
    expect(layout).toMatch(/<DocumentShell\b/);
    expect(layout).not.toMatch(/<html\b|<main\b|<SkipLink\b/);
  });
});
