# @novusitios/almacen

Revisiones de solo creación, puntero de publicación y auditoría sobre Firestore. Sin Next: utilizable desde `node *.mts`.
La aplicación lo lee con `NOVUSITIOS_STORE=firestore` (`lib/tenancy/almacen-firestore.ts`).

| Base | Colecciones | Contenido |
|---|---|---|
| `sitio-<tenantId>` | `revisiones`, `catalogos`, `medios` | JSON canónico; el identificador es su SHA-256. Solo se crea. |
| `plataforma-publicacion` | `comercios`, `auditoria` | Puntero por comercio y auditoría, escritos en un mismo lote. |
| `plataforma-estado` | `limites`, `ajustes` | Ventanas del límite de solicitudes (identificador: HMAC con la sal de `ajustes/sal`). |

- `planChange` solo lee y rechaza con `RejectedChangeError`; `applyChange` escribe.
- Revertir cambia solo la revisión: catálogo, medios y configuración quedan como están.
- `@novusitios/almacen/suplantacion` obtiene credenciales temporales de una cuenta de servicio para la herramienta de operador (`scripts/operador/`). Va fuera del índice.
- El paquete `@google-cloud/firestore` solo se importa dentro de este paquete (regla de ESLint).
- Topes: 900 000 bytes por documento (al crear y al leer) y 13 000 registros por catálogo o registro de medios.
- El registro de medios es un mapa de referencia (`med_…`) a `{ width, height, alt }`; otra forma se rechaza.
- **Límite conocido:** la unicidad del dominio se comprueba al planificar y el lote solo protege el puntero del propio comercio. Dos cambios simultáneos de comercios distintos (dos altas, por ejemplo) pueden dejar el mismo dominio en ambos; desde entonces `planChange` rechaza los cambios que lo conserven. `readPointers` no filtra: el almacén de la aplicación excluye de la lectura a todos los comercios que comparten un dominio.
- Quien crea o publica se identifica con 3 a 128 caracteres de `[A-Za-z0-9._@-]`.
- `motivo` y `nota` no llevan datos personales.
- `firebase.json` no despliega reglas a las bases con nombre: las reglas de `sitio-*` y `plataforma-*` se comprueban con la lectura anónima del guion de verificación.
- Pruebas con el emulador (Java 21 o más), en archivos `*.emulador.test.ts`, fuera de la suite normal. La misma orden compila la
  aplicación y corre `tests/build/firestore-render.test.mjs`:

```sh
npx --yes firebase-tools@15.28.1 emulators:exec --only firestore --project demo-pruebas "npm run test:rules"
```
