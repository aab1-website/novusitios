import type { ReactElement } from "react";
import { Heading, proseHeadingBase } from "./heading.tsx";
import { BrandMark, EDITORIAL_TITLE_CLASS, Rich, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/**
 * Texto con formato en una columna de lectura angosta. Centrado lleva los párrafos más juntos; a la izquierda conserva el
 * mismo tope de ancho.
 */
export function TextBlock({ block, ctx, headingLevel }: BlockProps<"text">): ReactElement {
  const centered = block.align === "center";
  return (
    <div className={`contenedor seccion max-w-3xl ${centered ? "text-center" : "text-left"}`}>
      {block.showBrandLogo && <BrandMark ctx={ctx} className={centered ? "mx-auto" : ""} />}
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
