#!/usr/bin/env bash
# Solo lectura: compara el estado esperado de staging con el real. Termina con 1 si algo falla.
# Uso: verificar.sh [--como-operador]
#   --como-operador  lee además con credenciales temporales de sitios-operador para comprobar el efecto real de las
#                    condiciones de IAM (los permisos nuevos pueden tardar hasta 10 minutos). El token no se imprime.
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
COMO_OPERADOR=0
for opcion in "$@"; do
  case "$opcion" in
    --como-operador) COMO_OPERADOR=1 ;;
    *) uso_incorrecto "verificar.sh [--como-operador] (solo lee; no admite --aplicar)" ;;
  esac
done

FALLAS=0
bien() { echo "BIEN   $*" | recortar; }
falla() {
  echo "FALLA  $*" | recortar
  FALLAS=$((FALLAS + 1))
}
aviso() { echo "AVISO  $*" | recortar; }

# comprobar <descripción> <json> <filtro> [opciones de jq]
comprobar() {
  local descripcion="$1"
  shift
  if cumple "$@"; then bien "$descripcion"; else falla "$descripcion"; fi
}

# codigo_http <base> [cabecera]: lee un documento inexistente. 403 = sin permiso; 404 = con permiso, sin documento.
codigo_http() {
  local url="https://firestore.googleapis.com/v1/projects/$PROYECTO/databases/$1/documents/comprobacion/lectura"
  # La cabecera va por la entrada estándar: en los argumentos quedaría visible en la lista de procesos.
  if [[ -n "${2:-}" ]]; then
    curl -sS -m 20 -o /dev/null -w '%{http_code}' -H @- "$url" <<<"$2" || true
  else
    curl -sS -m 20 -o /dev/null -w '%{http_code}' "$url" </dev/null || true
  fi
}

comprobar_codigo() {
  local descripcion="$1" esperado="$2" obtenido="$3"
  if [[ "$obtenido" == "$esperado" ]]; then bien "$descripcion: $obtenido"; else falla "$descripcion: $obtenido (se esperaba $esperado)"; fi
}

cargar_bases
cargar_identidades
BASES=("$BASE_PUBLICACION" "${BASES_SITIO[@]}" "$BASE_ESTADO")

echo "# Bases"
for base in "${BASES[@]}"; do
  # shellcheck disable=SC2016  # variables de jq
  comprobar "base $base: nativa, estándar, $REGION y protegida contra borrado" "$BASES_JSON" \
    'any(.[]; (.name | endswith("/databases/" + $n)) and .type == "FIRESTORE_NATIVE" and .databaseEdition == "STANDARD" and .locationId == $r and .deleteProtectionState == "DELETE_PROTECTION_ENABLED")' \
    --arg n "$base" --arg r "$REGION"
  if existe_base "$base"; then
    comprobar_codigo "lectura anónima de $base" 403 "$(codigo_http "$base")"
  fi
done
mapfile -t extras < <(jq -r '.[].name | split("/") | last' <<<"$BASES_JSON" | grep -vxF -f <(printf '%s\n' "${BASES[@]}") || true)
# El prefijo «sitio-» otorga permisos: toda base que lo lleve debe ser de un comercio conocido o su copia restaurada.
for base in "${extras[@]}"; do
  if [[ "$base" != sitio-* ]]; then
    aviso "base no prevista: $base"
  elif [[ "$base" =~ ^(sitio-.+)--r[1-9][0-9]{0,2}$ ]] && printf '%s\n' "${BASES_SITIO[@]}" | grep -qxF -- "${BASH_REMATCH[1]}"; then
    aviso "base restaurada: $base"
  else
    falla "base $base: usa el prefijo reservado «sitio-» y no es de un comercio conocido"
  fi
done

echo "# Roles propios"
ROLES_JSON="$(leer gcloud iam roles list --project="$PROYECTO" --format=json)"
for rol in "${ROLES_PROPIOS[@]}"; do
  # shellcheck disable=SC2016  # variable de jq
  if cumple "$ROLES_JSON" 'any(.[]; .name == $r)' --arg r "$(ruta_rol "$rol")"; then
    detalle="$(leer gcloud iam roles describe "$rol" --project="$PROYECTO" --format=json)"
    # shellcheck disable=SC2016  # variable de jq
    comprobar "rol $rol con sus permisos exactos" "$detalle" \
      '((.includedPermissions // []) | sort) == ($p | split(",") | sort)' --arg p "$(permisos_de_rol "$rol")"
  else
    falla "rol $rol: no existe"
  fi
done

echo "# Permisos en el proyecto"
mapfile -t esperados < <(permisos_de_servicio; permisos_de_operador; permisos_de_prueba)
for linea in "${esperados[@]}"; do
  IFS='|' read -r cuenta rol titulo condicion <<<"$linea"
  if [[ "$cuenta" == "$CUENTA_PRUEBA" ]]; then
    if existe_cuenta "$cuenta"; then aviso "la cuenta temporal prueba-consola sigue creada"; fi
    continue
  fi
  if tiene_permiso "$cuenta" "$rol" "$titulo" "$condicion"; then bien "permiso $titulo"; else falla "permiso $titulo"; fi
