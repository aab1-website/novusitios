// Límite de solicitudes entre instancias. Con `NOVUSITIOS_STORE=firestore`, además del límite local se cuenta en
// `plataforma-estado`; con `memoria` solo existe el local. El SDK se carga con `import()` solo si hace falta.

import type { SharedCount, SharedLimiter } from "@novusitios/almacen";
import { outsideRequest } from "../contexto-limpio";
import { storeKind } from "../tenancy/resolucion";
import { capWindow, localWindow, permitir } from "./limite";

/** Plazo total de la cuenta compartida: vencido, vale el resultado local. */
const DEADLINE_MS = 1_000;
const WARNING_WINDOW_MS = 10 * 60 * 1000;
/** Cuentas compartidas sin respuesta que admite la instancia: el SDK no permite cancelarlas. */
const MAX_PENDING = 100;
/** Techo de gasto: cuentas compartidas por instancia y minuto. Por encima, solo el límite local. */
const MAX_COUNTS_PER_MINUTE = 600;
/** Pausa del cortacircuito tras un fallo: se duplica con cada sondeo fallido, hasta el tope. */
const FIRST_PAUSE_MS = 5_000;
const MAX_PAUSE_MS = 60_000;

/** Código fijo de por qué se usa solo el límite local: el mensaje del error no se registra. */
type Cause = "plazo" | "permiso" | "sal" | "tope" | "corte" | "otro";

class Degraded extends Error {
  constructor(readonly causa: Cause) {
    super(causa);
  }
}

/** Código gRPC PERMISSION_DENIED. */
const PERMISSION_DENIED = 7;
const isDenied = (error: unknown) => (error as { code?: unknown } | null)?.code === PERMISSION_DENIED;

function causeOf(error: unknown): Cause {
  if (error instanceof Degraded) return error.causa;
  return isDenied(error) ? "permiso" : "otro";
}

/** Un WARNING por causa y ventana. */
function warn(causa: Cause): void {
  if (!permitir("aviso-limite-compartido", causa, 1, WARNING_WINDOW_MS)) return;
  console.warn(JSON.stringify({ severity: "WARNING", message: "Límite compartido no disponible: vale el límite de la instancia", causa }));
}

type Sdk = typeof import("@novusitios/almacen");
type State = {
  /** Un cliente y una lectura de la sal, compartidos por todas las solicitudes. */
  client?: Promise<{ sdk: Sdk; db: ReturnType<Sdk["createClient"]> }>;
  limiter?: Promise<SharedLimiter>;
  pending: number;
  /** 0: cortacircuito cerrado. */
  pause: number;
  resumeAt: number;
  probing: boolean;
};

/** En `globalThis`: `instrumentation.ts` y las rutas pueden cargar copias distintas de este módulo. */
const STATE = Symbol.for("novusitios.limite.compartido");

function state(): State {
  const scope = globalThis as { [STATE]?: State };
  return (scope[STATE] ??= { pending: 0, pause: 0, resumeAt: 0, probing: false });
}

// Cada llamada al SDK va en `outsideRequest`: no puede correr dentro del contexto de la petición (`contexto-limpio.ts`).
async function connect(): Promise<{ sdk: Sdk; db: ReturnType<Sdk["createClient"]> }> {
  const env = process.env.APP_ENV;
  if (env !== "local" && env !== "staging" && env !== "production") throw new Error("APP_ENV no es válido");
  const sdk = await outsideRequest(() => import("@novusitios/almacen"));
  return { sdk, db: outsideRequest(() => sdk.createClient({ databaseId: sdk.STATE_DATABASE, env })) };
}

/**
 * El único cliente de `plataforma-estado` del proceso, compartido por los límites y los pedidos de prueba; si no se pudo
 * crear, no se conserva.
 */
export function stateClient(current: State = state()): NonNullable<State["client"]> {
  if (current.client === undefined) {
    current.client = connect();
    current.client.catch(() => (current.client = undefined));
  }
  return current.client;
}

