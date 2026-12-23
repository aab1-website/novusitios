// Límite de las rutas de pedidos.

import { ipCliente, permitir } from "./limite";
import { fail, failure } from "./pedido-dto";

/**
 * Cuenta la petición en el comercio, la ruta y la IP, y devuelve la respuesta de rechazo (429) o `null`. El límite es por
 * instancia: no evita pedidos duplicados. Un fallo al identificar al cliente (configuración inválida) da 500 sin detalle.
 */
export function limitarPedido(scope: string, tenantId: string, request: Request, max: number, windowMs: number): Response | null {
  try {
    return permitir(`pedidos:${tenantId}`, `${scope}:${ipCliente(request)}`, max, windowMs) ? null : fail("Demasiadas solicitudes", 429);
  } catch (error) {
    return failure(error, tenantId);
  }
}
