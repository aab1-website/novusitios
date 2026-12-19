import type { ReactElement } from "react";
import { Heading } from "./heading.tsx";
import { LocationCard, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Ubicaciones del comercio con sus horarios; sin ubicaciones no se dibuja nada. */
export function Locations({ block, ctx, headingLevel }: BlockProps<"locations">): ReactElement | null {
  const { locations } = ctx.site;
  if (locations.length === 0) return null;
  return (
    <div className="contenedor seccion">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-10 text-center`}>
          {block.title}
        </Heading>
      )}
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
        {locations.map((location, i) => (
          <LocationCard key={`${i}-${location.id}`} location={location} ctx={ctx} />
        ))}
      </div>
    </div>
  );
}
