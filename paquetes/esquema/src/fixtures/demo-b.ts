import type { Site } from "../site.ts";
import { fakeImage as img, fakeMediaRef } from "./media.ts";

/** Comercio ficticio «Demo Cerámica B»: otro tema, otra fuente, solo dos páginas y direcciones propias. */
export const demoSiteB: Site = {
  schemaVersion: 1,
  brand: { name: "Demo Cerámica B", logoOnLight: fakeMediaRef(201) },
  legal: {
    returnWindow: 15,
    returnWindowPendingText: "Plazo de devolución por confirmar.",
    documents: [],
  },
  contact: {
    phones: [{ id: "phone-1", number: "59122000001", display: "+591 2 2000001" }],
    emails: [{ id: "email-1", address: "contacto@demo-b.example" }],
    social: [],
  },
  locations: [],
  theme: {
    colors: {
      background: "#fbfaf7",
      text: "#33414a",
      ink: "#111c22",
      primary: "#1f5f7a",
      primaryDark: "#13425a",
      primarySoft: "#dcebf2",
      surface: "#f1efe9",
      accent: "#b8731f",
      line: "#d6d9d6",
      success: "#2b7a4b",
    },
    font: "lora",
    bodyWeight: "light",
    radius: "rounded",
    density: "spacious",
  },
  seo: {
    titleTemplate: "%s - Demo Cerámica B",
    defaultTitle: "Demo Cerámica B",
    defaultDescription: "Sitio de ejemplo con cerámica ficticia.",
    locale: "es-BO",
  },
  navigation: [
    { id: "nav-shop", label: "Catálogo", link: { type: "internal", path: "/catalogo/" }, children: [], autoChildren: "productCategories" },
    { id: "nav-contact", label: "Contacto", link: { type: "internal", path: "/contacto/" }, children: [] },
  ],
  footer: { links: [], showLocations: false, copyright: "Demo Cerámica B. Datos de ejemplo." },
  pages: [
    {
      id: "home",
      path: "/",
      seo: { index: true },
      blocks: [
        {
          id: "home-hero",
          type: "hero",
          title: "Cerámica de ejemplo",
          image: img(210, "Taza de cerámica"),
          action: { label: "Ver la jarra", link: { type: "internal", path: "/articulo/jarra-demo/" } },
        },
        { id: "home-categories", type: "categories", layout: "grid" },
      ],
    },
    {
      id: "contact",
      path: "/contacto/",
      seo: { title: "Contacto", index: true },
      blocks: [
        { id: "contact-text", type: "text", body: "Mire las [tazas](/catalogo/tazas/) del catálogo.", align: "left", showBrandLogo: false },
        {
          id: "contact-block",
          type: "contact",
          showBrandLogo: false,
          phoneIds: ["phone-1"],
          emailIds: ["email-1"],
          locationIds: [],
        },
      ],
    },
  ],
  news: [],
  systemPages: {
    shop: {
      title: "Catálogo",
      heroImage: img(220),
      categoriesTitle: "Categorías",
      productsTitle: "Piezas",
      seo: {},
    },
    productCategory: { descriptionTemplate: "Piezas de la categoría {category}." },
    product: { relatedTitle: "Relacionados" },
    cart: { title: "Canasta" },
    checkout: { title: "Pagar" },
    order: { title: "Gracias por su pedido" },
    search: { title: "Búsqueda", placeholder: "Buscar piezas" },
    notFound: { title: "No encontrada", body: "No existe esa dirección." },
    error: { title: "Error", body: "Algo falló; inténtelo de nuevo." },
  },
  routes: {
    shop: "/catalogo/",
    cart: "/canasta/",
    checkout: "/pagar/",
    search: "/busqueda/",
    productPrefix: "/articulo/",
    productCategoryPrefix: "/catalogo/",
    orderPrefix: "/pedido/",
  },
};
