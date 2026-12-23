// Pedidos de prueba de un comercio. El estado, el reloj y el azar entran como dependencias; el comercio y los montos los fija
// el servidor.

import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalJson } from "@novusitios/esquema";
import { sha256Hex } from "@novusitios/esquema/hash";
import { ExpiredPaymentError, type QrPaymentProvider } from "./pagos-simulado.ts";
import { OrderError, OrderStateError, toPublicOrder, type Order, type PlaceOrderRequest, type PublicOrder } from "./pedido.ts";
import type { CommerceProvider } from "./puerto.ts";

export { OrderError };

export type PlacedOrder = { order: PublicOrder; token: string };

/** Lo que se conserva de un pedido creado para repetir su respuesta: nunca el token ni nada que baste para calcularlo. */
type CreatedOrder = { order: PublicOrder; nonce: Buffer };

/** Estado de pedidos de **un** comercio. */
export type TenantOrderState = {
  orders: Map<string, Order>;
  /** Por hash de la clave de idempotencia. */
  idempotency: Map<string, { fingerprint: string; createdAt: number; result: Promise<CreatedOrder> }>;
};

export type CheckoutDeps = {
  commerce: CommerceProvider;
  payments: QrPaymentProvider;
  state: TenantOrderState;
  tenantId: string;
  clock: () => number;
  random: (n: number) => Buffer;
};

export const MAX_ORDERS = 200;
export const MAX_IDEMPOTENCY_KEYS = 500;
const ORDER_TTL_MS = 24 * 60 * 60_000;
const IDEMPOTENCY_TTL_MS = 10 * 60_000;
const QR_MINUTES = 15;
const REF_ATTEMPTS = 3;
/** Alfabeto de Crockford en minúsculas: 32 símbolos, así cada byte aleatorio se reparte sin sesgo. */
const CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz";

const notFound = () => new OrderError("Pedido no encontrado", 404);
const expired = () => new OrderError("El código de pago venció.", 409);

/** Quita los más antiguos hasta que quede lugar para uno más. El mapa conserva el orden de inserción. */
function makeRoom(map: Map<string, unknown>, max: number): void {
  for (const key of map.keys()) {
    if (map.size < max) break;
    map.delete(key);
  }
}

/**
 * Borra las claves de más de 10 minutos y los pedidos de más de 24 horas. Se ejecuta al crear y al leer: sin tráfico del
 * comercio, lo vencido sigue en memoria, así que esos plazos no son un máximo de permanencia garantizado (sí de servicio).
 */
function purgeExpired(state: TenantOrderState, now: number): void {
  for (const [key, entry] of state.idempotency) if (now - entry.createdAt >= IDEMPOTENCY_TTL_MS) state.idempotency.delete(key);
  for (const [ref, order] of state.orders) if (now - Date.parse(order.createdAt) >= ORDER_TTL_MS) state.orders.delete(ref);
}

/**
 * Token de acceso de un pedido: HMAC de un valor aleatorio del servidor, con la clave de idempotencia del cliente. Permite
 * repetir la respuesta sin guardar el token: el servidor tiene el valor aleatorio y solo el hash de la clave; quien conozca la
 * clave no tiene el valor aleatorio.
 */
function tokenFor(idempotencyKey: string, nonce: Buffer): string {
  return createHmac("sha256", idempotencyKey).update(nonce).digest("base64url");
}

async function newRef(d: CheckoutDeps): Promise<string> {
  for (let attempt = 0; attempt < REF_ATTEMPTS; attempt++) {
    const ref = `ped-${[...d.random(12)].map((byte) => CROCKFORD[byte % CROCKFORD.length]).join("")}`;
    if ((await d.commerce.getOrder(ref)) === null) return ref;
  }
  throw new Error("No se pudo generar una referencia de pedido libre");
}

