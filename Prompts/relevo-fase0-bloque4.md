# Fase 0, bloque 4 (aislamiento por comercio): relevo del 2026-12-20

> **Caso de validación:** tres comercios ficticios (`demo-a`, `demo-b`, `demo-c`) y, solo en el equipo local,
> una copia de un sitio de referencia que vive en `.referencia/` (ignorada por git). Son instancias, no parte del
> diseño: nada del módulo se nombra por ellas y ningún dato suyo entra al repositorio, que es público.

Eres la sesión dedicada a continuar la fase 0 de NovuSitios desde el bloque 4. Las decisiones están en `ESTADO.md`
y en el plan del bloque 4; este relevo las ejecuta. No se rediscute: construir la plataforma, aislamiento lógico por
comercio, contenido versionado y que la edición asistida toca solo contenido y tema.

Lee primero, en este orden: `CLAUDE.md` entero, `ESTADO.md`, `.devsecops.yml`, y después:
- `~/CLAUDE_DESCARGAS/NOVUSITIOS_plan-bloque4-aislamiento_2026-12-20.md`: plan en 9 PR (A a I). La sección 11 trae
  las decisiones del dueño y 6 requisitos de seguridad obligatorios para los PR D y E. Está fuera del repositorio.
- `~/CLAUDE_DESCARGAS/NOVUSITIOS_relevo-pausa_2026-12-20.md`: la nota corta de la pausa.
- `docs/experimentos/bloque1.md`: lo medido del `proxy` y de la caché.
- La guía de Next 16 en `node_modules/next/dist/docs/` antes de escribir código de Next.

## 1. Estado real

**Fusionado y publicado en staging (verificado):**
- Bloques 0 a 3 cerrados. `main` en `fda16e4`.
- PR 21 (ajuste visual): fusionado y comprobado en staging con token de identidad. Portada, contacto y una página
  de contenido responden 200 con el cambio visible.

**Fusionado, publicación no verificada:**
- PR 22 (cierre del bloque 3, solo `ESTADO.md`): fusionado. Su despliegue a staging seguía corriendo al cerrar el
  turno y no se volvió a mirar. No cambia el sitio.

**Abierto, sin fusionar:**
- PR 23, rama `feat/aislamiento-a`, punta `d23a104`: PR A del bloque 4 (configuración por comercio y ruta interna
  reservada). Revisión de código APTO y revisión de seguridad aprobada sobre `7a715e5`. El commit `d23a104`
  (identificadores reservados y dominios de la plataforma) pasó 723 pruebas y el CI, pero no tuvo revisión
  independiente propia. Espera el botón de fusión del dueño.

**No verificado:**
- La comparación visual del bloque 3 quedó en 5 de 27 combinaciones dentro de 0,5 %. El dueño aceptó las
  diferencias; el detalle está fuera del repositorio.
- Las horas netas de agentes del bloque 3 no se midieron (solo horas de reloj).
- Nada de producción existe ni se probó.

## 2. Pendientes con dueño y fecha

| Pendiente | Dueño | Fecha |
|---|---|---|
| Fusionar el PR 23 | Dueño (botón); la sesión opera | Al reanudar |
| PR B a I del bloque 4, en ese orden | Sesión del bloque 4 | Tras el PR 23 |
| Plan del PR G2 (pedido y pago de prueba) antes de construirlo | Sesión del bloque 4 (planificador) | Antes del PR G |
| Comprobar el largo máximo de las etiquetas de Cloud Run frente a identificadores de 40 caracteres | Sesión del bloque 4 | Antes del PR I |
| Autorización para crear 3 etiquetas en el servicio de staging | Dueño (botón) | En el PR I |
| Fila del bloque 4 en el Tablero de proyectos | Sesión del bloque 4, con autorización | Al cerrar el primer hito |
| Ficha del proyecto en `~/Claude-Proyectos/proyectos/` (no existe) | Sesión del bloque 4 | Al cerrar el bloque 4 |
| Dos alertas medias de Semgrep sobre la configuración de pnpm | Ver `ESTADO.md` | 2027-01-17 |
| Pie, teléfono repetido y orden de imagen en una columna | Bloque 7 | Antes de migrar un comercio |
| Logotipo como imagen; cuenta de cómputo por defecto | Bloque 5 | En el bloque 5 |
| Ramas locales ya fusionadas sin borrar | Sesión del bloque 4 (borrar pide botón) | Sin fecha |

