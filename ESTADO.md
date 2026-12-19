# Estado

## Fase 0, bloque 0: preparación (cerrado el 2026-12-18)

- [x] Decisiones de arranque: repositorio propio y público, en la organización.
- [x] Inventario de piezas a traer.
- [x] Servicio vacío: lint, pruebas y compilación en verde en local.
- [x] Estándar DevSecOps aplicado (PR 1, fusionado el 2026-12-18).
- [x] CI en verde sobre el servicio vacío y desplegado en staging (privado): salud 200 con identidad, 403 sin ella; humo y ZAP autenticado correctos.
- [x] Proyecto de staging con alerta de presupuesto, identidad de despliegue y servicio privado.
- [x] Primer despliegue a staging comprobado.

## Fase 0, bloque 1: pruebas de riesgo (2026-12-19)

Informe: `docs/experimentos/bloque1.md`. Las tres pruebas dieron sí; ninguna obliga a las alternativas del plan.

- [x] (a) Crear sin modificar por base de Firestore: sí, 19 de 19 casos.
- [x] (b) Puntero con memoria corta y 3 instancias: sí, 4,5 s como máximo en 20 cambios.
- [x] (c) Reescritura por dominio con caché y plazo de CDN: sí, con la ruta interna sin guion bajo.
- [x] Borrar los recursos temporales de staging (hecho y comprobado el 2026-12-19). Quedó la imagen de prueba `exp-riesgo` en el almacén de imágenes: las etiquetas inmutables impiden borrarla.

Decisiones que quedan para los bloques 4 y 5: la cuenta de cómputo por defecto puede sobrescribir en Firestore; la ventana de `stale-while-revalidate` de 270 s en la CDN.

## Fase 0, bloque 2: esquema del sitio (`@novusitios/esquema`)

Plan en cuatro PR seguidos; el paquete no depende de Next ni de Firebase.

- [x] PR A: paquete base con zod (PR 9, fusionado).
- [x] PR B: JSON canónico y hash SHA-256 (PR 10, fusionado).
- [x] PR C: tipos del sitio v1 y datos de prueba ficticios (PR 11, fusionado). La revisión halló dos formas de colar enlaces externos en el texto con formato; se cerró con una prueba contra un intérprete CommonMark.
- [x] PR D: clases de parámetros y migración de versión, con la documentación del paquete (PR 12, fusionado). La revisión halló tablas exportadas que se podían alterar en ejecución; quedaron congeladas y el límite está en el README del paquete.

Bloque 2 cerrado el 2026-12-19: los cuatro PR están en `main` y publicados en staging (pipeline en verde; `/health/` responde con el commit del PR 12).

Decisiones tomadas:

- DP1: los cambios de contacto, redes sociales y pie de página los aprueban el comercio y el operador.
- DP2: el esquema incluye los 17 bloques, también los que el sitio de referencia no usa.
- DP3: cada comercio elige las direcciones de tienda, producto, categoría, carrito y pago.
- DP4: la búsqueda y la confirmación del pedido también llevan dirección propia por comercio.

## Fase 0, bloque 3: render de los bloques

Plan en siete PR.

- [x] PR A: variables del tema y estilos base (PR 14, fusionado).
- [x] PR B: texto con formato y plazo de devolución (PR 15, fusionado). Cierra el pendiente del intérprete de Markdown (sin GFM ni HTML en crudo, con prueba): «PR B del bloque 3».
- [x] PR C: fuente de datos, armazón, piezas fijas, direcciones, robots y mapa del sitio, y criterio 3 con huellas (PR 16, fusionado). Con este PR, la página de staging muestra el sitio de ejemplo.
- [x] PR D: los 15 bloques de contenido (PR 17, fusionado). Las vistas de tienda (`categories` y `featuredProducts`) quedaron como marcador provisional hasta el PR E.
- [x] PR E: vistas del comercio con catálogo ficticio (PR 18, fusionado): bloques `categories` y `featuredProducts`, tienda, categoría, producto, búsqueda, carrito y pago. Solo se dibujan: agregar al carrito, cotizar, pagar y el buscador llegan en el bloque 4.
- [ ] PR F: accesibilidad y segundo tema (en revisión): `axe-core` sobre todas las páginas y vistas de A y B (sin violaciones), prueba del segundo tema y de que ningún color sale del tema, prueba de interacción del menú móvil, encabezados del texto acotados al nivel anterior más uno, `normalizeSearchQuery` sin sustitutos sueltos y la guía del paquete de render.
- [ ] PR G: pendiente.

Decisiones tomadas:

- El plazo pendiente es el aviso del comercio.
- La copia del sitio de referencia queda fuera del repositorio.
- La tienda solo se dibuja con catálogo ficticio.
- El criterio 3 se comprueba con huellas SHA-256: 32 de texto y 170 de archivo.
- La comparación visual se hace con fotos tapadas.

