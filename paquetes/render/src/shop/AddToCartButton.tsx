"use client";

import { useId, useState, type ReactNode } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";
import { addToCart, getCart, MAX_CART_QUANTITY, type AddResult } from "./cartStore.ts";

const MESSAGES: Readonly<Record<AddResult, string>> = Object.freeze({
  added: PLATFORM_TEXTS.addedToCart,
  capped: PLATFORM_TEXTS.cartMaxQuantity,
  full: PLATFORM_TEXTS.cartFull,
});

const QUANTITIES = Array.from({ length: MAX_CART_QUANTITY }, (_, i) => i + 1);

/** Cantidad y botón para agregar un producto al carrito del navegador. No maneja montos. */
export function AddToCartButton({ slug, name, disabled }: { slug: string; name: string; disabled: boolean }): ReactNode {
  const id = useId();
  const [quantity, setQuantity] = useState(1);
  // El mensaje, no solo el resultado: al agregar otra vez cambia la cantidad y el lector de pantalla lo vuelve a anunciar.
  const [message, setMessage] = useState("");
  const add = (): void => {
    const result = addToCart(slug, name, quantity);
    const total = getCart().find((line) => line.slug === slug)?.quantity;
    setMessage(result === "added" ? `${MESSAGES.added}. ${PLATFORM_TEXTS.cartLineQuantity} ${total}` : MESSAGES[result]);
  };
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label htmlFor={id} className="etiqueta block">
            {PLATFORM_TEXTS.quantity}
          </label>
          <select id={id} className="campo w-24" value={quantity} disabled={disabled} onChange={(event) => setQuantity(Number(event.target.value))}>
            {QUANTITIES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className="boton-solido" disabled={disabled} onClick={add}>
          {PLATFORM_TEXTS.addToCart}
        </button>
      </div>
      <p role="status" className="mt-3 text-[13px] text-ink">
        {message}
      </p>
    </div>
  );
}
