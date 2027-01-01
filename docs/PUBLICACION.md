# Publicación: operar, comprobar y restaurar

El contenido de cada comercio vive en su propia base (`sitio-<id>`), en documentos que se identifican por el SHA-256 de su
contenido y que solo se crean. Publicar y revertir es mover un puntero en `plataforma-publicacion`, en el mismo lote que su
auditoría.

Todo lo de este documento es para **staging**: las herramientas se niegan a trabajar con un proyecto que no termine en
`-staging`. En los ejemplos, `<id>` es un comercio, `<proyecto>` el proyecto y `<region>` la región (los dos últimos salen de
`.devsecops.yml`).

## Antes de empezar

- Las bases, los roles y la cuenta `sitios-operador` existen (guiones de `scripts/gcp/`, simulación por omisión).
- Hay una sesión de `gcloud` de la persona autorizada a actuar como `sitios-operador`. No se descargan claves.
- Toda orden que escribe **simula por omisión**: sin `--aplicar` no escribe. Exige además `--por <alias>` (o
  `NOVUSITIOS_OPERADOR`), un alias corto sin datos personales.
- Lo primero que imprime cada herramienta es el destino. Compruébelo.
- Códigos de salida: 0 bien, 1 rechazado o no cumple, 2 uso incorrecto.

## Operar

### Importar contenido

```bash
node scripts/operador/cli.mts importar --comercio <id> --tipo sitio|catalogo|medios --archivo <ruta.json> --por <alias> --aplicar
```

Muestra el hash del documento, que es lo que se publica. Importar no cambia lo publicado. El archivo de un comercio real no
se guarda en el repositorio.

### Dar de alta

```bash
node scripts/operador/cli.mts alta --comercio <id> --config <config.json> \
  --revision <hash> --catalogo <hash> --medios <hash> --por <alias> --aplicar
```

Antes, el comercio necesita su base. Los guiones de `scripts/gcp/` solo conocen los comercios ficticios: para otro, la base y
su respaldo programado se crean aparte, con autorización del propietario. Los comercios de prueba se siembran con
`node scripts/operador/sembrar-demo.mts --por <alias> --aplicar`.

### Publicar, revertir y configurar

```bash
node scripts/operador/cli.mts publicar   --comercio <id> [--revision <hash>] [--catalogo <hash>] [--medios <hash>] --motivo <texto> --por <alias> --aplicar
node scripts/operador/cli.mts revertir   --comercio <id> [--a <hash>] --motivo <texto> --por <alias> --aplicar
node scripts/operador/cli.mts configurar --comercio <id> --config <config.json> --motivo <texto> --por <alias> --aplicar
```

- Ejecute primero sin `--aplicar`: muestra de qué hash a cuál.
- `revertir` solo cambia la revisión del sitio (por omisión, la anterior distinta). El catálogo, los medios y la configuración
  quedan como están: revertir un texto no devuelve precios viejos.
- Entre dos movimientos del mismo comercio deben pasar 10 segundos.
- El motivo queda en la auditoría y no lleva datos personales.

### Revisar y verificar la auditoría

```bash
node scripts/operador/cli.mts listar    --comercio <id>
node scripts/operador/cli.mts auditoria --comercio <id>
node scripts/operador/cli.mts verificar --comercio <id>
```

`verificar` comprueba que los movimientos sean consecutivos, que cada uno parta del estado que dejó el anterior y que el
puntero coincida con el último. Detecta huecos y desajustes, no una alteración deliberada y coherente: el rol del operador
puede modificar en `plataforma-publicacion`.

## Criterio 5: lo publicado no se puede modificar

Con la cuenta temporal `prueba-consola`, que se crea antes y se borra al terminar (ambas cosas con autorización):

```bash
scripts/gcp/5-prueba-consola.sh --persona=<correo> --aplicar
node scripts/operador/criterio5.mts --salida <ruta.json> --aplicar     # [--comercio <id>]
scripts/gcp/5-prueba-consola.sh --borrar --aplicar
```

Solo se mide en staging: el emulador no aplica permisos.

## Criterio 6: un cambio llega a todas las instancias

Mide sobre la portada de `demo-b` que lo publicado o revertido llegue a 3 instancias en 30 segundos o menos, sin que ninguna
vuelva atrás, sin respuestas distintas de 200 y sin respuestas 200 que no digan qué instancia las sirvió.

1. Con autorización, subir el mínimo de instancias (el guion no lo hace):
   `gcloud run services update <servicio> --min=3 --region <region> --project <proyecto>`
2. Definir `NOVUSITIOS_URL_B` y, si el servicio es privado, `NOVUSITIOS_TOKEN`, como en `docs/AISLAMIENTO.md`.
3. Medir:

   ```bash
   node scripts/operador/criterio6.mts --salida <ruta.json> --por <alias> --aplicar
   ```

4. **Siempre, también si el guion falla:** devolver el mínimo con
   `gcloud run services update <servicio> --min=default --region <region> --project <proyecto>`.

Qué hace el guion:

- Antes de escribir exige que respondan 3 instancias distintas (cabecera `x-novusitios-instancia`) con la marca ficticia del
  comercio de prueba.
- Crea dos revisiones que solo difieren en `seo.defaultDescription`, con marcas `medicion-<n>`, y las alterna 20 veces con
  tráfico continuo (12 peticiones cada 0,5 s). Las dos quedan en la base.
- Una repetición es válida si respondieron las 3 instancias; las inválidas se repiten y se cuentan. Con 20 inválidas abandona.
- Los tiempos, las instancias que no llegaron, las regresiones y las respuestas distintas de 200 cuentan en todas las
  repeticiones, válidas o no: se espera a toda instancia que respondió, hasta 45 segundos.
