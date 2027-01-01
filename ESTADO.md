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

## Fase 0, bloque 3: render de los bloques (cerrado el 2026-12-20)

Plan en siete PR.

- [x] PR A: variables del tema y estilos base (PR 14, fusionado).
- [x] PR B: texto con formato y plazo de devolución (PR 15, fusionado). Cierra el pendiente del intérprete de Markdown (sin GFM ni HTML en crudo, con prueba): «PR B del bloque 3».
- [x] PR C: fuente de datos, armazón, piezas fijas, direcciones, robots y mapa del sitio, y criterio 3 con huellas (PR 16, fusionado). Con este PR, la página de staging muestra el sitio de ejemplo.
- [x] PR D: los 15 bloques de contenido (PR 17, fusionado). Las vistas de tienda (`categories` y `featuredProducts`) quedaron como marcador provisional hasta el PR E.
- [x] PR E: vistas del comercio con catálogo ficticio (PR 18, fusionado): bloques `categories` y `featuredProducts`, tienda, categoría, producto, búsqueda, carrito y pago. Solo se dibujan: agregar al carrito, cotizar, pagar y el buscador llegan en el bloque 4.
- [x] PR F: accesibilidad y segundo tema (PR 19, fusionado): `axe-core` sobre todas las páginas y vistas de A y B (sin violaciones), prueba del segundo tema y de que ningún color sale del tema, prueba de interacción del menú móvil, encabezados del texto sin saltos, un armazón de documento único (`DocumentShell`), Escape y foco en el menú móvil, botón de pausa del carrusel y la guía del paquete de render.
- [x] PR G: comparación con el sitio de referencia (PR 20, fusionado). Herramienta local con Playwright 1.66.0 (solo en el equipo; no corre en CI ni entra en la imagen). Los datos del comercio de referencia (revisión del sitio, rutas, términos y capturas) viven solo en `.referencia/` (ignorada por git y por la imagen) y en `~/CLAUDE_DESCARGAS`. Primera comparación (2026-12-19): 0 de 27 combinaciones (9 páginas por 3 anchos) dentro de la tolerancia de 0,5 %.
- [x] PR de ajuste visual del bloque 3 (PR 21, fusionado): corrige en el render texto con formato, espaciado de imagen y texto, contacto agrupado por ubicación y texto a la derecha centrado en una columna; ningún color de texto lleva transparencia; la marca también se tapa en la comparación. Alcance recortado por decisión del dueño (2026-12-20): el pie y el logotipo quedan como estaban en lo publicado, porque el diseño nuevo del pie separaba los datos de una misma sede en comercios con varias sedes y la marca con alto fijo podía deformar logotipos. Medición final: 5 de 27 combinaciones dentro de 0,5 % de píxeles, ninguna con la misma altura (antes del ajuste, 0 y 0).

Cierre del bloque 3 (2026-12-20). El criterio de 0,5 % no se cumple en 22 de 27 combinaciones. El dueño aceptó por escrito las diferencias que quedan, con este destino:

- Bloque 4 (catálogo y acciones): tira de categorías de la portada, que hoy no se dibuja por catálogo vacío; aviso del formulario de contacto deshabilitado.
- Bloque 6 (medios): la marca se dibuja como texto mientras no haya archivo de logotipo.
- Bloque 7 (ajuste previo a migrar un comercio): pie distinto del de la referencia; teléfono repetido en el pie; un mismo número en dos ubicaciones se ve dos veces; orden de imagen y texto en una columna, que se resuelve en los datos de cada bloque y no en el render.
- Aceptadas sin cambio: rellenos particulares de cada sección de la portada y de la última sección de «Quiénes somos»; primer párrafo del documento legal reemplazado por el aviso del comercio; botón de pausa del carrusel (accesibilidad); contacto agrupado por ubicación.

El detalle por página y ancho está fuera del repositorio, en el informe de comparación del equipo.

Decisiones tomadas:

