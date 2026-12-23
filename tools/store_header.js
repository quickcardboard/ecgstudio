// The App Store product page header (5244×2950; App Store Connect also takes 3840×1646): the app's heart mid-beat (the
// activation waves in colour), an ECG trace through it, "ECG Studio" and who it is for. The key elements stay in the middle
// third, which every crop keeps. The heart is rendered by the app (index.html, the phone's view, on a hand-driven clock,
// on a transparent background, 8 ms a frame through one beat; the frame with the wave half way is kept), then composed by Chromium.
// Not part of the build.
//   node tools/store_header.js <outdir> [--skip-heart] [subline]
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || 'header');
const SKIP = process.argv.includes('--skip-heart');
const SUB = process.argv.slice(3).find((a) => !a.startsWith('--')) || 'ECG training for med students, nurses and paramedics';
const FONTS = path.join(root, 'app', 'node_modules', '@fontsource');
const font = (dir, file) => 'file://' + path.join(FONTS, dir, 'files', file);
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function renderHeart(browser) {
  const tmp = path.join(root, '.header-index.html');
  let h = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  h = h.split('Math.min(1.5, window.devicePixelRatio').join('Math.min(6, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(6, window.devicePixelRatio');
  // (the 3D view on a transparent background, so the heart is cut out exactly)
  const must = (a, b) => { if (!h.includes(a)) throw new Error('not found: ' + a); h = h.split(a).join(b); };
  must('{ canvas, antialias: true }', '{ canvas, antialias: true, alpha: true }'); must('setClearColor(hex, 1)', 'setClearColor(hex, 0)'); must('setClearColor(0x13202b, 1)', 'setClearColor(0x13202b, 0)');
  fs.writeFileSync(tmp, h);
  try {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 6, isMobile: true, hasTouch: true });
    await ctx.addInitScript(() => localStorage.setItem('ecgstudio.tour', '1'));
    const p = await ctx.newPage();
    await p.goto('file://' + tmp + '?noworker');
    await p.waitForFunction(() => window.ECGStudioApp && window.ECGStudioApp.sim, null, { timeout: 180000 });
    await p.waitForTimeout(2000);
    await p.addStyleTag({ content: 'body *:not(:has(#c3d)):not(#c3d) { visibility: hidden !important; } html, body, body *:has(#c3d) { background: transparent !important; border-color: transparent !important; box-shadow: none !important; }' });
    await p.evaluate(() => {
      let q = []; window.__t = performance.now(); performance.now = () => window.__t;
      window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
      window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
    });
    await p.waitForTimeout(100);
    for (let i = 0; i < 300; i++) await p.evaluate(() => window.__step(30));
    const r = await p.evaluate(() => { const b = document.getElementById('pane3d').getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; });
    const cdp = await ctx.newCDPSession(p), dir = path.join(out, 'frames'); fs.mkdirSync(dir, { recursive: true });
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    for (let i = 0; i < 105; i++) {   // (one beat at 72/min, 8 ms a frame)
      await p.evaluate(() => window.__step(8)); if (i < 48 || i > 72) continue;   // (the ventricles' activation)
      const s = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 6 } });
      fs.writeFileSync(path.join(dir, `f${String(i).padStart(3, '0')}.png`), Buffer.from(s.data, 'base64'));
    }
    await ctx.close();
    // the wave about half way over the ventricles: the frame with the most blue and pink together, cropped to the heart
    const best = execFileSync('python3', ['-I', '-c', `
import sys, glob
from PIL import Image
best = (-1, None)
for f in sorted(glob.glob(sys.argv[1] + '/f*.png')):
    d = Image.open(f).convert('RGBA').resize((200, 236)).tobytes()
    px = [d[i:i+4] for i in range(0, len(d), 4)]
    blue = sum(1 for r, g, b, a in px if a > 128 and b > r + 60 and b > g + 30)
    pink = sum(1 for r, g, b, a in px if a > 128 and r > 170 and r > g + 25 and b > 110)
    best = max(best, (min(blue, pink), f))
im = Image.open(best[1]).convert('RGBA'); im.crop(im.getchannel('A').point(lambda v: 255 if v > 20 else 0).getbbox()).save(best[1] + '.crop.png')
print(best[1] + '.crop.png')`, dir]).toString().trim();
    fs.copyFileSync(best, path.join(out, 'heart.png'));
    console.log('heart frame:', path.basename(best));
  } finally { fs.rmSync(tmp, { force: true }); }
}

