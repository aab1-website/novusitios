// Comercio simulado: catálogo en memoria y pedidos en el estado que recibe (el de su comercio). Prohibido en producción.

import { timingSafeEqual } from "node:crypto";
import type { ValidCatalog } from "./catalogo.ts";
import type { CartItems } from "./cotizacion.ts";
import { quoteCart } from "./cotizacion.ts";
import { OrderError, OrderStateError, type Order } from "./pedido.ts";
import type { CommerceProvider } from "./puerto.ts";
import type { TenantOrderState } from "./servicio.ts";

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
  orders: TenantOrderState;
  clock?: () => number;
}): SimulatedCommerce {
  if (!SIMULATED_ENVS.includes(options.env)) throw new Error("El comercio simulado no se usa en producción");
  if (!sameSecret(options.apiKey, options.expectedApiKey)) throw new CommerceAuthError();
  const { data, tenantId, orders: state } = options;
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
    // Se guardan y se entregan copias: nadie cambia un pedido guardado sin pasar por `saveOrder`.
    createOrder: async ({ ref, quote, customer, accessTokenHash, payment }) => {
      if (state.orders.has(ref)) throw new Error("La referencia del pedido ya existe");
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
      state.orders.set(ref, structuredClone(order));
      return structuredClone(order);
    },
    getOrder: async (ref: string) => {
      const order = state.orders.get(ref);
      return order === undefined || order.tenantId !== tenantId ? null : structuredClone(order);
    },
    saveOrder: async (order: Order) => {
      const current = state.orders.get(order.ref);
      // Desalojado o purgado entre la lectura y la escritura: ya no existe, no es un fallo interno.
      if (current === undefined && order.tenantId === tenantId) throw new OrderError("Pedido no encontrado", 404);
      if (order.tenantId !== tenantId || current?.tenantId !== tenantId) throw new Error("El pedido no es de este comercio");
      // Sin esperas entre la comprobación y la escritura: un pedido pagado o vencido no vuelve atrás.
      if (current.status !== "pending_payment") throw new OrderStateError();
      state.orders.set(order.ref, structuredClone(order));
    },
  };
}
