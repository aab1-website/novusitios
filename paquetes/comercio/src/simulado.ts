// Comercio simulado: catálogo en memoria y pedidos en el almacén que recibe (el de su comercio). Prohibido en producción.

import { timingSafeEqual } from "node:crypto";
import type { ValidCatalog } from "./catalogo.ts";
import type { CartItems } from "./cotizacion.ts";
import { quoteCart } from "./cotizacion.ts";
import type { OrderStore } from "./almacen-pedidos.ts";
import type { Order } from "./pedido.ts";
import type { CommerceProvider } from "./puerto.ts";

export class CommerceAuthError extends Error {
  constructor() {
    super("Clave de comercio inválida");
    this.name = "CommerceAuthError";
  }
}

export type SimulatedCommerce = CommerceProvider & { leadCount(): number };

// Compara dos claves sin filtrar por tiempo. Solo revela el largo, que en un simulado con claves
// ficticias no importa. Una clave vacía nunca vale: así un secreto ausente no abre el comercio.
function sameSecret(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb);
}

// Falla cerrado: solo los ambientes nombrados admiten el comercio simulado.
const SIMULATED_ENVS: readonly string[] = ["local", "staging"];

export function createSimulatedCommerce(options: {
  data: ValidCatalog;
  apiKey: string;
  expectedApiKey: string;
  env: string;
  tenantId: string;
  orders: OrderStore;
  clock?: () => number;
}): SimulatedCommerce {
  if (!SIMULATED_ENVS.includes(options.env)) throw new Error("El comercio simulado no se usa en producción");
  if (!sameSecret(options.apiKey, options.expectedApiKey)) throw new CommerceAuthError();
  const { data, tenantId, orders } = options;
  const clock = options.clock ?? Date.now;
  let leads = 0;
  return {
    catalog: async () => data,
    quote: async (items: CartItems) => quoteCart(data, items),
    // No guarda nada: solo cuenta, para que las pruebas vean a qué comercio llegó el mensaje.
    createLead: async () => {
      leads += 1;
    },
    leadCount: () => leads,
    createOrder: async ({ ref, quote, customer, accessTokenHash, payment, idempotency }) => {
      const order: Order = {
        ref,
        tenantId,
        status: "pending_payment",
        createdAt: new Date(clock()).toISOString(),
        lines: quote.lines,
        totalCents: quote.totalCents,
        customer,
        accessTokenHash,
        payment,
      };
      return orders.create({ ...idempotency, order });
    },
    replayOrder: (keyHash: string, fingerprint: string, now: number) => orders.replay(keyHash, fingerprint, now),
    getOrder: (ref: string) => orders.get(ref),
    saveOrder: (order: Order) => orders.save(order),
  };
}
