import type { SystemRouteKey } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";

/** Título de las rutas fijas de sistema, o `null` si la ruta no se dibuja todavía. */
export function systemPageTitle(ctx: Pick<RenderContext, "site">, key: SystemRouteKey): string | null {
  const sp = ctx.site.systemPages;
  switch (key) {
    case "shop":
      return sp.shop.title;
    case "cart":
      return sp.cart.title;
    case "checkout":
      return sp.checkout.title;
    case "search":
      return sp.search.title;
    default:
      return null;
  }
}

/**
 * PLAN: dibujo provisional del PR C: solo el título de la ruta de sistema. Las vistas de tienda, producto,
 * categoría, búsqueda, carrito y pago son del PR E; las rutas con identificador y la del pedido responden 404 hasta entonces.
 */
export function SystemPlaceholder({ title, routeKey }: { title: string; routeKey: SystemRouteKey }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system={routeKey} className="contenedor py-28 text-center">
        <h1 className="text-[34px] uppercase">{title}</h1>
      </section>
    </>
  );
}
