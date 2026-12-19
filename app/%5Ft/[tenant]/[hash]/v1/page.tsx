import { cacheLife } from "next/cache";
import { notFound } from "next/navigation";

export const instant = false;

const TENANTS = ["demo-a", "demo-b"];
const HASH = /^([a-f0-9]{64}|semilla)$/;

export async function generateStaticParams() {
  return [{ tenant: "demo-a", hash: "semilla" }];
}

async function Contenido({ tenant, hash }: { tenant: string; hash: string }) {
  "use cache";
  cacheLife("exp30");
  const renderizadoEn = new Date().toISOString();
  return (
    <main
      data-exp-tenant={tenant}
      data-exp-hash={hash}
      data-exp-render={renderizadoEn}
      data-exp-variante="v1"
    >
      <h1>Sitio de demostración {tenant}</h1>
      <p>Contenido ficticio del experimento, variante v1.</p>
    </main>
  );
}

export default async function Pagina({
  params,
}: {
  params: Promise<{ tenant: string; hash: string }>;
}) {
  const { tenant, hash } = await params;
  if (!TENANTS.includes(tenant) || !HASH.test(hash)) notFound();
  return <Contenido tenant={tenant} hash={hash} />;
}
