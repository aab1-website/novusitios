// Dónde se guardan los pedidos de prueba de un comercio: el puerto y su implementación en memoria. La de Firestore está en
// `@novusitios/almacen`. Ambas guardan el hash de la clave de idempotencia y el del token de acceso, nunca sus valores.

import { OrderError, OrderStateError, type Order } from "./pedido.ts";

export const MAX_ORDERS = 200;
export const ORDER_TTL_MS = 24 * 60 * 60_000;
export const IDEMPOTENCY_TTL_MS = 10 * 60_000;

/** Lo necesario para que un pedido se cree una sola vez por clave de idempotencia. */
export type NewOrder = { keyHash: string; fingerprint: string; order: Order; nonce: Buffer; now: number };

/** El pedido tal como se creó (también si ya se pagó) y el valor con el que se calculó su token. */
export type CreatedOrder = { order: Order; nonce: Buffer; replayed: boolean };

/** Pedidos de **un** comercio, fijado al construir la implementación. */
export type OrderStore = {
  /** Atómico. Con una clave vigente devuelve su pedido; si el cuerpo es otro, `OrderError` 409; sin lugar, 429. */
  create(input: NewOrder): Promise<CreatedOrder>;
  /** El pedido de una clave vigente, sin crear nada; `null` si no la hay. Con otro cuerpo, `OrderError` 409. */
  replay(keyHash: string, fingerprint: string, now: number): Promise<CreatedOrder | null>;
  /** `null` si no existe, venció o es de otro comercio. */
  get(ref: string): Promise<Order | null>;
  /** Solo un pedido pendiente admite cambios (`OrderStateError`); si ya no existe, `OrderError` 404. */
  save(order: Order): Promise<void>;
};

/** Se pidió guardar en el almacén de un comercio un pedido de otro: es un fallo interno, nunca una respuesta al visitante. */
export class ForeignOrderError extends Error {
  constructor() {
    super("El pedido no es de este comercio");
    this.name = "ForeignOrderError";
  }
}

export const keyReused = () => new OrderError("La clave de idempotencia ya se usó con otro pedido", 409);
export const tooManyOrders = () => new OrderError("Hay demasiados pedidos de prueba. Intente más tarde.", 429);

/** Un pedido nace pendiente y solo cambian su estado y la fecha de pago: así se recupera la respuesta original. */
export function asCreated(order: Order): Order {
  return { ...order, status: "pending_payment", payment: { ...order.payment, paidAt: null } };
}

export type TenantOrderState = {
  orders: Map<string, Order>;
  /** Por hash de la clave de idempotencia. */
  idempotency: Map<string, { fingerprint: string; createdAt: number; ref: string; nonce: Buffer }>;
};

/**
 * En memoria. Lo vencido se borra al crear y al leer: sin tráfico del comercio sigue en memoria, así que los plazos no son un
 * máximo de permanencia garantizado (sí de servicio).
 */
export function createMemoryOrderStore(tenantId: string, state: TenantOrderState = { orders: new Map(), idempotency: new Map() }, clock: () => number = Date.now): OrderStore {
  const { orders, idempotency } = state;
  const purge = (now: number) => {
    for (const [key, entry] of idempotency) if (now - entry.createdAt >= IDEMPOTENCY_TTL_MS) idempotency.delete(key);
    for (const [ref, order] of orders) if (now - Date.parse(order.createdAt) >= ORDER_TTL_MS) orders.delete(ref);
  };
  const replayed = (keyHash: string, fingerprint: string): CreatedOrder | null => {
    const prior = idempotency.get(keyHash);
    const previous = prior === undefined ? undefined : orders.get(prior.ref);
    if (prior === undefined || previous === undefined) return null;
    if (prior.fingerprint !== fingerprint) throw keyReused();
    return { order: asCreated(structuredClone(previous)), nonce: prior.nonce, replayed: true };
  };
  // Se guardan y se entregan copias: nadie cambia un pedido guardado sin pasar por `save`.
  return {
    // Sin esperas en el cuerpo: dos peticiones con la misma clave no pueden cruzarse.
    create: async ({ keyHash, fingerprint, order, nonce, now }) => {
      if (order.tenantId !== tenantId) throw new ForeignOrderError();
      purge(now);
      const prior = replayed(keyHash, fingerprint);
      if (prior !== null) return prior;
      // Se rechaza en vez de desalojar: nadie puede hacer desaparecer el pedido de otro creando muchos.
      if (orders.size >= MAX_ORDERS) throw tooManyOrders();
      if (orders.has(order.ref)) throw new Error("La referencia del pedido ya existe");
      orders.set(order.ref, structuredClone(order));
      idempotency.set(keyHash, { fingerprint, createdAt: now, ref: order.ref, nonce });
      return { order: structuredClone(order), nonce, replayed: false };
    },
    replay: async (keyHash, fingerprint, now) => {
      purge(now);
      return replayed(keyHash, fingerprint);
    },
    get: async (ref) => {
      purge(clock());
      const order = orders.get(ref);
      return order === undefined || order.tenantId !== tenantId ? null : structuredClone(order);
    },
    save: async (order) => {
      const current = orders.get(order.ref);
      // Vencido y borrado entre la lectura y la escritura: ya no existe, no es un fallo interno.
      if (current === undefined && order.tenantId === tenantId) throw new OrderError("Pedido no encontrado", 404);
      if (order.tenantId !== tenantId || current?.tenantId !== tenantId) throw new ForeignOrderError();
      // Sin esperas entre la comprobación y la escritura: un pedido pagado o vencido no vuelve atrás.
      if (current.status !== "pending_payment") throw new OrderStateError();
      orders.set(order.ref, structuredClone(order));
    },
  };
}
