import { isDate } from './util.js';

// Fold eCourts results into the app's case object. Idempotent: running it twice changes nothing.
export function mergeFetched(data, rows) {
  const c = { ...data, log: Array.isArray(data.log) ? [...data.log] : [] };
  for (const r of [...rows].sort((a, b) => a.order_date.localeCompare(b.order_date))) {
    if (!c.log.some(l => l.d === r.order_date)) {
      c.log.push({ d: r.order_date, note: r.summary || 'Order uploaded on eCourts', order: r.order_url || '', next: r.next_date || '', src: 'ecourts' });
    }
    // A later hearing the advocate recorded themselves outranks an older eCourts result.
    const newerLog = c.log.some(l => l.d > r.order_date && l.src !== 'ecourts');
    if (isDate(r.next_date) && (!isDate(c.next) || r.next_date > c.next) && !newerLog) {
      c.next = r.next_date;
      if (r.stage) c.stage = r.stage;
    }
    if (r.disposed) c.disposed = true;
  }
  c.log.sort((a, b) => String(a.d).localeCompare(String(b.d)));
  return c;
}

// The new fetched row a provider result implies for a case awaiting news of its hearing on c.next, or null.
export function newFinding(c, result, today) {
  if (!result) return null;
  const order = result.orders.filter(o => !isDate(c.next) || o.date >= c.next).at(-1);
  const moved = isDate(result.next) && (!isDate(c.next) || result.next > c.next);
  if (!order && !moved && !(result.disposed && !c.disposed)) return null;
  return {
    order_date: order?.date || (isDate(c.next) && c.next <= today ? c.next : today),
    next_date: moved ? result.next : null,
    stage: result.stage || '',
    summary: order?.summary || (result.disposed ? 'Case disposed (eCourts)' : 'Next date updated on eCourts'),
    order_url: order?.url || '',
    disposed: result.disposed ? 1 : 0
  };
}
