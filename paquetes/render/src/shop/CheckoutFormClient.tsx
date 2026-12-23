"use client";

import { useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";
import { clearCart, getCart, getServerCart, subscribeCart } from "./cartStore.ts";

const ORDER_URL = "/api/pedidos/";

type Issue = { slug: string; message: string };
type Problem = { message: string; issues: Issue[] };
type Answer = { order?: { ref?: unknown }; token?: unknown; issues?: unknown };

/** Problemas de productos de una respuesta 409; vacío si no los trae. */
function productIssues(data: Answer): Issue[] {
  return Array.isArray(data.issues) ? (data.issues as Issue[]).filter((i) => typeof i?.slug === "string" && typeof i.message === "string") : [];
}

/**
 * Datos ficticios del comprador y confirmación del pedido de prueba. Envía solo productos y cantidades: los montos los decide
 * el servidor.
 */
export function CheckoutFormClient({ orderPrefix }: { orderPrefix: string }): ReactNode {
  const items = useSyncExternalStore(subscribeCart, getCart, getServerCart);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const busy = useRef(false);
  /** Clave del último envío sin respuesta definitiva: un reintento idéntico la reutiliza y no duplica el pedido. */
  const pending = useRef<{ body: string; key: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    const form = new FormData(event.currentTarget);
    const body = JSON.stringify({
      items: items.map(({ slug, quantity }) => ({ slug, quantity })),
      customer: { name: form.get("name"), email: form.get("email"), phone: form.get("phone") },
    });
    // Cualquier cambio del formulario o del carrito es otro pedido, con otra clave.
    if (pending.current?.body !== body) pending.current = { body, key: crypto.randomUUID() };
    setSending(true);
    setProblem(null);
    let failure: Problem = { message: PLATFORM_TEXTS.orderError, issues: [] };
    try {
      const response = await fetch(ORDER_URL, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": pending.current.key }, body });
      // Primero se lee el cuerpo: si llega cortado (también con un 201), la clave se conserva y el reintento no duplica.
      const data = (await response.json()) as Answer;
      if (!response.ok && response.status < 500) pending.current = null;
      if (response.ok && typeof data.order?.ref === "string" && typeof data.token === "string") {
        pending.current = null;
        // El token va en el fragmento, que no llega al servidor, a sus registros ni a `Referer`. Navegación completa a
        // propósito: la página del pedido lee la referencia y el token de la dirección del navegador.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        location.assign(`${orderPrefix}${data.order.ref}/#t=${data.token}`);
        clearCart();
        return;
      }
      const issues = productIssues(data);
      if (response.status === 409 && issues.length > 0) failure = { message: PLATFORM_TEXTS.orderCartChanged, issues };
    } catch {
      // Sin conexión o respuesta ilegible: se puede reintentar con la misma clave.
    }
    setProblem(failure);
    setSending(false);
    busy.current = false;
  }

  if (items.length === 0 && !sending) return null;
  return (
    <form method="post" noValidate={false} onSubmit={submit} className="mx-auto mt-10 max-w-md space-y-5">
      <p className="text-center font-semibold text-ink">{PLATFORM_TEXTS.testModeNotice}</p>
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.formName}</span>
        <input className="campo" name="name" autoComplete="name" required minLength={3} maxLength={120} />
      </label>
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.formEmail}</span>
        <input className="campo" name="email" type="email" autoComplete="email" required maxLength={160} />
      </label>
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.orderPhone}</span>
        <input className="campo" name="phone" type="tel" autoComplete="tel" required minLength={6} maxLength={30} />
      </label>
      <div className="text-center">
        <button type="submit" className="boton-solido" disabled={sending}>
          {PLATFORM_TEXTS.orderSubmit}
        </button>
      </div>
      <div role="status" className="text-center text-ink">
        {sending && <p>{PLATFORM_TEXTS.orderSending}</p>}
        {problem !== null && <p>{problem.message}</p>}
        {problem !== null && problem.issues.length > 0 && (
          <ul>
            {problem.issues.map((issue) => (
              <li key={issue.slug}>
                {items.find((item) => item.slug === issue.slug)?.name ?? issue.slug}: {issue.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  );
}
