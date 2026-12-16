// Servicio de MLM: login, archivos, tiempo real y notificaciones push.
// Habla el mismo protocolo que supabase-js, para no reescribir el frontend. Los datos van por PostgREST.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHmac, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import pg from 'pg';
import { WebSocketServer } from 'ws';
import webpush from 'web-push';

const env = process.env;
const SECRET = env.JWT_SECRET ?? '';
if (SECRET.length < 32) throw new Error('JWT_SECRET falta o tiene menos de 32 caracteres');
if (!env.DATABASE_URL) throw new Error('Falta DATABASE_URL');
const RAIZ = path.resolve(env.ARCHIVOS_DIR ?? './archivos');
const TTL = 3600, REFRESH_DIAS = 30, GRACIA_S = 30, MAX_ARCHIVO = 26 * 1024 * 1024;
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
pool.on('error', e => console.error('pg:', e.message));

class Falla extends Error { constructor(status, code, msg) { super(msg); this.status = status; this.code = code; } }
const b64 = v => Buffer.from(v).toString('base64url');
const sha = v => createHash('sha256').update(v).digest('hex');

// ---- Sesiones (JWT HS256, el mismo que valida PostgREST) ----
function firmar(claims) {
  const t = b64('{"alg":"HS256","typ":"JWT"}') + '.' + b64(JSON.stringify(claims));
  return t + '.' + createHmac('sha256', SECRET).update(t).digest('base64url');
}
function verificar(token, rol = 'authenticated') {
  const [h, p, f, extra] = String(token ?? '').split('.');
  if (!f || extra !== undefined) return null;
  const mia = createHmac('sha256', SECRET).update(`${h}.${p}`).digest(), suya = Buffer.from(f, 'base64url');
  if (mia.length !== suya.length || !timingSafeEqual(mia, suya)) return null;
  try {
    if (JSON.parse(Buffer.from(h, 'base64url')).alg !== 'HS256') return null;
    const c = JSON.parse(Buffer.from(p, 'base64url'));
    return c.exp > Date.now() / 1000 && c.role === rol && (c.sub || rol === 'anon') ? c : null;
  } catch { return null; }
}
function sesionDe(req) {
  const c = verificar((req.headers.authorization ?? '').replace(/^Bearer /i, ''));
  if (!c) throw new Falla(401, 'bad_jwt', 'Sesión inválida o vencida');
  return c;
}
async function transaccion(fn) {
  const c = await pool.connect();
  try { await c.query('begin'); const r = await fn(c); await c.query('commit'); return r; }
  catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
// Trabaja con los permisos (RLS) del usuario.
const como = (uid, fn) => transaccion(async c => {
  await c.query(`select set_config('request.jwt.claims',$1,true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await c.query('set local role authenticated');
  return fn(c);
});
const hay = (uid, sql, params) => como(uid, async c => (await c.query(sql, params)).rowCount > 0);

async function cuerpo(req, max = 64 * 1024) {
  const partes = []; let n = 0;
  for await (const b of req) { n += b.length; if (n > max) throw new Falla(413, 'too_large', 'Contenido demasiado grande'); partes.push(b); }
  return Buffer.concat(partes);
}
async function json(req) {
  try { const v = JSON.parse(await cuerpo(req)); if (v && typeof v === 'object') return v; } catch (e) { if (e instanceof Falla) throw e; }
  throw new Falla(400, 'bad_json', 'JSON inválido');
}

const COLS = 'id,email,raw_user_meta_data,last_sign_in_at,created_at,updated_at';
const usuario = u => ({ id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: u.created_at,
  app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: u.raw_user_meta_data, identities: [],
  last_sign_in_at: u.last_sign_in_at, created_at: u.created_at, updated_at: u.updated_at });
async function nuevaSesion(u, sid, db = pool) {
  const refresh = randomBytes(32).toString('base64url'), ahora = Math.floor(Date.now() / 1000);
  await db.query(`insert into auth.refresh_tokens(token_hash,session_id,user_id,expires_at) values ($1,$2,$3,now()+make_interval(days=>$4))`, [sha(refresh), sid, u.id, REFRESH_DIAS]);
  return { access_token: firmar({ aud: 'authenticated', role: 'authenticated', sub: u.id, email: u.email, session_id: sid, iat: ahora, exp: ahora + TTL }),
    token_type: 'bearer', expires_in: TTL, expires_at: ahora + TTL, refresh_token: refresh, user: usuario(u) };
}

// Freno a intentos de contraseña: 10 fallos por correo o 50 por IP en 15 minutos.
const fallos = new Map(), VENTANA = 15 * 60e3;
const cuenta = k => { const v = fallos.get(k); if (!v || v.hasta < Date.now()) { fallos.delete(k); return 0; } return v.n; };
const anotar = k => fallos.set(k, { n: cuenta(k) + 1, hasta: fallos.get(k)?.hasta ?? Date.now() + VENTANA });
setInterval(() => { for (const k of fallos.keys()) cuenta(k); }, VENTANA).unref();

async function token(req, url) {
  const b = await json(req), tipo = url.searchParams.get('grant_type');
  if (tipo === 'password') {
    const email = String(b.email ?? '').trim().toLowerCase(), clave = String(b.password ?? '');
    const ke = 'e:' + email, ki = 'i:' + (req.headers['x-real-ip'] ?? req.socket.remoteAddress);
    if (cuenta(ke) >= 10 || cuenta(ki) >= 50) throw new Falla(429, 'over_request_rate_limit', 'Demasiados intentos. Espera 15 minutos.');
    const { rows: [u] } = await pool.query(`select ${COLS}, encrypted_password = extensions.crypt($2, encrypted_password) as ok, auth.user_enabled(id) as activo from auth.users where lower(email)=$1`, [email, clave]);
    // Si el correo no existe se cifra igual, para que el tiempo de respuesta no lo delate.
    if (!u) await pool.query(`select extensions.crypt($1, extensions.gen_salt('bf',10))`, [clave]);
    if (!u?.ok) { anotar(ke); anotar(ki); throw new Falla(400, 'invalid_credentials', 'Invalid login credentials'); }
    if (!u.activo) throw new Falla(400, 'user_banned', 'Usuario desactivado');
    fallos.delete(ke);
    await pool.query('delete from auth.refresh_tokens where expires_at < now()');
    await pool.query('update auth.users set last_sign_in_at=now() where id=$1', [u.id]);
    return nuevaSesion(u, randomUUID());
  }
  if (tipo === 'refresh_token') {
    const s = await transaccion(async c => {
      const { rows: [t] } = await c.query(`select *, expires_at < now() as vencido, used_at < now() - make_interval(secs=>$2) as repetido, auth.user_enabled(user_id) as activo
        from auth.refresh_tokens where token_hash=$1 for update`, [sha(String(b.refresh_token ?? '')), GRACIA_S]);
      if (!t || t.vencido || t.repetido || !t.activo) {
        if (t) await c.query('delete from auth.refresh_tokens where session_id=$1', [t.session_id]); // reuso = posible robo
        return null;
      }
      await c.query('update auth.refresh_tokens set used_at=coalesce(used_at,now()) where token_hash=$1', [t.token_hash]);
      const { rows: [u] } = await c.query(`select ${COLS} from auth.users where id=$1`, [t.user_id]);
      return nuevaSesion(u, t.session_id, c);
    });
    if (!s) throw new Falla(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
    return s;
  }
  throw new Falla(400, 'unsupported_grant_type', 'Tipo de inicio de sesión no disponible');
}
function claveValida(clave) {
  if (clave.length < 8 || Buffer.byteLength(clave) > 72) throw new Falla(422, 'weak_password', 'La contraseña debe tener entre 8 y 72 caracteres');
  return clave;
}
// En Supabase cualquiera podía registrarse; aquí solo quien tiene users:create.
async function alta(req) {
  const s = sesionDe(req), b = await json(req);
  if (!await hay(s.sub, `select 1 where public.me_has_permission('users:create')`)) throw new Falla(403, 'not_admin', 'No autorizado: requiere users:create');
  const email = String(b.email ?? '').trim().toLowerCase(), clave = claveValida(String(b.password ?? ''));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Falla(422, 'validation_failed', 'Correo inválido');
  try {
    const { rows: [u] } = await pool.query(`insert into auth.users(email,encrypted_password,raw_user_meta_data) values ($1, extensions.crypt($2, extensions.gen_salt('bf',10)), $3) returning ${COLS}`, [email, clave, b.data ?? {}]);
    return { user: usuario(u) };
  } catch (e) { if (e.code === '23505') throw new Falla(422, 'user_already_exists', 'User already registered'); throw e; }
}
async function yo(s) {
  const { rows: [u] } = await pool.query(`select ${COLS} from auth.users where id=$1 and auth.user_enabled(id)`, [s.sub]);
  if (!u) throw new Falla(403, 'user_not_found', 'El usuario no existe o está desactivado');
  return usuario(u);
}
async function cambiarme(req) {
  const s = sesionDe(req), b = await json(req); await yo(s);
  await transaccion(async c => {
    await c.query(`select set_config('request.jwt.claims',$1,true)`, [JSON.stringify({ sub: s.sub, session_id: s.session_id })]);
    if (b.password !== undefined) await c.query(`update auth.users set encrypted_password=extensions.crypt($2, extensions.gen_salt('bf',10)), updated_at=now() where id=$1`, [s.sub, claveValida(String(b.password))]);
    if (b.data && typeof b.data === 'object') await c.query('update auth.users set raw_user_meta_data=raw_user_meta_data||$2::jsonb, updated_at=now() where id=$1', [s.sub, JSON.stringify(b.data)]);
  });
  return yo(s);
}

// ---- Archivos: los permisos son las políticas de storage.objects ----
const MIME = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', heic: 'image/heic', svg: 'image/svg+xml', pdf: 'application/pdf' };
const EN_LINEA = new Set(['webp', 'jpg', 'jpeg', 'png', 'gif', 'pdf']);
const BUCKET = /^[a-z0-9-]{1,40}$/, NOMBRE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
function ubicar(bucket, nombre) {
  if (!BUCKET.test(bucket) || nombre.length > 300 || !NOMBRE.test(nombre) || nombre.split('/').some(p => /^\.+$/.test(p))) throw new Falla(400, 'InvalidKey', 'Nombre de archivo no permitido');
  return path.join(RAIZ, bucket, nombre);
}
async function subir(req, bucket, nombre) {
  const s = sesionDe(req), destino = ubicar(bucket, nombre), pisar = req.headers['x-upsert'] === 'true';
  let datos = await cuerpo(req, MAX_ARCHIVO + 64 * 1024); const ct = req.headers['content-type'] ?? '';
  if (ct.startsWith('multipart/form-data')) {
    const f = await new Response(datos, { headers: { 'content-type': ct } }).formData().catch(() => null);
    const archivo = f && [...f.values()].find(v => typeof v !== 'string');
    if (!archivo) throw new Falla(400, 'InvalidRequest', 'Falta el archivo');
    datos = Buffer.from(await archivo.arrayBuffer());
  }
  const tmp = path.join(RAIZ, '.tmp-' + randomUUID());
  try {
    const id = await como(s.sub, async c => {
      const { rows: [o] } = await c.query(`insert into storage.objects(bucket_id,name,size_bytes) values ($1,$2,$3)
        ${pisar ? 'on conflict (bucket_id,name) do update set size_bytes=excluded.size_bytes, updated_at=now()' : ''} returning id`, [bucket, nombre, datos.length]);
      await fsp.mkdir(path.dirname(destino), { recursive: true });
      await fsp.writeFile(tmp, datos); await fsp.rename(tmp, destino);
      return o.id;
    });
    return { Id: id, Key: `${bucket}/${nombre}` };
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    if (e.code === '42501') throw new Falla(403, 'AccessDenied', 'No tienes permiso para subir este archivo');
    if (e.code === '23505') throw new Falla(409, 'Duplicate', 'El archivo ya existe');
    if (e.code === '23503') throw new Falla(404, 'NoSuchBucket', 'No existe el depósito');
    throw e;
  }
}
async function quitar(req, bucket) {
  const s = sesionDe(req), b = await json(req);
  const nombres = (Array.isArray(b.prefixes) ? b.prefixes : []).map(String).slice(0, 1000); nombres.forEach(n => ubicar(bucket, n));
  const idos = await como(s.sub, async c => (await c.query('delete from storage.objects where bucket_id=$1 and name=any($2) returning name', [bucket, nombres])).rows);
  for (const o of idos) await fsp.rm(ubicar(bucket, o.name), { force: true });
  return idos;
}
async function ver(req, res, bucket, nombre) {
  const ruta = ubicar(bucket, nombre);
  const { rowCount } = await pool.query('select 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id where b.public and o.bucket_id=$1 and o.name=$2', [bucket, nombre]);
  const st = rowCount && await fsp.stat(ruta).catch(() => null); if (!st) throw new Falla(404, 'NotFound', 'No existe');
  const ext = path.extname(nombre).slice(1).toLowerCase();
  // Salen del mismo dominio que la app: nada que pueda traer código se abre en el navegador.
  res.writeHead(200, { 'content-type': MIME[ext] ?? 'application/octet-stream', 'content-length': st.size, 'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff', 'content-disposition': EN_LINEA.has(ext) ? 'inline' : 'attachment',
    ...(ext === 'pdf' ? {} : { 'content-security-policy': "default-src 'none'; sandbox" }) });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(ruta).on('error', () => res.destroy()).pipe(res);
}

// ---- Rutas ----
const servidor = http.createServer(async (req, res) => {
  const di = (st, v) => { res.writeHead(st, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(v === undefined ? undefined : JSON.stringify(v)); };
  try {
    const url = new URL(req.url, 'http://x'), r = `${req.method} ${url.pathname}`;
    if (r === 'GET /salud') { await pool.query('select 1'); return di(200, { ok: true }); }
    if (r === 'POST /auth/v1/token') return di(200, await token(req, url));
    if (r === 'POST /auth/v1/signup') return di(200, await alta(req));
    if (r === 'GET /auth/v1/user') return di(200, await yo(sesionDe(req)));
    if (r === 'PUT /auth/v1/user') return di(200, await cambiarme(req));
    if (r === 'POST /auth/v1/logout') {
      const s = sesionDe(req), todo = (url.searchParams.get('scope') ?? 'global') === 'global';
      await pool.query(`delete from auth.refresh_tokens where ${todo ? 'user_id' : 'session_id'}=$1`, [todo ? s.sub : s.session_id]); return di(204);
    }
    const m = /^\/storage\/v1\/object\/(public\/)?([^/]+)(?:\/(.+))?$/.exec(url.pathname);
    if (m) {
      const bucket = decodeURIComponent(m[2]), nombre = m[3] && decodeURIComponent(m[3]);
      if (m[1] && nombre && ['GET', 'HEAD'].includes(req.method)) return await ver(req, res, bucket, nombre);
      if (!m[1] && nombre && ['POST', 'PUT'].includes(req.method)) return di(200, await subir(req, bucket, nombre));
      if (!m[1] && !nombre && req.method === 'DELETE') return di(200, await quitar(req, bucket));
    }
    throw new Falla(404, 'not_found', 'No existe');
  } catch (e) {
    if (res.headersSent) return res.destroy();
    if (e instanceof URIError) e = new Falla(400, 'bad_url', 'Dirección inválida');
    if (!(e instanceof Falla)) { console.error(req.method, req.url.split('?')[0], e.message); e = new Falla(500, 'unexpected_failure', 'Error interno'); }
    di(e.status, { code: e.status, error_code: e.code, msg: e.message, message: e.message, error: e.code, statusCode: String(e.status) });
  }
});

// ---- Tiempo real (protocolo Phoenix 1.0.0 de realtime-js) ----
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
servidor.on('upgrade', (req, sock, head) => req.url.startsWith('/realtime/v1/websocket') ? wss.handleUpgrade(req, sock, head, ws => wss.emit('connection', ws)) : sock.destroy());
wss.on('connection', ws => {
  ws.canales = new Map(); ws.vivo = true; ws.on('pong', () => { ws.vivo = true; }); ws.on('error', () => ws.terminate());
  ws.on('message', crudo => {
    let m; try { m = JSON.parse(crudo); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const resp = (status, response = {}) => ws.send(JSON.stringify({ topic: m.topic, event: 'phx_reply', ref: m.ref, payload: { status, response } }));
    if (m.event === 'heartbeat') return resp('ok');
    if (m.event === 'phx_join') {
      // supabase-js puede unirse con la clave anónima y mandar la sesión después; hasta entonces no recibe nada.
      const t = m.payload?.access_token, c = verificar(t) ?? verificar(t, 'anon'); if (!c) return resp('error', { reason: 'Sesión inválida' });
      if (ws.canales.size >= 30) return resp('error', { reason: 'Demasiados canales' });
      const pedidos = m.payload?.config?.postgres_changes;
      const subs = (Array.isArray(pedidos) ? pedidos : []).slice(0, 10).map((p, i) => ({ ...p, id: i + 1 }));
      ws.canales.set(m.topic, { uid: c.sub ?? null, exp: c.exp, subs });
      return resp('ok', { postgres_changes: subs });
    }
    if (m.event === 'access_token') { const k = ws.canales.get(m.topic), c = verificar(m.payload?.access_token); if (k) { k.uid = c?.sub ?? null; k.exp = c?.exp ?? 0; } return; }
    if (m.event === 'phx_leave') { ws.canales.delete(m.topic); return resp('ok'); }
  });
});
const latido = setInterval(() => { for (const ws of wss.clients) { if (!ws.vivo) { ws.terminate(); continue; } ws.vivo = false; ws.ping(); } }, 30e3);
const puedeVer = {
  tickets: (uid, f) => hay(uid, 'select 1 from public.tickets where id=$1', [f.id]),
  ticket_comments: (uid, f, tipo) => tipo === 'DELETE' ? hay(uid, 'select 1 from public.tickets where id=$1', [f.ticket_id]) : hay(uid, 'select 1 from public.ticket_comments where id=$1', [f.id]),
  notification_deliveries: async (uid, f) => f.recipient_user_id === uid,
};
async function difundir(texto) {
  const { table, type, old, new: nuevo } = JSON.parse(texto), fila = nuevo ?? old, ve = new Map();
  const pasa = s => s.table === table && ['*', type].includes(s.event) && (!s.filter || (([c, v]) => String(fila[c]) === v)(String(s.filter).split('=eq.')));
  for (const ws of wss.clients) for (const [topic, k] of ws.canales) {
    if (!k.uid || k.exp < Date.now() / 1000) continue;
    const ids = k.subs.filter(pasa).map(s => s.id); if (!ids.length) continue;
    if (!ve.has(k.uid)) ve.set(k.uid, await puedeVer[table](k.uid, fila, type));
    if (ve.get(k.uid) && ws.readyState === 1) ws.send(JSON.stringify({ topic, event: 'postgres_changes', ref: null, payload: { ids, data: {
      type, schema: 'public', table, commit_timestamp: new Date().toISOString(), errors: null,
      columns: Object.keys(fila).map(name => ({ name, type: typeof fila[name] === 'number' ? 'int8' : typeof fila[name] === 'boolean' ? 'bool' : 'text' })),
      record: nuevo ?? {}, old_record: old ?? {} } } }));
  }
}

// ---- Push: despacha notification_outbox (reemplaza la Edge Function de Supabase) ----
const conPush = Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
if (conPush) webpush.setVapidDetails(env.VAPID_SUBJECT || 'https://mlm.cilm.do', env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
// La dirección la manda el navegador: solo se aceptan los servicios de push conocidos.
const PUSH_OK = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;
const MAX_INTENTOS = 8;
const FRASE = { 'ticket.assigned': 'Tienes una nueva asignación.', 'ticket.comment_added': 'Se agregó un nuevo comentario.', 'ticket.overdue': 'Este ticket está vencido.', 'ticket.due_soon': 'Este ticket vencerá pronto.' };
const texto = v => typeof v === 'string' && v.trim() ? v : null;
async function enviarPush(f) {
  const intento = f.attempts + 1, p = f.payload ?? {}, esTicket = f.entity_type === 'ticket';
  const cerrar = (estado, error, espera = 0) => pool.query(`update public.notification_outbox set status=$2::text, attempts=$3, last_error=$4,
    sent_at=case when $2::text='sent' then now() end, next_attempt_at=now()+make_interval(secs=>$5) where id=$1`, [f.outbox_id, estado, intento, error, espera]);
  const { rows: subs } = await pool.query('select id,endpoint,p256dh,auth from public.push_subscriptions where user_id=$1', [f.recipient_user_id]);
  if (!subs.length) return cerrar('sent', 'no_subscriptions');
  const carga = JSON.stringify({
    title: texto(p.title) ?? (esTicket ? `Ticket #${f.entity_id}` : f.event_type), body: texto(p.message) ?? FRASE[f.event_type] ?? 'Tienes una nueva notificación.',
    url: typeof p.url === 'string' && p.url.startsWith('/') ? p.url : esTicket ? `/tickets/${f.entity_id}` : '/notificaciones', tag: `${f.event_type}:${f.delivery_id}`,
    data: { event_id: f.event_id, delivery_id: f.delivery_id, entity_type: f.entity_type, entity_id: f.entity_id } });
  const errores = []; let llego = false;
  await Promise.all(subs.map(async s => {
    try {
      if (!PUSH_OK.test(s.endpoint)) throw Object.assign(new Error('servicio de push no permitido'), { statusCode: 410 });
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, carga, { TTL: 60, timeout: 10000 }); llego = true;
    } catch (e) {
      errores.push(`${e.statusCode ?? 'na'} ${e.message}`.slice(0, 300));
      if (e.statusCode === 404 || e.statusCode === 410) await pool.query('delete from public.push_subscriptions where id=$1', [s.id]);
    }
  }));
  if (llego) return cerrar('sent', errores.join(' | ') || null);
  return cerrar(intento >= MAX_INTENTOS ? 'error' : 'pending', errores.join(' | '), Math.min(15 * 2 ** (intento - 1), 900));
}
let enviando = false, otraVez = false;
async function despacharPush() {
  if (!conPush) return;
  if (enviando) { otraVez = true; return; }
  enviando = true;
  try {
    do {
      otraVez = false;
      const { rows } = await pool.query('select * from public.claim_notification_outbox_batch(50, null, 120)');
      for (const f of rows) await enviarPush(f).catch(e => console.error('push:', e.message));
      if (rows.length === 50) otraVez = true;
    } while (otraVez);
  } catch (e) { console.error('push:', e.message); } finally { enviando = false; }
}
const reloj = setInterval(despacharPush, 60e3);

