import type { SystemRouteKey } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { PageData } from "../catalog.ts";
import type { RenderContext } from "../context.ts";
import { CartPage, CheckoutPage } from "./CartPage.tsx";
import { CategoryPage } from "./CategoryPage.tsx";
import { NotFoundContent } from "./NotFoundContent.tsx";
import { OrderPage } from "./OrderPage.tsx";
import { ProductPage } from "./ProductPage.tsx";
import { SearchPage } from "./SearchPage.tsx";
import { ShopPage } from "./ShopPage.tsx";

/**
 * Vista de una ruta de sistema con los datos ya cargados. Una combinación que no corresponde (por ejemplo, la confirmación de
 * un pedido sin el pago de prueba habilitado o datos que no son de esa vista) se dibuja como «no encontrado».
 */
export function SystemView({ ctx, routeKey, data }: { ctx: RenderContext; routeKey: SystemRouteKey; data: PageData }): ReactNode {
  const view = data.view;
  if (routeKey === "cart") return <CartPage ctx={ctx} />;
  if (routeKey === "checkout") return <CheckoutPage ctx={ctx} />;
  if (routeKey === "orderPrefix" && ctx.features?.testPayments === true) return <OrderPage ctx={ctx} />;
  if (routeKey === "shop" && view.kind === "shop") return <ShopPage ctx={ctx} categories={view.categories} products={view.products} />;
  if (routeKey === "productCategoryPrefix" && view.kind === "category") return <CategoryPage ctx={ctx} category={view.category} subcategories={view.children} products={view.products} />;
  if (routeKey === "productPrefix" && view.kind === "product") return <ProductPage ctx={ctx} product={view.product} category={view.category} related={view.related} />;
  if (routeKey === "search" && view.kind === "search") return <SearchPage ctx={ctx} query={view.query} results={view.results} />;
  return <NotFoundContent ctx={ctx} />;
}
