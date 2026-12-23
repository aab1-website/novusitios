// Límite de las rutas de pedidos.

import { ipCliente, permitir } from "./limite";

/** Cuenta la petición en el ámbito, el comercio y la IP. El límite es por instancia: no evita pedidos duplicados. */
export function permitirPedido(scope: string, tenantId: string, request: Request, max: number, windowMs: number): boolean {
  return permitir(`pedidos:${tenantId}`, `${scope}:${ipCliente(request)}`, max, windowMs);
}
