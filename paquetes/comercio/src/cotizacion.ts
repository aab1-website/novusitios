// Cotización del carrito en centavos enteros. El precio sale solo del catálogo del comercio, nunca de la entrada.

import { z } from "zod";
import { ROUTE_SLUG_REGEX } from "@novusitios/esquema";
import type { ValidCatalog } from "./catalogo.ts";

export const CartItemsSchema = z
  .array(
    z.strictObject({
      slug: z.string().regex(ROUTE_SLUG_REGEX),
      quantity: z.number().int().min(1).max(10),
    }),
  )
  .min(1)
  .max(30);

export type CartItems = z.infer<typeof CartItemsSchema>;

export const MAX_UNITS_PER_PRODUCT = 10;

/**
 * `CartItemsSchema` con una línea por producto: suma las líneas que repiten un identificador y rechaza el carrito si algún
 * producto supera el tope de unidades (así repetir líneas no sirve para saltárselo). Es el que valida una petición.
 */
export const GroupedCartItemsSchema = CartItemsSchema.transform((items, ctx): CartItems => {
  const units = new Map<string, number>();
  for (const { slug, quantity } of items) units.set(slug, (units.get(slug) ?? 0) + quantity);
  if ([...units.values()].some((total) => total > MAX_UNITS_PER_PRODUCT)) {
    ctx.addIssue({ code: "custom", message: `Máximo ${MAX_UNITS_PER_PRODUCT} unidades por producto` });
    return z.NEVER;
  }
  return [...units].map(([slug, quantity]) => ({ slug, quantity }));
});

/** Cuerpo de una petición de cotización. No tiene ningún campo de monto: cualquier campo de más se rechaza. */
export const QuoteRequestSchema = z.strictObject({ items: GroupedCartItemsSchema });

export type QuoteLine = { slug: string; name: string; quantity: number; unitPriceCents: number; subtotalCents: number };
export type QuoteIssue = { slug: string; message: string };
export type Quote = { lines: QuoteLine[]; issues: QuoteIssue[]; totalCents: number };

export const QUOTE_MESSAGES = Object.freeze({
  gone: "El producto ya no está disponible.",
  outOfStock: "El producto no está a la venta en este momento.",
});

/** Cotiza las líneas ya validadas con `CartItemsSchema`. Solo aritmética de enteros. */
export function quoteCart(catalog: ValidCatalog, items: CartItems): Quote {
  const bySlug = new Map(catalog.products.map((product) => [product.slug, product]));
  const lines: QuoteLine[] = [];
  const issues: QuoteIssue[] = [];
  let totalCents = 0;
  for (const item of items) {
    const product = bySlug.get(item.slug);
    if (!product) {
      issues.push({ slug: item.slug, message: QUOTE_MESSAGES.gone });
      continue;
    }
    if (!product.inStock) {
      issues.push({ slug: item.slug, message: QUOTE_MESSAGES.outOfStock });
      continue;
    }
    const subtotalCents = product.priceCents * item.quantity;
    totalCents += subtotalCents;
    lines.push({ slug: product.slug, name: product.name, quantity: item.quantity, unitPriceCents: product.priceCents, subtotalCents });
  }
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) throw new Error("El total de la cotización no es un entero válido");
  return { lines, issues, totalCents };
}
