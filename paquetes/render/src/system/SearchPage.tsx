import type { ReactNode } from "react";
import type { CatalogProduct } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { ProductGrid } from "../shop/ProductCard.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

/** Marco de la búsqueda: el título no depende de `?q=`, así que sale antes de leerlo (el resto va dentro de `<Suspense>`). */
export function SearchShell({ ctx, children }: { ctx: RenderContext; children: ReactNode }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system="search" className="contenedor py-16">
        <h1 className="titulo-seccion mb-10">{ctx.site.systemPages.search.title}</h1>
        {children}
      </section>
    </>
  );
}

/**
 * Buscador y resultados. `query` es el texto ya normalizado (acotado y sin caracteres de control) y se muestra siempre como
 * texto de React (escapado); nunca forma parte de una dirección.
 * PLAN: el buscador solo se dibuja: campo y botón deshabilitados y sin envío (sin `action`, sin red); la búsqueda desde el
 * navegador llega en el bloque 4. Los resultados salen de `?q=` en el servidor.
 */
export function SearchBody({ ctx, query, results }: { ctx: RenderContext; query: string; results: readonly CatalogProduct[] }): ReactNode {
  return (
    <>
      <form role="search" className="mx-auto flex max-w-xl gap-3">
        <label htmlFor="q" className="sr-only">
          {PLATFORM_TEXTS.searchLink}
        </label>
        <input id="q" name="q" type="search" defaultValue={query} placeholder={ctx.site.systemPages.search.placeholder} disabled className="campo text-[17px]" />
        <button type="submit" disabled className="boton">
          {PLATFORM_TEXTS.searchButton}
        </button>
      </form>
      {query !== "" && (
        <div className="mt-14">
          <p className="mb-8 text-center" role="status">
            {results.length} {results.length === 1 ? PLATFORM_TEXTS.searchResultOne : PLATFORM_TEXTS.searchResultMany} {PLATFORM_TEXTS.searchFor} «{query}»
          </p>
          <ProductGrid products={results} ctx={ctx} level={2} emptyText={PLATFORM_TEXTS.searchEmpty} />
        </div>
      )}
    </>
  );
}

export function SearchPage({ ctx, query, results }: { ctx: RenderContext; query: string; results: readonly CatalogProduct[] }): ReactNode {
  return (
    <SearchShell ctx={ctx}>
      <SearchBody ctx={ctx} query={query} results={results} />
    </SearchShell>
  );
}
