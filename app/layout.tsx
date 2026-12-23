import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/lora";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import { DocumentShell, pageMetadata } from "@novusitios/render";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { getCatalogReader, getMediaResolver, getSite } from "@/lib/tenancy/repositorio";
import { currentTenant } from "./comercio-actual";

// La página depende del comercio de cada solicitud: puede bloquear (hallazgo 2 del bloque 1).
export const instant = false;

/** Contexto y sitio de la petición; un host sin comercio (solo posible en producción) no dibuja nada. */
async function currentSite() {
  const tenant = await currentTenant();
  if (tenant === null) notFound();
  return { tenant, site: await getSite(tenant), env: tenant.env };
}

export async function generateMetadata(): Promise<Metadata> {
  const { site, env } = await currentSite();
  return pageMetadata(site, { kind: "notFound" }, env);
}

export async function generateViewport(): Promise<Viewport> {
  const { site } = await currentSite();
  return { themeColor: site.theme.colors.primary };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const { tenant, site, env } = await currentSite();
  const [catalog, media] = await Promise.all([getCatalogReader(tenant), getMediaResolver(tenant)]);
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
