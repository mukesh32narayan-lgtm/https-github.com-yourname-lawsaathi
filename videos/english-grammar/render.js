// Step 2: draw every frame of a lesson in Chromium and encode it with ffmpeg.
// Usage: node render.js <lesson-slug>   (after narrate.py)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const slug = process.argv[2];
const dir = path.join(__dirname, 'build', slug);
const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json')));
// AVATAR=maya-human uses the natural-look Maya; default is the neon AI look.
const avatar = process.env.AVATAR || 'ai-avatar-modern';
let svg = fs.readFileSync(path.join(__dirname, '../../assets', avatar + '.svg'), 'utf8');
if (!svg.includes('id="mo"')) svg = svg.replace('    <!-- earpiece', '    <ellipse id="mo" cx="260" cy="275" rx="14" ry="0" fill="#3d0b1c"/>\n    <!-- earpiece');
const html = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8').replace('__AVATAR__', svg);
fs.writeFileSync(path.join(dir, 'page.html'), html);
const outDir = path.join(__dirname, 'out'); fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, slug + '.mp4');
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3);

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.join(dir, 'page.html'));
  await p.evaluate(() => document.fonts.ready);
  const ff = process.env.PREVIEW ? { stdin: { end() {} }, on: (e, cb) => cb() } : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(tl.fps), '-i', '-',
    '-i', path.join(dir, 'audio.wav'), '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const N = Math.ceil(tl.total * tl.fps);
  const preview = process.env.PREVIEW ? process.env.PREVIEW.split(',').map(x => Math.round(+x * tl.fps)) : null;
  let si = 0;
  for (let f = 0; f < N; f++) {
    if (preview && !preview.includes(f)) continue;
    const T = f / tl.fps;
    while (si < tl.steps.length - 1 && T >= tl.steps[si + 1].start) si++;
    const st = tl.steps[si];
    const first = tl.steps.findIndex(s => s.scene === st.scene) === si;
    const t = Math.max(0, T - st.start);
    const amp = T < st.start ? 0 : (st.amp[Math.floor(t * tl.fps)] || 0);
    const state = { s: tl.scenes[st.scene], r: st.r, t, T, amp, cap: st.cap,
      fade: first ? ease(t / 0.4) : 1, p: Math.min(1, T / tl.total) };
    await p.evaluate(s => window.render(s), state);
    if (preview) { await p.screenshot({ path: path.join(dir, `preview-${f}.png`) }); continue; }
    const buf = await p.screenshot({ type: 'jpeg', quality: 92 });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (f % 500 === 0) console.log(`${slug}: frame ${f}/${N}`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await b.close();
  console.log('wrote', out);
})();
