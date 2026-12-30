import "server-only";
import { createMemoryOrderStore } from "@novusitios/comercio/almacen-pedidos";
import type { OrderStore } from "@novusitios/comercio";
import { stateFor } from "./pedidos-memoria";

/** El almacén de pedidos de prueba del comercio. */
export function orderStoreFor(tenantId: string): OrderStore {
  return createMemoryOrderStore(tenantId, stateFor(tenantId));
}
