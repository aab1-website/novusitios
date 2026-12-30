import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as quote } from "@/app/api/carrito/cotizar/route";
import { POST as contact } from "@/app/api/contacto/route";
import { POST as createOrder } from "@/app/api/pedidos/route";
import { GET as readOrder } from "@/app/api/pedidos/[ref]/route";
import { POST as payOrder } from "@/app/api/pedidos/[ref]/simular-pago/route";
import { captureCleanContext } from "@/lib/contexto-limpio";
import { localWindow } from "@/lib/http/limite";
import { permitirCompartido, preloadSharedLimit } from "@/lib/http/limite-compartido";
import { register } from "@/instrumentation";

// El límite compartido visto desde la aplicación: el paquete se sustituye por un contador en memoria común a las
// «instancias». El contador real se prueba contra el emulador en `paquetes/almacen/src/limites.emulador.test.ts`.

const shared = vi.hoisted(() => ({
  kind: "firestore" as "memoria" | "firestore",
  counts: new Map<string, { count: number; expiresAt: number }>(),
  calls: [] as { scope: string; key: string }[],
  /** Fallo, cuelgue o alteración del ámbito que cada prueba provoca. */
  mode: "normal" as "normal" | "caida" | "sin-confirmacion" | "sin-permiso" | "colgado",
  /** Milisegundos que tarda en responder. */
  delay: 0,
  saltFailures: 0,
  saltHangs: false,
  saltReads: 0,
  limiters: 0,
  createClient: vi.fn(() => ({})),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenancy/resolucion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tenancy/resolucion")>()),
  // Los comercios siguen en memoria: solo el límite se comporta como con Firestore.
  storeKind: () => shared.kind,
}));
vi.mock("@novusitios/almacen", () => ({
  STATE_DATABASE: "plataforma-estado",
  createClient: shared.createClient,
  readSharedSalt: async () => {
    shared.saltReads += 1;
    if (shared.saltHangs) return new Promise<never>(() => {});
    if (shared.saltFailures-- > 0) throw new Error("sin sal");
    return Buffer.alloc(32);
  },
  createSharedLimiter: () => (shared.limiters++, async (scope: string, key: string, max: number, windowMs: number, now: number) => {
    shared.calls.push({ scope, key });
    if (shared.mode === "caida") throw new Error(`fallo con ${key}`);
    if (shared.mode === "sin-permiso") throw Object.assign(new Error(`denegado ${key}`), { code: 7 });
    if (shared.mode === "colgado") return new Promise<never>(() => {});
    if (shared.delay > 0) await new Promise((resolve) => setTimeout(resolve, shared.delay));
    const id = JSON.stringify([scope, key]);
    let window = shared.counts.get(id);
    if (window === undefined || now >= window.expiresAt) shared.counts.set(id, (window = { count: 0, expiresAt: now + windowMs }));
    if (window.count >= max) return { admitted: false, count: window.count, expiresAt: window.expiresAt };
    window.count += 1;
    // Se escribe, pero la confirmación no llega.
    if (shared.mode === "sin-confirmacion") throw new Error("sin confirmación");
    return { admitted: true, count: window.count, expiresAt: window.expiresAt };
  }),
}));

captureCleanContext();

const logged: string[] = [];

/** Otra instancia: sus ventanas locales empiezan vacías. */
const otherInstance = () => (globalThis as { __novusitiosAmbitos?: Map<string, unknown> }).__novusitiosAmbitos?.clear();

beforeEach(() => {
  vi.stubEnv("APP_ENV", "staging");
  shared.kind = "firestore";
  shared.mode = "normal";
  shared.counts.clear();
  shared.delay = 0;
  shared.calls.length = 0;
  logged.length = 0;
  shared.saltFailures = 0;
  shared.saltReads = 0;
  shared.saltHangs = false;
  shared.limiters = 0;
  shared.createClient.mockClear();
  newProcess();
  otherInstance();
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.join(" ")));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Sin cliente, sal, pendientes ni cortacircuito de la prueba anterior. */
const newProcess = () => delete (globalThis as { [key: symbol]: unknown })[Symbol.for("novusitios.limite.compartido")];

