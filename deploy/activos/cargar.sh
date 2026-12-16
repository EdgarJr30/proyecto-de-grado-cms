#!/bin/sh
# Carga el CSV de preparar.py como activos del edificio administrativo. Todo o nada; repetirlo actualiza por código.
# Uso: ./cargar.sh activos.csv        (desde el servidor, en deploy/activos)
set -eu; CSV=$1; cd "$(dirname "$0")/.."
{ cat <<'SQL'
begin;
create temp table t (code text, name text, description text, category text, asset_type text, manufacturer text, model text, serial_number text,
  asset_tag text, purchase_date date, install_date date, warranty_end_date date, purchase_cost numeric, salvage_value numeric, status text) on commit drop;
copy t from stdin with (format csv, header true);
SQL
cat "$CSV"; printf '\\.\n'
cat <<'SQL'
insert into public.locations(name, code, description) values ('Edificio Administrativo', 'edificio_administrativo', 'Oficinas administrativas')
  on conflict do nothing;
insert into public.asset_categories(name) select distinct category from t on conflict (name) do nothing;
insert into public.assets(code, name, description, location_id, category_id, asset_type, manufacturer, model, serial_number, asset_tag,
  purchase_date, install_date, warranty_end_date, purchase_cost, salvage_value, status)
select t.code, t.name, t.description, l.id, c.id, t.asset_type, t.manufacturer, t.model, t.serial_number, t.asset_tag,
  t.purchase_date, t.install_date, t.warranty_end_date, t.purchase_cost, t.salvage_value, t.status::public.asset_status_enum
from t join public.asset_categories c on c.name = t.category cross join (select id from public.locations where code = 'edificio_administrativo') l
on conflict (code) do update set name = excluded.name, description = excluded.description, location_id = excluded.location_id, category_id = excluded.category_id,
  asset_type = excluded.asset_type, manufacturer = excluded.manufacturer, model = excluded.model, serial_number = excluded.serial_number, asset_tag = excluded.asset_tag,
  purchase_date = excluded.purchase_date, install_date = excluded.install_date, warranty_end_date = excluded.warranty_end_date,
  purchase_cost = excluded.purchase_cost, salvage_value = excluded.salvage_value;
select count(*) as activos_en_el_csv from t;
commit;
select count(*) as activos_edificio_administrativo, sum(purchase_cost) as costo from public.assets a join public.locations l on l.id = a.location_id where l.code = 'edificio_administrativo';
SQL
} | docker compose ${MLM_PROYECTO:+-p "$MLM_PROYECTO"} exec -T db psql -v ON_ERROR_STOP=1 -q -U postgres -d mlm
