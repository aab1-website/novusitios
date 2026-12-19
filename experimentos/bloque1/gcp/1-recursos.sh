#!/usr/bin/env bash
# Bloque 1, B1: API, bases y servicio temporal «exp-riesgo». Imprime los comandos salvo con --aplicar.
# Requiere antes: 2-iam.sh aplicado (cuentas y roles) y la imagen subida (EXP_IMAGEN=<ruta>:<etiqueta>).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
aviso_modo

IMAGEN="${EXP_IMAGEN:?Defina EXP_IMAGEN con la imagen completa (ruta:etiqueta) ya subida}"
LECTOR="exp-lector@${PROYECTO}.iam.gserviceaccount.com"

ejecutar gcloud services enable firestore.googleapis.com --project="$PROYECTO"
for base in exp-revisiones exp-publicacion; do
  ejecutar gcloud firestore databases create --database="$base" --location="$REGION" --type=firestore-native --project="$PROYECTO"
done

ejecutar gcloud run deploy exp-riesgo --project="$PROYECTO" --image="$IMAGEN" --region="$REGION" \
  --service-account="$LECTOR" --no-allow-unauthenticated \
  --min-instances=3 --max-instances=3 --concurrency=1 --cpu=1 --memory=512Mi \
  --set-env-vars="EXP_PROYECTO=${PROYECTO},EXP_BASE_PUNTEROS=exp-publicacion,EXP_PUNTERO_TTL_MS=5000" \
  --labels=uso=experimento,bloque=1 --tag=cliente-a

if [[ "$APLICAR" -eq 1 ]]; then
  REV="$(gcloud run services describe exp-riesgo --project="$PROYECTO" --region="$REGION" --format='value(status.latestReadyRevisionName)')"
else
  REV="<revision>"
fi
ejecutar gcloud run services update-traffic exp-riesgo --project="$PROYECTO" --region="$REGION" \
  --set-tags="cliente-a=${REV},cliente-b=${REV}"
