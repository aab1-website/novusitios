#!/usr/bin/env bash
# Funciones y datos comunes de los guiones de Firestore en staging. Se carga con «source»; no se ejecuta.
#
# Reglas que cumplen todos los guiones de esta carpeta:
#   - Sin --aplicar solo leen el estado real e imprimen lo que harían.
#   - Con --aplicar escriben solo lo que falta: una segunda corrida hace 0 cambios.
#   - El proyecto y la región salen de «ambientes.staging» de .devsecops.yml, y toda llamada lleva --project.
#   - Se niegan a aplicar si el proyecto no termina en «-staging».
#   - No imprimen correos de personas ni el número del proyecto.
#
# Orden de aplicación: 1 (plataforma-publicacion primero) → 3 → 6 → 2 → 4 → 5, y al final verificar.sh.
#   - 3 va pronto porque el primer respaldo tarda hasta 24 h.
#   - 6 se aplica ANTES de sembrar revisiones: hasta entonces la cuenta de cómputo podría modificarlas o borrarlas.
#   - 5 es temporal y exige los roles de 2.
set -euo pipefail

# gcloud no debe preguntar nada, ni ofrecer habilitar una API durante una lectura.
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
export CLOUDSDK_CORE_SHOULD_PROMPT_TO_ENABLE_API=false

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
APLICAR=0
CAMBIOS=0
OTROS=()

# --- Salida -----------------------------------------------------------------

# Recorta los correos de personas y oculta números largos (número de proyecto). Las cuentas de servicio se conservan.
recortar() {
  sed -E \
    -e 's/@([A-Za-z0-9.-]*gserviceaccount\.com)/<<cuenta>>\1/g' \
    -e 's/([A-Za-z0-9._%+-]{1,2})[A-Za-z0-9._%+-]*@/\1…@/g' \
    -e 's/<<cuenta>>/@/g' \
    -e 's/[0-9]{8,}/<numero>/g'
}

detener() {
  echo "ERROR: $*" | recortar >&2
  exit 1
}

uso_incorrecto() {
  echo "USO: $*" | recortar >&2
  exit 2
}

# --- Manifiesto y modo ------------------------------------------------------

# Lee un campo de «staging:» (el primer componente del manifiesto).
campo_staging() {
  awk -v campo="$1:" '
    /^[[:space:]]*(#|$)/ { next }
    { match($0, /^ */); sangria = RLENGTH }
    dentro && sangria <= base { exit }
    dentro && $1 == campo { gsub(/["\047]/, "", $2); print $2; exit }
    !dentro && $1 == "staging:" { dentro = 1; base = sangria }
  ' "$RAIZ/.devsecops.yml"
}

PROYECTO="$(campo_staging proyecto)"
REGION="$(campo_staging region)"
[[ "$PROYECTO" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || detener "No se pudo leer el proyecto de staging en .devsecops.yml."
[[ "$REGION" =~ ^[a-z]+-[a-z]+[0-9]+$ ]] || detener "No se pudo leer la región de staging en .devsecops.yml."

# Separa --aplicar del resto de argumentos (que quedan en OTROS) y anuncia el modo.
leer_argumentos() {
  local argumento
  for argumento in "$@"; do
    if [[ "$argumento" == "--aplicar" ]]; then APLICAR=1; else OTROS+=("$argumento"); fi
  done
  if [[ "$APLICAR" -eq 1 ]]; then
    [[ "$PROYECTO" == *-staging ]] || detener "Estos guiones solo aplican cambios en un proyecto terminado en «-staging»."
    echo "# MODO APLICAR sobre el proyecto $PROYECTO"
  else
    echo "# Simulación sobre el proyecto $PROYECTO: solo lecturas (use --aplicar para escribir)"
  fi
}

# --- Ejecución --------------------------------------------------------------

# Única puerta para escribir: imprime la orden y solo la ejecuta con --aplicar.
ejecutar() {
  local linea
  printf -v linea '%q ' "$@"
  echo "+ ${linea% }" | recortar
  if [[ "$APLICAR" -eq 1 ]]; then "$@" </dev/null 2>&1 | recortar || return 1; fi
  CAMBIOS=$((CAMBIOS + 1))
}

# Segundos entre intentos al otorgar un permiso (las pruebas la ponen en 0).
ESPERA="${NOVUSITIOS_ESPERA_IAM:-10}"
[[ "$ESPERA" =~ ^[0-9]{1,3}$ ]] || uso_incorrecto "NOVUSITIOS_ESPERA_IAM debe ser un número de segundos."

# Una cuenta recién creada tarda unos segundos en ser visible para IAM.
ejecutar_con_espera() {
  local intento
  for intento in 1 2 3 4 5; do
    if ejecutar "$@"; then return 0; fi
    [[ "$intento" -lt 5 ]] || break
    echo "# Falló el intento $intento de 5; se repite en $ESPERA s"
    sleep "$ESPERA"
  done
  detener "La orden falló 5 veces."
}

# Consulta de solo lectura. Un fallo detiene el guion: nunca se interpreta como «no existe».
leer() {
  "$@" </dev/null 2> >(recortar >&2)
}

# cumple <json> <filtro booleano> [opciones de jq]: un error de jq detiene el guion en vez de contar como «no».
cumple() {
  local json="$1" filtro="$2" codigo=0
  shift 2
  jq -e "$@" "$filtro" >/dev/null <<<"$json" || codigo=$?
  case "$codigo" in
    0) return 0 ;;
    1) return 1 ;;
    *) detener "Respuesta inesperada de gcloud (jq terminó con $codigo)." ;;
  esac
}

ya_esta() { echo "= $*" | recortar; }

resumen() {
  if [[ "$APLICAR" -eq 1 ]]; then echo "# Cambios aplicados: $CAMBIOS"; else echo "# Cambios pendientes: $CAMBIOS"; fi
}

# --- Bases ------------------------------------------------------------------

BASE_PUBLICACION="plataforma-publicacion"
BASE_ESTADO="plataforma-estado"
# Comercios ficticios de staging. El identificador de un comercio real no se escribe en el repositorio.
COMERCIOS=(demo-a demo-b demo-c)
# shellcheck disable=SC2034  # la usan los guiones que cargan este archivo
BASES_SITIO=("${COMERCIOS[@]/#/sitio-}")

BASES_JSON="[]"
cargar_bases() { BASES_JSON="$(leer gcloud firestore databases list --project="$PROYECTO" --format=json)"; }

existe_base() {
  # shellcheck disable=SC2016  # $n es una variable de jq
  cumple "$BASES_JSON" 'any(.[]; .name | endswith("/databases/" + $n))' --arg n "$1"
}

# Al aplicar, la base debe existir. En simulación basta con avisar.
exigir_base() {
  if existe_base "$1"; then return 0; fi
  [[ "$APLICAR" -eq 0 ]] || detener "Falta la base $1: aplique antes 1-bases.sh."
  echo "# La base $1 aún no existe: la crea 1-bases.sh"
}

# --- Roles propios (tabla de identidades del plan del bloque 5) --------------
# Ninguno borra, importa, restaura ni clona: tests/guiones-gcp.test.ts lo comprueba.

# shellcheck disable=SC2034  # la usan los guiones que cargan este archivo
ROLES_PROPIOS=(novusitiosLector novusitiosEstado novusitiosCrearRevisiones novusitiosPublicador)

permisos_de_rol() {
  case "$1" in
    novusitiosLector) echo "datastore.entities.get,datastore.entities.list" ;;
    novusitiosEstado) echo "datastore.databases.get,datastore.entities.create,datastore.entities.get,datastore.entities.list,datastore.entities.update" ;;
    novusitiosCrearRevisiones) echo "datastore.entities.create,datastore.entities.get,datastore.entities.list" ;;
    novusitiosPublicador) echo "datastore.entities.create,datastore.entities.get,datastore.entities.list,datastore.entities.update" ;;
    *) detener "Rol desconocido: $1" ;;
  esac
}

