// Verificación de aislamiento entre los comercios de prueba A, B y C, contra un servidor en marcha.
//
//   node scripts/aislamiento/verificar.mts --local     levanta el servidor compilado (`pnpm run build` antes)
//   node scripts/aislamiento/verificar.mts             usa NOVUSITIOS_URL_A, _B y _C y, si el servicio es privado,
//                                                      NOVUSITIOS_TOKEN (token de identidad)
//   ... --exige-firestore                              falla si algún comercio no informa que lee de Firestore
//
// Antes de sembrar marcas o enviar datos, cada dirección debe responder como un servidor de prueba (salud, `robots.txt` con
// bloqueo total y marca ficticia en la portada): el guion no escribe en un sitio real.
//
// Código de salida: 0 sin fallas, 1 con alguna falla, 2 si faltan o sobran datos de entrada o alguna dirección no responde como
// un servidor de prueba. Ni las direcciones ni el token
// se escriben: la salida solo nombra variables, comprobaciones y estados. Todos los datos esperados son ficticios.
// Uso completo: docs/AISLAMIENTO.md.

import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, realpathSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { demoSiteA, demoSiteB } from "../../paquetes/esquema/src/fixtures/index.ts";
import { hashSite } from "../../paquetes/esquema/src/hash.ts";

type Name = "A" | "B" | "C";

type Expected = {
  tenantId: string;
  /** Nombre ficticio del comercio. A y C comparten sitio: C se distingue de A por sus precios. */
  brand: string;
  /** Precios propios, como los escribe la plataforma. */
  prices: string[];
  slug: string;
  product: string;
  /** Precio del producto y total de una cotización de dos unidades. */
  price: string;
  total: string;
  cart: string;
  search: string;
  contact: string;
  /** El sitio tiene formulario de contacto. */
  form: boolean;
  siteHash: string;
};

const EXPECTED: Readonly<Record<Name, Expected>> = {
  A: { tenantId: "demo-a", brand: "Demo Telares A", prices: ["Bs 100,00", "Bs 250,50"], slug: "chal-demo", product: "/product/chal-demo/", price: "Bs 100,00", total: "Bs 200,00", cart: "/carrito/", search: "/buscar/", contact: "/contacto/", form: true, siteHash: hashSite(demoSiteA) },
  B: { tenantId: "demo-b", brand: "Demo Cerámica B", prices: ["Bs 123,45"], slug: "jarra-demo", product: "/articulo/jarra-demo/", price: "Bs 123,45", total: "Bs 246,90", cart: "/canasta/", search: "/busqueda/", contact: "/contacto/", form: false, siteHash: hashSite(demoSiteB) },
  C: { tenantId: "demo-c", brand: "Demo Telares A", prices: ["Bs 200,00", "Bs 300,00"], slug: "chal-demo", product: "/product/chal-demo/", price: "Bs 200,00", total: "Bs 400,00", cart: "/carrito/", search: "/buscar/", contact: "/contacto/", form: true, siteHash: hashSite(demoSiteA) },
};

const NAMES: readonly Name[] = ["A", "B", "C"];
const ROUNDS = 10;
const CONTACT_BLOCK = "contact-block";
/** Pública a propósito fuera de producción: identifica la copia del servicio que respondió. */
const INSTANCE_HEADER = "x-novusitios-instancia";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CACHED = "s-maxage=30, stale-while-revalidate=270";
const NOT_STORED = /private.*no-store/;
/** `robots.txt` fuera de producción: bloqueo total. */
const BLOCKING_ROBOTS = "User-agent: *\nDisallow: /\n";

