# Estado

## Fase 0, bloque 0: preparación (en curso desde el 2026-12-18)

- [x] Decisiones de arranque: repositorio propio y público, en la organización.
- [x] Inventario de piezas a traer.
- [x] Servicio vacío: lint, pruebas y compilación en verde en local.
- [x] Estándar DevSecOps aplicado (PR 1, fusionado el 2026-12-18).
- [x] CI en verde sobre el servicio vacío y desplegado en staging (privado): salud 200 con identidad, 403 sin ella; humo y ZAP autenticado correctos.
- [x] Proyecto de staging con alerta de presupuesto, identidad de despliegue y servicio privado.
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
| La variable `HEALTH_PATH` del repositorio debe seguir en `/health/` (con barra final): sin ella el canary de producción recibe un 308 y revierte el despliegue | — | Permanente |
| `.github/dependabot.yml` vigila `terraform` en `/infra` y `pip` en `/`, que no existen: esas dos corridas de Dependabot fallan (solo ruido) | Baja | 2027-01-17 |
| Producción: proyecto, identidad y Environment `production` con aprobador | — | Antes del primer tag |
