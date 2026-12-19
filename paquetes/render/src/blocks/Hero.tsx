import type { ReactElement } from "react";
import type { BlockProps } from "./types.ts";
import { Heading } from "./heading.tsx";
import { ActionLink, FillImage } from "./shared.tsx";

/** Héroe: imagen a todo el ancho con el título abajo a la izquierda. */
export function Hero({ block, ctx, headingLevel }: BlockProps<"hero">): ReactElement {
  return (
    <div className="relative h-[300px] w-full overflow-hidden bg-primary md:h-[420px]">
      <FillImage image={block.image} sizes="100vw" priority ctx={ctx} />
      <div className="absolute inset-0 bg-linear-to-t from-ink/45 via-ink/10 to-ink/30" />
      <div className="contenedor relative flex h-full items-end pb-10 md:pb-14">
        <div>
          <Heading level={headingLevel} className="text-[34px] uppercase tracking-wide text-background md:text-[44px]">
            {block.title}
          </Heading>
          {block.subtitle !== undefined && <p className="mt-3 text-[13px] uppercase tracking-[0.25em] text-background">{block.subtitle}</p>}
          {block.action !== undefined && <ActionLink action={block.action} className="boton-claro mt-6" />}
        </div>
      </div>
    </div>
  );
}
