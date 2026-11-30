// "This one fooled me": a ~26 s portrait promo (1080x1920, 60 fps) of Training, cut to the author's voice-over. A hard
// ECG (Wellens type A, a fixed recipe) is read in Training on a phone: an on-screen pointer taps Train, types, picks
// suggestions and submits a wrong answer (non-specific ST-T); the result marks Wellens missed and boxes V2–V3; "Model"
// cuts to the 3D heart with the lesion's site marked (a video annotation: the simulator models Wellens as a reperfused
// proximal LAD lesion and does not draw it); back to V2–V3; the end screen. The camera zooms at capture (pages drawn at
// 4x), captions and flashes are composited with ffmpeg, the voice-over is laid under it.
//   node tools/promo_wellens.js <outdir> <voice.m4a> [--skip-take]     (~8 min; --skip-take reuses the recorded parts)
//   WELLENS_PREVIEW=1.0,4.5,13 node tools/promo_wellens.js <outdir>    (stills of the Training take, 1x, and of the heart)
// Training is recorded from a temporary copy of app/training.html with the purchase lock off (as an owner sees it) and a
// seeded progress (rating about 1750, so the advanced finding Wellens is asked, not just shown).
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { ease } = require('./promo_logo.js');
const { renderEnd } = require('./promo_end.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const VOICE = process.argv[3] && !process.argv[3].startsWith('--') ? path.resolve(process.argv[3]) : null;
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.WELLENS_PREVIEW ? process.env.WELLENS_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4;
const VOICE_AT = 0.9;            // the memo's first second is silence: the video starts this far into it
const CUT_IN = 17.4, SIM = 3.1, CUT_OUT = CUT_IN + SIM, TAKE = 22.3, END = 3.6, XF = 0.35, TOTAL = TAKE + END;
const RECIPE = { rhythm: 'sinus', rate: 72, seed: 11, abn: [{ k: 'wellensA' }] };

// voice-over (video time): let's try a hard one 0.3 · normal sinus rhythm 2.7 · no ST elevation 4.0 · no depression 5.4 ·
// but the ST segment looks funny 6.6–8.1 · let's go with non-specific ST changes 9.3–11.3 · wrong 12.6 · look how it
// highlights V2 and V3 13.6–15.8 · this is Wellens 16.3 · a warning sign of a nearly blocked LAD 17.9–20.3 · would you
// have caught it 21.0 · train on cases like this in ECG Studio 22.5–24.9

// the pointer's taps [t, target, act]: act false = a ripple only (the Model button: the cut does the rest)
const key = (c) => `#kbd [data-k="${c}"]`;
const TAPS = [
  [1.45, '#btnTrain'],
  [2.55, key('s')], [2.72, key('i')], [2.89, key('n')], [3.45, '#suggest button[data-id="sinus"]'],
  [9.1, key('n')], [9.27, key('o')], [9.44, key('n')], [10.15, '#suggest button[data-id="nsstt"]'],
  [10.85, '#submit'], [17.25, '#why', false],
];
const SWIPE = [6.15, 6.6];                  // a swipe to the chest leads
const PTR_ON = [[0.3, 11.2], [16.55, CUT_IN]];   // when the pointer shows
// the camera [t, zoom, anchor, fx, fy]: a point of an element's box (anchors measured in a rehearsal pass), eased
const CAM = [
  [0.0, 1.75, 'home', 0.3, 0.9], [0.7, 1.6, 'home', 0.35, 1.2], [1.2, 1.5, 'train', 0.5, 0.5], [1.55, 1.5, 'train', 0.5, 0.5],
  [2.0, 1.0, 'full'], [2.35, 1.2, 'answer', 0.45, 0.42], [3.55, 1.2, 'answer', 0.45, 0.42],
  [4.0, 2.3, 'ecg', 0.2, 0.38], [5.1, 2.3, 'ecg', 0.8, 0.38], [5.7, 2.1, 'ecg', 0.3, 0.62], [6.0, 2.1, 'ecg', 0.3, 0.62],
  [6.35, 1.2, 'ecg', 0.5, 0.5], [6.75, 1.2, 'ecg', 0.5, 0.5], [7.3, 1.8, 'ecg', 0.27, 0.42], [8.4, 1.95, 'ecg', 0.27, 0.42],
  [8.85, 1.2, 'answer', 0.45, 0.42], [10.45, 1.2, 'answer', 0.55, 0.42], [10.95, 1.0, 'full'], [12.5, 1.0, 'full'],
  [12.72, 1.9, 'result', 0.5, 0.5], [13.45, 1.9, 'result', 0.5, 0.5],
  [13.85, 1.9, 'ecg', 0.25, 0.5], [15.9, 2.25, 'ecg', 0.25, 0.5],
  [16.3, 1.8, 'rline', 0.5, 0.5], [16.85, 1.8, 'rline', 0.5, 0.5], [17.2, 1.7, 'why', 0.5, 0.5],
  [CUT_OUT, 2.0, 'ecg', 0.25, 0.5], [TAKE, 2.3, 'ecg', 0.25, 0.5],
];
// the heart (simulator-local time): [t, azimuth°, elevation°, distance, roll°] relative to the chest view (the LAD faces
// the camera at +55°) and the zoom [t, zoom, target] with target 'heart' or 'lad' (the lesion's screen point)
const HEART = [[0, 15, 14, 0.95, -12], [1.1, 55, 6, 0.78, 0], [SIM, 66, 2, 0.72, 4]];
const HZOOM = [[0, 1.0, 'heart'], [1.1, 1.6, 'lad'], [SIM, 1.85, 'lad']];
const RING = [0.55, SIM];   // the lesion's ring (simulator-local)
const CAPTIONS = [   // [t0, t1, text, class]
  [12.6, 13.6, 'WRONG', 'wrong'],
  [CUT_IN + 0.45, CUT_OUT - 0.1, 'Critical proximal LAD narrowing', 'low'],
  [CUT_OUT + 0.1, TAKE, 'Would you have caught it?', 'low'],
];
const FLASH = 12.62;

const lerp = (a, b, u) => a + (b - a) * u;
function keyAt(keys, t) {   // [a, b, u]: the keyframes around t and the eased fraction
  const k = keys.findIndex((c) => c[0] > t);
  if (k < 0) return [keys[keys.length - 1], keys[keys.length - 1], 0];
  if (k === 0) return [keys[0], keys[0], 0];
  const a = keys[k - 1], b = keys[k]; return [a, b, ease((t - a[0]) / (b[0] - a[0]))];
}
const clipOf = (z, cx, cy) => { const w = VW / z, h = VH / z; return { x: Math.min(Math.max(cx - w / 2, 0), VW - w), y: Math.min(Math.max(cy - h / 2, 0), VH - h), width: w, height: h, scale: PREVIEW ? z : OUT * z }; };   // (previews: about 432 px wide)

function encoder(file) {
  return spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
}
async function grab(cdp, ff, clip, still) {
  const r = await cdp.send('Page.captureScreenshot', { format: still ? 'png' : 'jpeg', quality: still ? undefined : 95, clip });
  if (still) { fs.writeFileSync(still, Buffer.from(r.data, 'base64')); return; }
  if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
}
const closeEnc = async (ff) => { if (!ff) return; ff.stdin.end(); await new Promise((r) => ff.on('close', r)); };

// the pointer and its tap ripples: page elements, so they zoom with the capture
const POINTER_JS = () => {
  const css = document.createElement('style');
  css.textContent = `#pPtr { position: fixed; left: 0; top: 0; width: 26px; height: 26px; z-index: 2147483647; pointer-events: none; display: none; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.6)); }
    .pRip { position: fixed; z-index: 2147483646; pointer-events: none; width: 44px; height: 44px; margin: -22px 0 0 -22px; border-radius: 50%;
      border: 3px solid #ffd23f; box-shadow: 0 0 14px rgba(255,210,63,0.8); display: none; }
    *, *::before, *::after { transition: none !important; animation: none !important; }`;
  document.head.appendChild(css);
  const ptr = document.createElement('div'); ptr.id = 'pPtr';
  ptr.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l15 7.5-6.5 1.8L9 18z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(ptr);
  window.__ptr = (x, y, on, press) => { ptr.style.display = on ? 'block' : 'none'; ptr.style.transform = `translate(${x - 4}px, ${y - 3}px) scale(${press ? 0.85 : 1})`; };
  window.__rip = (list) => {
    const els = document.querySelectorAll('.pRip');
    list.forEach((r, i) => {
      let e = els[i]; if (!e) { e = document.createElement('div'); e.className = 'pRip'; document.body.appendChild(e); }
      e.style.display = 'block'; e.style.left = r.x + 'px'; e.style.top = r.y + 'px'; e.style.transform = `scale(${0.4 + 1.1 * r.k})`; e.style.opacity = String(1 - r.k);
    });
    for (let i = list.length; i < els.length; i++) els[i].style.display = 'none';
  };
  window.__rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
};

async function openTraining(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true });
  await ctx.addInitScript(() => {
    // a seeded progress: about 1750 in every skill, a 23-day streak, 40 rated ECGs (the rating is no longer provisional)
    const sk = (r) => ({ r, rd: 70, v: 0.06 }), days = {}, now = Date.now();
    for (let i = 1; i <= 23; i++) days[new Date(now - i * 864e5).toISOString().slice(0, 10)] = { n: 3 };
    localStorage.setItem('ecgTraining.v1', JSON.stringify({ skills: { rhythm: sk(1768), conduction: sk(1752), ischemia: sk(1741), conditions: sk(1760) },
      hist: Array.from({ length: 40 }, () => ({ mode: 'train', rated: true, score: 0.9, keys: ['sinus'], title: 'Sinus rhythm', delta: 4, time: 30 })), reviews: [], days }));
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(url + '?app');
  await page.waitForFunction(() => window.ECGTraining && window.ECGTraining.gen.ready, null, { timeout: 180000 });
  await page.evaluate(POINTER_JS);
  // the Wellens ECG goes first in the queue (built by the page's own generator from the fixed recipe)
  await page.evaluate((recipe) => new Promise((res) => {
    const g = window.ECGTraining.gen, w = g.workers.filter((x) => x.ready)[0], req = ++g.req;
    g.cb[req] = (it) => { g.queue.unshift({ ...it, tag: '' }); res(); }; g.by[req] = w; w.busy++;
    w.w.postMessage({ type: 'build', recipe, req });
  }), RECIPE);
  await page.waitForTimeout(400);
  return { ctx, page, cdp: await ctx.newCDPSession(page) };
}
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const union = (rs) => { const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y)); return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y }; };
const tapAt = async (pg, sel) => { const r = await pg.evaluate((s) => window.__rect(s), sel); if (!r) { console.log('  WARNING: no', sel); return; } const c = centre(r); await pg.touchscreen.tap(c.x, c.y); };

