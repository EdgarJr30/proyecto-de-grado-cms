// Prueba de punta a punta contra una instalación DE PRUEBA (crea y borra datos).
// Uso: MLM_URL=http://127.0.0.1:8090 ANON_KEY=... ADMIN=correo CLAVE=... node deploy/pruebas/probar.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
const { MLM_URL: URL_, ANON_KEY, ADMIN, CLAVE } = process.env, corrida = Date.now().toString(36);
const nuevo = () => createClient(URL_, ANON_KEY, { auth: { persistSession: false } });
const ok = async p => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data; };
const falla = async (p, que) => { const r = await p; assert(r.error || (Array.isArray(r.data) && !r.data.length), `debió negarse: ${que}`); };
const paso = async (n, f) => { try { const r = await f(); console.log('ok  ', n); return r; } catch (e) { console.log('MAL ', n, '->', e.message); process.exitCode = 1; } };
const espera = (f, ms = 5000) => new Promise((r, j) => { const t = setInterval(() => { if (f()) { clearInterval(t); clearTimeout(x); r(); } }, 50), x = setTimeout(() => { clearInterval(t); j(new Error('no llegó a tiempo')); }, ms); });

const a = nuevo(), anon = nuevo(), u = nuevo();
await paso('sin sesión no se lee nada', async () => { for (const t of ['tickets', 'users', 'assets', 'v_assets', 'v_tickets_compat', 'permissions', 'stock_on_hand']) await falla(anon.from(t).select('*'), t); await ok(anon.from('societies_public').select('*')); });
await paso('clave mala se rechaza', async () => falla(nuevo().auth.signInWithPassword({ email: ADMIN, password: 'mala-mala' }), 'login'));
await paso('login administrador', async () => ok(a.auth.signInWithPassword({ email: ADMIN, password: CLAVE })));
await paso('renovar sesión', async () => ok(a.auth.refreshSession()));
const yo = (await a.auth.getUser()).data.user;
const permisos = await paso('permisos del administrador', async () => { const p = await ok(a.rpc('my_permissions')); assert(p.length > 60); return p; });
await paso('sincronizar permisos', async () => { await falla(anon.rpc('sync_permissions', { perms: [] }), 'anon'); });

// Usuario sin privilegios
const correo = `prueba-${corrida}@ejemplo.test`, clave = randomBytes(9).toString('hex');
const alta = t => fetch(`${URL_}/auth/v1/signup`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ email: correo, password: clave, data: {} }) });
await paso('registro anónimo cerrado', async () => assert.equal((await alta(ANON_KEY)).status, 401));
const loc = await paso('crear ubicación', async () => ok(a.from('locations').insert({ name: `Prueba ${corrida}`, code: `P${corrida}` }).select().single()));
const rol = await paso('crear rol técnico', async () => { const r = await ok(a.from('roles').insert({ name: `Tec ${corrida}` }).select().single()); await ok(a.rpc('set_role_permissions', { p_role_id: r.id, p_perm_codes: ['work_orders:read_own', 'work_orders:create', 'locations:read'] })); return r; });
const uid = await paso('crear usuario con rol', async () => { const r = await alta((await a.auth.getSession()).data.session.access_token), j = await r.json(); assert.equal(r.status, 200); await ok(a.rpc('create_user_in_public', { p_id: j.user.id, p_email: correo, p_name: 'Pru', p_last_name: 'Eba', p_location: loc.id, p_rol_id: rol.id })); return j.user.id; });
await paso('login del usuario nuevo', async () => ok(u.auth.signInWithPassword({ email: correo, password: clave })));
await paso('funciones internas cerradas', async () => {
  await falla(u.rpc('sync_auth_user_identity', { p_user_id: yo.id, p_email: 'robo@ejemplo.test' }), 'cambiar correo ajeno');
  await falla(u.rpc('set_app_setting', { p_key: 'x', p_value: {} }), 'set_app_setting');
  await falla(u.rpc('admin_reset_user_password', { p_id: yo.id, p_new_password: 'xxxxxxxxxx' }), 'reset ajeno');
  await falla(u.rpc('post_inventory_doc', { p_doc_id: crypto.randomUUID() }), 'publicar documento');
  await falla(u.from('user_roles').insert({ user_id: uid, role_id: 1 }), 'darse rol admin');
  await falla(u.from('permissions').insert({ resource: 'x', action: 'read', code: 'x:read', label: 'x' }), 'permisos');
  await falla(u.from('v_assets').select('*'), 'activos'); });

