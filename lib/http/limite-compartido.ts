// Límite de solicitudes entre instancias. Con `NOVUSITIOS_STORE=firestore`, además del límite local se cuenta en
// `plataforma-estado`; con `memoria` solo existe el local. El SDK se carga con `import()` solo si hace falta.

import type { SharedLimiter } from "@novusitios/almacen";
import { outsideRequest } from "../contexto-limpio";
import { storeKind } from "../tenancy/resolucion";
import { permitir } from "./limite";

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
 * primero: lo que rechaza no gasta escrituras. Si Firestore falla o tarda más del plazo, vale el resultado local y queda un
 * WARNING por ventana, sin la clave ni el error. `onCount` solo se llama con la cuenta compartida.
 */
export async function permitirCompartido(scope: string, key: string, max: number, windowMs: number, onCount?: (count: number) => void): Promise<boolean> {
  const now = Date.now();
  if (!permitir(scope, key, max, windowMs, now)) return false;
  if (storeKind() === "memoria") return true;
  try {
    // El SDK no puede correr dentro del contexto de la petición (ver `contexto-limpio.ts`).
    return await within(
      outsideRequest(() => sharedLimiter().then((limit) => limit(scope, key, max, windowMs, now, onCount))),
      DEADLINE_MS,
    );
  } catch {
    if (permitir("aviso-limite-compartido", "fallo", 1, WARNING_WINDOW_MS)) {
      console.warn(JSON.stringify({ severity: "WARNING", message: "Límite compartido no disponible: vale el límite de la instancia" }));
    }
    return true;
  }
}
