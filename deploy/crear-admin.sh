#!/bin/sh
# Crea un administrador, o le cambia la clave si ya existe. La clave se escribe aquí, sin mostrarse.
set -eu; cd "$(dirname "$0")"
[ $# -eq 3 ] || { echo "uso: ./crear-admin.sh correo nombre apellido"; exit 1; }
printf 'Clave (mínimo 8): '; stty -echo 2>/dev/null || true; IFS= read -r C; stty echo 2>/dev/null || true; echo
[ ${#C} -ge 8 ] || { echo "Muy corta"; exit 1; }
{
  printf "select set_config('mlm.c', convert_from(decode('%s','base64'),'UTF8'), false) \\\\g /dev/null\n" "$(printf %s "$C" | openssl base64 -A)"
  cat <<'SQL'
begin;
insert into auth.users(email, encrypted_password) values (lower(:'e'), extensions.crypt(current_setting('mlm.c'), extensions.gen_salt('bf',10)))
on conflict (lower(email)) do update set encrypted_password = excluded.encrypted_password, updated_at = now();
insert into public.users(id, email, name, last_name, rol_id)
select u.id, u.email, :'n', :'a', r.id from auth.users u, public.roles r where u.email = lower(:'e') and r.name = 'Administrator'
on conflict (id) do nothing;
insert into public.user_roles select u.id, r.id from auth.users u, public.roles r where u.email = lower(:'e') and r.name = 'Administrator'
on conflict do nothing;
delete from auth.refresh_tokens where user_id = (select id from auth.users where email = lower(:'e'));
commit;
SQL
} | docker compose exec -T db psql -v ON_ERROR_STOP=1 -q -U postgres -d mlm -v e="$1" -v n="$2" -v a="$3"
echo "Administrador listo: $1"
