# @novusitios/almacen

Revisiones de solo creación, puntero de publicación y auditoría sobre Firestore. Sin Next: utilizable desde `node *.mts`.
La aplicación todavía no lo usa.

| Base | Colecciones | Contenido |
|---|---|---|
| `sitio-<tenantId>` | `revisiones`, `catalogos`, `medios` | JSON canónico; el identificador es su SHA-256. Solo se crea. |
| `plataforma-publicacion` | `comercios`, `auditoria` | Puntero por comercio y auditoría, escritos en un mismo lote. |
| `plataforma-estado` | (aún sin uso) | Estado compartido. |

- `planChange` solo lee y rechaza con `RejectedChangeError`; `applyChange` escribe.
- Revertir cambia solo la revisión: catálogo, medios y configuración quedan como están.
- El paquete `@google-cloud/firestore` solo se importa dentro de este paquete (regla de ESLint).
- Pruebas con el emulador (Java 21 o más), en archivos `*.emulador.test.ts`, fuera de la suite normal:

```sh
npx --yes firebase-tools@15.28.1 emulators:exec --only firestore --project demo-pruebas "npm run test:rules"
```
