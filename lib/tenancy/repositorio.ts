import "server-only";
import { randomBytes } from "node:crypto";
import { createSimulatedPayments } from "@novusitios/comercio/pagos-simulado";
import { placeOrder, readOrder, simulatePayment, type CheckoutDeps, type PlacedOrder } from "@novusitios/comercio/servicio";
import { createSimulatedCommerce, type SimulatedCommerce } from "@novusitios/comercio/simulado";
import { simulatedPaymentsAllowed, type CommerceProduct, type PlaceOrderRequest, type PublicOrder } from "@novusitios/comercio";
import type { Site, TenantConfig } from "@novusitios/esquema";
import { formatBobCents, type CatalogProduct, type CatalogReader, type MediaResolver, type RenderContext } from "@novusitios/render";
import { getStore, type TenantStore } from "./almacen";
import type { TenantContext } from "./contexto";
import { stateFor } from "./pedidos-memoria";
import { SECRET_NAMES, secretName, type SecretName } from "./secretos";

// La única puerta a los datos: toda función recibe el contexto del comercio, nunca un identificador suelto.

/** Un contexto sin datos es un error: nunca se responde con los de otro comercio. */
function required<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(`El comercio no tiene ${what}`);
  return value;
}

/** Congela el objeto y todo lo que contiene. */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** El sitio es el objeto compartido del proceso: se entrega congelado para que ninguna petición lo altere para las demás. */
export async function getSite(ctx: TenantContext): Promise<Site> {
  return deepFreeze(required((await getStore(ctx.env)).site(ctx.tenantId), "sitio").site);
}

export async function getTenantConfig(ctx: TenantContext): Promise<TenantConfig> {
  return required((await getStore(ctx.env)).byId(ctx.tenantId), "configuración");
}

export async function getSecret(ctx: TenantContext, name: SecretName): Promise<string> {
  if (!SECRET_NAMES.includes(name)) throw new Error("Secreto fuera de la lista admitida");
  return required((await getStore(ctx.env)).secret(secretName(ctx.tenantId, name)), "el secreto pedido");
}

/** Una instancia por comercio y por almacén: lo que el comercio recibe se conserva entre peticiones. */
const commerces = new WeakMap<TenantStore, Map<string, SimulatedCommerce>>();

export async function getCommerce(ctx: TenantContext): Promise<SimulatedCommerce> {
  const store = await getStore(ctx.env);
  let byTenant = commerces.get(store);
  if (byTenant === undefined) commerces.set(store, (byTenant = new Map()));
  let commerce = byTenant.get(ctx.tenantId);
  if (commerce === undefined) {
    const { catalog, expectedApiKey } = required(store.commerceData(ctx.tenantId), "datos de venta");
    const apiKey = await getSecret(ctx, "commerce-api-key");
    // Otra petición pudo crearla mientras se leía el secreto: se conserva la primera.
    commerce = byTenant.get(ctx.tenantId) ?? createSimulatedCommerce({ data: catalog, apiKey, expectedApiKey, env: ctx.env, tenantId: ctx.tenantId, orders: stateFor(ctx.tenantId) });
    byTenant.set(ctx.tenantId, commerce);
  }
  return commerce;
}

function toCatalogProduct({ priceCents, ...product }: CommerceProduct): CatalogProduct {
  return { ...product, priceLabel: formatBobCents(priceCents) };
}

export async function getCatalogReader(ctx: TenantContext): Promise<CatalogReader> {
  // Las categorías y los productos se entregan por referencia: se congelan, como el sitio.
  const { categories, products } = deepFreeze(await (await getCommerce(ctx)).catalog());
  const listed = deepFreeze(products.map(toCatalogProduct));
  return Object.freeze({
    rootCategories: async () => categories.filter((c) => c.parentSlug === null),
    childCategories: async (slug: string) => categories.filter((c) => c.parentSlug === slug),
    allProducts: async () => [...listed],
    categoryBySlug: async (slug: string) => categories.find((c) => c.slug === slug) ?? null,
    productsByCategory: async (slug: string) => listed.filter((p) => p.categorySlugs.includes(slug)),
    productBySlug: async (slug: string) => listed.find((p) => p.slug === slug) ?? null,
    productsBySkus: async (skus: readonly string[]) => listed.filter((p) => skus.includes(p.sku)),
    search: async (q: string) => {
      const needle = q.toLowerCase();
      return listed.filter((p) => p.name.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle));
    },
  });
}

/** Resuelve solo las referencias del registro de medios del propio comercio. */
export async function getMediaResolver(ctx: TenantContext): Promise<MediaResolver> {
  const media = (await getStore(ctx.env)).media(ctx.tenantId);
  return Object.freeze({
    resolve: (ref) => {
      const entry = media.get(ref);
      // PLAN: `/medios/<ref>` es provisional hasta el bloque 5, que define la dirección real de los archivos; hoy el
      // registro de datos está vacío y ninguna referencia llega a esta línea.
      return entry === undefined ? null : { src: `/medios/${ref}`, ...entry };
    },
  } satisfies MediaResolver);
}

/**
 * Capacidades del comercio que se entregan al render (el carrito usa `shopActions`; el formulario de contacto, `contactForm`;
 * `testPayments` habilita el pedido y el pago de prueba) y que la API de contacto vuelve a comprobar.
 */
export async function getRenderFeatures(ctx: TenantContext): Promise<NonNullable<RenderContext["features"]>> {
  const { commerce } = await getTenantConfig(ctx);
  return { contactForm: commerce.leads, shopActions: true, testPayments: testPaymentsEnabled(ctx) };
}

/** El contexto y el proceso tienen que admitirlo: ninguno de los dos basta por sí solo. */
function testPaymentsEnabled(ctx: TenantContext): boolean {
  return simulatedPaymentsAllowed(ctx.env) && simulatedPaymentsAllowed(process.env.APP_ENV);
}

export type CheckoutService = {
  place(input: PlaceOrderRequest, idempotencyKey: string): Promise<{ placed: PlacedOrder; replayed: boolean }>;
  read(ref: string, token: string): Promise<PublicOrder>;
  pay(ref: string, token: string): Promise<PublicOrder>;
};

/** Pedidos de prueba del comercio del contexto. Lanza fuera de los ambientes de prueba. */
export function getCheckout(ctx: TenantContext): CheckoutService {
  if (!testPaymentsEnabled(ctx)) throw new Error("El pago simulado no está habilitado en este ambiente");
  const deps = async (): Promise<CheckoutDeps> => ({
    commerce: await getCommerce(ctx),
    payments: createSimulatedPayments({ env: ctx.env }),
    state: stateFor(ctx.tenantId),
    tenantId: ctx.tenantId,
    clock: Date.now,
    random: randomBytes,
  });
  return Object.freeze({
    place: async (input, idempotencyKey) => placeOrder(await deps(), input, idempotencyKey),
    read: async (ref, token) => readOrder(await deps(), ref, token),
    pay: async (ref, token) => simulatePayment(await deps(), ref, token),
  } satisfies CheckoutService);
}
