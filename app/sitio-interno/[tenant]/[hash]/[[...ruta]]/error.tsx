"use client";

import { ErrorContent } from "@novusitios/render";

// La guía de Next 16 entrega `retry` (reintenta y vuelve a dibujar el contenido del límite de error).
export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorContent retry={retry} />;
}
