# Estado

## Fase 0, bloque 0: preparación (en curso desde el 2026-12-18)

- [x] Decisiones: repositorio propio, público, en la organización; consola en producción; fase 0 con consola mínima; editor de IA con Haiku y respaldo.
- [x] Inventario de piezas a traer.
- [x] Servicio vacío: lint, pruebas y compilación en verde en local.
- [x] Estándar DevSecOps aplicado (PR en revisión).
- [ ] CI en verde.
- [x] Proyecto de staging con alerta de presupuesto (USD 10 al mes), identidad de despliegue y servicio privado.
- [ ] Primer despliegue a staging comprobado.

## Medición del esfuerzo

Una semana-persona equivale a 40 horas, sumando horas de persona (decidir y revisar) y horas de sesión de agentes.

| Bloque | Inicio | Cierre | Horas de persona | Horas de agentes |
|---|---|---|---|---|
| 0 | 2026-12-18 | | | |

## Pendientes con fecha

| Pendiente | Severidad | Compromiso |
|---|---|---|
| `minimumReleaseAge: 10080` en `pnpm-workspace.yaml`: hoy lo incumplen dependencias de Vitest publicadas hace menos de 7 días | Media (Semgrep) | 2027-01-17 |
| `trustPolicy: no-downgrade`: hoy rechaza `undici-types@6.21.0`, dependencia de `@types/node` 22 | Media (Semgrep) | 2027-01-17 |
| Producción: proyecto, identidad y Environment `production` con aprobador | — | Antes del primer tag |
