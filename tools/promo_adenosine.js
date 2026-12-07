// "The drug that stops your heart on purpose": a ~12 s silent portrait promo (1080x1920, 60 fps) for TikTok / Shorts /
// Reels. AVNRT at ~174 bpm in the four-chamber cut (the conduction system drawn), then adenosine (the app's own
// Adenosine button: Sim.giveAdenosine, a transient complete AV-nodal block after ~1 s): the circuit through the AV node
// breaks, the ventricles stand still for ~3.5 s (lone P waves on the strip) and sinus rhythm returns by itself. The AV
// node is circled while the block lasts (a video annotation: the app tints the background but does not mark the node).
// Below the heart: our standard lead II strip drawn live from the same simulation; a heart-rate readout that turns into
// a pause stopwatch. Text only (captions composited with ffmpeg), a small ECG Studio mark, no end screen.
//   node tools/promo_adenosine.js <outdir> [--skip-take]          (~15 min; --skip-take reuses the recorded take)
//   ADENO_PREVIEW=1,3.5,5.5,8,11 node tools/promo_adenosine.js <outdir>   (stills, no video)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { logoSvg, ease } = require('./promo_logo.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.ADENO_PREVIEW ? process.env.ADENO_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4, TOTAL = 12.0;
const DOSE = 3.0;                  // the Adenosine button (video time); the block starts ~1 s later (adenosineDelay)

// captions [t0, t1, text, class]; the times of the pause and the restart are read from the simulation (meta.json)
const CAPTIONS = (m) => [
  [0.1, DOSE - 0.1, 'This heart is beating <em>174</em> times a minute.'],
  [DOSE, m.restart - 0.15, 'The fix? A drug that stops conduction in the heart.'],
  [m.restart + 0.1, 10.6, '…and the heart restarts with a normal rhythm.'],
  [10.6, TOTAL, 'Simulated live in ECG Studio', 'small'],
];
// the capture: [t, zoom, cx, cy] (CSS px of the page), eased; a small shake on each beat while the SVT runs
const CAM = [[0, 1.0, 216, 384], [TOTAL, 1.0, 216, 384]];   // (the whole frame stays in view: the strip matters in the pause; the motion is the 3D camera's)
// the heart's camera relative to the four-chamber cut: [t, azimuth°, elevation°, distance]
const HEART = [[0, -8, 2, 0.84], [DOSE, -3, 1, 0.82], [4.0, -1, 0, 0.82], [7.1, 4, -1, 0.7], [7.9, 6, -1, 0.8], [TOTAL, 9, -2, 0.82]];   // (a slow push-in through the pause, a pull back as it restarts)

