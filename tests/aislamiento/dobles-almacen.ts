// Dobles del almacén para las pruebas de versión e instantánea.
import type { TenantStore } from "@/lib/tenancy/almacen";

/** La misma versión en A y C: así la ruta interna solo los separa por el identificador. */
const SAME_VERSION = "a".repeat(64);
const SHARED = new Set(["demo-a", "demo-c"]);

export function sameVersionStore(original: TenantStore): TenantStore {
  const forced = (id: string) => SHARED.has(id) && original.byId(id) !== null;
  const store: TenantStore = {
    ...original,
    version: (id) => (forced(id) ? SAME_VERSION : original.version(id)),
    at: (id, version) => (forced(id) ? (version === SAME_VERSION ? store : null) : original.at(id, version) === null ? null : store),
  };
  return store;
}
