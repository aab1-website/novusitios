/** Lista cerrada de los secretos que un comercio puede tener. */
export const SECRET_NAMES = ["commerce-api-key"] as const;

export type SecretName = (typeof SECRET_NAMES)[number];

/**
 * Nombre completo del secreto de un comercio. El separador `--` no puede aparecer en un identificador de comercio, así que
 * dos comercios nunca comparten un nombre. Toda condición de IAM por prefijo debe terminar en `--`.
 */
export function secretName(tenantId: string, name: SecretName): string {
  return `tenant-${tenantId}--${name}`;
}