// a rehearsal: the boxes of each anchor in the state it is filmed in
async function measure(pg) {
  const R = (s) => pg.evaluate((x) => window.__rect(x), s), A = {};
  A.home = union([await R('#hRating'), await R('#hStreak'), await R('#hTitle')].filter(Boolean).map((r) => ({ ...r, h: Math.max(r.h, 40) })));
  A.train = await R('#btnTrain');
  await tapAt(pg, '#btnTrain'); await pg.waitForTimeout(600);
  A.ecg = await R('#ecgView'); A.answer = union([await R('#answer'), await R('#kbd')]);
  for (const c of 'sin') await tapAt(pg, key(c)); await pg.waitForTimeout(150); await tapAt(pg, '#suggest button[data-id="sinus"]');
  for (const c of 'non') await tapAt(pg, key(c)); await pg.waitForTimeout(150); await tapAt(pg, '#suggest button[data-id="nsstt"]');
  await tapAt(pg, '#submit'); await pg.waitForTimeout(800);
  A.result = union([await R('.scorebar'), await R('#rchips')]); A.rline = await R('#rline'); A.why = await R('#why');
  A.full = { x: 0, y: 0, w: VW, h: VH };
  return A;
}

async function recordTraining(browser, url, file) {
  let P = await openTraining(browser, url);
  const A = await measure(P.page); await P.ctx.close();
  console.log('  anchors', Object.entries(A).map(([k, r]) => `${k} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.w)}x${Math.round(r.h)}`).join(' · '));
  P = await openTraining(browser, url);
  const pg = P.page, ff = PREVIEW ? null : encoder(file), n = Math.round(TAKE * FPS);
  const camAt = (t) => {
    const [a, b, u] = keyAt(CAM, t), pt = (k) => { const r = A[k[2]]; return { x: r.x + (k[3] === undefined ? 0.5 : k[3]) * r.w, y: r.y + (k[4] === undefined ? 0.5 : k[4]) * r.h }; };
    const pa = pt(a), pb = pt(b); return clipOf(lerp(a[1], b[1], u), lerp(pa.x, pb.x, u), lerp(pa.y, pb.y, u));
  };
  let ptr = { x: VW * 0.86, y: VH * 0.92 }, from = { ...ptr }, done = 0, dest = null, swiped = false;
  for (let f = 0; f < n; f++) {
    const t = f / FPS;
    // the pointer: glides to the next tap (at most 0.5 s before it), taps; the swipe drags across the ECG
    const next = TAPS[done];
    if (next && t >= next[0] - Math.min(0.5, next[0] - (done ? TAPS[done - 1][0] : 0) - 0.05)) {
      if (!dest) { const r = await pg.evaluate((s) => window.__rect(s), next[1]); dest = r ? centre(r) : ptr; from = { ...ptr }; dest.t0 = t; }
      const u = ease(Math.min(1, (t - dest.t0) / Math.max(0.05, next[0] - dest.t0)));
      ptr = { x: lerp(from.x, dest.x, u), y: lerp(from.y, dest.y, u) };
      if (t >= next[0]) {
        if (next[2] !== false) await pg.touchscreen.tap(dest.x, dest.y);
        done++; dest = null;
      }
    }
    if (t >= SWIPE[0] - 0.4 && t < SWIPE[1] + 0.05) {
      const e = A.ecg, s0 = { x: e.x + e.w * 0.82, y: e.y + e.h * 0.55 }, s1 = { x: e.x + e.w * 0.18, y: e.y + e.h * 0.55 };
      if (t < SWIPE[0]) { const u = ease((t - (SWIPE[0] - 0.4)) / 0.4); ptr = { x: lerp(ptr.x, s0.x, u), y: lerp(ptr.y, s0.y, u) }; }
      else {
        const u = ease(Math.min(1, (t - SWIPE[0]) / (SWIPE[1] - SWIPE[0]))); ptr = { x: lerp(s0.x, s1.x, u), y: lerp(s0.y, s1.y, u) };
        await pg.evaluate((u) => { document.getElementById('track').style.transform = `translateX(${-50 * u}%)`; }, u);
        if (u >= 1 && !swiped) { swiped = true; await pg.evaluate(() => window.ECGTraining.setPage(1, false)); }
      }
    }
    const on = PTR_ON.some(([a, b]) => t >= a && t < b), rips = [];
    for (const [tt, sel] of TAPS) if (t >= tt && t < tt + 0.4) { const r = await pg.evaluate((s) => window.__rect(s), sel); if (r) rips.push({ ...centre(r), k: (t - tt) / 0.4 }); }
    const press = TAPS.some(([tt]) => t >= tt - 0.04 && t < tt + 0.08);
    await pg.evaluate(([p, on, press, r]) => { window.__ptr(p.x, p.y, on, press); window.__rip(r); }, [ptr, on, press, rips]);
    const still = PREVIEW && PREVIEW.some((x) => Math.round(x * FPS) === f) ? path.join(out, `still-${t.toFixed(2)}.png`) : null;
    if (!PREVIEW || still) await grab(P.cdp, ff, camAt(t), still);
    if (PREVIEW && f > Math.max(...PREVIEW) * FPS) break;
    if (f % (FPS * 2) === 0) console.log(`  training ${t.toFixed(1)} s`);
  }
  await closeEnc(ff); await P.ctx.close();
}

