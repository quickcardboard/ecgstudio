// The App Store app preview (iPhone 6.3"/6.9": 886×1920, 30 fps, H.264, a silent stereo AAC track; 15–30 s): footage of
// the app itself, full screen (Apple: previews show the app; text overlays are allowed), with a caption over each shot.
// Shots: the beating heart, an LAD occlusion forming a STEMI (V1–V3), AF shocked back to sinus, a Training ECG answered
// and graded, the Device clinic's programmer, the course. The simulator pages run on a hand-driven clock (one frame per
// capture, as tools/promo_clips.js), so they are smooth and in real time however slowly this machine renders.
// Not part of the build. About 15 minutes.
//   node tools/promo_preview.js <outdir> [shot,shot]   (all by default; the shots' parts are kept in <outdir>/parts)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || 'preview'), parts = path.join(out, 'parts');
const FPS = 30, VW = 393, VH = 852, W = 886, H = 1920, SCALE = W / VW;   // (CSS px of an iPhone 16; frames scaled to 886×1920)
const FONTS = path.join(root, 'app', 'node_modules', '@fontsource');
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

// [name, seconds, caption (the *words* coloured), colour, top px (default 120; lower where the top is the ECG)]
const SHOTS = [
  ['heart', 4.5, 'A 3D heart that writes its own *12-lead ECG*', '#ef5b7a'],
  ['stemi', 6, 'Block an artery, watch the *STEMI* form', '#ef5b7a'],
  ['af', 5, 'Shock *atrial fibrillation* back to sinus', '#f0b429'],
  ['train', 5.5, 'Read a new ECG, *graded* finding by finding', '#3ecf8e', 1500],
  ['clinic', 4.5, 'Run a *device clinic*: a full pacemaker programmer', '#5aa9ff', 1540],
  ['course', 3.5, 'Learn it all in the *ECG course*', '#ef5b7a'],
];
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);

// a simulator page on a hand-driven clock: frames are captured one step at a time into <parts>/<name>.mp4
async function simShot(browser, name, url, setup, script) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => { localStorage.setItem('ecgstudio.tour', '1'); localStorage.setItem('ecgstudio.premiumPreview', '1'); localStorage.setItem('ecgstudio.owned.training', '1'); });
  const page = await ctx.newPage(); page.on('pageerror', (e) => console.error(name, 'page error:', e.message));
  await page.goto(url);
  await page.waitForFunction(() => window.ECGStudioApp && window.ECGStudioApp.sim, null, { timeout: 180000 });
  await page.waitForTimeout(2000);
  if (setup) await setup(page);
  await page.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  await page.waitForTimeout(100);
  const step = (dt) => page.evaluate((dt) => window.__step(dt), dt);
  for (let i = 0; i < 400; i++) await step(30);   // pre-roll 12 s in small steps (past the 10 s acquisition; the app keeps full quality)
  const rec = recorder(ctx, page, name);
  await script({ page, rec: (s) => rec.frames(s, () => step(1000 / FPS)), step });
  await rec.close(); await ctx.close();
}
function recorder(ctx, page, name) {
  const mp4 = path.join(parts, name + '.mp4');
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
    '-vf', `scale=${W}:${H}:flags=lanczos,setsar=1`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-r', String(FPS), mp4], { stdio: ['pipe', 'inherit', 'inherit'] });
  let cdp = null, n = 0;
  return {
    async frames(seconds, before) {
      cdp = cdp || await ctx.newCDPSession(page);
      for (let i = 0, k = Math.round(seconds * FPS); i < k; i++) {
        if (before) await before();
        const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip: { x: 0, y: 0, width: VW, height: VH, scale: SCALE } });
        if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
        n++;
      }
    },
    async close() { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); console.log(name, (n / FPS).toFixed(1), 's'); },
  };
}

