import type { MediaRef, Site, TenantConfig } from "@novusitios/esquema";
import type { ValidCatalog } from "@novusitios/comercio";
import type { RenderEnv } from "@novusitios/render";
import { createMemoryStore } from "./almacen-memoria";
import { testRecords } from "./datos-prueba";

export type StoredSite = { site: Site; hash: string };
export type CommerceData = { catalog: ValidCatalog; expectedApiKey: string };
export type MediaEntry = { width: number; height: number; alt: string };

/** Almacén de los datos de todos los comercios. El bloque 5 cambia solo su implementación. */
export type TenantStore = {
  byId(id: string): TenantConfig | null;
  byDomain(host: string): TenantConfig | null;
  site(id: string): StoredSite | null;
  commerceData(id: string): CommerceData | null;
  media(id: string): ReadonlyMap<MediaRef, MediaEntry>;
  secret(fullName: string): string | null;
};

const stores = new Map<RenderEnv, Promise<TenantStore>>();

async function createStore(env: RenderEnv): Promise<TenantStore> {
  // En producción todavía no hay datos (llegan con el bloque 5): el almacén está vacío y ningún host resuelve.
  return createMemoryStore(env === "production" ? [] : await testRecords(env), env);
}

/** Almacén del proceso, creado una sola vez por ambiente; un fallo no se conserva. */
export function getStore(env: RenderEnv): Promise<TenantStore> {
  let store = stores.get(env);
  if (store === undefined) {
    store = createStore(env);
    stores.set(env, store);
    store.catch(() => stores.delete(env));
  }
  return store;
}
