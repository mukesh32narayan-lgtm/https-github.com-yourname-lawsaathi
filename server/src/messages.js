// Parameters for the WhatsApp message templates listed in README.md, in {{1}}, {{2}}... order.
import { courtShort } from './courts.js';
import { fmtDate, waParam } from './util.js';

const line = c => `${c.title}${c.no ? ' (' + c.no + ')' : ''}, ${courtShort(c.court)}${c.room ? ' ' + c.room : ''}${c.item ? ', item ' + c.item : ''}`;

export function list(cases, max = 900) {
  const parts = [];
  let len = 0;
  for (let i = 0; i < cases.length; i++) {
    const p = `${i + 1}) ${line(cases[i])}`;
    if (len + p.length > max - 20) { parts.push(`and ${cases.length - i} more`); break; }
    parts.push(p); len += p.length + 2;
  }
  return parts.join('; ') || 'No matters listed';
}

export const byItem = (a, b) => (+a.item || 999) - (+b.item || 999);

export const digestParams = (date, cases) => [fmtDate(date), String(cases.length), list([...cases].sort(byItem))].map(p => waParam(p, 950));

export const missingParams = (date, cases) => [String(cases.length), fmtDate(date), list(cases)].map(p => waParam(p, 950));

export const orderParams = (c, f) => [c.title, c.no, fmtDate(f.order_date), f.summary || 'Order uploaded', f.next_date ? fmtDate(f.next_date) : 'not yet fixed'].map(p => waParam(p));

export function clientParams(c, advocate) {
  const last = (c.log || []).at(-1) || {};
  const what = [last.note, last.order && !/^https?:/.test(last.order) ? 'Order: ' + last.order : ''].filter(Boolean).join('. ');
  return [c.client || 'Sir/Madam', `${c.title} (${c.no})`, courtShort(c.court), what || 'the matter was taken up', fmtDate(c.next) + (c.stage ? ' for ' + c.stage : ''), advocate || 'your advocate'].map(p => waParam(p));
}
