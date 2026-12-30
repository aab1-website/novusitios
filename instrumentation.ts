import { captureCleanContext } from "./lib/contexto-limpio";

/** Next lo llama una vez, antes de atender peticiones: aquí no hay contexto de ninguna. */
export function register(): void {
  captureCleanContext();
  if (process.env.NEXT_RUNTIME === "edge") return;
  // Sin esperar: el arranque no depende de Firestore.
  void import("./lib/http/limite-compartido").then((module) => module.preloadSharedLimit()).catch(() => {});
}
