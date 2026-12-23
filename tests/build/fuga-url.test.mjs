// Contra la compilación real (`pnpm run build` antes): la dirección que pide un visitante no llega a la respuesta de otro.
// Usa el ejecutor de Node porque corre también dentro de la imagen, donde Vitest no recibe las pruebas.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readdirSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const root = path.resolve(import.meta.dirname, "../..");
const standalone = path.join(root, ".next/standalone");
const A = "demo-a.example";
const B = "demo-b.example";
const C = "demo-c.example";
const VARIANTS = {
  html: {},
  rsc: { rsc: "1" },
  precarga: { rsc: "1", "next-router-prefetch": "1" },
  tree: { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_tree" },
  full: { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_full" },
};

let port;
let server;
let log = "";

const hasExited = () => server.exitCode !== null || server.signalCode !== null;

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer().on("error", reject);
    probe.listen(0, "0.0.0.0", () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });

/** Petición con `Host` propio (`fetch` no permite fijarlo) y sin seguir redirecciones. */
function send(target, headers = {}, host = A) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: "127.0.0.1", port, path: target, headers: { host, ...headers }, timeout: 30_000 }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    request.on("timeout", () => request.destroy(new Error(`Sin respuesta: ${target}`)));
    request.on("error", reject);
    request.end();
  });
}

/**
 * Pide una variante como lo hace React: si Next responde 307 por un `_rsc` ausente, se toma el de `Location` y se repite
 * sobre la dirección original. Seguir la redirección tal cual llevaría a la dirección canónica y ocultaría el defecto.
 */
async function visit(target, variant = "html", host = A, extra = {}) {
  const headers = { ...VARIANTS[variant], ...extra };
  const response = await send(target, headers, host);
  if (variant === "html" || response.status !== 307) return response;
  const rsc = new URL(response.headers.location, "http://interno.invalid").searchParams.get("_rsc");
  // Con solo `RSC: 1` el resumen es vacío: `?_rsc` sin valor.
  assert.notEqual(rsc, null, `La redirección de ${target} no trae _rsc`);
  const repeated = await send(`${target}${target.includes("?") ? "&" : "?"}_rsc${rsc === "" ? "" : `=${rsc}`}`, headers, host);
  // Next no copia un `_rsc` vacío al salto interno: en una dirección no canónica redirige otra vez, ya a la canónica.
  return rsc === "" && repeated.status === 307 ? send(repeated.headers.location, headers, host) : repeated;
}

const appearances = (response, mark) => `${JSON.stringify(response.headers)}\n${response.body}`.toLowerCase().split(mark.toLowerCase()).length - 1;

/** Pide la dirección limpia en las cinco variantes y exige que ninguna contenga la marca. */
async function assertClean(target, mark, host = A) {
  const found = {};
  for (const variant of Object.keys(VARIANTS)) {
    const response = await visit(target, variant, host);
    assert.ok([200, 404].includes(response.status), `${variant} ${target}: estado ${response.status}`);
    assert.ok(response.body.length > 0, `${variant} ${target}: sin cuerpo`);
    found[variant] = appearances(response, mark);
  }
  assert.deepEqual(found, { html: 0, rsc: 0, precarga: 0, tree: 0, full: 0 }, `${target} contiene ${mark}`);
}

/** El estado se exige: una siembra que no llegara a dibujar la página no probaría nada. */
async function plant(target, variant = "html", host = A, status = 200) {
  const response = await visit(target, variant, host);
  assert.equal(response.status, status, `${target}: estado ${response.status}`);
}

