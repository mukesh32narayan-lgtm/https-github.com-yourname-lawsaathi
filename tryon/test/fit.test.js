import test from 'node:test';
import assert from 'node:assert/strict';
import { clearBackground, measureCloth, fitCloth, guessBody, onGrid, reshape, bodyFromLandmarks } from '../public/fit.js';

// A red T-shirt shape on a slightly noisy white background.
function shirt() {
  const w = 200, h = 200, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const body = x >= 60 && x < 140 && y >= 30 && y < 180, sleeves = x >= 20 && x < 180 && y >= 30 && y < 70;
    data.set(body || sleeves ? [200, 30, 30, 255] : [250 - (x + y) % 6, 250, 250, 255], (y * w + x) * 4);
  }
  return { data, width: w, height: h };
}

test('plain background is cleared and the cloth measured without its sleeves', () => {
  const img = shirt();
  assert.equal(clearBackground(img, 38).plain, true);
  assert.equal(img.data[3], 0);
  const m = measureCloth(img);
  assert.deepEqual(m.box, { x: 20, y: 30, w: 160, h: 150 });
  assert.equal(m.chest, 80);
});

test('an empty picture gives no cloth', () => {
  assert.equal(measureCloth({ data: new Uint8ClampedArray(400), width: 10, height: 10 }), null);
});

test('a top starts above the shoulders and covers the hips; trousers reach the ankles', () => {
  const body = guessBody(1000, 1500), img = shirt();
  clearBackground(img, 38);
  const top = fitCloth('top', body, measureCloth(img));
  assert.ok(top[1].y < body.sl.y && top[7].y > body.hl.y);
  assert.ok(Math.abs(top[4].x - 500) < 1);
  const legs = fitCloth('bottom', body, { box: { x: 0, y: 0, w: 100, h: 200 }, chest: 100, waist: 90 });
  assert.ok(Math.abs(legs[7].y - body.al.y) < 1 && legs[1].y < body.hl.y);
  assert.ok(legs[0].x < legs[2].x, 'not mirrored');
});

test('grid passes through its control points and reshape can be reversed', () => {
  const pts = fitCloth('top', guessBody(600, 900), { box: { x: 0, y: 0, w: 100, h: 100 }, chest: 60, waist: 60 });
  const p = onGrid(pts, .5, 1);
  assert.ok(Math.hypot(p.x - pts[7].x, p.y - pts[7].y) < 1e-6);
  const back = reshape(reshape(reshape(pts, { sx: 1.5 }), { turn: .4 }), { sx: 1 / 1.5, turn: -.4 });
  back.forEach((q, i) => assert.ok(Math.hypot(q.x - pts[i].x, q.y - pts[i].y) < 1e-6));
});

test('unseen shoulders count as no body', () => {
  const lm = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: .9 }));
  assert.ok(bodyFromLandmarks(lm, 10, 10));
  lm[11].visibility = .1;
  assert.equal(bodyFromLandmarks(lm, 10, 10), null);
  assert.equal(bodyFromLandmarks(undefined, 10, 10), null);
});
