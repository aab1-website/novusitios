import type { ReactElement } from "react";
import type { Action, Image as ImageRef } from "@novusitios/esquema";
import type { RenderContext } from "../context.ts";
import type { BlockProps } from "./types.ts";
import { Heading, type HeadingLevel } from "./heading.tsx";
import { ActionLink, FillImage } from "./shared.tsx";

type HeroBannerProps = { title: string; image: ImageRef; subtitle?: string; action?: Action; level: HeadingLevel; ctx: RenderContext };

/** Héroe: imagen a todo el ancho con el título abajo a la izquierda. También lo usan las vistas de la tienda. */
export function HeroBanner({ title, image, subtitle, action, level, ctx }: HeroBannerProps): ReactElement {
  return (
    <div className="relative h-[300px] w-full overflow-hidden bg-primary md:h-[420px]">
      <FillImage image={image} sizes="100vw" priority ctx={ctx} />
      <div className="absolute inset-0 bg-linear-to-t from-ink/45 via-ink/10 to-ink/30" />
      <div className="contenedor relative flex h-full items-end pb-10 md:pb-14">
        <div>
          <Heading level={level} className="text-[34px] uppercase tracking-wide text-background md:text-[44px]">
            {title}
          </Heading>
          {subtitle !== undefined && <p className="mt-3 text-[13px] uppercase tracking-[0.25em] text-background">{subtitle}</p>}
          {action !== undefined && <ActionLink action={action} className="boton-claro mt-6" />}
        </div>
      </div>
    </div>
  );
}

export function Hero({ block, ctx, headingLevel }: BlockProps<"hero">): ReactElement {
  return <HeroBanner title={block.title} image={block.image} subtitle={block.subtitle} action={block.action} level={headingLevel} ctx={ctx} />;
}
