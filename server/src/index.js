// LawSaathi Advocate API: Cloudflare Worker + D1.
import { addDays, hmacHex, istNow, normPhone, parseHM, randomCode, randomToken, safeEqual, sha256 } from './util.js';
import { mergeFetched } from './merge.js';
import { clientParams, digestParams } from './messages.js';
import { applyStatuses, live, send, T } from './whatsapp.js';
import { provider } from './ecourts.js';
import { DEFAULT_PREFS, checkOne, prefsOf, runJobs } from './jobs.js';

const MAX_BODY = 2_000_000, MAX_CASES = 3000, MAX_CASE = 50_000;

function cors(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : '';
  return ok ? { 'Access-Control-Allow-Origin': ok, 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } : { Vary: 'Origin' };
}
const json = (data, status, req, env) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req, env) } });
class HttpError extends Error { constructor(status, code, msg) { super(msg || code); this.status = status; this.code = code; } }
const fail = (status, code, msg) => { throw new HttpError(status, code, msg); };

async function body(req) {
  const text = await req.text();
  if (text.length > MAX_BODY) fail(413, 'too_large');
  try { return JSON.parse(text || '{}'); } catch { fail(400, 'bad_json'); }
}

async function auth(req, env) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
  if (!m) fail(401, 'unauthorized');
  const user = await env.DB.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').bind(await sha256(m[1])).first();
  if (!user) fail(401, 'unauthorized');
  return user;
}

const publicUser = u => ({ id: u.id, phone: u.phone, name: u.name, email: u.email, prefs: prefsOf(u) });

async function state(env, uid) {
  const { results } = await env.DB.prepare('SELECT data FROM cases WHERE user_id=? ORDER BY next').bind(uid).all();
  return { cases: results.map(r => JSON.parse(r.data)), synced_at: new Date().toISOString() };
}

// ---- Handlers ----
const routes = [];
const on = (method, path, h, opts = {}) => routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), h, ...opts });

on('GET', '/api/health', async (req, env) => ({ ok: true, whatsapp: live(env) ? 'live' : 'dry-run', ecourts: provider(env)?.name || 'off', time_ist: istNow() }), { open: true });

on('POST', '/api/login/start', async (req, env) => {
  const b = await body(req), phone = normPhone(b.phone);
  if (!phone) fail(400, 'bad_phone', 'Enter a 10-digit Indian mobile number');
  const allow = String(env.ALLOWED_PHONES || '').split(',').map(normPhone).filter(Boolean);
  if (allow.length && !allow.includes(phone)) fail(403, 'not_allowed', 'This number is not allowed to sign in to this server');
  const prev = await env.DB.prepare('SELECT sent_at FROM login_codes WHERE phone=?').bind(phone).first();
  if (prev && Date.now() - prev.sent_at < 60_000) fail(429, 'wait', 'Wait a minute before asking for another code');
  const code = randomCode();
  await env.DB.prepare('INSERT OR REPLACE INTO login_codes(phone,code_hash,expires_at,attempts,sent_at) VALUES(?,?,?,0,?)')
    .bind(phone, await sha256(phone + ':' + code), Date.now() + 10 * 60_000, Date.now()).run();
  const sent = await send(env, { to: phone, name: T.login, params: [code] });
  if (sent.status === 'failed') fail(502, 'whatsapp_failed', 'Could not send the code on WhatsApp: ' + sent.error);
  return { ok: true, phone, ...(env.DEV_MODE === '1' ? { dev_code: code } : {}) };
}, { open: true });

