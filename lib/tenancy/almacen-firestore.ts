// Almacén sobre Firestore. Lee los punteros y su contenido y los valida y arma con las funciones del almacén en memoria:
// hay una sola validación y un solo filtro por comercio. Importa el SDK: `almacen.ts` lo carga con `import()` solo si se usa.
import {
  ContentError,
  createClient,
  isContentDatabaseOf,
  mediaProblem,
  PointerDoc,
  PUBLICATION_DATABASE,
  readContent,
  readPointers,
  tooManyRecords,
  MAX_CONTENT_BYTES,
  type ContentKind,
  type Deps,
  type SnapshotDoc,
} from "@novusitios/almacen";
import { TENANT_ID_REGEX, type MediaRef } from "@novusitios/esquema";
import type { RenderEnv } from "@novusitios/render";
import { outsideRequest } from "../contexto-limpio";
import type { GetStoreOptions, MediaEntry, TenantStore } from "./almacen";
import { composeStore, REFERENCE_TENANT_ID, validateRecord, type TenantRecord, type ValidatedRecord } from "./almacen-memoria";
import { testSecretsFor } from "./datos-prueba";

export type TenantSecrets = { expectedApiKey: string; secrets: Readonly<Record<string, string>> };

export type FirestoreSourceOptions = {
  publication: Deps["publication"];
  /** Cliente de la base de contenido indicada. */
  contentClient: Deps["content"];
  secretsFor: (tenantId: string) => TenantSecrets;
  env: RenderEnv;
  /** Reloj monótono en milisegundos. */
  clock: () => number;
};

export type FirestoreSource = {
  current(options?: GetStoreOptions): Promise<TenantStore>;
  /** Segundos desde que se confirmó el dato más viejo que se está sirviendo; `null` si aún no hay datos. */
  ageSeconds(): number | null;
};

/**
 * Antigüedad máxima admitida de lo que se sirve cuando Firestore falla. Decisión pendiente del propietario: hoy no hay
 * máximo (`null`) y nada lo aplica; la antigüedad solo se registra y se informa (docs/AISLAMIENTO.md).
 */
export const MAX_SERVED_AGE_SECONDS: number | null = null;

/** Vigencia de lo leído, desde el inicio de su lectura. */
const TTL_MS = 5_000;
const RETRY_AFTER_FAILURE_MS = 5_000;
/** Intervalo mínimo entre el inicio de una lectura y otra pedida con `fresh`. */
const FRESH_INTERVAL_MS = 1_000;
const COLD_DEADLINE_MS = 8_000;
const WARM_DEADLINE_MS = 2_000;
/** Plazo de cada comercio, desde que se tienen los punteros: menor que el global, para que uno colgado no detenga a los demás. */
const TENANT_COLD_DEADLINE_MS = COLD_DEADLINE_MS / 2;
const TENANT_WARM_DEADLINE_MS = WARM_DEADLINE_MS / 2;
/**
 * Además, ningún comercio se espera más allá de esta parte del plazo global, contada desde el inicio del ciclo: si los
 * punteros tardaron, un comercio colgado no agota el plazo de todos.
 */
const TENANT_CYCLE_SHARE = 0.9;
const LOG_INTERVAL_MS = 60_000;
const RETAINED_SNAPSHOTS = 4;
/** Espera antes de volver a leer un contenido inválido: se duplica en cada fallo, hasta el tope. */
const INVALID_FIRST_WAIT_MS = 5_000;
const INVALID_MAX_WAIT_MS = 300_000;
/**
 * Vencimiento de una lectura de contenido, propio y mayor que los plazos de un ciclo: una lectura lenta sigue en curso entre
 * ciclos y termina cargando. Vencida, se espera antes de pedirla otra vez: el doble en cada vencimiento, hasta el tope.
 */
const READ_EXPIRY_MS = 30_000;
const SLOW_FIRST_WAIT_MS = 5_000;
const SLOW_MAX_WAIT_MS = 300_000;
/** Lecturas de contenido sin respuesta que admite un comercio (el SDK no permite cancelarlas). */
const MAX_PENDING_PER_TENANT = 6;

type Cause = "puntero" | "base" | "contenido" | "lectura" | "plazo" | "validacion" | "dominio-repetido" | "anterior";
type Fault = { tenantId: string; causa: Cause; antiguedadSegundos?: number };

