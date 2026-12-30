// Pedidos de prueba de un comercio. El almacén (a través del comercio), el reloj y el azar entran como dependencias; el
// comercio y los montos los fija el servidor.

import { createHmac, timingSafeEqual } from "node:crypto";
import { canonicalJson } from "@novusitios/esquema";
import { sha256Hex } from "@novusitios/esquema/hash";
import type { CreatedOrder } from "./almacen-pedidos.ts";
import type { Quote } from "./cotizacion.ts";
import { ExpiredPaymentError, type QrPaymentProvider } from "./pagos-simulado.ts";
import { OrderError, OrderStateError, toPublicOrder, type Order, type PlaceOrderRequest, type PublicOrder } from "./pedido.ts";
import type { CommerceProvider } from "./puerto.ts";

export { OrderError };

export type { TenantOrderState } from "./almacen-pedidos.ts";

export type PlacedOrder = { order: PublicOrder; token: string };

export type CheckoutDeps = {
  commerce: CommerceProvider;
  payments: QrPaymentProvider;
  tenantId: string;
  clock: () => number;
  random: (n: number) => Buffer;
};

const QR_MINUTES = 15;
const REF_ATTEMPTS = 3;
/** Alfabeto de Crockford en minúsculas: 32 símbolos, así cada byte aleatorio se reparte sin sesgo. */
const CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz";

const notFound = () => new OrderError("Pedido no encontrado", 404);
const expired = () => new OrderError("El código de pago venció.", 409);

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

/** Por qué una cotización no se puede pedir; `null` si se puede. */
function quoteRejection(quote: Quote): OrderError | null {
  if (quote.issues.length > 0) return new OrderError("Hay productos del carrito que requieren atención", 409, quote.issues);
  if (quote.lines.length === 0) return new OrderError("El carrito está vacío", 422);
  if (!Number.isSafeInteger(quote.totalCents) || quote.totalCents <= 0) return new OrderError("El total del pedido no es cobrable", 422);
  return null;
}

/**
 * Crea un pedido. El almacén decide, en un solo paso, si es nuevo o si la clave ya tiene el suyo: con la misma clave gana uno
 * y los demás reciben ese resultado. Si la cotización ya no se puede pedir (un producto agotado o retirado), antes de
 * rechazar se consulta la clave: un reintento recibe el pedido que ya se creó.
 */
export async function placeOrder(d: CheckoutDeps, input: PlaceOrderRequest, idempotencyKey: string): Promise<{ placed: PlacedOrder; replayed: boolean }> {
  const now = d.clock();
  const keyHash = sha256Hex(idempotencyKey);
  const fingerprint = sha256Hex(canonicalJson({ items: input.items, customer: input.customer }));
  const answer = (created: CreatedOrder) => ({ placed: { order: toPublicOrder(created.order), token: tokenFor(idempotencyKey, created.nonce) }, replayed: created.replayed });
  // Los precios salen siempre del catálogo del comercio, en este momento.
  const quote = await d.commerce.quote(input.items);
  const rejection = quoteRejection(quote);
  if (rejection !== null) {
    const prior = await d.commerce.replayOrder(keyHash, fingerprint, now);
    if (prior !== null) return answer(prior);
    throw rejection;
  }
  const ref = await newRef(d);
  const nonce = d.random(32);
  const qr = d.payments.createQr({ orderRef: ref, amountCents: quote.totalCents, expiresInMinutes: QR_MINUTES });
  const created = await d.commerce.createOrder({
    ref,
    quote,
    customer: input.customer,
    accessTokenHash: sha256Hex(tokenFor(idempotencyKey, nonce)),
    payment: { transactionId: qr.transactionId, amountCents: quote.totalCents, expiresAt: qr.expiresAt, paidAt: null, simulated: true },
    idempotency: { keyHash, fingerprint, nonce, now },
  });
  return answer(created);
}

function tokenMatches(expectedHash: string, token: string): boolean {
  const expected = Buffer.from(expectedHash, "utf8");
  const actual = Buffer.from(sha256Hex(token), "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Pedido de este comercio al que el token da acceso, con el vencimiento ya aplicado. */
async function authorized(d: CheckoutDeps, ref: string, token: string): Promise<Order> {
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
