/** Estado visible del servicio mientras la plataforma no tiene contenido de clientes. */
export const ESTADO_PLATAFORMA = {
  fase: 0,
  mensaje: "Plataforma en construcción. Todavía no hay sitios publicados.",
} as const;

/** Versión desplegada: la fija el pipeline en APP_VERSION; en local no existe. */
export function versionDesplegada(env: Record<string, string | undefined> = process.env): string {
  const v = env.APP_VERSION?.trim();
  return v ? v : "desconocido";
}
