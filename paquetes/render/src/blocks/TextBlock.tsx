import type { ReactElement } from "react";
import { Heading, proseHeadingBase } from "./heading.tsx";
import { BrandMark, Rich, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Texto con formato, centrado o a la izquierda. */
export function TextBlock({ block, ctx, headingLevel }: BlockProps<"text">): ReactElement {
  const centered = block.align === "center";
  return (
    <div className={`contenedor seccion max-w-3xl ${centered ? "text-center" : "text-left"}`}>
      {block.showBrandLogo && <BrandMark ctx={ctx} className={centered ? "mx-auto" : ""} />}
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} ${block.showBrandLogo ? "mt-8" : ""}`}>
          {block.title}
        </Heading>
      )}
      <div className="mt-6 text-[14px]">
        <Rich text={block.body} ctx={ctx} headingBase={proseHeadingBase(headingLevel, block.title !== undefined)} />
      </div>
    </div>
  );
}
