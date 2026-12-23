# @novusitios/render

Paquete de workspace que dibuja un `Site` válido del esquema v1 (`@novusitios/esquema`) con React: los 17 bloques, la cabecera,
el pie, las migas, las vistas de tienda (tienda, categoría, producto, búsqueda, carrito y pago), «no encontrado», el error,
`robots.txt` y el mapa del sitio. No lee datos por su cuenta: todo llega por props y por el contexto de dibujo, así que se prueba
sin Next y lo reutilizará la vista previa de la consola.

## Puntos de entrada

| Entrada | Contenido |
|---|---|
| `@novusitios/render` | Componentes, tema, resolución de rutas, catálogo (puerto y carga de datos), textos de la plataforma, `robots` y mapa del sitio. |
| `@novusitios/render/fixtures` | Catálogos ficticios `demoCatalogA` y `demoCatalogB` (solo pruebas y demostración). |

Las rutas de Next viven en `app/` y el acceso a datos en `lib/tenancy/`; este paquete no importa ninguna de las dos.

## API

- `RenderContext`: `{ site, media, env, currentPath, features? }`. Todo componente lo recibe como `ctx`; nada se lee de
  variables globales.
- `features`: capacidades del comercio, `{ contactForm, shopActions }`. `shopActions` habilita agregar al carrito y
  `contactForm`, el envío del formulario; sin `features`, ambos se dibujan deshabilitados. Las fija el servidor, y la API
  vuelve a comprobar lo que le toca.
- `BlockRenderer` y `BLOCK_COMPONENTS`: dibujan los bloques de una página. Cada componente de bloque es síncrono y devuelve `null`
  si no hay nada que dibujar. Un bloque que lanza al dibujarse se omite sin romper la página, y `onBlockError` lo avisa. Los
  datos asíncronos (catálogo) se cargan antes con `loadPageData(site, requested, catalog, q?)`.
- `resolveRenderable`, `settleResolution`, `pathFromSegments`: deciden qué se dibuja para una dirección (página, vista de sistema
  o «no encontrado»). Las direcciones de tienda, producto, categoría, carrito, pago y búsqueda salen de `site.routes`
  (`systemHref`, `linkHref`); ninguna se escribe a mano (lo comprueba `tests/direcciones-de-sistema.test.ts`).
- `SystemView`, `SearchPage` (`SearchShell` y `SearchBody`), `NotFoundContent`, `ErrorContent` y `ErrorTextsProvider`: vistas de sistema.
- `DocumentShell`: el documento completo (`<html lang>`, la hoja del tema, enlace de salto, cabecera, `<main id="contenido">`
  y pie). Lo usan las pruebas de accesibilidad; la aplicación pone su propio `<html>` fijo en `app/layout.tsx` y dibuja las mismas
  piezas (`ThemeStyle` y `SiteFrame`) desde el layout del comercio. Una prueba falla si pierde el idioma, el enlace de salto o `<main>`.
- `SiteFrame` (`{ ctx, categories, children }`): armazón sin `<html>` ni `<body>` (enlace de salto, cabecera,
  `<main id="contenido">` y pie), con los textos de error del comercio. El tema se inyecta aparte con `ThemeStyle`.
- `Header`, `Footer`, `Breadcrumbs`, `SkipLink`, `HeaderSpacer`: piezas fijas del armazón. El menú móvil se cierra con Escape y
  devuelve el foco a su botón; el carrusel tiene un botón de pausa y reanudación del avance automático (WCAG 2.2.2).
- `themeCssVars(site.theme)`: las 14 variables `--t-*` que `ThemeStyle` fija en una hoja `:root`. Todo color sale del tema.
- `RichText`: texto con formato (CommonMark puro, sin GFM ni HTML en crudo; sin `dangerouslySetInnerHTML`). El menor nivel de
  encabezado visto en el texto sale en `headingBase` y los más profundos, un nivel por debajo: nunca hay salto y los hermanos
  conservan su nivel.
- `pageMetadata`, `buildRobotsTxt`, `buildSitemapXml`: metadatos, `robots.txt` y mapa del sitio.
- `PLATFORM_TEXTS`: los textos genéricos de la plataforma («Saltar al contenido», «Agotado», …). Ninguno nombra a un cliente.

## `MediaResolver`

```ts
type MediaResolver = { resolve(ref: MediaRef): ResolvedMedia | null };
```

Traduce una referencia del registro de medios a un archivo (`src`, `width`, `height`, `alt`). Con `null` se dibuja un marcador con
la proporción del bloque (`data-media-placeholder`): con `alt` lleva `role="img"` y `aria-label`; sin `alt`, `aria-hidden="true"`.
En el bloque 3 solo existe `nullMediaResolver`; el resolutor real llega con el bloque 5. La rama con archivo usa `next/image`
con `unoptimized` y se prueba con un resolutor falso.

## `CatalogReader`

```ts
type CatalogReader = {
  rootCategories(): Promise<CatalogCategory[]>;
  childCategories(slug: string): Promise<CatalogCategory[]>;
  allProducts(): Promise<CatalogProduct[]>;
  categoryBySlug(slug: string): Promise<CatalogCategory | null>;
  productsByCategory(slug: string): Promise<CatalogProduct[]>;
  productBySlug(slug: string): Promise<CatalogProduct | null>;
  productsBySkus(skus: readonly string[]): Promise<CatalogProduct[]>;
  search(q: string): Promise<CatalogProduct[]>;
};
```

Puerto de lectura del catálogo del comercio. El precio llega como texto ya formateado (`priceLabel`): ningún componente calcula
montos. Por omisión, `emptyCatalog` (los bloques `categories` y `featuredProducts` no se dibujan y la tienda muestra su texto
vacío). `normalizeSearchQuery` acota el texto de `?q=`, que no es confiable.

## Carrito, búsqueda y contacto

- `AddToCartButton`, `CartView` y el almacén `cartStore` corren en el navegador: guardan solo identificador, cantidad y nombre.
  Los precios y el total los devuelve `/api/carrito/cotizar/`.
- El buscador envía `?q=` con un formulario GET; la aplicación carga los resultados y los pasa a `SearchBody`.
- El formulario de contacto se envía por POST a `/api/contacto/`, también sin JavaScript.

## Qué falta

- Pedido y pago de prueba: la página de pago solo muestra su aviso.
- **Bloque 5:** el `MediaResolver` real y el `alt` del registro de medios.

## Imagen del contenedor

El `Dockerfile` copia el `package.json` del paquete antes de instalar para que `pnpm install --frozen-lockfile` conozca el
workspace; el resto entra con `COPY . .`. La línea es:

```
COPY paquetes/render/package.json paquetes/render/
```

El paquete apunta a los `.ts`, sin paso de compilación propio.

## Pruebas

- `tests/accesibilidad.test.tsx`: `axe-core` en jsdom sobre el HTML completo de cada página y vista de los dos comercios de
  ejemplo (reglas WCAG 2.0 y 2.1 A/AA y buenas prácticas; `color-contrast` queda fuera porque jsdom no calcula el diseño y lo
  cubre `checkThemeContrast`).
- `tests/segundo-tema.test.tsx`: el tema de B sobre A cambia solo el `style` de `<html>`; ninguna clase de color sale del tema.
- `tests/criterio3-sin-cliente.test.ts`: ningún dato del cliente de referencia en el repositorio.
