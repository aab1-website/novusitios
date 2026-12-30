#!/usr/bin/env bash
# Crea los roles propios, la cuenta sitios-operador y los permisos condicionados por base.
# Uso: 2-roles.sh [--solo=servicio|operador] [--persona=<correo>] [--aplicar]
#   servicio: los cuatro roles y los permisos de sitios-run.
#   operador: la cuenta sitios-operador, sus permisos y la suplantación por la persona (exige los roles).
# La persona también se admite en NOVUSITIOS_PERSONA.
#
# Reversa, en este orden (<correo>, <rol>, <condición> y <título> son los que imprime la simulación):
#   gcloud projects remove-iam-policy-binding <proyecto> --member=serviceAccount:<correo> \
#     --role=projects/<proyecto>/roles/<rol> --condition='expression=<condición>,title=<título>'   (uno por permiso)
#   gcloud iam service-accounts delete sitios-operador@<proyecto>.iam.gserviceaccount.com --project=<proyecto>
#     (la suplantación por la persona desaparece con la cuenta)
#   gcloud iam roles delete <rol> --project=<proyecto>                                            (uno por rol)
# AVISO: un rol borrado se puede recuperar durante 7 días (gcloud iam roles undelete <rol> --project=<proyecto>) y su
# nombre sigue reservado unos 37 días: en ese plazo no se puede crear otro igual. Si va a repetir, no borre los roles.
# shellcheck source=scripts/gcp/comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/comun.sh"
leer_argumentos "$@"

PARTE="todo"
for opcion in "${OTROS[@]}"; do
  case "$opcion" in
    --solo=servicio | --solo=operador) PARTE="${opcion#*=}" ;;
    --persona=*) PERSONA="${opcion#*=}" ;;
    *) uso_incorrecto "2-roles.sh [--solo=servicio|operador] [--persona=<correo>] [--aplicar]" ;;
  esac
done
if [[ "$PARTE" != "servicio" ]]; then exigir_persona; fi

cargar_identidades
existe_cuenta "$CUENTA_SERVICIO" || detener "No existe la cuenta $CUENTA_SERVICIO, con la que corre el servicio."
cargar_roles

asegurar_rol() {
  local rol="$1" permisos detalle
  permisos="$(permisos_de_rol "$rol")"
  # shellcheck disable=SC2016  # variable de jq
  if cumple "$ROLES_JSON" 'any(.[]; .name == $r and .deleted == true)' --arg r "$(ruta_rol "$rol")"; then
    detener "El rol $rol está borrado hace poco y su nombre sigue reservado. Recupérelo con «gcloud iam roles undelete» y repita."
  fi
  # shellcheck disable=SC2016  # variable de jq
  if ! cumple "$ROLES_JSON" 'any(.[]; .name == $r)' --arg r "$(ruta_rol "$rol")"; then
    ejecutar gcloud iam roles create "$rol" --project="$PROYECTO" --title="$(titulo_de_rol "$rol")" \
      --permissions="$permisos" --stage=GA --format=none
    return
  fi
  detalle="$(leer gcloud iam roles describe "$rol" --project="$PROYECTO" --format=json)"
  # shellcheck disable=SC2016  # variable de jq
  if cumple "$detalle" '((.includedPermissions // []) | sort) == ($p | split(",") | sort)' --arg p "$permisos"; then
    ya_esta "rol $rol"
  else
    ejecutar gcloud iam roles update "$rol" --project="$PROYECTO" --permissions="$permisos" --format=none
  fi
}

if [[ "$PARTE" != "operador" ]]; then
  for rol in "${ROLES_PROPIOS[@]}"; do asegurar_rol "$rol"; done
  asegurar_permisos < <(permisos_de_servicio)
fi
if [[ "$PARTE" != "servicio" ]]; then
  if [[ "$PARTE" == "operador" ]]; then exigir_roles < <(permisos_de_operador); fi
  asegurar_cuenta "$CUENTA_OPERADOR" "NovuSitios: operador de publicacion"
  asegurar_permisos < <(permisos_de_operador)
  asegurar_suplantacion "$CUENTA_OPERADOR"
fi
resumen