on('POST', '/api/login/verify', async (req, env) => {
  const b = await body(req), phone = normPhone(b.phone), code = String(b.code || '').trim();
  const row = phone && await env.DB.prepare('SELECT * FROM login_codes WHERE phone=?').bind(phone).first();
  if (!row || row.expires_at < Date.now() || row.attempts >= 5) fail(400, 'code_expired', 'The code has expired. Ask for a new one.');
  if (!safeEqual(await sha256(phone + ':' + code), row.code_hash)) {
    await env.DB.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE phone=?').bind(phone).run();
    fail(400, 'wrong_code', 'That code is not right');
  }
  await env.DB.prepare('DELETE FROM login_codes WHERE phone=?').bind(phone).run();
  let user = await env.DB.prepare('SELECT * FROM users WHERE phone=?').bind(phone).first();
  if (!user) {
    user = { id: crypto.randomUUID(), phone, name: String(b.name || '').slice(0, 80), email: '', prefs: JSON.stringify(DEFAULT_PREFS) };
    await env.DB.prepare('INSERT INTO users(id,phone,name,email,prefs,created_at) VALUES(?,?,?,?,?,?)').bind(user.id, phone, user.name, '', user.prefs, new Date().toISOString()).run();
  }
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,created_at) VALUES(?,?,?)').bind(await sha256(token), user.id, new Date().toISOString()).run();
  return { token, user: publicUser(user) };
}, { open: true });

on('POST', '/api/logout', async (req, env) => {
  const t = (req.headers.get('Authorization') || '').slice(7);
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(t)).run();
  return { ok: true };
});

on('GET', '/api/me', async (req, env, u) => publicUser(u));

on('PUT', '/api/me', async (req, env, u) => {
  const b = await body(req), p = prefsOf(u), np = b.prefs || {};
  for (const k of ['eve', 'order', 'miss', 'judg', 'autoClient']) if (k in np) p[k] = !!np[k];
  if ('time' in np) { if (parseHM(np.time) === null) fail(400, 'bad_time'); p.time = np.time; }
  const name = 'name' in b ? String(b.name).slice(0, 80) : u.name, email = 'email' in b ? String(b.email).slice(0, 120) : u.email;
  await env.DB.prepare('UPDATE users SET name=?, email=?, prefs=? WHERE id=?').bind(name, email, JSON.stringify(p), u.id).run();
  return publicUser({ ...u, name, email, prefs: JSON.stringify(p) });
});

on('GET', '/api/state', async (req, env, u) => state(env, u.id));

// The app sends its whole case list; eCourts findings are folded back in before saving.
on('PUT', '/api/state', async (req, env, u) => {
  const b = await body(req);
  if (!Array.isArray(b.cases) || b.cases.length > MAX_CASES) fail(400, 'bad_cases');
  const { results: rows } = await env.DB.prepare('SELECT * FROM fetched WHERE user_id=?').bind(u.id).all();
  const now = new Date().toISOString(), ids = [], stmts = [];
  for (const raw of b.cases) {
    if (!raw || typeof raw.id !== 'string' || !/^[\w-]{1,40}$/.test(raw.id)) fail(400, 'bad_case_id');
    const c = mergeFetched(raw, rows.filter(r => r.case_id === raw.id));
    c.cnr = String(c.cnr || '').replace(/\s/g, '').toUpperCase();
    const data = JSON.stringify(c);
    if (data.length > MAX_CASE) fail(413, 'case_too_large');
    ids.push(c.id);
    stmts.push(env.DB.prepare(`INSERT INTO cases(user_id,id,cnr,next,disposed,data,updated_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(user_id,id) DO UPDATE SET cnr=excluded.cnr, next=excluded.next, disposed=excluded.disposed, data=excluded.data, updated_at=excluded.updated_at`)
      .bind(u.id, c.id, c.cnr || null, c.next || null, c.disposed ? 1 : 0, data, now));
  }
  const keep = JSON.stringify(ids);
  stmts.push(env.DB.prepare('DELETE FROM cases WHERE user_id=? AND id NOT IN (SELECT value FROM json_each(?))').bind(u.id, keep));
  stmts.push(env.DB.prepare('DELETE FROM fetched WHERE user_id=? AND case_id NOT IN (SELECT value FROM json_each(?))').bind(u.id, keep));
  for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
  return state(env, u.id);
});

