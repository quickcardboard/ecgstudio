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
const RATE = 80, SPEED = 0.1, LEAD_IN = 150;              // the video starts 150 ms (simulated) before the P wave
const PERIOD = 60000 / RATE, TOTAL = PERIOD / 1000 / SPEED;   // one beat: 750 ms, 7.5 s of video
// the waves of one beat (ms after the P wave's start, measured in this simulation) and their labels
// (at 80 bpm on the app's heart: P 0–106, QRS 134–215, T to 432; the atria recover ~190–296 ms, the atrial action
// potential (apdAtrial 190) after their activation: under the end of the QRS and the ST segment, so not seen on the ECG)
// lab: the label's place above the strip [x, row]; shade: whether its section is shaded on the strip
const VARIANT = (process.argv.find((a, i) => process.argv[i - 1] === '--v')) || 'sinus';   // --v wpw: "WPW, slowed down 10×"
const WAVES_SINUS = [
  { from: 0, to: 106, at: 53, name: 'P', text: 'the atria fire', col: '#ffb020', lab: [96, 0] },
  { from: 106, to: 134, at: 120, name: 'PR', text: 'the AV node waits', col: '#9bb0c3', lab: [96, 1] },
  { from: 134, to: 215, at: 175, name: 'QRS', text: 'the ventricles fire', col: '#ef5b7a', lab: [318, 0] },
  { from: 190, to: 296, at: 250, name: '', text: 'the atria recover (hidden)', col: '#b58cff', lab: [216, 2], under: true },
  { from: 215, to: 432, at: 330, name: 'T', text: 'the ventricles recover', col: '#3dbb7a', lab: [318, 1] },
];
// WPW (the left-lateral accessory pathway, the course's): the first ventricular muscle fires at 76 ms through the
// shortcut (the delta wave), the normal route arrives at 134 ms as in sinus, the QRS ends at 215 (measured on the app's
// heart at 80 bpm); heart: a second line from the label to the pathway's marker on the heart
const WAVES_WPW = [
  { from: 0, to: 106, at: 40, name: 'P', text: 'the atria fire', col: '#ffb020', lab: [96, 0] },
  { from: 76, to: 134, at: 108, name: 'Δ', text: 'the shortcut fires early', col: '#38c6e8', lab: [110, 1], heart: 'AP' },
  { from: 134, to: 215, at: 175, name: 'QRS', text: 'the normal route catches up', col: '#ef5b7a', lab: [300, 0] },
  { from: 215, to: 432, at: 330, name: 'T', text: 'the ventricles recover', col: '#3dbb7a', lab: [318, 1] },
];
const V = {
  sinus: { waves: WAVES_SINUS, title: '<small>From ECG Studio</small>One heartbeat, slowed down 10×', rule: 'Arrow toward lead II = the line goes up', heart: {}, out: 'ecgstudio-one-heartbeat.mp4', strip: { h: 140, base: 0.64, gain: 0.8 } },
  wpw: { waves: WAVES_WPW, title: '<small>From ECG Studio</small>WPW, slowed down 10×', rule: 'Shortcut = short PR + delta wave', heart: { ap: true }, ghost: true, out: 'ecgstudio-wpw-slowed.mp4',
    strip: { h: 205, base: 0.78, gain: 0.39 } },   // (WPW's R in II is ~1.9 mV on this heart: a taller strip, less gain, so it fits)
}[VARIANT];
if (!V) throw new Error('no variant ' + VARIANT);
const WAVES = V.waves;
const RULE = [455, 585];   // the rule's caption (ms after the P wave): in the pause, gone before the loop point (600)
const TITLE = V.title;
// the capture's camera, by beat phase (ms after the P wave), so it loops: [phase, zoom, cx, cy]
const CAM = [[-LEAD_IN, 1.0, 216, 384], [PERIOD - LEAD_IN, 1.0, 216, 384]];   // (no zoom: the labels and the strip stay in view)

