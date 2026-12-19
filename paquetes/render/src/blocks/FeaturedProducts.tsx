import type { ReactElement } from "react";
import { ProductGrid, visibleProducts } from "../shop/ProductCard.tsx";
import { Heading, itemLevel } from "./heading.tsx";
import { SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Productos destacados: solo los SKU que el catálogo encontró. Sin ninguno no dibuja nada. */
export function FeaturedProducts({ block, ctx, data, headingLevel }: BlockProps<"featuredProducts">): ReactElement | null {
  const products = visibleProducts(data.featured.get(block.id) ?? [], ctx);
  if (products.length === 0) return null;
  return (
    <div className="contenedor seccion">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-10 text-center`}>
          {block.title}
        </Heading>
      )}
      <ProductGrid products={products} ctx={ctx} level={itemLevel(headingLevel, block.title !== undefined)} />
    </div>
  );
}
