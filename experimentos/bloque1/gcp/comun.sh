#!/usr/bin/env bash
# Funciones comunes: imprimen cada comando y solo lo ejecutan con --aplicar.
# Se carga con «source»; no se ejecuta directamente.
PROYECTO="${EXP_PROYECTO:-novusitios-staging}"
REGION="${EXP_REGION:-us-east1}"
APLICAR=0
for a in "$@"; do [[ "$a" == "--aplicar" ]] && APLICAR=1; done

ejecutar() {
  echo "+ $*"
  if [[ "$APLICAR" -eq 1 ]]; then "$@"; fi
}

aviso_modo() {
  if [[ "$APLICAR" -eq 1 ]]; then echo "# MODO APLICAR sobre el proyecto $PROYECTO"; else echo "# Simulación: solo se imprimen los comandos (use --aplicar para ejecutarlos)"; fi
}
