// "Heart blocks, made visible", part 1 (Wenckebach): a ~18 s silent portrait promo (1080x1920, 60 fps) of the course's
// lesson 8.2 "A gate that tires", recorded full screen on a phone: the Teach screen (the 3D heart, the AV node ringed,
// lead II with Mobitz I live), labels on the strip at each beat ("longer… dropped!", from the simulation's own atrial and
// ventricular times), the Predict screen answered with a pointer, the Explain card, a closing line. Captions composited
// with ffmpeg (the house style); a small ECG Studio mark; no end screen. The lesson is recorded unlocked (as a buyer sees
// it: a temporary copy of index.html with the purchase lock off and the canvas pixel-ratio caps raised).
//   node tools/promo_wenck.js <outdir> [--skip-take]          (~15 min; --skip-take reuses the recorded take)
//   WENCK_PREVIEW=1,4.6,11,14,16.5 node tools/promo_wenck.js <outdir>   (stills)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { logoSvg, ease } = require('./promo_logo.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.WENCK_PREVIEW ? process.env.WENCK_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4, TOTAL = 18.0;
const FIRST_DROP = 4.6;            // the first dropped beat lands here (video time); the next one ~5 s later
const TAPS = [[10.0, 'next'], [11.9, 'choiceA'], [12.45, 'check'], [13.5, 'next']];   // the pointer: Next → Predict, answer A, Check, Next → Explain
const CAPTIONS = [   // [t0, t1, html, top px]
  [0.1, 2.6, '<small>New: the interactive ECG course in ECG Studio</small>Watch the AV node get tired.', 175],
  [10.25, 12.4, 'Your turn: which one? 👀', 1190],
  [15.4, TOTAL, 'Next time, the block gets worse. Follow for part 2, or try it now at ecgstudio.app', 760],
];
// the capture's camera [t, zoom, cx, cy] (CSS px of the 432x768 page), eased; zooms stay ≤ 1.5 so the page stays sharp
const CAM = [[0, 1.12, 216, 300], [2.4, 1.05, 216, 330], [3.6, 1.32, 216, 560], [FIRST_DROP - 0.15, 1.32, 216, 575], [FIRST_DROP + 0.12, 1.5, 216, 590],
  [5.6, 1.5, 216, 590], [6.6, 1.15, 216, 470], [8.9, 1.2, 216, 520], [FIRST_DROP + 5.0 + 0.12, 1.42, 216, 585], [9.9, 1.0, 216, 384],
  [10.6, 1.0, 216, 384], [12.8, 1.08, 216, 260], [13.5, 1.0, 216, 384], [16.0, 1.0, 216, 384], [TOTAL, 1.0, 216, 384]];

