# Verificación de aislamiento por comercio

`scripts/aislamiento/verificar.mts` comprueba contra un servidor en marcha que cada comercio de prueba (A, B y C, todos
ficticios) recibe solo lo suyo. Es la evidencia de cierre del bloque 4. La prueba concluyente de que la dirección de un
visitante no llega a la caché de otro es `pnpm run test:build`, que corre al compilar la imagen.

## Los comercios de prueba

| Comercio | Identificador | Dominio ficticio | Diferencia |
|---|---|---|---|
| A | `demo-a` | `demo-a.example` | Sitio A |
| B | `demo-b` | `demo-b.example` | Sitio B: otras direcciones, sin formulario de contacto |
| C | `demo-c` | `demo-c.example` | El mismo sitio que A (mismo hash), con otros precios |

## En local

```bash
pnpm run build
node scripts/aislamiento/verificar.mts --local
```

Levanta `.next/standalone/server.js` con `APP_ENV=staging`, habla con él con el `Host` de cada comercio, revisa además su
registro (cada mensaje de contacto se entregó solo a su comercio) y lo detiene. No necesita variables propias, y el
servidor hijo no hereda `NOVUSITIOS_TOKEN`, `NOVUSITIOS_URL_*`, `NOVUSITIOS_DEMO_SITE` ni `NOVUSITIOS_TRUSTED_PROXY_HOPS`.

## Contra un servidor desplegado

| Variable | Contenido |
|---|---|
| `NOVUSITIOS_URL_A` | `https://` y el dominio por el que se atiende A, sin ruta |
| `NOVUSITIOS_URL_B` | Igual, para B |
| `NOVUSITIOS_URL_C` | Igual, para C |
| `NOVUSITIOS_TOKEN` | Opcional: token de identidad, si el servicio es privado. Se envía como `Authorization: Bearer` |

```bash
node scripts/aislamiento/verificar.mts
```

El guion no escribe las direcciones ni el token. Solo admite `http` en el propio equipo (por ejemplo, un servidor con
`APP_ENV=local` y `http://demo-b.localhost:<puerto>`). La salida es una tabla en Markdown; el código de salida es 0 sin
fallas, 1 con alguna falla y 2 si falta una variable, no es válida o alguna dirección no responde como servidor de prueba.

Antes de sembrar marcas o enviar datos, el guion exige en las tres direcciones que `/health/` responda 200, que
`/robots.txt` sea el bloqueo total (`Disallow: /`) y que la portada muestre la marca ficticia del comercio de prueba. Si
algo no se cumple, no envía nada más y sale con código 2: no escribe en un sitio real.

## Cómo se atienden B y C en staging

El comercio sale de la cabecera `Host` (`lib/tenancy/resolucion.ts`; nunca `X-Forwarded-Host`). Fuera de producción:

1. Un dominio declarado por un comercio resuelve a ese comercio.
2. Un host `<identificador>---<resto>.run.app` resuelve al comercio `<identificador>`. Es la forma de la dirección propia de
   una etiqueta de revisión de Cloud Run.
3. Cualquier otro host cae en el comercio de respaldo (`NOVUSITIOS_DEMO_SITE`, o `demo-a`).

La dirección principal del servicio de staging cae en A. Para atender B y C hacen falta las etiquetas `demo-b` y
`demo-c` (y `demo-a`, para probar las tres igual); existen desde el 2026-12-23, creadas con autorización del propietario.
El pipeline de despliegue no las crea ni las mueve. Crearlas o quitarlas cambia la configuración del servicio y
**requiere la autorización del propietario**:

```bash
gcloud run services update-traffic <servicio> --region <region> --project <proyecto> \
  --update-tags=demo-a=LATEST,demo-b=LATEST,demo-c=LATEST
```

- Cada etiqueta tiene su dirección (`https://demo-b---…run.app`); la aplicación ve ese host completo en `Host` y toma lo
  anterior a `---`. Las direcciones se leen del servicio y no se escriben en el repositorio.