## Medición del esfuerzo

Una semana-persona equivale a 40 horas, sumando horas de persona (decidir y revisar) y horas de sesión de agentes.

| Bloque | Inicio | Cierre | Horas de persona | Horas de agentes |
|---|---|---|---|---|
| 0 | 2026-12-18 | 2026-12-18 | sin registrar | sin registrar |
| 1 | 2026-12-19 | 2026-12-19 | sin registrar | sin registrar |
| 2 | 2026-12-19 | 2026-12-19 | sin registrar | 1,3 h de subagentes (17 corridas); la sesión que orquesta no se midió |

## Pendientes con fecha

| Pendiente | Severidad | Compromiso |
|---|---|---|
| `minimumReleaseAge: 10080` en `pnpm-workspace.yaml`: hoy lo incumplen dependencias de Vitest publicadas hace menos de 7 días | Media (Semgrep) | 2027-01-17 |
| `trustPolicy: no-downgrade`: hoy rechaza `undici-types@6.21.0`, dependencia de `@types/node` 22 | Media (Semgrep) | 2027-01-17 |
| Cuatro dependencias indirectas quedaron en la versión anterior por tener menos de 7 días publicada la nueva (`enhanced-resolve` 5.27.2, `tldts` y `tldts-core` 7.6.7, `whatwg-url` 17.3.1): una re-resolución del lockfile las subirá; se resuelve al activar `minimumReleaseAge` con sus exclusiones | Baja | 2027-01-17 |
| La variable `HEALTH_PATH` del repositorio debe seguir en `/health/` (con barra final): sin ella el canary de producción recibe un 308 y revierte el despliegue | — | Permanente |
| Un bloque continuo de texto con formato de más de 4 000 caracteres se rechaza al guardar: revisar el tope con los textos legales reales en el PR de comparación (PR G) | Media | PR G del bloque 3 |
| Una ruta inexistente responde 200 con `noindex` (Next con Cache Components envía el armazón antes de decidir el 404): el estado 404 real lo da el `proxy` del bloque 4. Decidido el 2026-12-19: esperar al `proxy` del bloque 4 | Media | Bloque 4 |
| El mapa del sitio y la línea `Sitemap:` de `robots.txt` usan el origen de la petición: fijar el dominio del comercio en el bloque 4, antes de cualquier producción | Alta | Bloque 4 |
| La cabecera no marca el enlace activo (`aria-current`) | Baja | Bloque 4 |
| Formulario de contacto: el envío debe ser POST explícito (un formulario de un solo campo sin botón de envío se enviaría por GET con Enter) | Media | Bloque 4 |
| Barrera de errores por bloque cuando los datos lleguen de la base (hoy un bloque que lanza rompe toda la página) | Media | Bloque 4 |
| `robots.txt` y `sitemap.xml` no llevan `Cache-Control` propio: cuando haya caché con varios comercios, la clave debe incluir al comercio | Media | Bloque 4 |
| El menú móvil no se cierra con Escape ni devuelve el foco al botón al cerrarse (hoy solo se cierra con el botón o al elegir un enlace); el plan no lo pedía | Baja | Bloque 4 |
| El carrusel avanza solo y se detiene con el puntero o el foco, pero no tiene un botón de pausa (WCAG 2.2.2); `axe` no lo evalúa | Baja | PR G del bloque 3 |
| Buscador, carrito, pago y producto: solo se dibujan (campo y botón de búsqueda deshabilitados, sin botón de compra ni formulario de pago); el envío real, el carrito y la cotización llegan con el comercio | Media | Bloque 4 |
| Las imágenes de producto y categoría traen una ruta del propio sitio (`CatalogImage.src`), no una referencia del registro de medios; el catálogo ficticio no tiene imágenes | Media | Bloque 5 |
| El adaptador del catálogo real valida cada producto y categoría con un esquema y descarta el registro inválido (hoy un producto sin `images` tumba la vista) | Media | Bloque 4 |
| Quitar la importación de los datos de prueba de `lib/sitio/fuente.ts` al reemplazarla por el contexto del comercio | Media | Bloque 4 |
| La tienda lista los productos de las categorías raíz (el puerto de catálogo no tiene un listado completo) y no muestra subcategorías | Media | Bloque 4 |
| Pie de página: el mismo teléfono puede salir dos veces (enlace general «Teléfono» y, dentro de la ubicación, el número); no es un error del dato: decidir el diseño del pie | Baja | PR G del bloque 3 (comparación visual) |
| `.github/dependabot.yml` vigila `terraform` en `/infra` y `pip` en `/`, que no existen: esas dos corridas de Dependabot fallan (solo ruido) | Baja | 2027-01-17 |
| Producción: proyecto, identidad y Environment `production` con aprobador | — | Antes del primer tag |