const lerp = (a, b, u) => a + (b - a) * u;
const keys = (ks, t) => { const k = ks.findIndex((c) => c[0] > t); if (k < 0) return ks[ks.length - 1].slice(1); if (k === 0) return ks[0].slice(1);
  const a = ks[k - 1], b = ks[k], u = ease((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const clipOf = (z, cx, cy) => { const w = VW / z, h = VH / z; return { x: Math.min(Math.max(cx - w / 2, 0), VW - w), y: Math.min(Math.max(cy - h / 2, 0), VH - h), width: w, height: h, scale: PREVIEW ? z : OUT * z }; };

// the overlay: labels on the lesson's strip (a 2.6 s sweep: a time's x is its place in the current or the last sweep),
// the pointer and its ripples, and the ECG Studio mark
const OVERLAY_JS = (logo) => {
  const S = window.ECGStudioApp.sim, dpr = 4, cv = document.createElement('canvas');
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const mark = document.createElement('div'); mark.innerHTML = `<div style="width:22px;height:22px">${logo}</div><b>ECG <span style="color:#ef5b7a">Studio</span></b>`;
  mark.style.cssText = "position:fixed;left:54px;top:12px;z-index:2147483647;display:flex;align-items:center;gap:5px;font:700 13px 'IBM Plex Sans Condensed',sans-serif;color:#fff;opacity:0.85;pointer-events:none";
  mark.querySelector('svg').setAttribute('width', '22'); mark.querySelector('svg').setAttribute('height', '22'); document.body.appendChild(mark);
  const WIN = 2600, ERASE = 120;
  window.__overlay = (st) => {
    g.clearRect(0, 0, 432, 768);
    const strip = st.labels && document.querySelector('#learn canvas.l-strip');
    if (strip && strip.isConnected) {
      const r = strip.getBoundingClientRect(), now = S.t, ws = Math.floor(now / WIN) * WIN;
      const xOf = (t) => (t > now || t < now - WIN + ERASE ? null : r.x + ((t >= ws ? t - ws : t - ws + WIN) / WIN) * r.width);
      const V = S.log.vent, Aa = S.log.atrial.filter((a) => a.on > now - WIN - 600 && a.on <= now);
      let prevPR = null;
      // (each P wave: conducted (its PR, longer than the last) or dropped)
      const all = S.log.atrial.filter((a) => a.on > now - WIN - 6000 && a.on <= now);
      const prOf = (a) => { const v = V.find((x) => x.on > a.on && x.on < a.on + 700); return v ? v.on - a.on : null; };
      const prevMap = new Map(); for (let i = 0; i < all.length; i++) prevMap.set(all[i], i ? prOf(all[i - 1]) : null);
      g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      for (const a of Aa) {
        if (a.on < (window.__labelFrom || 0)) continue;   // (only the beats after the hook)
        const pr = prOf(a), xa = xOf(a.on); if (xa === null) continue;
        const before = prevMap.get(a), yb = r.y + r.height - 14;
        if (pr === null) {
          if (now - a.on < 260) continue;   // (wait until the missing QRS is plain)
          const k = Math.min(1, (now - a.on - 260) / 180);
          g.globalAlpha = k; g.strokeStyle = '#e5484d'; g.lineWidth = 3; g.beginPath(); g.arc(xa + 12, r.y + r.height * 0.6, 22, 0, Math.PI * 2); g.stroke();
          g.font = "700 20px 'IBM Plex Sans Condensed'"; const tw = g.measureText('dropped!').width + 16;
          g.fillStyle = '#e5484d'; g.beginPath(); g.roundRect(xa + 12 - tw / 2, r.y + 6, tw, 28, 8); g.fill(); g.fillStyle = '#fff'; g.fillText('dropped!', xa + 12, r.y + 27); g.globalAlpha = 1;
          continue;
        }
        const xv = xOf(a.on + pr); if (xv === null) continue;
        const k = Math.min(1, (now - a.on - pr) / 160); if (k <= 0) continue;
        const word = before === null || pr < before ? 'reset' : 'longer';
        g.globalAlpha = k; g.strokeStyle = word === 'reset' ? '#2fbf71' : '#c2304f'; g.lineWidth = 2.6;
        g.beginPath(); g.moveTo(xa, yb - 6); g.lineTo(xa, yb); g.lineTo(xv, yb); g.lineTo(xv, yb - 6); g.stroke();
        g.font = "700 15px 'IBM Plex Sans Condensed'"; const tw = g.measureText(word).width + 12;
        g.fillStyle = word === 'reset' ? '#2fbf71' : '#c2304f'; g.beginPath(); g.roundRect((xa + xv) / 2 - tw / 2, yb - 30, tw, 21, 6); g.fill();
        g.fillStyle = '#fff'; g.fillText(word, (xa + xv) / 2, yb - 14); g.globalAlpha = 1;
      }
    }
    // the AV node's ring (as the lesson draws it: a white ring with a dark edge, and a pulse every 1.4 s)
    if (st.ring) {
      const p = window.ECGStudioApp.tour.conductionSpot('AVN');
      if (p) { const ph = (st.t % 1.4) / 1.4;
        g.lineWidth = 4.5; g.strokeStyle = 'rgba(0,0,0,0.45)'; g.beginPath(); g.arc(p.x, p.y, 20.5, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, 20.5, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1 - ph; g.lineWidth = 2; g.beginPath(); g.arc(p.x, p.y, 22 + ph * 14, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; }
    }
    // the pointer and its ripples
    for (const rp of st.rips) { g.globalAlpha = 1 - rp.k; g.strokeStyle = '#ffd23f'; g.lineWidth = 3; g.beginPath(); g.arc(rp.x, rp.y, 12 + 16 * rp.k, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; }
    if (st.ptr) { const { x, y } = st.ptr; g.save(); g.translate(x - 4, y - 3); g.scale(1.15, 1.15); g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 4;
      g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 1.6; g.lineJoin = 'round'; g.beginPath(); g.moveTo(3, 2); g.lineTo(18, 9.5); g.lineTo(11.5, 11.3); g.lineTo(9, 18); g.closePath(); g.fill(); g.shadowBlur = 0; g.stroke(); g.restore(); }
  };
  // the targets of the taps (page points)
  window.__target = (what) => {
    const c = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const btn = (txt) => [...document.querySelectorAll('#learn button')].find((x) => x.textContent.trim() === txt);
    if (what === 'next') return c(btn('Next'));
    if (what === 'check') return c(btn('Check'));
    if (what === 'choiceA') return c(document.querySelector('#learn .l-choice'));
    return null;
  };
};

async function recordTake(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 20px 'IBM Plex Sans Condensed'", "700 15px 'IBM Plex Sans Condensed'"].map((f) => document.fonts.load(f))));
  // (the lesson rings the AV node; in this headless browser that ring's position lookup leaves the 3D view black, so the
  // recording turns it off and draws the same ring itself, found as in promo_adenosine.js)
  await pg.evaluate(() => { const D = window.ECGLearn.data, u = (D.lessons || D).units.find((x) => x.id === 8), l = u.lessons.find((x) => x.id === '8.2'); for (const st of l.steps) if (st.heart) st.heart.ring = []; });
  await pg.evaluate(() => window.ECGLearn.start('8.2', 1));   // (the Teach screen: Wenckebach running)
  await pg.waitForTimeout(1500);
  await pg.evaluate(OVERLAY_JS, logoSvg(9));
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt) => pg.evaluate((dt) => window.__step(dt), dt);
  for (let i = 0; i < 260; i++) await step(1000 / 32);   // (a few cycles first, in small steps: full quality)
  // align: the next dropped beat (a P wave with no QRS; one every 6 beats) lands at FIRST_DROP
  const drops = await pg.evaluate(() => { const S = window.ECGStudioApp.sim, V = S.log.vent; return S.log.atrial.filter((a) => !V.some((v) => v.on > a.on && v.on < a.on + 700) && a.on < S.t - 700).map((a) => a.on).slice(-2).concat([S.t]); });
  const [d1, d2, now0] = drops.length >= 3 ? drops : [null, drops[0], drops[1]];
  const period = d1 ? d2 - d1 : 5000;
  let next = d2 + period; while (next - now0 < FIRST_DROP * 1000 + 300) next += period;
  const wait = next - now0 - FIRST_DROP * 1000;
  for (let left = wait; left > 0; left -= 1000 / 32) await step(Math.min(1000 / 32, left));
  console.log(`  Wenckebach cycle ${Math.round(period)} ms; first drop aligned to ${FIRST_DROP} s`);
  await pg.evaluate((ms) => { window.__labelFrom = window.ECGStudioApp.sim.t + ms; }, 1800);   // (labels from the cycle the video shows)
  const cdp = await ctx.newCDPSession(pg), n = Math.round(TOTAL * FPS);
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  let done = 0, ptr = null, from = null, dest = null;
  const ripples = [];
  for (let f = 0; f < n; f++) {
    const t = f / FPS, nx = TAPS[done];
    if (nx && t >= nx[0] - 0.6) {
      if (!dest) { dest = await pg.evaluate((w) => window.__target(w), nx[1]); from = ptr || { x: VW * 0.88, y: VH * 0.96 }; dest = dest ? { ...dest, t0: t } : null; }
      if (dest) { const u = ease(Math.min(1, (t - dest.t0) / Math.max(0.05, nx[0] - dest.t0))); ptr = { x: lerp(from.x, dest.x, u), y: lerp(from.y, dest.y, u) }; }
      if (t >= nx[0]) { if (dest) { await pg.touchscreen.tap(dest.x, dest.y); ripples.push({ x: dest.x, y: dest.y, t }); } else console.log('  WARNING: no target for', nx[1]); done++; dest = null; }
    }
    await step(1000 / FPS);
    const showPtr = t > TAPS[0][0] - 0.8 && t < TAPS[TAPS.length - 1][0] + 0.5;
    await pg.evaluate((st) => window.__overlay(st), { labels: t < TAPS[0][0] + 0.1, ring: t < TAPS[0][0] + 0.1, t, ptr: showPtr ? ptr : null, rips: ripples.filter((r) => t - r.t < 0.4).map((r) => ({ x: r.x, y: r.y, k: (t - r.t) / 0.4 })) });
    const [z, cx, cy] = keys(CAM, t), clip = clipOf(z, cx, cy);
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
.cap { position: absolute; left: 50%; transform: translateX(-50%); width: max-content; max-width: 920px; text-align: center; }
.cap b { display: inline-block; padding: 26px 44px 30px; border-radius: 28px; background: rgba(9,15,22,0.9); font: 700 62px/1.12 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.45); text-wrap: balance; }
.cap b small { display: block; font: 600 34px/1.2 'IBM Plex Sans', sans-serif; color: #ff8fa5; margin-bottom: 10px; }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (PREVIEW || !SKIP || !fs.existsSync(f('wenck-take.mp4'))) {
    const tmp = path.join(root, '.rec-index.html');
    fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace('PREMIUM_LIVE = true', 'PREMIUM_LIVE = false')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
    try { await recordTake(browser, 'file://' + tmp, f('wenck-take.mp4')); } finally { fs.rmSync(tmp, { force: true }); }
  }
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const tmpd = fs.mkdtempSync(path.join(out, '.wk-')), ov = [];
  for (const [i, [t0, t1, html, top]] of CAPTIONS.entries()) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap" style="top:${top}px"><b>${html}</b></div></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const fc = path.join(tmpd, `cap${i}.png`); await page.screenshot({ path: fc, omitBackground: true }); ov.push([fc, t0, t1]);
    if (PREVIEW) fs.copyFileSync(fc, f(`cap${i}.png`));
  }
  await browser.close();
  if (PREVIEW) { fs.rmSync(tmpd, { recursive: true, force: true }); console.log('stills in', out); return; }
  const a = ['-y', '-loglevel', 'error', '-i', f('wenck-take.mp4')];
  for (const [fc, t0, t1] of ov) a.push('-loop', '1', '-framerate', String(FPS), '-t', String(t1 - t0), '-i', fc);
  a.push('-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo');
  const g = [`[0:v]setsar=1,settb=1/${FPS},fps=${FPS}[v]`]; let v = '[v]';
  ov.forEach(([, t0, t1], j) => {
    const d = t1 - t0;
    g.push(`[${j + 1}:v]format=rgba,fade=t=in:st=0:d=0.15:alpha=1,fade=t=out:st=${Math.max(0, d - 0.15)}:d=0.15:alpha=1,setpts=PTS-STARTPTS+${t0}/TB[o${j}]`);
    g.push(`${v}[o${j}]overlay=x=0:y='if(lt(t,${t0 + 0.2}),-40*(1-(t-${t0})/0.2),0)':eof_action=pass[c${j}]`); v = `[c${j}]`;
  });
  g.push(`${v}format=yuv420p[vout]`);
  const final = f('ecgstudio-wenckebach.mp4');
  a.push('-filter_complex', g.join(';'), '-map', '[vout]', '-map', `${ov.length + 1}:a`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS), '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final);
  execFileSync('ffmpeg', a, { stdio: 'inherit' });
  fs.rmSync(tmpd, { recursive: true, force: true });
  console.log(final, TOTAL + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
