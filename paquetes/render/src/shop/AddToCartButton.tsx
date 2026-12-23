"use client";

import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";
import { addToCart, getCart, MAX_CART_QUANTITY, type AddResult } from "./cartStore.ts";

const MESSAGES: Readonly<Record<AddResult, string>> = Object.freeze({
  added: PLATFORM_TEXTS.addedToCart,
  capped: PLATFORM_TEXTS.cartMaxQuantity,
  full: PLATFORM_TEXTS.cartFull,
});

const QUANTITIES = Array.from({ length: MAX_CART_QUANTITY }, (_, i) => i + 1);

const noSubscription = () => () => {};
/** `false` en el HTML del servidor y al hidratar; `true` cuando el componente ya responde en el navegador. */
const useHydrated = (): boolean => useSyncExternalStore(noSubscription, () => true, () => false);

/** Cantidad y botón para agregar un producto al carrito del navegador. No maneja montos. */
export function AddToCartButton({ slug, name, disabled }: { slug: string; name: string; disabled: boolean }): ReactNode {
  const id = useId();
  // Sin JavaScript el control no puede hacer nada: se entrega deshabilitado y se habilita al hidratar.
  const inactive = !useHydrated() || disabled;
  const [quantity, setQuantity] = useState(1);
  // El mensaje y el número de aviso: un aviso repetido (el tope) tiene el mismo texto, así que se dibuja en un nodo nuevo
  // para que el lector de pantalla lo vuelva a anunciar.
  const [notice, setNotice] = useState({ message: "", count: 0 });
  const add = (): void => {
    const result = addToCart(slug, name, quantity);
    const total = getCart().find((line) => line.slug === slug)?.quantity;
    const message = result === "added" ? `${MESSAGES.added}. ${PLATFORM_TEXTS.cartLineQuantity} ${total}` : MESSAGES[result];
    setNotice(({ count }) => ({ message, count: count + 1 }));
  };
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor={id} className="etiqueta block">
            {PLATFORM_TEXTS.quantity}
          </label>
          <select id={id} className="campo w-24" value={quantity} disabled={inactive} onChange={(event) => setQuantity(Number(event.target.value))}>
            {QUANTITIES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="boton-solido" disabled={inactive} onClick={add}>
          {PLATFORM_TEXTS.addToCart}
        </button>
      </div>
      <p role="status" className="mt-3 text-[13px] text-ink">
        <span key={notice.count}>{notice.message}</span>
      </p>
    </div>
  );
}
