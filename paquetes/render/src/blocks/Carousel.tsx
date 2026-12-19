import type { ReactElement } from "react";
import { linkHref } from "../links.ts";
import { CarouselClient } from "./CarouselClient.tsx";
import { FillImage } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Carrusel: las imágenes se resuelven en el servidor y el cliente solo maneja el avance. */
export function Carousel({ block, ctx, headingLevel }: BlockProps<"carousel">): ReactElement {
  const action = block.action === undefined ? null : { label: block.action.label, ...linkHref(block.action.link) };
  const slides = block.slides.map((slide, index) => ({
    id: slide.id,
    caption: slide.caption ?? null,
    image: <FillImage image={slide.image} sizes="100vw" priority={index === 0} ctx={ctx} />,
  }));
  return <CarouselClient title={block.title} headingLevel={headingLevel} action={action} slides={slides} />;
}
