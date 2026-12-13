import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, istNow, normPhone, parseHM, waParam } from '../src/util.js';
import { mergeFetched, newFinding } from '../src/merge.js';
import { clientParams, digestParams, list } from '../src/messages.js';
import { normalize } from '../src/ecourts.js';
import { templateBody } from '../src/whatsapp.js';
import { missingOf } from '../src/jobs.js';

test('IST clock crosses midnight at 18:30 UTC', () => {
  assert.deepEqual(istNow(new Date('2026-12-13T18:29:00Z')), { date: '2026-12-13', minutes: 23 * 60 + 59 });
  assert.deepEqual(istNow(new Date('2026-12-13T18:30:00Z')), { date: '2026-12-14', minutes: 0 });
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
});

test('phone numbers', () => {
  for (const p of ['9876543210', '+91 98765 43210', '09876543210', '919876543210']) assert.equal(normPhone(p), '919876543210');
  for (const p of ['12345', '1234567890', '', null]) assert.equal(normPhone(p), null);
  assert.equal(parseHM('19:30'), 1170); assert.equal(parseHM('25:00'), null);
});

test('template parameters have no newlines, runs of spaces or empty text', () => {
  assert.equal(waParam('a\n\nb\t c     d'), 'a b c d');
  assert.equal(waParam(''), '-');
  assert.equal(waParam('x'.repeat(50), 10).length, 10);
});

const c = { id: 'a1', title: 'Singh v. UoI', no: 'WP 1/2026', court: 'hc-del', room: 'Court 12', item: '33', next: '2026-12-10', stage: 'Reply', client: 'H Singh', log: [] };

test('eCourts finding for a passed hearing, merged idempotently', () => {
  const r = { disposed: false, next: '2027-01-20', stage: 'Arguments', orders: [{ date: '2026-12-10', url: '', summary: 'Adjourned' }] };
  const f = newFinding(c, r, '2026-12-13');
  assert.equal(f.order_date, '2026-12-10'); assert.equal(f.next_date, '2027-01-20');
  const once = mergeFetched(c, [f]), twice = mergeFetched(once, [f]);
  assert.deepEqual(once, twice);
  assert.equal(once.next, '2027-01-20'); assert.equal(once.stage, 'Arguments'); assert.equal(once.log.length, 1); assert.equal(once.log[0].src, 'ecourts');
  assert.equal(newFinding(once, r, '2026-12-13'), null, 'nothing new the second time');
});

test("the advocate's own later entry is not overridden", () => {
  const mine = { ...c, next: '2027-02-01', log: [{ d: '2026-12-20', note: 'Heard', next: '2027-02-01' }] };
  const m = mergeFetched(mine, [{ order_date: '2026-12-10', next_date: '2027-03-01', summary: 'old' }]);
  assert.equal(m.next, '2027-02-01');
  assert.equal(m.log.length, 2);
});

test('missing-update list', () => {
  const cases = [c, { ...c, id: 'b', log: [{ d: '2026-12-10' }] }, { ...c, id: 'z', next: '2026-12-20' }];
  assert.deepEqual(missingOf(cases, '2026-12-13').map(x => x.id), ['a1']);
});

test('messages', () => {
  const p = digestParams('2026-12-14', [{ ...c, item: '40' }, { ...c, title: 'A v. B', item: '3' }]);
  assert.equal(p[1], '2');
  assert.match(p[2], /^1\) A v\. B/);
  assert.ok(!/\n/.test(p.join('')));
  const many = Array.from({ length: 80 }, (_, i) => ({ ...c, title: 'Matter number ' + i }));
  assert.match(list(many), /and \d+ more$/);
  const cp = clientParams({ ...c, next: '2027-01-20', log: [{ d: '2026-12-10', note: 'Arguments heard', order: 'Reply in 2 weeks' }] }, 'Adv. R');
  assert.equal(cp.length, 6); assert.match(cp[3], /Reply in 2 weeks/);
});

test('provider response normalisation', () => {
  const n = normalize({ status: 'Disposed', next_hearing_date: '2027-01-05T00:00:00Z', purpose: 'Orders', orders: [{ date: '2026-12-11', url: 'javascript:x' }, { date: 'bad' }] });
  assert.deepEqual(n, { disposed: true, next: '2027-01-05', stage: 'Orders', orders: [{ date: '2026-12-11', url: '', summary: '' }] });
});

test('WhatsApp payload', () => {
  const b = templateBody('919876543210', 'login_code', ['123456']);
  assert.equal(b.template.components[1].parameters[0].text, '123456');
  assert.equal(templateBody('91', 'order_update', ['a', 'b']).template.components.length, 1);
});
