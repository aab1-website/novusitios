#!/usr/bin/env bash
# Bloque 1, B2: rol de «solo crear», cuentas de servicio y bindings condicionados por base.
# Imprime los comandos salvo con --aplicar. Requiere EXP_PERSONA=<cuenta que obtendrá tokens>.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
aviso_modo

PERSONA="${EXP_PERSONA:?Defina EXP_PERSONA con la cuenta (correo) que impersonará a exp-consola}"
CONSOLA="exp-consola@${PROYECTO}.iam.gserviceaccount.com"
LECTOR="exp-lector@${PROYECTO}.iam.gserviceaccount.com"

ejecutar gcloud iam roles create expBloque1SoloCrear --project="$PROYECTO" \
  --title="Experimento: crear sin modificar" \
  --permissions=datastore.entities.create,datastore.entities.get,datastore.entities.list --stage=GA

ejecutar gcloud iam service-accounts create exp-consola --project="$PROYECTO" --display-name="Experimento bloque 1: consola"
ejecutar gcloud iam service-accounts create exp-lector --project="$PROYECTO" --display-name="Experimento bloque 1: lector"

ejecutar gcloud projects add-iam-policy-binding "$PROYECTO" --member="serviceAccount:${CONSOLA}" \
  --role="projects/${PROYECTO}/roles/expBloque1SoloCrear" \
  --condition="expression=resource.name==\"projects/${PROYECTO}/databases/exp-revisiones\",title=exp-solo-revisiones"

ejecutar gcloud projects add-iam-policy-binding "$PROYECTO" --member="serviceAccount:${LECTOR}" \
  --role=roles/datastore.viewer \
  --condition="expression=resource.name==\"projects/${PROYECTO}/databases/exp-publicacion\",title=exp-lector-publicacion"

ejecutar gcloud iam service-accounts add-iam-policy-binding "$CONSOLA" --project="$PROYECTO" \
  --member="user:${PERSONA}" --role=roles/iam.serviceAccountTokenCreator
