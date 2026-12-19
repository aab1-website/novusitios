"use client";

import type { ReactNode } from "react";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { useErrorTexts } from "./ErrorTextsProvider.tsx";

/** Contenido de la página de error: textos del comercio si hay proveedor; si no, los genéricos de la plataforma. */
export function ErrorContent({ retry }: { retry: () => void }): ReactNode {
  const texts = useErrorTexts() ?? { title: PLATFORM_TEXTS.errorFallbackTitle, body: PLATFORM_TEXTS.errorFallbackBody };
  return (
    <>
      <HeaderSpacer />
      <section className="contenedor py-28 text-center">
        <h1 className="text-[30px] uppercase">{texts.title}</h1>
        <p className="mx-auto mt-4 max-w-md">{texts.body}</p>
        <div className="mt-10 flex justify-center gap-4">
          <button type="button" className="boton-solido" onClick={() => retry()}>
            {PLATFORM_TEXTS.retry}
          </button>
          <SiteLink href="/" className="boton">
            {PLATFORM_TEXTS.backHome}
          </SiteLink>
        </div>
      </section>
    </>
  );
}
