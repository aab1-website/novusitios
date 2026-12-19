# Origen de las piezas

Cada pieza copiada o adaptada de otro proyecto del mismo propietario se anota aquí, para
poder llevar un arreglo de un proyecto al otro.

| Pieza en este repositorio | Proyecto de origen | Ruta de origen | Commit de origen | Qué se adaptó |
|---|---|---|---|---|
| `Dockerfile`, `.dockerignore`, `.gitignore`, `tsconfig.json`, `eslint.config.mjs`, `next.config.ts`, `app/health/route.ts` | Walisuma-Site | mismas rutas | `ed9d7b7` | Instalación con pnpm; sin `sharp`; sin datos del cliente |
| Regla del NIT en `NitSchema` (`paquetes/esquema/src/primitives.ts`) | NovuTienda | `paquetes/nucleo/src/formatos/nit.ts` | `32a9e4ec` | Solo la expresión |
| Estructura de los bloques del esquema (`paquetes/esquema/src/blocks.ts`) | Walisuma-Site | `lib/content/sitio.ts`, `components/`, `app/` | `ed9d7b7` | Solo referencia de estructura; sin código ni contenido |
| `app/globals.css` y la regla de Turbopack de `next.config.ts` | Walisuma-Site | `app/globals.css`, `next.config.ts` | `ed9d7b7` | Estructura y clases; sin contenido |
| `paquetes/render/src/layout/Header.tsx`, `HeaderClient.tsx`, `Footer.tsx`, `Breadcrumbs.tsx`, `HeaderSpacer.tsx`, `SkipLink.tsx` | Walisuma-Site | `components/Cabecera.tsx`, `components/Pie.tsx`, `components/Bloques.tsx` (`Migas`, `BajoCabecera`), `app/layout.tsx` | `ed9d7b7` | Estructura y clases; sin contenido, sin carrito y con colores del tema |
| `paquetes/render/src/system/NotFoundContent.tsx`, `ErrorContent.tsx`, `app/not-found.tsx`, `app/error.tsx` | Walisuma-Site | `app/not-found.tsx`, `app/error.tsx` | `ed9d7b7` | Estructura y clases; sin contenido |
| `paquetes/render/src/seo/robots.ts`, `sitemap.ts`, `app/robots.txt/route.ts`, `app/sitemap.xml/route.ts` | Walisuma-Site | `app/robots.txt/route.ts`, `app/sitemap.xml/route.ts` | `ed9d7b7` | Estructura; sin la cabecera `cache-control` ni direcciones escritas a mano |
| `paquetes/render/src/blocks/Hero.tsx`, `Band.tsx`, `Carousel.tsx`, `CarouselClient.tsx`, `MediaText.tsx`, `TextBlock.tsx`, `ImageBlock.tsx`, `Cards.tsx`, `ListBlock.tsx`, `LinkBar.tsx`, `Contact.tsx`, `News.tsx`, `LegalDocument.tsx`, `Locations.tsx` | Walisuma-Site | `components/Bloques.tsx` (`Heroe`), `components/Slider.tsx`, `components/FormularioContacto.tsx`, `app/page.tsx`, `app/nosotros/page.tsx`, `app/materiales/page.tsx`, `app/portfolio-item/[slug]/page.tsx`, `app/noticias/page.tsx`, `app/contactenos/page.tsx`, `app/privacy-policy/page.tsx` | `ed9d7b7` | Estructura y clases; sin contenido, sin envío del formulario y con colores del tema |