## 3. Decisiones del dueño (sus botones, textuales)

Del 2026-12-20:
- «Recortar: pie y logotipo como estaban»: el pie y el logotipo quedan como estaban publicados.
- «Sí, fusionar PR 21» y «Aceptar con los destinos del informe»: cierre del bloque 3 con las diferencias aceptadas.
- «Sí, fusionar PR 22» y «Sí, actualizar mi fila»: cierre escrito y Tablero.
- «Planificar bloque 4».
- «Pedido y pago de prueba»: el bloque 4 incluye pedido y pago de prueba con comercio simulado. El pago simulado
  queda prohibido en producción, con prueba.
- «Nunca contenido viejo»: requisito de la fase 1, la CDN nunca sirve contenido viejo.
- «Sí, empezar el bloque 4».
- «Pausa todo tu trabajo. Guarda todo para no perderlo si se reinicia»: respuesta al botón del PR 23. El PR 23 NO
  está autorizado a fusionarse.

Anteriores, en `ESTADO.md`: repositorio propio y público, staging privado, editor asistido con modelo económico y
respaldo, direcciones por comercio, textos de referencia solo en el equipo, huellas SHA-256 para el criterio 3.

## 4. Trabajo sin versionar o sin subir

Comprobado con `git status` el 2026-12-20:
- Rama `feat/aislamiento-a` igual a su remota; sin cambios pendientes, salvo este archivo, que está sin confirmar.
  Subirlo a GitHub pide el botón del dueño.
- `.referencia/` (ignorada por git): copia del sitio de referencia, capturas y mediciones. Vive solo en este equipo,
  sin respaldo, por decisión del dueño. Se regenera con `pnpm run referencia:capturas`.
- Navegador de pruebas en la caché del usuario (descarga autorizada); no es parte del repositorio.
- Entregables fuera del repositorio, en `~/CLAUDE_DESCARGAS/`, con prefijo `NOVUSITIOS_` y `WALISUMA_`.
- Nada en `/tmp`, scratchpad ni worktrees.

## 5. Mensajes sin responder

Ninguno. La cola de avisos estaba vacía en la última lectura.

## 6. Monitoreos, reintentos y tareas programadas

Ninguno activo de esta sesión: sin agentes corriendo, sin servidores locales, sin tareas programadas. El auto-fix
de PR no se pudo encender para este repositorio. Lo que corre solo es el CI de GitHub (despliega a staging al
fusionar en `main`) y Dependabot; ambos se administran en la configuración del repositorio.

## 7. Reclamos abiertos que tocan a este frente

Ninguno en `~/.claude/reclamos-abiertos.md` a nombre de NovuSitios al 2026-12-20.

## Las decisiones que no se tocan
1. El comercio se resuelve en el servidor; ninguna función de datos acepta un identificador suelto del navegador.
2. El precio lo decide el servidor, en centavos enteros.
3. La configuración del comercio vive fuera del contenido del sitio.
4. Repositorio público: sin datos de clientes, costos, identificadores ni secretos (solo su nombre y dónde viven).
5. Pruebas de catálogo y pago contra simulados; nunca un sistema real. Nada en producción.

## Cómo trabajar
- Un PR por letra contra `main`, con lista cerrada; nunca `git add -A`; `gitleaks` antes de cada commit.
- `planificador` → `implementador` → `revisor-codigo` y `seguridad`; tope de 2 rondas y, al segundo NO APTO, botón.
- Aprobar con la segunda cuenta (`GH_CONFIG_DIR` del proyecto), fusionar con squash; cada fusión con botón propio.
- Carpeta temporal de los agentes dentro de `.referencia/tmp`, porque la cuota de `/tmp` es chica.
- Tras cada fusión, comprobar staging con token de identidad y decir «fusionado» y «publicado» por separado.

## Entregables al cerrar
- PR A a I y G2 fusionados y comprobados en staging; verificación de aislamiento con 0 mezclas.
- `ESTADO.md` con las horas del bloque; fila del Tablero; ficha del proyecto.
