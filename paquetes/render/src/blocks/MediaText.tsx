import type { ReactElement } from "react";
import { MediaImage } from "../media.tsx";
import { Heading, proseHeadingBase } from "./heading.tsx";
import { ActionLink, BrandMark, Rich, EDITORIAL_TITLE_CLASS, TEXT_ALIGN_CLASSES } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Imagen y texto en dos columnas; el lado de la imagen es el del dato (el orden del documento sigue al visual). */
export function MediaText({ block, ctx, headingLevel }: BlockProps<"mediaText">): ReactElement {
  const image = (
    <div className="mx-auto w-full">
      <MediaImage image={block.image} aspect={block.imageAspect} sizes="(min-width:768px) 50vw, 100vw" ctx={ctx} />
    </div>
  );
  const text = (
    <div className={TEXT_ALIGN_CLASSES[block.textAlign]}>
      {block.showBrandLogo && <BrandMark ctx={ctx} className={block.textAlign === "center" ? "mx-auto" : block.textAlign === "right" ? "ml-auto" : ""} />}
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${EDITORIAL_TITLE_CLASS} ${block.showBrandLogo ? "mt-6" : ""}`}>
          {block.title}
        </Heading>
      )}
      <div className="mt-5 text-[14px]">
        <Rich text={block.body} ctx={ctx} headingBase={proseHeadingBase(headingLevel, block.title !== undefined)} />
      </div>
      {block.action !== undefined && <ActionLink action={block.action} className="boton mt-6" />}
    </div>
  );
  return (
    <div className="contenedor seccion-media grid items-center gap-10 md:grid-cols-2">
      {block.imageSide === "left" ? (
        <>
          {image}
          {text}
        </>
      ) : (
        <>
          {text}
          {image}
        </>
      )}
    </div>
  );
}
