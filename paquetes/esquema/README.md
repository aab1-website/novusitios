# @novusitios/esquema

Paquete de workspace, sin Next ni Firebase, que define el sitio de un comercio como datos tipados: tipos zod,
JSON canónico y su hash, tabla de clases de parámetros y migración de versión del esquema.

## Propósito

- Una sola definición del sitio (esquema v1) que valida y que describe sus propias rutas.
- Un identificador de contenido estable: el SHA-256 del JSON canónico.
- Una clase por cada ruta del esquema, comprobada por una prueba, para decidir quién aprueba cada cambio.
- Un mecanismo de migración para cuando el esquema cambie de versión.

Puntos de entrada (`exports`, apuntan al `.ts`, sin paso de compilación):

| Entrada | Contenido |
|---|---|
| `@novusitios/esquema` | Esquema, validación, JSON canónico, clases, rutas y migraciones. Puro: no importa `node:crypto`. |
| `@novusitios/esquema/hash` | `sha256Hex`, `hashJson`, `snapshotVersion`, `hashSite`, `mediaRefFromBytes` (usa `node:crypto`). |
| `@novusitios/esquema/fixtures` | Dos sitios de prueba ficticios y `fakeMediaRef`. |

## Reglas canónicas

`canonicalJson` es un subconjunto de RFC 8785 que solo admite enteros:

- Claves ordenadas por unidades de código UTF-16, sin espacios.
- Solo objetos planos, arreglos, textos, enteros seguros y booleanos.
- Rechaza `null` (salvo con `allowNull`), `undefined` en arreglos, números no enteros, enteros fuera del rango seguro, textos que no
  están en NFC, sustitutos UTF-16 sueltos y anidación de más de 64 niveles (esto corta también los ciclos).
- Una propiedad con valor `undefined` se omite, igual que si faltara.
- Nunca normaliza en silencio; `parseSite` normaliza a NFC antes de validar.
- El hash es SHA-256 del JSON canónico en UTF-8, en hexadecimal minúsculo y sin prefijo.
- El esquema valida en vez de transformar y no admite `null`: «pendiente» se escribe `"pending"`.
- `canonicalJson(value, { allowNull: true })` serializa `null` como `null` (RFC 8785), también dentro de arreglos. Lo usa
  `hashJson`, para datos como el catálogo; `hashSite` mantiene el modo estricto.

## Clases de parámetros

Cada ruta del esquema tiene una clase: `free`, `protected` o `locked`. La tabla es `PATH_CLASS_RULES`
(`src/classes.ts`):

- Las rutas no se escriben a mano: `schemaPathPatterns()` las enumera desde el JSON Schema del sitio.
- `*` coincide con un segmento; un `**` final coincide con el nodo y todos sus descendientes.
- Si varias reglas coinciden, gana la más restrictiva.
- `classOfPath(puntero)` devuelve la clase más restrictiva entre la ruta y todos sus descendientes;
  `classOfChange(punteros)` la más restrictiva entre varias rutas.
- Una ruta que no existe lanza `UnknownSchemaPathError`.
- La prueba «ninguna ruta sin clase» falla si un campo nuevo del esquema no tiene regla, si una regla no
  coincide con nada o si existe la regla comodín `/**`. Al agregar un campo, agregue también su regla.
- Las reglas de aprobación de cada clase no están aquí: son del bloque 5.

### Límites de la tabla de clases

La tabla de rutas se calcula y se congela al cargar el paquete, y las reglas y los rangos están congelados: un llamador no puede bajar la clase de una ruta modificando lo que el paquete exporta. El paquete **no** defiende contra código que ya se ejecuta dentro del mismo proceso y altera el entorno antes de cargarlo (por ejemplo, prototipos globales o el propio módulo): ese código ya controla el servidor. La clase de un cambio es una ayuda para decidir quién aprueba; la autorización real la aplica el servidor (bloque 5) y las reglas de acceso a los datos.

## Direcciones por comercio

Cada comercio elige las direcciones de tienda, carrito, pago, búsqueda, producto, categoría y confirmación del
pedido en el objeto `routes` (clase `protected`). Las cuatro primeras son direcciones fijas; las otras tres son
prefijos, que atienden `prefijo + slug + "/"`. `matchSystemRoute` resuelve una dirección contra esas rutas.

Reglas de convivencia con las páginas de contenido y entre las propias rutas (R4, R7 y R14) en
`src/references.ts`. La plataforma se reserva `/api/` y `/health/`.

## Cómo agregar una versión del esquema

