// Las peticiones del criterio 5 contra el emulador: están bien formadas y el flujo termina. El emulador no aplica
// permisos, así que aquí todas las formas de modificar se admiten y el criterio no se da por cumplido.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient } from "../../paquetes/almacen/src/index.ts";
import {
  batchWrite,
  commit,
  deleteDocument,
  deleteWrite,
  firestoreSdk,
  getDocument,
  incrementWrite,
  interpret,
  newRevision,
  patchDocument,
  restSender,
  runCriterion5,
  toFields,
  updateWrite,
  type Evidence,
  type Request,
  type Target,
} from "../../scripts/operador/criterio5.mts";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
const TENANT = "demo-a";

if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

const db = createClient({ databaseId: "sitio-demo-a", env: "local", projectId: PROJECT });

beforeAll(async () => {
  const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/sitio-demo-a/documents`, { method: "DELETE" });
  if (!response.ok) throw new Error(`No se pudo vaciar la base: ${response.status}`);
});

afterAll(() => db.terminate());

describe("criterio 5 contra el emulador", () => {
  const owner = restSender({ prueba: async () => "owner", dueno: async () => "owner" }, PROJECT);
  const root = `http://${HOST}/v1`;
  const target: Target = { root, project: PROJECT, database: "sitio-demo-a", collection: "revisiones", id: "" };

  it("cada forma de modificar o borrar es una petición válida", async () => {
    const changed = toFields({ nota: "modificado" });
    const forms: ((t: Target) => Request)[] = [
      (t) => commit(t, updateWrite(t, changed)),
      (t) => commit(t, updateWrite(t, changed, { exists: true })),
      (t) => commit(t, updateWrite(t, changed, { mask: ["nota"] })),
      (t) => commit(t, incrementWrite(t, "bytes")),
      (t) => commit(t, deleteWrite(t)),
      (t) => batchWrite(t, updateWrite(t, changed)),
      (t) => batchWrite(t, updateWrite(t, changed, { exists: true })),
      (t) => batchWrite(t, deleteWrite(t)),
      (t) => patchDocument(t, changed),
      (t) => deleteDocument(t),
    ];
    for (const [index, form] of forms.entries()) {
      const revision = newRevision(TENANT, `forma-${index}`);
      const document = { ...target, id: revision.id };
      const created = commit(document, updateWrite(document, revision.fields, { exists: false }));
      expect(interpret(created, await owner("prueba", created))).toBe("OK");
      const request = form(document);
      expect([index, interpret(request, await owner("prueba", request))]).toEqual([index, "OK"]);
    }
    const missing = { ...target, id: "inexistente" };
    expect(interpret(getDocument(missing), await owner("prueba", getDocument(missing)))).toBe("NO_ENCONTRADO");
  });

  it("el flujo completo termina y, sin permisos que lo impidan, no da el criterio por cumplido", async () => {
    const evidence: Evidence = {
      criterio: 5,
      fecha: new Date().toISOString(),
      proyecto: PROJECT,
      comercio: TENANT,
      cuentaDePrueba: "prueba-consola",
      revision: null,
      revisionQueQueda: null,
      updateTime: null,
      casos: [],
      sinLimpiar: [],
      veredicto: "INCOMPLETA",
    };
    await runCriterion5(
      { send: owner, sdk: firestoreSdk(db), wait: async () => {}, now: () => Date.now() },
      { project: PROJECT, tenantId: TENANT, suffix: "emu", root },
      evidence,
    );
    expect(evidence.casos).toHaveLength(27);
    expect(evidence.casos.filter((c) => c.paso === 2 && c.ok)).toEqual([]);
    expect(evidence.casos.filter((c) => ([1, 5, 6].includes(c.paso) || c.accion.startsWith("control")) && !c.ok)).toEqual([]);
    expect((await db.collection("criterio5").get()).size).toBe(0);
  });
});
