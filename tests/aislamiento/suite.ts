// Comprueba que cada comercio de prueba recibe solo sus propios datos. Las pruebas mutantes reutilizan esta comprobación.
import { demoSiteA, demoSiteB, fakeMediaRef } from "@novusitios/esquema/fixtures";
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
export type Leak = { area: string; tenant: string; detail: string };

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
      return `error: ${(error as Error).message}`;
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
  if (other !== undefined) leaks.push({ area: "ruta interna: colisión", tenant: ctx.tenantId, detail: `misma ruta que ${other}` });
  if (back?.tenantId !== ctx.tenantId) leaks.push({ area: "ruta interna: comercio", tenant: ctx.tenantId, detail: String(back?.tenantId) });
  return leaks;
}

export async function checkIsolation(repo: Repo): Promise<Leak[]> {
  const leaks: Leak[] = [];
  const routes = new Map<string, string>();
  for (const [tenant, expected] of Object.entries(EXPECTED)) {
    const ctx = await repo.resolveTenantByHost(`${tenant}.example`, "staging");
    if (ctx === null || ctx.tenantId !== tenant) {
      leaks.push({ area: "resolución", tenant, detail: String(ctx?.tenantId) });
      continue;
    }
    // `contextFromInternalRoute` toma el ambiente del proceso: el mismo que el de la resolución.
    process.env.APP_ENV = "staging";
    leaks.push(...(await checkInternalRoute(repo, ctx, routes)));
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
      if (JSON.stringify(actual[area]) !== JSON.stringify(value)) leaks.push({ area, tenant, detail: JSON.stringify(actual[area]) });
    }
  }
  return leaks;
}
