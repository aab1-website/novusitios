// Origen y límite de las rutas de pedidos.

import { ipCliente, permitir } from "./limite";
import { sameOrigin } from "./solicitud";

// PROVISIONAL: la rama G agrega `sameOriginStrict` en `./solicitud`; al integrarla, las rutas usan esa función y esta se borra.
/** Para las peticiones con efecto: exige un `Origin` del mismo `Host` o `Sec-Fetch-Site: same-origin`. Sin ambos, no. */
export function strictSameOrigin(request: Request): boolean {
  if (request.headers.get("origin") === null && request.headers.get("sec-fetch-site") !== "same-origin") return false;
  return sameOrigin(request);
}

// PROVISIONAL: con la rama G la llamada pasa a `permitir(`pedidos:${tenantId}`, `${scope}:${ipCliente(request)}`, max, windowMs)`;
// solo cambia la línea de abajo. Allí `ipCliente` puede lanzar: la llamada debe quedar cubierta por el manejo de errores.
/** Cuenta la petición en el ámbito, el comercio y la IP. El límite es por instancia: no evita pedidos duplicados. */
export function permitirPedido(scope: string, tenantId: string, request: Request, max: number, windowMs: number): boolean {
  return permitir(`${tenantId}:${scope}:${ipCliente(request)}`, max, windowMs);
}
