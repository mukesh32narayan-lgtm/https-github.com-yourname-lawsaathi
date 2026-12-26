// Run: node --test pulse/pulse.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from './pulse.mjs';

let seed = 1;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());

// Simulated mean face colour: pulse strongest in green, plus slow lighting drift and noise.
function face({ bpm, amp = 0.004, noise = 0.0015, secs = 30, fps = 30, skin = [170, 120, 95] }) {
  const out = [];
  for (let i = 0; i < secs * fps; i++) {
    const t = i / fps + (rnd() - .5) * .3 / fps;
    const p = bpm ? amp * Math.sin(2 * Math.PI * bpm / 60 * t) : 0;
    const light = 1 + .04 * Math.sin(2 * Math.PI * .1 * t) + .004 * gauss();
    const [r, g, b] = skin.map((c, k) => c * light * (1 + p * [.4, 1, .6][k] + noise * gauss()));
    out.push({ t: t * 1000, r, g, b });
  }
  return out;
}

for (const bpm of [48, 62, 75, 98, 130, 165])
  test(`finds ${bpm} bpm`, () => {
    const a = analyse(face({ bpm }));
    assert.ok(a.ok, JSON.stringify(a));
    assert.ok(Math.abs(a.bpm - bpm) <= 2, `got ${a.bpm}`);
  });

test('works on dark skin values and a 15 fps camera', () => {
  const a = analyse(face({ bpm: 72, fps: 15, skin: [80, 52, 40] }));
  assert.ok(a.ok && Math.abs(a.bpm - 72) <= 2, JSON.stringify(a));
});

test('gives no number when there is no pulse', () => {
  let wrong = 0;
  for (let i = 0; i < 200; i++) wrong += analyse(face({ bpm: 0 })).ok;
  assert.ok(wrong <= 2, `${wrong} of 200 noise recordings gave a reading`);
});

test('refuses short and slow recordings', () => {
  assert.equal(analyse(face({ bpm: 70, secs: 10 })).reason, 'short');
  assert.equal(analyse(face({ bpm: 70, fps: 8 })).reason, 'fps');
  assert.equal(analyse([]).ok, false);
});
