#!/usr/bin/env bash
# Crea las bases de Firestore con protección contra borrado.
# Uso: 1-bases.sh [--solo=publicacion|sitios|estado] [--aplicar]
# El prefijo «sitio-» queda RESERVADO para bases de contenido de un comercio: los permisos se otorgan por ese prefijo,
# así que cualquier otra base con ese nombre quedaría legible para el servicio y escribible para el operador.
# Reversa: gcloud firestore databases update --database=<base> --no-delete-protection --project=<proyecto>
#          gcloud firestore databases delete --database=<base> --project=<proyecto>
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
leer_argumentos "$@"

# plataforma-publicacion va primero: la primera base del proyecto recibe la cuota gratuita y esta es la más leída.
BASES=("$BASE_PUBLICACION" "${BASES_SITIO[@]}" "$BASE_ESTADO")
for opcion in "${OTROS[@]}"; do
  case "$opcion" in
    --solo=publicacion) BASES=("$BASE_PUBLICACION") ;;
    --solo=sitios) BASES=("${BASES_SITIO[@]}") ;;
    --solo=estado) BASES=("$BASE_ESTADO") ;;
    *) uso_incorrecto "1-bases.sh [--solo=publicacion|sitios|estado] [--aplicar]" ;;
  esac
done

cargar_bases
if [[ "${BASES[0]}" != "$BASE_PUBLICACION" ]]; then exigir_base "$BASE_PUBLICACION"; fi

# Tipo, edición y región no se pueden cambiar: si difieren se detiene antes de escribir nada.
for base in "${BASES[@]}"; do
  if ! existe_base "$base"; then continue; fi
  # shellcheck disable=SC2016  # variables de jq
  cumple "$BASES_JSON" 'any(.[]; (.name | endswith("/databases/" + $n)) and .type == "FIRESTORE_NATIVE" and .databaseEdition == "STANDARD" and .locationId == $r)' \
    --arg n "$base" --arg r "$REGION" || detener "La base $base existe con otro tipo, edición o región. Revísela a mano."
done

for base in "${BASES[@]}"; do
  if ! existe_base "$base"; then
    ejecutar gcloud firestore databases create --database="$base" --location="$REGION" --project="$PROYECTO" \
      --type=firestore-native --edition=standard --delete-protection --format=none
    continue
  fi
  # shellcheck disable=SC2016  # variable de jq
  if cumple "$BASES_JSON" 'any(.[]; (.name | endswith("/databases/" + $n)) and .deleteProtectionState == "DELETE_PROTECTION_ENABLED")' --arg n "$base"; then
    ya_esta "base $base"
  else
    ejecutar gcloud firestore databases update --database="$base" --project="$PROYECTO" --delete-protection --format=none
  fi
done
resumen
