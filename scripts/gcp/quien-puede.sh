#!/usr/bin/env bash
# Solo lectura: quién puede alterar o borrar datos, quién puede actuar como cada cuenta y quién puede otorgarse permisos.
# Límite: revisa la política del proyecto y la de cada cuenta; avisa si hay carpetas u organización por encima.
# Uso: quien-puede.sh
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
[[ "$#" -eq 0 ]] || uso_incorrecto "quien-puede.sh no admite argumentos (solo lee)."

# Incluye índices (un TTL borra documentos) y reglas de Firestore (abrirlas daría acceso a clientes web).
ALTERAR='^(datastore\.(entities\.(update|delete)|databases\.(import|delete|update|bulkDelete|clone)|backups\.(restoreDatabase|delete)|backupSchedules\.(update|delete)|indexes\.update)|firebaserules\.releases\.(create|update))$'
ACTUAR='^iam\.(serviceAccounts\.(actAs|getAccessToken|getOpenIdToken|implicitDelegation|signBlob|signJwt)|serviceAccountKeys\.create)$'
OTORGAR='^(resourcemanager\.projects\.setIamPolicy|iam\.serviceAccounts\.setIamPolicy|iam\.roles\.update)$'

declare -A PERMISOS=()
# Guarda los permisos de un rol, uno por línea. Un rol ilegible detiene el guion: omitirlo daría una lista falsa.
cargar_rol() {
  local rol="$1" detalle
  [[ -z "${PERMISOS[$rol]+x}" ]] || return 0
  if [[ "$rol" == projects/* ]]; then
    detalle="$(leer gcloud iam roles describe "${rol##*/}" --project="$PROYECTO" --format=json)" || detener "No se pudo leer el rol $rol."
  else
    # Un rol predefinido no pertenece a un proyecto: gcloud rechaza --project en este caso.
    detalle="$(leer gcloud iam roles describe "$rol" --format=json)" || detener "No se pudo leer el rol $rol."
  fi
  PERMISOS[$rol]="$(jq -r '.includedPermissions[]?' <<<"$detalle")"
}

# mostrar <política> <patrón>: cada rol que contiene un permiso del patrón, con sus miembros y su condición.
mostrar() {
  local politica="$1" patron="$2" rol hallados
  local -a roles
  mapfile -t roles < <(jq -r '[.bindings[]?.role] | unique[]' <<<"$politica")
  for rol in "${roles[@]}"; do
    cargar_rol "$rol"
    hallados="$(grep -E "$patron" <<<"${PERMISOS[$rol]}" | paste -sd ' ' || true)"
    [[ -n "$hallados" ]] || continue
    echo "== $rol: $hallados"
    # shellcheck disable=SC2016  # variable de jq
    jq -r --arg r "$rol" '.bindings[] | select(.role == $r) | "  [" + (if .condition then .condition.title else "sin condición" end) + "]", (.members[] | "  " + .)' <<<"$politica" | recortar
  done
}

cargar_identidades
niveles="$(leer gcloud projects get-ancestors "$PROYECTO" --format=json)"
if cumple "$niveles" 'length > 1'; then
  echo "AVISO: el proyecto hereda permisos de una carpeta u organización que este guion no revisa."
fi

echo "# Quién puede modificar, borrar, importar, restaurar o clonar datos, o cambiar sus índices y reglas"
mostrar "$POLITICA_JSON" "$ALTERAR"
echo
echo "# Quién puede actuar como CUALQUIER cuenta del proyecto"
mostrar "$POLITICA_JSON" "$ACTUAR"
echo
echo "# Quién puede otorgarse permisos"
mostrar "$POLITICA_JSON" "$OTORGAR"
mapfile -t cuentas < <(jq -r '.[].email' <<<"$CUENTAS_JSON")
for cuenta in "${cuentas[@]}"; do
  echo
  echo "# Quién puede actuar además como $cuenta" | recortar
  politica="$(leer gcloud iam service-accounts get-iam-policy "$cuenta" --project="$PROYECTO" --format=json)"
  mostrar "$politica" "$ACTUAR"
done
