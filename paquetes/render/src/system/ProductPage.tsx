import type { ReactNode } from "react";
import type { CatalogCategory, CatalogProduct } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { Breadcrumbs, type Crumb } from "../layout/Breadcrumbs.tsx";
import { CatalogMediaImage } from "../media.tsx";
import { AddToCartButton } from "../shop/AddToCartButton.tsx";
import { catalogHref } from "../shop/catalogHref.ts";
import { ProductGrid } from "../shop/ProductCard.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

/**
 * Producto: migas, imágenes, nombre, precio tal como lo entrega el catálogo, «Agotado», agregar al carrito y relacionados.
 * PLAN: sin selector de variantes; llegan en la fase 1, con el catálogo real.
 */
export function ProductPage({ ctx, product, category, related }: { ctx: RenderContext; product: CatalogProduct; category: CatalogCategory | null; related: readonly CatalogProduct[] }): ReactNode {
  const { site } = ctx;
  const categoryHref = category === null ? null : catalogHref(site.routes, "productCategoryPrefix", category.slug);
  const crumbs: Crumb[] = [{ label: site.systemPages.shop.title, href: site.routes.shop }];
  if (category !== null && categoryHref !== null) crumbs.push({ label: category.name, href: categoryHref });
  crumbs.push({ label: product.name });
  const images = product.images.length === 0 ? [null] : product.images;
  return (
    <>
      <HeaderSpacer />
      <div data-system="productPrefix" className="contenedor py-10 md:py-14">
        <Breadcrumbs items={crumbs} />
        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-16">
          <div className="grid gap-4">
            {images.map((image, i) => (
              <div key={image === null ? "placeholder" : `${i}-${image.src}`} className="overflow-hidden bg-surface">
                <CatalogMediaImage image={image} aspect="4:5" sizes="(min-width: 1024px) 50vw, 100vw" priority={i === 0} />
              </div>
            ))}
          </div>
          <div>
            <h1 className="text-[30px] leading-tight text-ink md:text-[34px]">{product.name}</h1>
            <p className="mt-4 text-[26px] text-ink">{product.priceLabel}</p>
            {!product.inStock && <p className="mt-3 text-[12px] uppercase tracking-widest text-ink">{PLATFORM_TEXTS.soldOut}</p>}
            <AddToCartButton key={product.slug} slug={product.slug} name={product.name} disabled={!product.inStock || ctx.features?.shopActions !== true} />
          </div>
        </div>
        {related.length > 0 && (
          <section className="mt-24">
            <h2 className="titulo-seccion mb-10">{site.systemPages.product.relatedTitle}</h2>
            <ProductGrid products={related} ctx={ctx} level={3} />
          </section>
        )}
      </div>
    </>
  );
}