done
# Ni un rol propio en otra cuenta o condición, ni otro rol en las cuentas de la plataforma.
sobrantes="$(printf '%s\n' "${esperados[@]}" | jq -Rn --argjson politica "$POLITICA_JSON" --arg p "projects/$PROYECTO/roles/" '
  [inputs | split("|") | {m: ("serviceAccount:" + .[0]), r: ($p + .[1]), t: .[2], e: .[3]}] as $previstos
  | [$politica.bindings[]? | . as $b | $b.members[]
      | {m: ., r: $b.role, t: $b.condition.title, e: $b.condition.expression}
      | . as $real
      | select(($real.r | startswith($p + "novusitios")) or any($previstos[]; .m == $real.m))
      | select(any($previstos[]; . == $real) | not)]')"
comprobar "ningún permiso de más" "$sobrantes" 'length == 0'
jq -r '.[] | "       de más: \(.r) para \(.m)"' <<<"$sobrantes" | recortar

computo="$(cuenta_computo)"
# shellcheck disable=SC2016  # variable de jq
comprobar "la cuenta de cómputo no tiene ningún rol en el proyecto" "$POLITICA_JSON" \
  'any(.bindings[]?; (.members | index("serviceAccount:" + $c)) != null) | not' --arg c "$computo"

echo "# Cuentas"
for cuenta in "$CUENTA_SERVICIO" "$CUENTA_OPERADOR" "$CUENTA_PRUEBA"; do
  if ! existe_cuenta "$cuenta"; then
    [[ "$cuenta" == "$CUENTA_PRUEBA" ]] || falla "no existe la cuenta $cuenta"
    continue
  fi
  claves="$(leer gcloud iam service-accounts keys list --iam-account="$cuenta" --managed-by=user --project="$PROYECTO" --format=json)"
  comprobar "sin claves descargables en $cuenta" "$claves" 'length == 0'
done
for cuenta in "$CUENTA_OPERADOR" "$CUENTA_PRUEBA"; do
  if ! existe_cuenta "$cuenta"; then continue; fi
  politica="$(leer gcloud iam service-accounts get-iam-policy "$cuenta" --project="$PROYECTO" --format=json)"
  # shellcheck disable=SC2016  # variable de jq
  comprobar "una sola persona puede actuar como ${cuenta%%@*}" "$politica" \
    '[.bindings[]? | .role as $r | .members[] | [$r, .]] | length == 1 and .[0][0] == "roles/iam.serviceAccountTokenCreator" and (.[0][1] | startswith("user:"))'
done

echo "# Respaldos"
copias="$(leer gcloud firestore backups list --project="$PROYECTO" --format=json)"
for base in "$BASE_PUBLICACION" "${BASES_SITIO[@]}"; do
  if ! existe_base "$base"; then
    falla "respaldo diario de $base: falta la base"
    continue
  fi
  programas="$(leer gcloud firestore backups schedules list --database="$base" --project="$PROYECTO" --format=json)"
  comprobar "respaldo diario de $base con 30 días de retención" "$programas" 'any(.[]; has("dailyRecurrence") and .retention == "2592000s")'
  # shellcheck disable=SC2016  # variable de jq
  cumple "$copias" 'any(.[]; (.database | endswith("/databases/" + $n)) and .state == "READY")' --arg n "$base" ||
    aviso "$base aún no tiene una copia lista (la primera tarda hasta 24 h)"
done

echo "# Vencimiento"
if existe_base "$BASE_ESTADO"; then
  campos="$(leer gcloud firestore fields ttls list --database="$BASE_ESTADO" --project="$PROYECTO" --format=json)"
  for grupo in limites items claves; do
    # shellcheck disable=SC2016  # variable de jq
    comprobar "vencimiento activo en $grupo" "$campos" \
      'any(.[]; (.name | endswith("/collectionGroups/" + $g + "/fields/expiraEn")) and .ttlConfig.state == "ACTIVE")' --arg g "$grupo"
  done
else
  falla "vencimiento: falta la base $BASE_ESTADO"
fi

echo "# Efecto real de las condiciones"
if [[ "$COMO_OPERADOR" -eq 1 ]]; then
  token="$(leer gcloud auth print-access-token --impersonate-service-account="$CUENTA_OPERADOR" --project="$PROYECTO")"
  for base in "${BASES_SITIO[@]}" "$BASE_PUBLICACION"; do
    comprobar_codigo "sitios-operador puede leer $base" 404 "$(codigo_http "$base" "Authorization: Bearer $token")"
  done
  comprobar_codigo "sitios-operador no puede leer $BASE_ESTADO" 403 "$(codigo_http "$BASE_ESTADO" "Authorization: Bearer $token")"
  unset token
else
  aviso "sin comprobar: use --como-operador para probar las condiciones con una lectura real"
fi

echo "# Fallas: $FALLAS"
[[ "$FALLAS" -eq 0 ]]
