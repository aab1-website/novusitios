#!/usr/bin/env bash
# Activa el vencimiento automático (TTL) sobre «expiraEn» en los grupos de plataforma-estado.
# El borrado puede tardar: el código comprueba siempre la fecha al leer.
# Uso: 4-vencimiento.sh [--aplicar]
# Reversa: gcloud firestore fields ttls update expiraEn --collection-group=<grupo> --database=plataforma-estado \
#            --disable-ttl --project=<proyecto>
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
leer_argumentos "$@"
[[ "${#OTROS[@]}" -eq 0 ]] || uso_incorrecto "4-vencimiento.sh [--aplicar]"

cargar_bases
exigir_base "$BASE_ESTADO"
campos="[]"
if existe_base "$BASE_ESTADO"; then
  campos="$(leer gcloud firestore fields ttls list --database="$BASE_ESTADO" --project="$PROYECTO" --format=json)"
fi

for grupo in limites items claves; do
  # shellcheck disable=SC2016  # variable de jq
  if cumple "$campos" 'any(.[]; (.name | endswith("/collectionGroups/" + $g + "/fields/expiraEn")) and (.ttlConfig.state == "ACTIVE" or .ttlConfig.state == "CREATING"))' --arg g "$grupo"; then
    ya_esta "vencimiento de $grupo"
  else
    # La activación puede tardar varios minutos: no se espera; verificar.sh muestra el estado.
    ejecutar gcloud firestore fields ttls update expiraEn --collection-group="$grupo" --database="$BASE_ESTADO" \
      --project="$PROYECTO" --enable-ttl --async --format=none
  fi
done
resumen
