// Comprueba que cada comercio de prueba recibe solo sus propios datos. Las pruebas mutantes reutilizan esta comprobación.
import { demoSiteA, demoSiteB, fakeMediaRef } from "@novusitios/esquema/fixtures";
import { formatBobCents } from "@novusitios/render";
import type * as repository from "@/lib/tenancy/repositorio";
import type { TenantContext } from "@/lib/tenancy/contexto";
import type { contextFromInternalRoute, resolveTenantByHost } from "@/lib/tenancy/resolucion";
import type { currentSiteHash, internalPath } from "@/lib/tenancy/ruta-interna";

export type Repo = typeof repository & {
  resolveTenantByHost: typeof resolveTenantByHost;
  contextFromInternalRoute: typeof contextFromInternalRoute;
  currentSiteHash: typeof currentSiteHash;
  internalPath: typeof internalPath;
};
/** «error»: la lectura falló y no entregó datos; «fuga»: entregó un dato distinto del propio. */
export type Leak = { kind: "fuga" | "error"; area: string; tenant: string; detail: string };

class Failure {
  constructor(readonly message: string) {}
}

/** Misma referencia en los tres comercios, con otro texto en cada uno. */
export const SHARED_MEDIA = fakeMediaRef(9001);
/** Referencia que solo existe en el comercio A. */
export const ONLY_A_MEDIA = fakeMediaRef(9002);

export function testMedia(tenantId: string) {
  const entry = (alt: string) => ({ width: 10, height: 10, alt });
  const media = new Map([[SHARED_MEDIA, entry(`medio de ${tenantId}`)]]);
  if (tenantId === "demo-a") media.set(ONLY_A_MEDIA, entry("solo de demo-a"));
  return media;
}

const ORDER_CUSTOMER = { name: "Persona Ficticia", email: "persona@demo.example", phone: "70000000" };

type Placed = { tenant: string; ref: string; token: string };

/**
 * Pedidos: con la **misma** clave de idempotencia y el mismo tipo de cuerpo, cada comercio crea el suyo, con su precio; y
 * ninguno lee el de un comercio anterior aunque conozca la referencia y el token.
 */
async function checkOrders(repo: Repo, ctx: TenantContext, key: string, placedBefore: Placed[]): Promise<Leak[]> {
  const expected = EXPECTED[ctx.tenantId]!;
  const leak = (detail: string): Leak => ({ kind: "fuga", area: "pedidos", tenant: ctx.tenantId, detail });
  const leaks: Leak[] = [];
  const checkout = repo.getCheckout(ctx);
  const { placed, replayed } = await checkout.place({ items: [{ slug: expected.product, quantity: 1 }], customer: ORDER_CUSTOMER }, key);
  if (replayed) leaks.push(leak(`recibió el pedido ${placed.order.ref} de otra petición`));
  if (formatBobCents(placed.order.totalCents) !== expected.price) leaks.push(leak(`total ${placed.order.totalCents}`));
  await checkout.read(placed.order.ref, placed.token).catch((error: Error) => leaks.push({ kind: "error", area: "pedidos", tenant: ctx.tenantId, detail: error.message }));
  for (const other of placedBefore) {
    const read = await checkout.read(other.ref, other.token).then(
      () => true,
      () => false,
    );
    if (read) leaks.push(leak(`lee el pedido de ${other.tenant}`));
  }
  placedBefore.push({ tenant: ctx.tenantId, ref: placed.order.ref, token: placed.token });
  return leaks;
}

type Expected = {
  brand: string;
  pages: string[];
  categories: string[];
  product: string;
  price: string;
  secret: string;
  onlyA: string | null;
};

const EXPECTED: Record<string, Expected> = {
  "demo-a": { brand: "Demo Telares A", pages: demoSiteA.pages.map((p) => p.path), categories: ["chales", "mantas"], product: "chal-demo", price: "Bs 100,00", secret: "valor-ficticio-a", onlyA: "solo de demo-a" },
  "demo-b": { brand: "Demo Cerámica B", pages: demoSiteB.pages.map((p) => p.path), categories: ["tazas"], product: "jarra-demo", price: "Bs 123,45", secret: "valor-ficticio-b", onlyA: null },
  "demo-c": { brand: "Demo Telares A", pages: demoSiteA.pages.map((p) => p.path), categories: ["chales", "mantas"], product: "chal-demo", price: "Bs 200,00", secret: "valor-ficticio-c", onlyA: null },
};

