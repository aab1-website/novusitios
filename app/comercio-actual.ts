import { headers } from "next/headers";
import { cache } from "react";
import { resolveTenantByHost } from "@/lib/tenancy/resolucion";

/**
 * Comercio de la petición, según su cabecera `Host`, una vez por petición. Es provisional: el `proxy` y la ruta interna lo
 * reemplazan en el PR siguiente del bloque 4.
 */
export const currentTenant = cache(async () => resolveTenantByHost((await headers()).get("host")));