class LoadFault extends Error {
  constructor(readonly causa: Cause) {
    super(causa);
  }
}

/** Un comercio en un estado publicado, ya validado por sí solo. */
type Loaded = { key: string; validated: ValidatedRecord; single: TenantStore; contentKeys: readonly string[] };
type Tenants = ReadonlyMap<string, Loaded>;
type Read = { loaded: Map<string, Loaded>; previous: Map<string, Loaded>; faults: Fault[]; keys: Set<string>; contentKeys: Set<string>; confirmed: Set<string> };
/** Lo que se sirve: el almacén conjunto y los comercios que entraron en él. */
type View = { key: string; store: TenantStore; served: Tenants; startedAt: number };

function within<T>(promise: Promise<T>, millis: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Plazo de lectura agotado")), millis);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Comercios que comparten un dominio con otro: se excluyen todos los implicados. */
function sharedDomains(tenants: Tenants): Set<string> {
  const owners = new Map<string, string[]>();
  for (const [tenantId, { single }] of tenants) {
    for (const domain of single.byId(tenantId)!.domains) owners.set(domain, [...(owners.get(domain) ?? []), tenantId]);
  }
  return new Set([...owners.values()].filter((ids) => ids.length > 1).flat());
}

export function createFirestoreSource({ publication, contentClient, secretsFor, env, clock }: FirestoreSourceOptions): FirestoreSource {
  /** Contenido por comercio, base y hash: es inmutable, así que solo se descarga lo que cambió. */
  const contents = new Map<string, unknown>();
  /** Contenido que no sirvió, por comercio y hashes: el identificador es el del contenido, así que releerlo no lo arregla. */
  const invalid = new Map<string, { causa: Cause; wait: number; until: number }>();
  /** Lecturas en curso por la misma clave: los ciclos siguientes esperan la misma en vez de abrir otra. */
  const reading = new Map<string, { promise: Promise<unknown>; startedAt: number; expire: () => void }>();
  /** Claves cuya última lectura venció. */
  const slow = new Map<string, { wait: number; until: number }>();
  /** Lecturas sin respuesta de cada comercio, también las vencidas. */
  const pending = new Map<string, number>();
  let loaded: Tenants = new Map();
  let previous: Tenants = new Map();
  /** Comercios servidos en las instantáneas anteriores, de la más nueva a la más vieja. */
  let history: Tenants[] = [];
  let view: View | undefined;
  /** Inicio de la última lectura en que cada comercio cargó bien. */
  const confirmedAt = new Map<string, number>();
  let inFlight: Promise<TenantStore> | undefined;
  let lastStart = -Infinity;
  let failedAt = -Infinity;
  let lastLog = -Infinity;

  /** Como máximo un ERROR por minuto. Solo identificadores de comercio y códigos: nunca contenido ni el error del SDK. */
  function logError(message: string, detail: Record<string, unknown>): void {
    const now = clock();
    if (now - lastLog < LOG_INTERVAL_MS) return;
    lastLog = now;
    console.error(JSON.stringify({ severity: "ERROR", message, ...detail }));
  }

  const secondsSince = (instant: number) => Math.floor((clock() - instant) / 1_000);

  function ageSeconds(): number | null {
    if (view === undefined) return null;
    const oldest = [...view.served.keys()].map((tenantId) => confirmedAt.get(tenantId) ?? view!.startedAt);
    return secondsSince(oldest.length === 0 ? view.startedAt : Math.min(...oldest));
  }

  /** La lectura en curso de esa clave, o una nueva si ni la espera tras un vencimiento ni el tope lo impiden. */
  function contentRead(tenantId: string, base: string, kind: ContentKind, hash: string, key: string): Promise<unknown> {
    const running = reading.get(key);
    if (running !== undefined) {
      if (clock() - running.startedAt < READ_EXPIRY_MS) return running.promise;
      const wait = Math.min((slow.get(key)?.wait ?? SLOW_FIRST_WAIT_MS / 2) * 2, SLOW_MAX_WAIT_MS);
      slow.set(key, { wait, until: clock() + wait });
      reading.delete(key);
      // Libera a quienes la esperaban; la petición al servicio sigue contando hasta que responda.
      running.expire();
    }
    const count = pending.get(tenantId) ?? 0;
    if (clock() < (slow.get(key)?.until ?? -Infinity) || count >= MAX_PENDING_PER_TENANT) return Promise.reject(new LoadFault("plazo"));
    pending.set(tenantId, count + 1);
    const entry = { startedAt: clock(), expire: () => {}, promise: Promise.resolve() as Promise<unknown> };
    entry.promise = new Promise((resolve, reject) => {
      entry.expire = () => reject(new LoadFault("plazo"));
      void Promise.resolve()
        .then(() => readContent(contentClient(base), kind, tenantId, hash))
        .then(
          (value) => {
            // Aunque llegue fuera de plazo, queda para el ciclo siguiente.
            contents.set(key, value);
            slow.delete(key);
            resolve(value);
          },
          // `ContentError`: falta o no es lo que debe. Otro error es del servicio y se reintenta en el ciclo siguiente.
          (error: unknown) => reject(new LoadFault(error instanceof ContentError ? "contenido" : "lectura")),
        )
        .finally(() => {
          pending.set(tenantId, pending.get(tenantId)! - 1);
          if (reading.get(key) === entry) reading.delete(key);
        });
    });
    entry.promise.catch(() => {});
    reading.set(key, entry);
    return entry.promise;
  }

  async function content(tenantId: string, base: string, kind: ContentKind, hash: string, wanted: Set<string>): Promise<{ key: string; value: unknown }> {
    const key = `${tenantId}|${base}|${kind}|${hash}`;
    wanted.add(key);
    return { key, value: contents.get(key) ?? (await contentRead(tenantId, base, kind, hash, key)) };
  }

  async function loadSnapshot(tenantId: string, snapshot: SnapshotDoc, cycle: Read): Promise<Loaded> {
    const { base, config, revision, catalogo, medios } = snapshot;
    if (!isContentDatabaseOf(tenantId, base)) throw new LoadFault("base");
    const secrets = secretsFor(tenantId);
    const key = JSON.stringify([tenantId, base, config, revision, catalogo, medios, secrets]);
    cycle.keys.add(key);
    const known = [loaded.get(tenantId), previous.get(tenantId)].find((entry) => entry?.key === key);
    if (known !== undefined) return known;
    const failed = invalid.get(key);
    if (failed !== undefined && clock() < failed.until) throw new LoadFault(failed.causa);
    try {
      const result = await download(tenantId, snapshot, secrets, key, cycle.contentKeys);
      invalid.delete(key);
      return result;
    } catch (error) {
      const causa = error instanceof LoadFault ? error.causa : "validacion";
      if (causa === "contenido" || causa === "validacion") {
        const wait = Math.min(failed === undefined ? INVALID_FIRST_WAIT_MS : failed.wait * 2, INVALID_MAX_WAIT_MS);
        invalid.set(key, { causa, wait, until: clock() + wait });
      }
      throw error;
    }
  }

  async function download(tenantId: string, snapshot: SnapshotDoc, secrets: TenantSecrets, key: string, wanted: Set<string>): Promise<Loaded> {
    const { base, config, revision, catalogo, medios } = snapshot;
    const [site, catalog, media] = await Promise.all([
      content(tenantId, base, "revisiones", revision, wanted),
      content(tenantId, base, "catalogos", catalogo, wanted),
      content(tenantId, base, "medios", medios, wanted),
    ]);
    // Los topes van antes de validar: recorrer cientos de miles de registros detendría el proceso.
    if (Buffer.byteLength(config, "utf8") > MAX_CONTENT_BYTES || tooManyRecords("catalogos", catalog.value) || tooManyRecords("medios", media.value)) {
      throw new LoadFault("validacion");
    }
    try {
      const parsed = JSON.parse(config) as TenantRecord["config"];
      // La configuración no puede declarar otro comercio que el de su puntero.
      if (parsed.tenantId !== tenantId || mediaProblem(media.value) !== null) throw new LoadFault("validacion");
      const record: TenantRecord = {
        config: parsed,
        site: site.value,
        commerce: { catalog: catalog.value, expectedApiKey: secrets.expectedApiKey },
        media: new Map(Object.entries(media.value as Record<string, MediaEntry>)) as Map<MediaRef, MediaEntry>,
        secrets: secrets.secrets,
      };
      const validated = validateRecord(record, env);
      return { key, validated, single: composeStore([validated]), contentKeys: [site.key, catalog.key, media.key] };
    } catch {
      // El mensaje de la validación puede citar el contenido: solo sale el código.
      throw new LoadFault("validacion");
    }
  }

  /** Promesa que rechaza por plazo pasado `millis`, y cómo cancelarla. */
  function deadline(millis: number): { expired: Promise<never>; cancel: () => void } {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new LoadFault("plazo")), millis);
    });
    expired.catch(() => {});
    return { expired, cancel: () => clearTimeout(timer) };
  }

  /** Lee todo sin modificar lo que se sirve. Un comercio que no carga conserva su último estado válido, o no entra. */
  async function read(globalMillis: number): Promise<Read> {
    const cycle = deadline(globalMillis * TENANT_CYCLE_SHARE);
    const pointers = await readPointers(publication);
    const next: Read = { loaded: new Map(), previous: new Map(), faults: [], keys: new Set(), contentKeys: new Set(), confirmed: new Set() };
    const tenant = deadline(view === undefined ? TENANT_COLD_DEADLINE_MS : TENANT_WARM_DEADLINE_MS);
    // Lo que no llega a tiempo sigue en curso; su contenido queda para un intento posterior.
    const inTime = (load: Promise<Loaded>) => Promise.race([load, tenant.expired, cycle.expired]);
    await Promise.all(
      pointers.map(async ({ id, data }) => {
        const tenantId = TENANT_ID_REGEX.test(id) ? id : "(inválido)";
        const keep = (causa: Cause) => {
          const confirmed = confirmedAt.get(id);
          next.faults.push({ tenantId, causa, ...(confirmed === undefined ? {} : { antiguedadSegundos: secondsSince(confirmed) }) });
          const last = loaded.get(id);
          const before = previous.get(id);
          if (last !== undefined) next.loaded.set(id, last);
          if (before !== undefined) next.previous.set(id, before);
        };
        const pointer = PointerDoc.safeParse(data);
        // La excepción del comercio de referencia es solo para el archivo local: desde la base no se admite.
        if (!pointer.success || pointer.data.tenantId !== id || id === REFERENCE_TENANT_ID) return keep("puntero");
        try {
          next.loaded.set(id, await inTime(loadSnapshot(id, pointer.data, next)));
          next.confirmed.add(id);
        } catch (error) {
          return keep(error instanceof LoadFault ? error.causa : "validacion");
        }
        if (pointer.data.anterior === null) return;
        try {
          next.previous.set(id, await inTime(loadSnapshot(id, pointer.data.anterior, next)));
        } catch {
          next.faults.push({ tenantId, causa: "anterior" });
        }
      }),
    );
    tenant.cancel();
    cycle.cancel();
    // Con comercios publicados y ninguno válido no hay nada que servir: es un fallo, no un almacén vacío.
    if (view === undefined && pointers.length > 0 && next.loaded.size === 0) {
      logError("Ningún comercio se pudo cargar", { faults: next.faults });
      throw new Error("Ningún comercio se pudo cargar");
    }
    return next;
  }

  /** La versión vigente, la `anterior` del puntero o una de las instantáneas retenidas. */
  function at(tenantId: string, version: string): TenantStore | null {
    const served = view?.served.get(tenantId);
    // Un comercio retirado o excluido no se sirve en ninguna versión.
    if (view === undefined || served === undefined) return null;
    if (served.single.version(tenantId) === version) return view.store;
    for (const entry of [previous.get(tenantId), ...history.map((tenants) => tenants.get(tenantId))]) {
      if (entry !== undefined && entry.single.version(tenantId) === version) return entry.single;
    }
    return null;
  }

  function commit(next: Read, startedAt: number): View {
    const excluded = sharedDomains(next.loaded);
    for (const tenantId of excluded) next.faults.push({ tenantId, causa: "dominio-repetido" });
    const served = new Map([...next.loaded].filter(([tenantId]) => !excluded.has(tenantId)).sort(([a], [b]) => (a < b ? -1 : 1)));
    const key = JSON.stringify([...served.values()].map((entry) => entry.key));
    let store = view?.key === key ? view.store : undefined;
    if (store === undefined) {
      // Sin cambios se devuelve el mismo objeto: lo que se guarda por almacén (la instancia del comercio) se conserva.
      // Sin validar de nuevo: cada comercio ya lo está.
      store = Object.freeze({ ...composeStore([...served.values()].map((entry) => entry.validated)), at });
      if (view !== undefined) history = [view.served, ...history].slice(0, RETAINED_SNAPSHOTS);
    }
    loaded = next.loaded;
    previous = next.previous;
    for (const tenantId of next.confirmed) confirmedAt.set(tenantId, startedAt);
    for (const tenantId of confirmedAt.keys()) if (!loaded.has(tenantId)) confirmedAt.delete(tenantId);
    view = { key, store, served, startedAt };
    const used = new Set([loaded, previous, ...history].flatMap((tenants) => [...tenants.values()].flatMap((entry) => entry.contentKeys)));
    // Lo ya descargado de un comercio que no llegó a cargar entero se conserva para el ciclo siguiente.
    const incomplete = next.faults.filter(({ causa }) => causa === "plazo" || causa === "lectura" || causa === "anterior");
    const keep = [...next.contentKeys].filter((contentKey) => incomplete.some(({ tenantId }) => contentKey.startsWith(`${tenantId}|`)));
    for (const contentKey of contents.keys()) if (!used.has(contentKey) && !keep.includes(contentKey)) contents.delete(contentKey);
    for (const slowKey of slow.keys()) if (!next.contentKeys.has(slowKey)) slow.delete(slowKey);
    for (const invalidKey of invalid.keys()) if (!next.keys.has(invalidKey)) invalid.delete(invalidKey);
    if (next.faults.length > 0) logError("Comercios excluidos o con datos anteriores", { faults: next.faults });
    return view;
  }

  async function refresh(): Promise<TenantStore> {
    const startedAt = (lastStart = clock());
    try {
      // Lo que llegue fuera de plazo se descarta; el contenido ya descargado queda para el siguiente intento.
      const millis = view === undefined ? COLD_DEADLINE_MS : WARM_DEADLINE_MS;
      const next = await within(read(millis), millis);
      const fresh = commit(next, startedAt);
      failedAt = -Infinity;
      return fresh.store;
    } catch {
      failedAt = clock();
      const age = ageSeconds();
      logError("No se pudo leer la publicación", { causa: "lectura", conDatos: view !== undefined, ...(age === null ? {} : { antiguedadSegundos: age }) });
      if (view !== undefined) return view.store;
      throw new Error("El almacén de Firestore no se pudo leer");
    }
  }

  return Object.freeze({
    ageSeconds,
    async current(options?: GetStoreOptions): Promise<TenantStore> {
      const now = clock();
      const fresh = options?.fresh === true;
      if (view !== undefined && options?.cached === true) return view.store;
      if (view !== undefined && !fresh && now - view.startedAt < TTL_MS) return view.store;
      // Una sola lectura en curso por proceso: las demás esperan la misma.
      if (inFlight !== undefined) return inFlight;
      if (now - failedAt < RETRY_AFTER_FAILURE_MS) {
        if (view !== undefined) return view.store;
        throw new Error("El almacén de Firestore no se pudo leer");
      }
      // Pedir datos frescos no puede forzar más de una lectura por segundo.
      if (view !== undefined && fresh && now - lastStart < FRESH_INTERVAL_MS) return view.store;
      // La lectura nunca corre dentro del render de quien la pide: la petición solo la espera.
      inFlight = outsideRequest(refresh).finally(() => {
        inFlight = undefined;
      });
      return inFlight;
    },
  });
}

/** Origen del proceso: clientes del ambiente (uno por base) y secretos ficticios. */
export function createEnvironmentSource(env: RenderEnv): FirestoreSource {
  const clients = new Map<string, Deps["publication"]>();
  const client = (databaseId: string) => {
    let existing = clients.get(databaseId);
    if (existing === undefined) clients.set(databaseId, (existing = createClient({ databaseId, env })));
    return existing;
  };
  return createFirestoreSource({
    publication: client(PUBLICATION_DATABASE),
    contentClient: client,
    secretsFor: testSecretsFor,
    env,
    // `performance.now`: monótono y, a diferencia de `Date.now`, Cache Components no lo trata como dato de la petición.
    clock: () => performance.now(),
  });
}