- El plazo pendiente es el aviso del comercio.
- La copia del sitio de referencia queda fuera del repositorio.
- La tienda solo se dibuja con catálogo ficticio.
- El criterio 3 se comprueba con huellas SHA-256: 34 de texto y 170 de archivo.
- La comparación visual se hace con fotos tapadas.
- Diseño base de imagen y texto: en una columna se sigue el orden del documento (imagen a la izquierda: arriba; a la derecha: abajo), como en lo publicado.
- Diseño base de imagen y texto: el texto alineado a la derecha se centra por debajo de 768 px.
- Diseño base de contacto: cada ubicación se agrupa con sus teléfonos y horarios.
- Diseño base del texto: ningún color de texto lleva transparencia (lo vigila una prueba).

### Cómo correr la comparación (PR G)

Todo se ejecuta desde la raíz del repositorio y los datos viven en `.referencia/` (nunca se versionan).

1. `.referencia/` debe tener `sitio.json` (el sitio de referencia como dato del esquema), `rutas.json` (`contenido` y `sistema`) y, para las huellas, `terminos.txt` (`tipo<TAB>valor`). La copia de `sitio.json` está en `~/CLAUDE_DESCARGAS`.
2. Servidor propio: `pnpm build && APP_ENV=local NOVUSITIOS_SITE_FILE=.referencia/sitio.json NOVUSITIOS_CATALOG_FILE=.referencia/catalogo.json pnpm exec next start -p <puerto>` (el catálogo es opcional: sin él queda vacío); al terminar, detener ese proceso.
3. Rutas, títulos, descripciones y barra final: `REFERENCIA_URL=<base> NOVUSITIOS_URL=http://127.0.0.1:<puerto> pnpm run referencia:rutas` (resultado en `.referencia/rutas-resultado.json`).
4. Capturas de base (solo lectura del sitio de referencia): `REFERENCIA_URL=<base de la referencia> pnpm run referencia:capturas`. No defina `REFERENCIA_TOKEN` salvo que la referencia sea privada: solo se envía al origen de `REFERENCIA_URL` y solo en este modo.
5. Comparación: `COMPARAR_URL=http://127.0.0.1:<puerto> pnpm run referencia:comparar`. Anchos 375, 768 y 1440; imágenes y catálogo tapados; tolerancia fija de 0,5 %. Cada página informa el porcentaje de píxeles distintos y la diferencia de altura, y falla si supera la tolerancia o si las alturas difieren. Resultado en `.referencia/comparacion-resultado.json` y diferencias en `.referencia/diferencias/`.
6. Borrar `test-results/` al terminar. Huellas nuevas: `pnpm run criterio3:huellas` (simulación) y `-- --aplicar`.

## Fase 0, bloque 4: aislamiento por comercio (cerrado el 2026-12-23)

Plan en nueve PR, cada uno desde `main` en `feat/aislamiento-<letra>`.

- [x] PR A: configuración por comercio y ruta interna reservada (PR 23, fusionado).
- [x] PR B: catálogo validado por registro, cotización en centavos y comercio simulado (PR 29, fusionado).
- [x] PR C: armazón sin `html`, tema como hoja de estilo y barrera de errores por bloque (PR 28, fusionado).
- [x] PR D: contexto del comercio y acceso único a datos, con pruebas de aislamiento (PR 31, fusionado).
- [x] PR E: resolución por dominio en el `proxy`, ruta interna y caché por comercio (PR 32, fusionado).
- [x] PR F: 404 real, mapa del sitio y `robots.txt` con el dominio del comercio (PR 33, fusionado).
- [x] PR G: agregar al carrito, cotización del servidor y búsqueda (PR 34, fusionado).
- [x] PR H: contacto por POST y aviso (PR 35, fusionado).
- [x] Corrección: la dirección de un visitante ya no llega a la copia en caché de otro (PR 36, fusionado).
- [x] PR I: cierre del bloque. Guion de verificación (`docs/AISLAMIENTO.md`), probado en local y en staging.
- [x] Verificación de aislamiento en staging: se corrió el 2026-12-23 con los tres comercios de prueba y el pedido de prueba ya publicado: 58 comprobaciones, 0 con falla (evidencia fuera del repositorio).
- [ ] Comparación visual con la referencia para tienda, categoría y producto: **pendiente** (necesita datos que no están en el repositorio). Pasa a los bloques siguientes; no impidió el cierre.
- [x] PR G2: pedido y pago de prueba con comercio simulado y QR falso, solo fuera de producción (PR 38, fusionado).

