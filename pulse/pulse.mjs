// Heart rate from face colour (remote photoplethysmography).
// Method: POS, Wang et al. 2017, "Algorithmic Principles of Remote PPG".
// Input samples: {t: milliseconds, r, g, b} = mean skin colour of one video frame.

export const FS = 30;          // resampled rate, Hz
export const MIN_BPM = 42, MAX_BPM = 180;

const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };

// Camera frames arrive unevenly: put them on an even time grid.
export function resample(samples, fs = FS) {
  const out = { r: [], g: [], b: [] };
  if (samples.length < 2) return out;
  const t0 = samples[0].t, n = Math.floor((samples.at(-1).t - t0) / 1000 * fs) + 1;
  for (let i = 0, j = 0; i < n; i++) {
    const t = t0 + i * 1000 / fs;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j], b = samples[j + 1];
    const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
    for (const c of ['r', 'g', 'b']) out[c].push(a[c] + k * (b[c] - a[c]));
  }
  return out;
}

// Combine the three colours so that brightness changes cancel and the pulse stays.
export function pos({ r, g, b }, fs = FS) {
  const n = r.length, w = Math.round(1.6 * fs), h = new Array(n).fill(0);
  for (let s = 0; s + w <= n; s++) {
    const [R, G, B] = [r, g, b].map(c => {
      const x = c.slice(s, s + w), m = mean(x) || 1;
      return x.map(v => v / m);
    });
    const x = G.map((v, i) => v - B[i]);
    const y = G.map((v, i) => v + B[i] - 2 * R[i]);
    const a = std(x) / (std(y) || 1e-9);
    const p = x.map((v, i) => v + a * y[i]), m = mean(p);
    for (let i = 0; i < w; i++) h[s + i] += p[i] - m;
  }
  return h;
}

// Strongest frequency in the heart-rate band, and the share of band power
// that sits at that frequency and its first harmonic (0 to 1).
export function peak(signal, fs = FS) {
  const n = signal.length, m = mean(signal);
  const x = signal.map((v, i) => (v - m) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))));
  const bpm = [], pow = [];
  for (let f = MIN_BPM; f <= MAX_BPM; f++) {
    const w = 2 * Math.PI * f / 60 / fs;
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { re += x[i] * Math.cos(w * i); im += x[i] * Math.sin(w * i); }
    bpm.push(f); pow.push(re * re + im * im);
  }
  const total = pow.reduce((s, v) => s + v, 0);
  if (!(total > 0)) return { bpm: 0, quality: 0 };
  const k = pow.indexOf(Math.max(...pow));
  let d = 0;
  if (k > 0 && k < pow.length - 1) {
    const [a, b, c] = [pow[k - 1], pow[k], pow[k + 1]], q = a - 2 * b + c;
    if (q) d = 0.5 * (a - c) / q;
  }
  const near = pow.reduce((s, v, i) =>
    s + (Math.abs(bpm[i] - bpm[k]) <= 6 || Math.abs(bpm[i] - 2 * bpm[k]) <= 6 ? v : 0), 0);
  return { bpm: bpm[k] + d, quality: near / total };
}

// Final answer. Returns ok:false rather than a guess when the pulse is not clear:
// the whole recording must have one dominant rhythm, and separate thirds must agree.
export function analyse(samples, { minSeconds = 24, minFps = 12 } = {}) {
  const secs = samples.length > 1 ? (samples.at(-1).t - samples[0].t) / 1000 : 0;
  if (secs < minSeconds) return { ok: false, reason: 'short' };
  const fps = (samples.length - 1) / secs;
  if (fps < minFps) return { ok: false, reason: 'fps', fps };
  const s = pos(resample(samples)), all = peak(s), third = Math.floor(s.length / 3);
  const parts = [0, 1, 2].map(i => peak(s.slice(i * third, (i + 1) * third)).bpm);
  const agree = parts.filter(p => Math.abs(p - all.bpm) <= 8).length;
  const ok = all.quality >= 0.4 && agree === 3;
  return { ok, reason: ok ? null : 'unclear', bpm: Math.round(all.bpm), quality: all.quality, parts, fps };
}
