// Contra la compilación real y el emulador de Firestore: ninguna lectura que caiga dentro del render rompe la página, y el
// guion de aislamiento queda en verde leyendo de Firestore. Fuera de la suite normal; la corre
// `npm run test:rules` (también en el CI). Sola:
//   pnpm run build && npx --yes firebase-tools@15.28.1 emulators:exec --only firestore --project demo-pruebas "pnpm run test:build:firestore"
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import {
  applyChange,
  contentDatabaseId,
  createClient,
  createContent,
  planChange,
  PUBLICATION_DATABASE,
  STATE_DATABASE,
} from "../../paquetes/almacen/src/index.ts";
import { demoCommerceA, demoCommerceB, demoCommerceC } from "../../paquetes/comercio/src/fixtures/index.ts";
import { demoSiteA, demoSiteB } from "../../paquetes/esquema/src/fixtures/index.ts";
import { main } from "../../scripts/aislamiento/verificar.mts";

const root = path.resolve(import.meta.dirname, "../..");
const standalone = path.join(root, ".next/standalone");
const preload = path.join(import.meta.dirname, "firestore-render.preload.mjs");
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-pruebas";
const ATTEMPTS = 20;
const TENANTS = [
  ["demo-a", demoSiteA, demoCommerceA],
  ["demo-b", demoSiteB, demoCommerceB],
  ["demo-c", demoSiteA, demoCommerceC],
];

async function seed() {
  const clients = new Map();
  const db = (databaseId) => {
    if (!clients.has(databaseId)) clients.set(databaseId, createClient({ databaseId, env: "local", projectId: PROJECT }));
    return clients.get(databaseId);
  };
  for (const database of [PUBLICATION_DATABASE, STATE_DATABASE, ...TENANTS.map(([id]) => contentDatabaseId(id))]) {
    const response = await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/${database}/documents`, { method: "DELETE" });
    assert.ok(response.ok, `No se pudo vaciar ${database}`);
  }
  const deps = { publication: db(PUBLICATION_DATABASE), content: db };
  for (const [tenantId, site, catalog] of TENANTS) {
    const put = async (kind, value) =>
      (await createContent(db(contentDatabaseId(tenantId)), kind, { tenantId, value, createdBy: "operador-prueba", note: "prueba" })).hash;
    const config = {
      tenantId,
      domains: [`${tenantId}.example`],
      canonicalOrigin: `https://${tenantId}.example`,
      commerce: { provider: "simulated", leads: true },
      acceptedContrastPairs: [],
    };
    const content = { revision: await put("revisiones", site), catalogo: await put("catalogos", catalog), medios: await put("medios", {}) };
    await applyChange(deps, await planChange(deps, { action: "alta", tenantId, config, ...content, by: "operador-prueba", reason: "Siembra de prueba" }));
  }
  await Promise.all([...clients.values()].map((client) => client.terminate()));
}

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

