import type { ReactNode } from "react";

/** Espacio bajo la cabecera fija, para las páginas que no empiezan con una imagen a pantalla completa. */
export function HeaderSpacer(): ReactNode {
  return <div className="h-[76px]" aria-hidden="true" />;
}