const lerp = (a, b, u) => a + (b - a) * u;
const keys = (ks, t) => { const k = ks.findIndex((c) => c[0] > t); if (k < 0) return ks[ks.length - 1].slice(1); if (k === 0) return ks[0].slice(1);
  const a = ks[k - 1], b = ks[k], u = ease((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const clipOf = (z, cx, cy) => { const w = VW / z, h = VH / z; return { x: Math.min(Math.max(cx - w / 2, 0), VW - w), y: Math.min(Math.max(cy - h / 2, 0), VH - h), width: w, height: h, scale: PREVIEW ? z : OUT * z }; };

// the overlay: the strip (lead II, ECG paper, 10 mm/mV, scrolling at the slowed time), the current beat's shaded waves and
// labels, and the rule; everything a function of the simulation's time, so the loop's end matches its start
const OVERLAY_JS = ([WAVES, RULE, PERIOD, RULE_TEXT, GHOST, STRIP]) => {
  const S = window.ECGStudioApp.sim, dpr = 4, cv = document.createElement('canvas');
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[1]]); if (buf.length > 12000) buf.splice(0, 4000); });
  const X0 = 14, X1 = 418, TOP = 520, H = STRIP.h, WIN = PERIOD, PX = (X1 - X0) / WIN, MM = PX * 40, BASE = TOP + H * STRIP.base, MV = 10 * MM * STRIP.gain, ERASE = 40;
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
      g.fillStyle = w.col; g.globalAlpha = w.under ? 0.12 : 0.17; if (w.under) g.fillRect(xOf(a), TOP + H * 0.72, (b - a) * PX, H * 0.28); else g.fillRect(xOf(a), TOP, (b - a) * PX, H); g.globalAlpha = 1;   // (the atria's recovery: a band low on the strip, under the others)
    }
    // a normal beat, faint and dashed, behind the trace (GHOST: [ms after the P wave, mV], computed from the plain sinus
    // beat on the same heart): where the trace leaves it is what the condition changes
    if (GHOST) {
      g.save(); g.strokeStyle = 'rgba(90,100,115,0.55)'; g.lineWidth = 2; g.setLineDash([5, 4]); g.beginPath(); let f0 = true;
      for (const [d, v] of GHOST) { const x = X0 + (d + st.lead) * PX; if (x < X0 || x > X1) continue; if (f0) { g.moveTo(x, yOf(v)); f0 = false; } else g.lineTo(x, yOf(v)); }
      g.stroke(); g.restore();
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
    // the labels: all five stay on screen, stacked above the strip, each with a coloured line down to its section; one
    // lights up as its wave is drawn and stays lit (dimmed only while the pen starts the next beat: the loop is seamless)
    const ROW0 = 354, ROWH = 42;
    for (const pass of ['lines', 'boxes']) for (const w of WAVES) {   // (all the lines first, then the boxes over them)
      const since = now - (st.beat + w.from), lit = st.pre ? 1 - st.dim * 0.65 : since < 0 ? 0.35 : Math.min(1, 0.35 + since / 25 * 0.65);
      const [lx, row] = w.lab, ly = ROW0 + row * ROWH, xw = xOf(st.beat + w.at);
      g.font = "700 19px 'IBM Plex Sans Condensed'"; const w1 = w.name ? g.measureText(w.name + ' ').width : 0; g.font = "600 15px 'IBM Plex Sans'"; const w2 = g.measureText(w.text).width;
      const tw = w1 + w2 + 20, bx = Math.min(Math.max(lx - tw / 2, 8), 424 - tw);
      g.globalAlpha = lit;
      if (pass === 'lines') {   // the line: down from the label, across, and down to its section's top (an elbow), with a dot on the strip
        g.strokeStyle = w.col; g.lineWidth = 2.2; g.beginPath();
        const sx = Math.min(Math.max(xw, bx + 10), bx + tw - 10), ey = TOP - 4, my = ROW0 + 2 * ROWH + 26 + row * 5;
        g.moveTo(sx, ly + 14); g.lineTo(sx, my); g.lineTo(xw, my); g.lineTo(xw, ey); g.stroke();
        g.fillStyle = w.col; g.beginPath(); g.arc(xw, ey, 3.5, 0, Math.PI * 2); g.fill();
        if (w.heart === 'AP' && window.__g3 && window.__g3.apMark) {   // (and up to the shortcut on the heart, a ring round it)
          const v = new THREE.Vector3(); window.__g3.apMark.getWorldPosition(v); v.project(window.__g3.camera);
          const rc = document.getElementById('c3d').getBoundingClientRect(), hx = rc.left + (v.x + 1) / 2 * rc.width, hy = rc.top + (1 - v.y) / 2 * rc.height;
          const lx0 = bx + tw / 2; g.beginPath(); g.moveTo(lx0, ly - 18); g.lineTo(hx, hy + 14); g.stroke();
          g.lineWidth = 2.6; g.beginPath(); g.arc(hx, hy, 14, 0, Math.PI * 2); g.stroke();
        }
        g.globalAlpha = 1; continue;
      }
      g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(bx, ly - 18, tw, 32, 9); g.fill(); g.strokeStyle = w.col; g.lineWidth = 2; g.stroke();
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      if (w.name) { g.font = "700 19px 'IBM Plex Sans Condensed'"; g.fillStyle = w.col; g.fillText(w.name, bx + 10, ly + 4); }
      g.font = "600 15px 'IBM Plex Sans'"; g.fillStyle = '#fff'; g.fillText(w.text, bx + 10 + w1, ly + 4);
      g.globalAlpha = 1;
    }
    // the rule
    if (st.rule > 0) {
      g.globalAlpha = st.rule; g.font = "700 22px 'IBM Plex Sans Condensed'"; g.textAlign = 'center';
      const msg = RULE_TEXT, tw = g.measureText(msg).width + 30;
      g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(216 - tw / 2, 112, tw, 40, 12); g.fill(); g.strokeStyle = '#f0b429'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#fff'; g.fillText(msg, 216, 139); g.globalAlpha = 1;
    }
  };
};