// Tickets, tiempo real, técnicos y chat
const cambios = [], avisos = [];
a.channel('t').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tickets' }, p => cambios.push(p)).subscribe();
u.channel('n').on('postgres_changes', { event: '*', schema: 'public', table: 'notification_deliveries', filter: `recipient_user_id=eq.${uid}` }, p => avisos.push(p)).subscribe();
const base = { title: 'Prueba', description: 'x', is_urgent: false, priority: 'Media', requester: 'x', location_id: loc.id, assignee: 'SIN ASIGNAR', incident_date: '2026-01-01', image: '[]', status: 'Pendiente' };
const tk = await paso('crear solicitud', async () => ok(a.from('tickets').insert({ ...base, created_by: yo.id }).select().single()));
await paso('usuario ajeno no ve el ticket', async () => { await falla(u.from('tickets').select().eq('id', tk.id), 'ticket'); await falla(u.from('v_tickets_compat').select().eq('id', tk.id), 'vista'); await falla(u.rpc('set_secondary_assignees', { p_work_order_id: tk.id, p_secondary_ids: [] }), 'secundarios'); });
const tec = await paso('crear técnico', async () => ok(a.from('assignees').insert({ name: `Pru ${corrida}`, last_name: 'T', section: 'Internos', user_id: uid }).select().single()));
await paso('canales abiertos', async () => espera(() => [...a.getChannels(), ...u.getChannels()].every(c => c.state === 'joined')));
await paso('aceptar orden con técnico', async () => ok(a.rpc('accept_work_order', { p_work_order_id: tk.id, p_primary_assignee_id: tec.id })));
await paso('tiempo real: tablero', async () => { await espera(() => cambios.some(c => c.new.id === tk.id)); assert.equal(cambios[0].new.title, undefined); });
await paso('tiempo real: notificación al técnico', async () => espera(() => avisos.length > 0));
await paso('técnico ve su orden', async () => { assert.equal((await ok(u.from('v_tickets_compat').select().eq('id', tk.id))).length, 1); await ok(u.from('work_order_assignees').select()); });
await paso('chat', async () => { await ok(u.rpc('add_ticket_comment', { p_ticket_id: tk.id, p_body: 'hola' })); assert.equal((await ok(a.rpc('list_ticket_comments', { p_ticket_id: tk.id }))).length, 1); });

// Archivos
await paso('fotos', async () => {
  const n = `${tk.id}/${tk.id}_1_0.webp`, f = new Blob(['RIFF'], { type: 'image/webp' });
  await ok(a.storage.from('attachments').upload(n, f, { upsert: true })); await ok(a.storage.from('attachments').upload(n, f, { upsert: true }));
  const r = await fetch(a.storage.from('attachments').getPublicUrl(n).data.publicUrl); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/webp');
  await falla(anon.storage.from('attachments').upload(`${tk.id}/x.webp`, f), 'subida anónima'); await falla(u.storage.from('branding').upload('societies/1/logo_1.webp', f), 'logo');
  for (const malo of ['..%2f..%2fetc%2fpasswd', '%2e%2e/x']) assert.notEqual((await fetch(`${URL_}/storage/v1/object/public/attachments/${malo}`)).status, 200);
});
const cat = await paso('categoría y activo', async () => { const c = await ok(a.from('asset_categories').insert({ name: `C ${corrida}` }).select().single()); const x = await ok(a.from('assets').insert({ code: `A${corrida}`, name: 'Aire', location_id: loc.id, category_id: c.id }).select().single()); await ok(a.from('ticket_assets').insert({ ticket_id: tk.id, asset_id: x.id })); assert.equal((await ok(a.from('v_assets').select().eq('id', x.id)))[0].location_name, loc.name); assert.equal((await ok(a.from('v_asset_tickets').select().eq('asset_id', x.id))).length, 1); return { c, x }; });
await paso('manual de activo: subir y borrar', async () => { const n = `${cat.x.id}/1_manual.html`; await ok(a.storage.from('asset-manuals').upload(n, new Blob(['<script>1</script>'], { type: 'text/html' }))); const r = await fetch(a.storage.from('asset-manuals').getPublicUrl(n).data.publicUrl); assert.equal(r.headers.get('content-disposition'), 'attachment'); assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.equal((await ok(a.storage.from('asset-manuals').remove([n]))).length, 1); });
await paso('preventivo', async () => { await ok(a.rpc('upsert_asset_preventive_plan', { p_asset_id: cat.x.id, p_is_active: true, p_frequency_value: 1, p_frequency_unit: 'MONTH', p_start_on: new Date().toISOString().slice(0, 10), p_lead_days: 0, p_default_priority: 'Media', p_title_template: null, p_instructions: null, p_allow_open_work_orders: true, p_auto_assign_assignee_id: null })); const r = await ok(a.rpc('run_asset_preventive_scheduler')); assert.equal(r.status, 'ok'); assert(r.generated >= 1); });

