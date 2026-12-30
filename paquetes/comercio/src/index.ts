// Punto de entrada puro: sin Next, sin el simulado ni los datos de prueba (van en sus propias exportaciones).

export * from "./candado.ts";
export * from "./catalogo.ts";
export * from "./cotizacion.ts";
export * from "./pedido.ts";
export * from "./puerto.ts";
export * from "./contacto.ts";
// La implementación en memoria va en su propia exportación.
export {
  asCreated,
  ForeignOrderError,
  IDEMPOTENCY_TTL_MS,
  keyReused,
  MAX_ORDERS,
  ORDER_TTL_MS,
  tooManyOrders,
  type CreatedOrder,
  type NewOrder,
  type OrderStore,
} from "./almacen-pedidos.ts";
