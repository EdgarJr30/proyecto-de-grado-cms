-- Cierre de permisos. Corrige huecos heredados que en Supabase quedaban abiertos.

-- 1) Sin sesión no se ejecuta ni se lee nada, salvo lo que usa la pantalla de login.
revoke all on all tables in schema public from anon, public;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.my_permissions(), public.me_has_permission(text) to anon;
grant select on public.societies_public to anon;

-- 2) Funciones internas que cualquiera con sesión podía llamar sin ninguna validación
--    (sync_auth_user_identity permitía cambiarle el correo de acceso a otro usuario).
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'sync_auth_user_identity','sync_user_tickets_requester','set_app_setting','write_activity_log',
    'refresh_activity_logging','purge_activity_log','enqueue_due_soon_and_overdue_notifications',
    'claim_notification_outbox_batch','create_notification_event','get_users_with_permission',
    'create_reversal_doc','next_inventory_doc_no','release_ticket_tool_reservations_for_ticket',
    'resolve_notification_channel_mask','get_ticket_recipient_user_ids','get_ticket_collaborator_user_ids',
    'get_process_approver_user_ids','get_active_process_for_requester')
  loop execute format('revoke execute on function %s from authenticated', f); end loop;
end $$;

-- Todos necesitan leer el límite, no solo quien administra.
create or replace function public.get_max_secondary_assignees() returns int
language sql stable security definer set search_path=public as
$$ select public.get_app_setting_int('max_secondary_assignees', 2) $$;
grant execute on function public.get_max_secondary_assignees() to anon;   -- la app lo pide antes del login

-- Estas tampoco validaban quién las llama. Se guardan en un esquema que la API no publica y se les pone
-- delante la misma función con su permiso. Las llamadas internas (current_user = dueño) pasan directo.
create schema interno;
grant usage on schema interno to authenticated;
alter function public.post_inventory_doc(uuid) set schema interno;
create function public.post_inventory_doc(p_doc_id uuid) returns void language plpgsql set search_path=public as $$
begin
  if current_user = 'authenticated' and not (me_has_permission('inventory:approve') or me_has_permission('inventory:full_access')) then
    raise exception 'No autorizado para publicar documentos de inventario.'; end if;
  perform interno.post_inventory_doc(p_doc_id);
end $$;
alter function public.cancel_inventory_doc(uuid) set schema interno;
create function public.cancel_inventory_doc(p_doc_id uuid) returns uuid language plpgsql set search_path=public as $$
begin
  if current_user = 'authenticated' and not (me_has_permission('inventory:cancel') or me_has_permission('inventory:full_access')) then
    raise exception 'No autorizado para cancelar documentos de inventario.'; end if;
  return interno.cancel_inventory_doc(p_doc_id);
end $$;
alter function public.set_secondary_assignees(bigint, bigint[]) set schema interno;
create function public.set_secondary_assignees(p_work_order_id bigint, p_secondary_ids bigint[]) returns void language plpgsql set search_path=public as $$
begin
  if current_user = 'authenticated' and not (me_has_permission('work_orders:full_access')
     or is_ticket_assigned_technician(auth.uid(), p_work_order_id)
     or exists (select 1 from tickets t where t.id = p_work_order_id and t.created_by = auth.uid())) then
    raise exception 'No autorizado para cambiar los técnicos de esta orden.'; end if;
  perform interno.set_secondary_assignees(p_work_order_id, p_secondary_ids);
end $$;
revoke execute on function public.post_inventory_doc(uuid), public.cancel_inventory_doc(uuid),
  public.set_secondary_assignees(bigint, bigint[]) from public;
-- El catálogo de permisos no tiene RLS: solo lectura (se modifica con sync_permissions, que sí valida).
revoke insert, update, delete, truncate on public.permissions from authenticated;

-- 3) La política original se consultaba a sí misma (recursión infinita).
drop policy read_work_order_assignees on public.work_order_assignees;
create policy read_work_order_assignees on public.work_order_assignees for select to authenticated using (
  exists (select 1 from public.tickets tk where tk.id = work_order_id and tk.created_by = auth.uid())
  or public.is_ticket_assigned_technician(auth.uid(), work_order_id)
  or public.me_has_permission('work_orders:read') or public.me_has_permission('work_orders:full_access'));

-- 4) Las vistas corren como su dueño y se saltaban las políticas: se les agrega el filtro equivalente,
--    incluyendo a técnicos, aprobadores y colaboradores del ticket.
create function public.involved_in_ticket(p_ticket_id bigint) returns boolean
language sql stable security definer set search_path=public as $$
  select is_ticket_assigned_technician(auth.uid(), p_ticket_id) or is_ticket_approver(auth.uid(), p_ticket_id)
      or exists (select 1 from ticket_collaborators c where c.ticket_id = p_ticket_id and c.user_id = auth.uid())
$$;
revoke execute on function public.involved_in_ticket(bigint) from public;
do $$ declare v text; d text; begin
  foreach v in array array['v_tickets_compat','v_asset_tickets'] loop
    d := rtrim(pg_get_viewdef(('public.'||v)::regclass), '; ');
    execute format($f$create or replace view public.%I with (security_barrier) as select * from (%s) v where
      (is_accepted and ((select public.me_has_permission('work_orders:read')) or (select public.me_has_permission('work_orders:full_access'))))
      or (not is_accepted and ((select public.me_has_permission('work_requests:read')) or (select public.me_has_permission('work_requests:full_access'))))
      or created_by = (select auth.uid()) or public.involved_in_ticket(id)$f$, v, d);
  end loop;
  d := rtrim(pg_get_viewdef('public.v_assets'::regclass), '; ');
  execute format($f$create or replace view public.v_assets with (security_barrier) as select * from (%s) v where
    (select public.me_has_permission('assets:read')) or (select public.me_has_permission('assets:full_access'))$f$, d);
end $$;
revoke all on public.v_work_order_assignees_agg, public.v_work_order_assignees_current from authenticated;

-- 5) Los permisos por defecto solo servían para instalar los módulos. Se quitan: lo que se cree después nace
--    cerrado, y al restaurar un respaldo no se vuelven a abrir las funciones de arriba.
alter default privileges in schema public revoke all on tables from authenticated, service_role;
alter default privileges in schema public revoke all on sequences from authenticated, service_role;
alter default privileges in schema public revoke all on functions from authenticated, service_role;
