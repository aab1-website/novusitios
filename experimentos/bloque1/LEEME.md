# Experimento del bloque 1 (rama que no se fusiona)

Responde tres preguntas con evidencia: (a) un rol de «solo crear» condicionado a una base impide sobrescribir y borrar revisiones; (b) un puntero leído con memoria corta converge en 3 instancias dentro del plazo; (c) la reescritura por host mantiene la página en caché y dos etiquetas de Cloud Run sirven como dos dominios. Todos los datos son ficticios (`demo-a`, `demo-b`).

Los scripts de `gcp/` solo imprimen los comandos; ejecutan únicamente con `--aplicar`.

## Orden de ejecución

1. Prueba local de (c): `pnpm run build`, luego
   `EXP_PUNTERO_FIJO=<64 hex> PORT=3000 node .next/standalone/server.js` y
   `EXP_URL_A=http://127.0.0.1:3000 EXP_HOST_A=cliente-a---local EXP_HASH_A=<64 hex> node experimentos/bloque1/c-dominio/verificar.mjs`.
2. `gcp/2-iam.sh` (rol, cuentas y bindings; requiere `EXP_PERSONA`).
3. `gcp/1-recursos.sh` (API, bases y servicio `exp-riesgo`; requiere `EXP_IMAGEN`).
4. (a): `a-permisos/probar.mjs`, y de nuevo con `--control`.
5. `a-permisos/quien-puede.sh` (solo lectura).
6. (b): `b-puntero/medir.mjs`.
7. (c) en la nube: `c-dominio/verificar.mjs` con las URL de las dos etiquetas y la base.
8. Al final, `gcp/9-borrar.sh` (requiere `EXP_PERSONA` y `EXP_IMAGEN_REPO`).

## Variables

| Variable | Uso |
|---|---|
| `EXP_PROYECTO` | Proyecto de GCP (por defecto el de staging). |
| `EXP_TOKEN_SA` | Token de `exp-consola` (solo en (a)). |
| `EXP_TOKEN_DUENO` | Token de la persona (control en (a), puntero en (b)). |
| `EXP_ID_TOKEN` | Token de identidad para invocar `exp-riesgo` (privado). |
| `EXP_URL`, `EXP_URL_A`, `EXP_URL_B`, `EXP_URL_BASE` | URL del servicio y de cada etiqueta. |
| `EXP_HOST_A`, `EXP_HOST_B`, `EXP_HOST_BASE` | Cabecera `Host` falsa (solo prueba local). |
| `EXP_HASH_A`, `EXP_HASH_B` | Puntero vigente de cada tenant. |
| `EXP_BASE_PUNTEROS`, `EXP_PUNTERO_TTL_MS` | Configuración del servicio (base y TTL de la memoria). |
| `EXP_PUNTERO_FIJO` | Puntero fijo, solo local; nunca se pasa a Cloud Run. |
| `EXP_SALIDA` | Nombre del archivo de resultados de (c) (por defecto `c.json`). |

## Tokens

Los tokens se pasan siempre por variable de entorno, nunca con `echo` ni escritos en archivos:

```
EXP_TOKEN_SA="$(gcloud auth print-access-token --impersonate-service-account=exp-consola@<proyecto>.iam.gserviceaccount.com)" \
EXP_TOKEN_DUENO="$(gcloud auth print-access-token)" \
node experimentos/bloque1/a-permisos/probar.mjs
```

`resultados/` no debe contener tokens ni correos completos antes de subir la rama.
