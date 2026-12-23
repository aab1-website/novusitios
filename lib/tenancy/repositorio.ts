import "server-only";
import { createSimulatedCommerce, type SimulatedCommerce } from "@novusitios/comercio/simulado";
import type { CommerceProduct } from "@novusitios/comercio";
import type { Site, TenantConfig } from "@novusitios/esquema";
import { formatBobCents, type CatalogProduct, type CatalogReader, type MediaResolver, type RenderContext } from "@novusitios/render";
import { getStore } from "./almacen";
import type { TenantContext } from "./contexto";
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

export async function getCommerce(ctx: TenantContext): Promise<SimulatedCommerce> {
  const { catalog, expectedApiKey } = required((await getStore(ctx.env)).commerceData(ctx.tenantId), "datos de venta");
  return createSimulatedCommerce({ data: catalog, apiKey: await getSecret(ctx, "commerce-api-key"), expectedApiKey, env: ctx.env });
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
 * Capacidades del comercio que se entregan al render: el carrito usa `shopActions`; `contactForm` llega con el formulario
 * de contacto (PR H).
 */
export async function getRenderFeatures(ctx: TenantContext): Promise<NonNullable<RenderContext["features"]>> {
  const { commerce } = await getTenantConfig(ctx);
  return { contactForm: commerce.leads, shopActions: true };
}
