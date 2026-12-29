# Fase 0, bloque 5 (revisiones y publicación): relevo del 2026-12-29

> **Caso de validación:** tres comercios ficticios (`demo-a`, `demo-b`, `demo-c`) y, solo en el equipo local,
> una copia de un sitio de referencia que vive en `.referencia/` (ignorada por git). Son instancias, no parte del
> diseño: nada del módulo se nombra por ellas y ningún dato suyo entra al repositorio, que es público.

Eres la sesión dedicada a continuar la fase 0 de NovuSitios desde el bloque 5: que el contenido de cada comercio
viva en una base propia, en revisiones que no se pueden modificar, y que publicar y revertir sea mover un puntero.
Las decisiones están en `ESTADO.md` y en el plan de la fase 0; este relevo las ejecuta. No se rediscute: construir
la plataforma, aislamiento lógico por comercio, contenido versionado y que la edición asistida toca solo contenido
y tema.

Lee primero, en este orden: `CLAUDE.md` entero, `ESTADO.md`, `.devsecops.yml`, y después:
- El plan de la fase 0 del 2026-12-16, fuera del repositorio: en `~/CLAUDE_DESCARGAS/`, el archivo que termina en
  `_plan-fase0-cms-ia_2026-12-16.md`. La fila del bloque 5 y los criterios de salida 5, 6 y 7 son la medida.
- `docs/experimentos/bloque1.md`: lo medido sobre Firestore (crear sin modificar, 19 de 19 casos), el puntero con
  3 instancias y las tres reglas que dejó para este bloque.
- `docs/AISLAMIENTO.md`: cómo se resuelve el comercio y cómo se verifica el aislamiento, en local y en staging.
- `~/CLAUDE_DESCARGAS/NOVUSITIOS_condiciones-previas-a-produccion_2026-12-23.md`: la lista detallada, con dueño,
  de lo que las revisiones del bloque 4 dejaron para este bloque. Está fuera del repositorio a propósito.
- `~/CLAUDE_DESCARGAS/NOVUSITIOS_plan-bloque4-aislamiento_2026-12-20.md`: decisiones de diseño del acceso a datos
  (el bloque 5 agrega la implementación sobre Firestore sin tocar a quien la usa).
- La guía de Next 16 en `node_modules/next/dist/docs/` antes de escribir código de Next.

## 1. Estado real

**Fusionado y publicado en staging (verificado el 2026-12-23):**
- Bloques 0 a 4 cerrados. `main` en `ce8e00f` (PR 38), publicado en staging.
- El guion `scripts/aislamiento/verificar.mts` corrió contra los tres comercios de prueba en staging:
  58 comprobaciones, 0 con falla. Incluye páginas, 404 real, ruta interna bloqueada, mapa del sitio por dominio,
  cotización, contacto, pedido y pago de prueba, y la fuga de dirección en caché.
- El servicio de staging tiene tres etiquetas de revisión (`demo-a`, `demo-b`, `demo-c`) que siguen solas a la
  última revisión. Se quitan con una sola orden (ver `docs/AISLAMIENTO.md`); quitarlas pide el botón del dueño.

**Verificado solo en local o en el CI:**
- 1380 pruebas, cobertura de líneas 99,53 %.
- Con el servidor compilado en modo producción, el pedido y el pago de prueba responden 404; con el entorno
  ausente o mal escrito, fallan cerrados.
- El recorrido en navegador (carrito, pedido, QR de prueba, pago simulado) y el análisis de accesibilidad.

**No verificado:**
- Navegador real contra staging: el servicio es privado y se probó con peticiones directas.
- Comparación visual con la referencia para tienda, categoría y producto (necesita un catálogo de referencia
  que no está en el repositorio).
- La salud en 503 con mala configuración y el límite de mensajes de contacto, en staging.
- Las horas netas del bloque 4 no se midieron.
- Nada de producción existe ni se probó. Producción no tiene comercios.

**Abierto, sin fusionar (Dependabot):**
- PR 25: sube Next de 16.5.2 a 16.5.3. La corrección de la fuga de dirección depende del comportamiento interno
  de Next: no fusionar sin ver en verde el paso `construir`, donde corre `tests/build/fuga-url.test.mjs`.
- PR 26 y PR 40: dependencias de desarrollo y acciones del CI.
- PR 39: salto mayor de Node (22 a 26) en la imagen. Decisión del dueño: tomarlo o configurar que Dependabot no
  proponga saltos mayores.

## 2. Pendientes con dueño y fecha

