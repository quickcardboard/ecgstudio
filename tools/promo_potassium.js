// "Potassium is rising": a ~28 s portrait promo (1080x1920, 60 fps) for nurses, cut to the author's voice-over. The 3D
// heart (four-chamber cut, real time) fills the top half; the bottom half is our standard lead II strip (ECG paper), drawn
// live from the same simulation's samples (scrolling), with a K+ readout. Potassium goes 4.2 → 6.5 → 7.8:
// the simulator's own hyperkalemia stages (Sim.setElectrolyte('hyperK', 1 | 2): peaked T at K 6–7; wide QRS, long PR
// and flat P above 7; src/engine.js Round 51). Added for clarity: the K+ readout (a value inside each stage's range), a
// grey "ghost" of a normal beat behind each beat, small labels, and a text card for what comes next (not simulated).
// The camera zooms at capture (the page drawn at 4x); captions (the voice-over's lines, the house style) and the end
// screen are composited with ffmpeg; the voice-over was tidied with tools/voice_tidy.py.
//   node tools/promo_potassium.js <outdir> <voice-main.wav> <voice-end.wav> [--skip-take]    (~8 min)
//   K_PREVIEW=1,8,12.5,19 node tools/promo_potassium.js <outdir>                             (stills, ~2 min)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { ease } = require('./promo_logo.js');
const { renderEnd } = require('./promo_end.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const args0 = process.argv.slice(3).filter((a) => !a.startsWith('--')), VOICE = args0[0] && path.resolve(args0[0]), VOICE_END = args0[1] && path.resolve(args0[1]);
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.K_PREVIEW ? process.env.K_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4;
const LEAD = 0.25;                            // the voice starts this far into the video
const TAKE = 21.1, END = 5.0, XF = 0.35, TOTAL = TAKE + END, END_VOICE = TAKE + 0.2;

// the voice-over's lines in video time (the tidied memo + LEAD), shown as captions
const LINES = [   // (from tools/voice_tidy.py's starts and lengths + LEAD)
  [0.25, 2.05, "This one's for the nurses."], [2.25, 3.67, 'Potassium is rising.'], [3.87, 5.19, 'When would you call the doctor?'],
  [5.39, 7.05, '4.2, normal.'], [7.25, 11.38, '6.5, look at the T waves: tall, narrow, peaked.'],
  [11.58, 14.4, '7.8, the QRS is widening,'], [14.6, 16.05, 'the P waves are flattening.'],
  [16.25, 18.81, 'Keep going and you get cardiac arrest.'], [19.01, 20.9, "Comment the number where you'd call."],
  [END_VOICE, END_VOICE + 3.6, 'Train on cases like this at ECG Studio.'],
];
// the potassium: [t, K shown, simulator stage]; the readout rolls to the new value over ROLL s
const STAGES = [[0, 4.2, 0], [6.95, 6.5, 1], [11.4, 7.8, 2]];
const ROLL = 0.7, ASK = 18.95;                 // from ASK the readout shows "?"
const GHOST = 7.3;                            // the normal beat's ghost shows from here
const LABELS = [[8.5, 11.2, 'T', 'peaked T'], [13.0, 14.25, 'QRS', 'wide QRS'], [14.25, 15.95, 'P', 'flat P']];
const CARD = [16.0, 18.8, 'Keep rising: sine wave → cardiac arrest'];
// the camera [t, zoom, cx, cy] (CSS px of the 432x768 page: the heart is the top half, the monitor the bottom), eased;
// moves take 0.6–1.2 s
const CAM = [   // (on the strip: centred right of the middle, where the newest beats and the potassium value are)
  [0.0, 1.7, 300, 560], [0.9, 1.7, 300, 560], [2.1, 1.0, 216, 384], [5.0, 1.0, 216, 384], [6.3, 1.12, 216, 384],
  [7.0, 1.12, 216, 384], [7.8, 1.6, 300, 545], [10.9, 1.65, 300, 545],
  [11.6, 1.25, 216, 192], [12.3, 1.3, 216, 192],
  [13.1, 1.6, 300, 545], [15.9, 1.65, 300, 545],
  [16.6, 1.25, 250, 560], [18.6, 1.32, 250, 560], [19.4, 1.0, 216, 384], [TAKE, 1.0, 216, 384],
];
// the heart's camera (relative to the four-chamber cut): [t, azimuth°, elevation°, distance]
const HEART = [[0, -18, 4, 0.72], [TAKE, 16, -2, 0.68]];

const lerp = (a, b, u) => a + (b - a) * u;
function keyAt(keys, t) {
  const k = keys.findIndex((c) => c[0] > t);
  if (k < 0) return [keys[keys.length - 1], keys[keys.length - 1], 0];
  if (k === 0) return [keys[0], keys[0], 0];
  const a = keys[k - 1], b = keys[k]; return [a, b, ease((t - a[0]) / (b[0] - a[0]))];
}
const lerpKeys = (keys, t) => { const [a, b, u] = keyAt(keys, t); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const clipOf = (z, cx, cy) => { const w = VW / z, h = VH / z; return { x: Math.min(Math.max(cx - w / 2, 0), VW - w), y: Math.min(Math.max(cy - h / 2, 0), VH - h), width: w, height: h, scale: PREVIEW ? z : OUT * z }; };
function kAt(t) {   // [value shown, colour 0 green / 1 amber / 2 red]
  let v = STAGES[0][1], c = 0;
  for (let i = 1; i < STAGES.length; i++) if (t >= STAGES[i][0]) { const u = ease(Math.min(1, (t - STAGES[i][0]) / ROLL)); v = lerp(STAGES[i - 1][1], STAGES[i][1], u); c = u > 0.5 ? i : i - 1; }
  return [v, c];
}

// the strip: our standard single-lead strip (ECG paper, 25 mm/s, 10 mm/mV, lead II) in the bottom half of the page,
// drawn from the simulation's own lead II as it runs (scrolling: the newest beat on the right)
const MONITOR_JS = () => {
  const S = window.ECGStudioApp.sim, cv = document.createElement('canvas'), dpr = 4;
  cv.id = 'mon'; cv.width = 432 * dpr; cv.height = 384 * dpr; document.body.appendChild(cv);
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[1]]); if (buf.length > 9000) buf.splice(0, 3000); });
  window.__ghost = null;
  window.__takeGhost = () => {   // a normal beat (lead II around a ventricular onset) for the ghost
    const V = S.log.vent.filter((x) => x.on < S.t - 700), v = V[V.length - 1]; if (!v) return;
    window.__ghost = buf.filter(([t]) => t >= v.on - 300 && t <= v.on + 600).map(([t, y]) => [t - v.on, y]);
  };
  const X0 = 14, X1 = 418, TOP = 30, H = 248, MS = 3000, MM = (X1 - X0) / (MS / 40), PX = (X1 - X0) / MS, BASE = TOP + H * 0.64, MV = 10 * MM;
  const col = ['#2fbf71', '#f0a020', '#e5484d'];
  window.__monitor = (st) => {
    const now = S.t, xOf = (t) => X1 - (now - t) * PX, yOf = (v) => BASE - v * MV;
    g.fillStyle = '#0b131a'; g.fillRect(0, 0, 432, 384);
    g.save(); g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip();
    g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
    // the paper scrolls with the trace (its lines fixed to time and voltage)
    const off = (now / 40) % 1;   // (mm of time since the last line)
    for (let i = -1, x; (x = X1 - (i + off) * MM) >= X0 - 1; i++) {
      const mmIdx = Math.floor(now / 40) - i; g.strokeStyle = mmIdx % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = mmIdx % 5 ? 0.6 : 1.2;
      g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke();
    }
    for (let i = -60; i <= 60; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
    const V = S.log.vent.filter((x) => x.on > now - MS - 600 && x.on < now), pts = buf.filter(([t]) => t > now - MS - 20);
    // the ghost: a normal beat behind each beat
    if (st.ghost && window.__ghost) for (const v of V) {
      g.strokeStyle = 'rgba(60,72,88,0.5)'; g.lineWidth = 2; g.setLineDash([5, 3]); g.beginPath();
      window.__ghost.forEach(([dt, y], i) => { const t = v.on + dt; if (t > now) return; const x = xOf(t), yy = yOf(y); i ? g.lineTo(x, yy) : g.moveTo(x, yy); });
      g.stroke(); g.setLineDash([]);
    }
    g.strokeStyle = '#141414'; g.lineWidth = 2.3; g.lineJoin = 'round'; g.beginPath();
    pts.forEach(([t, y], i) => { const x = xOf(t), yy = yOf(y); i ? g.lineTo(x, yy) : g.moveTo(x, yy); }); g.stroke();
    // a label on the last whole beat
    if (st.label) {
      const v = S.log.vent.filter((x) => x.on < now - 650).pop();
      if (v) {
        const seg = (a, b) => pts.filter(([t]) => t >= v.on + a && t <= v.on + b);
        const w = st.label[0] === 'T' ? seg(150, 520) : st.label[0] === 'QRS' ? seg(-10, 140) : seg(-230, -40);
        const pk = st.label[0] === 'P' ? w[Math.floor(w.length / 2)] : w.reduce((m, p) => (p[1] > m[1] ? p : m), w[0]);
        if (pk) {
          const px = xOf(pk[0]), py = yOf(pk[1]), ty = Math.max(TOP + 30, py - 44);
          g.strokeStyle = '#c2304f'; g.lineWidth = 2.4;
          g.beginPath(); g.moveTo(px, py - 8); g.lineTo(px, ty + 6); g.stroke();
          g.beginPath(); g.moveTo(px - 6, py - 16); g.lineTo(px, py - 7); g.lineTo(px + 6, py - 16); g.stroke();
          g.font = "700 17px 'IBM Plex Sans', sans-serif"; const tw = g.measureText(st.label[1]).width + 18;
          const bx = Math.min(Math.max(px - tw / 2, X0 + 6), X1 - tw - 6);
          g.fillStyle = '#0b131a'; g.beginPath(); g.roundRect(bx, ty - 22, tw, 28, 7); g.fill();
          g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText(st.label[1], bx + 9, ty - 2);
        }
      }
    }
    g.restore();
    // the lead's name, as on our strips
    g.fillStyle = '#5b2430'; g.font = "700 20px 'IBM Plex Sans Condensed', sans-serif"; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillText('II', X0 + 10, TOP + 24);
    // the K+ readout (a teaching card below the strip)
    const kc = col[st.kc], blink = st.kc === 2 && Math.floor(st.t * 2.5) % 2 === 0;
    g.fillStyle = '#121c26'; g.beginPath(); g.roundRect(X0, 292, X1 - X0, 80, 12); g.fill();
    g.strokeStyle = kc; g.lineWidth = 2; g.globalAlpha = 0.7; g.stroke(); g.globalAlpha = 1;
    g.textAlign = 'left'; g.font = "700 24px 'IBM Plex Sans', sans-serif"; g.fillStyle = '#d6e0e8'; g.fillText('Potassium', X0 + 18, 330);
    g.font = "500 16px 'IBM Plex Sans', sans-serif"; g.fillStyle = '#8fa4b3'; g.fillText('mmol/L', X0 + 18, 354);
    g.textAlign = 'right'; g.font = "700 66px 'IBM Plex Sans Condensed', sans-serif"; g.fillStyle = blink ? 'rgba(229,72,77,0.55)' : kc;
    g.fillText(st.ask ? '?' : st.k.toFixed(1), X1 - 18, 358);
    // the card: what comes next (text only)
    if (st.card > 0) {
      g.globalAlpha = st.card; g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(30, 100, 372, 86, 14); g.fill();
      g.strokeStyle = '#e5484d'; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = "700 21px 'IBM Plex Sans Condensed', sans-serif";
      const [l1, l2] = st.cardText.split(': '); g.fillText(l1 + ':', 216, 135); g.fillStyle = '#ff7a7e'; g.font = "700 25px 'IBM Plex Sans Condensed', sans-serif"; g.fillText(l2, 216, 168);
      g.globalAlpha = 1;
    }
  };
};