/** Cabeceras de cada variante con la que React pide una página. */
const VARIANTS: Readonly<Record<string, Record<string, string>>> = {
  html: {},
  rsc: { rsc: "1" },
  precarga: { rsc: "1", "next-router-prefetch": "1" },
  tree: { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_tree" },
  full: { rsc: "1", "next-router-prefetch": "1", "next-router-segment-prefetch": "/_full" },
};

/** Dónde se atiende un comercio: a qué servidor se conecta y con qué `Host` y origen se le habla. */
type Target = { connect: URL; host: string; origin: string };

type Reply = { status: number; headers: http.IncomingHttpHeaders; body: string };
type Row = { tenant: string; check: string; ok: boolean; detail: string };

class Usage extends Error {}

/** Falla de una comprobación, con un texto que se puede mostrar: nunca direcciones, cuerpos ni cabeceras. */
class Failed extends Error {}

function expect(condition: boolean, detail: string): void {
  if (!condition) throw new Failed(detail);
}

const isLoopback = (hostname: string): boolean => hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "localhost" || hostname.endsWith(".localhost");

function remoteTargets(env: NodeJS.ProcessEnv): Record<Name, Target> {
  const read = (name: Name): Target => {
    const variable = `NOVUSITIOS_URL_${name}`;
    const value = env[variable];
    if (!value) throw new Usage(`Falta la variable ${variable}`);
    // El valor no se repite en el mensaje.
    const invalid = new Usage(`${variable} debe ser https://dominio, sin ruta ni credenciales (http solo en el propio equipo)`);
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw invalid;
    }
    const secure = url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url.hostname));
    if (!secure || url.pathname !== "/" || url.search !== "" || url.username !== "" || url.password !== "") throw invalid;
    return { connect: url, host: url.host, origin: url.origin };
  };
  return { A: read("A"), B: read("B"), C: read("C") };
}

function localTargets(port: number): Record<Name, Target> {
  const target = (name: Name): Target => {
    const host = `${EXPECTED[name].tenantId}.example`;
    return { connect: new URL(`http://127.0.0.1:${port}`), host, origin: `https://${host}` };
  };
  return { A: target("A"), B: target("B"), C: target("C") };
}

type Client = (name: Name, target: string, options?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<Reply>;

/** Cliente sin redirecciones y con `Host` propio. Anota las cabeceras internas que alguna respuesta deje ver. */
function createClient(targets: Record<Name, Target>, token: string | undefined, internal: Map<Name, Set<string>>): Client {
  return (name, target, options = {}) => {
    const { connect, host } = targets[name];
    const headers: Record<string, string> = { host, ...options.headers };
    if (token) headers.authorization = `Bearer ${token}`;
    if (options.body !== undefined) headers["content-length"] = String(Buffer.byteLength(options.body));
    const transport = connect.protocol === "https:" ? https : http;
    return new Promise((resolve, reject) => {
      const request = transport.request(
        { protocol: connect.protocol, hostname: connect.hostname.replace(/^\[|\]$/g, ""), port: connect.port, path: target, method: options.method ?? "GET", headers, timeout: 30_000, servername: connect.hostname },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("error", reject);
          response.on("end", () => {
            for (const header of Object.keys(response.headers)) {
              if (header === INSTANCE_HEADER) continue;
              if (header.startsWith("x-novusitios-") || header.startsWith("x-middleware-request-")) internal.get(name)?.add(header);
            }
            resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks).toString("utf8") });
          });
        },
      );
      request.on("timeout", () => request.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
      request.on("error", reject);
      request.end(options.body);
    });
  };
}

/**
 * Pide una variante como lo hace React: si Next responde 307 por un `_rsc` ausente, se toma el de `Location` y se repite
 * sobre la dirección original. Seguir la redirección tal cual llevaría a la dirección canónica y ocultaría una fuga.
 */
async function visit(send: Client, name: Name, target: string, variant: string): Promise<Reply> {
  const headers = VARIANTS[variant]!;
  const response = await send(name, target, { headers });
  if (variant === "html" || response.status !== 307) return response;
  const rsc = new URL(response.headers.location ?? "", "http://interno.invalid").searchParams.get("_rsc");
  if (rsc === null) return response;
  const repeated = await send(name, `${target}${target.includes("?") ? "&" : "?"}_rsc${rsc === "" ? "" : `=${rsc}`}`, { headers });
  return rsc === "" && repeated.status === 307 ? send(name, repeated.headers.location ?? target, { headers }) : repeated;
}

const appearances = (response: Reply, mark: string): number => `${JSON.stringify(response.headers)}\n${response.body}`.toLowerCase().split(mark.toLowerCase()).length - 1;

