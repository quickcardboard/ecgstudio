// "One heartbeat, slowed down 10×": a 10 s silent portrait promo (1080x1920, 60 fps) that loops seamlessly. The course's
// heart (index.html?learn: the four-chamber cut, lead II's axis labelled II and the white heart-vector arrow, both the
// course's own) at 1/10 speed and 60 bpm, so one beat is exactly the video's 10 s and its last frame leads into its first.
// Below it our standard lead II strip, scrolling (periodic, so it loops too), drawn from the same simulation, with each
// wave shaded and labelled in plain words as the heart makes it. Text only; the lesson's own sheet, header and buttons are
// hidden. The step is injected into the course's data at recording time (the course is not changed).
//   node tools/promo_beat.js <outdir> [--skip-take]          (~12 min)
//   BEAT_PREVIEW=0.5,2,3.2,5,8 node tools/promo_beat.js <outdir>   (stills)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { ease } = require('./promo_logo.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.BEAT_PREVIEW ? process.env.BEAT_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4;
const RATE = 60, SPEED = 0.1, LEAD_IN = 150;              // the video starts 150 ms (simulated) before the P wave
const TOTAL = 60 / RATE / SPEED;                          // one beat: 10 s
// the waves of one beat (ms after the P wave's start, measured in this simulation) and their labels
const WAVES = [
  { from: 0, to: 106, at: 53, name: 'P', text: 'the atria fire', col: '#ffb020' },
  { from: 106, to: 141, at: 123, name: 'PR', text: 'the AV node waits', col: '#9bb0c3' },
  { from: 141, to: 222, at: 181, name: 'QRS', text: 'the ventricles fire', col: '#ef5b7a' },
  { from: 222, to: 499, at: 370, name: 'T', text: 'the ventricles reset', col: '#3dbb7a' },
];
const RULE = [560, 800];   // the rule's caption (ms after the P wave): in the pause, gone before the loop point (850)
const TITLE = '<small>From ECG Studio</small>One heartbeat, slowed down 10×';
// the capture's camera, by beat phase (ms after the P wave), so it loops: [phase, zoom, cx, cy]
const CAM = [[-LEAD_IN, 1.0, 216, 384], [120, 1.0, 216, 384], [170, 1.06, 216, 350], [260, 1.06, 216, 350], [420, 1.0, 216, 384], [1000 - LEAD_IN, 1.0, 216, 384]];