titulo_de_rol() {
  case "$1" in
    novusitiosLector) echo "NovuSitios: leer contenido y punteros" ;;
    novusitiosEstado) echo "NovuSitios: estado compartido" ;;
    novusitiosCrearRevisiones) echo "NovuSitios: crear revisiones sin modificar" ;;
    novusitiosPublicador) echo "NovuSitios: mover punteros y auditar" ;;
    *) detener "Rol desconocido: $1" ;;
  esac
}

ruta_rol() { echo "projects/$PROYECTO/roles/$1"; }

ROLES_JSON="[]"
cargar_roles() { ROLES_JSON="$(leer gcloud iam roles list --project="$PROYECTO" --show-deleted --format=json)"; }

# Al aplicar, los roles de esas líneas (cuenta|rol|título|condición) deben existir ANTES de crear la cuenta: si no,
# la cuenta quedaría creada y sin permisos. En simulación basta con avisar.
exigir_roles() {
  local linea rol
  local -a lineas
  mapfile -t lineas
  for linea in "${lineas[@]}"; do
    IFS='|' read -r _ rol _ <<<"$linea"
    # shellcheck disable=SC2016  # $r es una variable de jq
    if cumple "$ROLES_JSON" 'any(.[]; .name == $r and .deleted != true)' --arg r "$(ruta_rol "$rol")"; then continue; fi
    [[ "$APLICAR" -eq 0 ]] || detener "Falta el rol $rol: aplique antes 2-roles.sh --solo=servicio."
    echo "# El rol $rol aún no existe: lo crea 2-roles.sh"
  done
}

# --- Condiciones de IAM: el permiso llega a la base, no a la colección --------

CONDICION_SITIOS="resource.name.startsWith(\"projects/$PROYECTO/databases/sitio-\")"
CONDICION_PUBLICACION="resource.name==\"projects/$PROYECTO/databases/$BASE_PUBLICACION\""
CONDICION_ESTADO="resource.name==\"projects/$PROYECTO/databases/$BASE_ESTADO\""

# --- Cuentas ----------------------------------------------------------------