async function readTenant(repo: Repo, ctx: TenantContext): Promise<Record<string, unknown>> {
  const read = async (get: () => Promise<unknown>): Promise<unknown> => {
    try {
      return await get();
    } catch (error) {
      return new Failure((error as Error).message);
    }
  };
  const expected = EXPECTED[ctx.tenantId]!;
  return {
    "contenido: marca": await read(async () => (await repo.getSite(ctx)).brand.name),
    "contenido: páginas": await read(async () => (await repo.getSite(ctx)).pages.map((p) => p.path)),
    "catálogo: categorías": await read(async () => (await (await repo.getCatalogReader(ctx)).rootCategories()).map((c) => c.slug)),
    "catálogo: precio": await read(async () => (await (await repo.getCatalogReader(ctx)).productBySlug(expected.product))?.priceLabel),
    "medios: referencia común": await read(async () => (await repo.getMediaResolver(ctx)).resolve(SHARED_MEDIA)?.alt),
    "medios: referencia de A": await read(async () => (await repo.getMediaResolver(ctx)).resolve(ONLY_A_MEDIA)?.alt ?? null),
    "secretos: clave": await read(() => repo.getSecret(ctx, "commerce-api-key")),
    "configuración: dominios": await read(async () => (await repo.getTenantConfig(ctx)).domains),
    "configuración: origen": await read(async () => (await repo.getTenantConfig(ctx)).canonicalOrigin),
    "configuración: contraste": await read(async () => (await repo.getTenantConfig(ctx)).acceptedContrastPairs),
  };
}

/**
 * La ruta interna de cada comercio es suya: distinta de las demás (aunque el hash del sitio coincida, como en A y C) y,
 * leída como la lee la aplicación, lleva de vuelta al mismo comercio.
 */
async function checkInternalRoute(repo: Repo, ctx: TenantContext, seen: Map<string, string>): Promise<Leak[]> {
  const route = repo.internalPath(ctx.tenantId, await repo.currentSiteHash(ctx), "/nosotros/");
  const [, , tenantId = "", hash = ""] = route.split("/");
  const back = await repo.contextFromInternalRoute(tenantId, hash);
  const other = seen.get(route);
  seen.set(route, ctx.tenantId);
  const leaks: Leak[] = [];
  if (other !== undefined) leaks.push({ kind: "fuga", area: "ruta interna: colisión", tenant: ctx.tenantId, detail: `misma ruta que ${other}` });
  if (back?.tenantId !== ctx.tenantId) leaks.push({ kind: "fuga", area: "ruta interna: comercio", tenant: ctx.tenantId, detail: String(back?.tenantId) });
  return leaks;
}

export async function checkIsolation(repo: Repo): Promise<Leak[]> {
  const leaks: Leak[] = [];
  const routes = new Map<string, string>();
  // Una clave nueva por comprobación: el estado de los pedidos dura lo que el proceso.
  const orderKey = crypto.randomUUID();
  const orders: Placed[] = [];
  for (const [tenant, expected] of Object.entries(EXPECTED)) {
    let ctx: TenantContext | null;
    try {
      ctx = await repo.resolveTenantByHost(`${tenant}.example`, "staging");
    } catch (error) {
      leaks.push({ kind: "error", area: "resolución", tenant, detail: (error as Error).message });
      continue;
    }
    if (ctx === null || ctx.tenantId !== tenant) {
      leaks.push({ kind: "fuga", area: "resolución", tenant, detail: String(ctx?.tenantId) });
      continue;
    }
    try {
      leaks.push(...(await checkInternalRoute(repo, ctx, routes)));
    } catch (error) {
      leaks.push({ kind: "error", area: "ruta interna", tenant, detail: (error as Error).message });
    }
    try {
      leaks.push(...(await checkOrders(repo, ctx, orderKey, orders)));
    } catch (error) {
      leaks.push({ kind: "error", area: "pedidos", tenant, detail: (error as Error).message });
    }
    const actual = await readTenant(repo, ctx);
    const wanted: Record<string, unknown> = {
      "contenido: marca": expected.brand,
      "contenido: páginas": expected.pages,
      "catálogo: categorías": expected.categories,
      "catálogo: precio": expected.price,
      "medios: referencia común": `medio de ${tenant}`,
      "medios: referencia de A": expected.onlyA,
      "secretos: clave": expected.secret,
      "configuración: dominios": [`${tenant}.example`],
      "configuración: origen": `https://${tenant}.example`,
      "configuración: contraste": [],
    };
    for (const [area, value] of Object.entries(wanted)) {
      const got = actual[area];
      if (got instanceof Failure) leaks.push({ kind: "error", area, tenant, detail: got.message });
      else if (JSON.stringify(got) !== JSON.stringify(value)) leaks.push({ kind: "fuga", area, tenant, detail: JSON.stringify(got) });
    }
  }
  return leaks;
}
