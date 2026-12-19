import { cacheLife } from "next/cache";

export const instant = false;

export async function generateStaticParams() {
  return [{ id: "uno" }];
}

async function Contenido({ id }: { id: string }) {
  "use cache";
  cacheLife("exp30");
  return <main data-exp-id={id} data-exp-render={new Date().toISOString()}>diag</main>;
}

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Contenido id={id} />;
}
