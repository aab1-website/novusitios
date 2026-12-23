import type { ValidCatalog } from "./catalogo.ts";
import type { CartItems, Quote } from "./cotizacion.ts";

export type LeadInput = { subject: string; name: string; email: string; phone?: string; message: string };

/** Puerto del comercio de un cliente. Una instancia por comercio; el adaptador de Odoo llega en la fase 1. */
export type CommerceProvider = {
  catalog(): Promise<ValidCatalog>;
  quote(items: CartItems): Promise<Quote>;
  createLead(input: LeadInput): Promise<void>;
};
