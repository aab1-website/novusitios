import "server-only";
import type { TenantOrderState } from "@novusitios/comercio/servicio";

// Pedidos de prueba en memoria, separados por comercio. El bloque 5 cambia solo esta función.

// En `globalThis`: los manejadores de ruta pueden cargar este módulo más de una vez en el mismo proceso.
const KEY = Symbol.for("novusitios.pedidos.v1");

export function stateFor(tenantId: string): TenantOrderState {
  const scope = globalThis as unknown as Record<symbol, Map<string, TenantOrderState> | undefined>;
  const tenants = (scope[KEY] ??= new Map());
  let state = tenants.get(tenantId);
  if (state === undefined) {
    state = { orders: new Map(), idempotency: new Map() };
    tenants.set(tenantId, state);
  }
  return state;
}
