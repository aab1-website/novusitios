import type { ReactElement } from "react";

/**
 * PLAN: marcador provisional del PR D para los bloques de vistas de tienda (`categories` y `featuredProducts`): no dibujan
 * nada visible. El PR E los reemplaza por las vistas reales, con `null` cuando el catálogo está vacío.
 */
export const PROVISIONAL_SHOP_VIEW = "pr-e";

export function CategoriesProvisional(): ReactElement {
  return <div data-provisional={PROVISIONAL_SHOP_VIEW} hidden />;
}

export function FeaturedProductsProvisional(): ReactElement {
  return <div data-provisional={PROVISIONAL_SHOP_VIEW} hidden />;
}
