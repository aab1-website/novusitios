import { AsyncLocalStorage } from "node:async_hooks";

// Contexto asíncrono ajeno a toda petición. Cache Components sigue con `AsyncLocalStorage` lo que hace cada render y aborta
// la página si ahí se piden datos aleatorios o la hora, como hace el SDK de Firestore al leer. Lo que se ejecuta con
// `outsideRequest` no hereda ese seguimiento. La instantánea se toma al arrancar el servidor (`instrumentation.ts`).

type Run = <T>(task: () => T) => T;

const KEY = Symbol.for("novusitios.contexto.limpio");
const scope = globalThis as { [KEY]?: Run };
let reported = false;

/** Guarda el contexto actual como el limpio: se llama fuera de cualquier petición. */
export function captureCleanContext(): void {
  scope[KEY] ??= AsyncLocalStorage.snapshot() as unknown as Run;
}

/** Indica si el contexto de arranque se capturó; sin él, la sonda de salud falla con el almacén de Firestore. */
export function hasCleanContext(): boolean {
  return scope[KEY] !== undefined;
}

/**
 * Ejecuta la tarea en el contexto de arranque. Sin él solo queda el actual: se registra un ERROR, una vez, porque dentro de
 * un render la página fallaría.
 */
export function outsideRequest<T>(task: () => T): T {
  const run = scope[KEY];
  if (run !== undefined) return run(task);
  if (!reported) {
    reported = true;
    console.error(JSON.stringify({ severity: "ERROR", message: "Sin contexto de arranque: la lectura corre dentro de la petición", causa: "contexto" }));
  }
  return task();
}
