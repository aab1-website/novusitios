import { headers } from "next/headers";
import { cache } from "react";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

/**
 * Comercio de la petición, según su cabecera `Host`, una vez por petición. Es provisional: el PR E del bloque 4 elimina
 * este archivo al reemplazarlo por el `proxy` y la ruta interna.
 */
export const currentTenant = cache(async () => resolveTenantByHost((await headers()).get("host")));
