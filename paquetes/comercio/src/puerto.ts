import type { ValidCatalog } from "./catalogo.ts";
import type { CartItems, Quote } from "./cotizacion.ts";
import type { Customer, Order } from "./pedido.ts";

export type LeadInput = { subject: string; name: string; email: string; phone?: string; message: string };

/** Puerto del comercio de un cliente. Una instancia por comercio; el adaptador de Odoo llega en la fase 1. */
export type CommerceProvider = {
  catalog(): Promise<ValidCatalog>;
  quote(items: CartItems): Promise<Quote>;
  createLead(input: LeadInput): Promise<void>;
  createOrder(input: { ref: string; quote: Quote; customer: Customer; accessTokenHash: string; payment: Order["payment"] }): Promise<Order>;
  getOrder(ref: string): Promise<Order | null>;
  /**
   * Solo un pedido pendiente admite cambios; si no, lanza `OrderStateError` (comprobación y escritura, en un solo paso). Si el
   * pedido ya no existe, lanza `OrderError` 404.
   */
  saveOrder(order: Order): Promise<void>;
};
