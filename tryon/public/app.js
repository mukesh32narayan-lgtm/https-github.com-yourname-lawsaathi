import { bodyFromLandmarks, guessBody, clearBackground, measureCloth, fitCloth, onGrid, reshape } from './fit.js';

const $ = id => document.getElementById(id);
const view = $('view'), over = $('handles');
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

const SAMPLE_BODY = { sl: { x: 352, y: 350 }, sr: { x: 560, y: 350 }, hl: { x: 398, y: 650 }, hr: { x: 514, y: 650 }, al: { x: 415, y: 1100 }, ar: { x: 492, y: 1100 } };
const HINTS = {
  view: 'Pick Move to drag the cloth, or Erase to bring hair and arms in front of it.',
  move: 'Drag the cloth to move it. Drag a dot to stretch that part.',
  erase: 'Rub over places where hair, hands or arms should be in front.',
  restore: 'Rub to bring the cloth back.',
};

const s = {
  person: null, body: null, isSample: true,
  clothRaw: null, cloth: null, clothInfo: null,
  pts: null, strokes: [], history: [],
  kind: 'full', tool: 'view', before: false,
  ai: null, showAi: false, busy: false,
};
let layer, mask, renderQueued = false;

/* ---------- Loading pictures ---------- */

async function loadPicture(src, max) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = newCanvas(Math.max(1, Math.round(img.naturalWidth * k)), Math.max(1, Math.round(img.naturalHeight * k)));
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function fromFile(file, max) {
  const url = URL.createObjectURL(file);
  try { return await loadPicture(url, max); }
  catch { throw new Error('That file couldn’t be opened as a picture. Use a JPG, PNG or WebP photo.'); }
  finally { URL.revokeObjectURL(url); }
}

function say(text, bad = false) {
  $('status').textContent = text;
  $('status').classList.toggle('bad', bad);
}

let pose;
async function findBody(canvas) {
  if (!window.Pose) throw new Error('pose library missing');
  if (!pose) {
    pose = new window.Pose({ locateFile: f => new URL(`vendor/pose/${f}`, document.baseURI).href });
    pose.setOptions({ staticImageMode: true, modelComplexity: 0, smoothLandmarks: false, minDetectionConfidence: .5 });
  }
  let found = null;
  pose.onResults(r => { found = r.poseLandmarks; });
  let timer;
  try {
    await Promise.race([pose.send({ image: canvas }), new Promise((_, no) => { timer = setTimeout(no, 45000, new Error('pose timeout')); })]);
  } catch (e) { pose = null; throw e; }
  finally { clearTimeout(timer); }
  return bodyFromLandmarks(found, canvas.width, canvas.height);
}

let personTurn = 0;
async function setPerson(file) {
  const turn = ++personTurn;
  try {
    const pic = await fromFile(file, 1280);
    if (turn !== personTurn) return;
    s.person = pic; s.isSample = false; s.body = guessBody(pic.width, pic.height);
    // A different photo may be a different person, so ask again.
    $('consent').checked = false;
    $('consentRow').hidden = false;
    $('personThumb').src = pic.toDataURL('image/jpeg', .8);
    $('personHint').textContent = 'Tap to change';
    sizeMirror(); refit();
    say('Finding your shoulders and hips…');
    let body = null;
    try { body = await findBody(pic); } catch (e) { console.warn('Body detection unavailable:', e); }
    if (turn !== personTurn) return;
    if (body) { s.body = body; refit(); say('Fitted to you. Adjust it if anything looks off.'); }
    else say('We couldn’t find a body in this photo, so the cloth is in the middle. Use Move to place it, or try a clear, front-facing photo.', true);
  } catch (e) { say(e.message, true); }
}

let clothTurn = 0;
async function setCloth(load, thumb) {
  const turn = ++clothTurn;
  try {
    const pic = await load;
    if (turn !== clothTurn) return;
    s.clothRaw = pic;
    $('clothThumb').src = thumb || pic.toDataURL('image/png');
    const plain = cutCloth();
    refit();
    if (!s.clothInfo) say('We couldn’t separate the cloth from its background. Lower Cut-out, or use a photo on a plain background.', true);
    else if (!plain) say('This background is busy, so the cut-out may be rough. A photo of the cloth on a plain, contrasting background works best.', true);
    else if (!s.isSample) say('Fitted to you. Adjust it if anything looks off.');
  } catch (e) { say(e.message, true); }
}