1. Suba `CURRENT_SCHEMA_VERSION` y agregue la versión a `SUPPORTED_SCHEMA_VERSIONS` (`src/site.ts`), y ajuste
   el esquema y las reglas de `PATH_CLASS_RULES`.
2. Escriba una `Migration` `{ from, to, description, migrate }` y agréguela a `SITE_MIGRATIONS`
   (`src/migrations.ts`). `migrate` recibe una copia y debe devolver el documento con `schemaVersion === to`.
3. Pruebe la migración con documentos de la versión anterior (vea el ejemplo ficticio v1 a v2 en
   `src/migrations.test.ts`): no debe mutar la entrada, debe dar el mismo hash en dos corridas y la salida debe
   validar con el esquema nuevo.
4. `parseAnyVersion` migra y valida; `parseSite` solo acepta la versión vigente.

Cambiar `canonicalJson` cambia todos los identificadores de revisión: los vectores de `canonical.test.ts` lo impiden.

## Requisitos para quien dibuje el texto con formato

El esquema solo admite enlaces en línea `[texto](/ruta/)` y rechaza HTML, todo «<» pegado a otro texto (incluidos los autoenlaces `<...>`), imágenes, direcciones externas y esquemas como `mailto:` o `tel:`.

Qué garantiza hoy la prueba `src/richtext-commonmark.test.ts`: con un intérprete CommonMark puro (`micromark`, solo dependencia de pruebas, sin extensiones, sin HTML en crudo y sin protocolos peligrosos), todo texto que `richText` acepta, de un corpus literal, de los datos de prueba y de más de 20 000 textos generados con semilla fija, produce solo enlaces `href` internos que `markdownLinkTargets` ya validó, ninguna imagen ni `src`, y ninguna etiqueta que no sea de Markdown. El validador puede ser más estricto que el intérprete (por ejemplo, ante un corchete escapado o un código en línea), nunca más laxo.

Lo cumple `@novusitios/render` (`paquetes/render/src/richtext/RichText.tsx`), que dibuja el texto con `mdast-util-from-markdown` sin extensiones ni opciones (CommonMark puro, sin GFM ni HTML en crudo) y un traductor con lista blanca que produce elementos de React, sin inyectar HTML en cadena:

- Un `link` solo produce enlace si su destino cumple `RICH_LINK_TARGET_REGEX`, y su único atributo es `href`; si no, queda el texto.
- `html`, `image`, referencias, definiciones y cualquier nodo desconocido se dibujan como texto plano escapado, nunca como una etiqueta.
- Las direcciones y los correos escritos como texto simple no se convierten en enlace.

La prueba `paquetes/render/src/richtext/richtext-render.test.tsx` repite, contra ese intérprete y con el mismo corpus (`src/fixtures/richtext-corpus.ts`), la comprobación de arriba: todo texto que `richText` acepta produce solo `href` internos ya validados, ninguna imagen ni atributo extra y ninguna etiqueta fuera de la lista. Quien use otro intérprete para dibujar este texto debe mantener esa prueba contra el intérprete que use.

Topes de complejidad: `richText` rechaza más de 4 citas o listas seguidas al inicio de una línea, rachas de más de 64 «*» o «_», más de 2 000 de esos caracteres en total, más de 2 000 marcadores de cita o lista en total y cualquier bloque continuo de más de 4 000 caracteres (`RICH_TEXT_LIMITS`, `richTextComplexityIssue` y `splitRichTextChunks`, en `src/primitives.ts`). El motivo es de disponibilidad: el intérprete CommonMark se vuelve muy lento, o la recursión desborda la pila, con anidación, delimitadores repetidos o bloques muy largos de títulos, listas o continuaciones.

Análisis por tramos: el texto se parte en bloques de primer nivel independientes (cortes en líneas en blanco, fuera de un bloque cercado, antes de una línea en la columna 0 que no sea cita ni marcador de lista) y el dibujo analiza cada tramo por separado, de modo que el trabajo queda acotado por el tamaño del tramo y no por el del texto. Si el esquema rechaza un bloque por su longitud, se corrige separándolo con una línea en blanco seguida de un párrafo o un título. Un texto de más de 30 000 caracteres, con los totales superados, o un tramo demasiado largo o profundo (más de 16 niveles) se dibuja como texto plano. Quien dibuje este texto con otro intérprete debe aplicar topes equivalentes.

## Nota de construcción de la imagen

El `Dockerfile` copia el `package.json` de cada paquete antes de `pnpm install --frozen-lockfile`. Cada paquete
nuevo de `paquetes/` necesita su propia línea `COPY paquetes/<nombre>/package.json paquetes/<nombre>/`; sin ella,
la imagen no instala sus dependencias y `next build` falla al revisar tipos.
