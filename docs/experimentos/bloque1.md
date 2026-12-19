# Bloque 1: pruebas de riesgo

Fecha: 2026-12-19. Ambiente: staging. Código y resultados crudos: rama `chore/exp-bloque1-no-fusionar` (commit `486bcd2`), que no se fusiona. Todos los datos son ficticios (`demo-a`, `demo-b`).

## Veredictos

| Prueba | Pregunta | Veredicto |
|---|---|---|
| (a) | ¿Se puede dar a una identidad permiso de crear revisiones sin poder sobrescribirlas ni borrarlas, limitado a una base? | **Sí** |
| (b) | ¿Un puntero leído con memoria corta se ve igual en las 3 instancias dentro del plazo y no vuelve a lo viejo? | **Sí** |
| (c) | ¿La reescritura por dominio conserva la caché y la respuesta lleva el plazo de la CDN? | **Sí, con un cambio de diseño** (la ruta interna no puede empezar con guion bajo) |

Ninguna prueba obliga a usar las alternativas previstas en el plan.

## (a) Crear sin modificar

Rol personalizado con `datastore.entities.create`, `get` y `list`, otorgado a una cuenta de servicio con condición de IAM sobre una sola base con nombre. Las escrituras se hicieron por REST, una por cada forma que ofrece la API.

- 19 de 19 casos cumplen. Crear un documento nuevo funciona; todo intento de modificar o borrar uno existente da 403: `commit` sin precondición, con `exists=true`, con máscara, con transformación, con borrado, `batchWrite` en sus tres formas, `PATCH` y `DELETE`.
- El caso crítico (`batchWrite` con `exists=true`, que la tabla oficial lista con solo el permiso de crear) también fue rechazado.
- La condición por base funciona: la misma cuenta no puede leer ni crear en la otra base.
- Control: el dueño del proyecto, con los mismos casos, sí modifica y borra. Un caso del control aparece como «no cumple» por un defecto del guion (espera «ya existe» sobre un documento que el caso anterior ya borró); no afecta el veredicto.

Reglas que salen de aquí para el bloque 5:

1. Las revisiones se escriben con `create()` (precondición `exists=false`). `set()` falla siempre con este rol, también sobre un documento nuevo.
2. Hoy pueden sobrescribir o borrar en Firestore, además del dueño, toda carga que corra con la cuenta de cómputo por defecto del proyecto, que tiene el rol de editor. **Decisión pendiente del bloque 5:** quitarle ese rol o garantizar que ningún servicio la use.
3. Por comprobar en el bloque 5: si el SDK oficial necesita además `datastore.databases.getMetadata`.

## (b) Puntero con memoria corta y 3 instancias

Servicio con mínimo y máximo de 3 instancias. El `proxy` lee el puntero de Firestore y lo guarda 5 s en memoria del proceso. Se cambió el puntero 20 veces con tráfico continuo (6 solicitudes cada 250 ms) antes, durante y después de cada cambio.

- En las 20 repeticiones respondieron las 3 instancias.
- Tiempo hasta que la última instancia mostró el valor nuevo: máximo 4,5 s (plazo: 5 s de memoria más 2 s de margen).
- Respuestas con el valor viejo pasado el plazo: 0. Regresiones (nuevo y luego viejo): 0. Diferencias entre la cabecera y el cuerpo: 0.
- La memoria del módulo del `proxy` persiste entre solicitudes en Cloud Run.

Una primera corrida sin tráfico entre repeticiones dio 0 ms en casi todas: la memoria ya estaba vencida al escribir. Se descartó y se conserva como `b-resumen-sin-trafico.json`.

Límite: esto mide la capa del puntero. El tiempo total de una reversión suma el plazo de la CDN (30 s en esta prueba), que aquí no se midió porque no hay CDN delante.

## (c) Dominio y caché

Dos etiquetas de la misma revisión de Cloud Run dan dos direcciones; el `proxy` resuelve el cliente por el `Host`, lee su puntero y reescribe a una ruta interna `/<interna>/<cliente>/<hash>/`.

- **Las etiquetas sirven como dos dominios.** El contenedor recibe en `Host` la dirección de la etiqueta; cada dirección devolvió siempre su cliente y su hash; la dirección base (host desconocido) da 404.
- **La página queda en caché:** un solo momento de renderizado por instancia, `x-nextjs-cache: MISS` y luego `HIT`, también para un hash que no se generó al compilar.
- **La respuesta lleva el plazo de la CDN:** `cache-control: s-maxage=30, stale-while-revalidate=270`, fijado por el perfil `cacheLife` (`revalidate: 30`, `expire: 300`).
- **La ruta interna no se puede pedir desde fuera:** 404 en todas las variantes probadas (normal, codificada, doblemente codificada, mayúsculas, con una cabecera de marca inventada).

Hallazgos que cambian el diseño:

1. **La carpeta interna no puede llamarse `_t`.** Una carpeta `app/%5Ft/` (URL `/_t/`) deja la ruta fuera del prerenderizado: `generateStaticParams` no la genera y toda respuesta sale `private, no-store`. La misma página en una carpeta sin guion bajo sale con `s-maxage`. Está medido; no se investigó la causa dentro de Next.
2. **`await params` va fuera de `<Suspense>`**, con `export const instant = false`. Dentro de `<Suspense>` la respuesta vuelve a salir `private, no-store`.
3. **Next pisa el `Cache-Control`** que se intente fijar desde el `proxy` o desde `headers()` en una página dinámica. El plazo de la CDN se gobierna solo con `cacheLife`.
4. **El `proxy` corre dos veces** en una reescritura (la segunda, sobre la ruta interna). El bloqueo de la ruta interna se resolvió con una marca aleatoria por proceso que el `proxy` pone en la solicitud reescrita y que un cliente no puede adivinar ni fijar. Es el mecanismo a llevar al bloque 4, con su prueba.
5. **No hay variante sin `stale-while-revalidate`.** Un `expire` menor de 5 minutos saca la página del prerenderizado, según la documentación de Next. Con `swr=270` una CDN puede servir contenido viejo hasta 5 minutos mientras revalida. **Decisión pendiente:** aceptar esa ventana, o que la CDN ignore `stale-while-revalidate`, o purgar la CDN al publicar y al revertir.

## Sin comprobar

- El comportamiento con una CDN real delante (no la hay en staging).
- Las solicitudes de navegación de React (`RSC: 1`) respondieron 307 en local; no se investigó.
- El resumen automático de `verificar.mjs` marca mal dos casillas (`c2` exige el texto exacto con `public`; `c3` está invertida). Los veredictos de (c) salen de las cabeceras crudas guardadas en `c.json`.
- La rama de experimentos tiene 2 hallazgos altos de Semgrep por las URL `http://` del servidor de metadatos de Google Cloud, que solo atiende por HTTP dentro de la máquina. No se creó excepción porque la rama no se fusiona; el bloque 5 usará la biblioteca oficial de autenticación.

## Recursos temporales

Para las pruebas se crearon en staging dos bases de Firestore, un rol, dos cuentas de servicio y un servicio de Cloud Run, todos con prefijo `exp`. Se borran al cerrar el bloque; el guion está en `experimentos/bloque1/gcp/9-borrar.sh` de la rama de experimentos. La API de Firestore queda habilitada porque el bloque 5 la necesita.
