// Carrito en el navegador (`localStorage`), como almacén externo de React. Guarda solo la selección (identificador, cantidad
// y nombre para mostrarlo): ningún monto. Los precios y el total los calcula siempre el servidor.

import { ROUTE_SLUG_REGEX } from "@novusitios/esquema";

export type CartLine = { slug: string; quantity: number; name: string };

export const CART_STORAGE_KEY = "novusitios.carrito.v1";
export const MAX_CART_LINES = 30;
export const MAX_CART_QUANTITY = 10;

/** Resultado de agregar: `capped` si la suma pasó del máximo por producto; `full` si no caben más productos. */
export type AddResult = "added" | "capped" | "full";

const EMPTY: readonly CartLine[] = Object.freeze([]);
const listeners = new Set<() => void>();
let snapshot: readonly CartLine[] | null = null;
/** El último cambio no se pudo guardar (almacenamiento bloqueado o lleno): manda la copia en memoria. */
let memoryOnly = false;

/** El contenido guardado no es de fiar: se descarta lo que no tenga la forma esperada y lo repetido. */
export function parseCart(raw: string | null): CartLine[] {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const lines = new Map<string, CartLine>();
  for (const item of data as unknown[]) {
    const { slug, quantity, name } = (item ?? {}) as Partial<Record<keyof CartLine, unknown>>;
    if (typeof slug !== "string" || !ROUTE_SLUG_REGEX.test(slug) || lines.has(slug)) continue;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_CART_QUANTITY) continue;
    if (typeof name !== "string") continue;
    lines.set(slug, { slug, quantity, name: name.slice(0, 160) });
    if (lines.size === MAX_CART_LINES) break;
  }
  return [...lines.values()];
}

/** Con el almacenamiento bloqueado el carrito queda solo en memoria, mientras dure la página. */
function load(): readonly CartLine[] {
  try {
    return parseCart(localStorage.getItem(CART_STORAGE_KEY));
  } catch {
    return EMPTY;
  }
}

export const getCart = (): readonly CartLine[] => (snapshot ??= load());

/** En el servidor (y al hidratar) el carrito está vacío: vive solo en el navegador. */
export const getServerCart = (): readonly CartLine[] => EMPTY;

/**
 * Carrito sobre el que se aplica un cambio: se relee del almacenamiento, porque otra pestaña pudo modificarlo sin que nadie
 * escuchara aquí. La copia en memoria solo vale si el almacenamiento está bloqueado.
 */
function current(): readonly CartLine[] {
  if (!memoryOnly) {
    try {
      return parseCart(localStorage.getItem(CART_STORAGE_KEY));
    } catch {
      // Bloqueado: sigue la copia en memoria.
    }
  }
  return getCart();
}

/** Descarta la copia en memoria para releer, salvo que sea la única que existe. */
function invalidate(): void {
  if (!memoryOnly) snapshot = null;
}

function save(lines: readonly CartLine[]): void {
  snapshot = lines;
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(lines));
    memoryOnly = false;
  } catch {
    memoryOnly = true;
    // Sin espacio o bloqueado: se conserva en memoria.
  }
  listeners.forEach((listener) => listener());
}

export function subscribeCart(listener: () => void): () => void {
  listeners.add(listener);
  // Otra pestaña cambió el carrito.
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== null && event.key !== CART_STORAGE_KEY) return;
    // Si llegó el aviso, el almacenamiento funciona.
    memoryOnly = false;
    snapshot = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  // Al volver a montar se relee: el almacenamiento puede haber cambiado sin que nadie escuchara.
  if (listeners.size === 1) invalidate();
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function addToCart(slug: string, name: string, quantity: number): AddResult {
  const lines = current();
  const existing = lines.find((line) => line.slug === slug);
  if (existing === undefined) {
    if (lines.length >= MAX_CART_LINES) return "full";
    save([...lines, { slug, name, quantity: Math.min(quantity, MAX_CART_QUANTITY) }]);
    return quantity > MAX_CART_QUANTITY ? "capped" : "added";
  }
  const total = existing.quantity + quantity;
  save(lines.map((line) => (line.slug === slug ? { slug, name, quantity: Math.min(total, MAX_CART_QUANTITY) } : line)));
  return total > MAX_CART_QUANTITY ? "capped" : "added";
}

export function setCartQuantity(slug: string, quantity: number): void {
  const bounded = Math.max(1, Math.min(MAX_CART_QUANTITY, Math.trunc(quantity) || 1));
  save(current().map((line) => (line.slug === slug ? { ...line, quantity: bounded } : line)));
}

export function removeFromCart(slug: string): void {
  save(current().filter((line) => line.slug !== slug));
}

export function clearCart(): void {
  save([]);
}
