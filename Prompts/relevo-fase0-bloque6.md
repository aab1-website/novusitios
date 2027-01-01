# Fase 0, bloque 6 (consola del comercio) — construcción con varios agentes

> **`<TENANT>`:** tres comercios ficticios (`demo-a`, `demo-b`, `demo-c`) y, solo en el equipo local, una copia de un
> sitio de referencia que vive en `.referencia/` (ignorada por git). Son instancias, no parte del diseño: nada del
> módulo se nombra por ellas y ningún dato de la referencia entra al repositorio, que es público.

Eres la sesión dedicada a continuar la fase 0 de NovuSitios desde el bloque 6: una consola mínima con la que un
comercio cambia textos, imágenes, bloques y tema, ve la vista previa y el diff, y **propone** el cambio sin poder
publicarlo. Incluye lo que pasó del bloque 5: medios y logotipo (H) y reglas de aprobación (I). Las decisiones están
en `ESTADO.md`, en el plan de la fase 0 y en el plan del bloque 5; este relevo las ejecuta. No se rediscute: construir
la plataforma, aislamiento lógico por comercio, contenido versionado y que la edición asistida toque solo contenido y
tema.

Lee primero, en este orden: `CLAUDE.md` entero, `ESTADO.md`, `.devsecops.yml`, y después:
- El plan de la fase 0 del 2026-12-16, fuera del repositorio: en `~/CLAUDE_DESCARGAS/`, el archivo que termina en
  `_plan-fase0-cms-ia_2026-12-16.md`. La fila del bloque 6 y los criterios de salida 5 y 10 son la medida.
- El análisis del mismo día y carpeta, el archivo que termina en `_analisis-cms-ia-multitenant_2026-12-16.md`: las
  secciones de identidades, de autenticación y roles, y de vista previa y diff; y la decisión pendiente A4. En lo que
  difiera de lo construido en el bloque 5 (bases y auditoría), manda lo construido.
- `~/CLAUDE_DESCARGAS/NOVUSITIOS_plan-bloque5-revisiones-publicacion_2026-12-29.md`: los PR H e I y las identidades
  y roles.
- `docs/PUBLICACION.md`: cómo se importa, publica, revierte, verifica y restaura.
- `docs/AISLAMIENTO.md`: cómo se resuelve el comercio, qué guarda cada base y los límites conocidos.
- `~/CLAUDE_DESCARGAS/NOVUSITIOS_condiciones-previas-a-produccion_2026-12-23.md`: la lista detallada del bloque 4.
- La guía de Next 16 en `node_modules/next/dist/docs/` antes de escribir código de Next.

## 1. Estado de partida

**Fusionado en `main` (comprobado el 2027-01-01):**
- `main` en `8df89bc` (PR 50), igual a su remota y sin cambios pendientes.
- Bloques 0 a 4 cerrados. Bloque 5: PR A a G fusionados (42, 43, 44, 46, 47, 48, 49) y el 50, con los guiones de los
  criterios 6 y 7 y la guía de operación.

**Publicado y medido en staging (según `ESTADO.md` y las evidencias guardadas):**
- La aplicación lee de Firestore (`NOVUSITIOS_STORE=firestore`).
- Criterio 5 (una revisión no se modifica ni se borra con el rol previsto para la consola): cumplido el 2026-12-30.
- Criterio 6 (publicar o revertir llega a 3 instancias en 30 s o menos): cumplido el 2026-12-30; 20 repeticiones
  válidas, máximo 5 s.
- Guion de aislamiento tras el PR 50 (2026-12-30): 64 comprobaciones, 0 con falla.
- Criterio 7 (restaurar un respaldo): cumplido el 2027-01-01; restauración en 6 min 17 s, comparación con 0
  diferencias, el servicio atendió desde la base restaurada menos de 2 min después del cambio de base; la copia se
  borró. La base es de prueba y muy pequeña: el tiempo no vale para un catálogo real.
