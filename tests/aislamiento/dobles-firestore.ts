// Doble en memoria de lo que el almacén usa de Firestore: punteros y documentos de contenido, con sus hashes reales.
import { contentDatabaseId, Timestamp, type Deps } from "@novusitios/almacen";
import { canonicalJson } from "@novusitios/esquema";
import { sha256Hex } from "@novusitios/esquema/hash";
import { createFirestoreSource, type FirestoreSourceOptions } from "@/lib/tenancy/almacen-firestore";
import type { TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { testSecretsFor } from "@/lib/tenancy/datos-prueba";

type Pointer = Record<string, unknown> & { numero: number; base: string; config: string; revision: string; catalogo: string; medios: string };

export function fakeCloud() {
  const pointers = new Map<string, Pointer>();
  const documents = new Map<string, unknown>();
  const state = {
    now: 0,
    /** Lecturas de la lista de punteros. */
    pointerReads: 0,
    contentReads: 0,
    /** Con un valor, la lista de punteros falla o espera. */
    failure: null as Error | null,
    gate: null as Promise<void> | null,
  };

  const publication = {
    collection: () => ({
      get: async () => {
        state.pointerReads += 1;
        if (state.gate !== null) await state.gate;
        if (state.failure !== null) throw state.failure;
        return { docs: [...pointers].map(([id, data]) => ({ id, data: () => structuredCopy(data) })) };
      },
    }),
  } as unknown as Deps["publication"];

  const contentClient = ((databaseId: string) => ({
    databaseId,
    collection: (kind: string) => ({
      doc: (hash: string) => ({
        get: async () => {
          state.contentReads += 1;
          const data = documents.get(`${databaseId}/${kind}/${hash}`);
          return { exists: data !== undefined, data: () => data };
        },
      }),
    }),
  })) as unknown as Deps["content"];

  /** Guarda el contenido en la base indicada y devuelve su hash. */
  function put(base: string, tenantId: string, kind: string, value: unknown): string {
    const json = canonicalJson(value, { allowNull: true });
    const hash = sha256Hex(json);
    documents.set(`${base}/${kind}/${hash}`, { v: 1, tenantId, json, bytes: Buffer.byteLength(json), creadoPor: "operador-prueba", nota: "prueba" });
    return hash;
  }

  /** Publica el registro como lo haría el operador; el puntero anterior queda en `anterior`. */
  function publish(record: TenantRecord): void {
    const { tenantId } = record.config;
    const base = contentDatabaseId(tenantId);
    const before = pointers.get(tenantId);
    const snapshot = {
      base,
      config: canonicalJson(record.config),
      revision: put(base, tenantId, "revisiones", record.site),
      catalogo: put(base, tenantId, "catalogos", record.commerce.catalog),
      medios: put(base, tenantId, "medios", Object.fromEntries(record.media ?? [])),
    };
    pointers.set(tenantId, {
      v: 1,
      tenantId,
      numero: (before?.numero ?? 0) + 1,
      ...snapshot,
      revisionAnterior: before?.revision ?? null,
      anterior:
        before === undefined ? null : { base: before.base, config: before.config, revision: before.revision, catalogo: before.catalogo, medios: before.medios },
      actualizado: Timestamp.now(),
      por: "operador-prueba",
    });
  }

  const source = (options: Partial<FirestoreSourceOptions> = {}) =>
    createFirestoreSource({ publication, contentClient, secretsFor: testSecretsFor, env: "staging", clock: () => state.now, ...options });

  return { state, pointers, documents, publication, contentClient, put, publish, source };
}

/** Copia superficial: el `Timestamp` del puntero debe seguir siendo del SDK. */
function structuredCopy<T extends object>(data: T): T {
  return { ...data };
}