// Inventario
await paso('inventario: entrada publicada mueve existencias', async () => {
  const um = await ok(a.from('uoms').insert({ code: `U${corrida}`, name: 'Unidad' }).select().single()), al = await ok(a.from('warehouses').insert({ code: `W${corrida}`, name: 'Almacén' }).select().single());
  const pz = await ok(a.from('parts').insert({ code: `R${corrida}`, name: 'Filtro', uom_id: um.id }).select().single());
  const doc = await ok(a.from('inventory_docs').insert({ doc_type: 'RECEIPT', warehouse_id: al.id }).select().single());
  await ok(a.from('inventory_doc_lines').insert({ doc_id: doc.id, line_no: 1, part_id: pz.id, uom_id: um.id, qty: 5, unit_cost: 10 }));
  await ok(a.rpc('post_inventory_doc', { p_doc_id: doc.id })); assert.equal(Number((await ok(a.from('stock_on_hand').select().eq('part_id', pz.id)))[0].qty), 5);
  await ok(a.rpc('reserve_ticket_part', { p_ticket_id: tk.id, p_part_id: pz.id, p_warehouse_id: al.id, p_qty: 1, p_allow_backorder: false }));
  const d2 = await ok(a.from('inventory_docs').insert({ doc_type: 'RECEIPT', warehouse_id: al.id }).select().single());
  await ok(a.from('inventory_doc_lines').insert({ doc_id: d2.id, line_no: 1, part_id: pz.id, uom_id: um.id, qty: 2, unit_cost: 10 }));
  await ok(a.rpc('post_inventory_doc', { p_doc_id: d2.id })); assert.match(await ok(a.rpc('cancel_inventory_doc', { p_doc_id: d2.id })), /^[0-9a-f-]{36}$/);
});
await paso('bitácora', async () => assert((await ok(a.from('activity_log').select('id').limit(5))).length > 0));
await paso('anuncios', async () => { await ok(a.from('announcements').insert({ message: 'Hola' })); assert((await ok(u.from('announcements').select())).length > 0); });

// Claves y bajas
await paso('cambiar mi clave y entrar con la nueva', async () => { await ok(u.auth.updateUser({ password: clave + 'x' })); await ok(u.auth.refreshSession()); await falla(nuevo().auth.signInWithPassword({ email: correo, password: clave }), 'clave vieja'); await ok(nuevo().auth.signInWithPassword({ email: correo, password: clave + 'x' })); });
await paso('el administrador cambia la clave y cierra sesiones', async () => { await ok(a.rpc('admin_reset_user_password', { p_id: uid, p_new_password: clave + 'yy' })); await falla(u.auth.refreshSession(), 'sesión vieja'); });
await paso('desactivar usuario corta el acceso', async () => { await ok(a.from('users').update({ is_active: false }).eq('id', uid)); await falla(nuevo().auth.signInWithPassword({ email: correo, password: clave + 'yy' }), 'desactivado'); });
await Promise.all([a.removeAllChannels(), u.removeAllChannels()]); console.log(process.exitCode ? 'CON FALLAS' : 'TODO BIEN'); process.exit();
