// Pago con QR simulado: no cobra nada. Prohibido en producción, sin variable de escape.

import { randomBytes } from "node:crypto";
import { simulatedPaymentsAllowed } from "./candado.ts";
import type { Order } from "./pedido.ts";

export { simulatedPaymentsAllowed };

export class ExpiredPaymentError extends Error {
  constructor() {
    super("El código de pago venció.");
    this.name = "ExpiredPaymentError";
  }
}

export interface QrPaymentProvider {
  readonly simulated: true;
  createQr(input: { orderRef: string; amountCents: number; expiresInMinutes: number }): { transactionId: string; expiresAt: string };
  /** Lanza `ExpiredPaymentError` si venció; si ya está pagado, lo devuelve sin cambios. */
  confirmSimulated(order: Order, now: number): Order;
}

export function createSimulatedPayments(options: { env: string | undefined; clock?: () => number }): QrPaymentProvider {
  if (!simulatedPaymentsAllowed(options.env)) throw new Error("El pago simulado no se usa en producción");
  const clock = options.clock ?? Date.now;
  return {
    simulated: true,
    createQr: ({ amountCents, expiresInMinutes }) => {
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error("El monto del pago no es un entero positivo");
      return { transactionId: `sim-${randomBytes(8).toString("hex")}`, expiresAt: new Date(clock() + expiresInMinutes * 60_000).toISOString() };
    },
    confirmSimulated: (order, now) => {
      if (order.payment.amountCents !== order.totalCents) throw new Error("El monto del pago no coincide con el total del pedido");
      if (order.status === "paid") return order;
      if (order.status === "expired" || now > Date.parse(order.payment.expiresAt)) throw new ExpiredPaymentError();
      return { ...order, status: "paid", payment: { ...order.payment, paidAt: new Date(now).toISOString() } };
    },
  };
}