- Los segundos se cuentan desde que responde la escritura del puntero. Una regresión es una respuesta vieja a una petición
  enviada después de haber recibido lo nuevo de esa misma instancia.
- Un 401 o 403 del servicio (por ejemplo, un `NOVUSITIOS_TOKEN` vencido) aborta la medición y restaura.
- Al terminar, también con error o con Ctrl+C, deja publicada la revisión original. Si no lo logra, lo dice
  (`SIN RESTAURAR`) e imprime la orden completa para hacerlo. Si el proceso se mata con `kill -9` o se apaga el equipo,
  restaure a mano con la revisión anterior a la medición, que muestra `cli.mts auditoria --comercio demo-b`:

  ```bash
  node scripts/operador/cli.mts revertir --comercio demo-b --a <hash> --motivo "Restaurar tras la medicion" --por <alias> --aplicar
  ```

#### Después de medir: `revertir`

Las dos revisiones de medición quedan en la base de `demo-b`. Para que `revertir` no publique una de ellas, al terminar el
guion publica un momento la revisión anterior que había antes de medir y después la original (queda anotado en la evidencia
como `movimientoExtra`). Si no había una anterior, o ese movimiento falló, no es posible: el guion lo avisa
(`revisionAnteriorDeMedicion`) y en ese comercio `revertir` se usa siempre con `--a <hash>`.

Si el proceso muere sin poder restaurar (corte de energía, `kill -9`) entre esos dos movimientos, queda publicada la revisión
anterior, que no lleva marca de medición: una corrida nueva la tomaría por la original. Tras un corte así, revise
`cli.mts auditoria --comercio demo-b` y publique la original con `revertir --a <hash>` antes de repetir.

#### Aislamiento con 3 instancias

Con las 3 instancias encendidas puede correrse `node scripts/aislamiento/verificar.mts --exige-firestore`. Con el almacén
en `firestore` los pedidos de prueba son comunes a las instancias: un fallo en esos casos es real y no se descarta.

## Criterio 7: restaurar un respaldo

Cada base de comercio y `plataforma-publicacion` tienen respaldo diario con 30 días de retención. La restauración siempre crea
una **base nueva**; la original no se toca. Restaurar y borrar bases requieren autorización del propietario.

1. Elegir el respaldo y anotar su hora (`snapshotTime`):
   `gcloud firestore backups list --project <proyecto>`
2. Restaurar y anotar cuánto tarda:

   ```bash
   gcloud firestore databases restore --source-backup=<respaldo> --destination-database=sitio-<id>--r1 --project <proyecto>
   ```

   El nombre debe ser `sitio-<id>--r<n>`, con `n` de 1 a 999: la aplicación y las herramientas no admiten otro, y el prefijo
   `sitio-` es el que da los permisos de lectura.
3. Comparar, con la hora del respaldo:

   ```bash
   node scripts/operador/comparar-bases.mts --comercio <id> --restaurada sitio-<id>--r1 --hasta <ISO> --salida <ruta.json>
   ```

   Exige los mismos identificadores en `revisiones`, `catalogos` y `medios`, y que el hash recalculado de cada documento sea
   su identificador, y algún documento presente en ambas en cada colección que ya tenía contenido a esa hora: una base
   restaurada vacía, o un `--hasta` anterior a todo el original, no aprueban. Lo creado en el original después de `--hasta` se
   informa y no cuenta. `--origen <base>` cambia la base
   con la que se compara (por omisión, `sitio-<id>`).
4. Apuntar el comercio a la base restaurada:

   ```bash
   node scripts/operador/cli.mts cambiar-base --comercio <id> --base sitio-<id>--r1 --motivo <texto> --por <alias> --aplicar
   ```

   Se rechaza si lo publicado no está en la base restaurada (se publicó después del respaldo): revierta antes a una revisión,
   un catálogo y unos medios que sí estén.
5. Comprobar el servicio (`node scripts/aislamiento/verificar.mts --exige-firestore`) y anotar el segundo tiempo: hasta que
   atiende desde la base restaurada.
6. En un ensayo, volver con `cambiar-base --base sitio-<id>` y borrar la base restaurada. La copia hereda la protección
   contra borrado del original: hay que quitársela solo a la copia
   (`gcloud firestore databases update --database=sitio-<id>--r1 --no-delete-protection --project <proyecto>`) antes de
   borrarla, con autorización del propietario.

Ensayo del 2027-01-01 en staging, con un comercio de prueba de pocos documentos: la restauración tardó 6 min 17 s y el
servicio atendió desde la base restaurada menos de 2 min después del cambio de base. Con un catálogo real tardará más.

### Después de una restauración real

Una base restaurada no hereda toda la configuración de operación. Hay que rehacer y comprobar:

- **Vencimiento automático** (TTL), si la base restaurada lo necesita. Hoy solo lo usa `plataforma-estado`.
- **Permisos:** las condiciones por el prefijo `sitio-` ya cubren `sitio-<id>--r<n>`. Las de `plataforma-publicacion` y
  `plataforma-estado` van por nombre exacto.
- **Protección contra borrado:** se hereda del original; compruébela.
- **Respaldo programado** de la base nueva. `scripts/gcp/3-respaldos.sh` solo conoce los nombres originales: para
  `--r<n>` se programa a mano (`gcloud firestore backups schedules create --database=sitio-<id>--r1
  --recurrence=daily --retention=30d --project <proyecto>`).
  `scripts/gcp/verificar.sh` la informa como «base restaurada».

`cambiar-base` cubre las bases de comercio. La de `plataforma-publicacion` tiene un nombre fijo en el código: recuperarla
exige otro procedimiento, que **todavía no está definido ni ensayado**.