- Se deshace con `--remove-tags=demo-a,demo-b,demo-c`.
- Las etiquetas con `LATEST` siguen a la versión nueva después de cada despliegue: comprobado en los dos despliegues
  posteriores a su creación (2026-12-23). El guion falla en «misma versión desplegada» si alguna quedara atrás.
- Límite de largo: la primera parte del host (`<etiqueta>---<servicio>-…`) es una etiqueta DNS de 63 caracteres como
  máximo, y Cloud Run limita además el largo de la etiqueta junto con el del nombre del servicio (confirmar la cifra en su
  documentación oficial). Las tres de prueba son cortas; un identificador de comercio admite hasta 40 caracteres, así que
  esta vía no sirve necesariamente para cualquier comercio.

Token para un servicio privado, con una cuenta que pueda invocarlo (sin verificar contra las direcciones de etiqueta):

```bash
export NOVUSITIOS_TOKEN="$(gcloud auth print-identity-token)"
```

## Almacén Firestore

El servicio lee de memoria salvo que `NOVUSITIOS_STORE=firestore`. Con esa variable, el guion se corre además con
`--exige-firestore`: cada comercio debe informar `"almacen":"firestore"` en `/health/` (campo que no existe en producción).

```bash
node scripts/aislamiento/verificar.mts --exige-firestore
```

- `--local` fija `APP_ENV=staging`, y el emulador solo se admite en `local`: `--exige-firestore` no se combina con `--local`.
  De punta a punta contra el servidor compilado y el emulador sembrado se corre con la prueba siguiente, que además comprueba
  que ninguna lectura que caiga dentro del render rompa la página ni le quite la caché. No está en la suite normal; la corre
  `npm run test:rules` (y por lo tanto el CI), después de las pruebas del emulador y de compilar. Sola:

```bash
pnpm run build
npx --yes firebase-tools@15.28.1 emulators:exec --only firestore --project demo-pruebas "pnpm run test:build:firestore"
```

- Un comercio que no carga conserva su último estado válido o no entra; dos comercios con el mismo dominio quedan fuera los
  dos. Fuera de producción, un host sin comercio sigue cayendo en el de respaldo.

### Catálogo y versión publicada

Publicar rechaza un catálogo con algún registro inválido, así que la versión que calcula la aplicación (sobre lo validado)
coincide con la que calcula `@novusitios/almacen` (sobre lo guardado). Un catálogo así solo puede llegar a la base sin pasar
por la publicación, o si la aplicación desplegada exige más que quien publicó: el comercio carga con los registros válidos,
queda un `WARNING` «Registros de catálogo descartados» con su `tenantId` y la cantidad, y las dos versiones difieren.

### Antigüedad de lo servido

Si Firestore falla, cada instancia sigue sirviendo lo último que leyó. El registro `ERROR` lleva `antiguedadSegundos` y, fuera
de producción, `/health/` informa `almacenEdadSegundos`: los segundos desde que se confirmó el dato más viejo que se sirve.

**`almacenEdadSegundos` no sirve sola como alerta.** Crece también sin tráfico, porque cada instancia solo lee cuando llega una
petición: tras un rato inactiva, el primer fallo registra una antigüedad grande aunque Firestore acabe de caer. Para alertar
hay que combinarla con el `ERROR` de lectura repetido. La propia consulta de `/health/` provoca una lectura si lo leído venció.

| Constante (`lib/tenancy/almacen-firestore.ts`) | Valor | Estado |
|---|---|---|
| `MAX_SERVED_AGE_SECONDS` | `null` (sin máximo; nada lo aplica) | **Decisión pendiente del propietario** |

## Límite de solicitudes

Cada ruta de `/api/` cuenta primero en la instancia (`lib/http/limite.ts`); lo que ese límite rechaza no llega a Firestore.
Con `NOVUSITIOS_STORE=firestore` cuenta además entre instancias, en `limites` de `plataforma-estado`
(`lib/http/limite-compartido.ts`): ventana fija, un documento por ámbito y clave. El ámbito lleva siempre el comercio, fijado
por el servidor. Cada solicitud contada cuesta una lectura y una escritura (una rechazada, solo la lectura). La ventana local
nunca vence después que la compartida.