- Guion de aislamiento con las 3 instancias forzadas y respondiendo las tres (2027-01-01): 64 comprobaciones, 0 con
  falla.
- Bloque 5 cerrado en `ESTADO.md`; no quedan recursos temporales y el mínimo de instancias quedó sin definir.

**Carpeta `.referencia/`** (ignorada por git): copia del sitio de referencia, capturas y mediciones. Vive solo en este
equipo, sin respaldo, por decisión del dueño: no se borra. Los worktrees van en `.referencia/wt/` y al limpiarlos se
borra solo esa subcarpeta, nunca el resto.

**No verificado o no existe:**
- Navegador real contra staging: el servicio es privado.
- Comparación visual de tienda, categoría y producto con la referencia.
- Restaurar la base de publicación no tiene procedimiento.
- Nada de producción existe ni se probó.

## 2. Seguimientos heredados

| Seguimiento | Dueño | Cuándo |
|---|---|---|
| PR de Dependabot abiertos (comprobado el 2027-01-01): 25 (parche de Next; no fusionar sin `construir` en verde, donde corre la prueba de fuga de dirección), 26 (dependencias de desarrollo), 39 (salto mayor de Node en la imagen) y 45 (acciones del CI) | Dueño (un botón por PR); la sesión opera | Al empezar |
| Ramas ya fusionadas de los bloques 2 y 3, sin borrar: locales `feat/esquema-*`, `feat/render-*`, `fix/render-ajuste-visual`, `docs/cierre-bloque2` y `docs/cierre-bloque3`; remotas `feat/render-*`, `fix/render-ajuste-visual` y `docs/cierre-bloque3`. `chore/exp-bloque1-no-fusionar` **no se borra**: no está fusionada y la cita `docs/experimentos/bloque1.md` | Sesión del bloque 6 (borrar pide botón) | Sin fecha |
| El archivo de depuración del emulador de Firestore (lleva el entorno del proceso) debe escribirse fuera del proyecto; hoy solo lo ignora git | Desarrollo | Bloque 6 |
| El estándar ya pasó a `firebase-tools` 16.0.1 (Node 22 o superior y Java 25; cambia la forma de `firebase.json`) y avisó el 2027-01-01. Este repositorio sigue en 15.28.1 con Java 21, que es coherente mientras no se reaplique. Reaplicar el estándar (`/aplicar-estandar-devsecops`) va en un PR propio, con el agente `devsecops`, sin mezclarlo con funcionalidad | Sesión del bloque 6 | Al empezar, antes de tocar pruebas de emulador |
| Caché del optimizador de imágenes | Desarrollo | Bloque 6, con los medios |
| Aviso por correo del tope de contacto (decisión del dueño del 2026-12-29: cupo común con aviso por correo): el cupo existe; el aviso no. Hoy solo hay registros `WARNING` y `ERROR`, y en staging no hay ninguna alerta creada (comprobado el 2027-01-01) | Sesión del bloque 6 (recurso de nube: botón) | Bloque 6 |
| Dos alertas medias de Semgrep sobre pnpm, dependencias retenidas y configuración de Dependabot (ver «Pendientes con fecha») | Desarrollo | 2027-01-17 |
| Ampliar los controles obligatorios para fusionar | Propietario; la sesión opera, con el estándar | Antes de producción |
| Comparación visual de tienda, categoría y producto; pie, teléfono repetido y orden de imagen en una columna | Bloque 7 | Antes del cierre de la fase o de migrar un comercio |

**Aviso sobre `demo-b`:** la medición del criterio 6 dejó revisiones de medición en su base y no hizo el movimiento que
las aparta (`revisionAnteriorDeMedicion` en la evidencia). En ese comercio `revertir` sin `--a` puede publicar una
revisión de medición: úselo siempre con `--a <hash>`. Compruebe antes la auditoría, porque un movimiento posterior
puede haber cambiado la revisión anterior.

