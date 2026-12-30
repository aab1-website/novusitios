// Pedidos de prueba compartidos entre instancias, en `pedidos/{tenantId}/items/{ref}` y `pedidos/{tenantId}/claves/{hash}` de
// `plataforma-estado`. Sin borrado: `expiraEn` alimenta el vencimiento automático de Firestore, que puede tardar, así que la
// vigencia se comprueba siempre al leer.
import { Timestamp, type DocumentReference, type DocumentSnapshot, type Firestore } from "@google-cloud/firestore";
import {
  asCreated,
  ForeignOrderError,
  IDEMPOTENCY_TTL_MS,
  keyReused,
  MAX_ORDERS,
  ORDER_REF_REGEX,
  ORDER_TTL_MS,
  type CreatedOrder,
  OrderError,
  OrderStateError,
  tooManyOrders,
  type Order,
  type OrderStore,
} from "@novusitios/comercio";
import { TENANT_ID_REGEX } from "@novusitios/esquema";
import { OrderDoc } from "./modelo.ts";

export const ORDERS_COLLECTION = "pedidos";
/** Pocos intentos: una petición que no logra escribir responde con error y el visitante la repite con su misma clave. */
const TRANSACTION = { maxAttempts: 3 };

/** Por qué un documento guardado no se sirve. */
export type DiscardedOrder = "comercio" | "documento";

export type OrderStoreOptions = {
  clock?: () => number;
  /** Avisa de un documento que se trata como inexistente; el paquete no registra nada por su cuenta. */
  onDiscard?: (causa: DiscardedOrder) => void;
};

/** El comercio forma parte de la ruta y lo fija quien construye el almacén, en el servidor. */
export function createFirestoreOrderStore(db: Firestore, tenantId: string, { clock = Date.now, onDiscard }: OrderStoreOptions = {}): OrderStore {
  if (!TENANT_ID_REGEX.test(tenantId)) throw new Error("Identificador de comercio inválido");
  const root = db.collection(ORDERS_COLLECTION).doc(tenantId);
  const items = root.collection("items");
  const keys = root.collection("claves");

  /** El pedido guardado, o `null` si no existe, venció o el documento no es válido. */
  const read = (snapshot: DocumentSnapshot, now: number): Order | null => {
    const data = snapshot.data();
    if (data === undefined) return null;
    const parsed = OrderDoc.safeParse(data);
    if (!parsed.success) {
      onDiscard?.("documento");
      return null;
    }
    const { expiraEn, ...order } = parsed.data;
    if (order.tenantId !== tenantId) {
      onDiscard?.("comercio");
      return null;
    }
    return expiraEn.toMillis() <= now ? null : order;
  };

  const keyOf = (snapshot: DocumentSnapshot, now: number) => {
    const key = snapshot.data() as { fingerprint: string; ref: string; nonce: Buffer; expiraEn: Timestamp } | undefined;
    return key !== undefined && key.expiraEn.toMillis() > now ? key : null;
  };
  /** El pedido de la clave vigente; `get` es la lectura de la transacción o la directa. */
  const replayed = async (get: (ref: DocumentReference) => Promise<DocumentSnapshot>, keyHash: string, fingerprint: string, now: number): Promise<CreatedOrder | null> => {
    const key = keyOf(await get(keys.doc(keyHash)), now);
    if (key === null) return null;
    const previous = read(await get(items.doc(key.ref)), now);
    if (previous === null) return null;
    if (key.fingerprint !== fingerprint) throw keyReused();
    return { order: asCreated(previous), nonce: key.nonce, replayed: true };
  };

  return {
    create: async ({ keyHash, fingerprint, order, nonce, now }) => {
      if (order.tenantId !== tenantId) throw new ForeignOrderError();
      // Conteo previo y fuera de la transacción: bajo concurrencia es aproximado, suficiente para pedidos de prueba.
      const full = (await items.where("expiraEn", ">", Timestamp.fromMillis(now)).count().get()).data().count >= MAX_ORDERS;
      const keyRef = keys.doc(keyHash);
      return db.runTransaction(async (transaction) => {
        const prior = await replayed((ref) => transaction.get(ref), keyHash, fingerprint, now);
        if (prior !== null) return prior;
        if (full) throw tooManyOrders();
        transaction.create(items.doc(order.ref), { ...order, expiraEn: Timestamp.fromMillis(Date.parse(order.createdAt) + ORDER_TTL_MS) });
        // `set` y no `create`: el documento de una clave vencida puede seguir ahí.
        transaction.set(keyRef, { fingerprint, ref: order.ref, nonce, expiraEn: Timestamp.fromMillis(now + IDEMPOTENCY_TTL_MS) });
        return { order, nonce, replayed: false };
      }, TRANSACTION);
    },
    replay: (keyHash, fingerprint, now) => replayed((ref) => ref.get(), keyHash, fingerprint, now),
    get: async (ref) => {
      // La referencia llega de la dirección: con otra forma no nombra ningún documento.
      if (!ORDER_REF_REGEX.test(ref)) return null;
      return read(await items.doc(ref).get(), clock());
    },
    save: async (order) => {
      if (order.tenantId !== tenantId) throw new ForeignOrderError();
      if (!ORDER_REF_REGEX.test(order.ref)) throw new OrderError("Pedido no encontrado", 404);
      const ref = items.doc(order.ref);
      await db.runTransaction(async (transaction) => {
        const current = read(await transaction.get(ref), clock());
        if (current === null) throw new OrderError("Pedido no encontrado", 404);
        // Un pedido pagado o vencido no vuelve atrás.
        if (current.status !== "pending_payment") throw new OrderStateError();
        // Solo cambian el estado y el pago.
        transaction.update(ref, { status: order.status, payment: order.payment });
      }, TRANSACTION);
    },
  };
}
