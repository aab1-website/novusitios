import type { ReactElement } from "react";
import { Heading } from "./heading.tsx";
import { EDITORIAL_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Lista de elementos con título y texto, sobre un fondo suave (por ejemplo, cuidados). */
export function ListBlock({ block, headingLevel }: BlockProps<"list">): ReactElement {
  return (
    <div className="seccion bg-primary-soft/50">
      <div className="contenedor">
        <Heading level={headingLevel} className={`${EDITORIAL_TITLE_CLASS} text-center`}>
          {block.title}
        </Heading>
        {block.subtitle !== undefined && <p className="text-center text-[13px] uppercase tracking-[0.25em]">{block.subtitle}</p>}
        <dl className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          {block.items.map((item) => (
            <div key={item.id}>
              <dt className="text-[13px] font-semibold uppercase tracking-widest text-ink">{item.title}</dt>
              <dd className="mt-3 text-[13px]">{item.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
