import type { ReactElement } from "react";
import { MediaImage } from "../media.tsx";
import type { BlockProps } from "./types.ts";

/** Imagen sola: dentro del contenedor o a todo el ancho. */
export function ImageBlock({ block, ctx }: BlockProps<"image">): ReactElement {
  if (block.width === "full") return <MediaImage image={block.image} aspect={block.aspect} sizes="100vw" ctx={ctx} />;
  return (
    <div className="contenedor">
      <MediaImage image={block.image} aspect={block.aspect} sizes="(min-width:1200px) 1200px, 100vw" ctx={ctx} />
    </div>
  );
}
