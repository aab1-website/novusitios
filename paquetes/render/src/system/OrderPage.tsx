import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { HeaderSpacer } from "../layout/HeaderSpacer.tsx";
import { OrderStatusClient } from "../shop/OrderStatusClient.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

/**
 * Confirmación de un pedido de prueba: un armazón **sin ningún dato del pedido**, porque se guarda en caché. El navegador lee
 * la referencia y el token de su propia dirección y pide el resto a la API.
 */
export function OrderPage({ ctx }: { ctx: RenderContext }): ReactNode {
  return (
    <>
      <HeaderSpacer />
      <section data-system="order" className="contenedor py-14">
        <h1 className="titulo-seccion mb-10">{ctx.site.systemPages.order.title}</h1>
        <noscript>
          <p className="mb-6 text-center">{PLATFORM_TEXTS.paymentNeedsJavascript}</p>
        </noscript>
        <OrderStatusClient />
      </section>
    </>
  );
}
