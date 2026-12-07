// Renders the channel artwork from assets/maya-human.svg.  Usage: node build.js
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const svg = fs.readFileSync(path.join(__dirname, '../assets/maya-human.svg'), 'utf8');
const font = `font-family:'Inter Display',Inter,sans-serif;`;
const pages = {
  'banner.png': [2560, 1440, `
  <div style="position:absolute;inset:0;background:radial-gradient(circle at 30% 40%,#fff6ea 0,#f6e2cf 45%,#e8c7ac 100%)"></div>
  <div style="position:absolute;inset:0;opacity:.35;background-image:radial-gradient(#c9a27e 2px,transparent 2px);background-size:46px 46px"></div>
  <div style="position:absolute;left:0;right:0;top:509px;height:423px;display:flex;align-items:center;justify-content:center;gap:56px">
    <div style="width:380px;height:380px;flex:none;filter:drop-shadow(0 18px 30px rgba(90,50,30,.25))">${svg}</div>
    <div style="${font}color:#3a2219">
      <div style="font-size:30px;font-weight:700;letter-spacing:.2em;color:#2f7f7a;text-transform:uppercase">English made easy</div>
      <div style="font-size:112px;font-weight:800;line-height:1;margin-top:10px">Learn English<br><span style="color:#2f7f7a">with Maya</span></div>
      <div style="font-size:34px;margin-top:22px;color:#6b4330">Grammar · Speaking · Vocabulary &nbsp;|&nbsp; short lessons with quizzes</div>
    </div>
  </div>`],
  'profile-picture.png': [800, 800, `<div style="width:800px;height:800px">${svg}</div>`],
  'watermark.png': [150, 150, `<div style="width:150px;height:150px">${svg}</div>`],
};
(async () => {
  const b = await chromium.launch();
  for (const [name, [w, h, body]] of Object.entries(pages)) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(`<html><body style="margin:0;width:${w}px;height:${h}px;position:relative;overflow:hidden">${body}</body></html>`);
    await p.screenshot({ path: path.join(__dirname, name), omitBackground: name !== 'banner.png' });
    await p.close();
  }
  await b.close();
})();
