// Guiones de los criterios 6 y 7 contra el emulador (`npm run test:rules`). El servicio se simula leyendo el puntero real
// y el reloj de la medición es simulado; lo que tarda de verdad solo se mide en staging.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createClient, createContent, PUBLICATION_DATABASE, readContent, type Deps } from "../../paquetes/almacen/src/index.ts";
import { compareBases } from "../../scripts/operador/comparar-bases.mts";
import { firestorePublisher, newEvidence, runCriterion6, type Ports, type Publisher } from "../../scripts/operador/criterio6.mts";
import { DEMO_TENANTS } from "../../scripts/operador/datos-demo.mts";
import { seed } from "../../scripts/operador/sembrar-demo.mts";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
const DATABASES = [PUBLICATION_DATABASE, "sitio-demo-a", "sitio-demo-a--r1", "sitio-demo-b", "sitio-demo-c"];
const BY = "sitios-operador.ana";

if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

type Firestore = ReturnType<typeof createClient>;
const clients = new Map<string, Firestore>();
function db(databaseId: string): Firestore {
  let client = clients.get(databaseId);
  if (client === undefined) {
    client = createClient({ databaseId, env: "local", projectId: PROJECT });
    clients.set(databaseId, client);
  }
  return client;
}

/** Reloj adelantado: la espera de 10 s entre movimientos la prueba el paquete. */
const deps: Deps = { publication: db(PUBLICATION_DATABASE), content: db, now: () => new Date(Date.now() + 60_000) };