**Condiciones previas a producción** (están en `ESTADO.md`; no se resuelven en este bloque salvo que el plan lo diga,
y no se dan por cerradas):
- Red, balanceador y CDN que nunca sirve contenido viejo; plazos internos con latencias medidas.
- Controles obligatorios para fusionar y pruebas de contenido también en cambios de solo documentación.
- Hallazgos medios del análisis estático cerrados.
- Límite compartido bajo ráfagas y contención; reto anti-robot o contador fragmentado para el tope de contacto.
- Máximo de instancias explícito, alerta de presupuesto y sal de los límites en el gestor de secretos.
- Lectura de Firestore sin caché cuando la versión no está en memoria; máximo de antigüedad de lo servido (decide el
  propietario).
- Pedidos: vigencia o cupo, retención y acceso a datos personales antes de pedidos reales.
- Auditoría: asociar cuenta y alias antes de un segundo operador.
- Procedimiento probado para restaurar la base de publicación.
- Proyecto, identidad y Environment de producción con aprobador.

**Reclamos abiertos:** ninguno a nombre de NovuSitios en `~/.claude/reclamos-abiertos.md` (2027-01-01). Léelo de nuevo
al empezar.

## Las decisiones que no se tocan
1. Aislamiento lógico por comercio: el `tenantId` lo fija el servidor, nunca el navegador ni la salida de la IA. Todo
   acceso a datos pasa por el único módulo que recibe ese contexto. Un usuario de un comercio no ve a otro.
2. Firestore con contenido versionado, una base por comercio.
3. Las revisiones son inmutables y se crean con `create()`; lo impiden los permisos de la base, no el código.
4. Publicar y revertir es mover un puntero, con su auditoría en el mismo lote. Revertir solo cambia la revisión del
   sitio.
5. **La consola propone y no publica.** Su cuenta no puede mover el puntero ni administrar usuarios; se prueba
   negando. En la fase 0 publica y revierte la herramienta de operador.
6. La IA edita solo contenido y tema: propone operaciones sobre el esquema, las validan reglas fijas y una persona
   aprueba. No escribe código ni HTML.
7. El pago simulado está prohibido en producción. El candado de cinco capas no se debilita ni se editan sus pruebas.
8. Nada de producción en esta fase. La consola real irá en el proyecto de producción de la plataforma (decidido el
   2026-12-16); en este bloque solo existe en staging, con comercios ficticios.
9. El precio lo decide el servidor, en centavos enteros, y no se edita como contenido.
10. Repositorio público: sin nombres de clientes, costos, estrategia, identificadores ni secretos (solo su nombre y
    dónde viven). La prueba `tests/criterio3-sin-cliente.test.ts` lo vigila en parte; no reemplaza la revisión.

## Reutilizar antes de escribir
**Consulta primero `~/Claude-Proyectos/proyectos/`** (la ficha de este proyecto es `novusitios.md`). Si algo de lo que
vas a construir (acceso con segundo factor, roles por comercio, formularios sobre un esquema, diff, subida de medios)
ya existe en otro proyecto, dilo en el chat antes de escribirlo; toma su ruta de su ficha y su manifiesto, léelo en
solo lectura y di qué leíste. Registra el origen de cada pieza traída en `docs/ORIGEN-DE-PIEZAS.md`.

Dentro del repositorio, no dupliques: `paquetes/esquema` (esquema, hash y clases de parámetros), `paquetes/render`
(para la vista previa), `paquetes/almacen` (contenido, puntero, auditoría), `lib/tenancy/` y
`scripts/operador/cli.mts`.

## Cómo trabajar
- **Primera tarea: un plan único, sin escribir código.** Primero los análisis de solo lectura, en paralelo (`Explore`);
  después el agente `planificador`, que consolida un solo plan con PR, pruebas, permisos, recursos de nube, riesgos y
  decisiones para el dueño. El plan queda fuera del repositorio, en `~/CLAUDE_DESCARGAS/`. No se escribe código ni se
  crea ningún recurso hasta que el dueño lo apruebe.