Decisiones del dueño (2026-12-20):

1. El bloque incluye el pedido y el pago de prueba, con comercio simulado y QR falso. Solo fuera de producción.
2. Requisito para la fase 1: la CDN nunca sirve contenido viejo. No se usa `stale-while-revalidate` en la CDN.
3. Reasignación del plan (no es decisión del dueño): la cuenta de cómputo por defecto se trata en el bloque 5, porque el bloque 4 no toca Firestore.

Cierre del bloque 4 (2026-12-23). Los once PR están en `main` y publicados en staging. Lo que el bloque dejó para después está en «Condiciones previas a producción». El relevo para el bloque 5 es `Prompts/relevo-fase0-bloque5.md`.

## Fase 0, bloque 5: revisiones y publicación (cerrado el 2027-01-01)

Qué quedó: el contenido de cada comercio vive en su propia base de Firestore como revisiones de solo creación; publicar y revertir es mover un puntero, con su registro de auditoría en el mismo lote; la aplicación lee de Firestore detrás del mismo acceso a datos, con una versión fija por petición; los límites de solicitudes y los pedidos de prueba son comunes a las instancias. Guía de operación: `docs/PUBLICACION.md`. Todo en staging; producción no existe.

- [x] PR A: versión publicada e instantánea por petición (PR 42).
- [x] PR C: guiones idempotentes de nube, con simulación por omisión (PR 43).
- [x] PR B: paquete de almacén: revisiones, puntero y auditoría (PR 44).
- [x] PR D: herramienta de operador y guion del criterio 5 (PR 46).
- [x] PR E: la aplicación lee de Firestore (PR 47); activado en staging con `NOVUSITIOS_STORE=firestore`.
- [x] PR F: límites y tope de contacto compartidos (PR 48).
- [x] PR G: pedidos de prueba compartidos (PR 49).
- [x] PR J: guiones de los criterios 6 y 7 y guía de operación (PR 50).
- Medios y logotipo (PR H) y reglas de aprobación (PR I) pasan al bloque 6, por decisión del dueño del 2026-12-29.

Recursos de staging, aplicados uno por uno con autorización del dueño y comprobados con una segunda corrida sin cambios: una base por comercio de prueba, una de publicación y una de estado, con protección contra borrado; respaldo diario con 30 días de retención; vencimiento automático en límites y pedidos; roles propios de mínimo privilegio y una cuenta de operador que se usa por suplantación, sin claves. A la cuenta de cómputo se le retiró el rol amplio que tenía.

Criterios de salida:

| Criterio | Resultado | Medido |
|---|---|---|
| 5. Una revisión no se puede modificar ni borrar con el rol previsto para la consola | Cumplido (2026-12-30) | Crear, permitido; 13 formas de modificar o borrar, denegadas; mover el puntero y tocar el estado, denegado; control positivo con el dueño. La cuenta de prueba se creó y se borró |
| 6. Publicar o revertir llega a todas las instancias en 30 s o menos | Cumplido (2026-12-30) | 20 repeticiones válidas con 3 instancias: máximo 5 s, mediana 3,9 s, 0 regresiones, 0 respuestas distintas de 200 en 8616 peticiones |
| 7. Ensayo de restauración de un respaldo | Cumplido (2027-01-01) | Respaldo diario de un comercio de prueba restaurado en una base nueva en 6 min 17 s; comparación con 0 diferencias; el servicio atendió desde la base restaurada menos de 2 min después del cambio de base (guion de aislamiento sin fallas); se volvió a la base original y la copia se borró. La base es de prueba y muy pequeña: el tiempo no vale para un catálogo real |

