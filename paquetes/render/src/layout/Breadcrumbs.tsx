import type { ReactNode } from "react";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

export type Crumb = { label: string; href?: string };

/** Migas de pan: el último elemento (sin `href`) es la página actual. */
export function Breadcrumbs({ items }: { items: readonly Crumb[] }): ReactNode {
  return (
    <nav aria-label={PLATFORM_TEXTS.breadcrumbs} className="text-[12px] text-text">
      <ol className="flex flex-wrap items-center gap-2">
        {items.map((item, i) => (
          <li key={i} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden="true">/</span>}
            {item.href !== undefined ? (
              <SiteLink href={item.href} className="hover:text-primary">
                {item.label}
              </SiteLink>
            ) : (
              <span aria-current="page" className="text-ink">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
