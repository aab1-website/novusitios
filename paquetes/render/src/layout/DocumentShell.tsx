import { SITE_LOCALE } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { CatalogCategory } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { SiteFrame } from "./SiteFrame.tsx";
import { ThemeStyle } from "./ThemeStyle.tsx";

export type DocumentShellProps = { ctx: RenderContext; categories: readonly CatalogCategory[]; children: ReactNode };

/**
 * Documento completo: `<html>` con el idioma fijo de la plataforma, `<body>`, la hoja del tema y el armazón del sitio.
 * Lo usan las pruebas y lo usará la vista previa de la consola (bloque 6); la aplicación pone su propio `<html>` fijo y
 * dibuja `ThemeStyle` y `SiteFrame` desde el layout del comercio.
 */
export function DocumentShell({ ctx, categories, children }: DocumentShellProps): ReactNode {
  return (
    <html lang={SITE_LOCALE}>
      <body className="flex min-h-screen flex-col">
        <ThemeStyle theme={ctx.site.theme} />
        <SiteFrame ctx={ctx} categories={categories}>
          {children}
        </SiteFrame>
      </body>
    </html>
  );
}