Después de cada fusión se corrió en staging el guion de aislamiento, siempre sin fallas; desde la activación, exigiendo que los tres comercios lean de Firestore (64 comprobaciones). El 2027-01-01 se repitió con las 3 instancias forzadas y respondiendo las tres, sobre la base restaurada: 64 comprobaciones, 0 con falla.

Decisiones del dueño (2026-12-29): el bloque incluye el núcleo más límites y pedidos compartidos; se retira el permiso amplio de la cuenta de cómputo; el tope de contacto es un cupo común con aviso.

Límites conocidos, que no impiden staging y sí producción, están en «Condiciones previas a producción».

Cierre del bloque 5 (2027-01-01). Los ocho PR están en `main` y publicados en staging, y los criterios 5, 6 y 7 están cumplidos con evidencia guardada fuera del repositorio. El mínimo de instancias quedó sin definir y no quedan recursos temporales. El relevo para el bloque 6 es `Prompts/relevo-fase0-bloque6.md`.

## Medición del esfuerzo

Una semana-persona equivale a 40 horas, sumando horas de persona (decidir y revisar) y horas de sesión de agentes.

| Bloque | Inicio | Cierre | Horas de persona | Horas de agentes |
|---|---|---|---|---|
| 0 | 2026-12-18 | 2026-12-18 | sin registrar | sin registrar |
| 1 | 2026-12-19 | 2026-12-19 | sin registrar | sin registrar |
| 2 | 2026-12-19 | 2026-12-19 | sin registrar | 1,3 h de subagentes (17 corridas); la sesión que orquesta no se midió |
| 3 | 2026-12-19 | 2026-12-20 | sin registrar (decisiones por botón) | 14,7 h de reloj entre el cierre del bloque 2 y la fusión del PR 21, con agentes y esperas de CI incluidas; las horas netas de agentes no se midieron |
| 4 | 2026-12-20 | 2026-12-23 | sin registrar (decisiones por botón) | sin medir: 11 PR, con una pausa del 20 al 22 de diciembre |
| 5 | 2026-12-29 | 2027-01-01 | sin registrar (decisiones por botón) | sin medir: 8 PR en dos días, con revisión de código y de seguridad en dos rondas por PR |
| 6 | pendiente | pendiente | — | — |

## Pendientes con fecha

