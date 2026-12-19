# Bloque 1: pruebas de riesgo

Fecha: 2026-12-19. Ambiente: staging. Código y resultados: rama `chore/exp-bloque1-no-fusionar` (commit `486bcd2`), que no se fusiona. Todos los datos son ficticios (`demo-a`, `demo-b`).

## Veredictos

| Prueba | Pregunta | Veredicto |
|---|---|---|
| (a) | ¿Se puede dar a una identidad permiso de crear revisiones sin poder sobrescribirlas ni borrarlas, limitado a una base? | **Sí** |
| (b) | ¿Un puntero leído con memoria corta se ve igual en las 3 instancias dentro del plazo y no vuelve a lo viejo? | **Sí** |
| (c) | ¿La reescritura por dominio conserva la caché y la respuesta lleva el plazo de la CDN? | **Sí, con un cambio de diseño** (la ruta interna no puede empezar con guion bajo) |

Ninguna prueba obliga a usar las alternativas previstas en el plan.

## (a) Crear sin modificar

Rol personalizado con `datastore.entities.create`, `get` y `list`, otorgado a una cuenta de servicio con condición de IAM sobre una sola base con nombre. Las escrituras se hicieron por REST, una por cada forma que ofrece la API.

- 19 de 19 casos cumplen. Crear un documento nuevo funciona; todo intento de modificar uno existente da 403: `commit` sin precondición, con `exists=true`, con máscara y con transformación, `batchWrite` en sus tres formas y `PATCH`.
- Borrado: en el guion, solo `batchWrite` con borrado apuntaba a un documento existente; los casos de `commit` con borrado y `DELETE` apuntaban a uno que no existía. Se repitieron a mano sobre un documento recién creado por la misma cuenta: ambos dieron 403 y el documento quedó intacto. Esa repetición no está en los archivos de resultados.
- El caso crítico (`batchWrite` con `exists=true`, que la tabla oficial lista con solo el permiso de crear) también fue rechazado.
- La condición por base funciona: la misma cuenta no puede leer ni crear en la otra base.
- Control: el dueño del proyecto, con los mismos casos, sí modifica y borra. Un caso del control aparece como «no cumple» por un defecto del guion (espera «ya existe» sobre un documento que el caso anterior ya borró); no afecta el veredicto.

Reglas que salen de aquí para el bloque 5:

1. Las revisiones se escriben con `create()` (precondición `exists=false`). `set()` falla siempre con este rol, también sobre un documento nuevo.
2. Hoy pueden sobrescribir o borrar en Firestore, además del dueño, toda carga que corra con la cuenta de cómputo por defecto del proyecto, que tiene el rol de editor (salida de `quien-puede.sh` del 2026-12-19, no guardada en los resultados). **Decisión pendiente del bloque 5:** quitarle ese rol o garantizar que ningún servicio la use.
3. Por comprobar en el bloque 5: si el SDK oficial necesita además `datastore.databases.getMetadata`.

## (b) Puntero con memoria corta y 3 instancias

Servicio con mínimo y máximo de 3 instancias. El `proxy` lee el puntero de Firestore y lo guarda 5 s en memoria del proceso. Se cambió el puntero 20 veces con tráfico continuo (ráfagas de 6 solicitudes; en la práctica una ráfaga cada 0,5 a 0,8 s) antes, durante y después de cada cambio.

- En las 20 repeticiones respondieron las 3 instancias.
- Tiempo hasta que la última instancia mostró el valor nuevo: máximo 4,5 s (plazo: 5 s de memoria más 2 s de margen).
- Respuestas con el valor viejo pasado el plazo: 0. Regresiones (nuevo y luego viejo): 0. Diferencias entre la cabecera y el cuerpo: 0.
- La memoria del módulo del `proxy` persiste entre solicitudes en Cloud Run.

Una primera corrida sin tráfico entre repeticiones dio 0 ms en casi todas: la memoria ya estaba vencida al escribir. Se descartó y se conserva como `b-resumen-sin-trafico.json`.

Límites de la medición:

- El servicio corrió con una solicitud a la vez por instancia (`concurrency=1`); con más concurrencia habría lecturas simultáneas del puntero, que la memoria actual no agrupa.
- Las memorias de las tres instancias quedaron casi en fase: en 11 de 20 repeticiones convergieron en la misma ráfaga y en 3 el máximo fue 0. La muestra útil es menor que 20.
- Lo viejo fuera de plazo y las regresiones se observaron solo hasta unos 10 s después de cada cambio; las ráfagas entre repeticiones no se analizan.
- El guion descarta las respuestas distintas de 200 (no hubo ninguna).

Además, esto mide la capa del puntero. El tiempo total de una reversión suma el plazo de la CDN (30 s en esta prueba), que aquí no se midió porque no hay CDN delante.

## (c) Dominio y caché

