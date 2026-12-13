// Runs the Worker locally (wrangler dev, local D1, dry-run WhatsApp, mock eCourts) and walks the whole flow.
import { spawn } from 'node:child_process';
import { writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const PORT = 8799, API = `http://127.0.0.1:${PORT}`;
if (!existsSync('.dev.vars')) writeFileSync('.dev.vars', 'DEV_MODE=1\nWHATSAPP_DRY_RUN=1\nALLOWED_ORIGINS=*\n');
const run = (args) => new Promise((ok, no) => { const p = spawn('npx', args, { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } }); p.on('exit', c => c ? no(new Error(args.join(' '))) : ok()); });
await run(['wrangler', 'd1', 'execute', 'lawsaathi-advocate', '--local', '--file=schema.sql']);
const dev = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
let log = ''; dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
const stop = () => dev.kill('SIGTERM');

async function call(method, path, body, token) {
  const r = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
try {
  for (let i = 0; ; i++) { try { if ((await fetch(API + '/api/health')).ok) break; } catch {} if (i > 60) throw new Error('server did not start\n' + log); await new Promise(r => setTimeout(r, 1000)); }
  const h = await call('GET', '/api/health'); console.log('health', h.data);
  assert.equal(h.data.whatsapp, 'dry-run'); assert.equal(h.data.ecourts, 'mock');

  const phone = '98' + String(Date.now()).slice(-8);
  const s = await call('POST', '/api/login/start', { phone }); assert.equal(s.status, 200); assert.ok(s.data.dev_code);
  assert.equal((await call('POST', '/api/login/start', { phone })).status, 429, 'resend is rate limited');
  assert.equal((await call('POST', '/api/login/verify', { phone, code: '000000' === s.data.dev_code ? '111111' : '000000' })).status, 400);
  const v = await call('POST', '/api/login/verify', { phone, code: s.data.dev_code, name: 'Adv. Test' }); assert.ok(v.data.token);
  const T = v.data.token;
  assert.equal((await call('GET', '/api/state')).status, 401);

  // Sync three matters: one heard on 10 Dec (with CNR), one tomorrow, one with no CNR heard on 11 Dec.
  const cases = [
    { id: 'c1', title: 'Singh v. UoI', no: 'WP 1/2026', court: 'hc-del', room: 'Court 12', item: '33', next: '2026-12-10', cnr: 'dlhc 0100 0001 2026', client: 'H Singh', phone: '9811111111', clientOptIn: true, log: [] },
    { id: 'c2', title: 'Bansal v. Arora', no: 'CC 44/2025', court: 'dc-saket', item: '9', next: '2026-12-14', cnr: '', log: [] },
    { id: 'c3', title: 'State v. Malhotra', no: 'SC 312/2024', court: 'dc-rouse', next: '2026-12-11', cnr: '', log: [] }
  ];
  const put = await call('PUT', '/api/state', { cases }, T); assert.equal(put.status, 200); assert.equal(put.data.cases.length, 3);
  assert.equal(put.data.cases.find(c => c.id === 'c1').cnr, 'DLHC010000012026');
  await call('PUT', '/api/me', { prefs: { autoClient: true, time: '19:30' } }, T);

  // 13 Dec 2026, 20:00 IST: order check, digest for 14 Dec, and the "no update" reminder.
  const j = await call('POST', '/api/dev/run-jobs', { now: '2026-12-13T14:30:00Z' }); console.log('jobs', j.data);
  const st = (await call('GET', '/api/state', null, T)).data.cases;
  const c1 = st.find(c => c.id === 'c1');
  assert.ok(c1.next > '2026-12-10', 'next date moved by eCourts'); assert.equal(c1.log[0].src, 'ecourts');

  // The app syncs again with its stale copy: the eCourts finding survives.
  const again = await call('PUT', '/api/state', { cases }, T);
  assert.equal(again.data.cases.find(c => c.id === 'c1').next, c1.next);

  // Running the jobs again sends nothing new.
  const j2 = await call('POST', '/api/dev/run-jobs', { now: '2026-12-13T15:00:00Z' }); assert.equal(j2.data.digests + j2.data.missing + j2.data.found, 0);

  assert.equal((await call('POST', '/api/cases/c3/notify-client', null, T)).status, 400, 'no client phone');
  assert.equal((await call('POST', '/api/cases/c1/notify-client', null, T)).status, 200);
  assert.equal((await call('POST', '/api/cases/c2/check', null, T)).status, 400, 'no CNR');

  const out = (await call('GET', '/api/outbox', null, T)).data;
  console.log('outbox'); for (const m of out.reverse()) console.log(' ', m.status, m.template, '->', m.to_phone, JSON.parse(m.params).join(' | '));
  const kinds = out.map(m => m.template).sort();
  assert.deepEqual(kinds, ['client_update', 'client_update', 'hearing_digest', 'missing_update', 'order_update']);
  assert.match(out.find(m => m.template === 'missing_update').params, /Malhotra/);
  assert.doesNotMatch(out.find(m => m.template === 'missing_update').params, /Singh/, 'eCourts already answered c1');

  // Webhook rejects unsigned posts.
  assert.equal((await fetch(API + '/webhooks/whatsapp', { method: 'POST', body: '{}' })).status, 401);
  console.log('E2E PASSED');
} catch (e) { console.error(e); console.error(log.slice(-3000)); process.exitCode = 1; } finally { stop(); }
