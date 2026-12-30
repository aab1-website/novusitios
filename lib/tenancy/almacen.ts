import type { MediaRef, Site, TenantConfig } from "@novusitios/esquema";
import type { ValidCatalog } from "@novusitios/comercio";
import type { RenderEnv } from "@novusitios/render";
import { outsideRequest } from "../contexto-limpio";
import type { FirestoreSource } from "./almacen-firestore";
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
  /** Versión publicada del comercio (configuración, sitio, catálogo y medios); `null` si no existe. */
  version(id: string): string | null;
  /** El almacén donde ese comercio está en esa versión; `null` si no se conserva. */
  at(id: string, version: string): TenantStore | null;
};

export type StoreKind = "memoria" | "firestore";

/** Origen de los datos según `NOVUSITIOS_STORE`; sin valor, en memoria. Un valor desconocido es un error. */
export function storeKind(): StoreKind {
  const value = process.env.NOVUSITIOS_STORE;
  if (value === undefined || value === "" || value === "memoria") return "memoria";
  if (value === "firestore") return "firestore";
  throw new Error("NOVUSITIOS_STORE debe ser memoria o firestore");
}

export type GetStoreOptions = {
  /** Pide datos recién leídos. En memoria no tiene efecto: nada cambia durante la vida del proceso. */
  fresh?: boolean;
  /**
   * Lo que ya está en memoria, sin refrescar aunque haya vencido (si aún no hay nada, lee). Es lo que usa la página: una
   * lectura dentro del render dejaría la ruta sin caché.
   */
  cached?: boolean;
};

const stores = new Map<RenderEnv, Promise<TenantStore>>();

async function createStore(env: RenderEnv): Promise<TenantStore> {
  // En producción todavía no hay datos: el almacén está vacío y ningún host resuelve.
  return createMemoryStore(env === "production" ? [] : await testRecords(env), env);
}

function memoryStore(env: RenderEnv): Promise<TenantStore> {
  let store = stores.get(env);
  if (store === undefined) {
    store = createStore(env);
    stores.set(env, store);
    store.catch(() => stores.delete(env));
  }
  return store;
}

type Sources = Map<RenderEnv, Promise<FirestoreSource>>;
/** En `globalThis`, por si el `proxy` y la aplicación comparten proceso; nada depende de que lo hagan. */
const SOURCES = Symbol.for("novusitios.almacen.firestore");

function firestoreSource(env: RenderEnv): Promise<FirestoreSource> {
  const scope = globalThis as { [SOURCES]?: Sources };
  const sources = (scope[SOURCES] ??= new Map());
  let source = sources.get(env);
  if (source === undefined) {
    // El SDK solo se carga si el almacén es Firestore, y fuera del contexto de la petición que lo pide primero.
    source = outsideRequest(() => import("./almacen-firestore").then((module) => module.createEnvironmentSource(env)));
    sources.set(env, source);
    source.catch(() => sources.delete(env));
  }
  return source;
}

/** Antigüedad en segundos de lo que se sirve; `null` si el almacén no es Firestore o aún no tiene datos. */
export async function storeAgeSeconds(env: RenderEnv): Promise<number | null> {
  if (storeKind() === "memoria" || env === "production") return null;
  return (await firestoreSource(env)).ageSeconds();
}

/** Almacén del proceso. En memoria se crea una vez por ambiente (un fallo no se conserva); en Firestore se refresca solo. */
export const getStore: (env: RenderEnv, options?: GetStoreOptions) => Promise<TenantStore> = (env, options) => {
  let kind: StoreKind;
  try {
    kind = storeKind();
  } catch (error) {
    return Promise.reject(error);
  }
  // En producción el almacén sigue vacío, sea cual sea el origen pedido.
  if (kind === "memoria" || env === "production") return memoryStore(env);
  return firestoreSource(env).then((source) => source.current(options));
};
