"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { getCart, getServerCart, MAX_CART_QUANTITY, removeFromCart, setCartQuantity, subscribeCart } from "../shop/cartStore.ts";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

/** Respuesta de `POST /api/carrito/cotizar/`: los montos llegan ya formateados del servidor. */
export type CartQuoteResponse = {
  lines: { slug: string; name: string; quantity: number; unitPriceLabel: string; subtotalLabel: string }[];
  issues: { slug: string; message: string }[];
  totalLabel: string;
};

export type CartViewProps = {
  /** `cart` permite cambiar y quitar; `summary` solo muestra. */
  mode: "cart" | "summary";
  emptyText: string;
  checkoutHref: string;
};

const QUOTE_URL = "/api/carrito/cotizar/";

const QUANTITIES = Array.from({ length: MAX_CART_QUANTITY }, (_, i) => i + 1);

function isQuote(data: unknown): data is CartQuoteResponse {
  const quote = data as Partial<CartQuoteResponse> | null;
  return Array.isArray(quote?.lines) && Array.isArray(quote.issues) && typeof quote.totalLabel === "string";
}

/** Cotización del carrito pedida al servidor. `request` es el cuerpo que se envía; una respuesta de otro cuerpo se ignora. */
function useQuote(request: string | null): { quote: CartQuoteResponse | null; failed: boolean; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ request: string; attempt: number; quote: CartQuoteResponse | null } | null>(null);
  useEffect(() => {
    if (request === null) return;
    const abort = new AbortController();
    void (async () => {
      let quote: CartQuoteResponse | null = null;
      try {
        const response = await fetch(QUOTE_URL, { method: "POST", headers: { "content-type": "application/json" }, body: request, signal: abort.signal });
        const data: unknown = response.ok ? await response.json() : null;
        if (isQuote(data)) quote = data;
      } catch {
        // Sin conexión o petición abandonada: se trata como fallo.
      }
      if (!abort.signal.aborted) setAnswer({ request, attempt, quote });
    })();
    return () => abort.abort();
  }, [request, attempt]);
  const current = answer !== null && answer.request === request && answer.attempt === attempt ? answer : null;
  return { quote: current?.quote ?? null, failed: current !== null && current.quote === null, retry: () => setAttempt((n) => n + 1) };
}

/** Carrito con la cotización del servidor. Ningún monto se calcula en el navegador. */
export function CartView({ mode, emptyText, checkoutHref }: CartViewProps): ReactNode {
  const items = useSyncExternalStore(subscribeCart, getCart, getServerCart);
  const request = items.length === 0 ? null : JSON.stringify({ items: items.map(({ slug, quantity }) => ({ slug, quantity })) });
  const { quote, failed, retry } = useQuote(request);
  const root = useRef<HTMLDivElement>(null);
  /** Posición de la línea recién quitada, hasta que se mueva el foco. */
  const removedAt = useRef<number | null>(null);
  const empty = items.length === 0;
  const editable = mode === "cart";
  // El botón pulsado desaparece con su línea: el foco pasa al «Quitar» siguiente (o al anterior) y, sin líneas, al título.
  useEffect(() => {
    const index = removedAt.current;
    if (index === null) return;
    removedAt.current = null;
    const buttons = root.current?.querySelectorAll<HTMLButtonElement>("button[data-cart-remove]") ?? [];
    const target = buttons[Math.min(index, buttons.length - 1)] ?? root.current?.closest("section")?.querySelector<HTMLElement>("h1");
    target?.focus();
  }, [items]);
  return (
    <div ref={root} className="mx-auto max-w-3xl">
      {!empty && (
        <ul className="divide-y divide-line border-y border-line">
          {items.map((item, index) => {
            const line = quote?.lines.find((l) => l.slug === item.slug);
            const issue = quote?.issues.find((i) => i.slug === item.slug);
            const name = line?.name ?? item.name;
            return (
              <li key={item.slug} data-cart-line={item.slug} className="flex flex-wrap items-center justify-between gap-4 py-5">
                <div className="min-w-48 flex-1">
                  <p className="text-ink">{name}</p>
                  {line !== undefined && (
                    <p className="text-[13px]">
                      {PLATFORM_TEXTS.cartUnitPrice}: {line.unitPriceLabel}
                    </p>
                  )}
                  {issue !== undefined && <p className="text-[13px] font-semibold text-ink">{issue.message}</p>}
                </div>
                {editable ? (
                  <label className="flex items-center gap-2">
                    <span className="etiqueta">{PLATFORM_TEXTS.quantity}</span>
                    <select className="campo w-20" aria-label={`${PLATFORM_TEXTS.quantity}: ${name}`} value={item.quantity} onChange={(event) => setCartQuantity(item.slug, Number(event.target.value))}>
                      {QUANTITIES.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>
                    {PLATFORM_TEXTS.quantity}: {item.quantity}
                  </p>
                )}
                <p className="min-w-28 text-right text-ink">
                  {line !== undefined && (
                    <>
                      <span className="sr-only">{PLATFORM_TEXTS.cartSubtotal}: </span>
                      {line.subtotalLabel}
                    </>
                  )}
                </p>
                {editable && (
                  <button
                    type="button"
                    data-cart-remove
                    className="text-[13px] underline"
                    aria-label={`${PLATFORM_TEXTS.cartRemove}: ${name}`}
                    onClick={() => {
                      removedAt.current = index;
                      removeFromCart(item.slug);
                    }}
                  >
                    {PLATFORM_TEXTS.cartRemove}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* Siempre montada: así se anuncia también que el carrito quedó vacío. */}
      <div role="status" className={empty ? "text-center" : "mt-6 text-right"}>
        {empty ? (
          <p>{emptyText}</p>
        ) : quote !== null ? (
          <p className="text-[22px] text-ink">
            {PLATFORM_TEXTS.cartTotal}: {quote.totalLabel}
          </p>
        ) : (
          <p>{failed ? PLATFORM_TEXTS.cartQuoteError : PLATFORM_TEXTS.cartQuoting}</p>
        )}
      </div>
      {failed && (
        <div className="mt-4 text-right">
          <button type="button" className="boton" onClick={retry}>
            {PLATFORM_TEXTS.retry}
          </button>
        </div>
      )}
      {editable && quote !== null && quote.lines.length > 0 && (
        <div className="mt-8 text-right">
          <SiteLink href={checkoutHref} className="boton-solido">
            {PLATFORM_TEXTS.cartCheckout}
          </SiteLink>
        </div>
      )}
    </div>
  );
}