Dos etiquetas de la misma revisión de Cloud Run dan dos direcciones; el `proxy` resuelve el cliente por el `Host`, lee su puntero y reescribe a una ruta interna `/<interna>/<cliente>/<hash>/`.

- **Las etiquetas sirven como dos dominios.** El contenedor recibe en `Host` la dirección de la etiqueta; cada dirección devolvió siempre su cliente y su hash; la dirección base (host desconocido) da 404.
- **La página queda en caché:** en el cliente a, un solo momento de renderizado por instancia y `x-nextjs-cache: MISS` y luego `HIT`, con un hash que no se generó al compilar. En el cliente b una instancia dio `MISS` y otra mostró dos renderizados con `STALE`: sirvió la copia anterior mientras revalidaba, que es el comportamiento de `stale-while-revalidate`. Por eso el resumen automático marca `c1_cache: false`.
- **La respuesta lleva el plazo de la CDN:** `cache-control: s-maxage=30, stale-while-revalidate=270`, fijado por el perfil `cacheLife` (`revalidate: 30`, `expire: 300`).
- **La ruta interna no se puede pedir desde fuera:** 404 en las variantes probadas (normal, codificada, doblemente codificada, mayúsculas, con una cabecera de marca inventada). Una excepción: la ruta sin barra final responde 308 (en local, hacia la misma ruta con barra, que da 404; en staging se guardó solo el código). No es una fuga, pero muestra que la redirección de barra final ocurre antes del bloqueo; el bloque 4 debe cubrirla con una prueba.

Hallazgos que cambian el diseño:

1. **La carpeta interna no puede llamarse `_t`.** Con una carpeta `app/%5Ft/` (URL `/_t/`) la respuesta sale `private, no-store`; la misma página en una carpeta sin guion bajo sale con `s-maxage`. Medido en staging. En local se vio además que la compilación no prerenderiza esas rutas; esa observación no está en los archivos de resultados. No se investigó la causa dentro de Next.
2. **`await params` fuera de `<Suspense>`, con `export const instant = false`**, es la forma que dio `s-maxage`. En local, una variante con `<Suspense>` y sin `instant = false` salió `private, no-store`, pero cambia dos cosas a la vez y no está en los archivos de resultados: queda como indicio, no como hecho medido.
3. **Fijar `Cache-Control` a mano dio resultados distintos en local y en staging.** En local (observación no guardada en los resultados) Next reemplazó por `private, no-store` el valor puesto desde el `proxy` y desde `headers()`; en staging esas dos variantes respondieron `public, s-maxage=30`, el valor puesto a mano, sobre una página que Next considera dinámica. La diferencia no se explicó. Además `headers()` aplicó ese valor también a un 404. Conclusión prudente: gobernar el plazo de la CDN con `cacheLife` y no fijar la cabecera a mano.
4. **El `proxy` corre dos veces** en una reescritura (la segunda, sobre la ruta interna); se observó en local (no está en los archivos de resultados) y el código de la rama depende de ello. El bloqueo de la ruta interna se resolvió con una marca aleatoria por proceso que el `proxy` pone en la solicitud reescrita y que un cliente no puede adivinar ni fijar. Es el mecanismo a llevar al bloque 4, con su prueba.
5. **No hay variante sin `stale-while-revalidate`.** Un `expire` menor de 5 minutos saca la página del prerenderizado, según la documentación de Next. Con `swr=270` una CDN puede servir contenido viejo hasta 5 minutos mientras revalida. **Decisión pendiente:** aceptar esa ventana, o que la CDN ignore `stale-while-revalidate`, o purgar la CDN al publicar y al revertir.

## Sin comprobar

- El comportamiento con una CDN real delante (no la hay en staging).
- Las solicitudes de navegación de React (`RSC: 1`) respondieron 307, en local y en staging; no se investigó. Esa respuesta lleva una cabecera `x-nextjs-rewritten-path` con la ruta interna y el hash: el bloque 4 debe decidir si la quita.
- La respuesta lleva `Vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch, Accept-Encoding`, que condiciona cómo la guarda una CDN.
- El resumen automático de `verificar.mjs` marca mal `c2` y `c3`: agrupa por nombre de variante y el resultado de la dirección base (404, sin cabecera) pisa los de a y b. Los veredictos de (c) salen de las cabeceras crudas guardadas en `c.json`.
- La rama de experimentos tiene 2 hallazgos altos de Semgrep por las URL `http://` del servidor de metadatos de Google Cloud, que solo atiende por HTTP dentro de la máquina. No se creó excepción porque la rama no se fusiona; el bloque 5 usará la biblioteca oficial de autenticación.

## Recursos temporales

Para las pruebas se crearon en staging dos bases de Firestore, un rol, dos cuentas de servicio y un servicio de Cloud Run, todos con prefijo `exp`. Se borran al cerrar el bloque; el guion está en `experimentos/bloque1/gcp/9-borrar.sh` de la rama de experimentos. La API de Firestore queda habilitada porque el bloque 5 la necesita.
