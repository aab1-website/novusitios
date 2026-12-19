import type { ReactElement } from "react";
import { Heading, proseHeadingBase } from "./heading.tsx";
import { Rich, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Preguntas frecuentes: un `<details>` por pregunta, con la respuesta como texto con formato. */
export function Faq({ block, ctx, headingLevel }: BlockProps<"faq">): ReactElement {
  return (
    <div className="contenedor seccion max-w-3xl">
      {block.title !== undefined && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} mb-10 text-center`}>
          {block.title}
        </Heading>
      )}
      <div className="divide-y divide-line border-y border-line">
        {block.items.map((item) => (
          <details key={item.id} className="group py-4">
            <summary className="cursor-pointer text-[15px] font-semibold text-ink">{item.question}</summary>
            <div className="mt-3 text-[14px]">
              <Rich text={item.answer} ctx={ctx} headingBase={proseHeadingBase(headingLevel, block.title !== undefined)} />
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
