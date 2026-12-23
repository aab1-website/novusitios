import { NotFoundFromContext } from "@novusitios/render";

// Fuera del layout de un comercio no hay textos propios: se dibujan los genéricos de la plataforma.
export default function NotFound() {
  return <NotFoundFromContext />;
}
