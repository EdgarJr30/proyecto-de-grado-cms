#!/bin/sh
# Respaldo diario de base y archivos; conserva 14 días. Uso: ./respaldar.sh [carpeta]
set -eu; cd "$(dirname "$0")"; D=${1:-${RESPALDOS:-$HOME/respaldos-mlm}}; F=$(date +%Y%m%d-%H%M%S); umask 077; mkdir -p "$D"
docker compose exec -T db pg_dump -U postgres -Fc mlm > "$D/mlm-$F.dump.tmp"; mv "$D/mlm-$F.dump.tmp" "$D/mlm-$F.dump"
docker compose exec -T api tar -C /archivos -czf - . > "$D/archivos-$F.tgz.tmp"; mv "$D/archivos-$F.tgz.tmp" "$D/archivos-$F.tgz"
find "$D" \( -name 'mlm-*.dump' -o -name 'archivos-*.tgz' \) -mtime +14 -delete
echo "Respaldo en $D ($F)"
