// Límite de las rutas de pedidos.

import { ipCliente } from "./limite";
import { permitirCompartido } from "./limite-compartido";
import { fail, failure } from "./pedido-dto";

/**
 * Cuenta la petición en el comercio, la ruta y la IP, y devuelve la respuesta de rechazo (429) o `null`. El límite no evita
 * pedidos duplicados. Un fallo al identificar al cliente (configuración inválida) da 500 sin detalle.
 */
export async function limitarPedido(scope: string, tenantId: string, request: Request, max: number, windowMs: number): Promise<Response | null> {
  try {
    return (await permitirCompartido(`pedidos:${tenantId}`, `${scope}:${ipCliente(request)}`, max, windowMs)) ? null : fail("Demasiadas solicitudes", 429);
  } catch (error) {
    return failure(error, tenantId);
  }
}
