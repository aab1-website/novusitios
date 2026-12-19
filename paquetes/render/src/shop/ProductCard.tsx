import type { ReactNode } from "react";
import type { CatalogProduct } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { Heading, type HeadingLevel } from "../blocks/heading.tsx";
import { CatalogMediaImage } from "../media.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { catalogHref } from "./catalogHref.ts";

/** Tarjeta de producto: imagen, nombre y el precio tal como lo entrega el catálogo (nunca se calcula aquí). */
export function ProductCard({ product, ctx, level, priority = false }: { product: CatalogProduct; ctx: RenderContext; level: HeadingLevel; priority?: boolean }): ReactNode {
  const href = catalogHref(ctx.site.routes, "productPrefix", product.slug);
  if (href === null) return null;
  return (
    <article className="group">
      <SiteLink href={href} className="block">
        <div className="relative overflow-hidden bg-surface">
          <CatalogMediaImage image={product.images[0] ?? null} aspect="4:5" sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw" priority={priority} />
          {!product.inStock && <span className="absolute left-3 top-3 bg-background/90 px-2 py-1 text-[10px] uppercase tracking-widest text-ink">{PLATFORM_TEXTS.soldOut}</span>}
        </div>
        <Heading level={level} className="mt-4 text-[15px] font-normal normal-case tracking-normal text-ink">
          {product.name}
        </Heading>
        <p className="mt-1 text-[15px] text-primary">{product.priceLabel}</p>
      </SiteLink>
    </article>
  );
}

/** Productos con una dirección válida, en el orden recibido. */
export function visibleProducts(products: readonly CatalogProduct[], ctx: RenderContext): CatalogProduct[] {
  return products.filter((p) => catalogHref(ctx.site.routes, "productPrefix", p.slug) !== null);
}

/** Cuadrícula de productos, o el texto de «sin productos». */
export function ProductGrid({ products, ctx, level, emptyText = PLATFORM_TEXTS.emptyProducts }: { products: readonly CatalogProduct[]; ctx: RenderContext; level: HeadingLevel; emptyText?: string }): ReactNode {
  const shown = visibleProducts(products, ctx);
  if (shown.length === 0) return <p className="py-16 text-center">{emptyText}</p>;
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
      {shown.map((product, i) => (
        <ProductCard key={product.slug} product={product} ctx={ctx} level={level} priority={i < 4} />
      ))}
    </div>
  );
}
