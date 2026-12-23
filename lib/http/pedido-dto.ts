// Respuestas comunes de `/api/pedidos/**`: los montos salen ya formateados y ningún error lleva la entrada.

import { OrderError, type PublicOrder } from "@novusitios/comercio";
import { formatBobCents } from "@novusitios/render";
import { BodyError } from "./solicitud";

export function toOrderDto(order: PublicOrder) {
  return {
    ...order,
    lines: order.lines.map((line) => ({ ...line, unitPriceLabel: formatBobCents(line.unitPriceCents), subtotalLabel: formatBobCents(line.subtotalCents) })),
    totalLabel: formatBobCents(order.totalCents),
  };
}

export const reply = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });
export const fail = (error: string, status: number) => reply({ error }, status);

/** Traduce un error a su respuesta. Uno inesperado se registra sin el error, la pila ni la entrada. */
export function failure(error: unknown, tenantId: string): Response {
  if (error instanceof BodyError) return fail(error.message, error.status);
  if (error instanceof OrderError) return reply({ error: error.message, issues: error.issues }, error.status);
  console.error(JSON.stringify({ severity: "ERROR", message: "Fallo en pedidos", tenantId }));
  return fail("Error interno", 500);
}