/** Marcas de otros comercios presentes en un texto: nombres y precios que no son del propio. */
function foreign(name: Name, text: string): string[] {
  const own = EXPECTED[name];
  return NAMES.flatMap((other) => {
    const data = EXPECTED[other];
    const marks = [...(data.brand === own.brand ? [] : [data.brand]), ...data.prices.filter((price) => !own.prices.includes(price))];
    return marks.filter((mark) => text.includes(mark));
  });
}

type Report = (name: Name | "A B C", check: string, run: () => Promise<string | void>) => Promise<void>;

/**
 * Guarda contra servidores reales: solo lecturas, y ante el primer fallo no se envía nada más. Un servicio en producción no
 * bloquea todo en `robots.txt` ni muestra una marca ficticia.
 */
async function requireTestServers(send: Client): Promise<void> {
  for (const name of NAMES) {
    const checks: readonly (readonly [string, string, (body: string) => boolean])[] = [
      ["/health/", "la salud no respondió 200", () => true],
      ["/robots.txt", "`robots.txt` no es el bloqueo total", (body) => body === BLOCKING_ROBOTS],
      ["/", "la portada no muestra la marca de prueba", (body) => body.includes(EXPECTED[name].brand)],
    ];
    for (const [target, problem, accepts] of checks) {
      const stop = (detail: string) => new Usage(`El comercio ${name} no responde como un servidor de prueba (${detail}): no se envió nada más`);
      let response: Reply;
      try {
        response = await send(name, target);
      } catch (error) {
        throw stop(describe(error));
      }
      if (response.status !== 200 || !accepts(response.body)) throw stop(problem);
    }
  }
}

/** La dirección de un visitante (consulta, ruta, texto buscado) no llega a lo que recibe otro. Va primero: las entradas aún son nuevas. */
async function checkLeaks(send: Client, report: Report): Promise<void> {
  const planted: string[] = [];
  const mark = (): string => {
    const value = `planta${randomBytes(6).toString("hex")}`;
    planted.push(value);
    return value;
  };
  for (const name of NAMES) {
    const own = EXPECTED[name];
    const cases = [
      { title: "consulta", plant: (m: string) => `${own.contact}?token=${m}`, variant: "html", clean: own.contact, status: 200 },
      { title: "consulta por precarga", plant: (m: string) => `${own.cart}?utm_source=${m}`, variant: "precarga", clean: own.cart, status: 200 },
      { title: "`_rsc` escrito a mano", plant: (m: string) => `${own.product}?_rsc=${m}`, variant: "html", clean: own.product, status: 200 },
      { title: "texto buscado", plant: (m: string) => `${own.search}?q=${m}`, variant: "html", clean: own.search, status: 200 },
      { title: "ruta inexistente", plant: (m: string) => `/${m}/?t=${m}`, variant: "html", clean: `/otra-${randomBytes(4).toString("hex")}/`, status: 404 },
    ];
    for (const { title, plant, variant, clean, status } of cases) {
      await report(name, `fuga: ${title}`, async () => {
        const seeded = await visit(send, name, plant(mark()), variant);
        expect(seeded.status === status, `la siembra respondió ${seeded.status}`);
        for (const asked of Object.keys(VARIANTS)) {
          const response = await visit(send, name, clean, asked);
          expect([200, 404].includes(response.status) && response.body.length > 0, `${asked}: estado ${response.status}`);
          const found = planted.reduce((total, value) => total + appearances(response, value), 0);
          expect(found === 0, `${asked}: ${found} apariciones de una marca plantada`);
        }
        const cache = seeded.headers["x-nextjs-cache"];
        return status === 200 && cache !== "MISS" && title !== "texto buscado" ? `0 apariciones (entrada no nueva: ${cache ?? "sin dato"}; la prueba concluyente es test:build)` : "0 apariciones";
      });
    }
  }
}