const lerp = (a, b, u) => a + (b - a) * u;
const keys = (ks, t) => { const k = ks.findIndex((c) => c[0] > t); if (k < 0) return ks[ks.length - 1].slice(1); if (k === 0) return ks[0].slice(1);
  const a = ks[k - 1], b = ks[k], u = ease((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const clipOf = (z, cx, cy) => { const w = VW / z, h = VH / z; return { x: Math.min(Math.max(cx - w / 2, 0), VW - w), y: Math.min(Math.max(cy - h / 2, 0), VH - h), width: w, height: h, scale: PREVIEW ? z : OUT * z }; };

// the overlay: the strip (lead II, ECG paper, 10 mm/mV, scrolling at the slowed time), the current beat's shaded waves and
// labels, and the rule; everything a function of the simulation's time, so the loop's end matches its start
const OVERLAY_JS = ([WAVES, RULE]) => {
  const S = window.ECGStudioApp.sim, dpr = 4, cv = document.createElement('canvas');
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[1]]); if (buf.length > 12000) buf.splice(0, 4000); });
  const X0 = 14, X1 = 418, TOP = 470, H = 150, WIN = 1000, PX = (X1 - X0) / WIN, MM = PX * 40, BASE = TOP + H * 0.64, MV = 10 * MM * 0.8, ERASE = 40;
  // (a sweep exactly one beat wide, starting LEAD before each P wave: the new beat is drawn over the last one, so the
  // strip at the loop's end is the strip at its start)
  window.__overlay = (st) => {
    const now = S.t, ws = st.beat - st.lead, xOf = (t) => X0 + ((t - ws + 2 * WIN) % WIN) * PX, yOf = (v) => BASE - v * MV;
    g.clearRect(0, 0, 432, 768);
    g.save(); g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip();
    g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
    for (let i = 0, x; (x = X0 + i * MM) <= X1 + 1; i++) { g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke(); }
    for (let i = -30; i <= 30; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
    // the waves shaded: this beat's as drawn, and the last beat's ahead of the pen (the same places)
    for (const w of WAVES) for (const [p, cur] of [[st.beat, true], [st.beat - WIN, false]]) {
      const a = p + w.from, b = cur ? Math.min(now, p + w.to) : p + w.to;
      if (cur ? now < a : p + w.from < now - WIN + ERASE) continue;
      g.fillStyle = w.col; g.globalAlpha = 0.17; g.fillRect(xOf(a), TOP, (b - a) * PX, H); g.globalAlpha = 1;
    }
    // the trace: this sweep, and the last one ahead of the pen (a small gap at the pen)
    g.strokeStyle = '#141414'; g.lineWidth = 2.4; g.lineJoin = 'round';
    // (each sweep placed by its own offset, not by a modulo: the last sweep's final point belongs at the right edge, not
    // the left, or the path would run back across the strip)
    for (const [lo, hi, off] of [[ws, now, 0], [now - WIN + ERASE, ws - 1, WIN]]) {
      if (hi <= lo) continue; g.beginPath(); let first = true;
      for (const [t, y] of buf) { if (t < lo || t > hi) continue; const x = X0 + (t - ws + off) * PX, yy = yOf(y); if (first) { g.moveTo(x, yy); first = false; } else g.lineTo(x, yy); }
      g.stroke();
    }
    g.fillStyle = 'rgba(194,48,79,0.35)'; g.fillRect(xOf(now) - 1, TOP, 3, H);   // (the pen)
    g.restore();
    g.fillStyle = '#5b2430'; g.font = "700 18px 'IBM Plex Sans Condensed'"; g.textAlign = 'left'; g.fillText('II', X0 + 10, TOP + 22);
    // a letter on each wave drawn (this beat's, and the last beat's still ahead of the pen); the wave being drawn gets the
    // big label above the strip, with a line to it
    let curW = null;
    for (const w of WAVES) for (const [p, cur] of [[st.beat, true], [st.beat - WIN, false]]) {
      const show = cur ? now >= p + w.from : p + w.from >= now - WIN + ERASE; if (!show) continue;
      if (cur && now < p + w.to) curW = w;
      if (w.name === 'PR') continue;   // (too narrow for a letter beside QRS: its big label is enough)
      const x = xOf(p + w.at); g.font = "700 15px 'IBM Plex Sans Condensed'"; g.textAlign = 'center'; g.fillStyle = w.col;
      g.fillText(w.name, x, TOP + H - 8);
    }
    if (curW) {
      const w = curW, x = Math.min(Math.max(xOf(st.beat + w.at), 120), 312), y = TOP - 22;
      g.font = "700 24px 'IBM Plex Sans Condensed'"; const t1 = w.name; const w1 = g.measureText(t1).width; g.font = "600 20px 'IBM Plex Sans'"; const t2 = '  ' + w.text, w2 = g.measureText(t2).width;
      const tw = w1 + w2 + 26;
      g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(x - tw / 2, y - 30, tw, 42, 11); g.fill(); g.strokeStyle = w.col; g.lineWidth = 2.5; g.stroke();
      g.beginPath(); g.moveTo(xOf(st.beat + w.at), y + 12); g.lineTo(xOf(st.beat + w.at), TOP + 6); g.stroke();
      g.textAlign = 'left'; g.font = "700 24px 'IBM Plex Sans Condensed'"; g.fillStyle = w.col; g.fillText(t1, x - tw / 2 + 13, y - 1);
      g.font = "600 20px 'IBM Plex Sans'"; g.fillStyle = '#fff'; g.fillText(t2, x - tw / 2 + 13 + w1, y - 1);
    }
    // the rule
    if (st.rule > 0) {
      g.globalAlpha = st.rule; g.font = "700 22px 'IBM Plex Sans Condensed'"; g.textAlign = 'center';
      const msg = 'Arrow toward lead II = the line goes up', tw = g.measureText(msg).width + 30;
      g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(216 - tw / 2, 410, tw, 42, 12); g.fill(); g.strokeStyle = '#f0b429'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#fff'; g.fillText(msg, 216, 438); g.globalAlpha = 1;
    }
  };
};

