#!/bin/sh
# Instala o actualiza MLM en el servidor, por SSH, desde esta copia del repo.
# Uso: deploy/instalar.sh [host-ssh] [puerto-local]      por defecto: appserver 8095
# Solo toca la carpeta ~/mlm y el proyecto Docker "mlm". Las claves se crean en el servidor y no salen de ahí.
set -eu; cd "$(dirname "$0")/.."; H=${1:-appserver}; P=${2:-8095}
ssh -o BatchMode=yes "$H" "set -eu
  command -v docker >/dev/null || { echo 'El servidor no tiene Docker'; exit 1; }
  docker compose version >/dev/null; command -v rsync >/dev/null || { echo 'Falta rsync en el servidor'; exit 1; }
  if ! docker compose ls -q | grep -qx mlm; then
    docker volume inspect mlm_datos >/dev/null 2>&1 && { echo 'Ya existe un volumen mlm_datos de otra instalación; no se toca'; exit 1; }
    ss -ltnH | awk '{print \$4}' | grep -q ':$P\$' && { echo 'El puerto $P está ocupado; indique otro'; exit 1; }
  fi; mkdir -p ~/mlm"
rsync -az --delete --exclude .env --exclude node_modules --exclude .git --exclude dist ./ "$H:mlm/"
ssh -o BatchMode=yes "$H" "set -eu; cd ~/mlm/deploy; MLM_BIND=127.0.0.1:$P ./preparar-env.sh
  docker compose up -d --build --wait --wait-timeout 600 2>&1 | tail -15
  curl -fsS http://127.0.0.1:$P/salud; echo; docker compose ps --format '{{.Name}} {{.Status}}'"