async function recordTake(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?app&noworker#r=72');
  await pg.waitForFunction(() => window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 });
  // the 3D view in the top half only; the monitor below it
  await pg.addStyleTag({ content: `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
    body > *:not(#split):not(#mon) { visibility: hidden !important; } #split > *:not(#pane3d) { visibility: hidden !important; }
    #pane3d { position: fixed !important; left: 0 !important; top: 0 !important; width: 100vw !important; height: 50vh !important; visibility: visible !important; z-index: 5;
      border-radius: 0 !important; margin: 0 !important; border: 0 !important; background: #0b131a !important; }
    #pane3d > *:not(#c3d) { display: none !important; } #c3d { width: 100% !important; height: 100% !important; }
    #mon { position: fixed; left: 0; top: 50vh; width: 100vw; height: 50vh; z-index: 6; visibility: visible !important; }` });
  await pg.evaluate(() => Promise.all(["700 24px 'IBM Plex Sans'", "500 16px 'IBM Plex Sans'", "700 66px 'IBM Plex Sans Condensed'"].map((f) => document.fonts.load(f))));
  await pg.waitForTimeout(800);
  await pg.evaluate(() => { const T = window.ECGStudioApp.tour; T.closeAll(); T.cut4(); });
  await pg.waitForTimeout(1500);
  await pg.evaluate(MONITOR_JS);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    const C = window.ECGStudioApp.tour.controls(), cam = C.object, V = window.THREE.Vector3;
    const off0 = cam.position.clone().sub(C.target), up = cam.up.clone(), side = new V().crossVectors(up, off0).normalize();
    window.__cam = (az, el, dist) => {
      const off = off0.clone().applyAxisAngle(side, -el * Math.PI / 180).applyAxisAngle(up, az * Math.PI / 180).multiplyScalar(dist);
      cam.position.copy(C.target).add(off); cam.up.copy(up); C.update(); cam.lookAt(C.target); C.dispatchEvent({ type: 'change' });
    };
    window.__step = (dt, camv) => { window.__t += dt; if (camv) window.__cam(...camv); const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt, camv) => pg.evaluate(([dt, camv]) => window.__step(dt, camv), [dt, camv]);
  for (let i = 0; i < 260; i++) await step(1000 / 32, lerpKeys(HEART, 0));   // 8 s of sinus first (steps under 34 ms: full quality)
  await pg.evaluate(() => window.__takeGhost());
  const cdp = await ctx.newCDPSession(pg), n = Math.round(TAKE * FPS);
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  let stage = 0;
  for (let f = 0; f < n; f++) {
    const t = f / FPS;
    const want = STAGES.filter((s) => t >= s[0]).pop()[2];
    if (want !== stage) { stage = want; await pg.evaluate((lv) => window.ECGStudioApp.sim.setElectrolyte('hyperK', lv), stage); console.log(`  hyperK ${stage} at ${t.toFixed(2)} s`); }
    await step(1000 / FPS, lerpKeys(HEART, t));
    const [k, kc] = kAt(t), lab = LABELS.find((l) => t >= l[0] && t < l[1]);
    const card = t < CARD[0] || t > CARD[1] ? 0 : Math.min(1, (t - CARD[0]) / 0.25, (CARD[1] - t) / 0.25);
    await pg.evaluate((st) => window.__monitor(st), { t, k, kc, ask: t >= ASK, ghost: t >= GHOST, label: lab ? [lab[2], lab[3]] : null, card, cardText: CARD[2] });
    const [z, cx, cy] = lerpKeys(CAM, t), clip = clipOf(z, cx, cy);
    if (PREVIEW) { if (PREVIEW.some((x) => Math.round(x * FPS) === f)) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(out, `still-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64')); } if (f > Math.max(...PREVIEW) * FPS) break; continue; }
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip });
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (f % (FPS * 2) === 0) console.log(`  take ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  await ctx.close();
}

const CAP_CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; top: 150px; transform: translateX(-50%); width: max-content; max-width: 920px; text-align: center; }
.cap b { display: inline-block; padding: 26px 44px 30px; border-radius: 28px; background: rgba(9,15,22,0.88); font: 700 64px/1.12 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.4); text-wrap: balance; }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (PREVIEW || !SKIP || !fs.existsSync(f('potassium-take.mp4'))) {
    const tmpPage = path.join(root, '.rec-index.html');
    fs.writeFileSync(tmpPage, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
    try { await recordTake(browser, 'file://' + tmpPage, f('potassium-take.mp4')); } finally { fs.rmSync(tmpPage, { force: true }); }
  }
  if (PREVIEW) { await browser.close(); console.log('stills in', out); return; }
  if (!VOICE || !VOICE_END) throw new Error('give the voice files: node tools/promo_potassium.js <outdir> <voice-main.wav> <voice-end.wav>');
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const tmp = fs.mkdtempSync(path.join(out, '.k-')), ov = [];
  for (const [i, [t0, t1, text]] of LINES.entries()) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap"><b>${text}</b></div></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const next = LINES[i + 1], end = Math.min(next ? next[0] - 0.05 : TOTAL, t1 + 0.45);
    const fc = path.join(tmp, `cap${i}.png`); await page.screenshot({ path: fc, omitBackground: true }); ov.push([fc, t0 - 0.05, end]);
  }
  const sdir = path.join(tmp, 'end'); fs.mkdirSync(sdir);
  await renderEnd(page, sdir, Math.round((END + XF) * FPS), FPS, XF * 0.5);
  await browser.close();
  const a = ['-y', '-loglevel', 'error', '-i', f('potassium-take.mp4'), '-framerate', String(FPS), '-i', path.join(sdir, 'e%04d.png')];
  for (const [fc, t0, t1] of ov) a.push('-loop', '1', '-framerate', String(FPS), '-t', String(t1 - t0), '-i', fc);
  const vi = ov.length + 2; a.push('-i', VOICE, '-i', VOICE_END);
  const tb = `settb=1/${FPS},fps=${FPS}`;
  const g = [`[0:v]setsar=1,${tb}[h]`, `[1:v]format=yuv420p,setsar=1,${tb}[e]`, `[h][e]xfade=transition=zoomin:duration=${XF}:offset=${(TAKE - XF).toFixed(3)}[x]`];
  let v = '[x]';
  ov.forEach(([, t0, t1], j) => {
    const d = t1 - t0;
    g.push(`[${j + 2}:v]format=rgba,fade=t=in:st=0:d=0.15:alpha=1,fade=t=out:st=${Math.max(0, d - 0.15)}:d=0.15:alpha=1,setpts=PTS-STARTPTS+${t0}/TB[o${j}]`);
    g.push(`${v}[o${j}]overlay=x=0:y=0:eof_action=pass[v${j}]`); v = `[v${j}]`;
  });
  g.push(`${v}format=yuv420p[vout]`);
  g.push(`[${vi}:a]adelay=${Math.round(LEAD * 1000)}:all=1[a1]`, `[${vi + 1}:a]adelay=${Math.round(END_VOICE * 1000)}:all=1[a2]`,
    `[a1][a2]amix=inputs=2:normalize=0:duration=longest,apad[aout]`);
  const final = f('ecgstudio-potassium.mp4');
  a.push('-filter_complex', g.join(';'), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '160k', '-t', TOTAL.toFixed(3), '-movflags', '+faststart', final);
  execFileSync('ffmpeg', a, { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(final, TOTAL.toFixed(1) + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