async function checkPages(send: Client, report: Report, requireFirestore: boolean): Promise<void> {
  const commits = new Map<Name, string>();
  for (const name of NAMES) {
    await report(name, "salud", async () => {
      const response = await send(name, "/health/");
      expect(response.status === 200, `estado ${response.status}`);
      expect(response.headers["cache-control"] === "no-store", "sin `no-store`");
      const commit = /"commit":"([^"]*)"/.exec(response.body)?.[1];
      expect(commit !== undefined, "sin el commit desplegado");
      commits.set(name, commit!);
      return "200";
    });
    if (requireFirestore) {
      await report(name, "almacén Firestore", async () => {
        const response = await send(name, "/health/");
        expect(response.status === 200 && /"almacen":"firestore"/.test(response.body), "la salud no informa `firestore`");
      });
    }
  }
  await report("A B C", "misma versión desplegada", async () => {
    expect(commits.size === 3 && new Set(commits.values()).size === 1, "las tres direcciones no responden con el mismo commit");
  });

  const mixes = new Map<Name, string[]>(NAMES.map((name) => [name, []]));
  for (let round = 0; round < ROUNDS; round++) {
    await Promise.all(
      NAMES.flatMap((name) =>
        ["/", EXPECTED[name].product].map(async (target) => {
          try {
            const response = await send(name, target);
            const own = EXPECTED[name];
            const problem =
              response.status !== 200 ? `estado ${response.status}`
              : !response.body.includes(own.brand) ? "sin su marca"
              : target === own.product && !response.body.includes(own.price) ? "sin su precio"
              : foreign(name, response.body).length > 0 ? "con datos de otro comercio"
              : null;
            if (problem !== null) mixes.get(name)!.push(problem);
          } catch (error) {
            mixes.get(name)!.push(describe(error));
          }
        }),
      ),
    );
  }
  for (const name of NAMES) {
    await report(name, `marca y precio propios en ${ROUNDS} rondas intercaladas`, async () => {
      const found = mixes.get(name)!;
      expect(found.length === 0, `${found.length} respuestas mal: ${[...new Set(found)].join(", ")}`);
      return "0 mezclas";
    });
  }

  for (const name of NAMES) {
    const own = EXPECTED[name];
    await report(name, "cabecera de instancia (fuera de producción)", async () => {
      const value = (await send(name, "/")).headers[INSTANCE_HEADER];
      expect(value !== undefined, "no está presente");
      expect(typeof value === "string" && UUID.test(value), "no tiene forma de UUID");
      return "un UUID";
    });

    await report(name, "caché: cabecera y acierto", async () => {
      let response = await send(name, own.product);
      // Una entrada vencida responde STALE y se renueva sola; con varias instancias puede tardar unas peticiones.
      for (let attempt = 0; attempt < 10 && response.headers["x-nextjs-cache"] !== "HIT"; attempt++) {
        await sleep(200);
        response = await send(name, own.product);
      }
      expect(response.headers["x-nextjs-cache"] === "HIT", "nunca respondió HIT");
      expect(response.headers["cache-control"] === CACHED, "otra cabecera `cache-control`");
      expect(response.body.includes(own.price) && foreign(name, response.body).length === 0, "la copia en caché no es la suya");
      return "HIT con su precio";
    });

    await report(name, "404 real sin caché compartida", async () => {
      const random = randomBytes(6).toString("hex");
      for (const target of [`/no-existe-${random}/`, `${own.product.replace(own.slug, `no-existe-${random}`)}`]) {
        for (let turn = 0; turn < 2; turn++) {
          const response = await send(name, target);
          expect(response.status === 404, `estado ${response.status}`);
          expect(NOT_STORED.test(response.headers["cache-control"] ?? ""), "se puede almacenar");
          expect(response.headers["x-nextjs-cache"] !== "HIT", "salió de la caché");
          expect(/<meta name="robots" content="noindex/.test(response.body), "sin `noindex`");
          expect(foreign(name, response.body).length === 0, "con datos de otro comercio");
        }
        const data = await visit(send, name, target, "rsc");
        expect(data.body.includes(own.brand) && foreign(name, data.body).length === 0, "el 404 no lleva el armazón de su comercio");
      }
      return "404, `no-store`, con su diseño";
    });

    await report(name, "ruta interna 404 desde fuera", async () => {
      const paths = NAMES.map((other) => `/sitio-interno/${EXPECTED[other].tenantId}/${EXPECTED[other].siteHash}/`);
      const first = paths[0]!;
      paths.push(first.replace("sitio-interno", "SITIO-INTERNO"), first.replace("sitio-interno", "%73itio-interno"), `/${first}`, `/x%2F..%2F${first.slice(1)}`);
      for (const target of paths) {
        const forged: Record<string, string> = { "x-novusitios-interno": "inventada", "x-novusitios-dominio": `${own.tenantId}.example` };
        for (const headers of [{}, forged]) {
          const response = await send(name, target, { headers });
          // Next redirige antes una barra repetida (308); en las demás formas solo vale 404.
          expect(response.status === 404 || (response.status === 308 && target.startsWith("//")), `estado ${response.status}`);
          expect(!NAMES.some((other) => response.body.includes(EXPECTED[other].brand)), "con contenido de un comercio");
        }
      }
      return `${paths.length * 2} intentos`;
    });

    await report(name, "mapa del sitio con su dominio canónico", async () => {
      const response = await send(name, "/sitemap.xml");
      expect(response.status === 200, `estado ${response.status}`);
      const origin = `https://${own.tenantId}.example`;
      const urls = [...response.body.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]!);
      expect(urls.length > 0 && urls.every((url) => url.startsWith(`${origin}/`)), "con direcciones de otro origen");
      expect(urls.includes(`${origin}${own.product}`), "sin su producto");
      return `${urls.length} direcciones`;
    });

    await report(name, "robots bloquea todo (fuera de producción)", async () => {
      const response = await send(name, "/robots.txt");
      expect(response.status === 200, `estado ${response.status}`);
      expect(response.body === BLOCKING_ROBOTS, "otro contenido");
    });
  }
}