const SIM = 'file://' + path.join(root, '.preview-index.html');
const RUN = {
  // (at 1/5 speed, so the activation waves can be followed across the heart: the speed button tapped from 1× three times)
  heart: (b) => simShot(b, 'heart', SIM + '?noworker', null, async ({ page, rec }) => { await page.evaluate(() => { for (let i = 0; i < 3; i++) document.getElementById('mSpeed').click(); }); await rec(4.5); }),
  stemi: (b) => simShot(b, 'stemi', SIM + '?noworker', async (p) => {
    await p.evaluate(() => document.querySelectorAll('#mDots button')[2].click());   // (V1–V3)
  }, async ({ page, rec }) => {
    await rec(0.8);
    await page.evaluate(() => { const A = window.ECGStudioApp; A.tour.occlude(A.model.coronary.branches.LAD[0]); A.ischemia.hours(0.25); });
    await rec(1.7);
    await page.evaluate(() => window.ECGStudioApp.ischemia.hours(1)); await rec(3.5);
  }),
  af: (b) => simShot(b, 'af', SIM + '?noworker#r=72&a=af', null, async ({ page, rec }) => {
    await rec(2.2); await page.evaluate(() => document.getElementById('btnShock').click()); await rec(2.8);
  }),
  clinic: (b) => simShot(b, 'clinic', SIM + '?noworker&clinic&case=aDislodge&seed=5', async (p) => {
    await p.waitForSelector('#c_brady'); await p.click('#c_brady'); await p.waitForSelector('#cGo'); await p.click('#cGo'); await p.waitForTimeout(1500);
  }, async ({ rec }) => { await rec(4.5); }),
  course: (b) => simShot(b, 'course', SIM + '?learn&lesson=12.1', async (p) => {
    await p.waitForFunction(() => window.ECGLearn, null, { timeout: 120000 }); await p.evaluate(() => window.ECGLearn.start('12.1', 4)); await p.waitForTimeout(3000);
  }, async ({ rec }) => { await rec(3.5); }),
  // Training: not animated, so real time: an unlocked copy, a fixed ECG (sinus rhythm with LBBB), typed and answered
  async train(b) {
    const tmp = fs.mkdtempSync(path.join(root, 'app', '.preview-')), file = path.join(tmp, 'training.html');
    fs.writeFileSync(file, fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8').replace('<meta name="premium" content="1">', '<meta name="premium" content="0">'));
    try {
      const ctx = await b.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }), p = await ctx.newPage();
      await p.goto('file://' + file);
      await p.waitForFunction(() => { const x = document.getElementById('hubTrain'); return x && x.offsetParent; }, null, { timeout: 120000 });
      await p.evaluate(() => { const T = window.ECGTraining; T.st.reviews.push({ id: 'pv', recipe: { rhythm: 'sinus', rate: 74, seed: 11, abn: [{ k: 'lbbb' }] }, due: 0 }); T.st.mode = 'review'; T.st.reviewRun = ['pv']; document.getElementById('home').hidden = true; T.nextItem(); });
      await p.waitForFunction(() => window.ECGTraining.st.item && document.getElementById('loading').hidden, null, { timeout: 240000, polling: 300 });
      await p.evaluate(() => { window.ECGTraining.st.mode = 'train'; }); await p.waitForTimeout(1200);
      const rec = recorder(ctx, p, 'train');
      const key = async (k, f = 3) => { await p.locator(`#kbd button[data-k="${k}"]`).first().tap(); await rec.frames(f / FPS); };
      const sug = async (id) => { await p.locator(`#suggest button[data-id="${id}"]`).first().tap(); await rec.frames(8 / FPS); };
      await rec.frames(0.8);
      for (const k of 'sin') await key(k);
      await rec.frames(0.3); await sug('sinus');
      for (const k of 'left') await key(k);
      await rec.frames(0.3); await sug('lbbb');
      await rec.frames(0.3); await p.tap('#submit');
      await p.waitForFunction(() => !document.getElementById('result').hidden);
      const left = 5.5 - 0.8 - 0.3 * 3 - (7 * 3 + 16) / FPS; await rec.frames(Math.max(1.5, left));
      await rec.close(); await ctx.close();
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  },
};