La dirección del visitante no se guarda: el identificador del documento es su HMAC con la sal de `ajustes/sal`. La sal vive
en la misma base que los datos, así que es **seudonimización, no anonimato**: quien lea la base puede probar direcciones.

No hay borrado: los documentos vencen por `expiraEn` (vencimiento automático de Firestore, que puede tardar); la vigencia se
comprueba con `venceEn`.

### Cuándo vale solo el límite de la instancia

En esos casos los topes se multiplican por el número de instancias y queda un `WARNING` «Límite compartido no disponible»
con su `causa`, uno por causa, ventana de 10 minutos e instancia. El mensaje del error no se registra.

| `causa` | Qué ocurrió |
|---|---|
| `plazo` | La cuenta tardó más de 1 s |
| `permiso` | La cuenta del servicio no tiene permiso sobre la base |
| `sal` | No se pudo leer o crear la sal |
| `tope` | 100 operaciones sin respuesta, o 600 cuentas compartidas en el último minuto |
| `corte` | Cortacircuito abierto tras un fallo: 5 s, que se duplican hasta 60 s, y un solo sondeo |
| `otro` | Cualquier otro fallo, incluida la contención |

**No solo ocurre por caída o lentitud.** Cada cuenta es una transacción sobre un documento, con dos intentos: una ráfaga
sobre una misma clave produce contención, y **eso se puede provocar**. Además, un fallo abre el cortacircuito para todas las
claves de la instancia. Medido contra el emulador (no contra Firestore real): en una ráfaga de 40 solicitudes sobre una clave
con tope 5, repartidas como 40 instancias distintas, pasaron las 40. Dentro de una sola instancia el límite local sigue
valiendo.

### Tope de mensajes por comercio

60 cada 10 minutos. Al 80 % queda un `WARNING` y al llegar a 60, un `ERROR` «Tope de mensajes de contacto alcanzado» (uno
por ventana e instancia que lo observe). El visitante ve el error: el mensaje no se descarta en silencio. Con `memoria` no hay
aviso previo y el rechazo se registra como `WARNING`.

El tope rige ahora en todas las instancias juntas, así que **agotarlo es más barato que antes**: bastan 12 direcciones con
5 mensajes cada una para dejar al comercio sin formulario durante el resto de la ventana.

### Antes de producción

- [ ] Máximo de instancias explícito y alerta de presupuesto.
- [ ] Reto anti-robot o contador fragmentado para el tope por comercio.
- [ ] Sal en el gestor de secretos, fuera de la base que la usa.
- [ ] Pedidos: vigencia menor para los que no se pagan o cupo diario por dirección.
- [ ] Si el almacén de pedidos se reutiliza para pedidos reales: política de retención de datos personales.
- [ ] Medir contención y latencia reales, incluido el primer arranque.
- [ ] El techo de cuentas compartidas por minuto y el corte tras un fallo son comunes a todos los comercios de una instancia:
      el tráfico contra un comercio puede dejar a los demás, en esa instancia, solo con su límite local. Pasar a un techo por
      comercio o reservar una parte para el contacto.
- [ ] Un conflicto entre escrituras de una misma clave se trata hoy como una caída (causa `otro`) y abre el corte: darle causa
      propia y que no lo abra.

## Pedidos de prueba

Solo existen fuera de producción. Con `NOVUSITIOS_STORE=firestore` se guardan en `plataforma-estado` y los comparten todas las
instancias: `pedidos/{tenantId}/items/{ref}` y `pedidos/{tenantId}/claves/{hash}`. El comercio va en la ruta y lo fija el
servidor. La clave de idempotencia y el token de acceso se guardan solo como hash.

| Regla | Valor |
|---|---|
| Vigencia del pedido | 24 h |
| Vigencia de la clave de idempotencia | 10 min |
| Pedidos vigentes por comercio | 200; el siguiente recibe 429 y no se desaloja ninguno |
| Plazo por operación | 5 s |
| Operaciones sin respuesta por instancia | 100; por encima, 503 inmediato |

- No hay borrado: los documentos vencen por `expiraEn` (vencimiento automático de Firestore, que puede tardar); la vigencia
  se comprueba siempre al leer.
