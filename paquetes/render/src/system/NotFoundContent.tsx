import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { systemHref } from "../links.ts";
import { SiteLink } from "../SiteLink.tsx";

/** Página «no encontrada»: textos de `systemPages.notFound` y un botón a la tienda del comercio. */
export function NotFoundContent({ ctx }: { ctx: RenderContext }): ReactNode {
  const { site } = ctx;
  const page = site.systemPages.notFound;
  return (
    <>
      <HeaderSpacer />
      <section className="contenedor py-28 text-center">
        {page.eyebrow !== undefined && <p className="text-[12px] uppercase tracking-[0.3em]">{page.eyebrow}</p>}
        <h1 className="mt-4 text-[34px] uppercase">{page.title}</h1>
        <p className="mx-auto mt-4 max-w-md">{page.body}</p>
        <SiteLink href={systemHref(site.routes, "shop")} className="boton mt-10">
          {site.systemPages.shop.title}
        </SiteLink>
      </section>
    </>
  );
}
