"use client";

import { ORDER_REF_REGEX, ORDER_TOKEN_REGEX } from "@novusitios/esquema";
import { useEffect, useState, type ReactNode } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";
import { FakeQr } from "./FakeQr.tsx";

/** Pedido tal como lo entrega `/api/pedidos/`: los montos llegan ya formateados del servidor. */
export type OrderView = {
  ref: string;
  status: "pending_payment" | "paid" | "expired";
  lines: { slug: string; name: string; quantity: number; unitPriceLabel: string; subtotalLabel: string }[];
  totalLabel: string;
  payment: { simulated: boolean };
};

type Answer = { kind: "order"; order: OrderView } | { kind: "missing" } | { kind: "error" };

const STATUS = Object.freeze({ pending_payment: PLATFORM_TEXTS.orderPending, paid: PLATFORM_TEXTS.orderPaid, expired: PLATFORM_TEXTS.orderExpired });

/** Referencia (último segmento de la ruta) y token (fragmento) de la dirección del navegador. */
function orderAddress(): { ref: string; token: string } | null {
  const ref = location.pathname.split("/").filter(Boolean).at(-1) ?? "";
  const token = new URLSearchParams(location.hash.slice(1)).get("t") ?? "";
  return ORDER_REF_REGEX.test(ref) && ORDER_TOKEN_REGEX.test(token) ? { ref, token } : null;
}

/** Consulta el pedido o, con `pay`, simula su pago. */
async function requestOrder(pay: boolean): Promise<Answer | "expired"> {
  const address = orderAddress();
  if (address === null) return { kind: "missing" };
  try {
    const response = await fetch(`/api/pedidos/${address.ref}/${pay ? "simular-pago/" : ""}`, {
      // Todo POST a la API lleva cuerpo, para que declare su longitud.
      ...(pay ? { method: "POST", headers: { "content-type": "application/json", "x-pedido-token": address.token }, body: "{}" } : { method: "GET", headers: { "x-pedido-token": address.token } }),
      cache: "no-store",
    });
    if (response.status === 404) return { kind: "missing" };
    if (response.status === 409) return "expired";
    const data = response.ok ? ((await response.json()) as { order?: Partial<OrderView> }) : null;
    const order = data?.order;
    return order !== undefined && Array.isArray(order.lines) && typeof order.totalLabel === "string" ? { kind: "order", order: order as OrderView } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

/** Estado de un pedido de prueba. Sin sondeo automático: se actualiza cuando la persona lo pide. */
export function OrderStatusClient(): ReactNode {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    let current = true;
    void (async () => {
      const next = await requestOrder(false);
      if (current) setAnswer(next === "expired" ? { kind: "error" } : next);
    })();
    return () => {
      current = false;
    };
  }, [attempt]);

  async function pay() {
    setPaying(true);
    const next = await requestOrder(true);
    // Vencido: se vuelve a consultar para mostrar el estado que dice el servidor.
    if (next === "expired") setAttempt((n) => n + 1);
    else setAnswer(next);
    setPaying(false);
  }

  const order = answer?.kind === "order" ? answer.order : null;
  const pendingPayment = order?.status === "pending_payment";
  return (
    <div className="mx-auto max-w-3xl text-center">
      <p className="mb-6 font-semibold text-ink">{PLATFORM_TEXTS.testModeNotice}</p>
      <div role="status">
        {answer === null && <p>{PLATFORM_TEXTS.cartQuoting}</p>}
        {answer?.kind === "missing" && <p>{PLATFORM_TEXTS.orderNotFound}</p>}
        {answer?.kind === "error" && <p>{PLATFORM_TEXTS.errorFallbackBody}</p>}
        {order !== null && (
          <>
            <p>
              {PLATFORM_TEXTS.orderRef}: <strong>{order.ref}</strong>
            </p>
            <p className="text-[22px] text-ink">{STATUS[order.status]}</p>
          </>
        )}
      </div>
      {order !== null && (
        <>
          <ul className="mt-6 divide-y divide-line border-y border-line text-left">
            {order.lines.map((line) => (
              <li key={line.slug} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div className="min-w-48 flex-1">
                  <p className="text-ink">{line.name}</p>
                  <p className="text-[13px]">
                    {PLATFORM_TEXTS.cartUnitPrice}: {line.unitPriceLabel}
                  </p>
                </div>
                <p>
                  {PLATFORM_TEXTS.quantity}: {line.quantity}
                </p>
                <p className="min-w-28 text-right text-ink">{line.subtotalLabel}</p>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-right text-[22px] text-ink">
            {PLATFORM_TEXTS.orderTotal}: {order.totalLabel}
          </p>
          {pendingPayment && (
            <div className="mt-8">
              <FakeQr seed={order.ref} />
            </div>
          )}
        </>
      )}
      {answer !== null && answer.kind !== "missing" && (
        <div className="mt-8 flex flex-wrap justify-center gap-4">
          <button type="button" className="boton" onClick={() => setAttempt((n) => n + 1)}>
            {PLATFORM_TEXTS.orderRefresh}
          </button>
          {pendingPayment && order.payment.simulated && (
            <button type="button" className="boton-solido" disabled={paying} onClick={() => void pay()}>
              {PLATFORM_TEXTS.orderSimulatePay}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