function cutCloth() {
  const { width: w, height: h } = s.clothRaw;
  const px = s.clothRaw.getContext('2d').getImageData(0, 0, w, h);
  const { plain } = clearBackground(px, +$('cut').value);
  s.clothInfo = measureCloth(px);
  s.cloth = newCanvas(w, h);
  s.cloth.getContext('2d').putImageData(px, 0, 0);
  return plain;
}

/* ---------- Drawing ---------- */

function sizeMirror() {
  const { width: w, height: h } = s.person;
  for (const c of [view, over]) { c.width = w; c.height = h; }
  layer = newCanvas(w, h); mask = newCanvas(w, h);
}

function triangle(g, img, a, b, c, A, B, C) {
  const d = a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y);
  if (!d) return;
  const f = k => [
    (A[k] * (b.y - c.y) + B[k] * (c.y - a.y) + C[k] * (a.y - b.y)) / d,
    (A[k] * (c.x - b.x) + B[k] * (a.x - c.x) + C[k] * (b.x - a.x)) / d,
    (A[k] * (b.x * c.y - c.x * b.y) + B[k] * (c.x * a.y - a.x * c.y) + C[k] * (a.x * b.y - b.x * a.y)) / d,
  ];
  const [xa, xc, xe] = f('x'), [ya, yc, ye] = f('y');
  const mx = (A.x + B.x + C.x) / 3, my = (A.y + B.y + C.y) / 3;
  g.save();
  g.beginPath();
  // Grow each triangle a little so no seams show between them.
  for (const p of [A, B, C]) {
    const l = Math.hypot(p.x - mx, p.y - my) || 1, k = 1 + 1.2 / l;
    g.lineTo(mx + (p.x - mx) * k, my + (p.y - my) * k);
  }
  g.clip();
  g.transform(xa, ya, xc, yc, xe, ye);
  g.drawImage(img, 0, 0);
  g.restore();
}

function drawCloth() {
  const g = layer.getContext('2d');
  g.clearRect(0, 0, layer.width, layer.height);
  if (!s.pts || !s.clothInfo) return;
  const { box } = s.clothInfo, N = 9, src = [], dst = [];
  for (let r = 0; r <= N; r++) for (let c = 0; c <= N; c++) {
    src.push({ x: box.x + box.w * c / N, y: box.y + box.h * r / N });
    dst.push(onGrid(s.pts, c / N, r / N));
  }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const i = r * (N + 1) + c, j = i + N + 1;
    triangle(g, s.cloth, src[i], src[i + 1], src[j], dst[i], dst[i + 1], dst[j]);
    triangle(g, s.cloth, src[i + 1], src[j + 1], src[j], dst[i + 1], dst[j + 1], dst[j]);
  }
  if (s.strokes.length) {
    const m = mask.getContext('2d');
    m.clearRect(0, 0, mask.width, mask.height);
    m.lineCap = m.lineJoin = 'round';
    for (const k of s.strokes) {
      m.globalCompositeOperation = k.erase ? 'source-over' : 'destination-out';
      m.lineWidth = k.size;
      m.beginPath();
      m.moveTo(k.at[0].x, k.at[0].y);
      for (const p of k.at) m.lineTo(p.x, p.y);
      m.stroke();
    }
    g.save(); g.globalCompositeOperation = 'destination-out'; g.drawImage(mask, 0, 0); g.restore();
  }
}

const allowed = () => s.isSample || $('consent').checked;

function render() {
  renderQueued = false;
  if (!s.person) return;
  const g = view.getContext('2d'), ok = allowed(), ai = s.showAi && s.ai && !s.before;
  g.drawImage(s.person, 0, 0);
  if (ok && !s.before) { drawCloth(); g.drawImage(layer, 0, 0); }

  $('aiView').hidden = !ai;
  view.hidden = over.hidden = Boolean(ai);
  $('fit').hidden = Boolean(ai);
  $('cover').hidden = ok && !s.busy;
  $('coverText').textContent = s.busy ? 'Making your picture…' : 'Tick the yellow box to see the cloth on you.';
  $('save').disabled = !ok || s.busy || !s.clothInfo;
  $('makeAi').disabled = s.isSample || !ok || s.busy || !s.clothRaw;
  $('undo').disabled = !s.history.length;
  $('compare').setAttribute('aria-pressed', s.before);
  $('compare').textContent = s.before ? 'Show after' : 'Show before';

  const o = over.getContext('2d');
  o.clearRect(0, 0, over.width, over.height);
  if (s.tool === 'move' && ok && s.pts && !s.before && !ai) {
    const r = handleSize() * .42;
    for (const p of s.pts) {
      o.beginPath(); o.arc(p.x, p.y, r, 0, 7);
      o.fillStyle = '#ffc83d'; o.fill();
      o.lineWidth = r * .35; o.strokeStyle = '#2b0a17'; o.stroke();
    }
  }
}
function draw() { if (!renderQueued) { renderQueued = true; requestAnimationFrame(render); } }