| Pendiente | Dueño | Fecha |
|---|---|---|
| Plan del bloque 5 (planificador), con sus decisiones para el dueño por botón | Sesión del bloque 5 | Antes de construir |
| Decidir qué se hace con la cuenta de cómputo por defecto, que hoy puede sobrescribir en Firestore | Dueño (botón); es un cambio de permisos | En el plan del bloque 5 |
| Comprobar si el SDK oficial de Firestore necesita un permiso más de lectura de metadatos | Sesión del bloque 5 | En el primer PR que use el SDK |
| Límites de solicitudes, tope de contacto y pedidos de prueba en un almacén compartido | Sesión del bloque 5 | En el bloque 5 |
| Refrescar los datos en memoria por comercio cuando cambien secretos o catálogo | Sesión del bloque 5 | En el bloque 5 |
| Resolutor de medios real y logotipo como imagen; caché del optimizador de imágenes | Sesión del bloque 5 | En el bloque 5 |
| Reglas de aprobación de cada clase de parámetro (hoy solo está la tabla de clases) | Sesión del bloque 5 | En el bloque 5 |
| Ampliar los controles obligatorios para fusionar (detalle fuera del repositorio) | Sesión de NovuSitios, con el estándar | 2027-01-17 |
| Dos alertas medias de Semgrep sobre la configuración de pnpm | Ver `ESTADO.md` | 2027-01-17 |
| Los cuatro PR de Dependabot abiertos | Dueño (botón por PR); la sesión opera | Al reanudar |
| Comparación visual de tienda, categoría y producto | Bloque 7 | Antes del cierre de la fase |
| Imágenes de producto y categoría por el registro de medios; excepción de contraste de `text-on-surface` | Sesión del bloque 5 | En el bloque 5 |
| Decisión de acceso a la consola (A4 del plan de la fase 0) | Dueño (botón) | Antes del bloque 6 |
| Pie, teléfono repetido y orden de imagen en una columna | Bloque 7 | Antes de migrar un comercio |
| Ramas locales y remotas de los bloques 2 y 3 ya fusionadas, sin borrar. `chore/exp-bloque1-no-fusionar` no está fusionada y la cita `docs/experimentos/bloque1.md`: no se borra | Sesión del bloque 5 (borrar pide botón) | Sin fecha |

## 3. Decisiones del dueño (sus botones, textuales)

Del 2026-12-22 y 2026-12-23:
- «Sí, reanudar el bloque 4».
- «Nombre, correo y teléfono»: los datos que pide el formulario del pedido de prueba.
- «Aceptar con límite»: el PR 33 se fusionó tras su segundo NO APTO, con la condición de cerrar la fuga de
  dirección en un PR aparte antes de cerrar el bloque. Se cumplió con el PR 36.
- «Sí, crear las 3 etiquetas»: etiquetas de revisión en el servicio de staging.
- «Sí, borrar lo ya fusionado»: se borraron las carpetas de trabajo y las ramas `feat/aislamiento-*` y `fix/*`
  del bloque 4. Queda `docs/relevo-bloque4`, local y remota, cuyo borrado pide botón.
- Una fusión por botón para cada PR fusionado entre el 23 y el 38.

Anteriores, en `ESTADO.md`: pedido y pago de prueba solo fuera de producción;
la CDN nunca sirve contenido viejo (fase 1); repositorio propio y público; staging privado; direcciones por
comercio; textos de referencia solo en el equipo.

## 4. Trabajo sin versionar o sin subir

Comprobado con `git status` el 2026-12-29:
- Carpeta principal en `main`, igual a su remota, sin cambios pendientes. Sin worktrees de bloques anteriores.
- `.referencia/` (ignorada por git): copia del sitio de referencia, capturas y mediciones. Vive solo en este
  equipo, sin respaldo, por decisión del dueño. Solo las capturas se regeneran (con
  `pnpm run referencia:capturas` y la referencia accesible); el resto no: no borrar.
- Navegador de pruebas en la caché del usuario (descarga autorizada); no es parte del repositorio.
- Entregables fuera del repositorio, en `~/CLAUDE_DESCARGAS/`, con el prefijo del proyecto.
- Nada que conservar en `/tmp`, `/dev/shm` ni scratchpad.

## 5. Mensajes sin responder

Ninguno. La cola de avisos estaba vacía en la última lectura (2026-12-29).

## 6. Monitoreos, reintentos y tareas programadas

Ninguno activo de esta sesión: sin agentes corriendo, sin servidores locales, sin tareas programadas. El auto-fix
de PR no se pudo encender para este repositorio y los PR 28 a 38 no se vincularon con la app. Lo que corre solo es
el CI de GitHub (despliega a staging al fusionar en `main`) y Dependabot.

## 7. Reclamos abiertos que tocan a este frente

Ninguno en `~/.claude/reclamos-abiertos.md` a nombre de NovuSitios al 2026-12-29.

## Las decisiones que no se tocan
1. El comercio se resuelve en el servidor, por el dominio; ninguna función de datos acepta un identificador
   suelto del navegador.
2. El precio lo decide el servidor, en centavos enteros.
3. La configuración del comercio vive fuera del contenido del sitio.
4. Repositorio público: sin datos de clientes, costos, identificadores ni secretos (solo su nombre y dónde viven).
5. Pruebas de catálogo y pago contra simulados; nunca un sistema real. Nada en producción.
6. El pago simulado nunca funciona en producción. El candado tiene cinco capas con prueba propia: no se debilita.
7. Una revisión publicada no se modifica ni se borra: lo impiden los permisos de la base, no el código. Las
   revisiones se escriben con `create()`; `set()` falla siempre con el rol medido en el bloque 1.