async function checkApis(send: Client, targets: Record<Name, Target>, report: Report): Promise<void> {
  const post = (name: Name, target: string, data: unknown, origin: string | null = targets[name].origin) =>
    send(name, target, { method: "POST", headers: { "content-type": "application/json", ...(origin === null ? {} : { origin }) }, body: JSON.stringify(data) });

  for (const name of NAMES) {
    const own = EXPECTED[name];
    const items = [{ slug: own.slug, quantity: 2 }];

    await report(name, "cotización con sus precios", async () => {
      const response = await post(name, "/api/carrito/cotizar/", { items });
      expect(response.status === 200, `estado ${response.status}`);
      expect(response.headers["cache-control"] === "no-store", "sin `no-store`");
      expect((JSON.parse(response.body) as { totalLabel?: unknown }).totalLabel === own.total, "otro total");
      return `total propio de dos unidades`;
    });

    await report(name, "cotización: rechaza montos del cliente y productos ajenos", async () => {
      for (const data of [{ items: [{ slug: own.slug, quantity: 1, unitPriceCents: 1 }] }, { items, totalCents: 1 }]) {
        const response = await post(name, "/api/carrito/cotizar/", data);
        expect(response.status === 422, `un monto respondió ${response.status}`);
      }
      const other = NAMES.map((n) => EXPECTED[n].slug).find((slug) => slug !== own.slug)!;
      const response = await post(name, "/api/carrito/cotizar/", { items: [{ slug: other, quantity: 1 }] });
      expect(response.status === 200, `estado ${response.status}`);
      expect((JSON.parse(response.body) as { totalLabel?: unknown }).totalLabel === "Bs 0,00", "cotizó un producto de otro comercio");
      return "422 y total cero";
    });

    const message = { blockId: CONTACT_BLOCK, name: "Prueba de aislamiento", email: "prueba@example.com", message: "Mensaje ficticio de la verificación de aislamiento." };

    await report(name, "contacto sin origen: 403", async () => {
      const response = await post(name, "/api/contacto/", message, null);
      expect(response.status === 403, `estado ${response.status}`);
    });

    await report(name, own.form ? "contacto: 201 en su comercio" : "contacto: sin formulario no se entrega", async () => {
      const response = await post(name, "/api/contacto/", message);
      expect(response.status === (own.form ? 201 : 404), response.status === 429 ? "estado 429: el límite es de 5 cada 10 minutos" : `estado ${response.status}`);
      return String(response.status);
    });
  }
}

type OrderAnswer = { order?: { ref?: unknown; status?: unknown; totalLabel?: unknown }; token?: unknown };