// a caption over a shot: a transparent 886×1920 PNG (the brand fonts), faded in and out by ffmpeg
const font = (dir, file) => 'file://' + path.join(FONTS, dir, 'files', file);
function captionHtml(text, color, top = 120) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Cond; font-weight: 700; src: url(${font('ibm-plex-sans-condensed', 'ibm-plex-sans-condensed-latin-700-normal.woff2')}); }
html, body { margin: 0; width: ${W}px; height: ${H}px; background: transparent; overflow: hidden; }
.cap { position: absolute; left: 50%; top: ${top}px; transform: translateX(-50%); width: max-content; max-width: 780px; box-sizing: border-box;
  padding: 22px 34px 26px; border-radius: 26px; background: rgba(9, 15, 22, 0.88); box-shadow: 0 10px 40px rgba(0,0,0,0.4);
  border-bottom: 7px solid ${color}; text-align: center; font: 700 62px/1.08 Cond; color: #fff; text-wrap: balance; }
.cap em { font-style: normal; color: ${color}; }
</style></head><body><div class="cap">${text.replace(/\*(.+?)\*/g, '<em>$1</em>')}</div></body></html>`;
}

(async () => {
  fs.mkdirSync(parts, { recursive: true });
  // (the simulator with its canvas pixel-ratio caps raised, so the frames are sharp; beside index.html, removed after)
  let h = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  h = h.split('Math.min(1.5, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio');
  fs.writeFileSync(path.join(root, '.preview-index.html'), h);
  const browser = await chromium.launch({ args: ARGS });
  try {
    const want = SHOTS.map((x) => x[0]).filter((n) => !ONLY.length || ONLY.includes(n));
    await Promise.all(want.filter((n) => n !== 'train').map((n) => RUN[n](browser)));   // (hand-driven clocks: together)
    if (want.includes('train')) await RUN.train(browser);                                // (real time: alone)
    // captions
    const ctx = await browser.newContext({ viewport: { width: W, height: H } }), p = await ctx.newPage();
    for (const [name, , text, color, top] of SHOTS) {
      const f = path.join(parts, `.cap.html`); fs.writeFileSync(f, captionHtml(text, color, top));
      await p.goto('file://' + f); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(parts, `${name}-cap.png`), omitBackground: true }); fs.rmSync(f);
    }
    await ctx.close();
  } finally { await browser.close(); fs.rmSync(path.join(root, '.preview-index.html'), { force: true }); }
  // each shot cut to its length with its caption (in 0.25 s after the cut, out 0.3 s before the next), then joined
  const cut = [];
  for (const [name, sec] of SHOTS) {
    const o = path.join(parts, `${name}-final.mp4`); cut.push(o);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(parts, name + '.mp4'), '-loop', '1', '-t', String(sec), '-i', path.join(parts, `${name}-cap.png`),
      '-filter_complex', `[0:v]tpad=stop_mode=clone:stop_duration=2,trim=duration=${sec},setpts=PTS-STARTPTS[v];[1:v]format=rgba,fade=t=in:st=0.15:d=0.25:alpha=1,fade=t=out:st=${sec - 0.35}:d=0.25:alpha=1[c];[v][c]overlay=0:0:shortest=1,format=yuv420p[o]`,
      '-map', '[o]', '-r', String(FPS), '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-t', String(sec), o]);
  }
  const list = path.join(parts, 'list.txt'); fs.writeFileSync(list, cut.map((f) => `file '${f}'`).join('\n'));
  const final = path.join(out, 'ecgstudio-app-preview-886x1920.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high', '-level', '4.0', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', final]);
  console.log(final, execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=width,height,r_frame_rate,codec_name', '-of', 'csv=p=0', final]).toString().trim().replace(/\n/g, ' | '));
})().catch((e) => { console.error(e); process.exit(1); });