8. La consola (bloque 6) propone; no publica. En la fase 0 publica y revierte una herramienta de operador.
9. Quien usa el acceso a datos no cambia: el bloque 5 agrega la implementación sobre Firestore detrás de la misma
   interfaz, y la de memoria sigue sirviendo a las pruebas.

## Reutilizar antes de escribir
Consulta primero `~/Claude-Proyectos/proyectos/` (la ficha de este proyecto es `novusitios.md`). Si algo de lo
que vas a construir ya existe en otro proyecto, dilo en el chat antes de escribirlo; lee el otro proyecto en solo
lectura y di qué leíste. Registra el origen de cada pieza traída en `docs/ORIGEN-DE-PIEZAS.md`.

## Qué construir
El alcance sale de la fila del bloque 5 del plan de la fase 0, más los pendientes que `ESTADO.md` asigna al
bloque 5; si exceden el esfuerzo del plan, el recorte lo decide el dueño. El reparto en PR lo define el plan del
bloque, que es la primera tarea. Lo que el bloque debe dejar:
- Una base por comercio, con revisiones de solo creación, un puntero a la revisión publicada y un registro de
  auditoría de cada publicación y reversión.
- Herramienta de operador para publicar y revertir, con simulación por omisión.
- Respaldo y una restauración ensayada, con el tiempo anotado.
- La implementación del acceso a datos sobre Firestore, y el paso a un almacén compartido de lo que hoy vive en
  la memoria de cada instancia (límites, pedidos de prueba, instancia de comercio).

Criterios de salida que cierra: el 5 (un intento real de modificar y de borrar una revisión, con una cuenta de
prueba que tenga exactamente el rol propuesto para la consola, rechazado por permisos), el 6 (publicar y revertir
en 30 segundos o menos en las 3 instancias, 20 repeticiones) y el 7 (una base recuperada desde su respaldo).

**Regla de integración:** primero el plan y sus decisiones; después los recursos de staging, cada creación con su
botón; recién entonces los PR que escriben. Nada se fusiona sin el paso `construir` en verde, salvo un
PR de solo documentación, donde el CI lo omite: ahí se corre en local `tests/criterio3-sin-cliente.test.ts`. Tras cada fusión se
vuelve a correr el guion de aislamiento contra staging: una sola mezcla entre comercios detiene todo.

### Lo que NO se construye ahora (y por qué)
- Consola, acceso y segundo factor: es el bloque 6 y depende de este.
- Edición asistida, filtro y descripción de imágenes: fase 1.
- Subida y moderación de imágenes: fase 1. Este bloque solo resuelve imágenes ya cargadas.
- Servicio publicador, llaves de acceso y doble firma: fase 1.
- Dominios de comercios, balanceador y CDN: fase 1.
- Cobro real, catálogo real y proyecto de producción: fuera de la fase 0.

## Cómo trabajar
- Un PR por parte contra `main`, con lista cerrada, en worktree propio dentro de `.referencia/wt/`; nunca cambiar
  de rama en la carpeta principal ni `git add -A`; `gitleaks` antes de cada commit.
- `planificador` → `implementador` → `revisor-codigo` y `seguridad`; tope de 2 rondas y, al segundo NO APTO, botón.
- El dueño autoriza; la sesión opera. Piden botón propio: cada fusión, cada recurso creado o borrado en la nube,
  todo cambio de permisos y todo borrado. Nunca se le pasan comandos para que los corra.
- Este bloque toca permisos de la base y cuentas de servicio: cada cambio de permisos lleva su justificación
  escrita en el PR, la revisión del agente `seguridad` y la aprobación del dueño. Los recursos de prueba llevan
  un prefijo reconocible y se borran al cerrar, con evidencia.
- Aprobar con la segunda cuenta (`GH_CONFIG_DIR` del proyecto), fusionar con squash; nunca auto-merge.
- Una sola corrida pesada a la vez entre la sesión y sus agentes, con prioridad baja y pocos procesos; la carpeta
  temporal de cada agente se crea antes de usarla y se borra al terminar.
- El servidor compilado se prueba en local escuchando en todas las interfaces, como el contenedor; con la
  dirección de bucle la resolución por dominio da 404 falsos.
- Tras cada fusión, comprobar staging con token de identidad y decir «fusionado» y «publicado» por separado.
- **Costo:** cada PR declara qué agrega al gasto mensual de staging (bases, respaldos, instancias mínimas durante
  una prueba) y qué prueba lo cubre. Las cifras no se escriben en el repositorio: van al informe del dueño.

## Entregables al cerrar
- Los PR del bloque fusionados y comprobados en staging; criterios 5, 6 y 7 con evidencia guardada.
- Guion de aislamiento en verde contra staging con los datos saliendo de las bases.
- `ESTADO.md` con el cierre y las horas del bloque; fila del Tablero (con autorización); ficha del proyecto.
- Recursos temporales de staging borrados, con la lista de quién puede importar o restaurar cada base.
- Relevo para el bloque 6 en este mismo directorio.
