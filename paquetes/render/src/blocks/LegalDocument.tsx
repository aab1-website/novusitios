import type { ReactElement } from "react";
import { Heading, proseHeadingBase } from "./heading.tsx";
import { Rich, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Documento legal del comercio, elegido por su clase; sin documento de esa clase no se dibuja nada. */
export function LegalDocument({ block, ctx, headingLevel }: BlockProps<"legalDocument">): ReactElement | null {
  const document = ctx.site.legal.documents.find((d) => d.kind === block.document);
  if (document === undefined) return null;
  return (
    <article className="contenedor seccion max-w-3xl text-[14px]">
      <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} text-center`}>
        {document.title}
      </Heading>
      <div className="mt-10">
        <Rich text={document.body} ctx={ctx} headingBase={proseHeadingBase(headingLevel, true)} />
      </div>
    </article>
  );
}