const caseRow = async (env, u, id) => (await env.DB.prepare('SELECT * FROM cases WHERE user_id=? AND id=?').bind(u.id, id).first()) || fail(404, 'no_case', 'Sync this case to the server first');

on('POST', '/api/cases/:id/check', async (req, env, u, p) => {
  const row = await caseRow(env, u, p.id);
  if (!row.cnr) fail(400, 'no_cnr', 'Add the CNR number to check eCourts');
  if (row.checked_at && Date.now() - row.checked_at < 5 * 60_000) fail(429, 'wait', 'Checked in the last 5 minutes');
  const r = await checkOne(env, u, row, istNow().date, false);
  if (r.error) fail(502, 'provider_failed', r.error);
  return r;
});

on('POST', '/api/cases/:id/notify-client', async (req, env, u, p) => {
  const c = JSON.parse((await caseRow(env, u, p.id)).data), to = normPhone(c.phone);
  if (!to) fail(400, 'no_phone', 'Add the client\'s WhatsApp number to this case');
  const r = await send(env, { userId: u.id, to, name: T.client, params: clientParams(c, u.name) });
  if (r.status === 'failed') fail(502, 'whatsapp_failed', r.error);
  return { status: r.status };
});

on('POST', '/api/test-message', async (req, env, u) => {
  const day = addDays(istNow().date, 1);
  const { results } = await env.DB.prepare('SELECT data FROM cases WHERE user_id=? AND disposed=0 AND next=?').bind(u.id, day).all();
  const r = await send(env, { userId: u.id, to: u.phone, name: T.digest, params: digestParams(day, results.map(x => JSON.parse(x.data))) });
  if (r.status === 'failed') fail(502, 'whatsapp_failed', r.error);
  return { status: r.status };
});

on('GET', '/api/outbox', async (req, env, u) => (await env.DB.prepare('SELECT id,to_phone,template,params,status,error,at FROM outbox WHERE user_id=? ORDER BY id DESC LIMIT 30').bind(u.id).all()).results);

// Meta webhook: subscription check, then signed delivery receipts.
on('GET', '/webhooks/whatsapp', async (req, env) => {
  const q = new URL(req.url).searchParams;
  if (q.get('hub.mode') === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN && safeEqual(q.get('hub.verify_token') || '', env.WHATSAPP_VERIFY_TOKEN))
    return new Response(q.get('hub.challenge') || '', { status: 200 });
  return new Response('forbidden', { status: 403 });
}, { open: true, raw: true });

on('POST', '/webhooks/whatsapp', async (req, env) => {
  const text = await req.text();
  const sig = (req.headers.get('X-Hub-Signature-256') || '').replace(/^sha256=/, '');
  if (!env.WHATSAPP_APP_SECRET || !safeEqual(sig, await hmacHex(env.WHATSAPP_APP_SECRET, text))) return new Response('bad signature', { status: 401 });
  let payload; try { payload = JSON.parse(text); } catch { return new Response('bad json', { status: 400 }); }
  await applyStatuses(env, payload);
  return new Response('ok');
}, { open: true, raw: true });

// Local development only: run the scheduled jobs at a chosen moment.
on('POST', '/api/dev/run-jobs', async (req, env) => {
  if (env.DEV_MODE !== '1') fail(404, 'not_found');
  const b = await body(req);
  return runJobs(env, b.now ? new Date(b.now) : new Date());
}, { open: true });

async function route(req, env) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req, env) });
  const path = new URL(req.url).pathname;
  for (const r of routes) {
    const m = r.method === req.method && r.re.exec(path);
    if (!m) continue;
    try {
      const user = r.open ? null : await auth(req, env);
      const out = await r.h(req, env, user, m.groups || {});
      return r.raw ? out : json(out, 200, req, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status, req, env);
      console.error(e);
      return json({ error: 'server_error' }, 500, req, env);
    }
  }
  return json({ error: 'not_found' }, 404, req, env);
}

export default {
  fetch: route,
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runJobs(env, new Date(event.scheduledTime)).then(r => console.log(JSON.stringify(r))));
  }
};
