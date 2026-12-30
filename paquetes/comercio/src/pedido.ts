// Esquemas y tipos del pedido. Puros (sin `node:crypto`): los puede usar cualquier parte. Ninguna entrada tiene campos de
// monto.

import { z } from "zod";
import { GroupedCartItemsSchema } from "./cotizacion.ts";

export { ORDER_REF_REGEX, ORDER_TOKEN_REGEX } from "@novusitios/esquema";

export const CustomerSchema = z.strictObject({
  name: z.string().trim().min(3).max(120),
  email: z.email().max(160),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9 ()-]{6,30}$/, "Teléfono inválido"),
});

/** Cuerpo de un pedido: usa las líneas agrupadas, así repetir un producto no salta el tope de unidades. */
export const PlaceOrderRequestSchema = z.strictObject({ items: GroupedCartItemsSchema, customer: CustomerSchema });

export const IdempotencyKeySchema = z.uuidv4();

/** Cuerpo de la simulación de pago: no lleva datos, así que cualquier campo se rechaza. */
export const SimulatePaymentRequestSchema = z.strictObject({});

export type Customer = z.infer<typeof CustomerSchema>;
export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequestSchema>;
export type OrderStatus = "pending_payment" | "paid" | "expired";
export type OrderLine = { slug: string; name: string; quantity: number; unitPriceCents: number; subtotalCents: number };

export type Order = {
  ref: string;
  tenantId: string;
  status: OrderStatus;
  createdAt: string;
  lines: OrderLine[];
  totalCents: number;
  customer: Customer;
  accessTokenHash: string;
  payment: { transactionId: string; amountCents: number; expiresAt: string; paidAt: string | null; simulated: true };
};

/** Lo único de un pedido que sale del servidor: sin datos personales, sin el hash del token y sin el comercio. */
export type PublicOrder = Omit<Order, "customer" | "accessTokenHash" | "tenantId">;

/** Copia campo por campo: un campo nuevo del pedido no sale hasta que se agregue aquí. */
export function toPublicOrder({ ref, status, createdAt, lines, totalCents, payment }: Order): PublicOrder {
  return { ref, status, createdAt, lines: lines.map((line) => ({ ...line })), totalCents, payment: { ...payment } };
}

/** El comercio rechazó el cambio: solo un pedido pendiente admite cambios. */
export class OrderStateError extends Error {
  constructor() {
    super("El pedido ya no admite cambios");
    this.name = "OrderStateError";
  }
}

/** Error de negocio de un pedido, con el estado HTTP que le corresponde. */
export class OrderError extends Error {
  // Campos declarados de forma explícita: Node no admite propiedades de parámetro al quitar los tipos.
  readonly status: 404 | 409 | 422 | 429 | 503;
  readonly issues?: { slug: string; message: string }[];

  constructor(message: string, status: 404 | 409 | 422 | 429 | 503, issues?: { slug: string; message: string }[]) {
    super(message);
    this.name = "OrderError";
    this.status = status;
    this.issues = issues;
  }
}
