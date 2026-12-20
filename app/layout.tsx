import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/lora";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import { DocumentShell, pageMetadata } from "@novusitios/render";
import type { Metadata, Viewport } from "next";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

// La página depende del comercio de cada solicitud: puede bloquear (hallazgo 2 del bloque 1).
export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const { site, env } = await obtenerSitioActual();
  return pageMetadata(site, { kind: "notFound" }, env);
}

export async function generateViewport(): Promise<Viewport> {
  const { site } = await obtenerSitioActual();
  return { themeColor: site.theme.colors.primary };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { site, catalog, media, env } = await obtenerSitioActual();
  const categories = await catalog.rootCategories();
  // PLAN: un layout no conoce la dirección de la página; `currentPath` queda vacío y ningún enlace se marca como activo
  // hasta que el bloque 4 (proxy) la entregue. El componente sí la admite y está probado.
  const ctx = { site, media, env, currentPath: "" };
  return (
    <DocumentShell ctx={ctx} categories={categories}>
      {children}
    </DocumentShell>
  );
}
