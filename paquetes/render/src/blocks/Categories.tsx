import type { ReactElement } from "react";
import { CategoryCard, visibleCategories } from "../shop/CategoryCard.tsx";
import { Heading, itemLevel } from "./heading.tsx";
import { SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Categorías raíz del catálogo, en cuadrícula o en una fila que se desliza. Sin categorías no dibuja nada. */
export function Categories({ block, ctx, data, headingLevel }: BlockProps<"categories">): ReactElement | null {
  const categories = visibleCategories(data.rootCategories, ctx);
  if (categories.length === 0) return null;
  const level = itemLevel(headingLevel, block.title !== undefined);
  const isCarousel = block.layout === "carousel";
  return (
    <div className="contenedor seccion">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-10 text-center`}>
          {block.title}
        </Heading>
      )}
      <div className={isCarousel ? "flex snap-x gap-5 overflow-x-auto pb-4" : "grid grid-cols-2 gap-5 lg:grid-cols-3"}>
        {categories.map((category) => (
          <CategoryCard key={category.slug} category={category} ctx={ctx} level={level} className={isCarousel ? "w-[70%] shrink-0 snap-start sm:w-[40%] lg:w-[28%]" : ""} />
        ))}
      </div>
    </div>
  );
}