beforeEach(async () => {
  for (const database of DATABASES) {
    const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${database}/documents`, { method: "DELETE" });
    if (!response.ok) throw new Error(`No se pudo vaciar ${database}: ${response.status}`);
  }
  await seed(deps, DEMO_TENANTS, { by: BY, apply: true }, () => {});
});

afterAll(async () => {
  await Promise.all([...clients.values()].map((client) => client.terminate()));
});

const pointer = async () => (await db(PUBLICATION_DATABASE).collection("comercios").doc("demo-b").get()).data()!;
const audits = async () => (await db(PUBLICATION_DATABASE).collection("auditoria").where("tenantId", "==", "demo-b").get()).docs;

/** Un servicio con 3 instancias que muestra lo que dice el puntero. */
function ports(publisher: Publisher): Ports {
  let clock = 0;
  let requests = 0;
  const descriptions = new Map<string, string>();
  return {
    now: () => clock,
    async sleep(ms) {
      clock += ms;
      await new Promise((resolve) => setTimeout(resolve, 5));
    },
    random: () => 0,
    async get() {
      const instance = `i${requests++ % 3}`;
      const { base, revision } = await pointer();
      let description = descriptions.get(revision as string);
      if (description === undefined) {
        const site = (await readContent(db(base as string), "revisiones", "demo-b", revision as string)) as { seo: { defaultDescription: string } };
        description = site.seo.defaultDescription;
        descriptions.set(revision as string, description);
      }
      return { status: 200, instance, body: `<meta content="${description}"><h1>Demo Cerámica B</h1>` };
    },
    publisher,
    log: () => {},
  };
}

describe("criterio 6 sobre Firestore", () => {
  const run = async (publisher: Publisher) => {
    const evidence = newEvidence("demo-pruebas", "f", ["medicion-101", "medicion-102"]);
    await runCriterion6(ports(publisher), evidence, { repetitions: 2 });
    return evidence;
  };

  it("publica, revierte y deja la revisión original con su auditoría", async () => {
    const { revision: original, numero } = await pointer();
    const evidence = await run(firestorePublisher(deps, BY));
    expect(evidence).toMatchObject({ veredicto: "SI", restaurado: true });
    expect(evidence.revisiones!.original).toBe(original);
    expect((await pointer()).revision).toBe(original);
    const actions = (await audits()).map((doc) => doc.data()).sort((a, b) => a.numero - b.numero).slice(numero as number);
    expect(actions.map((entry) => entry.accion)).toEqual(["publicar", "publicar", "revertir", "publicar"]);
  });

  it("con una revisión anterior, deja el puntero con ella como anterior", async () => {
    const publisher = firestorePublisher(deps, BY);
    const { revision: original } = await pointer();
    const { a: earlier } = await publisher.prepare(["medicion-201", "medicion-202"]);
    // Una revisión sin marca, publicada antes que la original.
    const site = (await readContent(db("sitio-demo-b"), "revisiones", "demo-b", earlier)) as { seo: Record<string, unknown> };
    const value = { ...site, seo: { ...site.seo, defaultDescription: "Descripción de antes" } };
    const { hash } = await createContent(db("sitio-demo-b"), "revisiones", { tenantId: "demo-b", value, createdBy: BY, note: "prueba" });
    await publisher.publish(hash, "Versión de antes");
    await publisher.publish(original as string, "Versión vigente");

    const evidence = await run(publisher);
    expect(evidence).toMatchObject({ veredicto: "SI", movimientoExtra: true, revisionAnteriorDeMedicion: false });
    expect(await pointer()).toMatchObject({ revision: original, revisionAnterior: hash });
  });

  it("restaura el original si falla a mitad, y no arranca sobre una revisión de medición", async () => {
    const { revision: original } = await pointer();
    const publisher = firestorePublisher(deps, BY);
    const failing = await run({
      ...publisher,
      revert: async () => {
        throw new Error("fallo simulado");
      },
    });
    expect(failing).toMatchObject({ veredicto: "INCOMPLETA", restaurado: true });
    expect((await pointer()).revision).toBe(original);

    await publisher.publish(failing.revisiones!.a, "Se deja una revisión de medición");
    const marked = await run(publisher);
    expect(marked.motivoDeCorte).toContain("ya es de una medición");
    expect((await pointer()).revision).toBe(failing.revisiones!.a);
  });
});

describe("criterio 7 sobre Firestore", () => {
  const options = { tenantId: "demo-a", source: "sitio-demo-a", restored: "sitio-demo-a--r1" };

  async function copy() {
    for (const kind of ["revisiones", "catalogos", "medios"]) {
      for (const doc of (await db(options.source).collection(kind).get()).docs) await db(options.restored).collection(kind).doc(doc.id).set(doc.data());
    }
  }

  it("una copia fiel coincide; quitar o alterar un documento se ve", async () => {
    await copy();
    const until = new Date(Date.now() + 1000);
    expect(await compareBases(deps, { ...options, until }, "f")).toMatchObject({ veredicto: "SI", diferencias: 0, comparados: 3 });
    const revision = (await db(options.restored).collection("revisiones").get()).docs[0]!;
    await revision.ref.update({ json: "{}" });
    const altered = await compareBases(deps, { ...options, until }, "f");
    expect(altered.colecciones[0]).toMatchObject({ distintos: [revision.id], hashInvalido: [{ base: options.restored, id: revision.id }] });
    await revision.ref.delete();
    expect(await compareBases(deps, { ...options, until }, "f")).toMatchObject({ veredicto: "NO", diferencias: 1 });
  });
});

describe("destino", () => {
  const script = (name: string, ...args: string[]) =>
    spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../../scripts/operador", name), ...args], {
      encoding: "utf8",
      timeout: 60_000,
      env: { ...process.env, GCLOUD_PROJECT: PROJECT },
    });

  it("comparar-bases imprime primero el destino y sale con 1 si hay diferencias", () => {
    const result = script("comparar-bases.mts", "--comercio", "demo-a", "--restaurada", "sitio-demo-a--r1");
    expect([result.status, result.stdout.split("\n")[0]]).toEqual([1, "Destino: emulador"]);
  }, 70_000);

  it("criterio6 simula sin variables ni llamadas", () => {
    const result = script("criterio6.mts");
    expect([result.status, result.stdout.split("\n")[0]]).toEqual([0, "Destino: emulador"]);
    expect(result.stdout).toContain("ninguna llamada");
  }, 70_000);
});
