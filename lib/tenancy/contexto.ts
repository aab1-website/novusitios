import type { RenderEnv } from "@novusitios/render";
import type { TenantStore } from "./almacen";

declare const marca: unique symbol;

/**
 * Comercio de la petición. Lo fija el servidor: solo `resolucion.ts` lo construye; la marca impide armarlo como un objeto
 * cualquiera desde fuera de ese módulo.
 */
export type TenantContext = { readonly tenantId: string; readonly env: RenderEnv; readonly [marca]: true };

/** Instantánea de cada petición: el almacén con que se resolvió su comercio. */
const stores = new WeakMap<TenantContext, TenantStore>();

export function bindStore(ctx: TenantContext, store: TenantStore): void {
  stores.set(ctx, store);
}

/** Almacén ligado al contexto. Toda lectura del comercio pasa por aquí: así no mezcla versiones. */
export function storeOf(ctx: TenantContext): TenantStore {
  const store = stores.get(ctx);
  if (store === undefined) throw new Error("El contexto no tiene almacén");
  return store;
}
