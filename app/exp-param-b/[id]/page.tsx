import { cacheLife } from "next/cache";
import { Suspense } from "react";

export async function generateStaticParams() {
  return [{ id: "uno" }];
}

async function Contenido({ id }: { id: string }) {
  "use cache";
  cacheLife("exp30");
  return <main data-exp-id={id} data-exp-render={new Date().toISOString()}>diag</main>;
}

async function Resuelto({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Contenido id={id} />;
}

export default function Pagina({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p>Cargando</p>}>
      <Resuelto params={params} />
    </Suspense>
  );
}