// the heart: the simulator on the same scenario (the Model link), time stepped by hand, the lesion's site ringed
async function recordHeart(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?app&noworker#r=72&wellens=A');
  await pg.waitForFunction(() => window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 });
  // only the 3D view, full screen (as the app's own expanded view, without the buttons over it)
  await pg.addStyleTag({ content: `body > *:not(#split) { visibility: hidden !important; } #split > *:not(#pane3d) { visibility: hidden !important; }
    #pane3d { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; visibility: visible !important; z-index: 5;
      border-radius: 0 !important; margin: 0 !important; border: 0 !important; background: #0b131a !important; }
    #pane3d > *:not(#c3d) { display: none !important; } #c3d { width: 100% !important; height: 100% !important; }` });
  await pg.evaluate(() => { const T = window.ECGStudioApp.tour; T.closeAll(); T.outside(); });
  await pg.waitForTimeout(2500);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    const C = window.ECGStudioApp.tour.controls(), cam = C.object, V = window.THREE.Vector3;
    const off0 = cam.position.clone().sub(C.target), up = cam.up.clone(), side = new V().crossVectors(up, off0).normalize();
    window.__cam = (az, el, dist, roll) => {
      const off = off0.clone().applyAxisAngle(side, -el * Math.PI / 180).applyAxisAngle(up, az * Math.PI / 180).multiplyScalar(dist);
      cam.position.copy(C.target).add(off); cam.up.copy(up); C.update();
      cam.up.copy(up).applyAxisAngle(off.clone().normalize(), roll * Math.PI / 180); cam.lookAt(C.target); C.dispatchEvent({ type: 'change' });
    };
    window.__step = (dt, camv) => { window.__t += dt; if (camv) window.__cam(...camv); const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
    const css = document.createElement('style');
    css.textContent = `#lesRing#lesRing { position: fixed; z-index: 2147483646; pointer-events: none; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%;
      border: 3px solid #ffd23f; box-shadow: 0 0 12px rgba(255,210,63,0.9), inset 0 0 8px rgba(255,210,63,0.6); display: none; visibility: visible !important; }`;
    document.head.appendChild(css);
    const ring = document.createElement('div'); ring.id = 'lesRing'; document.body.appendChild(ring);
    // the lesion: the LAD node the engine's Wellens model uses (P.wellensAt along the LAD)
    const S = window.ECGStudioApp.sim, lad = window.ECGStudioApp.model.coronary.branches.LAD, node = lad[Math.round(lad.length * S.P.wellensAt)];
    window.__lad = () => window.ECGStudioApp.coronaryScreen(node);
    window.__ring = (on, k) => { if (!on) { ring.style.display = 'none'; return; } const p = window.__lad(); ring.style.display = 'block'; ring.style.left = p.x + 'px'; ring.style.top = p.y + 'px'; ring.style.transform = `scale(${k})`; };
  });
  const step = (dt, camv) => pg.evaluate(([dt, camv]) => window.__step(dt, camv), [dt, camv]);
  const heartAt = (t) => { const [a, b, u] = keyAt(HEART, t); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
  for (let i = 0; i < 200; i++) await step(1000 / 32, heartAt(0));   // (pre-roll in small steps: full quality)
  const heartBox = await pg.evaluate(() => { const r = document.getElementById('c3d').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  const cdp = await ctx.newCDPSession(pg), ff = PREVIEW ? null : encoder(file), n = Math.round(SIM * FPS);
  for (let f = 0; f < n; f++) {
    const t = f / FPS;
    await step(1000 / FPS, heartAt(t));
    const on = t >= RING[0] && t < RING[1], k = on ? Math.min(1, (t - RING[0]) / 0.25) * (1 + 0.12 * Math.sin((t - RING[0]) * 9)) : 0;
    await pg.evaluate(([on, k]) => window.__ring(on, k), [on, k]);
    const lad = await pg.evaluate(() => window.__lad());
    const [a, b, u] = keyAt(HZOOM, t), pt = (kf) => (kf[2] === 'lad' ? lad : heartBox), pa = pt(a), pb = pt(b);
    const clip = clipOf(lerp(a[1], b[1], u), lerp(pa.x, pb.x, u), lerp(pa.y, pb.y, u));
    const still = PREVIEW && [0, 0.4, 0.8, 1.2, 2.0, 3.0].some((x) => Math.round(x * FPS) === f) ? path.join(out, `heart-${t.toFixed(2)}.png`) : null;
    if (!PREVIEW || still) await grab(cdp, ff, clip, still);
  }
  await closeEnc(ff); await ctx.close();
}

const CAP_CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; transform: translateX(-50%); width: max-content; max-width: 920px; text-align: center; }
.cap b { display: inline-block; padding: 26px 44px 30px; border-radius: 28px; background: rgba(9,15,22,0.88); font: 700 66px/1.12 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.4); text-wrap: balance; }
.cap.low { top: 1500px; }
.cap.wrong { top: 230px; } .cap.wrong b { font-size: 150px; padding: 20px 70px 26px; background: #e0314f; border-bottom-color: #8e1229; letter-spacing: 6px; transform: rotate(-4deg); }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // temporary pages: Training with the purchase lock off and the canvas pixel-ratio caps raised; the simulator likewise
  const trPage = path.join(root, 'app', '.rec-training.html'), simPage = path.join(root, '.rec-index.html');
  const need = PREVIEW || !SKIP || !fs.existsSync(f('wellens-training.mp4')) || !fs.existsSync(f('wellens-heart.mp4'));
  if (need) {
    fs.writeFileSync(trPage, fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8').replace('<meta name="premium" content="1">', '<meta name="premium" content="0">')
      .split('Math.min(3, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
    fs.writeFileSync(simPage, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
    try {
      if (PREVIEW || !SKIP || !fs.existsSync(f('wellens-heart.mp4'))) await recordHeart(browser, 'file://' + simPage, f('wellens-heart.mp4'));
      if (PREVIEW || !SKIP || !fs.existsSync(f('wellens-training.mp4'))) await recordTraining(browser, 'file://' + trPage, f('wellens-training.mp4'));
    } finally { fs.rmSync(trPage, { force: true }); fs.rmSync(simPage, { force: true }); }
  }
  if (PREVIEW) { await browser.close(); console.log('stills in', out); return; }
  if (!VOICE) throw new Error('give the voice-over file: node tools/promo_wellens.js <outdir> <voice.m4a>');
  // captions and the end screen
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const tmp = fs.mkdtempSync(path.join(out, '.wellens-')), ov = [];
  for (const [i, [t0, t1, text, cls]] of CAPTIONS.entries()) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap ${cls}"><b>${text}</b></div></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const fc = path.join(tmp, `cap${i}.png`); await page.screenshot({ path: fc, omitBackground: true }); ov.push([fc, t0, t1, cls]);
  }
  const sdir = path.join(tmp, 'end'); fs.mkdirSync(sdir);
  await renderEnd(page, sdir, Math.round((END + XF) * FPS), FPS, XF * 0.5);
  await browser.close();
  // compose: Training | heart | Training (hard cuts), captions, the red flash, a zoom-in into the end screen; the voice
  const args = ['-y', '-loglevel', 'error', '-i', f('wellens-training.mp4'), '-i', f('wellens-heart.mp4'), '-framerate', String(FPS), '-i', path.join(sdir, 'e%04d.png')];
  for (const [fc, t0, t1] of ov) args.push('-loop', '1', '-framerate', String(FPS), '-t', String(t1 - t0), '-i', fc);
  args.push('-ss', String(VOICE_AT), '-i', VOICE);
  const vi = ov.length + 3, tb = `settb=1/${FPS},fps=${FPS}`;
  const g = [`[0:v]setsar=1,split=2[ta][tb]`, `[ta]trim=0:${CUT_IN},setpts=PTS-STARTPTS,${tb}[p0]`, `[tb]trim=${CUT_OUT}:${TAKE},setpts=PTS-STARTPTS,${tb}[p2]`,
    `[1:v]setsar=1,trim=0:${SIM},setpts=PTS-STARTPTS,${tb}[p1]`, `[2:v]format=yuv420p,setsar=1,${tb}[e]`,
    `[p0][p1][p2]concat=n=3:v=1:a=0,${tb}[ab]`];
  let v = '[ab]';
  ov.forEach(([, t0, t1, cls], j) => {
    const d = t1 - t0, pop = cls === 'wrong';
    g.push(`[${j + 3}:v]format=rgba,${pop ? '' : 'fade=t=in:st=0:d=0.18:alpha=1,'}fade=t=out:st=${Math.max(0, d - 0.2)}:d=0.2:alpha=1,setpts=PTS-STARTPTS+${t0}/TB[o${j}]`);
    g.push(`${v}[o${j}]overlay=x=0:y='${pop ? `if(lt(t,${t0 + 0.12}),-40*(1-(t-${t0})/0.12),0)` : `if(lt(t,${t0 + 0.22}),40*(1-(t-${t0})/0.22),0)`}':eof_action=pass[v${j}]`); v = `[v${j}]`;
  });
  const flash = (t, col, a) => `drawbox=x=0:y=0:w=iw:h=ih:color=${col}@${a}:t=fill:enable='between(t,${t},${t + 0.05})',drawbox=x=0:y=0:w=iw:h=ih:color=${col}@${(a * 0.5).toFixed(2)}:t=fill:enable='between(t,${t + 0.05},${t + 0.13})',drawbox=x=0:y=0:w=iw:h=ih:color=${col}@${(a * 0.2).toFixed(2)}:t=fill:enable='between(t,${t + 0.13},${t + 0.24})'`;
  g.push(`${v}${flash(FLASH, 'red', 0.55)},format=yuv420p,${tb}[hv]`, `[hv][e]xfade=transition=zoomin:duration=${XF}:offset=${(TAKE - XF).toFixed(3)},format=yuv420p[vout]`);
  // the voice: a little noise reduction, a high-pass, loudness to -14 LUFS (the short-video norm), stereo
  g.push(`[${vi}:a]highpass=f=80,afftdn=nf=-30,loudnorm=I=-14:TP=-1.5:LRA=9,aresample=48000,pan=stereo|c0=c0|c1=c0,apad[aout]`);
  const final = f('ecgstudio-wellens.mp4');
  args.push('-filter_complex', g.join(';'), '-map', '[vout]', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '160k', '-t', TOTAL.toFixed(3), '-movflags', '+faststart', final);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(final, TOTAL.toFixed(1) + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