| Pendiente | Severidad | Compromiso |
|---|---|---|
| `minimumReleaseAge: 10080` en `pnpm-workspace.yaml`: hoy lo incumplen dependencias de Vitest publicadas hace menos de 7 días | Media (Semgrep) | 2027-01-17 |
| `trustPolicy: no-downgrade`: hoy rechaza `undici-types@6.21.0`, dependencia de `@types/node` 22 | Media (Semgrep) | 2027-01-17 |
| Cuatro dependencias indirectas quedaron en la versión anterior por tener menos de 7 días publicada la nueva (`enhanced-resolve` 5.27.2, `tldts` y `tldts-core` 7.6.7, `whatwg-url` 17.3.1): una re-resolución del lockfile las subirá; se resuelve al activar `minimumReleaseAge` con sus exclusiones | Baja | 2027-01-17 |
| La dirección (ruta, consulta o texto buscado) de un visitante quedaba en la copia en caché que recibía otro del mismo comercio. Cerrado al fusionar el PR 36: el `proxy` pide la dirección canónica a su propio servidor y `tests/build/fuga-url.test.mjs` lo comprueba al compilar la imagen. Límite aceptado: en una entrada creada por una petición de React, los datos pueden llevar `?_rsc=<resumen de cabeceras>`, que Next valida antes de dibujar | Alta | Cerrado |
| La variable `HEALTH_PATH` del repositorio debe seguir en `/health/` (con barra final): sin ella el canary de producción recibe un 308 y revierte el despliegue | — | Permanente |
| Un bloque continuo de texto con formato de más de 4 000 caracteres se rechaza al guardar. Revisado en el PR G con los textos reales del sitio de referencia: el tramo continuo más largo mide 553 caracteres y la política completa, 2 964; el tope no estorba. Cerrado al fusionar el PR G | Media | Cerrado |
| La descripción por omisión de la referencia mide 167 caracteres y el esquema admite 160: se recortó al armar la revisión; decidir si se sube el tope o se acorta el texto del comercio | Baja | Bloque 7 |
| `text-on-surface` de la referencia da 3,69:1 (el plan decía 3,70:1): sigue aceptado como excepción registrada | Baja | Bloque 7 |
| Una ruta inexistente responde 200 con `noindex` (Next con Cache Components envía el armazón antes de decidir el 404): el estado 404 real lo da el `proxy` del bloque 4. Decidido el 2026-12-19: se resuelve con el `proxy` del bloque 4 | Media | Cerrado (PR 33) |
| El mapa del sitio y la línea `Sitemap:` de `robots.txt` usan el origen de la petición: fijar el dominio del comercio en el bloque 4, antes de cualquier producción | Alta | Cerrado (PR 33) |
| La cabecera no marca el enlace activo (`aria-current`) | Baja | Cerrado (bloque 4) |
| Formulario de contacto: el envío debe ser POST explícito (un formulario de un solo campo sin botón de envío se enviaría por GET con Enter) | Media | Cerrado (PR 35) |
| Barrera de errores por bloque cuando los datos lleguen de la base (hoy un bloque que lanza rompe toda la página) | Media | Cerrado (PR 28) |
| `robots.txt` y `sitemap.xml` no llevan `Cache-Control` propio: cuando haya caché con varios comercios, la clave debe incluir al comercio | Media | Cerrado (PR 32 y 33) |
| Pago: la página solo muestra su aviso (el buscador y el carrito se cerraron en el PR 34). En producción lo sigue mostrando; fuera de ella hay pedido y pago de prueba (PR 38) | Media | Cerrado (PR 38) |
| Las imágenes de producto y categoría traen una ruta del propio sitio (`CatalogImage.src`), no una referencia del registro de medios; el catálogo ficticio no tiene imágenes | Media | Bloque 6, con los medios |
| El adaptador del catálogo real valida cada producto y categoría con un esquema y descarta el registro inválido (hoy un producto sin `images` tumba la vista) | Media | Cerrado (PR 29) |
| Quitar la importación de los datos de prueba de `lib/sitio/fuente.ts` al reemplazarla por el contexto del comercio | Media | Cerrado (PR 31 y 32) |
| La tienda lista los productos de las categorías raíz (el puerto de catálogo no tiene un listado completo) y no muestra subcategorías | Media | Cerrado (bloque 4) |
| Alerta de CodeQL `js/file-access-to-http` en `scripts/referencia/rutas.mts`: descartada como falso positivo (las rutas cumplen `^\/([a-z0-9-]+\/)*$` y el origen es fijo) | Baja | Cerrado |
| `.github/dependabot.yml` vigila `terraform` en `/infra` y `pip` en `/`, que no existen: esas dos corridas de Dependabot fallan (solo ruido) | Baja | 2027-01-17 |
| Pie distinto del de la referencia (columnas, rótulo de horarios y altura menor en la referencia) | Baja | Bloque 7 (ajuste previo a migrar un comercio) |
| Teléfono repetido en el pie (enlace general y número dentro de la ubicación) | Baja | Bloque 7 (ajuste previo a migrar un comercio) |
| Un mismo número en dos ubicaciones se ve dos veces | Baja | Bloque 7 (ajuste previo a migrar un comercio) |
| Diferencias visuales que quedan tras el ajuste (relleno de «Quiénes somos», portada, política, aviso del formulario): aceptarlas por escrito o asignarlas al bloque 4 | Baja | Cerrado (aceptadas el 2026-12-20) |
| Producción: proyecto, identidad y Environment `production` con aprobador | — | Antes del primer tag |