// ---- Avisos de la base ----
let oyente, cerrando = false;
async function escuchar() {
  const c = oyente = new pg.Client({ connectionString: env.DATABASE_URL, keepAlive: true }); let caido = false;
  const otra = () => { if (!caido && !cerrando) { caido = true; c.end().catch(() => {}); setTimeout(escuchar, 3000); } };
  c.on('error', otra); c.on('end', otra);
  c.on('notification', n => n.channel === 'mlm_push' ? despacharPush() : difundir(n.payload).catch(e => console.error('realtime:', e.message)));
  try { await c.connect(); await c.query('listen mlm_cambios'); await c.query('listen mlm_push'); } catch (e) { console.error('realtime:', e.message); otra(); }
}
async function cerrar() {
  cerrando = true; clearInterval(latido); clearInterval(reloj); for (const ws of wss.clients) ws.terminate();
  await oyente?.end().catch(() => {}); await new Promise(r => { servidor.close(r); servidor.closeAllConnections(); }); await pool.end();
}
await fsp.mkdir(RAIZ, { recursive: true }); await escuchar(); despacharPush();
servidor.listen(Number(env.PORT ?? 3001), '0.0.0.0', () => console.log('MLM api lista; push', conPush ? 'activo' : 'apagado'));
for (const s of ['SIGTERM', 'SIGINT']) process.once(s, () => cerrar().then(() => process.exit(0)));
