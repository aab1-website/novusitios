#!/usr/bin/env bash
# Solo lectura: lista quién tiene permisos capaces de modificar o borrar datos de Firestore.
# Muestra los miembros recortados, sin correos completos.
set -euo pipefail

PROYECTO="${EXP_PROYECTO:-novusitios-staging}"
PATRON='datastore\.entities\.(update|delete)|datastore\.databases\.(import|delete|update|bulkDelete|clone)|datastore\.backups\.restoreDatabase'

recortar() {
  # usuario:ab…@dominio -> usuario:ab…@dominio (local recortado a 3 caracteres)
  sed -E 's/^([a-zA-Z]+:)([^@]{1,3})[^@]*@(.*)$/\1\2…@\3/'
}

politica="$(gcloud projects get-iam-policy "$PROYECTO" --format=json)"
mapfile -t roles < <(printf '%s' "$politica" | jq -r '.bindings[].role' | sort -u)

for rol in "${roles[@]}"; do
  if [[ "$rol" == projects/* ]]; then
    permisos="$(gcloud iam roles describe "${rol##*/}" --project="$PROYECTO" --format='value(includedPermissions)' 2>/dev/null || true)"
  else
    permisos="$(gcloud iam roles describe "$rol" --format='value(includedPermissions)' 2>/dev/null || true)"
  fi
  if grep -Eq "$PATRON" <<<"$permisos"; then
    echo "== $rol"
    printf '%s' "$politica" | jq -r --arg r "$rol" '.bindings[] | select(.role==$r) | (if .condition then "  [condicion: " + .condition.title + "]" else empty end), (.members[] | "  " + .)' | recortar
  fi
done
