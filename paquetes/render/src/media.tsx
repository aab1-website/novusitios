import Image from "next/image";
import type { Image as ImageRef, MediaRef } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { CatalogImage } from "./catalog.ts";
import type { RenderContext } from "./context.ts";
import { isInternalTarget } from "./links.ts";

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

/** Proporciones de las imágenes del catálogo, con clases literales para que Tailwind las genere. */
export const CATALOG_ASPECT_CLASSES = Object.freeze({ "4:5": "aspect-[4/5]", "1:1": "aspect-square" });

export type CatalogAspect = keyof typeof CATALOG_ASPECT_CLASSES;

/** Solo se dibuja un archivo del propio sitio: el mismo validador de los enlaces internos (sin controles ni «\») y sin espacios. */
function isSameSiteSrc(src: string): boolean {
  return isInternalTarget(src) && !/\s/.test(src);
}

/**
 * Imagen de un producto o categoría del catálogo o, sin archivo o con una dirección que no es del propio sitio, un marcador
 * con la misma proporción. PLAN: el bloque 5 reemplaza `CatalogImage.src` por una referencia del registro de medios y este
 * componente pasa por el resolutor, igual que `MediaImage`.
 */
export function CatalogMediaImage({ image, aspect, sizes, priority = false }: { image: CatalogImage | null; aspect: CatalogAspect; sizes: string; priority?: boolean }): ReactNode {
  const ratio = CATALOG_ASPECT_CLASSES[aspect];
  if (image === null || !isSameSiteSrc(image.src)) return <div data-media-placeholder="" aria-hidden="true" className={`${ratio} w-full bg-surface`} />;
  return (
    <div className={`relative w-full overflow-hidden ${ratio}`}>
      {/* `unoptimized`: la imagen no incluye `sharp`; el archivo ya llega en su tamaño. */}
      <Image src={image.src} alt={image.alt} fill sizes={sizes} priority={priority} unoptimized className="object-cover object-top" />
    </div>
  );
}