// the backgrounds: [page, trace, "ECG", "Studio", subline, shade behind the title, grid]
const LOOKS = {
  paper: { bg: 'radial-gradient(ellipse 60% 80% at 50% 38%, #ffffff 0%, #ffe9ee 45%, #ffc4d0 100%)', trace: '#16202a', a: '#16202a', b: '#e0325a', sub: '#2b3844', shade: '#fff4f6', grid: '#ee7f98' },
  coral: { bg: 'radial-gradient(ellipse 55% 75% at 50% 36%, #ffd0a8 0%, transparent 70%), linear-gradient(115deg, #ff8a4c 0%, #f43f6e 48%, #7a2be0 100%)', trace: '#ffffff', a: '#ffffff', b: '#ffffff', sub: '#ffffff', shade: '#a81f5e', grid: '#ffffff' },
  blue: { bg: 'radial-gradient(ellipse 55% 75% at 50% 36%, #a9f0ff 0%, transparent 70%), linear-gradient(115deg, #06b6d4 0%, #2563eb 50%, #6d28d9 100%)', trace: '#ffffff', a: '#ffffff', b: '#ffd84d', sub: '#ffffff', shade: '#1e3fae', grid: '#ffffff' },
};
function html(W, H, look) {
  const L = LOOKS[look], g = H / 60;   // (a small square of ECG paper)
  const heart = 'file://' + path.join(out, 'heart.png');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Cond; font-weight: 700; src: url(${font('ibm-plex-sans-condensed', 'ibm-plex-sans-condensed-latin-700-normal.woff2')}); }
@font-face { font-family: Sans; font-weight: 500; src: url(${font('ibm-plex-sans', 'ibm-plex-sans-latin-500-normal.woff2')}); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
body { position: relative; background: ${L.bg}; font-family: Sans; color: #fff; }
.heart { position: absolute; left: 50%; top: ${H * 0.035}px; height: ${H * 0.61}px; transform: translateX(-50%); filter: drop-shadow(0 ${H * 0.02}px ${H * 0.05}px #0007); }
.shade { position: absolute; left: 50%; top: ${H * 0.68}px; width: ${H * 1.3}px; height: ${H * 0.36}px; transform: translate(-50%, -50%); background: radial-gradient(ellipse closest-side, ${L.shade}${look === 'paper' ? 'f0' : 'b0'}, transparent); }
.grid { position: absolute; inset: 0; opacity: ${look === 'paper' ? 0.55 : 0.16}; background-image: linear-gradient(${L.grid} 2px, transparent 2px), linear-gradient(90deg, ${L.grid} 2px, transparent 2px), linear-gradient(${L.grid}66 1px, transparent 1px), linear-gradient(90deg, ${L.grid}66 1px, transparent 1px);
  background-size: ${g * 5}px ${g * 5}px, ${g * 5}px ${g * 5}px, ${g}px ${g}px, ${g}px ${g}px; background-position: center; }
svg.trace { position: absolute; left: 0; top: ${H * 0.555}px; width: ${W}px; height: ${H * 0.2}px; }
.title { position: absolute; left: 0; right: 0; top: ${H * 0.62}px; text-align: center; }
h1 { margin: 0; font: 700 ${H * 0.17}px/1 Cond; letter-spacing: 0.005em; color: ${L.a}; }
h1 span { color: ${L.b}; }
p { margin: ${H * 0.022}px 0 0; font: 500 ${H * 0.042}px/1.2 Sans; color: ${L.sub}; }
</style></head><body>
<div class="grid"></div>
<div class="shade"></div>
<img class="heart" src="${heart}">
<svg class="trace" viewBox="0 0 1000 100" preserveAspectRatio="none"><path d="${trace()}" fill="none" stroke="${L.trace}" stroke-width="${(H * 0.0062).toFixed(1)}" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>
<div class="title"><h1>ECG <span>Studio</span></h1><p>${SUB}</p></div>
</body></html>`;
}
// an ECG trace in from both edges, stopping short of the title
function trace() {
  const beat = (x) => `L${x} 60 q5 -9 10 0 L${x + 14} 60 l2 5 4 -52 4 60 3 -13 L${x + 36} 60 q8 -17 17 0`;
  return ['M0 60 ' + [15, 100, 185].map(beat).join(' ') + ' L262 60', 'M738 60 ' + [752, 837, 922].map(beat).join(' ') + ' L1000 60'].join(' ');
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ARGS });
  try {
    if (!SKIP) await renderHeart(browser);
    for (const look of Object.keys(LOOKS)) for (const [W, H] of [[5244, 2950], [3840, 1646]]) {
      const ctx = await browser.newContext({ viewport: { width: W / 2, height: H / 2 }, deviceScaleFactor: 2 }), p = await ctx.newPage();
      const f = path.join(out, '.header.html'); fs.writeFileSync(f, html(W / 2, H / 2, look));
      await p.goto('file://' + f); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(out, `ecgstudio-header-${look}-${W}x${H}.png`) }); fs.rmSync(f); await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(fs.readdirSync(out).filter((f) => f.startsWith('ecgstudio-header')).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