- Worktree y rama propios dentro de `.referencia/wt/`; un PR por parte contra `main`, con lista cerrada; nunca cambiar
  de rama en la carpeta principal ni `git add -A`; `gitleaks` antes de cada commit.
- El dueño autoriza; la sesión opera. Toda decisión suya va con botón. Piden botón propio cada fusión, cada recurso
  creado o borrado en la nube, todo cambio de permisos y todo borrado. Nunca se le pasan comandos para que los corra.
- Cada PR lo revisa un agente distinto del que lo escribió; tope de 2 rondas y, al segundo NO APTO, botón.
- Aprobar con la segunda cuenta (`GH_CONFIG_DIR` del proyecto, nunca `gh auth switch`), fusionar con squash; sin
  auto-merge.
- Una sola corrida pesada a la vez entre la sesión y sus agentes, con prioridad baja y pocos procesos; la carpeta
  temporal de cada agente se crea antes de usarla y se borra al terminar.
- Emulador solo con la versión de `firebase-tools` fijada en el repositorio (hoy 15.28.1). No reproduce permisos: lo que dependa de ellos se prueba en staging.
- Todo cambio de permisos lleva justificación escrita en el PR, revisión del agente `seguridad` y aprobación del dueño.
  Los recursos de prueba llevan un prefijo reconocible y se borran al cerrar, con evidencia.
- El servidor compilado se prueba en local escuchando en todas las interfaces; con la dirección de bucle la resolución
  por dominio da 404 falsos.
- Tras cada fusión, comprobar staging con token de identidad, correr el guion de aislamiento y decir «fusionado» y
  «publicado» por separado.
- Límites en el servidor, probados negando. La pantalla acompaña.
- **Costo:** cada PR declara qué agrega al gasto de staging y qué prueba lo cubre. Las cifras no se escriben en el
  repositorio: van al informe del dueño.
- Resultado real, no esperado; `ESTADO.md` al cerrar cada parte.

## Cómo repartir el trabajo entre agentes
| Agente | Tipo | Qué hace | Cuándo |
|---|---|---|---|
| Análisis | `Explore` | Lectura del código y de lo reutilizable en otros proyectos | Primero, en paralelo |
| Diseño | `planificador` | Plan único consolidado | Después del análisis, solo |
| Construcción | `implementador` | Cada PR del plan aprobado, con un dueño por archivo | Tras el botón del plan |
| Nube y CI | `devsecops` | Guiones de nube, roles, workflows | Cuando el plan lo pida |
| Revisión | `revisor-codigo` | Revisa cada PR contra su lista y contra `main` | Antes de cada botón de fusión |
| Seguridad | `seguridad` | Acceso, roles, sesión, medios, dependencias, IAM | Antes de cada botón de fusión que toque eso |

**Regla de integración:** primero el plan y sus decisiones; después los recursos de staging, cada uno con su botón;
recién entonces los PR que escriben. La consola no se activa en staging antes de comprobar allí, con su cuenta real,
que no puede mover el puntero ni administrar usuarios. Nada se fusiona sin el paso `construir` en verde, salvo un PR de
solo documentación, donde se corre en local `tests/criterio3-sin-cliente.test.ts`. Una sola mezcla entre comercios
detiene todo.

## Qué construir, por bloques
El reparto, el orden y el esfuerzo definitivos los fija el plan. Si lo pedido excede el esfuerzo previsto, el recorte
lo decide el dueño.

### Parte 0 — plan y decisiones
Sin rama. Debe traer a botón, como mínimo:
- **A4, acceso a la consola** (pendiente, se necesita antes de construir): el análisis recomienda un solo grupo de
  usuarios con permisos por comercio y segundo factor TOTP para entrar; la alternativa es un grupo separado por
  comercio.