const WINDOW = 600_000;
const warnings = () => logged.filter((line) => line.includes('"WARNING"'));
const degraded = (causa: string) => JSON.stringify({ severity: "WARNING", message: "Límite compartido no disponible: vale el límite de la instancia", causa });
const line = (severity: string, message: string, tenantId: string) => JSON.stringify({ severity, message, tenantId });

describe("permitirCompartido", () => {
  it("con la sal fallando, un solo cliente y una sola lectura en curso; luego se reintenta con el mismo cliente", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    shared.saltFailures = 1;
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => permitirCompartido("s:demo-a", `${i}`, 5, WINDOW)));
    expect(results).toEqual(Array(10).fill(true));
    expect([shared.createClient.mock.calls.length, shared.saltReads, shared.calls.length]).toEqual([1, 1, 0]);
    vi.advanceTimersByTime(5_000);
    expect(await permitirCompartido("s:demo-a", "a", 5, WINDOW)).toBe(true);
    expect([shared.createClient.mock.calls.length, shared.saltReads, shared.calls.length]).toEqual([1, 2, 1]);
    expect(shared.createClient).toHaveBeenLastCalledWith({ databaseId: "plataforma-estado", env: "staging" });
  });

  it("con Firestore colgado, nunca hay más de 100 operaciones pendientes y con el corte abierto ninguna nueva", async () => {
    await permitirCompartido("s:demo-a", "previa", 5, WINDOW);
    shared.calls.length = 0;
    shared.mode = "colgado";
    vi.useFakeTimers();
    const burst = (name: string, size: number) => Promise.all(Array.from({ length: size }, (_, i) => permitirCompartido("s:demo-a", `${name}-${i}`, 5, WINDOW)));
    const first = burst("a", 500);
    await vi.advanceTimersByTimeAsync(0);
    expect(shared.calls).toHaveLength(100);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await first).toEqual(Array(500).fill(true));
    expect(await burst("b", 500)).toEqual(Array(500).fill(true));
    // Vencida la pausa, las 100 siguen sin respuesta: tampoco sale el sondeo.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await burst("c", 10)).toEqual(Array(10).fill(true));
    expect(shared.calls).toHaveLength(100);
  });

  it("admite 600 cuentas compartidas por minuto e instancia; por encima, solo local con un WARNING", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let next = 0;
    const call = () => permitirCompartido("s:demo-a", `${next++}`, 5, WINDOW);
    for (let i = 0; i < 650; i++) expect(await call()).toBe(true);
    expect(shared.calls).toHaveLength(600);
    expect(warnings()).toEqual([degraded("tope")]);
    vi.advanceTimersByTime(60_000);
    await call();
    expect(shared.calls).toHaveLength(601);
  });

  it("tras un fallo solo cuenta local durante la pausa, que se duplica hasta 60 s, y sondea con una sola operación", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let next = 0;
    const burst = () => Promise.all(Array.from({ length: 5 }, () => permitirCompartido("s:demo-a", `${next++}`, 5, WINDOW)));
    shared.mode = "caida";
    await permitirCompartido("s:demo-a", "primera", 5, WINDOW);
    expect(shared.calls).toHaveLength(1);
    let expected = 1;
    for (const pause of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
      vi.advanceTimersByTime(pause - 1);
      await burst();
      expect(shared.calls).toHaveLength(expected);
      vi.advanceTimersByTime(1);
      await burst();
      expect(shared.calls).toHaveLength(++expected);
    }
    shared.mode = "normal";
    vi.advanceTimersByTime(60_000);
    await burst();
    expect(shared.calls).toHaveLength(++expected);
    await burst();
    expect(shared.calls).toHaveLength(expected + 5);
  });

  it("con el almacén en memoria no cuenta fuera de la instancia", async () => {
    shared.kind = "memoria";
    expect(await permitirCompartido("s:demo-a", "a", 1, WINDOW)).toBe(true);
    expect(await permitirCompartido("s:demo-a", "a", 1, WINDOW)).toBe(false);
    expect(shared.calls).toEqual([]);
  });

  it("suma entre instancias y lo que rechaza el límite local no gasta escrituras", async () => {
    const call = () => permitirCompartido("s:demo-a", "a", 2, WINDOW);
    expect([await call(), await call(), await call()]).toEqual([true, true, false]);
    expect(shared.calls).toHaveLength(2);
    otherInstance();
    expect(await call()).toBe(false);
    expect(shared.calls).toHaveLength(3);
  });

  it("la ventana local no sobrevive a la compartida: B vuelve a admitir cuando vence la que abrió A", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const call = () => permitirCompartido("s:demo-a", "a", 3, WINDOW);
    for (let i = 0; i < 3; i++) expect(await call()).toBe(true);
    otherInstance();
    vi.advanceTimersByTime(9 * 60_000);
    for (let i = 0; i < 4; i++) expect(await call()).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect(await call()).toBe(true);
  });

  it("si Firestore falla vale el límite local, con un WARNING por ventana y sin la clave", async () => {
    shared.mode = "caida";
    const call = () => permitirCompartido("s:demo-a", "192.0.2.99", 3, WINDOW);
    expect([await call(), await call(), await call(), await call()]).toEqual([true, true, true, false]);
    expect(warnings()).toEqual([degraded("otro"), degraded("corte")]);
    expect(logged.join()).not.toContain("192.0.2.99");
  });

  it("si Firestore tarda más de 1 s vale el límite local", async () => {
    shared.mode = "colgado";
    vi.useFakeTimers();
    let result: boolean | undefined;
    const call = permitirCompartido("s:demo-a", "a", 3, WINDOW).then((value) => (result = value));
    await vi.advanceTimersByTimeAsync(999);
    expect(result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(await call).toBe(true);
    expect(warnings()).toEqual([degraded("plazo")]);
  });
});

