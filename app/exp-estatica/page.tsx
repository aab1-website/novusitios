import { cacheLife } from "next/cache";

// Diagnóstico: página estática sin parámetros, con 'use cache' y el perfil exp30.
async function Contenido() {
  "use cache";
  cacheLife("exp30");
  const renderizadoEn = new Date().toISOString();
  return <main data-exp-render={renderizadoEn}>Página estática de diagnóstico</main>;
}

export default function Pagina() {
  return <Contenido />;
}
