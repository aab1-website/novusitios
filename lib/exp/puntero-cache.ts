/**
 * Memoria corta del puntero de publicación (experimento del bloque 1).
 * Sin temporizadores: Cloud Run frena la CPU entre solicitudes, por lo que la
 * vigencia se evalúa al consultar, con un reloj inyectable para las pruebas.
 */

export type LecturaPuntero = {
  revision: string | null;
  leidoEn: number;
  lecturas: number;
  error: boolean;
};

type Entrada = { revision: string | null; leidoEn: number };

export function crearMemoriaPuntero(
  leer: (tenant: string) => Promise<string | null>,
  ttlMs: number,
  ahora: () => number = Date.now,
): (tenant: string) => Promise<LecturaPuntero> {
  const valores = new Map<string, Entrada>();
  let lecturas = 0;

  return async function obtener(tenant: string): Promise<LecturaPuntero> {
    const previo = valores.get(tenant);
    const t = ahora();
    if (previo && t - previo.leidoEn < ttlMs) {
      return { revision: previo.revision, leidoEn: previo.leidoEn, lecturas, error: false };
    }
    lecturas += 1;
    try {
      const revision = await leer(tenant);
      const entrada: Entrada = { revision, leidoEn: t };
      valores.set(tenant, entrada);
      return { revision, leidoEn: t, lecturas, error: false };
    } catch {
      if (previo) {
        return { revision: previo.revision, leidoEn: previo.leidoEn, lecturas, error: true };
      }
      return { revision: null, leidoEn: t, lecturas, error: true };
    }
  };
}