const lerp = (a, b, u) => a + (b - a) * u;
const keys = (ks, t) => { const k = ks.findIndex((c) => c[0] > t); if (k < 0) return ks[ks.length - 1].slice(1); if (k === 0) return ks[0].slice(1);
  const a = ks[k - 1], b = ks[k], u = ease((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const clipOf = (z, cx, cy) => { const w = VW / z, h = VH / z; return { x: Math.min(Math.max(cx - w / 2, 0), VW - w), y: Math.min(Math.max(cy - h / 2, 0), VH - h), width: w, height: h, scale: PREVIEW ? z : OUT * z }; };

// the page's overlay: the strip (lead II, ECG paper, 25 mm/s, 10 mm/mV, scrolling), the rate readout, the AV-node callout,
// the adenosine pill and the ECG Studio mark; drawn in the page so the capture's zoom keeps them sharp
const OVERLAY_JS = (logo) => {
  const S = window.ECGStudioApp.sim, dpr = 4, mk = (id, h, top) => { const c = document.createElement('canvas'); c.id = id; c.width = 432 * dpr; c.height = h * dpr; c.style.cssText = `position:fixed;left:0;top:${top}px;width:432px;height:${h}px;z-index:9;visibility:visible`; document.body.appendChild(c); const g = c.getContext('2d'); g.scale(dpr, dpr); return g; };
  const strip = mk('strip', 150, 556), over = mk('over', 556, 0);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[1]]); if (buf.length > 9000) buf.splice(0, 3000); });
  const mark = document.createElement('div'); mark.id = 'ecgMark'; mark.innerHTML = `<div style="width:26px;height:26px">${logo}</div><b>ECG <span style="color:#ef5b7a">Studio</span></b>`;
  mark.style.cssText = "position:fixed;right:12px;top:12px;z-index:10;display:flex;align-items:center;gap:6px;font:700 15px 'IBM Plex Sans Condensed',sans-serif;color:#fff;opacity:0.9;visibility:visible";
  mark.querySelector('svg').setAttribute('width', '26'); mark.querySelector('svg').setAttribute('height', '26');
  document.body.appendChild(mark);
  window.__overlay = (st) => {
    const now = S.t;
    // the strip
    { const g = strip, X0 = 14, X1 = 418, TOP = 6, H = 136, MS = 3000, MM = (X1 - X0) / (MS / 40), PX = (X1 - X0) / MS, BASE = TOP + H * 0.66, MV = 10 * MM;
      g.clearRect(0, 0, 432, 150); g.save(); g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip();
      g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
      const off = (now / 40) % 1;
      for (let i = -1, x; (x = X1 - (i + off) * MM) >= X0 - 1; i++) { const m = Math.floor(now / 40) - i; g.strokeStyle = m % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = m % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke(); }
      for (let i = -40; i <= 40; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
      g.strokeStyle = '#141414'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath();
      buf.filter(([t]) => t > now - MS - 20).forEach(([t, y], i) => { const x = X1 - (now - t) * PX, yy = BASE - y * MV; i ? g.lineTo(x, yy) : g.moveTo(x, yy); }); g.stroke();
      g.restore(); g.fillStyle = '#5b2430'; g.font = "700 18px 'IBM Plex Sans Condensed'"; g.fillText('II', X0 + 10, TOP + 22); }
    // the overlay over the heart: the rate (or the pause stopwatch), the adenosine pill, the AV-node callout, the flash
    const g = over; g.clearRect(0, 0, 432, 556);
    if (st.flash > 0) { g.fillStyle = `rgba(255,255,255,${st.flash})`; g.fillRect(0, 0, 432, 556); }
    const V = S.log.vent.filter((v) => v.on <= now), last = V[V.length - 1], prev = V[V.length - 2];
    const rr = last && prev ? last.on - prev.on : 800, gap = last ? now - last.on : 0, paused = st.pauseOn && gap > Math.max(700, rr * 1.25);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const settling = !paused && rr > 1500, rate = paused ? '0' : settling ? '—' : String(Math.round(60000 / rr)), col = paused ? '#38c6e8' : settling ? '#d6e0e8' : +rate > 120 ? '#ff5d73' : '#2fbf71';   // (the first beat after the pause: no rate until the next)
    const pulse = !paused && last ? Math.max(0, 1 - (now - last.on) / 220) : 0;
    g.font = `700 ${Math.round(64 + pulse * 6)}px 'IBM Plex Sans Condensed'`; g.fillStyle = col; g.fillText(rate, 40, 528);
    const w = g.measureText(rate).width; g.font = "600 20px 'IBM Plex Sans'"; g.fillStyle = '#d6e0e8'; g.fillText('bpm', 48 + w, 528);
    if (paused) { const bw = g.measureText('bpm').width; g.font = "700 22px 'IBM Plex Sans'"; g.fillStyle = '#38c6e8'; g.fillText(`·  pause ${(gap / 1000).toFixed(1)} s`, 58 + w + bw, 528); }
    if (st.pill > 0) {
      g.globalAlpha = st.pill; const x = 40 - (1 - st.pill) * 40, y = 418;
      g.fillStyle = 'rgba(11,19,26,0.85)'; g.beginPath(); g.roundRect(x, y - 24, 150, 34, 17); g.fill(); g.strokeStyle = '#38c6e8'; g.lineWidth = 2; g.stroke();
      // (a syringe)
      g.save(); g.translate(x + 22, y - 7); g.rotate(-0.6); g.strokeStyle = '#38c6e8'; g.lineWidth = 2.2; g.strokeRect(-8, -4, 16, 8); g.beginPath(); g.moveTo(8, 0); g.lineTo(15, 0); g.moveTo(-8, 0); g.lineTo(-13, 0); g.moveTo(-13, -5); g.lineTo(-13, 5); g.stroke(); g.restore();
      g.font = "700 17px 'IBM Plex Sans'"; g.fillStyle = '#fff'; g.fillText('Adenosine', x + 42, y - 1); g.globalAlpha = 1;
    }
    if (st.block > 0) {
      const p = window.ECGStudioApp.tour.conductionSpot('AVN'); window.__avn = p;
      if (p) {
        const r = 17, c = Math.min(1, st.block / 0.4), l = Math.max(0, Math.min(1, (st.block - 0.3) / 0.3)), tx = Math.max(0, Math.min(1, (st.block - 0.45) / 0.3)), k = st.blockFade;
        const lx = Math.max(60, p.x - 150), ly = p.y - 110, len = Math.hypot(lx - p.x, ly - p.y), ux = (lx - p.x) / len, uy = (ly - p.y) / len;
        const ex = p.x + ux * r, ey = p.y + uy * r, a0 = Math.atan2(uy, ux);
        g.globalAlpha = k; g.lineCap = 'round';
        for (const [colr, wd] of [['rgba(255,255,255,0.85)', 8], ['#ef5b7a', 4]]) {
          g.strokeStyle = colr; g.lineWidth = wd; g.beginPath(); g.arc(p.x, p.y, r, a0, a0 + c * Math.PI * 2); g.stroke();
          if (l > 0) { g.lineWidth = wd - 1; g.beginPath(); g.moveTo(ex, ey); g.lineTo(lerp(ex, lx, l), lerp(ey, ly, l)); g.stroke(); }
        }
        if (c >= 1) { g.strokeStyle = '#ef5b7a'; g.lineWidth = 3.5; g.beginPath(); g.moveTo(p.x - r * 0.62, p.y + r * 0.62); g.lineTo(p.x + r * 0.62, p.y - r * 0.62); g.stroke(); }   // (the "blocked" bar)
        if (tx > 0) { g.globalAlpha = k * tx; g.font = "700 22px 'IBM Plex Sans Condensed'"; const tw = g.measureText('AV node blocked').width;
          const bx = Math.max(12, Math.min(lx - (tw + 20) / 2, 420 - tw - 20)); g.fillStyle = 'rgba(11,19,26,0.85)'; g.beginPath(); g.roundRect(bx, ly - 40, tw + 20, 34, 9); g.fill();
          g.fillStyle = '#fff'; g.fillText('AV node blocked', bx + 10, ly - 15); }
        g.globalAlpha = 1;
        function lerp(a, b, u) { return a + (b - a) * u; }
      }
    }
  };
};