// the normal beat behind the trace (V.ghost): lead II of a plain sinus beat on the app's heart at the same rate, as
// [ms after the sinus node fires, mV], from LEAD_IN before it to the end of the beat
let GHOST = null;
if (V.ghost) {
  const LH = require(path.join(root, 'src/engine.js')), json = JSON.parse(fs.readFileSync(path.join(root, 'src/anatomy.json'), 'utf8'));
  const ho = LH.hypertrophyOptions({}), A = new LH.Anatomy(json, ho.anatomy), M = new LH.Model(A, ho.params), S = new LH.Sim(M);
  S.setRate(RATE); const tr = []; S.onSample((t, v) => tr.push([t, v[1]]));
  while (S.t < 5000) S.step(1);
  const fire = S.nextSinus(); while (S.t < fire + PERIOD) S.step(1);
  GHOST = tr.filter(([t]) => t >= fire - LEAD_IN && t <= fire + PERIOD - LEAD_IN).map(([t, v]) => [Math.round(t - fire), +v.toFixed(4)]);
}

async function recordTake(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 17px 'IBM Plex Sans Condensed'", "600 15px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  // the step: the four-chamber cut, quiet, 1/10 speed, 80 bpm, lead II's axis and the heart vector (the course's own)
  await pg.evaluate(([rate, speed, extra]) => { const D = window.ECGLearn.data, u = (D.lessons || D).units.find((x) => x.id === 4), l = u.lessons.find((x) => x.id === '4.1');
    l.steps[0] = { kind: 'Set-up', layout: 'A', heart: Object.assign({ view: 'cut', quiet: true, speed, rate, leads: { show: ['II'] } }, extra), text: ' ' }; window.ECGLearn.start('4.1', 0); }, [RATE, SPEED, V.heart]);
  // only the heart: the lesson's header, sheet, buttons and speed badge hidden
  await pg.addStyleTag({ content: '#learn .l-top, #learn .l-body, #learn .l-btns, #learn .l-speed, #learn .l-sheet, #learn .l-bar, #learn header { visibility: hidden !important; }' });
  await pg.waitForTimeout(1200);
  await pg.evaluate(OVERLAY_JS, [WAVES, RULE, PERIOD, V.rule, GHOST, V.strip]);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt) => pg.evaluate((dt) => window.__step(dt), dt);
  for (let i = 0; i < 400; i++) await step(1000 / 32);   // (beats first, so the strip is full and the rhythm settled)
  // align: the video starts LEAD_IN simulated ms before a P wave; one frame advances 1000/60 × SPEED simulated ms
  const dSim = 1000 / FPS * SPEED;
  const startAt = await pg.evaluate((lead) => { const S = window.ECGStudioApp.sim; let n = S.nextSinus(); while (n - lead < S.t + 50) n += 60000 / 80; return n - lead; }, LEAD_IN);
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
    // (the labels dim from the loop's start to the P wave: the last beat's are lit at the start, as at the end)
    const dim = ph < 0 ? Math.min(1, (ph + LEAD_IN) / LEAD_IN) : 0;
    await pg.evaluate((st) => window.__overlay(st), { beat, lead: LEAD_IN, rule, dim, pre: ph < 0 });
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
  if (PREVIEW || !SKIP || !fs.existsSync(f(`${VARIANT}-take.mp4`))) {
    const tmp = path.join(root, '.rec-index.html');
    fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio')
      .replace('const grp = g3.cs = new THREE.Group();', 'const grp = g3.cs = new THREE.Group(); window.__g3 = g3;'));   // (the shortcut's marker, for its line)
    try { await recordTake(browser, 'file://' + tmp, f(`${VARIANT}-take.mp4`)); } finally { fs.rmSync(tmp, { force: true }); }
  }
  // the title: on for the whole video (no fade: the loop has no seam)
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap"><b>${TITLE}</b></div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const cap = f('.beat-title.png'); await page.screenshot({ path: cap, omitBackground: true });
  await browser.close();
  if (PREVIEW) { fs.copyFileSync(cap, f('title.png')); fs.rmSync(cap, { force: true }); console.log('stills in', out); return; }
  const final = f(V.out);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f(`${VARIANT}-take.mp4`), '-i', cap, '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo',
    '-filter_complex', '[0:v][1:v]overlay=0:0,format=yuv420p[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS),
    '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final], { stdio: 'inherit' });
  fs.rmSync(cap, { force: true });
  console.log(final, TOTAL + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
