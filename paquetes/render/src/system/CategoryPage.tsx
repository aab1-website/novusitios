import type { ReactNode } from "react";
import { HeroBanner } from "../blocks/Hero.tsx";
import type { CatalogCategory, CatalogProduct } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { Breadcrumbs } from "../layout/Breadcrumbs.tsx";
import { CategoryCard, visibleCategories } from "../shop/CategoryCard.tsx";
import { ProductGrid } from "../shop/ProductCard.tsx";

/** Categoría: héroe, migas, descripción de la plantilla del comercio, sus subcategorías y sus productos. */
export function CategoryPage({ ctx, category, subcategories, products }: { ctx: RenderContext; category: CatalogCategory; subcategories: readonly CatalogCategory[]; products: readonly CatalogProduct[] }): ReactNode {
  const shownSubcategories = visibleCategories(subcategories, ctx);
  const { site } = ctx;
  // Reemplazo con función: un «$&» dentro del nombre de la categoría no debe interpretarse.
  const description = site.systemPages.productCategory.descriptionTemplate.replace("{category}", () => category.name);
  return (
    <>
      <section data-system="productCategoryPrefix" data-heroe="">
        {/* PLAN: el héroe usa la imagen de la tienda; la imagen de la categoría (archivo del catálogo) llega con el registro de medios del bloque 5. */}
        <HeroBanner title={category.name} image={site.systemPages.shop.heroImage} level={1} ctx={ctx} />
      </section>
      <section className="contenedor py-12">
        <Breadcrumbs items={[{ label: site.systemPages.shop.title, href: site.routes.shop }, { label: category.name }]} />
        <p className="mt-6">{description}</p>
        {shownSubcategories.length > 0 && (
          <div data-subcategories="" className="mt-10 grid grid-cols-2 gap-5 lg:grid-cols-3">
            {shownSubcategories.map((child) => (
              <CategoryCard key={child.slug} category={child} ctx={ctx} level={2} />
            ))}
          </div>
        )}
        <div className="mt-10">
          <ProductGrid products={products} ctx={ctx} level={2} />
        </div>
      </section>
    </>
  );
}
