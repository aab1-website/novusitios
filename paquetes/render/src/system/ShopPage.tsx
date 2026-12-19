import type { ReactNode } from "react";
import { HeroBanner } from "../blocks/Hero.tsx";
import type { CatalogCategory, CatalogProduct } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { CategoryCard, visibleCategories } from "../shop/CategoryCard.tsx";
import { ProductGrid } from "../shop/ProductCard.tsx";

/** Tienda: héroe, categorías y productos. Con el catálogo vacío muestra el héroe y el texto de «sin productos». */
export function ShopPage({ ctx, categories, products }: { ctx: RenderContext; categories: readonly CatalogCategory[]; products: readonly CatalogProduct[] }): ReactNode {
  const { shop } = ctx.site.systemPages;
  const shownCategories = visibleCategories(categories, ctx);
  return (
    <>
      <section data-system="shop" data-heroe="">
        <HeroBanner title={shop.title} image={shop.heroImage} level={1} ctx={ctx} />
      </section>
      {shownCategories.length > 0 && (
        <section className="contenedor py-14">
          <h2 className="mb-6 text-[30px] text-ink">{shop.categoriesTitle}</h2>
          <div className="grid grid-cols-2 gap-5 lg:grid-cols-3">
            {shownCategories.map((category) => (
              <CategoryCard key={category.slug} category={category} ctx={ctx} level={3} />
            ))}
          </div>
        </section>
      )}
      <section className="contenedor pb-20 pt-14">
        <h2 className="mb-8 text-[30px] text-ink">{shop.productsTitle}</h2>
        <ProductGrid products={products} ctx={ctx} level={3} />
      </section>
    </>
  );
}