- Dónde viven el borrador y la propuesta: hoy no hay base de trabajo, y la cuenta con rol de creación de revisiones
  solo crea y lee en las bases de comercio.
- Si la consola es un servicio aparte con su propia cuenta (así la dibuja el análisis).
- Quién aprueba cada clase de parámetro (ver I).
**Costo:** ninguno en la nube.

### Parte H — medios y logotipo
Rama propuesta en el plan del bloque 5: `feat/publicacion-h-medios`. Imágenes **ya cargadas**: ruta que entrega el medio
solo si la referencia está en el registro del comercio resuelto por `Host`, con tipos de lista cerrada y sin SVG; orden
de operador para cargar medios; imágenes de catálogo por el registro de medios; logotipo como imagen; optimizador de
Next desactivado o su caché revisada. Pide un almacén privado de archivos y un permiso de lectura: botón. Prueba: la
referencia exclusiva de un comercio, pedida en otro, da 404. **Costo:** declarado en el plan.

Al hacer H e I, actualice los comentarios y documentos que todavía dicen que medios o aprobaciones son del «bloque 5»
(`git grep -n "bloque 5" -- lib paquetes next.config.ts`).

### Parte I — reglas de aprobación
Rama propuesta: `feat/publicacion-i-aprobaciones`. Solo lógica en `paquetes/esquema`: cuántas aprobaciones pide cada
clase (`free`: comercio; `protected`: comercio y operador; `locked`: nadie, solo migración), qué rutas cambiaron y su
uso al simular `publicar`. Ya decidido (DP1): contacto, redes y pie de página los aprueban el comercio y el operador.
**Extenderlo a todo `protected` está pendiente de botón.** **Costo:** ninguno en la nube.

### Parte consola (bloque 6)
Ramas: las define el plan. Depende de H, I y A4.
- Acceso con segundo factor y rol por comercio. Sin sesión o sin rol, rechazado.
- Formularios para textos, imágenes ya cargadas, bloques y tema.
- Borrador, vista previa y diff legible por página y bloque.
- Proponer crea una revisión; publicar sigue en manos del operador.
**Costo:** declarado en el plan.

### Cierre
Criterios de salida que este bloque cierra o vuelve a comprobar:
- **10:** una persona que no la construyó cambia un texto, una imagen y un color y ve la vista previa sin ayuda; el
  intento de publicar con la cuenta de la consola es rechazado por permisos.
- **5**, con la cuenta real de la consola y no con la temporal: no modifica ni borra una revisión.

### Lo que NO se construye ahora (y por qué)
- IA de cualquier tipo (filtro, editor, descripción de imágenes): fase 1.
- Subida y moderación de imágenes desde la consola: fase 1; aquí solo se usan imágenes ya cargadas.
- Publicación desde la consola, servicio publicador, llaves de acceso y doble firma: fase 1.
- Consola con usuarios reales y proyecto de producción: fuera de la fase 0.
- Dominios de comercios, balanceador y CDN: fase 1.
- Cobro real, catálogo real, alta de clientes, planes y facturación: fuera de la fase 0.
- Informe de seguir o parar de la fase 0: es el bloque 7.

## Entregables al cerrar
- Un PR por parte, con costo declarado, pruebas y resultado real, fusionado y comprobado en staging.
- Criterios 10 y 5 (con la cuenta de la consola) con evidencia guardada fuera del repositorio.
- Guion de aislamiento en verde contra staging.
- `ESTADO.md` con el cierre y las horas; fila del Tablero (con autorización); la ficha en
  `~/Claude-Proyectos/proyectos/novusitios.md` si cambió un módulo reutilizable.
- `docs/PUBLICACION.md` y `docs/AISLAMIENTO.md` al día.
- Recursos temporales de staging borrados, con evidencia.
- Relevo para el bloque 7 en `Prompts/`, y `Prompts/LEEME.md` actualizado.
