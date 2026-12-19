import type { ReactElement } from "react";
import { MediaImage } from "../media.tsx";
import { Heading } from "./heading.tsx";
import { SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Cuadrícula de imágenes: 2 columnas y 4 desde `md`. */
export function Gallery({ block, ctx, headingLevel }: BlockProps<"gallery">): ReactElement {
  return (
    <div className="contenedor seccion">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-10 text-center`}>
          {block.title}
        </Heading>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {block.images.map((image, index) => (
          <MediaImage key={`${index}-${image.media}`} image={image} aspect="1:1" sizes="(min-width:768px) 25vw, 50vw" ctx={ctx} />
        ))}
      </div>
    </div>
  );
}
