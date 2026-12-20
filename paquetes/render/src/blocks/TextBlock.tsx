import type { ReactElement } from "react";
import { Heading, proseHeadingBase } from "./heading.tsx";
import { BrandMark, EDITORIAL_TITLE_CLASS, Rich, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/**
 * Texto con formato. Centrado, es una columna de lectura angosta con párrafos más juntos; a la izquierda ocupa el ancho
 * del contenedor, como un texto corrido.
 */
export function TextBlock({ block, ctx, headingLevel }: BlockProps<"text">): ReactElement {
  const centered = block.align === "center";
  return (
    <div className={`contenedor seccion ${centered ? "max-w-3xl text-center" : "text-left"}`}>
      {block.showBrandLogo && <BrandMark ctx={ctx} width="wide" className={centered ? "mx-auto" : ""} />}
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${centered ? SECTION_TITLE_CLASS : EDITORIAL_TITLE_CLASS} ${block.showBrandLogo ? "mt-8" : ""}`}>
          {block.title}
        </Heading>
      )}
      <div className={`${centered ? "mt-8" : "mt-6"} text-[14px]`}>
        <Rich text={block.body} ctx={ctx} headingBase={proseHeadingBase(headingLevel, block.title !== undefined)} tight={centered} />
      </div>
    </div>
  );
}
