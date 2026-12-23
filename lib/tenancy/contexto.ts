import type { RenderEnv } from "@novusitios/render";

declare const marca: unique symbol;

/**
 * Comercio de la petición. Lo fija el servidor: solo `resolucion.ts` lo construye; la marca impide armarlo como un objeto
 * cualquiera desde fuera de ese módulo.
 */
export type TenantContext = { readonly tenantId: string; readonly env: RenderEnv; readonly [marca]: true };
