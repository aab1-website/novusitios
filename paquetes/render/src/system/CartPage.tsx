import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

/** Carrito: título y estado vacío. PLAN: el carrito real (productos, cantidades, cotización) llega en el bloque 4 (DP3). */
export function CartPage({ ctx }: { ctx: RenderContext }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system="cart" className="contenedor py-14">
        <h1 className="titulo-seccion mb-10">{ctx.site.systemPages.cart.title}</h1>
        <p className="text-center">{PLATFORM_TEXTS.cartEmpty}</p>
      </section>
    </>
  );
}

/** Pago: título y estado vacío. PLAN: el formulario de pago y el cobro llegan en el bloque 4 (DP3). */
export function CheckoutPage({ ctx }: { ctx: RenderContext }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system="checkout" className="contenedor py-14">
        <h1 className="titulo-seccion mb-10">{ctx.site.systemPages.checkout.title}</h1>
        <p className="text-center">{PLATFORM_TEXTS.checkoutEmpty}</p>
      </section>
    </>
  );
}