async function recordTake(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 17px 'IBM Plex Sans Condensed'", "600 15px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  // the step: the four-chamber cut, quiet, 1/10 speed, 60 bpm, lead II's axis and the heart vector (the course's own)
  await pg.evaluate(([rate, speed]) => { const D = window.ECGLearn.data, u = (D.lessons || D).units.find((x) => x.id === 4), l = u.lessons.find((x) => x.id === '4.1');
    l.steps[0] = { kind: 'Set-up', layout: 'A', heart: { view: 'cut', quiet: true, speed, rate, leads: { show: ['II'] } }, text: ' ' }; window.ECGLearn.start('4.1', 0); }, [RATE, SPEED]);
  // only the heart: the lesson's header, sheet, buttons and speed badge hidden
  await pg.addStyleTag({ content: '#learn .l-top, #learn .l-body, #learn .l-btns, #learn .l-speed, #learn .l-sheet, #learn .l-bar, #learn header { visibility: hidden !important; }' });
  await pg.waitForTimeout(1200);
  await pg.evaluate(OVERLAY_JS, [WAVES, RULE]);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt) => pg.evaluate((dt) => window.__step(dt), dt);
  for (let i = 0; i < 400; i++) await step(1000 / 32);   // (beats first, so the strip is full and the rhythm settled)
  // align: the video starts LEAD_IN simulated ms before a P wave; one frame advances 1000/60 × SPEED simulated ms
  const dSim = 1000 / FPS * SPEED;
  const startAt = await pg.evaluate((lead) => { const S = window.ECGStudioApp.sim; let n = S.nextSinus(); while (n - lead < S.t + 50) n += 1000; return n - lead; }, LEAD_IN);
  for (;;) { const t = await pg.evaluate(() => window.ECGStudioApp.sim.t); if (t >= startAt - dSim / 2) break; await step(Math.min(1000 / 32, (startAt - t) / SPEED)); }
  const t0 = await pg.evaluate(() => window.ECGStudioApp.sim.t);
  console.log(`  aligned: ${Math.round(t0 - startAt)} ms off the start (simulated)`);
  const cdp = await ctx.newCDPSession(pg), n = Math.round(TOTAL * FPS);
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = 0; f < n; f++) {
    const t = f / FPS, ph = -LEAD_IN + t * 1000 * SPEED;   // (the beat's phase, ms after its P wave)
    if (f) await step(1000 / FPS);
    const beat = t0 + LEAD_IN;   // (this beat's P wave)
    const rule = ph < RULE[0] ? 0 : Math.min(1, (ph - RULE[0]) / 30) * Math.max(0, Math.min(1, (RULE[1] - ph) / 30));
    await pg.evaluate((st) => window.__overlay(st), { beat, lead: LEAD_IN, rule });
    const [z, cx, cy] = keys(CAM, ph), clip = clipOf(z, cx, cy);
    if (PREVIEW) { if (PREVIEW.some((x) => Math.round(x * FPS) === f)) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(out, `still-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64')); } if (f > Math.max(...PREVIEW) * FPS) break; continue; }
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip });
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (f % (FPS * 2) === 0) console.log(`  take ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  await ctx.close();
}

const CAP_CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@600&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; top: 40px; transform: translateX(-50%); width: max-content; max-width: 940px; text-align: center; }
.cap b { display: inline-block; padding: 22px 40px 26px; border-radius: 26px; background: rgba(9,15,22,0.9); font: 700 60px/1.1 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.45); }
.cap b small { display: block; font: 600 32px/1.2 'IBM Plex Sans', sans-serif; color: #ff8fa5; margin-bottom: 8px; }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (PREVIEW || !SKIP || !fs.existsSync(f('beat-take.mp4'))) {
    const tmp = path.join(root, '.rec-index.html');
    fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
    try { await recordTake(browser, 'file://' + tmp, f('beat-take.mp4')); } finally { fs.rmSync(tmp, { force: true }); }
  }
  // the title: on for the whole video (no fade: the loop has no seam)
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap"><b>${TITLE}</b></div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const cap = f('.beat-title.png'); await page.screenshot({ path: cap, omitBackground: true });
  await browser.close();
  if (PREVIEW) { fs.copyFileSync(cap, f('title.png')); fs.rmSync(cap, { force: true }); console.log('stills in', out); return; }
  const final = f('ecgstudio-one-heartbeat.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f('beat-take.mp4'), '-i', cap, '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo',
    '-filter_complex', '[0:v][1:v]overlay=0:0,format=yuv420p[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS),
    '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final], { stdio: 'inherit' });
  fs.rmSync(cap, { force: true });
  console.log(final, TOTAL + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
