import { notFound } from "next/navigation";
import { cache } from "react";
import { contextFromInternalRoute } from "@/lib/tenancy/resolucion";

/**
 * Ejemplar que `generateStaticParams` entrega a la compilación (Cache Components exige al menos uno). No corresponde a
 * ningún comercio («muestra» está reservado) y se responde sin leer el ambiente, que al compilar no existe.
 */
export const SAMPLE_PARAMS = { tenant: "muestra", hash: "0".repeat(64), ruta: [] as string[] };

export function isSample(tenantId: string, hash: string): boolean {
  return tenantId === SAMPLE_PARAMS.tenant && hash === SAMPLE_PARAMS.hash;
}

/** Comercio de la ruta interna; si el identificador o la versión (`hash`) no corresponden, no encontrado. */
export const routeTenant = cache(async (tenantId: string, hash: string) => (await contextFromInternalRoute(tenantId, hash)) ?? notFound());
