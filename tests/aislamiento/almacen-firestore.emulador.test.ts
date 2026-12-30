// El almacén de Firestore contra el emulador (`npm run test:rules`), publicando con `@novusitios/almacen` como el operador.
import {
  applyChange,
  contentDatabaseId,
  createClient,
  createContent,
  planChange,
  PUBLICATION_DATABASE,
  readContent,
  type Change,
  type Deps,
} from "@novusitios/almacen";
import { captureCleanContext } from "@/lib/contexto-limpio";
import { getRewrittenUrl } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantStore } from "@/lib/tenancy/almacen";
import { createFirestoreSource, type FirestoreSource, type FirestoreSourceOptions } from "@/lib/tenancy/almacen-firestore";
import type { TenantRecord } from "@/lib/tenancy/almacen-memoria";
import { testSecretsFor } from "@/lib/tenancy/datos-prueba";
import { contractRecords, storeContract, TENANTS } from "./contrato-almacen";
import { checkIsolation } from "./suite";

vi.mock("server-only", () => ({}));

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

const clients = new Map<string, Deps["publication"]>();
function db(databaseId: string): Deps["publication"] {
  let client = clients.get(databaseId);
  if (client === undefined) clients.set(databaseId, (client = createClient({ databaseId, env: "local", projectId: PROJECT })));
  return client;
}

/** Reloj de la publicación adelantado: la espera de 10 s entre movimientos se prueba en el paquete. */
let ahead = 0;
const deps: Deps = { publication: db(PUBLICATION_DATABASE), content: db, now: () => new Date(Date.now() + (ahead += 60_000)) };

/** Publica el registro como el operador (alta o publicación de lo que cambió) y devuelve la versión que calculó el paquete. */
async function publish(record: TenantRecord): Promise<string> {
  const { tenantId } = record.config;
  const base = contentDatabaseId(tenantId);
  const put = async (kind: "revisiones" | "catalogos" | "medios", value: unknown) =>
    (await createContent(db(base), kind, { tenantId, value, createdBy: "operador-prueba", note: "prueba" })).hash;
  const content = {
    revision: await put("revisiones", record.site),
    catalogo: await put("catalogos", record.commerce.catalog),
    medios: await put("medios", Object.fromEntries(record.media ?? [])),
  };
  const exists = (await deps.publication.collection("comercios").doc(tenantId).get()).exists;
  const change: Change = {
    tenantId,
    by: "operador-prueba",
    reason: "Cambio de prueba",
    ...(exists ? { action: "publicar" as const, ...content } : { action: "alta" as const, config: record.config, ...content }),
  };
  return (await applyChange(deps, await planChange(deps, change))).version;
}

async function publishAll(records?: TenantRecord[]) {
  const list = records ?? (await contractRecords());
  const versions = new Map<string, string>();
  for (const record of list) versions.set(record.config.tenantId, await publish(record));
  return { records: list, versions };
}

function changed(record: TenantRecord, mark: number): TenantRecord {
  const copy = structuredClone(record);
  (copy.commerce.catalog as { products: { priceCents: number }[] }).products[0]!.priceCents = 1000 * mark;
  return copy;
}

const time = { now: 0 };
type Source = typeof createFirestoreSource;
const options = (extra: Partial<FirestoreSourceOptions> = {}): FirestoreSourceOptions => ({
  publication: db(PUBLICATION_DATABASE),
  contentClient: db,
  secretsFor: testSecretsFor,
  env: "staging",
  clock: () => time.now,
  ...extra,
});
const newSource = (extra: Partial<FirestoreSourceOptions> = {}, create: Source = createFirestoreSource) => create(options(extra));

