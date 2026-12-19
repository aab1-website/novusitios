#!/usr/bin/env bash
# Bloque 1, B4: borra todo recurso «exp-» en el orden seguro. Imprime los comandos salvo con --aplicar.
# Requiere EXP_PERSONA (para quitar su binding) y EXP_IMAGEN_REPO (ruta de la imagen sin etiqueta).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
aviso_modo

PERSONA="${EXP_PERSONA:?Defina EXP_PERSONA}"
IMAGEN_REPO="${EXP_IMAGEN_REPO:?Defina EXP_IMAGEN_REPO (imagen sin etiqueta)}"
CONSOLA="exp-consola@${PROYECTO}.iam.gserviceaccount.com"
LECTOR="exp-lector@${PROYECTO}.iam.gserviceaccount.com"

# 1. Servicio de Cloud Run
ejecutar gcloud run services delete exp-riesgo --project="$PROYECTO" --region="$REGION" --quiet
# 2. Imagen en Artifact Registry (y la local, si existe)
ejecutar gcloud artifacts docker images delete "$IMAGEN_REPO" --project="$PROYECTO" --delete-tags --quiet
# 3. Bindings, antes de borrar las cuentas
ejecutar gcloud iam service-accounts remove-iam-policy-binding "$CONSOLA" --project="$PROYECTO" \
  --member="user:${PERSONA}" --role=roles/iam.serviceAccountTokenCreator
ejecutar gcloud projects remove-iam-policy-binding "$PROYECTO" --member="serviceAccount:${LECTOR}" \
  --role=roles/datastore.viewer \
  --condition="expression=resource.name==\"projects/${PROYECTO}/databases/exp-publicacion\",title=exp-lector-publicacion"
ejecutar gcloud projects remove-iam-policy-binding "$PROYECTO" --member="serviceAccount:${CONSOLA}" \
  --role="projects/${PROYECTO}/roles/expBloque1SoloCrear" \
  --condition="expression=resource.name==\"projects/${PROYECTO}/databases/exp-revisiones\",title=exp-solo-revisiones"
# 4. Cuentas de servicio
ejecutar gcloud iam service-accounts delete "$CONSOLA" --project="$PROYECTO" --quiet
ejecutar gcloud iam service-accounts delete "$LECTOR" --project="$PROYECTO" --quiet
# 5. Rol
ejecutar gcloud iam roles delete expBloque1SoloCrear --project="$PROYECTO" --quiet
# 6. Bases
for base in exp-revisiones exp-publicacion; do
  ejecutar gcloud firestore databases delete --database="$base" --project="$PROYECTO" --quiet
done

echo "# Comprobación (solo lectura):"
echo "gcloud projects get-iam-policy $PROYECTO | grep -c 'exp-'   # debe dar 0"
echo "gcloud run services list --project=$PROYECTO --region=$REGION"
echo "gcloud firestore databases list --project=$PROYECTO"
echo "gcloud iam roles list --project=$PROYECTO --show-deleted"
