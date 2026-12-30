import type { CreatedOrder, NewOrder, OrderStore } from "./almacen-pedidos.ts";
import type { ValidCatalog } from "./catalogo.ts";
import type { CartItems, Quote } from "./cotizacion.ts";
import type { Customer, Order } from "./pedido.ts";

export type LeadInput = { subject: string; name: string; email: string; phone?: string; message: string };

/** Puerto del comercio de un cliente. Una instancia por comercio; el adaptador de Odoo llega en la fase 1. */
export type CommerceProvider = {
  catalog(): Promise<ValidCatalog>;
  quote(items: CartItems): Promise<Quote>;
  createLead(input: LeadInput): Promise<void>;
  /** Guarda el pedido con la semántica de `OrderStore.create`: con una clave vigente devuelve el de la primera vez. */
  createOrder(input: {
    ref: string;
    quote: Quote;
    customer: Customer;
    accessTokenHash: string;
    payment: Order["payment"];
    idempotency: Omit<NewOrder, "order">;
  }): Promise<CreatedOrder>;
  /** Ver `OrderStore.replay`. */
  replayOrder: OrderStore["replay"];
  getOrder: OrderStore["get"];
  /** Ver `OrderStore.save`: comprobación y escritura, en un solo paso. */
  saveOrder: OrderStore["save"];
};
