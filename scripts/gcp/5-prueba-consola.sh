#!/usr/bin/env bash
# Crea o borra la cuenta temporal prueba-consola, con la que se comprueba que crear revisiones no permite modificarlas.
# Uso: 5-prueba-consola.sh [--borrar] [--persona=<correo>] [--aplicar]
# Reversa: 5-prueba-consola.sh --borrar --aplicar
# La persona también se admite en NOVUSITIOS_PERSONA. Exige 2-roles.sh aplicado. Se borra al cerrar la prueba.
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
leer_argumentos "$@"

BORRAR=0
for opcion in "${OTROS[@]}"; do
  case "$opcion" in
    --borrar) BORRAR=1 ;;
    --persona=*) PERSONA="${opcion#*=}" ;;
    *) uso_incorrecto "5-prueba-consola.sh [--borrar] [--persona=<correo>] [--aplicar]" ;;
  esac
done
if [[ "$BORRAR" -eq 0 ]]; then exigir_persona; fi
cargar_identidades

if [[ "$BORRAR" -eq 0 ]]; then
  cargar_roles
  exigir_roles < <(permisos_de_prueba)
  asegurar_cuenta "$CUENTA_PRUEBA" "NovuSitios: prueba temporal de permisos"
  asegurar_permisos < <(permisos_de_prueba)
  asegurar_suplantacion "$CUENTA_PRUEBA"
else
  # Primero el permiso: borrar antes la cuenta dejaría una entrada huérfana en la política del proyecto.
  IFS='|' read -r cuenta rol titulo condicion < <(permisos_de_prueba)
  if tiene_permiso "$cuenta" "$rol" "$titulo" "$condicion"; then
    ejecutar gcloud projects remove-iam-policy-binding "$PROYECTO" --member="serviceAccount:$cuenta" \
      --role="$(ruta_rol "$rol")" --condition="expression=$condicion,title=$titulo" --format=none
  else
    ya_esta "sin permiso $titulo"
  fi
  # La suplantación vive en la propia cuenta y desaparece con ella.
  if existe_cuenta "$CUENTA_PRUEBA"; then
    ejecutar gcloud iam service-accounts delete "$CUENTA_PRUEBA" --project="$PROYECTO" --quiet
  else
    ya_esta "sin cuenta $CUENTA_PRUEBA"
  fi
fi
resumen
