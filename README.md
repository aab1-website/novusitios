# NovuSitios

Plataforma de sitios para varios comercios. Cada sitio se renderiza desde datos tipados
(bloques, tema y contenido), sin código por cliente. El comercio edita su sitio con
formularios o dándole instrucciones a una IA, que solo propone cambios; una persona
los aprueba antes de publicar.

**Estado:** fase 0. Sirve sitios de comercios de prueba ficticios, separados por dominio; todavía no hay comercios reales.
El avance está en `ESTADO.md` y la verificación de aislamiento, en `docs/AISLAMIENTO.md`. Cómo publicar, revertir y restaurar, en `docs/PUBLICACION.md`.

## Desarrollo

```bash
corepack enable
pnpm install
cp .env.example .env.local
pnpm dev
```

| Acción | Comando |
|---|---|
| Lint y tipos | `pnpm run lint` |
| Pruebas | `pnpm test --run` (cobertura: `pnpm test --run --coverage`, mínimo 70 % de líneas) |
| Build | `pnpm run build` |
| Contenedor | `docker build -t novusitios .` |

## Reglas del repositorio

- **Es público.** No se suben costos, estrategia comercial, datos de clientes ni contenido real de un comercio. Los datos de prueba son ficticios.
- **Next.js 16 difiere de versiones anteriores:** antes de escribir código de Next, leer `node_modules/next/dist/docs/`.
- Cada pieza traída de otro proyecto anota su origen y commit en `docs/ORIGEN-DE-PIEZAS.md`.
