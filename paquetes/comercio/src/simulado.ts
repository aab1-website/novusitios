// Comercio simulado: catálogo en memoria, sin pedidos ni datos guardados. Prohibido en producción.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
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

// Compara dos claves sin filtrar por tiempo ni por largo: HMAC con una llave aleatoria del proceso
// iguala el largo antes de `timingSafeEqual`. No guarda ni deriva la clave.
const COMPARE_KEY = randomBytes(32);

function sameSecret(a: string, b: string): boolean {
  const da = createHmac("sha256", COMPARE_KEY).update(a).digest();
  const db = createHmac("sha256", COMPARE_KEY).update(b).digest();
  return timingSafeEqual(da, db);
}

// Falla cerrado: solo los ambientes nombrados admiten el comercio simulado.
const SIMULATED_ENVS: readonly string[] = ["local", "staging"];

export function createSimulatedCommerce(options: { data: ValidCatalog; apiKey: string; expectedApiKey: string; env: string }): SimulatedCommerce {
  if (!SIMULATED_ENVS.includes(options.env)) throw new Error("El comercio simulado no se usa en producción");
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
