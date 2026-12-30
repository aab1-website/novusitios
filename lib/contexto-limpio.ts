import { AsyncLocalStorage } from "node:async_hooks";

// Contexto asíncrono ajeno a toda petición. Cache Components sigue con `AsyncLocalStorage` lo que hace cada render y aborta
// la página si ahí se piden datos aleatorios o la hora, como hace el SDK de Firestore al leer. Lo que se ejecuta con
// `outsideRequest` no hereda ese seguimiento. La instantánea se toma al arrancar el servidor (`instrumentation.ts`).

type Run = <T>(task: () => T) => T;

const KEY = Symbol.for("novusitios.contexto.limpio");
const scope = globalThis as { [KEY]?: Run };

/** Guarda el contexto actual como el limpio: se llama fuera de cualquier petición. */
export function captureCleanContext(): void {
  scope[KEY] ??= AsyncLocalStorage.snapshot() as unknown as Run;
}

/** Ejecuta la tarea en el contexto de arranque. Sin instantánea (pruebas, guiones), en el actual. */
export function outsideRequest<T>(task: () => T): T {
  const run = scope[KEY];
  return run === undefined ? task() : run(task);
}
