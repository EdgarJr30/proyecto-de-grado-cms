#!/bin/sh
# Restaura la base desde un respaldo. REEMPLAZA los datos actuales (antes guarda otro respaldo).
# Uso: ./restaurar.sh ruta/mlm-FECHA.dump [ruta/archivos-FECHA.tgz]
set -eu; D=$(realpath "$1"); A=${2:+$(realpath "$2")}; cd "$(dirname "$0")"
printf 'Esto reemplaza los datos de MLM. Escriba RESTAURAR: '; read -r R; [ "$R" = RESTAURAR ] || exit 1
./respaldar.sh
docker compose stop api rest
docker compose exec -T db pg_restore -U postgres -d mlm --clean --if-exists --single-transaction < "$D"
[ -z "$A" ] || docker compose run --rm -T --no-deps --entrypoint sh api -c 'tar -C /archivos -xzf -' < "$A"
docker compose up -d --wait
# Nadie con sesión debe poder ejecutar las funciones internas.
docker compose exec -T db psql -U postgres -d mlm -Atc "select case when has_function_privilege('authenticated','public.sync_auth_user_identity(uuid,text,text,text,bigint)','execute')
  or has_function_privilege('authenticated','public.set_app_setting(text,jsonb)','execute') then 'ATENCIÓN: permisos abiertos; ejecute db/sql/95_accesos.sql' else 'Restaurado; permisos correctos' end"