- **Sin alternativa local:** si Firestore falla o vence el plazo, la ruta responde 503 y queda un `ERROR` «Pedidos de prueba
  no disponibles» con `tenantId` y `causa`, sin datos del pedido ni el mensaje del error. Una escritura que venció el plazo puede
  completarse después: repetir con la misma clave devuelve ese pedido.
- Un reintento con la misma clave devuelve el pedido ya creado, aunque el producto se haya agotado o retirado entre tanto; con
  otro cuerpo, 409.
- El tope se cuenta antes de la transacción: bajo concurrencia es aproximado. Al llegar a él queda un `WARNING` «Tope de
  pedidos de prueba alcanzado» (uno cada 10 minutos por comercio e instancia).
- **El tope se puede agotar con poco:** 34 direcciones de una vez, o una sola en unas 5,5 horas (6 pedidos cada 10 minutos).
  El comercio queda sin pedidos de prueba hasta 24 horas, porque el servicio no borra documentos.
- Costo por creación: 5 operaciones (un conteo, la lectura que confirma que la referencia está libre, la lectura de la clave y
  dos escrituras) más 2 del límite de solicitudes.

| `causa` | Qué ocurrió |
|---|---|
| `plazo` | La operación tardó más de 5 s |
| `permiso` | La cuenta del servicio no tiene permiso sobre la base |
| `contencion` | La transacción se abortó por escrituras en conflicto |
| `tope` | 100 operaciones sin respuesta en la instancia |
| `comercio` | Un documento o un pedido es de otro comercio |
| `documento` | Un documento guardado no cumple el esquema; se trata como inexistente |
| `otro` | Cualquier otro fallo |

### Datos personales

El pedido guarda el nombre, el correo y el teléfono escritos en el formulario. Es un formulario de prueba: no corresponde usar
datos reales, y el navegador no los autocompleta.

- Quién puede leerlos: la cuenta de cómputo (la del servicio y, mientras conserve su permiso amplio, la que Google crea para
  Compute Engine) y quien administra el proyecto.
- El borrado lo hace el vencimiento automático de Firestore, que puede tardar más de las 24 horas de vigencia. El servicio deja
  de entregar el pedido a las 24 horas, pero el documento puede seguir en la base.

## Qué comprueba y qué no

Por comercio: fuga de la dirección (consulta, precarga, `_rsc`, texto buscado y ruta inexistente: 0 apariciones en HTML,
`RSC: 1` y precargas), salud y versión desplegada, marca y precio propios en 10 rondas intercaladas, acierto de caché, 404
real sin almacenar, ruta interna 404, mapa del sitio con el dominio canónico, `robots.txt`, cotización propia y rechazo de
montos del cliente, contacto (403 sin origen; 201 o 404 según el sitio), pedido de prueba (pendiente, pago simulado y pagado;
404 al leerlo o pagarlo con la dirección de otro comercio) y ausencia de cabeceras internas.
Fuera de producción exige además `x-novusitios-instancia` con forma de UUID: es pública a propósito e identifica la copia que respondió.

Límites fuera del modo `--local`:

- La entrega del contacto a cada comercio no se ve desde fuera: revisar en los registros del servicio las líneas
  «Contacto recibido» y su `tenantId`.
- La prueba de fuga solo es concluyente si la siembra crea la entrada de caché; cuando ya existía, la tabla lo dice.
- El contacto admite 5 envíos cada 10 minutos por dirección y comercio (entre instancias con Firestore; con `memoria`, por
  instancia): cada corrida gasta uno. Repetirla muchas veces seguidas da 429.
- `robots.txt` bloquea todo fuera de producción, así que es igual para los tres.
- Con `memoria`, los pedidos de prueba viven en cada instancia: con más de una, el pedido puede no encontrarse (falla) y el
  404 de otro comercio no probaría nada por sí solo. Con `firestore` son comunes a todas (ver «Pedidos de prueba»).
- Cada corrida crea un pedido por comercio; se admiten 6 cada 10 minutos por dirección y comercio (igual que el contacto,
  entre instancias solo con Firestore).
