-- Lo que necesita el servicio de MLM (deploy/api/server.mjs).
grant usage on schema public, extensions to mlm_api;
grant select, insert, update on auth.users to mlm_api;
grant select, insert, update, delete on auth.refresh_tokens to mlm_api;

create function auth.user_enabled(p_id uuid) returns boolean
language sql stable security definer set search_path=public as
$$ select coalesce((select is_active from users where id = p_id), false) $$;
revoke execute on function auth.user_enabled(uuid) from public;
grant execute on function auth.user_enabled(uuid) to mlm_api;

-- Borrar el perfil borra también el acceso.
create function auth.users_drop_login() returns trigger language plpgsql security definer set search_path=auth as
$$ begin delete from auth.users where id = old.id; return null; end $$;
create trigger trg_users_drop_login after delete on public.users for each row execute function auth.users_drop_login();

-- Cambiar la clave cierra las demás sesiones del usuario.
create function auth.password_changed() returns trigger language plpgsql security definer set search_path=auth as $$
begin
  delete from auth.refresh_tokens where user_id = new.id
    and session_id::text is distinct from nullif(auth.jwt() ->> 'session_id', '');
  return null;
end $$;
create trigger trg_password_changed after update of encrypted_password on auth.users
for each row when (old.encrypted_password is distinct from new.encrypted_password) execute function auth.password_changed();

-- Tiempo real: solo los campos que usa la pantalla; nunca el contenido del ticket o del comentario.
create function auth.notify_change() returns trigger language plpgsql security definer set search_path=public as $$
declare o jsonb; n jsonb;
begin
  if tg_op <> 'INSERT' then
    select coalesce(jsonb_object_agg(key, value), '{}') into o from jsonb_each(to_jsonb(old)) where key = any(tg_argv);
  end if;
  if tg_op <> 'DELETE' then
    select coalesce(jsonb_object_agg(key, value), '{}') into n from jsonb_each(to_jsonb(new)) where key = any(tg_argv);
  end if;
  perform pg_notify('mlm_cambios', jsonb_build_object('table', tg_table_name, 'type', tg_op, 'old', o, 'new', n)::text);
  return null;
end $$;
create trigger trg_mlm_rt after update on public.tickets for each row
  execute function auth.notify_change('id','status','is_accepted','location_id','is_archived');
create trigger trg_mlm_rt after insert or update or delete on public.ticket_comments for each row
  execute function auth.notify_change('id','ticket_id');
create trigger trg_mlm_rt after insert or update or delete on public.notification_deliveries for each row
  execute function auth.notify_change('id','recipient_user_id');

-- Push: reemplaza la Edge Function send-push-from-outbox y el webhook pg_net.
create function auth.notify_push() returns trigger language plpgsql as
$$ begin perform pg_notify('mlm_push', ''); return null; end $$;
create trigger trg_mlm_push after insert on public.notification_outbox for each statement execute function auth.notify_push();
grant execute on function public.claim_notification_outbox_batch(integer, uuid, integer) to mlm_api;
grant select, update on public.notification_outbox to mlm_api;
grant select, delete on public.push_subscriptions to mlm_api;
create policy mlm_api_outbox on public.notification_outbox for all to mlm_api using (true) with check (true);
create policy mlm_api_push on public.push_subscriptions for all to mlm_api using (true);