async function empty() {
  for (const database of [PUBLICATION_DATABASE, ...TENANTS.map(contentDatabaseId)]) {
    const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${database}/documents`, { method: "DELETE" });
    if (!response.ok) throw new Error(`No se pudo vaciar ${database}: ${response.status}`);
  }
}

beforeEach(async () => {
  // Como el servidor al arrancar (`instrumentation.ts`).
  captureCleanContext();
  time.now = 0;
  vi.resetModules();
  await empty();
});
afterEach(() => {
  vi.doUnmock("@/lib/tenancy/almacen");
  vi.doUnmock("@novusitios/almacen");
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("contrato del almacén: Firestore (emulador)", () => {
  storeContract(async (records) => {
    // El contrato pide los registros dos veces por prueba; cada prueba parte de bases vacías.
    await publishAll(records);
    return newSource().current();
  });
});

describe("versión publicada de punta a punta", () => {
  it("la que calcula la aplicación sobre datos validados es la de `applyChange`, también al publicar de nuevo", async () => {
    const records = await contractRecords();
    records[0]!.config.acceptedContrastPairs = ["text-on-surface"];
    const { versions } = await publishAll(records);
    const source = newSource();
    const store = await source.current();
    for (const id of TENANTS) expect(store.version(id)).toBe(versions.get(id));

    const next = await publish(changed(records[0]!, 5));
    expect(next).not.toBe(versions.get("demo-a"));
    time.now = 5_000;
    const after = await source.current();
    expect(after.version("demo-a")).toBe(next);
    expect(after.at("demo-a", versions.get("demo-a")!)?.version("demo-a")).toBe(versions.get("demo-a"));
  });
});

describe("catálogo con registros inválidos", () => {
  it("publicarlo se rechaza, así que ambas versiones coinciden", async () => {
    const records = await contractRecords();
    await publishAll(records);
    const copy = structuredClone(records[1]!);
    (copy.commerce.catalog as { products: unknown[] }).products.push({ slug: "incompleto" });
    await expect(publish(copy)).rejects.toThrow("registro(s) inválido(s)");
  });
});

/** El repositorio completo leyendo del origen dado. */
async function repositoryOver(source: FirestoreSource) {
  vi.stubEnv("APP_ENV", "staging");
  vi.doMock("@/lib/tenancy/almacen", () => ({ getStore: async (_env: string, o?: { fresh?: boolean }) => source.current(o) }));
  return {
    ...(await import("@/lib/tenancy/repositorio")),
    ...(await import("@/lib/tenancy/resolucion")),
    ...(await import("@/lib/tenancy/ruta-interna")),
  };
}

describe("aislamiento sobre Firestore", () => {
  it("contenido, catálogo, medios, secretos, configuración, pedidos y ruta interna: ninguna fuga", async () => {
    await publishAll();
    expect(await checkIsolation(await repositoryOver(newSource()))).toEqual([]);
  }, 60_000);

  /** El puntero de B apunta al contenido de A y el cliente de toda base de contenido lee la de A. */
  async function crossedPointer() {
    await publishAll();
    const pointers = db(PUBLICATION_DATABASE).collection("comercios");
    const { revision, catalogo, medios } = (await pointers.doc("demo-a").get()).data() as Record<string, string>;
    await pointers.doc("demo-b").update({ revision, catalogo, medios, anterior: null });
    const contentClient = ((databaseId: string) => ({
      databaseId,
      collection: (kind: string) => db("sitio-demo-a").collection(kind),
    })) as unknown as Deps["content"];
    return { contentClient, revision: revision! };
  }

  it("mutante 1: si toda base de contenido es la de A, falla por `tenantId` y no entrega datos ajenos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { contentClient, revision } = await crossedPointer();
    await expect(readContent(contentClient("sitio-demo-b"), "revisiones", "demo-b", revision)).rejects.toThrow("es de otro comercio");
    const store = await newSource({ contentClient }).current();
    expect(store.byId("demo-b")).toBeNull();
    expect(store.site("demo-b")).toBeNull();
    expect(store.commerceData("demo-b")).toBeNull();
    expect(store.byId("demo-a")).not.toBeNull();
  });

  it("mutante 2: sin además la comprobación de `tenantId`, la suite ve la fuga", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { contentClient } = await crossedPointer();
    vi.doMock("@novusitios/almacen", async (importOriginal) => ({
      ...(await importOriginal<typeof import("@novusitios/almacen")>()),
      readContent: async (client: Deps["publication"], kind: string, _tenantId: string, hash: string) =>
        JSON.parse((await client.collection(kind).doc(hash).get()).data()!.json as string) as unknown,
    }));
    const mutant = await import("@/lib/tenancy/almacen-firestore");
    const leaks = await checkIsolation(await repositoryOver(newSource({ contentClient }, mutant.createFirestoreSource)));
    expect(leaks).toContainEqual({ kind: "fuga", area: "contenido: marca", tenant: "demo-b", detail: '"Demo Telares A"' });
  }, 60_000);
});

describe("`proxy` en dos pasadas", () => {
  const request = (path: string, headers: Record<string, string> = {}) =>
    new NextRequest(new URL(path, "http://interno.invalid"), { headers: { host: "demo-a.example", ...headers }, nextConfig: { trailingSlash: true } });

  async function firstPass(source: FirestoreSource) {
    vi.stubEnv("PORT", "3000");
    await repositoryOver(source);
    const { proxy } = await import("@/proxy");
    const response = await proxy(request("/nosotros/"));
    const path = new URL(getRewrittenUrl(response)!).pathname;
    const mark = response.headers.get("x-middleware-request-x-novusitios-interno")!;
    return { path, second: (to = path) => proxy(request(to, { "x-novusitios-interno": mark, "x-novusitios-dominio": "demo-a.example" })) };
  }

  it("el puntero se mueve entre las pasadas: la versión retenida responde", async () => {
    const { records } = await publishAll();
    const source = newSource();
    const { path, second } = await firstPass(source);
    await publish(changed(records[0]!, 2));
    time.now = 5_000;
    expect((await source.current()).version("demo-a")).not.toBe(path.split("/")[3]);
    expect((await second()).status).toBe(200);
    expect((await second(path.replace(/[0-9a-f]{64}/, "0".repeat(64)))).status).toBe(404);
  });

  it("un proceso sin historia atiende la versión `anterior` del puntero", async () => {
    const { records } = await publishAll();
    const { path } = await firstPass(newSource());
    await publish(changed(records[0]!, 2));
    const { contextFromInternalRoute } = await (async () => {
      vi.resetModules();
      return repositoryOver(newSource());
    })();
    expect(await contextFromInternalRoute("demo-a", path.split("/")[3]!)).not.toBeNull();
  });

  it("una versión recién publicada que el proceso aún no leyó se obtiene con una lectura fresca", async () => {
    const { records } = await publishAll();
    const source = newSource();
    const repo = await repositoryOver(source);
    await source.current();
    const next = await publish(changed(records[0]!, 2));
    // Dentro de la vigencia, pero pasado el intervalo mínimo entre lecturas frescas.
    time.now = 1_000;
    expect(await repo.contextFromInternalRoute("demo-a", next)).not.toBeNull();
  });
});

describe("`getStore` con `NOVUSITIOS_STORE=firestore`", () => {
  it("lee del emulador en local", async () => {
    const { versions } = await publishAll();
    vi.stubEnv("APP_ENV", "local");
    vi.stubEnv("NOVUSITIOS_STORE", "firestore");
    vi.stubEnv("GCLOUD_PROJECT", PROJECT);
    const { getStore } = await import("@/lib/tenancy/almacen");
    const store: TenantStore = await getStore("local");
    for (const id of TENANTS) expect(store.version(id)).toBe(versions.get(id));
  });
});