async function recordTake(browser, url, file, metaFile) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?app&noworker#r=72&a=avnrt');   // (the app's own AVNRT: induced by a premature beat into a dual AV-nodal pathway)
  await pg.waitForFunction(() => window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 });
  // the 3D view only, filling the page down to the strip (captions above it are composited later)
  await pg.addStyleTag({ content: `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
    body { background: #0b131a !important; } body > *:not(#split) { visibility: hidden !important; } #split > *:not(#pane3d) { visibility: hidden !important; }
    #pane3d { position: fixed !important; left: 0 !important; top: 0 !important; width: 100vw !important; height: 556px !important; visibility: visible !important; z-index: 5;
      border-radius: 0 !important; margin: 0 !important; border: 0 !important; }
    #pane3d > *:not(#c3d) { display: none !important; } #c3d { width: 100% !important; height: 100% !important; }
    body > #strip, body > #over, body > #ecgMark, #ecgMark * { visibility: visible !important; }` });   // (the overlays: exempt from the hiding rule)
  await pg.evaluate(() => Promise.all(["700 64px 'IBM Plex Sans Condensed'", "600 20px 'IBM Plex Sans'", "700 17px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  await pg.waitForTimeout(800);
  await pg.evaluate(() => { const T = window.ECGStudioApp.tour; T.closeAll(); T.cut4(); });
  await pg.waitForTimeout(1200);
  await pg.evaluate(OVERLAY_JS, logoSvg(9));
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    const C = window.ECGStudioApp.tour.controls(), cam = C.object, V = window.THREE.Vector3;
    const off0 = cam.position.clone().sub(C.target), up = cam.up.clone(), side = new V().crossVectors(up, off0).normalize();
    window.__cam = (az, el, dist) => { const off = off0.clone().applyAxisAngle(side, -el * Math.PI / 180).applyAxisAngle(up, az * Math.PI / 180).multiplyScalar(dist);
      cam.position.copy(C.target).add(off); cam.up.copy(up); C.update(); cam.lookAt(C.target); C.dispatchEvent({ type: 'change' }); };
    window.__step = (dt, camv) => { window.__t += dt; if (camv) window.__cam(...camv); const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt, c) => pg.evaluate(([dt, c]) => window.__step(dt, c), [dt, c]);
  // (pre-roll: the induction and a few seconds of the tachycardia)
  for (let i = 0; i < 400; i++) await step(1000 / 32, keys(HEART, 0));
  const rate = await pg.evaluate(() => { const V = window.ECGStudioApp.sim.log.vent.slice(-6); return 60000 / ((V[V.length - 1].on - V[0].on) / (V.length - 1)); });
  console.log(`  AVNRT at ${Math.round(rate)} bpm`);
  if (rate < 140) throw new Error('AVNRT did not start');
  const cdp = await ctx.newCDPSession(pg), n = Math.round(TOTAL * FPS);
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  let dosed = false, blockOn = null, blockOff = null, restart = null, lastVentBefore = null;
  for (let f = 0; f < n; f++) {
    const t = f / FPS;
    if (!dosed && t >= DOSE) { dosed = true; await pg.evaluate(() => document.getElementById('btnAdeno').click()); }
    await step(1000 / FPS, keys(HEART, t));
    const s = await pg.evaluate(() => { const S = window.ECGStudioApp.sim, V = S.log.vent; return { t: S.t, ad: S.adenosine, last: V.length ? V[V.length - 1].on : 0 }; });
    if (s.ad && s.t >= s.ad.start && blockOn === null) blockOn = t;
    if (blockOn !== null && !s.ad && blockOff === null) blockOff = t;
    if (dosed && lastVentBefore === null && blockOn !== null) lastVentBefore = s.last;
    if (lastVentBefore !== null && restart === null && s.last > lastVentBefore + 1500) restart = t;
    const block = blockOn !== null && (blockOff === null || t < blockOff + 0.35) ? t - blockOn : 0, blockFade = blockOff === null ? 1 : Math.max(0, 1 - (t - blockOff) / 0.35);
    const flash = restart !== null ? Math.max(0, 0.28 * (1 - (t - restart) / 0.3)) : 0, pill = dosed ? Math.min(1, (t - DOSE) / 0.35) * (restart ? Math.max(0, 1 - (t - restart) / 0.4) : 1) : 0;
    await pg.evaluate((st) => window.__overlay(st), { block, blockFade, flash, pill, pauseOn: dosed });
    // the camera; a small shake on each fast beat
    let [z, cx, cy] = keys(CAM, t);
    if (!dosed || !blockOn) { const ph = (s.t - s.last) / 1000; if (ph < 0.12) { z += 0.012 * (1 - ph / 0.12); cy += 2.5 * Math.sin(ph * 80); } }
    const clip = clipOf(z, cx, cy);
    if (PREVIEW) { if (PREVIEW.some((x) => Math.round(x * FPS) === f)) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(out, `still-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64')); } if (f > Math.max(...PREVIEW) * FPS) break; continue; }
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip });
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (f % (FPS * 2) === 0) console.log(`  take ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  const meta = { blockOn, blockOff, restart: restart || 7.5 };
  console.log('  ', JSON.stringify(meta)); fs.writeFileSync(metaFile, JSON.stringify(meta));
  await ctx.close();
}

const CAP_CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; top: 110px; transform: translateX(-50%); width: max-content; max-width: 920px; text-align: center; }
.cap b { display: inline-block; padding: 26px 44px 30px; border-radius: 28px; background: rgba(9,15,22,0.88); font: 700 64px/1.12 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.4); text-wrap: balance; }
.cap b em { font-style: normal; color: #ff5d73; }
.cap.small { top: 1180px; } .cap.small b { font-size: 44px; padding: 18px 34px 22px; border-bottom-width: 6px; }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (PREVIEW || !SKIP || !fs.existsSync(f('adenosine-take.mp4'))) {
    const tmp = path.join(root, '.rec-index.html');
    fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8').split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
    try { await recordTake(browser, 'file://' + tmp, f('adenosine-take.mp4'), f('adenosine-meta.json')); } finally { fs.rmSync(tmp, { force: true }); }
  }
  if (PREVIEW) { await browser.close(); console.log('stills in', out); return; }
  const meta = JSON.parse(fs.readFileSync(f('adenosine-meta.json'), 'utf8'));
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const tmpd = fs.mkdtempSync(path.join(out, '.ad-')), ov = [];
  for (const [i, [t0, t1, text, cls]] of CAPTIONS(meta).entries()) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap ${cls || ''}"><b>${text}</b></div></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const fc = path.join(tmpd, `cap${i}.png`); await page.screenshot({ path: fc, omitBackground: true }); ov.push([fc, t0, t1]);
  }
  await browser.close();
  const a = ['-y', '-loglevel', 'error', '-i', f('adenosine-take.mp4')];
  for (const [fc, t0, t1] of ov) a.push('-loop', '1', '-framerate', String(FPS), '-t', String(t1 - t0), '-i', fc);
  a.push('-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo');
  const g = [`[0:v]setsar=1,settb=1/${FPS},fps=${FPS}[v]`]; let v = '[v]';
  ov.forEach(([, t0, t1], j) => {
    const d = t1 - t0;
    g.push(`[${j + 1}:v]format=rgba,fade=t=in:st=0:d=0.15:alpha=1,fade=t=out:st=${Math.max(0, d - 0.15)}:d=0.15:alpha=1,setpts=PTS-STARTPTS+${t0}/TB[o${j}]`);
    g.push(`${v}[o${j}]overlay=x=0:y='if(lt(t,${t0 + 0.2}),-40*(1-(t-${t0})/0.2),0)':eof_action=pass[c${j}]`); v = `[c${j}]`;
  });
  g.push(`${v}format=yuv420p[vout]`);
  const final = f('ecgstudio-adenosine.mp4');
  a.push('-filter_complex', g.join(';'), '-map', '[vout]', '-map', `${ov.length + 1}:a`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS), '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final);
  execFileSync('ffmpeg', a, { stdio: 'inherit' });
  fs.rmSync(tmpd, { recursive: true, force: true });
  console.log(final, TOTAL + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
