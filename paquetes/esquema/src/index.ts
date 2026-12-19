// Punto de entrada puro del paquete: no importa `node:crypto`.

/** Versión actual del esquema del sitio. */
export const CURRENT_SCHEMA_VERSION = 1 as const;

/** Versiones del esquema que el paquete sabe leer. */
export const SUPPORTED_SCHEMA_VERSIONS: readonly number[] = [1];
