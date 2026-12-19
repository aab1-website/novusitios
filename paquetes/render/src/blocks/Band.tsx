import type { ReactElement } from "react";
import type { BlockProps } from "./types.ts";
import { Heading } from "./heading.tsx";
import { FillImage } from "./shared.tsx";

/** Franja con imagen de fondo y título centrado. */
export function Band({ block, ctx, headingLevel }: BlockProps<"band">): ReactElement {
  return (
    <div className="relative flex h-[420px] items-center justify-center overflow-hidden text-center md:h-[520px]">
      <FillImage image={block.image} sizes="100vw" ctx={ctx} />
      <div className="absolute inset-0 bg-ink/30" />
      <div className="relative px-5">
        <Heading level={headingLevel} className="text-[34px] uppercase text-background md:text-[48px]">
          {block.title}
        </Heading>
        {block.subtitle !== undefined && <p className="mt-3 text-[12px] uppercase tracking-[0.6em] text-background/90">{block.subtitle}</p>}
      </div>
    </div>
  );
}
