// Límite compartido contra el emulador de Firestore (`npm run test:rules`).
import type { Firestore } from "@google-cloud/firestore";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { STATE_DATABASE } from "./bases.ts";
import { createClient } from "./cliente.ts";
import { createSharedLimiter, LIMITS_COLLECTION, readSharedSalt } from "./limites.ts";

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

async function limiter() {
  const db = instance();
  return createSharedLimiter(db, { salt: await readSharedSalt(db) });
}

const documents = async () => (await instance().collection(LIMITS_COLLECTION).get()).docs.map((doc) => ({ id: doc.id, data: doc.data() }));

beforeEach(async () => {
  const response = await fetch(`http://${HOST}/emulator/v1/projects/${PROJECT}/databases/${STATE_DATABASE}/documents`, { method: "DELETE" });
  if (!response.ok) throw new Error(`No se pudo vaciar la base: ${response.status}`);
});

afterAll(async () => {
  await Promise.all(clients.map((client) => client.terminate()));
});

const WINDOW = 600_000;
const NOW = 1_800_000_000_000;

describe("límite compartido", () => {
  it("dos instancias que compiten por la sal leen la misma", async () => {
    const [a, b] = await Promise.all([readSharedSalt(instance()), readSharedSalt(instance())]);
    expect(a).toHaveLength(32);
    expect(a.equals(b)).toBe(true);
    expect((await readSharedSalt(instance())).equals(a)).toBe(true);
  });

  it("una sal con otra forma se rechaza y no se reemplaza", async () => {
    await instance().doc("ajustes/sal").create({ sal: "texto" });
    await expect(readSharedSalt(instance())).rejects.toThrow("La sal de los límites no es válida");
    expect((await instance().doc("ajustes/sal").get()).get("sal")).toBe("texto");
  });

  it("dos limitadores sobre la misma base suman juntos y avisan la cuenta", async () => {
    const [a, b] = [await limiter(), await limiter()];
    const results = [];
    for (const [i, limit] of [a, b, a, b].entries()) results.push(await limit("contacto:demo-a", "192.0.2.1", 3, WINDOW, NOW + i));
    expect(results.map(({ admitted }) => admitted)).toEqual([true, true, true, false]);
    expect(results.map(({ count }) => count)).toEqual([1, 2, 3, 3]);
    // El rechazo informa el vencimiento de la ventana que abrió la primera.
    expect(results.map(({ expiresAt }) => expiresAt)).toEqual(Array(4).fill(NOW + WINDOW));
  });

  it("20 solicitudes simultáneas con tope 5 nunca admiten más de 5; las abortadas por contención no cuentan", async () => {
    const limits = [await limiter(), await limiter()];
    const call = (i: number) => limits[i % 2]!("contacto:demo-a", "192.0.2.1", 5, WINDOW, NOW);
    const settled = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => call(i)));
    let admitted = settled.filter((result) => result.status === "fulfilled" && result.value.admitted).length;
    // Con dos intentos, parte de la ráfaga se aborta (código gRPC 10): quien llama usa entonces su límite local.
    for (const result of settled) if (result.status === "rejected") expect(result.reason).toMatchObject({ code: 10 });
    expect(admitted).toBeLessThanOrEqual(5);
    for (let i = 0; i < 6; i++) if ((await call(i)).admitted) admitted += 1;
    expect(admitted).toBe(5);
    expect((await documents()).map(({ data }) => data.cuenta)).toEqual([5]);
  });

  it("la ventana vence por `venceEn`, aunque el documento siga existiendo", async () => {
    const limit = await limiter();
    const call = async (now: number) => (await limit("cotizar:demo-a", "192.0.2.1", 1, WINDOW, now)).admitted;
    expect(await call(NOW)).toBe(true);
    expect(await call(NOW + WINDOW - 1)).toBe(false);
    expect(await call(NOW + WINDOW)).toBe(true);
    const [document] = await documents();
    expect(document!.data.cuenta).toBe(1);
    expect(document!.data.venceEn.toMillis()).toBe(NOW + 2 * WINDOW);
    expect(document!.data.expiraEn.toMillis()).toBe(NOW + 2 * WINDOW);
  });

  it("ni los identificadores ni los documentos llevan la dirección, el ámbito ni la clave", async () => {
    const limit = await limiter();
    await limit("pedidos:demo-a", "pedido-crear:192.0.2.77", 5, WINDOW, NOW);
    await limit("contacto:demo-a", "2001:db8:1:2::/64", 5, WINDOW, NOW);
    const found = await documents();
    expect(found).toHaveLength(2);
    for (const { id, data } of found) {
      expect(id).toMatch(/^[0-9a-f]{64}$/);
      expect(Object.keys(data).sort()).toEqual(["cuenta", "expiraEn", "venceEn"]);
      expect(JSON.stringify([id, data])).not.toMatch(/192\.0\.2\.77|2001:db8|demo-a|pedido/);
    }
  });

  it("el cupo de un comercio no afecta al de otro", async () => {
    const limit = await limiter();
    const call = async (scope: string) => (await limit(scope, "total", 1, WINDOW, NOW)).admitted;
    expect([await call("contacto-total:demo-a"), await call("contacto-total:demo-a"), await call("contacto-total:demo-b")]).toEqual([true, false, true]);
  });
});