## Condiciones previas a producción y pendientes de las revisiones del bloque 4

| Condición o pendiente | Cuándo | Responsable |
|---|---|---|
| Pasar los límites de solicitudes a un almacén compartido | Cerrado (PR 48) | Desarrollo |
| Revisar el tope total de mensajes por comercio y pasarlo a un almacén compartido | Cerrado en staging (PR 48); antes de producción, lo que sigue abajo | Desarrollo |
| Revisar la configuración de red y del servicio al agregar un balanceador | Al agregar el balanceador | Desarrollo, con autorización del propietario |
| Definir y probar la configuración de la CDN, que nunca sirve contenido viejo | Fase 1, antes de la CDN | Desarrollo |
| Fijar los plazos internos con latencias reales medidas | Antes de producción | Desarrollo |
| Ampliar los controles obligatorios para fusionar | Antes de producción | Propietario |
| Refrescar los datos en memoria cuando cambien secretos o catálogos | Cerrado para el contenido (PR 47): vigencia de 5 s | Desarrollo |
| Cubrir los cambios de solo documentación con las pruebas de contenido | Antes de producción | Propietario |
| Cerrar los hallazgos de severidad media del análisis estático (ver «Pendientes con fecha») | 2027-01-17 | Desarrollo |
| Revisar la caché del optimizador de imágenes cuando haya imágenes | Bloque 6, con los medios | Desarrollo |
| Revisar el largo de los identificadores de comercio en las direcciones de etiqueta (`docs/AISLAMIENTO.md`) | Fase 1 | Desarrollo |
| Límite compartido: con ráfagas o contención sobre una misma clave casi no actúa y vale el local; el techo de gasto y el corte son comunes a los comercios de una instancia; un conflicto de escritura se trata como caída (detalle en `docs/AISLAMIENTO.md`) | Antes de producción | Desarrollo |
| Tope por comercio de mensajes de contacto: agotarlo es barato ahora que rige en todas las instancias; falta un reto anti-robot o un contador fragmentado | Antes de producción | Desarrollo |
| Máximo de instancias explícito y alerta de presupuesto; la sal de los límites, en el gestor de secretos | Antes de producción | Desarrollo, con autorización del propietario |
| Lectura de Firestore: si la versión pedida no está en memoria, la página lee y esa respuesta sale sin caché; la lista de punteros no tiene tope de lecturas pendientes; la comprobación del contexto de arranque en la salud rige solo fuera de producción | Antes de producción | Desarrollo |
| Decidir el máximo de antigüedad admisible de lo que se sirve cuando Firestore no responde | Antes de producción | Propietario |
| Pedidos: vigencia menor para los no pagados o cupo diario por dirección; política de retención y de acceso a datos personales si el almacén se usa para pedidos reales; al agregar un campo al pedido, desplegar primero su lectura | Antes de pedidos reales | Desarrollo y propietario |
| Operador: el campo «por» de la auditoría es declarativo; asociar cuenta y alias, o un registro independiente, antes de un segundo operador | Antes de un segundo operador | Desarrollo |
| Restaurar la base de publicación no tiene procedimiento probado (su nombre es fijo) | Antes de producción | Desarrollo |
| Aviso por correo cuando se agota el tope de contacto: decidido el 2026-12-29 y sin hacer; hoy solo queda en el registro del servicio y no hay ninguna alerta creada | Bloque 6 | Desarrollo, con autorización del propietario |
| El emulador de Firestore escribe, mientras corre, un archivo de depuración en la carpeta de trabajo con el entorno del proceso: git lo ignora y se borra al cerrar, pero conviene enviarlo fuera del proyecto | Bloque 6 | Desarrollo |
