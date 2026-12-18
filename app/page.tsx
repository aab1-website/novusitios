import { ESTADO_PLATAFORMA } from "@/lib/estado";

export default function Inicio() {
  return (
    <main>
      <h1>NovuSitios</h1>
      <p>{ESTADO_PLATAFORMA.mensaje}</p>
    </main>
  );
}
