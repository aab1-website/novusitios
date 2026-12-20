import type { CSSProperties, ReactNode } from "react";
import type { CatalogCategory } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { ErrorTextsProvider } from "../system/ErrorTextsProvider.tsx";
import { themeCssVars } from "../theme.ts";
import { Footer } from "./Footer.tsx";
import { Header } from "./Header.tsx";
import { SkipLink } from "./SkipLink.tsx";

export type DocumentShellProps = { ctx: RenderContext; categories: readonly CatalogCategory[]; children: ReactNode };

/**
 * Armazón del documento: `<html>` con idioma y variables del tema, enlace de salto, cabecera, `<main id="contenido">` y pie.
 * Lo usan `app/layout.tsx` y las pruebas de accesibilidad, de modo que ambos dibujan exactamente el mismo documento.
 * El layout raíz de la aplicación devuelve este componente, que a su vez produce `<html>` y `<body>`; las fuentes y la hoja
 * global siguen importándose en el layout.
 */
export function DocumentShell({ ctx, categories, children }: DocumentShellProps): ReactNode {
  const { site } = ctx;
  return (
    <html lang={site.seo.locale} style={themeCssVars(site.theme) as CSSProperties}>
      <body className="flex min-h-screen flex-col">
        <SkipLink />
        <Header ctx={ctx} categories={categories} />
        <main id="contenido" className="flex-1">
          <ErrorTextsProvider texts={site.systemPages.error}>{children}</ErrorTextsProvider>
        </main>
        <Footer ctx={ctx} />
      </body>
    </html>
  );
}
