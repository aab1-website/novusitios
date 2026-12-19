import type { ReactElement } from "react";
import { linkHref } from "../links.ts";
import { SiteLink } from "../SiteLink.tsx";
import { Heading, itemLevel } from "./heading.tsx";
import { FillImage, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Columnas de la cuadrícula, con clases literales para que Tailwind las genere. */
const COLUMN_CLASSES = Object.freeze({ "2": "md:grid-cols-2", "3": "md:grid-cols-3", "4": "md:grid-cols-2 lg:grid-cols-4" });

/** Tarjetas con imagen y el título encima; cada una enlaza a una ruta interna. */
export function Cards({ block, ctx, headingLevel }: BlockProps<"cards">): ReactElement {
  const level = itemLevel(headingLevel, block.title !== undefined);
  return (
    <div className="contenedor seccion">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-10 text-center`}>
          {block.title}
        </Heading>
      )}
      <div className={`grid gap-6 ${COLUMN_CLASSES[block.columns]}`}>
        {block.items.map((item) => {
          const { href, external } = linkHref(item.link);
          return (
            <SiteLink key={item.id} href={href} external={external} className="group relative block aspect-[3/4] overflow-hidden bg-primary">
              <div className="absolute inset-0 transition-transform duration-700 group-hover:scale-105">
                <FillImage image={item.image} sizes="(min-width:768px) 33vw, 100vw" ctx={ctx} />
              </div>
              <div className="absolute inset-0 bg-linear-to-t from-ink/60 to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-7 text-background">
                <Heading level={level} className="text-[26px] uppercase text-background">
                  {item.title}
                </Heading>
                {item.summary !== undefined && <p className="mt-1 text-[13px] text-background/85">{item.summary}</p>}
              </div>
            </SiteLink>
          );
        })}
      </div>
    </div>
  );
}
