import Link from "next/link";
import type { ReactNode } from "react";
import { isInternalTarget } from "./links.ts";

export type SiteLinkProps = {
  href: string;
  children: ReactNode;
  /** Enlace fuera del sitio (teléfono, correo, red social): se abre aparte y sin referente. */
  external?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-current"?: "page";
  onClick?: () => void;
};

/** Enlace del sitio: `next/link` si es interno; `<a>` con `noopener noreferrer` si es externo. */
export function SiteLink({ href, children, external = false, className, onClick, ...aria }: SiteLinkProps): ReactNode {
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className} onClick={onClick} {...aria}>
        {children}
      </a>
    );
  }
  // Un destino interno que no empiece con «/» no se enlaza: queda solo el contenido.
  if (!isInternalTarget(href)) return <span className={className}>{children}</span>;
  return (
    <Link href={href} className={className} onClick={onClick} {...aria}>
      {children}
    </Link>
  );
}
