// Límite de solicitudes entre instancias. Con `NOVUSITIOS_STORE=firestore`, además del límite local se cuenta en
// `plataforma-estado`; con `memoria` solo existe el local. El SDK se carga con `import()` solo si hace falta.

import type { SharedLimiter } from "@novusitios/almacen";
import { outsideRequest } from "../contexto-limpio";
import { storeKind } from "../tenancy/resolucion";
import { capWindow, localWindow, permitir } from "./limite";

/** Plazo total de la cuenta compartida: vencido, vale el resultado local. */
const DEADLINE_MS = 1_000;
const WARNING_WINDOW_MS = 10 * 60 * 1000;

let limiter: Promise<SharedLimiter> | undefined;

async function createLimiter(): Promise<SharedLimiter> {
  const env = process.env.APP_ENV;
  if (env !== "local" && env !== "staging" && env !== "production") throw new Error("APP_ENV no es válido");
  const { createClient, createSharedLimiter, readSharedSalt, STATE_DATABASE } = await import("@novusitios/almacen");
  const db = createClient({ databaseId: STATE_DATABASE, env });
  return createSharedLimiter(db, { salt: await readSharedSalt(db) });
}

/** Un limitador por proceso; uno que no se pudo crear no se conserva. */
function sharedLimiter(): Promise<SharedLimiter> {
  if (limiter === undefined) {
    limiter = createLimiter();
    limiter.catch(() => (limiter = undefined));
  }
  return limiter;
}

function within<T>(promise: Promise<T>, millis: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Plazo agotado")), millis);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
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
    // El SDK no puede correr dentro del contexto de la petición (ver `contexto-limpio.ts`).
    const shared = await within(
      outsideRequest(() => sharedLimiter().then((limit) => limit(scope, key, max, windowMs, now))),
      DEADLINE_MS,
    );
    capWindow(scope, key, shared.expiresAt);
    onWindow?.(shared.count, shared.expiresAt);
    return shared.admitted;
  } catch {
    if (permitir("aviso-limite-compartido", "fallo", 1, WARNING_WINDOW_MS)) {
      console.warn(JSON.stringify({ severity: "WARNING", message: "Límite compartido no disponible: vale el límite de la instancia" }));
    }
    onWindow?.(window.count, window.expiresAt);
    return true;
  }
}
