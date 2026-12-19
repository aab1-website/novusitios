import { cacheLife } from "next/cache";

export async function generateStaticParams() {
  return [{ id: "uno" }];
}

async function Contenido() {
  "use cache";
  cacheLife("exp30");
  return <main data-exp-render={new Date().toISOString()}>diag sin leer params</main>;
}

export default function Pagina() {
  return <Contenido />;
}
