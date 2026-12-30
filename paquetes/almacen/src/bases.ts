// Nombres de las bases de Firestore. Una base de contenido por comercio; publicación y estado son de la plataforma.
import { TENANT_ID_REGEX } from "@novusitios/esquema";

export const PUBLICATION_DATABASE = "plataforma-publicacion";
export const STATE_DATABASE = "plataforma-estado";

/** Base de contenido del comercio. Lanza si el identificador no tiene el formato de un comercio. */
export function contentDatabaseId(tenantId: string): string {
  if (!TENANT_ID_REGEX.test(tenantId)) throw new Error("Identificador de comercio inválido");
  return `sitio-${tenantId}`;
}

/** La base propia del comercio o una restaurada de ella (`--r<n>`). El identificador no admite `--`: no hay colisiones. */
export function isContentDatabaseOf(tenantId: string, databaseId: string): boolean {
  if (!TENANT_ID_REGEX.test(tenantId)) return false;
  const base = `sitio-${tenantId}`;
  if (databaseId === base) return true;
  return databaseId.startsWith(`${base}--r`) && /^[1-9]\d{0,2}$/.test(databaseId.slice(base.length + 3));
}

/** Formato de las bases de este proyecto: las dos de la plataforma o la de contenido de un comercio. */
export function isDatabaseId(databaseId: string): boolean {
  if (databaseId === PUBLICATION_DATABASE || databaseId === STATE_DATABASE) return true;
  const match = /^sitio-(.+?)(--r\d+)?$/.exec(databaseId);
  return match !== null && isContentDatabaseOf(match[1]!, databaseId);
}