/** Un limitador por proceso; lo que no se pudo crear no se conserva. */
function sharedLimiter(current: State): Promise<SharedLimiter> {
  if (current.limiter === undefined) {
    current.limiter = stateClient(current).then(async ({ sdk, db }) => {
      const salt = await outsideRequest(() => sdk.readSharedSalt(db)).catch((error: unknown) => {
        throw new Degraded(isDenied(error) ? "permiso" : "sal");
      });
      return sdk.createSharedLimiter(db, { salt });
    });
    current.limiter.catch(() => (current.limiter = undefined));
  }
  return current.limiter;
}

/**
 * Carga el SDK, el cliente y la sal antes de la primera solicitud, para que esta no venza el plazo. La llama
 * `instrumentation.ts` sin esperarla; no falla si Firestore no responde.
 */
export async function preloadSharedLimit(): Promise<void> {
  try {
    // En producción el almacén sigue vacío: ningún host llega a contar.
    if (storeKind() !== "firestore" || process.env.APP_ENV === "production") return;
    await sharedLimiter(state());
  } catch (error) {
    warn(causeOf(error));
  }
}

function within<T>(promise: Promise<T>, millis: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Degraded("plazo")), millis);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * Cuenta en Firestore, con plazo, tope de operaciones pendientes y cortacircuito: tras un fallo no se consulta durante la
 * pausa, y al terminar una sola operación comprueba si ya responde. Rechaza la promesa si no se consultó o no respondió.
 */
async function countShared(scope: string, key: string, max: number, windowMs: number, now: number): Promise<SharedCount> {
  const current = state();
  if (current.pause > 0 && (now < current.resumeAt || current.probing)) throw new Degraded("corte");
  if (current.pending >= MAX_PENDING) throw new Degraded("tope");
  if (!permitir("cuentas-compartidas", "total", MAX_COUNTS_PER_MINUTE, 60_000, now)) throw new Degraded("tope");
  const probe = current.pause > 0;
  if (probe) current.probing = true;
  current.pending += 1;
  const operation = sharedLimiter(current).then((limit) => outsideRequest(() => limit(scope, key, max, windowMs, now)));
  const settled = () => void (current.pending -= 1);
  operation.then(settled, settled);
  try {
    const result = await within(operation, DEADLINE_MS);
    if (probe) current.pause = 0;
    return result;
  } catch (error) {
    // Los fallos de operaciones anteriores al corte no alargan la pausa.
    if (probe || current.pause === 0) {
      current.pause = current.pause === 0 ? FIRST_PAUSE_MS : Math.min(current.pause * 2, MAX_PAUSE_MS);
      current.resumeAt = Date.now() + current.pause;
    }
    throw error;
  } finally {
    if (probe) current.probing = false;
  }
}

/**
 * Como `permitir`, y además entre instancias. `scope` lleva siempre el comercio, fijado por el servidor. El límite local va
 * primero: lo que rechaza no gasta escrituras, y su ventana se ajusta al vencimiento de la compartida. Si Firestore falla o
 * tarda más del plazo, vale el resultado local y queda un WARNING por ventana, sin la clave ni el error.
 *
 * `onWindow` solo se llama con el almacén compartido, con la cuenta de la ventana y su vencimiento: la compartida o, si no
 * se consultó o no respondió, la local.
 */
export async function permitirCompartido(scope: string, key: string, max: number, windowMs: number, onWindow?: (count: number, expiresAt: number) => void): Promise<boolean> {
  const now = Date.now();
  const local = permitir(scope, key, max, windowMs, now);
  if (storeKind() === "memoria") return local;
  const window = localWindow(scope, key)!;
  if (!local) {
    onWindow?.(max, window.expiresAt);
    return false;
  }
  try {
    const shared = await countShared(scope, key, max, windowMs, now);
    capWindow(scope, key, shared.expiresAt);
    onWindow?.(shared.count, shared.expiresAt);
    return shared.admitted;
  } catch (error) {
    warn(causeOf(error));
    onWindow?.(window.count, window.expiresAt);
    return true;
  }
}
