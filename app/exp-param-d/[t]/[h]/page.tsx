import { cacheLife } from "next/cache";

export const instant = false;

export async function generateStaticParams() {
  return [{ t: "demo-a", h: "semilla" }];
}

async function Contenido({ t, h }: { t: string; h: string }) {
  "use cache";
  cacheLife("exp30");
  return <main data-exp-render={new Date().toISOString()}>{t}{h}</main>;
}

export default async function Pagina({ params }: { params: Promise<{ t: string; h: string }> }) {
  const { t, h } = await params;
  return <Contenido t={t} h={h} />;
}
