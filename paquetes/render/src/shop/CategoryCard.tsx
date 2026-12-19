import type { ReactNode } from "react";
import type { CatalogCategory } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { Heading, type HeadingLevel } from "../blocks/heading.tsx";
import { CatalogMediaImage } from "../media.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { catalogHref } from "./catalogHref.ts";

/** Tarjeta de categoría: imagen (o marcador) con el nombre arriba a la izquierda. */
export function CategoryCard({ category, ctx, level, className = "" }: { category: CatalogCategory; ctx: RenderContext; level: HeadingLevel; className?: string }): ReactNode {
  const href = catalogHref(ctx.site.routes, "productCategoryPrefix", category.slug);
  if (href === null) return null;
  return (
    <SiteLink href={href} className={`group relative block overflow-hidden bg-primary-soft ${className}`}>
      <div className="transition-transform duration-700 group-hover:scale-105 [&_[data-media-placeholder]]:bg-primary-soft">
        <CatalogMediaImage image={category.image} aspect="4:5" sizes="(min-width: 1024px) 33vw, 50vw" />
      </div>
      <div className="absolute inset-0 bg-linear-to-b from-ink/35 to-transparent to-40%" />
      <Heading level={level} className="absolute left-5 top-5 text-[17px] uppercase tracking-wide text-background md:text-[20px]">
        {category.name}
      </Heading>
    </SiteLink>
  );
}

/** Categorías con una dirección válida, en el orden recibido. */
export function visibleCategories(categories: readonly CatalogCategory[], ctx: RenderContext): CatalogCategory[] {
  return categories.filter((c) => catalogHref(ctx.site.routes, "productCategoryPrefix", c.slug) !== null);
}
