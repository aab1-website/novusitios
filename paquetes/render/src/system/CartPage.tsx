import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { CheckoutFormClient } from "../shop/CheckoutFormClient.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { CartView } from "./CartView.tsx";

/** Carrito: título y, en el navegador, los productos elegidos con la cotización del servidor. */
export function CartPage({ ctx }: { ctx: RenderContext }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system="cart" className="contenedor py-14">
        {/* `tabIndex`: recibe el foco al quitar la última línea. */}
        <h1 className="titulo-seccion mb-10" tabIndex={-1}>
          {ctx.site.systemPages.cart.title}
        </h1>
        <CartView mode="cart" emptyText={PLATFORM_TEXTS.cartEmpty} checkoutHref={ctx.site.routes.checkout} />
      </section>
    </>
  );
}

/**
 * Pago: título y resumen de la cotización. Con el pago de prueba habilitado, el formulario del pedido; si no, el aviso de que
 * aún no se cobra, sin pedir datos personales.
 */
export function CheckoutPage({ ctx }: { ctx: RenderContext }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system="checkout" className="contenedor py-14">
        <h1 className="titulo-seccion mb-10">{ctx.site.systemPages.checkout.title}</h1>
        <CartView mode="summary" emptyText={PLATFORM_TEXTS.checkoutEmpty} checkoutHref={ctx.site.routes.checkout} />
        {ctx.features?.testPayments === true ? (
          <>
            <noscript>
              <p className="mt-10 text-center">{PLATFORM_TEXTS.paymentNeedsJavascript}</p>
            </noscript>
            <CheckoutFormClient orderPrefix={ctx.site.routes.orderPrefix} />
          </>
        ) : (
          <p className="mt-10 text-center">{PLATFORM_TEXTS.checkoutUnavailable}</p>
        )}
      </section>
    </>
  );
}
