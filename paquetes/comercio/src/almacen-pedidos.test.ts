import { beforeEach } from "vitest";
import { createMemoryOrderStore, type TenantOrderState } from "./almacen-pedidos.ts";
import { newOrder, orderStoreContract } from "./almacen-pedidos.contrato.ts";

const states = new Map<string, TenantOrderState>();
beforeEach(() => states.clear());

function stateOf(tenantId: string): TenantOrderState {
  let state = states.get(tenantId);
  if (state === undefined) states.set(tenantId, (state = { orders: new Map(), idempotency: new Map() }));
  return state;
}

const open = (tenantId: string, clock: () => number) => createMemoryOrderStore(tenantId, stateOf(tenantId), clock);

orderStoreContract(open, async (tenantId, count) => {
  for (let i = 0; i < count; i++) {
    const { order } = newOrder(tenantId, 1000 + i);
    stateOf(tenantId).orders.set(order.ref, order);
  }
});