/** Intermediario TCP hacia el emulador que demora cada respuesta `millis`: una primera lectura lenta, con el SDK real. */
async function slowEmulator(millis) {
  const [host, port] = EMULATOR.split(":");
  const sockets = new Set();
  const server = net.createServer((client) => {
    const upstream = net.connect(Number(port), host);
    let queue = Promise.resolve();
    client.pipe(upstream);
    upstream.on("data", (chunk) => {
      const due = sleep(millis);
      queue = queue.then(() => due).then(() => client.writable && client.write(chunk));
    });
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => {
        client.destroy();
        upstream.destroy();
      });
    }
  });
  const address = `127.0.0.1:${await listen(server)}`;
  return {
    address,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function freePort() {
  const probe = net.createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Arranca el servidor compilado y espera a que acepte conexiones, sin pedirle nada: el almacén queda en frío. */
async function start(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, ["--import", preload, "server.js"], {
    cwd: standalone,
    env: {
      ...process.env,
      // El emulador solo se admite en `local`.
      APP_ENV: "local",
      NOVUSITIOS_STORE: "firestore",
      NODE_ENV: "production",
      HOSTNAME: "0.0.0.0",
      PORT: String(port),
      GCLOUD_PROJECT: PROJECT,
      NOVUSITIOS_DEMO_SITE: "",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (log += chunk));
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, "close");
    child.kill("SIGKILL");
    await closed;
  };
  for (let i = 0; i < 300; i++) {
    const ready = await new Promise((resolve) => {
      const socket = net.connect(port, "127.0.0.1", () => resolve((socket.destroy(), true))).on("error", () => resolve(false));
    });
    if (ready) return { port, stop, log: () => log };
    await sleep(50);
  }
  await stop();
  throw new Error(`El servidor no arrancó: ${log}`);
}

const status = (port, target, host) =>
  new Promise((resolve, reject) => {
    const request = http.get({ host: "127.0.0.1", port, path: target, headers: { host }, timeout: 30_000 }, (response) => {
      response.resume().on("end", () => resolve({ code: response.statusCode, cache: String(response.headers["cache-control"]) }));
    });
    request.on("timeout", () => request.destroy(new Error(`Sin respuesta: ${target}`))).on("error", reject);
  });

/** La página sigue siendo cacheable: una lectura dentro del render la dejaría en `private, no-store`. */
const cacheable = (found) => assert.deepEqual(found.map(({ cache }) => cache).filter((cache) => !cache.includes("s-maxage=30")), []);
const codes = (found) => found.map(({ code }) => code);

/** `ATTEMPTS` peticiones seguidas a los tres comercios. */
async function statuses(port) {
  const found = [];
  for (let i = 0; i < ATTEMPTS; i++) found.push(await status(port, "/", `${TENANTS[i % 3][0]}.example`));
  return found;
}

describe("Firestore en el servidor compilado", () => {
  before(async () => {
    assert.ok(EMULATOR, "Falta el emulador de Firestore");
    assert.ok(existsSync(path.join(standalone, "server.js")), "Falta la compilación: `pnpm run build`");
    await seed();
  });

  const servers = [];
  after(async () => {
    await Promise.all(servers.map((server) => server.stop()));
  });
  const run = async (env) => {
    const server = await start(env);
    servers.push(server);
    return server;
  };
  const clean = (log) => assert.doesNotMatch(log, /NEXT_STATIC_GEN_BAILOUT|DYNAMIC_SERVER_USAGE|HANGING_PROMISE/);

  for (const [title, env] of [
    ["la vigencia vence entre el `proxy` y la página", {}],
    ["la página pide una lectura fresca", { PRUEBA_FORZAR_FRESCA: "1" }],
  ]) {
    it(`${title}: ningún 500 en ${ATTEMPTS} intentos`, async () => {
      const server = await run({ PRUEBA_SALTO_MS: "6000", ...env });
      const found = await statuses(server.port);
      await server.stop();
      assert.deepEqual(codes(found), Array(ATTEMPTS).fill(200), server.log().slice(-3000));
      clean(server.log());
      // Con la lectura fresca forzada desde la página, esa lectura sí la hace dinámica.
      if (!env.PRUEBA_FORZAR_FRESCA) cacheable(found);
      if (env.PRUEBA_FORZAR_FRESCA) assert.match(server.log(), /lectura fresca pedida desde la página/);
    });
  }

  it(`arranque en frío con la primera lectura lenta: ningún 500 en ${ATTEMPTS} arranques`, { timeout: 300_000 }, async () => {
    const slow = await slowEmulator(300);
    try {
      const found = [];
      let log = "";
      for (let i = 0; i < ATTEMPTS; i++) {
        // La mitad, además, con lo leído vencido al llegar a la página.
        const server = await run({ FIRESTORE_EMULATOR_HOST: slow.address, PRUEBA_SALTO_MS: i % 2 ? "6000" : "0" });
        const host = `${TENANTS[i % 3][0]}.example`;
        found.push(await status(server.port, "/", host), await status(server.port, "/", host));
        await server.stop();
        log += server.log();
      }
      assert.deepEqual(codes(found), Array(2 * ATTEMPTS).fill(200), log.slice(-3000));
      clean(log);
      cacheable(found);
    } finally {
      await slow.close();
    }
  });

  it("al arrancar, sin ninguna petición, precarga la sal de los límites", { timeout: 60_000 }, async () => {
    const state = createClient({ databaseId: STATE_DATABASE, env: "local", projectId: PROJECT });
    const salt = state.doc("ajustes/sal");
    await salt.delete();
    const server = await run({});
    let found = false;
    for (let i = 0; i < 100 && !found; i++) {
      found = (await salt.get()).exists;
      if (!found) await sleep(100);
    }
    await server.stop();
    await state.terminate();
    assert.ok(found, server.log().slice(-3000));
  });

  it("`verificar.mts --exige-firestore` en verde de punta a punta", { timeout: 300_000 }, async () => {
    // En `local`, cada comercio se atiende por su nombre `.localhost`.
    const server = await run({});
    const url = (name) => `http://demo-${name}.localhost:${server.port}`;
    const lines = [];
    const env = { NOVUSITIOS_URL_A: url("a"), NOVUSITIOS_URL_B: url("b"), NOVUSITIOS_URL_C: url("c") };
    const code = await main(["--exige-firestore"], env, (line) => lines.push(line));
    assert.equal(code, 0, lines.join("\n"));
    console.log(lines.at(-1));
    // Los errores del pedido se reconocen también en el servidor compilado: repetir da 200 y otro cuerpo con la clave, 409.
    const key = randomUUID();
    const order = (quantity) =>
      new Promise((resolve, reject) => {
        const headers = { host: new URL(url("a")).host, origin: url("a"), "content-type": "application/json", "idempotency-key": key };
        const request = http.request({ host: "127.0.0.1", port: server.port, path: "/api/pedidos/", method: "POST", headers, timeout: 30_000 }, (response) => {
          response.resume().on("end", () => resolve(response.statusCode));
        });
        request.on("error", reject);
        request.end(JSON.stringify({ items: [{ slug: "chal-demo", quantity }], customer: { name: "Persona Ficticia", email: "prueba@demo.example", phone: "70000000" } }));
      });
    assert.deepEqual([await order(1), await order(1), await order(2)], [201, 200, 409]);
    // El límite compartido escribió desde el servidor compilado.
    const state = createClient({ databaseId: STATE_DATABASE, env: "local", projectId: PROJECT });
    assert.ok((await state.collection("limites").get()).size > 0, server.log().slice(-3000));
    // Y los pedidos, con el comercio en la ruta.
    assert.ok((await state.collection("pedidos/demo-a/items").get()).size > 0, server.log().slice(-3000));
    await state.terminate();
  });
});
