import type { ReactElement } from "react";
import { linkHref } from "../links.ts";
import { MediaImage } from "../media.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { Heading, itemLevel } from "./heading.tsx";
import { SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Fecha en español de Bolivia, en UTC para que no dependa de la zona del servidor. */
function formatDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("es-BO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Noticias del sitio, de la más reciente a la más antigua, hasta `limit`; sin noticias no se dibuja nada. */
export function News({ block, ctx, headingLevel }: BlockProps<"news">): ReactElement | null {
  // Las fechas ISO ordenan igual como texto; `sort` es estable y no altera el dato original.
  const sorted = [...ctx.site.news].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const items = block.limit === undefined ? sorted : sorted.slice(0, block.limit);
  if (items.length === 0) return null;
  const level = itemLevel(headingLevel, block.title !== undefined);
  return (
    <div className="contenedor seccion">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-12 text-center`}>
          {block.title}
        </Heading>
      )}
      <div className="grid gap-10 md:grid-cols-3">
        {items.map((item) => {
          const { href, external } = linkHref(item.link);
          return (
            <article key={item.id}>
              <SiteLink href={href} external={external} className="group block">
                <div className="overflow-hidden">
                  <div className="transition-transform duration-700 group-hover:scale-105">
                    <MediaImage image={item.image} aspect="1:1" sizes="(min-width:768px) 33vw, 100vw" ctx={ctx} />
                  </div>
                </div>
                <time dateTime={item.date} className="mt-4 block text-[12px] uppercase tracking-widest">
                  {formatDate(item.date)}
                </time>
                <Heading level={level} className="mt-2 text-[20px] text-ink">
                  {item.title}
                </Heading>
                <p className="mt-2 text-[14px]">{item.summary}</p>
              </SiteLink>
            </article>
          );
        })}
      </div>
    </div>
  );
}