correo_de() { echo "$1@$PROYECTO.iam.gserviceaccount.com"; }
CUENTA_SERVICIO="$(correo_de sitios-run)"
CUENTA_OPERADOR="$(correo_de sitios-operador)"
CUENTA_PRUEBA="$(correo_de prueba-consola)"

# Permisos esperados en el proyecto, uno por línea: cuenta|rol|título|condición.
permisos_de_servicio() {
  echo "$CUENTA_SERVICIO|novusitiosLector|lector-sitios|$CONDICION_SITIOS"
  echo "$CUENTA_SERVICIO|novusitiosLector|lector-publicacion|$CONDICION_PUBLICACION"
  echo "$CUENTA_SERVICIO|novusitiosEstado|estado|$CONDICION_ESTADO"
}
permisos_de_operador() {
  echo "$CUENTA_OPERADOR|novusitiosCrearRevisiones|operador-sitios|$CONDICION_SITIOS"
  echo "$CUENTA_OPERADOR|novusitiosPublicador|operador-publicacion|$CONDICION_PUBLICACION"
}
permisos_de_prueba() {
  echo "$CUENTA_PRUEBA|novusitiosCrearRevisiones|prueba-consola-sitios|$CONDICION_SITIOS"
}

CUENTAS_JSON="[]"
POLITICA_JSON="{}"
cargar_identidades() {
  CUENTAS_JSON="$(leer gcloud iam service-accounts list --project="$PROYECTO" --format=json)"
  POLITICA_JSON="$(leer gcloud projects get-iam-policy "$PROYECTO" --format=json)"
}

existe_cuenta() {
  # shellcheck disable=SC2016  # $c es una variable de jq
  cumple "$CUENTAS_JSON" 'any(.[]; .email == $c)' --arg c "$1"
}

# tiene_permiso <cuenta> <rol propio> <título> <condición>: coincidencia exacta.
tiene_permiso() {
  # shellcheck disable=SC2016  # variables de jq
  cumple "$POLITICA_JSON" \
    'any(.bindings[]?; .role == $r and (.members | index("serviceAccount:" + $c)) != null and .condition.title == $t and .condition.expression == $e)' \
    --arg c "$1" --arg r "$(ruta_rol "$2")" --arg t "$3" --arg e "$4"
}

asegurar_cuenta() {
  local correo="$1" descripcion="$2"
  if existe_cuenta "$correo"; then
    ya_esta "cuenta $correo"
  else
    ejecutar gcloud iam service-accounts create "${correo%%@*}" --project="$PROYECTO" --display-name="$descripcion"
  fi
}

# Lee de la entrada las líneas cuenta|rol|título|condición y otorga las que falten.
asegurar_permisos() {
  local linea cuenta rol titulo condicion
  local -a lineas
  mapfile -t lineas
  for linea in "${lineas[@]}"; do
    IFS='|' read -r cuenta rol titulo condicion <<<"$linea"
    if tiene_permiso "$cuenta" "$rol" "$titulo" "$condicion"; then
      ya_esta "permiso $titulo"
    else
      ejecutar_con_espera gcloud projects add-iam-policy-binding "$PROYECTO" --member="serviceAccount:$cuenta" \
        --role="$(ruta_rol "$rol")" --condition="expression=$condicion,title=$titulo" --format=none
    fi
  done
}

# --- Persona que actúa como una cuenta (nunca se escribe en el repositorio) ---

PERSONA="${NOVUSITIOS_PERSONA:-}"

exigir_persona() {
  if [[ -z "$PERSONA" ]]; then
    [[ "$APLICAR" -eq 0 ]] || uso_incorrecto "indique la persona con --persona=<correo> o NOVUSITIOS_PERSONA."
    PERSONA="PERSONA"
  elif [[ ! "$PERSONA" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
    uso_incorrecto "la persona debe ser un correo válido."
  fi
}

# Permite a la persona obtener credenciales temporales de esa cuenta, y solo de esa. No se descargan claves.
asegurar_suplantacion() {
  local correo="$1" politica="{}"
  if existe_cuenta "$correo"; then
    politica="$(leer gcloud iam service-accounts get-iam-policy "$correo" --project="$PROYECTO" --format=json)"
  fi
  # shellcheck disable=SC2016  # $p es una variable de jq
  if cumple "$politica" 'any(.bindings[]?; .role == "roles/iam.serviceAccountTokenCreator" and (.members | index("user:" + $p)) != null)' --arg p "$PERSONA"; then
    ya_esta "suplantación de $correo"
  else
    ejecutar_con_espera gcloud iam service-accounts add-iam-policy-binding "$correo" --project="$PROYECTO" \
      --member="user:$PERSONA" --role=roles/iam.serviceAccountTokenCreator --condition=None --format=none
  fi
}

# --- Cuenta de cómputo por defecto --------------------------------------------

# Su nombre lleva el número del proyecto, que se obtiene en ejecución y no se imprime.
cuenta_computo() {
  local numero
  numero="$(leer gcloud projects describe "$PROYECTO" --format='value(projectNumber)')"
  [[ "$numero" =~ ^[0-9]+$ ]] || detener "No se pudo obtener el número del proyecto."
  echo "$numero-compute@developer.gserviceaccount.com"
}
