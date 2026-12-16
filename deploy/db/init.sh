#!/bin/bash
# Crea el esquema desde cero. Docker lo ejecuta una sola vez, con el volumen de datos vacío.
set -euo pipefail
export PGOPTIONS='-c check_function_bodies=off'   # hay funciones que citan a otras que se crean después
M=/mlm/modules; P=/mlm/propio
correr() { for f in "$@"; do echo "MLM: $f"; psql -v ON_ERROR_STOP=1 -q -o /dev/null -U postgres -d mlm -f "$f"; done; }
sql() { psql -v ON_ERROR_STOP=1 -q -U postgres -d mlm -c "$1"; }

correr $P/00_base.sql
correr $M/core_cmms/0[0-3]_*.sql
# 04 y 09 mencionan dos tablas de inventario que se crean más adelante: se les prestan vacías.
sql 'create table public.warehouses(id int); create table public.uoms(id int)'
correr $M/core_cmms/0[4-9]_*.sql
sql 'drop table public.warehouses, public.uoms'
correr $M/core_cmms/1[0-9]_*.sql $M/assets/*.sql
correr $M/inventory/16_*.sql $M/inventory/17_*.sql     # 00_inventory_drop_all NO se ejecuta
sql 'select public.refresh_activity_logging()' >/dev/null
correr $P/90_servicio.sql $P/95_accesos.sql

psql -v ON_ERROR_STOP=1 -q -U postgres -d mlm -v a="$API_DB_PASSWORD" -v r="$REST_DB_PASSWORD" <<'SQL'
alter role mlm_api password :'a';
alter role authenticator password :'r';
SQL
echo "MLM: base lista"