before(async () => {
  assert.ok(existsSync(path.join(standalone, "server.js")), "Falta la compilación: ejecute `pnpm run build`");
  port = await freePort();
  server = spawn(process.execPath, ["server.js"], {
    cwd: standalone,
    env: { ...process.env, APP_ENV: "staging", NODE_ENV: "production", HOSTNAME: "0.0.0.0", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (chunk) => (log += chunk));
  const limit = Date.now() + 30_000;
  while (Date.now() < limit) {
    if (hasExited()) assert.fail(`El servidor terminó al arrancar\n${log}`);
    try {
      if ((await send("/health/")).status === 200) return;
    } catch {
      // Todavía no escucha.
    }
    await sleep(200);
  }
  assert.fail(`El servidor no respondió en 30 s\n${log}`);
});

after(async () => {
  if (server === undefined || hasExited()) return;
  const closed = once(server, "close");
  server.kill();
  await closed;
});

// Cada caso usa una entrada de caché que ningún otro haya tocado (página o comercio): si ya existiera, no probaría nada.
describe("la dirección de un visitante no llega a otro", () => {
  it("existente: la consulta no pasa a otro visitante", async () => {
    await plant("/nosotros/?token=planta1a2b");
    await assertClean("/nosotros/", "planta1a2b");
  });

  it("existente: plantada por precarga", async () => {
    await plant("/tienda/?utm_source=planta3c4d", "precarga");
    await assertClean("/tienda/", "planta3c4d");
  });

  it("existente: `_rsc` escrito a mano", async () => {
    await plant("/product/chal-demo/?_rsc=planta5e6f");
    await assertClean("/product/chal-demo/", "planta5e6f");
  });

  it("existente: forma codificada", async () => {
    await plant("/%63arrito/");
    await assertClean("/carrito/", "%63arrito");
  });

  it("inexistente: ni ruta ni consulta", async () => {
    await plant("/planta7a8b/?t=planta7a8b", "html", A, 404);
    await plant("/planta7a8b/?t=planta7a8b", "precarga", A, 404);
    await assertClean("/otra/", "planta7a8b");
  });

  it("pedido: la referencia no pasa a otro", async () => {
    await plant("/pago/pedido/planta9c0d/", "precarga", C, 404);
    await assertClean("/pago/pedido/otra-ref/", "planta9c0d", C);
  });

  it("pedido: una referencia bien formada no pasa a otro", async () => {
    await plant("/pago/pedido/ped-7a7b7c7d7e7f/", "precarga");
    await plant("/pago/pedido/ped-7a7b7c7d7e7f/");
    const other = await visit("/pago/pedido/ped-0123456789ab/");
    assert.equal(other.status, 200);
    assert.ok(other.body.includes('data-system="order"'), "falta el armazón del pedido");
    await assertClean("/pago/pedido/ped-0123456789ab/", "ped-7a7b7c7d7e7f");
  });

  it("búsqueda: el texto no pasa a otro", async () => {
    await plant("/buscar/?q=planta1e2f");
    await assertClean("/buscar/", "planta1e2f");
  });

  it("simultáneas", async () => {
    const responses = await Promise.all(Array.from({ length: 30 }, (_, i) => send(`/pago/?t=planta3a4b${i}`)));
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.equal(appearances(response, "planta3a4b"), 0);
    }
    await assertClean("/pago/", "planta3a4b");
  });
});

describe("lo que se conserva", () => {
  it("la consulta usa la caché", async () => {
    // Una entrada vencida responde STALE y se renueva sola.
    for (let attempt = 0; attempt < 10 && (await send("/nosotros/")).headers["x-nextjs-cache"] !== "HIT"; attempt++) await sleep(200);
    const response = await send("/nosotros/?utm_source=x");
    assert.equal(response.status, 200);
    assert.equal(response.headers["x-nextjs-cache"], "HIT");
    assert.equal(response.headers["cache-control"], "s-maxage=30, stale-while-revalidate=270");
  });

  it("404 real", async () => {
    const html = await visit("/no-existe/");
    assert.equal(html.status, 404);
    assert.match(html.body, /<meta name="robots" content="noindex/);
    assert.match(html.headers["cache-control"], /private.*no-store/);
    const rsc = await visit("/no-existe/", "rsc");
    assert.ok(rsc.body.includes("Demo Telares A. Datos de ejemplo."), "falta el pie del comercio");
  });

  it("búsqueda", async () => {
    const response = await visit("/buscar/?q=ni%C3%B1o%20%26");
    assert.equal(response.status, 200);
    assert.ok(response.body.includes("niño &amp;"), "falta el texto buscado");
    assert.match(response.headers["cache-control"], /private.*no-store/);
  });

  it("cada comercio lo suyo", async () => {
    for (const [target, status] of [["/?a=1", 200], ["/no-existe/", 404]]) {
      const response = await visit(target, "html", B);
      assert.equal(response.status, status, target);
      assert.ok(response.body.includes("Demo Cerámica B"), target);
      assert.ok(!response.body.includes("Demo Telares A"), target);
    }
  });

  it("https", async () => {
    assert.equal((await visit("/?a=1", "html", A, { "x-forwarded-proto": "https" })).status, 200);
  });

  const files = () => readdirSync(path.join(standalone, ".next"), { recursive: true }).sort();

  it("pedidos inventados: comparten una sola entrada de caché y no escriben archivos", async () => {
    await plant("/pago/pedido/ped-000000000000/");
    const before_ = files();
    for (let i = 0; i < 300; i += 20) {
      const responses = await Promise.all(Array.from({ length: 20 }, (_, j) => send(`/pago/pedido/ped-${String(i + j + 1).padStart(12, "0")}/`)));
      for (const response of responses) {
        assert.equal(response.status, 200);
        // Una referencia con entrada propia daría MISS.
        assert.match(response.headers["x-nextjs-cache"], /^(HIT|STALE)$/);
      }
    }
    assert.deepEqual(files(), before_);
  });

  it("ráfaga", async () => {
    const before_ = files();
    for (let i = 0; i < 200; i += 20) {
      const responses = await Promise.all(Array.from({ length: 20 }, (_, j) => send(`/inventada-${i + j}/`)));
      for (const response of responses) assert.equal(response.status, 404);
    }
    assert.deepEqual(files(), before_);
  });
});
