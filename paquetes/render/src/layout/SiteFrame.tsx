import type { ReactNode } from "react";
import type { CatalogCategory } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { ErrorTextsProvider } from "../system/ErrorTextsProvider.tsx";
import { Footer } from "./Footer.tsx";
import { Header } from "./Header.tsx";
import { SkipLink } from "./SkipLink.tsx";

export type SiteFrameProps = { ctx: RenderContext; categories: readonly CatalogCategory[]; children: ReactNode };

/**
 * Armazón del sitio sin `<html>` ni `<body>`: enlace de salto, cabecera, `<main id="contenido">` y pie. El documento
 * (`<html>`, `<body>`) es fijo y lo pone el layout raíz de la aplicación; el tema se inyecta aparte con `ThemeStyle`.
 */
export function SiteFrame({ ctx, categories, children }: SiteFrameProps): ReactNode {
  return (
    <>
      <SkipLink />
      <Header ctx={ctx} categories={categories} />
      <main id="contenido" tabIndex={-1} className="flex-1 outline-none">
        <ErrorTextsProvider texts={ctx.site.systemPages.error}>{children}</ErrorTextsProvider>
      </main>
      <Footer ctx={ctx} />
    </>
  );
}
