// Pure geometry and image helpers for the quick preview. No DOM, so they run in tests.

export const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Where a body usually is in a standing photo, used when no pose is found.
export function guessBody(w, h) {
  const at = (x, y) => ({ x: w * x, y: h * y });
  return { sl: at(.36, .33), sr: at(.64, .33), hl: at(.41, .62), hr: at(.59, .62), al: at(.42, .94), ar: at(.58, .94) };
}

// MediaPipe landmarks (0..1) to pixel positions, ordered by image side, not body side.
export function bodyFromLandmarks(lm, w, h) {
  if (!lm || (lm[11].visibility ?? 1) < .5 || (lm[12].visibility ?? 1) < .5) return null;
  const pair = (i, j) => [lm[i], lm[j]].map(p => ({ x: p.x * w, y: p.y * h })).sort((a, b) => a.x - b.x);
  const [sl, sr] = pair(11, 12), [hl, hr] = pair(23, 24), [al, ar] = pair(27, 28);
  return { sl, sr, hl, hr, al, ar };
}

// Clear the plain background around a cloth, starting from the picture's edges.
// Returns whether the edge colour was even enough to trust the result.
export function clearBackground({ data, width: w, height: h }, tolerance) {
  const edge = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  if (edge.filter(i => data[i * 4 + 3] < 20).length > edge.length * .3) return { plain: true };
  const median = c => edge.map(i => data[i * 4 + c]).sort((a, b) => a - b)[edge.length >> 1];
  const bg = [median(0), median(1), median(2)];
  const off = i => Math.hypot(data[i * 4] - bg[0], data[i * 4 + 1] - bg[1], data[i * 4 + 2] - bg[2]);
  const plain = edge.filter(i => off(i) < 45).length > edge.length * .7;
  if (!tolerance) return { plain };

  const gone = new Uint8Array(w * h), stack = [];
  const visit = i => { if (!gone[i] && off(i) <= tolerance) { gone[i] = 1; stack.push(i); } };
  edge.forEach(visit);
  while (stack.length) {
    const i = stack.pop(), x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  for (let i = 0; i < w * h; i++) {
    if (gone[i]) { data[i * 4 + 3] = 0; continue; }
    const x = i % w;
    const near = (x ? gone[i - 1] : 0) + (x < w - 1 ? gone[i + 1] : 0) + (i >= w ? gone[i - w] : 0) + (i < w * (h - 1) ? gone[i + w] : 0);
    if (near) data[i * 4 + 3] *= 1 - near * .22;
  }
  return { plain };
}

// Bounding box of the cloth, plus the width of its body (sleeves left out where there is a gap).
export function measureCloth({ data, width: w, height: h }) {
  const solid = (x, y) => data[(y * w + x) * 4 + 3] > 100;
  // Ignore rows and columns holding only a few stray specks.
  const cols = new Uint32Array(w), rows = new Uint32Array(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) { cols[x]++; rows[y]++; }
  const minC = h * .01, minR = w * .01;
  const x0 = cols.findIndex(n => n > minC), x1 = cols.findLastIndex(n => n > minC);
  const y0 = rows.findIndex(n => n > minR), y1 = rows.findLastIndex(n => n > minR);
  if (x0 < 0 || y0 < 0 || x1 - x0 < w * .05 || y1 - y0 < h * .05) return null;
  const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const cx = Math.round(x0 + box.w / 2);
  const run = v => {
    const y = Math.min(h - 1, Math.round(y0 + box.h * v));
    if (!solid(cx, y)) return null;
    let a = cx, b = cx;
    while (a > x0 && solid(a - 1, y)) a--;
    while (b < x1 && solid(b + 1, y)) b++;
    return b - a + 1;
  };
  const narrowest = (from, to) => {
    let best = box.w;
    for (let v = from; v <= to; v += .03) best = Math.min(best, run(v) || box.w);
    return best;
  };
  return { box, chest: Math.max(box.w * .3, narrowest(.35, .85)), waist: Math.max(box.w * .3, run(.04) || box.w) };
}

// Nine control points (3 rows of 3) placing the cloth's box on the body.
export function fitCloth(kind, body, cloth) {
  const { box } = cloth;
  const S = mid(body.sl, body.sr), H = mid(body.hl, body.hr), A = mid(body.al, body.ar);
  const torso = Math.max(1, dist(S, H));
  const shoulders = Math.max(dist(body.sl, body.sr), torso * .5);
  const from = kind === 'bottom' ? H : S, to = kind === 'bottom' ? A : H;
  const len = Math.max(1, dist(from, to));
  const down = { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
  const side = kind === 'bottom' ? { x: down.y, y: -down.x } : (() => {
    const d = Math.max(1, dist(body.sl, body.sr));
    return { x: (body.sr.x - body.sl.x) / d, y: (body.sr.y - body.sl.y) / d };
  })();

  let width, height, rise;
  if (kind === 'bottom') {
    const scale = Math.max(dist(body.hl, body.hr) * 1.75, shoulders * .85) / cloth.waist;
    rise = torso * .22;
    width = box.w * scale;
    // Trousers and long skirts reach the ankle; shorts keep their own length.
    height = box.h / box.w > 1.35 ? len + rise : box.h * scale;
  } else {
    const scale = shoulders * 1.32 / cloth.chest;
    rise = shoulders * .2;
    width = box.w * scale;
    height = Math.max(box.h * scale, torso * (kind === 'full' ? 1.6 : 1.05) + rise);
    if (kind === 'top') height = Math.min(height, torso * 1.75 + rise);
    if (kind === 'full') height = Math.min(height, dist(S, A) + rise);
  }
  const pts = [];
  for (const v of [0, .5, 1]) for (const u of [-.5, 0, .5]) {
    const along = v * height - rise;
    pts.push({ x: from.x + side.x * u * width + down.x * along, y: from.y + side.y * u * width + down.y * along });
  }
  return pts;
}

// Smooth position on the 3x3 control grid.
export function onGrid(pts, u, v) {
  const q = t => [2 * (t - .5) * (t - 1), 4 * t * (1 - t), 2 * t * (t - .5)];
  const a = q(u), b = q(v), out = { x: 0, y: 0 };
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    out.x += pts[r * 3 + c].x * a[c] * b[r];
    out.y += pts[r * 3 + c].y * a[c] * b[r];
  }
  return out;
}

// Scale across and along the cloth's own tilt, and turn it, about its centre.
export function reshape(pts, { sx = 1, sy = 1, turn = 0 }) {
  const c = pts[4], ax = Math.atan2(pts[5].y - pts[3].y, pts[5].x - pts[3].x);
  const cos = Math.cos(-ax), sin = Math.sin(-ax), co = Math.cos(ax + turn), si = Math.sin(ax + turn);
  return pts.map(p => {
    const dx = p.x - c.x, dy = p.y - c.y;
    const x = (dx * cos - dy * sin) * sx, y = (dx * sin + dy * cos) * sy;
    return { x: c.x + x * co - y * si, y: c.y + x * si + y * co };
  });
}