/** Pedido de prueba de cada comercio, con datos ficticios, y su referencia y token pedidos con la dirección de los otros dos. */
async function checkOrders(send: Client, targets: Record<Name, Target>, report: Report): Promise<void> {
  const customer = { name: "Persona Ficticia", email: "prueba@demo.example", phone: "70000000" };
  const post = (name: Name, target: string, data: unknown, headers: Record<string, string>) =>
    send(name, target, { method: "POST", headers: { "content-type": "application/json", origin: targets[name].origin, ...headers }, body: JSON.stringify(data) });
  /** Exige el estado HTTP y el del pedido, y devuelve la respuesta leída. */
  const answer = (response: Reply, http: number, status: string): OrderAnswer => {
    expect(response.status === http, response.status === 429 ? "estado 429: hay un límite de pedidos cada 10 minutos" : `estado ${response.status}`);
    expect(response.headers["cache-control"] === "no-store", "sin `no-store`");
    const data = JSON.parse(response.body) as OrderAnswer;
    expect(data.order?.status === status, `el pedido no quedó en ${status}`);
    return data;
  };

  for (const name of NAMES) {
    const own = EXPECTED[name];
    let placed: { ref: string; token: string } | undefined;

    await report(name, "pedido de prueba: pendiente, pago simulado y pagado", async () => {
      const body = { items: [{ slug: own.slug, quantity: 2 }], customer };
      const created = answer(await post(name, "/api/pedidos/", body, { "idempotency-key": randomUUID() }), 201, "pending_payment");
      const { ref, totalLabel } = created.order!;
      const { token } = created;
      // La forma se exige porque la referencia pasa a ser parte de una dirección.
      expect(typeof ref === "string" && /^ped-[0-9a-z]{12}$/.test(ref) && typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token), "sin referencia o token");
      expect(totalLabel === own.total, "otro total");
      placed = { ref: ref as string, token: token as string };
      const headers = { "x-pedido-token": placed.token };
      const target = `/api/pedidos/${placed.ref}/`;
      answer(await send(name, target, { headers }), 200, "pending_payment");
      answer(await post(name, `${target}simular-pago/`, {}, headers), 200, "paid");
      answer(await send(name, target, { headers }), 200, "paid");
      return "total propio; pagado";
    });

    await report(name, "pedido de prueba: 404 con la dirección de otro comercio", async () => {
      expect(placed !== undefined, "no hubo pedido que probar");
      const headers = { "x-pedido-token": placed!.token };
      const target = `/api/pedidos/${placed!.ref}/`;
      for (const other of NAMES.filter((n) => n !== name)) {
        for (const response of [await send(other, target, { headers }), await post(other, `${target}simular-pago/`, {}, headers)]) {
          expect(response.status === 404, `${other}: estado ${response.status}`);
        }
      }
      return "404 al leer y al pagar";
    });
  }
}

/** Texto seguro de un error: el mensaje del sistema puede incluir la dirección. */
function describe(error: unknown): string {
  if (error instanceof Failed) return error.message;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[A-Z0-9_]+$/.test(code) ? `error de red (${code})` : "error inesperado";
}

type Server = { port: number; log: () => string; stop: () => Promise<void> };

/**
 * Entorno del servidor hijo de `--local`: sin el token ni las direcciones de un servicio desplegado, y sin lo que cambiaría
 * el comercio de respaldo o la lectura de la dirección del visitante.
 */
export function localServerEnv(env: NodeJS.ProcessEnv, port: number): NodeJS.ProcessEnv {
  const own = Object.entries(env).filter(([name]) => !/^NOVUSITIOS_(TOKEN$|URL_|DEMO_SITE$|TRUSTED_PROXY_HOPS$)/.test(name));
  return { ...Object.fromEntries(own), APP_ENV: "staging", NODE_ENV: "production", HOSTNAME: "0.0.0.0", PORT: String(port) };
}

