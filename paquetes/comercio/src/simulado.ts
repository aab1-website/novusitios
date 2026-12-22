// Comercio simulado: catálogo en memoria, sin pedidos ni datos guardados. Prohibido en producción.

import { createHash, timingSafeEqual } from "node:crypto";
import type { ValidCatalog } from "./catalogo.ts";
import type { CartItems } from "./cotizacion.ts";
import { quoteCart } from "./cotizacion.ts";
import type { CommerceProvider } from "./puerto.ts";

export class CommerceAuthError extends Error {
  constructor() {
    super("Clave de comercio inválida");
    this.name = "CommerceAuthError";
  }
}

export type SimulatedCommerce = CommerceProvider & { leadCount(): number };

function sameSecret(a: string, b: string): boolean {
  const da = createHash("sha256").update(a).digest();
  const db = createHash("sha256").update(b).digest();
  return timingSafeEqual(da, db);
}

export function createSimulatedCommerce(options: { data: ValidCatalog; apiKey: string; expectedApiKey: string; env: string }): SimulatedCommerce {
  if (options.env === "production") throw new Error("El comercio simulado no se usa en producción");
  if (!sameSecret(options.apiKey, options.expectedApiKey)) throw new CommerceAuthError();
  const { data } = options;
  let leads = 0;
  return {
    catalog: async () => data,
    quote: async (items: CartItems) => quoteCart(data, items),
    // No guarda nada: solo cuenta, para que las pruebas vean a qué comercio llegó el mensaje.
    createLead: async () => {
      leads += 1;
    },
    leadCount: () => leads,
  };
}
