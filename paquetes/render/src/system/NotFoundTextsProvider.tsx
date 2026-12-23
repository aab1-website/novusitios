"use client";

import { createContext, useContext, type ReactNode } from "react";

export type NotFoundTexts = { eyebrow?: string; title: string; body: string; shopTitle: string; shopHref: string };

const NotFoundTextsContext = createContext<NotFoundTexts | null>(null);

/** Entrega al `not-found.tsx` los textos de «no encontrado» del comercio; ese archivo no recibe propiedades. */
export function NotFoundTextsProvider({ texts, children }: { texts: NotFoundTexts; children: ReactNode }): ReactNode {
  return <NotFoundTextsContext.Provider value={texts}>{children}</NotFoundTextsContext.Provider>;
}

/** Textos de «no encontrado» del comercio, o `null` si no hay proveedor. */
export function useNotFoundTexts(): NotFoundTexts | null {
  return useContext(NotFoundTextsContext);
}