/* ---------- Fitting ---------- */

const SLIDERS = { sx: 100, sy: 100, turn: 0 };
let slid = { ...SLIDERS };
function showSliders() { for (const k in SLIDERS) $(k).value = slid[k]; }

function dropAi() { s.ai = null; s.showAi = false; $('which').hidden = true; }

function refit() {
  dropAi();
  s.strokes = []; s.history = []; slid = { ...SLIDERS }; showSliders();
  s.pts = s.body && s.clothInfo ? fitCloth(s.kind, s.body, s.clothInfo) : null;
  draw();
}

function remember() {
  s.history.push({ pts: s.pts, strokes: s.strokes, slid: { ...slid } });
  if (s.history.length > 60) s.history.shift();
}

let sliding = false;
for (const id of Object.keys(SLIDERS)) {
  $(id).addEventListener('input', e => {
    if (!s.pts) return;
    if (!sliding) { remember(); sliding = true; }
    const v = +e.target.value;
    s.pts = reshape(s.pts, id === 'turn' ? { turn: (v - slid.turn) * Math.PI / 180 } : { [id]: v / slid[id] });
    slid[id] = v;
    draw();
  });
  $(id).addEventListener('change', () => { sliding = false; });
}
$('cut').addEventListener('change', () => {
  if (!s.clothRaw) return;
  const had = s.clothInfo;
  cutCloth();
  if (!s.clothInfo) say('That removed the whole cloth. Lower Cut-out.', true);
  else if (!had) { refit(); say('Fitted. Adjust it if anything looks off.'); }
  else say('Cut-out updated.');
  draw();
});
$('undo').addEventListener('click', () => {
  const h = s.history.pop();
  if (h) { s.pts = h.pts; s.strokes = h.strokes; slid = h.slid; showSliders(); draw(); }
});
$('reset').addEventListener('click', refit);

/* ---------- Touch, mouse and keys on the mirror ---------- */

const pxPerCss = () => over.width / (over.getBoundingClientRect().width || 1);
const handleSize = () => 26 * pxPerCss();
const toCanvas = e => {
  const r = over.getBoundingClientRect();
  return { x: (e.clientX - r.left) * over.width / r.width, y: (e.clientY - r.top) * over.height / r.height };
};
let drag = null;

over.addEventListener('pointerdown', e => {
  if (s.tool === 'view' || !s.pts || !allowed() || s.before || drag) return;
  const p = toCanvas(e);
  over.setPointerCapture(e.pointerId);
  remember();
  if (s.tool === 'move') {
    let i = -1, best = handleSize();
    s.pts.forEach((q, n) => { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < best) { best = d; i = n; } });
    // The middle dot moves everything, as does the cloth itself.
    drag = { id: e.pointerId, from: p, pts: s.pts, i: i === 4 ? -1 : i };
  } else {
    drag = { id: e.pointerId, stroke: { erase: s.tool === 'erase', size: over.width * $('brush').value / 100, at: [p] } };
    s.strokes = [...s.strokes, drag.stroke];
  }
  draw();
});
over.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  const p = toCanvas(e);
  if (drag.stroke) drag.stroke.at.push(p);
  else {
    const dx = p.x - drag.from.x, dy = p.y - drag.from.y;
    s.pts = drag.pts.map((q, n) => drag.i < 0 || n === drag.i ? { x: q.x + dx, y: q.y + dy } : q);
  }
  draw();
});
for (const t of ['pointerup', 'pointercancel']) over.addEventListener(t, e => { if (drag?.id === e.pointerId) drag = null; });

over.addEventListener('keydown', e => {
  if (s.tool !== 'move' || !s.pts) return;
  const step = over.width / 150;
  const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  const k = { '+': 1.03, '=': 1.03, '-': 1 / 1.03 }[e.key];
  if (!by && !k) return;
  e.preventDefault();
  remember();
  s.pts = by ? s.pts.map(p => ({ x: p.x + by[0], y: p.y + by[1] })) : reshape(s.pts, { sx: k, sy: k });
  draw();
});

/* ---------- Controls ---------- */

