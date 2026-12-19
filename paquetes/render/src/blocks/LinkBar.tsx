import type { ReactElement } from "react";
import { linkHref } from "../links.ts";
import { SiteLink } from "../SiteLink.tsx";
import type { BlockProps } from "./types.ts";

/** Barra de enlaces internos; el de la página actual se marca con `aria-current`. */
export function LinkBar({ block, ctx }: BlockProps<"linkBar">): ReactElement {
  return (
    <nav aria-label={block.label} className="contenedor flex flex-wrap gap-6 pt-10 text-[11px] uppercase tracking-[0.15em]">
      {block.items.map((item) => {
        const { href, external } = linkHref(item.link);
        // Solo un enlace interno sin ancla a la página actual se marca como activo.
        const active = item.link.type === "internal" && item.link.anchor === undefined && ctx.currentPath !== "" && item.link.path === ctx.currentPath;
        return (
          <SiteLink key={item.id} href={href} external={external} aria-current={active ? "page" : undefined} className={active ? "text-primary underline underline-offset-4" : "hover:text-primary"}>
            {item.label}
          </SiteLink>
        );
      })}
    </nav>
  );
}
