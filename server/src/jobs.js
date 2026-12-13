// Scheduled work, run by the cron trigger every 30 minutes (times are IST).
import { addDays, istNow, normPhone, parseHM } from './util.js';
import { mergeFetched, newFinding } from './merge.js';
import { clientParams, digestParams, missingParams, orderParams } from './messages.js';
import { provider } from './ecourts.js';
import { send, T } from './whatsapp.js';

export const DEFAULT_PREFS = { eve: true, order: true, miss: true, judg: true, autoClient: false, time: '19:30' };
const parse = s => { try { return JSON.parse(s) || {}; } catch { return {}; } };
export const prefsOf = u => ({ ...DEFAULT_PREFS, ...parse(u.prefs) });

async function wasSent(env, uid, kind, key) {
  return !!(await env.DB.prepare('SELECT 1 FROM sent WHERE user_id=? AND kind=? AND key=?').bind(uid, kind, key).first());
}
async function markSent(env, uid, kind, key) {
  await env.DB.prepare('INSERT OR IGNORE INTO sent(user_id,kind,key,at) VALUES(?,?,?,?)').bind(uid, kind, key, new Date().toISOString()).run();
}
async function activeCases(env, uid) {
  const { results } = await env.DB.prepare('SELECT data FROM cases WHERE user_id=? AND disposed=0').bind(uid).all();
  return results.map(r => parse(r.data));
}
const users = async env => (await env.DB.prepare('SELECT id,phone,name,prefs FROM users').all()).results;

// Evening digest: tomorrow's board, once a day after the advocate's chosen time.
export async function sendDigests(env, ist, out) {
  const day = addDays(ist.date, 1);
  for (const u of await users(env)) {
    const p = prefsOf(u);
    if (!p.eve || (parseHM(p.time) ?? 1170) > ist.minutes || await wasSent(env, u.id, 'digest', day)) continue;
    const list = (await activeCases(env, u.id)).filter(c => c.next === day);
    if (list.length) { await send(env, { userId: u.id, to: u.phone, name: T.digest, params: digestParams(day, list) }); out.digests++; }
    await markSent(env, u.id, 'digest', day);
  }
}

// Morning reminder: matters whose date has passed with no update recorded and nothing found on eCourts.
export const missingOf = (cases, today) => cases.filter(c => c.next && c.next < today && !(c.log || []).some(l => l.d === c.next));
export async function sendMissing(env, ist, out) {
  if (ist.minutes < 9 * 60) return;
  for (const u of await users(env)) {
    if (!prefsOf(u).miss || await wasSent(env, u.id, 'missing', ist.date)) continue;
    const list = missingOf(await activeCases(env, u.id), ist.date);
    if (list.length) { await send(env, { userId: u.id, to: u.phone, name: T.missing, params: missingParams(ist.date, list) }); out.missing++; }
    await markSent(env, u.id, 'missing', ist.date);
  }
}

// Look one case up with the provider; store and announce anything new.
export async function checkOne(env, user, row, today, notify = true) {
  const prov = provider(env);
  if (!prov) return { error: 'eCourts checks are switched off on this server' };
  const c = parse(row.data);
  const now = Date.now();
  await env.DB.prepare('UPDATE cases SET checked_at=? WHERE user_id=? AND id=?').bind(now, user.id, c.id).run();
  let result;
  try { result = await prov.fetch(c, today); } catch (e) { return { error: String(e.message || e) }; }
  const f = newFinding(c, result, today);
  if (!f) return { changed: false, case: c };
  await env.DB.prepare('INSERT OR IGNORE INTO fetched(user_id,case_id,order_date,next_date,stage,summary,order_url,disposed,fetched_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(user.id, c.id, f.order_date, f.next_date, f.stage, f.summary, f.order_url, f.disposed, new Date(now).toISOString()).run();
  const merged = mergeFetched(c, [f]);
  await env.DB.prepare('UPDATE cases SET data=?, next=?, disposed=?, updated_at=? WHERE user_id=? AND id=?')
    .bind(JSON.stringify(merged), merged.next || null, merged.disposed ? 1 : 0, new Date(now).toISOString(), user.id, c.id).run();
  if (notify) {
    const p = prefsOf(user), key = `${c.id}:${f.order_date}`;
    if (p.order && !await wasSent(env, user.id, 'order', key)) {
      await send(env, { userId: user.id, to: user.phone, name: T.order, params: orderParams(merged, f) });
      await markSent(env, user.id, 'order', key);
    }
    const client = normPhone(merged.phone);
    if (p.autoClient && merged.clientOptIn && client && !await wasSent(env, user.id, 'client', key)) {
      await send(env, { userId: user.id, to: client, name: T.client, params: clientParams(merged, user.name) });
      await markSent(env, user.id, 'client', key);
    }
  }
  return { changed: true, case: merged, finding: f };
}

// Cases whose hearing date has come with no order on file, each at most once every 3 hours.
export async function checkOrders(env, ist, out) {
  if (!provider(env) || ist.minutes < 8 * 60) return;
  const { results } = await env.DB.prepare(
    `SELECT c.data, u.id, u.phone, u.name, u.prefs FROM cases c JOIN users u ON u.id=c.user_id
     WHERE c.disposed=0 AND c.cnr IS NOT NULL AND c.cnr<>'' AND c.next IS NOT NULL AND c.next<=?1
       AND NOT EXISTS (SELECT 1 FROM fetched f WHERE f.user_id=c.user_id AND f.case_id=c.id AND f.order_date>=c.next)
       AND (c.checked_at IS NULL OR c.checked_at<?2)
     ORDER BY c.checked_at IS NOT NULL, c.checked_at LIMIT ?3`
  ).bind(ist.date, Date.now() - 3 * 3600e3, +env.CHECK_BATCH || 20).all();
  for (const r of results) {
    const res = await checkOne(env, r, r, ist.date);
    out.checked++;
    if (res.changed) out.found++;
    if (res.error) out.errors.push(res.error);
  }
}

export async function runJobs(env, now = new Date()) {
  const ist = istNow(now), out = { at: ist, digests: 0, missing: 0, checked: 0, found: 0, errors: [] };
  // Order checks first, so the morning reminder leaves out matters eCourts has already answered.
  await checkOrders(env, ist, out);
  await sendDigests(env, ist, out);
  await sendMissing(env, ist, out);
  return out;
}
