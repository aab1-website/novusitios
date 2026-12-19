import { cacheLife } from "next/cache";
import { notFound } from "next/navigation";

export const instant = false;

export async function generateStaticParams() {
  return [{ id: "uno" }];
}

async function Contenido({ id }: { id: string }) {
  "use cache";
  cacheLife("exp30");
  return <main data-exp-render={new Date().toISOString()}>{id}</main>;
}

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!["uno", "otro"].includes(id)) notFound();
  return <Contenido id={id} />;
}
