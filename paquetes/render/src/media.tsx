import Image from "next/image";
import type { Image as ImageRef, MediaRef } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { RenderContext } from "./context.ts";

export type ResolvedMedia = { src: string; width: number; height: number; alt: string };

/** Traduce una referencia del registro de medios a un archivo; `null` si no hay archivo (aún). */
export type MediaResolver = { resolve(ref: MediaRef): ResolvedMedia | null };

/** Resolutor del bloque 3: no hay registro de medios, así que todo se dibuja como marcador. */
export const nullMediaResolver: MediaResolver = Object.freeze({ resolve: (): null => null });

/** Proporciones del esquema y su clase (literal, para que Tailwind la genere). */
export const MEDIA_ASPECT_CLASSES = Object.freeze({
  "1:1": "aspect-square",
  "4:3": "aspect-[4/3]",
  "3:2": "aspect-[3/2]",
  "16:9": "aspect-video",
  "21:10": "aspect-[21/10]",
});

export type MediaAspect = keyof typeof MEDIA_ASPECT_CLASSES;

export type MediaImageProps = {
  image: ImageRef;
  aspect: MediaAspect;
  sizes: string;
  priority?: boolean;
  ctx: Pick<RenderContext, "media">;
};

/** Imagen del registro de medios o, sin archivo, un marcador con la misma proporción. */
export function MediaImage({ image, aspect, sizes, priority = false, ctx }: MediaImageProps): ReactNode {
  const ratio = MEDIA_ASPECT_CLASSES[aspect];
  const resolved = ctx.media.resolve(image.media);
  if (resolved === null) {
    const alt = image.alt ?? "";
    // Con texto alternativo el marcador se anuncia como imagen; sin él, es decorativo.
    if (alt !== "") return <div data-media-placeholder="" role="img" aria-label={alt} className={`${ratio} w-full bg-surface`} />;
    return <div data-media-placeholder="" aria-hidden="true" className={`${ratio} w-full bg-surface`} />;
  }
  return (
    <div className={`relative w-full overflow-hidden ${ratio}`}>
      {/* `unoptimized`: la imagen no incluye `sharp`; el archivo ya llega en su tamaño. */}
      <Image src={resolved.src} alt={image.alt ?? resolved.alt} fill sizes={sizes} priority={priority} unoptimized className="object-cover" />
    </div>
  );
}