/** Servidor compilado, como en `staging`. Se detiene siempre con `stop`. */
async function startLocal(env: NodeJS.ProcessEnv): Promise<Server> {
  const root = path.resolve(import.meta.dirname, "../..");
  const cwd = path.join(root, ".next/standalone");
  if (!existsSync(path.join(cwd, "server.js"))) throw new Usage("Falta la compilación: ejecute `pnpm run build`");
  const port = await new Promise<number>((resolve, reject) => {
    const probe = net.createServer().on("error", reject);
    probe.listen(0, "0.0.0.0", () => {
      const address = probe.address() as net.AddressInfo;
      probe.close(() => resolve(address.port));
    });
  });
  const child = spawn(process.execPath, ["server.js"], {
    cwd,
    env: localServerEnv(env, port),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (output += chunk));
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  const stop = async () => {
    if (exited()) return;
    const closed = once(child, "close");
    child.kill();
    await closed;
  };
  const limit = Date.now() + 30_000;
  while (Date.now() < limit && !exited()) {
    const ready = await new Promise<boolean>((resolve) => {
      http
        .get({ host: "127.0.0.1", port, path: "/health/", timeout: 5_000 }, (response) => resolve((response.resume(), response.statusCode === 200)))
        .on("error", () => resolve(false));
    });
    if (ready) return { port, log: () => output, stop };
    await sleep(200);
  }
  await stop();
  throw new Usage("El servidor compilado no arrancó o su salud no respondió 200");
}

/** Lo que el servidor local anotó: cada mensaje de contacto se entregó al comercio de su `Host`, y a ningún otro. */
async function checkLog(log: () => string, report: Report): Promise<void> {
  await sleep(200);
  const delivered = log()
    .split("\n")
    .filter((line) => line.includes('"Contacto recibido"'))
    .map((line) => /"tenantId":"([^"]*)"/.exec(line)?.[1]);
  for (const name of NAMES) {
    const own = EXPECTED[name];
    await report(name, "contacto: entregado solo a su comercio (registro del servidor)", async () => {
      const count = delivered.filter((tenantId) => tenantId === own.tenantId).length;
      expect(count === (own.form ? 1 : 0), `${count} entregas`);
      return `${count} entrega(s)`;
    });
  }
}

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv, write: (line: string) => void): Promise<number> {
  const rows: Row[] = [];
  const report: Report = async (tenant, check, run) => {
    try {
      rows.push({ tenant, check, ok: true, detail: (await run()) ?? "" });
    } catch (error) {
      rows.push({ tenant, check, ok: false, detail: describe(error) });
    }
  };
  let server: Server | undefined;
  try {
    const local = argv.includes("--local");
    const requireFirestore = argv.includes("--exige-firestore");
    if (argv.some((arg) => arg !== "--local" && arg !== "--exige-firestore")) throw new Usage("Los únicos argumentos admitidos son --local y --exige-firestore");
    let targets: Record<Name, Target>;
    if (local) {
      server = await startLocal(env);
      targets = localTargets(server.port);
    } else targets = remoteTargets(env);
    const internal = new Map<Name, Set<string>>(NAMES.map((name) => [name, new Set<string>()]));
    const send = createClient(targets, local ? undefined : env.NOVUSITIOS_TOKEN, internal);
    await requireTestServers(send);
    await checkLeaks(send, report);
    await checkPages(send, report, requireFirestore);
    await checkApis(send, targets, report);
    await checkOrders(send, targets, report);
    if (server !== undefined) await checkLog(server.log, report);
    for (const name of NAMES) {
      await report(name, "ninguna cabecera interna en las respuestas", async () => {
        const found = [...internal.get(name)!];
        expect(found.length === 0, `aparecen: ${found.join(", ")}`);
      });
    }
  } catch (error) {
    if (!(error instanceof Usage)) throw error;
    write(error.message);
    return 2;
  } finally {
    await server?.stop();
  }
  write("| Comercio | Comprobación | Resultado | Detalle |");
  write("|---|---|---|---|");
  for (const { tenant, check, ok, detail } of rows) write(`| ${tenant} | ${check} | ${ok ? "bien" : "FALLA"} | ${detail} |`);
  const failed = rows.filter((row) => !row.ok).length;
  write(`${rows.length} comprobaciones, ${failed} con falla.`);
  return failed === 0 ? 0 : 1;
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2), process.env, (line) => console.log(line));
}
