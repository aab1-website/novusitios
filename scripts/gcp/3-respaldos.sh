#!/usr/bin/env bash
# Programa un respaldo diario con 30 días de retención en las bases de sitio y en la de publicación.
# plataforma-estado queda fuera a propósito: guarda límites y pedidos de prueba que vencen solos.
# Uso: 3-respaldos.sh [--aplicar]
# Reversa: gcloud firestore backups schedules delete --database=<base> --backup-schedule=<id> --project=<proyecto>
#          (las copias ya hechas vencen solas)
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
leer_argumentos "$@"
[[ "${#OTROS[@]}" -eq 0 ]] || uso_incorrecto "3-respaldos.sh [--aplicar]"

BASES=("$BASE_PUBLICACION" "${BASES_SITIO[@]}")
cargar_bases
for base in "${BASES[@]}"; do exigir_base "$base"; done

for base in "${BASES[@]}"; do
  programas="[]"
  if existe_base "$base"; then
    programas="$(leer gcloud firestore backups schedules list --database="$base" --project="$PROYECTO" --format=json)"
  fi
  if ! cumple "$programas" 'any(.[]; has("dailyRecurrence"))'; then
    ejecutar gcloud firestore backups schedules create --database="$base" --project="$PROYECTO" \
      --recurrence=daily --retention=30d --format=none
  elif cumple "$programas" 'any(.[]; has("dailyRecurrence") and .retention == "2592000s")'; then
    ya_esta "respaldo diario de $base"
  else
    programa="$(jq -r 'first(.[] | select(has("dailyRecurrence"))).name | split("/") | last' <<<"$programas")"
    ejecutar gcloud firestore backups schedules update --database="$base" --project="$PROYECTO" \
      --backup-schedule="$programa" --retention=30d --format=none
  fi
done
resumen
