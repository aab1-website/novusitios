import { captureCleanContext } from "./lib/contexto-limpio";

/** Next lo llama una vez, antes de atender peticiones: aquí no hay contexto de ninguna. */
export function register(): void {
  captureCleanContext();
}
