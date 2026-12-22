"use client";

import type { ReactNode } from "react";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { useNotFoundTexts } from "./NotFoundTextsProvider.tsx";

/** «No encontrado» para un `not-found.tsx`: usa los textos del comercio si hay proveedor; si no, los genéricos de la plataforma. */
export function NotFoundFromContext(): ReactNode {
  const texts = useNotFoundTexts();
  if (texts === null) {
    return (
      <section className="contenedor py-28 text-center">
        <h1 className="mt-4 text-[34px] uppercase">{PLATFORM_TEXTS.notFoundGeneric}</h1>
        <SiteLink href="/" className="boton mt-10">
          {PLATFORM_TEXTS.backHome}
        </SiteLink>
      </section>
    );
  }
  return (
    <>
      <HeaderSpacer />
      <section className="contenedor py-28 text-center">
        {texts.eyebrow !== undefined && <p className="text-[12px] uppercase tracking-[0.3em]">{texts.eyebrow}</p>}
        <h1 className="mt-4 text-[34px] uppercase">{texts.title}</h1>
        <p className="mx-auto mt-4 max-w-md">{texts.body}</p>
        <SiteLink href={texts.shopHref} className="boton mt-10">
          {texts.shopTitle}
        </SiteLink>
      </section>
    </>
  );
}