async function createOrder(d: CheckoutDeps, input: PlaceOrderRequest, idempotencyKey: string): Promise<CreatedOrder> {
  // Los precios salen siempre del catálogo del comercio, en este momento.
  const quote = await d.commerce.quote(input.items);
  if (quote.issues.length > 0) throw new OrderError("Hay productos del carrito que requieren atención", 409, quote.issues);
  if (quote.lines.length === 0) throw new OrderError("El carrito está vacío", 422);
  if (!Number.isSafeInteger(quote.totalCents) || quote.totalCents <= 0) throw new OrderError("El total del pedido no es cobrable", 422);
  const ref = await newRef(d);
  const nonce = d.random(32);
  const qr = d.payments.createQr({ orderRef: ref, amountCents: quote.totalCents, expiresInMinutes: QR_MINUTES });
  makeRoom(d.state.orders, MAX_ORDERS);
  const order = await d.commerce.createOrder({
    ref,
    quote,
    customer: input.customer,
    accessTokenHash: sha256Hex(tokenFor(idempotencyKey, nonce)),
    payment: { transactionId: qr.transactionId, amountCents: quote.totalCents, expiresAt: qr.expiresAt, paidAt: null, simulated: true },
  });
  return { order: toPublicOrder(order), nonce };
}

/**
 * Crea un pedido. La clave de idempotencia se reserva **antes de cualquier espera**: una petición concurrente con la misma
 * clave espera la misma promesa. Si la creación falla, la clave queda libre.
 */
export function placeOrder(d: CheckoutDeps, input: PlaceOrderRequest, idempotencyKey: string): Promise<{ placed: PlacedOrder; replayed: boolean }> {
  const now = d.clock();
  const fingerprint = sha256Hex(canonicalJson({ items: input.items, customer: input.customer }));
  const keys = d.state.idempotency;
  const keyHash = sha256Hex(idempotencyKey);
  const answer = (result: Promise<CreatedOrder>, replayed: boolean) => result.then(({ order, nonce }) => ({ placed: { order, token: tokenFor(idempotencyKey, nonce) }, replayed }));
  purgeExpired(d.state, now);
  const prior = keys.get(keyHash);
  if (prior !== undefined) {
    if (prior.fingerprint !== fingerprint) return Promise.reject(new OrderError("La clave de idempotencia ya se usó con otro pedido", 409));
    return answer(prior.result, true);
  }
  const result = createOrder(d, input, idempotencyKey);
  const entry = { fingerprint, createdAt: now, result };
  makeRoom(keys, MAX_IDEMPOTENCY_KEYS);
  keys.set(keyHash, entry);
  result.catch(() => {
    if (keys.get(keyHash) === entry) keys.delete(keyHash);
  });
  return answer(result, false);
}

function tokenMatches(expectedHash: string, token: string): boolean {
  const expected = Buffer.from(expectedHash, "utf8");
  const actual = Buffer.from(sha256Hex(token), "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Pedido de este comercio al que el token da acceso, con el vencimiento ya aplicado. */
async function authorized(d: CheckoutDeps, ref: string, token: string): Promise<Order> {
  purgeExpired(d.state, d.clock());
  const order = await d.commerce.getOrder(ref);
  // El mismo error si no existe, si es de otro comercio o si el token no es el suyo.
  if (order === null || order.tenantId !== d.tenantId || !tokenMatches(order.accessTokenHash, token)) throw notFound();
  if (order.status !== "pending_payment" || d.clock() <= Date.parse(order.payment.expiresAt)) return order;
  const late: Order = { ...order, status: "expired" };
  try {
    await d.commerce.saveOrder(late);
  } catch (error) {
    if (!(error instanceof OrderStateError)) throw error;
    // Otra petición lo cambió mientras tanto (por ejemplo, lo pagó): vale lo guardado.
    return authorized(d, ref, token);
  }
  return late;
}

export async function readOrder(d: CheckoutDeps, ref: string, token: string): Promise<PublicOrder> {
  return toPublicOrder(await authorized(d, ref, token));
}

export async function simulatePayment(d: CheckoutDeps, ref: string, token: string): Promise<PublicOrder> {
  const order = await authorized(d, ref, token);
  let paid: Order;
  try {
    paid = d.payments.confirmSimulated(order, d.clock());
  } catch (error) {
    if (error instanceof ExpiredPaymentError) throw expired();
    throw error;
  }
  // Ya estaba pagado: no hay nada que guardar.
  if (paid === order) return toPublicOrder(order);
  try {
    await d.commerce.saveOrder(paid);
  } catch (error) {
    if (!(error instanceof OrderStateError)) throw error;
    const current = await authorized(d, ref, token);
    if (current.status !== "paid") throw expired();
    return toPublicOrder(current);
  }
  return toPublicOrder(paid);
}