function setTool(t) {
  s.tool = t;
  $('toolHint').textContent = HINTS[t];
  $('brushRow').hidden = t !== 'erase' && t !== 'restore';
  over.className = t === 'view' ? '' : t === 'move' ? 'on move' : 'on';
  draw();
}
document.querySelectorAll('[name=tool]').forEach(i => i.addEventListener('change', () => setTool(i.value)));
document.querySelectorAll('[name=kind]').forEach(i => i.addEventListener('change', () => { s.kind = i.value; refit(); }));
document.querySelectorAll('[name=which]').forEach(i => i.addEventListener('change', () => { s.showAi = i.value === 'ai'; draw(); }));
$('consent').addEventListener('change', draw);
$('compare').addEventListener('click', () => { s.before = !s.before; draw(); });

function markSample(name) {
  document.querySelectorAll('[data-sample]').forEach(b => b.setAttribute('aria-pressed', b.dataset.sample === name));
}
function pickCloth(file) {
  markSample(null);
  $('clothHint').textContent = 'Tap to change';
  return setCloth(fromFile(file, 1000));
}
function pickSample(b) {
  s.kind = b.dataset.kind;
  document.querySelector(`[name=kind][value=${s.kind}]`).checked = true;
  markSample(b.dataset.sample);
  $('clothHint').textContent = 'Example shown. Tap to add yours';
  const src = `samples/${b.dataset.sample}.svg`;
  return setCloth(loadPicture(src, 1000), src);
}
document.querySelectorAll('[data-sample]').forEach(b => b.addEventListener('click', () => pickSample(b)));

for (const [tile, input, use] of [['personTile', 'person', setPerson], ['clothTile', 'cloth', pickCloth]]) {
  $(input).addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) use(f); });
  const t = $(tile);
  t.addEventListener('dragover', e => { e.preventDefault(); t.classList.add('over'); });
  t.addEventListener('dragleave', () => t.classList.remove('over'));
  t.addEventListener('drop', e => {
    e.preventDefault(); t.classList.remove('over');
    const f = e.dataTransfer.files[0]; if (f) use(f);
  });
}

/* ---------- Saving ---------- */

$('save').addEventListener('click', async () => {
  let blob;
  if (s.showAi && s.ai && !s.before) blob = await (await fetch(s.ai)).blob();
  else { render(); blob = await new Promise(r => view.toBlob(r, 'image/jpeg', .92)); }
  const filename = 'try-it-on.jpg';
  if (window.claude?.use) { // running as a page on claude.ai, where plain downloads are blocked
    try {
      const d = await window.claude.use('downloads');
      if (!d) throw new Error('unavailable');
      await d.save({ filename, data: blob });
    } catch { say('The picture wasn’t saved. You can take a screenshot instead.', true); }
    return;
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
});

/* ---------- Realistic photo (needs the server) ---------- */

function asJpeg(canvas) {
  const c = newCanvas(canvas.width, canvas.height), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(canvas, 0, 0);
  return c.toDataURL('image/jpeg', .92);
}
async function api(path, init) {
  let res;
  try { res = await fetch(path, init); } catch { throw new Error('No connection. Check your internet and try again.'); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Something went wrong. Try again.');
  return body;
}
$('makeAi').addEventListener('click', async () => {
  const { person, clothRaw, kind } = s;
  s.busy = true; s.before = false; draw(); say('Making your picture. This takes about 10 seconds.');
  try {
    const { id } = await api('/api/tryon', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ person: asJpeg(person), cloth: asJpeg(clothRaw), kind, consent: $('consent').checked }),
    });
    const end = Date.now() + 120000;
    for (;;) {
      await new Promise(r => setTimeout(r, 1500));
      const r = await api(`/api/tryon/${id}`);
      if (r.status === 'failed') throw new Error(r.error);
      if (r.status === 'done') {
        // The photo, cloth or type may have changed while waiting.
        if (person !== s.person || clothRaw !== s.clothRaw || kind !== s.kind) { say('You changed something while the picture was being made. Make it again to see the new look.'); break; }
        s.ai = r.image; s.showAi = true;
        $('aiView').src = r.image; $('which').hidden = false; $('whichAi').checked = true;
        say('Made with AI. Real fit, colour and fabric can differ.');
        break;
      }
      if (Date.now() > end) throw new Error('This is taking too long. Try again in a moment.');
    }
  } catch (e) { say(e.message, true); }
  s.busy = false; draw();
});
fetch('/api/config').then(r => r.ok ? r.json() : null).then(c => { $('aiBox').hidden = !c?.ai; }).catch(() => {});

/* ---------- Start with the example ---------- */

setTool('view');
loadPicture('samples/person.svg', 1200).then(async p => {
  if (s.person) return;
  s.person = p; s.body = SAMPLE_BODY; sizeMirror();
  if (!s.clothRaw) await pickSample(document.querySelector('[data-sample]')); else refit();
});
