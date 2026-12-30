#!/usr/bin/env bash
# Quita roles/editor a la cuenta de cómputo por defecto. Va aparte de 2-roles.sh porque retira un permiso existente.
# Por qué: Google la crea con permiso de editor, que incluye modificar y borrar entidades. Con él, una revisión
# dejaría de ser inalterable. Se aplica antes de sembrar revisiones.
# Se niega a seguir si un servicio, un trabajo o un grupo de procesos (worker pool) de Cloud Run usa la cuenta.
# Uso: 6-cuenta-computo.sh [--aplicar]
#
# Reversa (devuelve el permiso tal como estaba; <numero> sale de «gcloud projects describe»):
#   gcloud projects add-iam-policy-binding <proyecto> --condition=None --role=roles/editor \
#     --member=serviceAccount:<numero>-compute@developer.gserviceaccount.com
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
leer_argumentos "$@"
[[ "${#OTROS[@]}" -eq 0 ]] || uso_incorrecto "6-cuenta-computo.sh [--aplicar]"

computo="$(cuenta_computo)"
cargar_identidades

# Sin cuenta declarada, Cloud Run usa la de cómputo: ese caso también cuenta como uso.
for tipo in services jobs worker-pools; do
  cargas="$(leer gcloud run "$tipo" list --project="$PROYECTO" --format=json)"
  # shellcheck disable=SC2016  # variable de jq
  if cumple "$cargas" 'any(.[]; [.. | objects | .serviceAccountName? // empty] | length == 0 or any(.[]; . == $c))' --arg c "$computo"; then
    detener "Hay cargas de Cloud Run ($tipo) que usan la cuenta de cómputo. Asígneles antes una cuenta propia."
  fi
done

# Una entrada con condición no es la que Google crea y no se quita con --condition=None: se informa y no se adivina.
# shellcheck disable=SC2016  # variable de jq
if cumple "$POLITICA_JSON" 'any(.bindings[]?; .role == "roles/editor" and .condition != null and (.members | index("serviceAccount:" + $c)) != null)' --arg c "$computo"; then
  detener "La cuenta de cómputo tiene roles/editor CON condición, algo no previsto. No se cambió nada: revise esa entrada en la política del proyecto."
fi

# shellcheck disable=SC2016  # variable de jq
if cumple "$POLITICA_JSON" 'any(.bindings[]?; .role == "roles/editor" and (.members | index("serviceAccount:" + $c)) != null)' --arg c "$computo"; then
  ejecutar gcloud projects remove-iam-policy-binding "$PROYECTO" --member="serviceAccount:$computo" \
    --role=roles/editor --condition=None --format=none
  echo "# La orden de reversa está en la cabecera de este guion."
else
  ya_esta "la cuenta de cómputo no tiene roles/editor"
fi
resumen
