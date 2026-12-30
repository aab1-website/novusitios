// Pedidos de prueba contra el emulador de Firestore (`npm run test:rules`).
import { Timestamp, type Firestore } from "@google-cloud/firestore";
import { afterAll, beforeEach, expect, it } from "vitest";
import { newOrder, NOW, orderRef, orderStoreContract } from "../../comercio/src/almacen-pedidos.contrato.ts";
import { STATE_DATABASE } from "./bases.ts";
import { createClient } from "./cliente.ts";
import { createFirestoreOrderStore } from "./pedidos.ts";

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
if (!HOST) throw new Error("Estas pruebas necesitan el emulador de Firestore");

const clients: Firestore[] = [];
/** Cada llamada es un cliente propio, como el de otra instancia. */
function instance(): Firestore {
  const client = createClient({ databaseId: STATE_DATABASE, env: "local", projectId: PROJECT });
  clients.push(client);
  return client;
}

const db = instance();
const pool = [instance(), instance()];
let next = 0;

beforeEach(async () => {
  const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${STATE_DATABASE}/documents`, { method: "DELETE" });
  if (!response.ok) throw new Error(`No se pudo vaciar la base: ${response.status}`);
});

afterAll(async () => {
  await Promise.all(clients.map((client) => client.terminate()));
});

orderStoreContract(
  (tenantId, clock) => createFirestoreOrderStore(pool[next++ % pool.length]!, tenantId, { clock }),
  async (tenantId, count) => {
    const batch = db.batch();
    for (let i = 0; i < count; i++) {
      const { order } = newOrder(tenantId, 1000 + i);
      batch.create(db.doc(`pedidos/${tenantId}/items/${order.ref}`), { ...order, expiraEn: Timestamp.fromMillis(NOW + 86_400_000) });
    }
    await batch.commit();
  },
);

it("el comercio está en la ruta, `expiraEn` marca el vencimiento y no se guarda nada en claro de más", async () => {
  const input = newOrder("demo-a", 1, { keyHash: "a".repeat(64) });
  await createFirestoreOrderStore(db, "demo-a", { clock: () => NOW }).create(input);
  const stored = async (path: string) => (await db.doc(path).get()).data()!;
  const item = await stored(`pedidos/demo-a/items/${orderRef(1)}`);
  expect(item.expiraEn.toMillis()).toBe(NOW + 24 * 60 * 60_000);
  expect(Object.keys(item).sort()).toEqual(["accessTokenHash", "createdAt", "customer", "expiraEn", "lines", "payment", "ref", "status", "tenantId", "totalCents"]);
  const key = await stored(`pedidos/demo-a/claves/${"a".repeat(64)}`);
  expect(key.expiraEn.toMillis()).toBe(NOW + 10 * 60_000);
  expect(Object.keys(key).sort()).toEqual(["expiraEn", "fingerprint", "nonce", "ref"]);
  expect((await db.collectionGroup("items").get()).docs.map((doc) => doc.ref.path)).toEqual([`pedidos/demo-a/items/${orderRef(1)}`]);
});

it("un documento de otro comercio en la ruta propia no se sirve y se avisa", async () => {
  const { order } = newOrder("demo-b", 1);
  await db.doc(`pedidos/demo-a/items/${order.ref}`).create({ ...order, expiraEn: Timestamp.fromMillis(NOW + 1_000) });
  const causes: string[] = [];
  expect(await createFirestoreOrderStore(db, "demo-a", { clock: () => NOW, onDiscard: (causa) => causes.push(causa) }).get(order.ref)).toBeNull();
  expect(causes).toEqual(["comercio"]);
});

it.each([
  ["sin vencimiento", { expiraEn: "mañana" }],
  ["con un estado desconocido", { status: "enviado" }],
  ["sin pago", { payment: null }],
  ["con un campo de más", { extra: 1 }],
])("un documento inválido (%s) se trata como inexistente, se avisa y no se paga", async (_case, broken) => {
  const { order } = newOrder("demo-a", 1);
  await db.doc(`pedidos/demo-a/items/${order.ref}`).create({ ...order, expiraEn: Timestamp.fromMillis(NOW + 1_000), ...broken });
  const causes: string[] = [];
  const store = createFirestoreOrderStore(db, "demo-a", { clock: () => NOW, onDiscard: (causa) => causes.push(causa) });
  expect(await store.get(order.ref)).toBeNull();
  await expect(store.save({ ...order, status: "paid" })).rejects.toMatchObject({ status: 404 });
  expect(causes).toEqual(["documento", "documento"]);
});

it("una referencia con otra forma no lee nada y un comercio con otra forma no tiene almacén", async () => {
  const store = createFirestoreOrderStore(db, "demo-a", { clock: () => NOW });
  for (const ref of ["../demo-b", "ped-1/items/x", ""]) expect(await store.get(ref)).toBeNull();
  for (const tenantId of ["demo-a/items", "", "Demo"]) expect(() => createFirestoreOrderStore(db, tenantId)).toThrow("Identificador de comercio inválido");
});