describe("respuesta tardía", () => {
  async function late(max: number, onWindow: (count: number, expiresAt: number) => void) {
    vi.useFakeTimers();
    shared.delay = 3_000;
    const call = permitirCompartido("s:demo-a", "a", max, WINDOW, onWindow);
    await vi.advanceTimersByTimeAsync(1_000);
    return call;
  }

  it("la admitida por plazo se cuenta una sola vez cuando la escritura llega", async () => {
    await preloadSharedLimit();
    const seen = vi.fn();
    expect(await late(5, seen)).toBe(true);
    expect(shared.counts.size).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...shared.counts.values()].map(({ count }) => count)).toEqual([1]);
    expect(shared.calls).toHaveLength(1);
    expect(seen.mock.calls.map(([count]) => count)).toEqual([1]);
  });

  it("un rechazo tardío se ignora: no cambia la ventana local ni vuelve a avisar", async () => {
    await preloadSharedLimit();
    shared.counts.set(JSON.stringify(["s:demo-a", "a"]), { count: 5, expiresAt: Date.now() + 60_000 });
    const seen = vi.fn();
    expect(await late(5, seen)).toBe(true);
    const { expiresAt } = localWindow("s:demo-a", "a")!;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(localWindow("s:demo-a", "a")!.expiresAt).toBe(expiresAt);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("ráfaga sobre una misma clave con Firestore sin responder", () => {
  async function burst(separateInstances: boolean) {
    await preloadSharedLimit();
    shared.mode = "colgado";
    vi.useFakeTimers();
    const calls = Array.from({ length: 200 }, () => {
      if (separateInstances) otherInstance();
      return permitirCompartido("s:demo-a", "a", 5, WINDOW);
    });
    await vi.advanceTimersByTimeAsync(1_000);
    return (await Promise.all(calls)).filter(Boolean).length;
  }

  it("en una instancia pasan 5 de 200: el tope local", async () => {
    expect(await burst(false)).toBe(5);
  });

  it("con las ventanas locales separadas pasan las 200: el tope vale por instancia", async () => {
    expect(await burst(true)).toBe(200);
  });
});

describe("causas del aviso", () => {
  it("permiso y sal tienen su código, cada causa con su cupo, sin el mensaje del error", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    shared.saltFailures = 1;
    await permitirCompartido("s:demo-a", "192.0.2.50", 9, WINDOW);
    await permitirCompartido("s:demo-a", "192.0.2.50", 9, WINDOW);
    expect(warnings()).toEqual([degraded("sal"), degraded("corte")]);
    vi.advanceTimersByTime(5_000);
    shared.mode = "sin-permiso";
    await permitirCompartido("s:demo-a", "192.0.2.50", 9, WINDOW);
    expect(warnings()).toEqual([degraded("sal"), degraded("corte"), degraded("permiso")]);
    expect(logged.join()).not.toMatch(/192\.0\.2\.50|denegado|sin sal/);
  });
});

describe("precarga", () => {
  it("la primera cuenta tras la precarga no carga nada nuevo", async () => {
    await preloadSharedLimit();
    const loaded = () => [shared.createClient.mock.calls.length, shared.saltReads, shared.limiters];
    expect(loaded()).toEqual([1, 1, 1]);
    expect(await permitirCompartido("s:demo-a", "a", 5, WINDOW)).toBe(true);
    expect(loaded()).toEqual([1, 1, 1]);
    expect(shared.calls).toHaveLength(1);
  });

  it("`register` la lanza sin esperarla, aunque Firestore no responda", async () => {
    shared.saltHangs = true;
    expect(register()).toBeUndefined();
    await vi.waitFor(() => expect(shared.saltReads).toBe(1));
  });

  it("si falla, no lanza y deja la causa; la solicitud siguiente reintenta", async () => {
    shared.saltFailures = 1;
    await expect(preloadSharedLimit()).resolves.toBeUndefined();
    expect(warnings()).toEqual([degraded("sal")]);
    await permitirCompartido("s:demo-a", "a", 5, WINDOW);
    expect(shared.calls).toHaveLength(1);
  });

  it.each([
    ["con el almacén en memoria", "memoria", "staging"],
    ["en producción", "firestore", "production"],
  ] as const)("%s no carga nada", async (_name, kind, env) => {
    shared.kind = kind;
    vi.stubEnv("APP_ENV", env);
    await preloadSharedLimit();
    expect(shared.createClient).not.toHaveBeenCalled();
  });
});

type Init = { host?: string; ip?: string; method?: string; headers?: Record<string, string> };

function request(path: string, body: unknown, { host = "demo-a.example", ip = "198.51.100.1", method = "POST", headers = {} }: Init = {}) {
  return new Request(`http://interno.invalid${path}`, {
    method,
    headers: { host, origin: `https://${host}`, "content-type": "application/json", "x-forwarded-for": ip, ...headers },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
}

const message = { blockId: "contact-block", name: "Persona Inventada", email: "persona@correo.example", message: "Mensaje ficticio de prueba." };
const send = (i: number, host = "demo-a.example") => contact(request("/api/contacto/", message, { host, ip: `203.0.113.${i}` }));

/** Gasta el cupo de A desde «instancias» distintas, para que el límite local nunca intervenga. */
async function fillTenant() {
  for (let i = 1; i <= 60; i++) {
    otherInstance();
    expect((await send(i)).status).toBe(201);
  }
}

describe("rutas con el límite compartido", () => {
  it("todo ámbito compartido lleva el comercio del Host", async () => {
    const context = { params: Promise.resolve({ ref: "x" }) };
    for (const host of ["demo-a.example", "demo-c.example"]) {
      shared.calls.length = 0;
      await send(1, host);
      await quote(request("/api/carrito/cotizar/", { items: [] }, { host }));
      await createOrder(request("/api/pedidos/", {}, { host }));
      await readOrder(request("/api/pedidos/x/", {}, { host, method: "GET" }), context);
      await payOrder(request("/api/pedidos/x/simular-pago/", {}, { host }), context);
      const tenant = host.split(".")[0];
      expect(shared.calls.map(({ scope }) => scope)).toEqual(["contacto", "contacto-total", "cotizar", "pedidos", "pedidos", "pedidos"].map((name) => `${name}:${tenant}`));
    }
  });

  it("el cupo de A se suma entre instancias y no afecta a C", async () => {
    await fillTenant();
    otherInstance();
    expect((await send(61)).status).toBe(429);
    expect((await send(62, "demo-c.example")).status).toBe(201);
  });

  const near = line("WARNING", "Tope de mensajes de contacto al 80 %", "demo-a");
  const full = line("ERROR", "Tope de mensajes de contacto alcanzado", "demo-a");
  const times = (entry: string) => logged.filter((found) => found === entry).length;

  it("avisa al 80 % con un WARNING y al llegar al mensaje 60 con un ERROR, una vez por ventana", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const window of [1, 2]) {
      for (let i = 1; i <= 47; i++) await send(i);
      expect([times(near), times(full)]).toEqual([window - 1, window - 1]);
      for (let i = 48; i <= 59; i++) await send(i);
      expect([times(near), times(full)]).toEqual([window, window - 1]);
      expect((await send(60)).status).toBe(201);
      expect([times(near), times(full)]).toEqual([window, window]);
      for (const i of [61, 62]) expect((await send(i)).status).toBe(429);
      expect([times(near), times(full)]).toEqual([window, window]);
      vi.advanceTimersByTime(WINDOW);
    }
    expect(warnings().filter((entry) => entry.includes("alcanzado"))).toEqual([]);
  });

  it("el aviso del 80 % no se pierde si falla la confirmación del mensaje 48", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fromAnother = (i: number) => (otherInstance(), send(i));
    for (let i = 1; i <= 47; i++) await fromAnother(i);
    shared.mode = "sin-confirmacion";
    await fromAnother(48);
    expect(times(near)).toBe(0);
    shared.mode = "normal";
    vi.advanceTimersByTime(5_000);
    await fromAnother(49);
    expect(times(near)).toBe(1);
    await send(50);
    await send(51);
    expect(times(near)).toBe(1);
  });

  it("con Firestore caído, el tope local del comercio sigue rechazando", async () => {
    shared.mode = "caida";
    for (let i = 1; i <= 60; i++) expect((await send(i)).status).toBe(201);
    expect((await send(61)).status).toBe(429);
    expect(logged).toContain(line("ERROR", "Tope de mensajes de contacto alcanzado", "demo-a"));
  });
});

// Una prueba por cada expresión de ámbito de las rutas: si alguna perdiera el comercio, agotar la de A rechazaría a C.
describe("aislamiento de cada ámbito", () => {
  const context = { params: Promise.resolve({ ref: "x" }) };
  it.each([
    ["contacto", 5, (host: string) => contact(request("/api/contacto/", message, { host }))],
    ["cotizar", 120, (host: string) => quote(request("/api/carrito/cotizar/", { items: [] }, { host }))],
    ["pedidos (crear)", 6, (host: string) => createOrder(request("/api/pedidos/", {}, { host }))],
    ["pedidos (leer)", 60, (host: string) => readOrder(request("/api/pedidos/x/", {}, { host, method: "GET" }), context)],
    ["pedidos (pagar)", 10, (host: string) => payOrder(request("/api/pedidos/x/simular-pago/", {}, { host }), context)],
  ])("%s: el cupo de A no afecta a C", async (_name, max, call) => {
    const next = (host: string) => (otherInstance(), call(host));
    for (let i = 0; i < max; i++) expect((await next("demo-a.example")).status).not.toBe(429);
    expect((await next("demo-a.example")).status).toBe(429);
    expect((await next("demo-c.example")).status).not.toBe(429);
  });
});
