import { NotFoundContent } from "@novusitios/render";
import { obtenerSitioActual } from "@/lib/sitio/fuente";

export default async function NotFound() {
  const { site, media, env } = await obtenerSitioActual();
  return <NotFoundContent ctx={{ site, media, env, currentPath: "" }} />;
}
