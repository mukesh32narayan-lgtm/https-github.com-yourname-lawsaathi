// Case-status providers. Each returns, for one case:
//   { disposed: boolean, next: 'YYYY-MM-DD'|null, stage: string, orders: [{ date, url, summary }] }
// or null when the provider does not know the CNR.
//
// There is no public eCourts API, and the eCourts websites are behind a captcha, so this server does not
// scrape them. Use a licensed case-status data provider ('http') or the mock provider for testing.
import { addDays, isDate } from './util.js';

export function normalize(j) {
  const d = x => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);
  const orders = (Array.isArray(j?.orders) ? j.orders : [])
    .map(o => ({ date: d(o.date), url: /^https:\/\//.test(o.url || '') ? o.url : '', summary: String(o.summary || '').slice(0, 300) }))
    .filter(o => o.date).sort((a, b) => a.date.localeCompare(b.date));
  return { disposed: /dispos/i.test(j?.status || ''), next: d(j?.next_hearing_date), stage: String(j?.stage || j?.purpose || '').slice(0, 120), orders };
}

const http = env => ({
  name: 'http',
  async fetch(c) {
    const base = String(env.ECOURTS_API_URL || '').replace(/\/$/, '');
    if (!base) throw new Error('ECOURTS_API_URL is not set');
    const r = await fetch(`${base}/cases/${encodeURIComponent(c.cnr)}`, { headers: { Authorization: `Bearer ${env.ECOURTS_API_KEY || ''}`, Accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`case-status provider returned HTTP ${r.status}`);
    return normalize(await r.json());
  }
});

// Test data only: every hearing on or before today "gets" an adjournment order and a new date.
const mock = {
  name: 'mock',
  async fetch(c, today) {
    if (!isDate(c.next) || c.next > today) return { disposed: false, next: c.next || null, stage: c.stage || '', orders: [] };
    let h = 0; for (const ch of c.cnr) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return { disposed: false, next: addDays(c.next, 14 + (h % 28)), stage: 'Arguments', orders: [{ date: c.next, url: '', summary: 'Mock order (test data): adjourned at request of the other side' }] };
  }
};

export function provider(env) {
  if (env.ECOURTS_PROVIDER === 'http') return http(env);
  if (env.ECOURTS_PROVIDER === 'mock') return mock;
  return null;
}
