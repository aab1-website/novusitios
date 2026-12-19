"use client";

import { createContext, useContext, type ReactNode } from "react";

export type ErrorTexts = { title: string; body: string };

const ErrorTextsContext = createContext<ErrorTexts | null>(null);

/** Entrega al `error.tsx` los textos de error del comercio (`systemPages.error`); el límite de error no recibe datos del servidor. */
export function ErrorTextsProvider({ texts, children }: { texts: ErrorTexts; children: ReactNode }): ReactNode {
  return <ErrorTextsContext.Provider value={texts}>{children}</ErrorTextsContext.Provider>;
}

/** Textos de error del comercio, o `null` si no hay proveedor. */
export function useErrorTexts(): ErrorTexts | null {
  return useContext(ErrorTextsContext);
}
