// "Showcase": a ~29 s silent promo of the phone and tablet layouts, in the style the author chose: a light background with
// floating coloured squares (the heart's cells, as in the logo) that sweep across the screen in a wave between scenes;
// devices that slide in, tilt and settle; callouts (a circle drawn on the screen and a line out to its label); kinetic
// type; the logo intro and outro with ecgstudio.app and the store badges. Every device screen is a real recording of the
// app: the phone simulator (an LAD occlusion and its ST elevation), the tablet simulator (the 12-lead beside the heart,
// then the four-chamber cut with a left bundle branch block), and Training on a phone and a tablet (a correct Wellens read).
// Two steps: the screens are recorded as JPEG sequences with the screen positions of what the callouts point at
// (clips/<name>/track.json), then a stage page (1920x1080; a portrait layout later: FORMATS) is drawn frame by frame.
//   node tools/promo_showcase.js <outdir> [--skip-clips]                 (~35 min; --skip-clips reuses the screens)
//   SHOW_CLIPS=tabletSim,phoneTrain node tools/promo_showcase.js <outdir> (re-record only these screens)
//   SHOW_PREVIEW=1.5,6,13,20,27 node tools/promo_showcase.js <outdir> --skip-clips   (stills of the stage)
//   SHOW_FORMAT=landscape (default) | portrait (a layout to add to FORMATS)
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { chromium } = require('playwright');
const { logoSvg, ease } = require('./promo_logo.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-clips');
const PREVIEW = process.env.SHOW_PREVIEW ? process.env.SHOW_PREVIEW.split(',').map(Number) : null;
const FORMAT = process.env.SHOW_FORMAT || 'landscape';
const ONLY = process.env.SHOW_CLIPS ? process.env.SHOW_CLIPS.split(',') : null;
const END = process.env.SHOW_END !== '0';   // SHOW_END=0: no end screen (≤ 30 s, for an App Store preview), file -noend
const FPS = 60, TOTAL = END ? 33 : 29.5;

// ------------------------------------------------------------------ the timeline (s)
const T = {
  intro: [0, 2.4], flood1: [2.4, 3.0], phone: [3.0, 9.8], wipe2: [9.8, 10.4], tablet: [10.4, 16.2], wipe3: [16.2, 16.8],
  course: [16.8, 22.4], flood3: [22.4, 23.0], both: [23.0, END ? 29.0 : TOTAL], outro: [END ? 29.0 : TOTAL + 1, TOTAL],
};
// the screens: [viewport w, h, device scale, seconds]
const CLIPS = { phoneSim: [390, 844, 2, 8.0], tabletSim: [1280, 800, 1.5, 7.0], phoneCourse: [390, 844, 2, 6.0], tabletCourse: [800, 1280, 1.5, 6.0], phoneTrain: [390, 844, 2, 7.0], tabletTrain: [1280, 800, 1.5, 7.0] };
const COURSE_TAP = 1.3;   // the phone taps lesson 4.1 in the course's list (clip time); the tablet shows lesson 4.2's V1–V4 strips
const PHONE_TAP = [3.4, 3.58];   // the double tap on the LAD (phone clip time)
const TABLET_CUT = 2.2, TABLET_LBBB = 2.5;   // the four-chamber cut, then a left bundle branch block (tablet clip time)
// the text beside the devices: small line, bold line
const TEXT = {
  phone: ['Interactive 3D heart simulator.', 'See how the heart makes the ECG.'],
  tablet: ['Optimized for phone and tablet.', 'Simulated live, no ECG templates'],
  course: ['14 units, from the heart\'s wiring to the 12-lead.', 'Learn the ECG from the heart.'],
  both: ['Then test yourself.', 'A fresh ECG at your level, every time.'],
};
// callouts: [from, to (scene time), target, label, label offset from the circle (stage px)]; a target is a tracked point
// ('lad', 'lbb'), a tracked box ('heart', 'ecg') or a fixed point of the clip {pt: [x, y], r} (CSS px of the clip)
const CALLOUTS = {
  phone: [[0.9, 2.1, 'heart', 'A 3D heart', [-330, -40]], [2.1, 3.2, 'ecg', '12 Lead ECG', [-330, 40]],
    [3.25, 4.6, 'lad', 'Block an artery', [-330, -30]], [4.8, 6.5, { pt: [300, 605], r: 50 }, 'Watch it change', [-430, 40]]],   // (the strip scrolls: the newest beats, with the ST elevation, are on the right)
  tablet: [[2.9, 5.4, 'lbb', 'Fully simulated conduction system', [0, -500]]],   // (the label above the tablet)
  course: [],
  both: [],
};

// ------------------------------------------------------------------ layouts per format (px of the stage)
// device boxes: the screen inside the bezel has the clip's own aspect (no cropping), so callouts land where they point
const dev = (x, y, w, clip, b) => ({ x, y, w, h: Math.round((w - 2 * b) * CLIPS[clip][1] / CLIPS[clip][0] + 2 * b), b, clip });
const FORMATS = {
  landscape: {
    W: 1920, H: 1080,
    phone: dev(1300, 0, 380, 'phoneSim', 13), tablet: dev(690, 0, 1160, 'tabletSim', 18),
    courseTablet: dev(760, 0, 520, 'tabletCourse', 16), coursePhone: dev(1340, 0, 280, 'phoneCourse', 11),   // (the course is made for upright screens)
    bothTablet: dev(705, 0, 900, 'tabletTrain', 16), bothPhone: dev(1640, 0, 255, 'phoneTrain', 10),
    text: { x: 130, y: 420, w: 560, small: 34, bold: 76 },
  },
};
const L = FORMATS[FORMAT];
for (const [k, y] of [['phone', null], ['tablet', null], ['courseTablet', null], ['coursePhone', 330], ['bothTablet', 250], ['bothPhone', 300]]) L[k].y = y === null ? Math.round((L.H - L[k].h) / 2) : y;

// ------------------------------------------------------------------ recording the screens
function enc(dir) { fs.mkdirSync(dir, { recursive: true }); let n = 0; return async (cdp) => {
  const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
  fs.writeFileSync(path.join(dir, `f${String(n++).padStart(4, '0')}.jpg`), Buffer.from(r.data, 'base64'));
}; }
const POINTER_JS = () => {
  const css = document.createElement('style');
  css.textContent = `#pPtr { position: fixed; left: 0; top: 0; width: 28px; height: 28px; z-index: 2147483647; pointer-events: none; display: none; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.6)); visibility: visible !important; }
    .pRip { position: fixed; z-index: 2147483646; pointer-events: none; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      border: 3px solid #ffd23f; box-shadow: 0 0 14px rgba(255,210,63,0.8); display: none; visibility: visible !important; }`;
  document.head.appendChild(css);
  const ptr = document.createElement('div'); ptr.id = 'pPtr';
  ptr.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M3 2l15 7.5-6.5 1.8L9 18z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(ptr);
  window.__ptr = (x, y, on) => { ptr.style.display = on ? 'block' : 'none'; ptr.style.transform = `translate(${x - 4}px, ${y - 3}px)`; };
  window.__rip = (list) => {
    const els = document.querySelectorAll('.pRip');
    list.forEach((r, i) => { let e = els[i]; if (!e) { e = document.createElement('div'); e.className = 'pRip'; document.body.appendChild(e); }
      e.style.display = 'block'; e.style.left = r.x + 'px'; e.style.top = r.y + 'px'; e.style.transform = `scale(${0.4 + 1.1 * r.k})`; e.style.opacity = String(1 - r.k); });
    for (let i = list.length; i < els.length; i++) els[i].style.display = 'none';
  };
  window.__rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; };
  window.__box = (sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.offsetParent !== null && x.getBoundingClientRect().width > 0); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
};
const STEP_JS = () => {
  let q = []; window.__t = performance.now(); performance.now = () => window.__t;
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  const C = window.ECGStudioApp.tour.controls(), cam = C.object, V = window.THREE.Vector3;
  let off0, up, side;
  window.__rebase = () => { off0 = cam.position.clone().sub(C.target); up = cam.up.clone(); side = new V().crossVectors(up, off0).normalize(); };
  window.__rebase();
  window.__cam = (az, el, dist) => {
    const off = off0.clone().applyAxisAngle(side, -el * Math.PI / 180).applyAxisAngle(up, az * Math.PI / 180).multiplyScalar(dist);
    cam.position.copy(C.target).add(off); cam.up.copy(up); C.update(); cam.lookAt(C.target); C.dispatchEvent({ type: 'change' });
  };
  window.__step = (dt, camv) => { window.__t += dt; if (camv) window.__cam(...camv); const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
};
const lerp = (a, b, u) => a + (b - a) * u;
const keys = (ks, t) => { const k = ks.findIndex((c) => c[0] > t); if (k < 0) return ks[ks.length - 1].slice(1); if (k === 0) return ks[0].slice(1);
  const a = ks[k - 1], b = ks[k], u = ease((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const step = (pg, c) => pg.evaluate(([dt, c]) => window.__step(dt, c), [1000 / FPS, c]);

async function simPage(browser, url, w, h, dsf, hash) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?app&noworker#' + hash);
  await pg.waitForFunction(() => window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 });
  await pg.evaluate(() => window.ECGStudioApp.tour.closeAll());
  return { ctx, pg, cdp: await ctx.newCDPSession(pg) };
}
// the 3D heart's box on screen (the canvas) and the ECG's (the visible ECG canvas or pane)
const BOXES = () => ({ heart: window.__box('#c3d'), ecg: window.__box('#cgroup') || window.__box('#ecgWrap') });

// the phone simulator: the heart from the front (the LAD in view), V1–V3 on the strip; a double tap on the LAD occludes it
async function recordPhoneSim(browser, url, dir) {
  const [w, h, dsf, secs] = CLIPS.phoneSim, P = await simPage(browser, url, w, h, dsf, 'r=72'), pg = P.pg;
  await pg.evaluate(() => { const T = window.ECGStudioApp.tour; T.outside(); T.group(2); });
  await pg.waitForTimeout(1500);
  await pg.evaluate(STEP_JS); await pg.evaluate(POINTER_JS);
  const HEART = [[0, 35, 6, 0.95], [secs, 62, 2, 0.88]];
  for (let i = 0; i < 260; i++) await pg.evaluate((c) => window.__step(1000 / 32, c), keys(HEART, 0));
  const node = await pg.evaluate(() => { const lad = window.ECGStudioApp.model.coronary.branches.LAD; return lad[Math.round(lad.length * 0.3)]; });
  const grab = enc(dir), track = [];
  let done = false;
  for (let f = 0; f < Math.round(secs * FPS); f++) {
    const t = f / FPS;
    await step(pg, keys(HEART, t));
    const lad = await pg.evaluate((n) => window.ECGStudioApp.coronaryScreen(n), node);
    const from = { x: w * 0.86, y: h * 0.62 }, u = ease(Math.min(1, Math.max(0, (t - (PHONE_TAP[0] - 0.9)) / 0.8)));
    const on = t >= PHONE_TAP[0] - 1.0 && t < PHONE_TAP[1] + 1.2, p = { x: lerp(from.x, lad.x, u), y: lerp(from.y, lad.y, u) };
    const rips = PHONE_TAP.filter((tt) => t >= tt && t < tt + 0.45).map((tt) => ({ ...lad, k: (t - tt) / 0.45 }));
    if (!done && t >= PHONE_TAP[1]) { done = true; await pg.evaluate((n) => { const A = window.ECGStudioApp; A.ischemia.occlude(n); A.ischemia.hours(1); }, node); }
    await pg.evaluate(([p, on, r]) => { window.__ptr(p.x, p.y, on); window.__rip(r); }, [p, on, rips]);
    track.push({ lad, ...(await pg.evaluate(BOXES)) });
    await grab(P.cdp);
  }
  fs.writeFileSync(path.join(dir, 'track.json'), JSON.stringify(track));
  await P.ctx.close();
}
// the tablet simulator: the two panes (heart and 12-lead), then the four-chamber cut and a left bundle branch block
async function recordTabletSim(browser, url, dir) {
  const [w, h, dsf, secs] = CLIPS.tabletSim, P = await simPage(browser, url, w, h, dsf, 'r=72'), pg = P.pg;
  await pg.evaluate(() => window.ECGStudioApp.tour.outside()); await pg.waitForTimeout(1500);
  await pg.evaluate(STEP_JS); await pg.evaluate(POINTER_JS);   // (its helpers measure the boxes; no pointer shows)
  const HEART = [[0, -10, 4, 1.0], [TABLET_CUT, 8, 2, 0.98]], HEART2 = [[TABLET_CUT, -6, 0, 1.0], [secs, 10, -2, 0.96]];
  for (let i = 0; i < 300; i++) await pg.evaluate((c) => window.__step(1000 / 32, c), keys(HEART, 0));
  const grab = enc(dir), track = []; let cut = false, lbbb = false;
  for (let f = 0; f < Math.round(secs * FPS); f++) {
    const t = f / FPS;
    if (!cut && t >= TABLET_CUT) { cut = true; await pg.evaluate(() => { window.ECGStudioApp.tour.cut4(); window.__rebase(); }); }
    if (!lbbb && t >= TABLET_LBBB) { lbbb = true; await pg.evaluate(() => window.ECGStudioApp.sim.setBlock('LBB', 'complete')); }
    await step(pg, t < TABLET_CUT ? keys(HEART, t) : keys(HEART2, t));
    track.push({ lbb: cut ? await pg.evaluate(() => window.ECGStudioApp.tour.conductionSpot('LBB')) : null, ...(await pg.evaluate(BOXES)) });
    await grab(P.cdp);
  }
  fs.writeFileSync(path.join(dir, 'track.json'), JSON.stringify(track));
  await P.ctx.close();
}
// Training: an ECG (Wellens type A, a fixed recipe) named right (sinus rhythm and Wellens), Submit, the result. The
// progress is seeded (a rating of ~1750); the page is a copy with the purchase lock off (as an owner sees it)
async function recordTrain(browser, url, name, dir) {
  const [w, h, dsf, secs] = CLIPS[name];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => {
    const sk = (r) => ({ r, rd: 70, v: 0.06 }), days = {}, now = Date.now();
    for (let i = 1; i <= 23; i++) days[new Date(now - i * 864e5).toISOString().slice(0, 10)] = { n: 3 };
    localStorage.setItem('ecgTraining.v1', JSON.stringify({ skills: { rhythm: sk(1768), conduction: sk(1752), ischemia: sk(1741), conditions: sk(1760) },
      hist: Array.from({ length: 40 }, () => ({ mode: 'train', rated: true, score: 0.9, keys: ['sinus'], title: 'Sinus rhythm', delta: 4, time: 30 })), reviews: [], days }));
  });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?app');
  await pg.waitForFunction(() => window.ECGTraining && window.ECGTraining.gen.ready, null, { timeout: 180000 });
  await pg.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  const cdp = await ctx.newCDPSession(pg);
  await pg.evaluate(POINTER_JS);
  await pg.evaluate(() => new Promise((res) => {
    const g = window.ECGTraining.gen, wk = g.workers.filter((x) => x.ready)[0], req = ++g.req;
    g.cb[req] = (it) => { g.queue.unshift({ ...it, tag: '' }); res(); }; g.by[req] = wk; wk.busy++;
    wk.w.postMessage({ type: 'build', recipe: { rhythm: 'sinus', rate: 72, seed: 11, abn: [{ k: 'wellensA' }] }, req });
  }));
  await pg.evaluate(() => window.ECGTraining.startMode('train')); await pg.waitForTimeout(700);
  const key = (c) => `#kbd [data-k="${c}"]`;
  const TAPS = [[0.9, key('s')], [1.05, key('i')], [1.2, key('n')], [1.7, '#suggest button[data-id="sinus"]'],
    [2.4, key('w')], [2.55, key('e')], [2.7, key('l')], [3.2, '#suggest button[data-id="wellens"]'], [3.9, '#submit']];
  const grab = enc(dir); let ptr = { x: w * 0.8, y: h * 0.95 }, done = 0, dest = null, from = ptr;
  for (let f = 0; f < Math.round(secs * FPS); f++) {
    const t = f / FPS, next = TAPS[done];
    if (next && t >= next[0] - Math.min(0.45, next[0] - (done ? TAPS[done - 1][0] : 0.3) - 0.03)) {
      if (!dest) { dest = (await pg.evaluate((s) => window.__rect(s), next[1])) || ptr; dest.t0 = t; from = { ...ptr }; }
      const u = ease(Math.min(1, (t - dest.t0) / Math.max(0.05, next[0] - dest.t0))); ptr = { x: lerp(from.x, dest.x, u), y: lerp(from.y, dest.y, u) };
      if (t >= next[0]) { await pg.touchscreen.tap(dest.x, dest.y); done++; dest = null; }
    }
    const rips = [];
    for (const [tt, sel] of TAPS) if (t >= tt && t < tt + 0.4) { const r = await pg.evaluate((s) => window.__rect(s), sel); if (r) rips.push({ ...r, k: (t - tt) / 0.4 }); }
    await pg.evaluate(([p, on, r]) => { window.__ptr(p.x, p.y, on); window.__rip(r); }, [ptr, t > 0.4 && t < 4.3, rips]);
    await grab(cdp);
  }
  await ctx.close();
}

// the course (index.html?learn): the phone opens lesson 4.1 from the list ("One heartbeat, start to finish": the heart and
// the strip's waves together); the tablet, upright (the course is made for upright screens), shows lesson 4.2's strips
async function recordCourse(browser, url, name, dir) {
  const [w, h, dsf, secs] = CLIPS[name];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn, null, { timeout: 180000 });
  await pg.waitForTimeout(1500);
  if (name === 'tabletCourse') await pg.evaluate(() => window.ECGLearn.start('4.2', 2));
  await pg.evaluate(POINTER_JS);
  await pg.evaluate(() => {   // (time stepped by hand, as in the simulator's recordings)
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  // (the tablet's lesson draws its strips over a few seconds: they are full before the recording starts)
  for (let i = 0; i < (name === 'tabletCourse' ? 400 : 120); i++) await pg.evaluate(() => window.__step(1000 / 32));
  const cdp = await ctx.newCDPSession(pg), grab = enc(dir);
  const row = name === 'phoneCourse' ? await pg.evaluate(() => { const b = [...document.querySelectorAll('button, [role=button]')].find((e) => /^\s*4\.1/.test(e.textContent)); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }) : null;
  if (name === 'phoneCourse' && !row) console.log('  WARNING: lesson 4.1 not found in the list');
  let tapped = false;
  for (let f = 0; f < Math.round(secs * FPS); f++) {
    const t = f / FPS;
    if (row) {
      const u = ease(Math.min(1, Math.max(0, (t - (COURSE_TAP - 0.7)) / 0.65))), from = { x: w * 0.85, y: h * 0.9 };
      const p = { x: lerp(from.x, row.x, u), y: lerp(from.y, row.y, u) }, on = t > COURSE_TAP - 0.8 && t < COURSE_TAP + 0.5;
      if (!tapped && t >= COURSE_TAP) { tapped = true; await pg.touchscreen.tap(row.x, row.y); }
      await pg.evaluate(([p, on, r]) => { window.__ptr(p.x, p.y, on); window.__rip(r); }, [p, on, t >= COURSE_TAP && t < COURSE_TAP + 0.4 ? [{ ...row, k: (t - COURSE_TAP) / 0.4 }] : []]);
    }
    await pg.evaluate((dt) => window.__step(dt), 1000 / FPS);
    await grab(cdp);
  }
  await ctx.close();
}

// ------------------------------------------------------------------ the stage
const STAGE_CSS = (W, H) => `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #f7f8fb; font-family: 'IBM Plex Sans', sans-serif; }
#bg, #fg { position: absolute; inset: 0; pointer-events: none; } #fg { z-index: 20; }
.dev { position: absolute; transform-origin: 50% 60%; }
.dev .frame { position: absolute; inset: 0; border-radius: var(--r); background: #0d1116; box-shadow: 0 40px 90px rgba(20,30,50,0.28), 0 8px 24px rgba(20,30,50,0.18), inset 0 0 0 2px #2a313a; }
.dev img.scr { position: absolute; left: var(--b); top: var(--b); width: calc(100% - 2 * var(--b)); height: calc(100% - 2 * var(--b)); border-radius: calc(var(--r) - var(--b)); object-fit: fill; background: #0b131a; }
.dev svg.call { position: absolute; left: 0; top: 0; overflow: visible; }
.dev .lab { position: absolute; transform: translate(-50%, -50%); font: 700 40px/1.05 'IBM Plex Sans Condensed', sans-serif; color: #17202a; white-space: nowrap;
  text-shadow: 0 0 6px #f7f8fb, 0 0 12px #f7f8fb, 0 0 18px #f7f8fb; }
#text { position: absolute; color: #17202a; z-index: 10; }
#text .small { font-weight: 500; color: #5d6b78; }
#text .bold { font: 700 var(--bold)/1.06 'IBM Plex Sans Condensed', sans-serif; margin-top: 12px; }
#text .bold span { display: inline-block; }
#logo { position: absolute; display: flex; flex-direction: column; align-items: center; left: 50%; transform: translateX(-50%); z-index: 10; }
#logo .mark { width: 280px; height: 280px; } #logo .mark svg { width: 100%; height: 100%; display: block; }
#logo .name { font: 700 120px/1 'IBM Plex Sans Condensed', sans-serif; color: #17202a; margin-top: 10px; }
#logo .name span { color: #ef5b7a; } #logo .tag { font-size: 40px; font-weight: 500; color: #5d6b78; margin-top: 18px; min-height: 52px; white-space: nowrap; }
#logo .row { display: flex; gap: 22px; margin-top: 30px; align-items: center; }
#logo .url { padding: 18px 42px; border-radius: 999px; background: #ef5b7a; color: #160a0d; font-size: 48px; font-weight: 700; }
#logo img.store { height: 92px; display: block; }
#logo .badge { display: flex; align-items: center; gap: 16px; padding: 12px 30px 12px 22px; border-radius: 18px; background: #000; border: 3px solid #a6a6a6; color: #fff; }
#logo .badge svg { width: 50px; height: 56px; } #logo .badge .t1 { font: 500 19px/1 'IBM Plex Sans'; letter-spacing: 1px; } #logo .badge .t2 { font: 600 40px/1.05 'IBM Plex Sans'; white-space: nowrap; }`;
// the stores' official badges (unaltered artwork from Apple's and Google's badge pages)
const BADGES = { apple: path.join(__dirname, 'promo_assets', 'badge-app-store.svg'), play: path.join(__dirname, 'promo_assets', 'badge-google-play.svg') };

const STAGE_JS = () => {
  const $ = (id) => document.getElementById(id);
  window.__render = (s) => {
    $('bg').innerHTML = s.bg; $('fg').innerHTML = s.fg;
    for (const [id, d] of Object.entries(s.devs)) {
      const el = $(id); el.style.display = d ? 'block' : 'none'; if (!d) continue;
      el.style.left = d.x + 'px'; el.style.top = d.y + 'px'; el.style.width = d.w + 'px'; el.style.height = d.h + 'px';
      el.style.setProperty('--b', d.b + 'px'); el.style.setProperty('--r', d.r + 'px');
      el.style.transform = `perspective(2400px) translate(${d.tx}px, ${d.ty}px) rotateY(${d.ry}deg) rotateZ(${d.rz}deg) scale(${d.sc})`;
      el.style.zIndex = d.z;
      const img = el.querySelector('img'); if (img.dataset.src !== d.src) { img.src = d.src; img.dataset.src = d.src; }
      el.querySelector('.calls').innerHTML = d.calls;
    }
    $('text').innerHTML = s.text; $('text').style.cssText = s.textCss;
    $('logo').innerHTML = s.logo; $('logo').style.top = s.logoTop + 'px'; $('logo').style.display = s.logo ? 'flex' : 'none';
    return Promise.all([...document.images].map((i) => (i.complete && i.naturalWidth ? null : i.decode().catch(() => null))));
  };
};
const PINK = '#ef5b7a', BLUE = '#3d7bf2', GREEN = '#2fbf71', COLS = [PINK, BLUE, GREEN, '#f6a4b6', '#9bbcf8', '#8fdcb5'];
const seg = (t, [a, b]) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const back = (u) => { const c = 1.5; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };   // ease out with a slight overshoot
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };   // fixed pseudo-random

// floating squares (cells): a fixed set drifting up with a slow turn, larger ones further back (lighter)
function squares(t, W, H) {
  let s = '';
  for (let i = 0; i < 34; i++) {
    const size = 18 + rnd(i) * 90, speed = 14 + (1 - size / 108) * 26, x = rnd(i + 50) * W + Math.sin(t * 0.4 + i) * 18;
    const y = ((rnd(i + 90) * (H + 200) - t * speed) % (H + 200) + H + 200) % (H + 200) - 100, rot = (rnd(i + 130) - 0.5) * 60 + t * (rnd(i + 170) - 0.5) * 24;
    let op = 0.55 + 0.4 * rnd(i + 250); const col = COLS[Math.floor(rnd(i + 210) * COLS.length)];
    // (behind the logo, the name and the badges of the intro and outro: faded out, so the text stays clean)
    if (t < T.flood1[0] + 0.3 || t >= T.outro[0]) { const dx = Math.abs(x - W / 2) / 620, dy = Math.abs(y - H / 2) / 380, d = Math.max(dx, dy); op *= Math.max(0, Math.min(1, (d - 0.85) / 0.25)); }
    s += `<rect x="${(-size / 2).toFixed(1)}" y="${(-size / 2).toFixed(1)}" width="${size.toFixed(1)}" height="${size.toFixed(1)}" rx="${(size * 0.18).toFixed(1)}" fill="${col}" opacity="${op.toFixed(2)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})"/>`;
  }
  return `<svg width="${W}" height="${H}">${s}</svg>`;
}
// the transition: a wave of square tiles from one corner (as an activation wave), covering the screen, then clearing
function wave(t, W, H, win, ox, oy, cols) {
  const lead = 0.45, mid = (win[0] + win[1]) / 2;
  if (t < win[0] - lead || t > win[1] + lead) return '';
  const S = 120, nx = Math.ceil(W / S) + 1, ny = Math.ceil(H / S) + 1, maxd = Math.hypot(W, H);
  let s = '';
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const cx = i * S + S / 2, cy = j * S + S / 2, d = Math.hypot(cx - ox * W, cy - oy * H) / maxd;
    const tin = win[0] - lead + d * (mid - (win[0] - lead) - 0.18), tout = mid + d * (win[1] + lead - mid - 0.18);
    const k = t < mid ? ease(seg(t, [tin, tin + 0.18])) : 1 - ease(seg(t, [tout, tout + 0.18]));
    if (k <= 0) continue;
    const sz = S * 1.04 * k, col = cols[(i * 7 + j * 3) % cols.length];
    s += `<rect x="${(cx - sz / 2).toFixed(1)}" y="${(cy - sz / 2).toFixed(1)}" width="${sz.toFixed(1)}" height="${sz.toFixed(1)}" rx="${(sz * 0.16 * (1 - k * 0.8)).toFixed(1)}" fill="${col}"/>`;
  }
  return `<svg width="${W}" height="${H}">${s}</svg>`;
}

const tracks = {};
function trackOf(clipsDir, name) { if (!tracks[name]) { const f = path.join(clipsDir, name, 'track.json'); tracks[name] = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : []; } return tracks[name]; }

// a callout drawn inside a device (so it moves with it): a circle drawn on, a line out to the label, the label fades in
function callout(box, clipName, k, at, target, label, off, clipsDir) {
  const tr = trackOf(clipsDir, clipName)[Math.max(0, Math.min(k, trackOf(clipsDir, clipName).length - 1))] || {};
  const sx = (box.w - 2 * box.b) / CLIPS[clipName][0];
  let cx, cy, r;
  if (typeof target === 'string') {
    const v = tr[target]; if (!v) return '';
    if (v.w !== undefined) { cx = v.x + v.w / 2; cy = v.y + v.h / 2; r = target === 'heart' ? Math.min(v.w, v.h) * 0.4 : Math.min(v.w, v.h * 1.6) * 0.44; }
    else { cx = v.x; cy = v.y; r = 30; }
  } else { [cx, cy] = target.pt; r = target.r; }
  const X = box.b + cx * sx, Y = box.b + cy * sx, R = r * sx;
  const c = ease(seg(at, [0, 0.4])), l = ease(seg(at, [0.35, 0.65])), tx = ease(seg(at, [0.5, 0.8]));
  const len = Math.hypot(off[0], off[1]), ux = off[0] / len, uy = off[1] / len;
  const ex = X + ux * R, ey = Y + uy * R, lx = X + off[0], ly = Y + off[1], per = 2 * Math.PI * R;
  const x2 = lerp(ex, lx, l), y2 = lerp(ey, ly, l);
  // (drawn halo under colour: the line's end sits exactly on the circle's stroke)
  const line = (col, w, op) => (l > 0 ? `<line x1="${ex}" y1="${ey}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" stroke-linecap="round"/>` : '');
  const ring = (col, w, op) => `<circle cx="${X}" cy="${Y}" r="${R}" fill="none" stroke="${col}" stroke-width="${w}" stroke-opacity="${op}" stroke-dasharray="${per}" stroke-dashoffset="${per * (1 - c)}" transform="rotate(${Math.atan2(uy, ux) * 180 / Math.PI} ${X} ${Y})"/>`;
  return `<svg class="call" width="1" height="1">${line('#fff', 10, 0.85)}${ring('#fff', 12, 0.85)}${line(PINK, 4, 1)}${ring(PINK, 6, 1)}`
    + (l > 0 ? `<circle cx="${x2}" cy="${y2}" r="8" fill="${PINK}" stroke="#fff" stroke-width="3"/>` : '')
    + `</svg>` + (tx > 0 ? `<div class="lab" style="left:${lx + (off[0] < -40 ? -20 : off[0] > 40 ? 20 : 0)}px;top:${ly + (Math.abs(off[0]) <= 40 ? (off[1] < 0 ? -34 : 34) : 0)}px;opacity:${tx};transform:translate(${off[0] < -40 ? '-100%' : off[0] > 40 ? '0' : '-50%'}, -50%) translateY(${(1 - tx) * 12}px)">${label}</div>` : '');
}

function stageState(t, clipsDir) {
  const { W, H } = L;
  const scene = t >= T.outro[0] ? null : t >= T.both[0] ? 'both' : t >= T.course[0] ? 'course' : t >= T.tablet[0] ? 'tablet' : t >= T.phone[0] ? 'phone' : null;
  const bg = squares(t, W, H);
  const fg = wave(t, W, H, T.flood1, 0.15, 0.2, [PINK, '#f27a93', PINK, '#e84c6e']) + wave(t, W, H, T.wipe2, 0.0, 1.0, [BLUE, '#5a8ff5', BLUE, '#2f6ae6'])
    + wave(t, W, H, T.wipe3, 1.0, 1.0, [PINK, '#f27a93', '#8fdcb5', BLUE]) + wave(t, W, H, T.flood3, 1.0, 0.0, [GREEN, '#4fcf8a', GREEN, '#25a862']);
  // devices: slide in with a tilt that settles (a slight overshoot), sway, slide out
  const frame = (name, at) => path.join(clipsDir, name, `f${String(Math.max(0, Math.min(Math.round(at * FPS), Math.round(CLIPS[name][3] * FPS) - 1))).padStart(4, '0')}.jpg`);
  // (outT null: the device stays until 'gone', when the wave covers the screen, and does not slide out)
  const device = (box, name, at, inT, outT, dirIn, dirOut, r, z, calls, gone = Infinity) => {
    if (t < inT - 0.01 || t >= gone || (outT !== null && t > outT + 0.7)) return null;
    const ui = back(Math.min(1, (t - inT) / 0.9)), uo = outT === null ? 0 : ease(seg(t, [outT, outT + 0.6]));
    const tx = (1 - ui) * dirIn[0] + uo * dirOut[0], ty = (1 - ui) * dirIn[1] + uo * dirOut[1] + Math.sin(t * 1.1) * 5;
    return { ...box, r, z, src: 'file://' + frame(name, at), tx, ty, ry: (1 - ui) * -18 + uo * 14 + Math.sin(t * 0.7) * 1.2, rz: (1 - ui) * 6 - uo * 4, sc: 1 + 0.015 * seg(t, [inT, outT]), calls };
  };
  const callsFor = (sc, box, name) => (CALLOUTS[sc] || []).map(([a, b, target, label, off]) => {
    const st = t - T[sc][0]; if (st < a || st > b + 0.3) return '';
    const fade = 1 - seg(st, [b, b + 0.3]);
    return `<div style="opacity:${fade}">${callout(box, name, Math.round(st * FPS), st - a, target, label, off, clipsDir)}</div>`;
  }).join('');
  const devs = { phoneDev: null, tabletDev: null };
  const covered = (w) => (w[0] + w[1]) / 2;   // (the moment a wave covers the whole screen)
  if (t < covered(T.wipe3)) {
    devs.phoneDev = device(L.phone, 'phoneSim', t - T.phone[0], T.phone[0], null, [300, 700], [0, 0], 54, 3, callsFor('phone', L.phone, 'phoneSim'), covered(T.wipe2));
    devs.tabletDev = device(L.tablet, 'tabletSim', t - T.tablet[0], Math.max(T.tablet[0], covered(T.wipe2)), null, [900, 300], [0, 0], 40, 2, callsFor('tablet', L.tablet, 'tabletSim'), covered(T.wipe3));
  } else if (t < covered(T.flood3)) {
    devs.tabletDev = device(L.courseTablet, 'tabletCourse', t - T.course[0], Math.max(T.course[0], covered(T.wipe3)), null, [700, 300], [0, 0], 34, 2, '', covered(T.flood3));
    devs.phoneDev = device(L.coursePhone, 'phoneCourse', t - T.course[0], Math.max(T.course[0] + 0.2, covered(T.wipe3)), null, [300, 900], [0, 0], 46, 3, '', covered(T.flood3));
  } else {
    devs.tabletDev = device(L.bothTablet, 'tabletTrain', t - T.both[0], T.both[0], T.outro[0], [900, -200], [600, -900], 36, 2, '');
    devs.phoneDev = device(L.bothPhone, 'phoneTrain', t - T.both[0], T.both[0] + 0.25, T.outro[0], [300, 900], [300, 1100], 44, 3, '');
  }
  // the text: the small line types on, the bold line's words rise and sharpen one by one
  let text = '', textCss = 'display:none';
  if (scene) {
    const [s0, s1] = T[scene], [small, bold] = TEXT[scene], lt = t - s0 - 0.5, fade = 1 - ease(seg(t, [s1 - 0.45, s1 - 0.05]));
    if (lt > 0) {
      const n = Math.min(small.length, Math.floor(lt / 0.03));
      const w = bold.split(' ').map((word, i) => { const u = ease(Math.max(0, Math.min(1, (lt - 0.9 - i * 0.12) / 0.35)));
        return `<span style="opacity:${u};transform:translateY(${(1 - u) * 26}px);filter:blur(${(1 - u) * 8}px)">${word}</span>`; }).join(' ');
      text = `<div class="small" style="font-size:${L.text.small}px">${small.slice(0, n)}</div><div class="bold">${w}</div>`;
      textCss = `left:${L.text.x}px;top:${L.text.y}px;width:${L.text.w}px;--bold:${L.text.bold}px;opacity:${fade}`;
    }
  }
  // the logo: intro (the voxel logo builds, the name, the tagline types) and outro (the address and the store badges)
  let logo = '', logoTop = 0;
  if (t < T.flood1[0] + 0.3) {
    const lt = t - 0.1, nm = ease(seg(lt, [0.7, 1.05])), tag = 'A 3D heart that computes its own ECG', n = Math.max(0, Math.min(tag.length, Math.floor((lt - 1.05) / 0.02)));
    logo = `<div class="mark">${logoSvg(Math.max(0, lt * 1.45))}</div><div class="name" style="opacity:${nm};transform:translateY(${(1 - nm) * 20}px)">ECG <span>Studio</span></div><div class="tag">${tag.slice(0, n)}</div>`;
    logoTop = (H - 600) / 2;
  } else if (t >= T.outro[0] + 0.3) {
    const lt = t - T.outro[0] - 0.3, nm = ease(seg(lt, [0.9, 1.3])), tg = ease(seg(lt, [1.2, 1.6])), ur = back(Math.min(1, Math.max(0, (lt - 1.5) / 0.5)));
    logo = `<div class="mark">${logoSvg(Math.max(0, lt * 1.1))}</div><div class="name" style="opacity:${nm};transform:translateY(${(1 - nm) * 20}px)">ECG <span>Studio</span></div><div class="tag" style="opacity:${tg}">A 3D heart that computes its own ECG</div>`
      + `<div class="row" style="opacity:${Math.min(1, ur)};transform:scale(${0.85 + 0.15 * ur})"><div class="url">ecgstudio.app</div>`
      + `<img class="store" src="file://${BADGES.apple}"><img class="store" src="file://${BADGES.play}"></div>`;
    logoTop = (H - 780) / 2;
  }
  return { bg, fg, devs, text, textCss, logo, logoTop };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n), clipsDir = f('clips');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
  const want = (d) => (ONLY ? ONLY.includes(d) : !SKIP || !fs.existsSync(path.join(clipsDir, d, 'f0000.jpg')));
  if (Object.keys(CLIPS).some(want)) {
    // temporary pages: the simulator with the canvas pixel-ratio caps raised; Training with the purchase lock off
    const simTmp = path.join(root, '.rec-index.html'), trTmp = path.join(root, 'app', '.rec-training.html');
    fs.writeFileSync(simTmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8').split('Math.min(1.5, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio'));
    fs.writeFileSync(trTmp, fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8').replace('<meta name="premium" content="1">', '<meta name="premium" content="0">'));
    try {
      for (const [d, fn] of [['phoneSim', () => recordPhoneSim(browser, 'file://' + simTmp, path.join(clipsDir, 'phoneSim'))],
        ['tabletSim', () => recordTabletSim(browser, 'file://' + simTmp, path.join(clipsDir, 'tabletSim'))],
        ['phoneCourse', () => recordCourse(browser, 'file://' + simTmp, 'phoneCourse', path.join(clipsDir, 'phoneCourse'))],
        ['tabletCourse', () => recordCourse(browser, 'file://' + simTmp, 'tabletCourse', path.join(clipsDir, 'tabletCourse'))],
        ['phoneTrain', () => recordTrain(browser, 'file://' + trTmp, 'phoneTrain', path.join(clipsDir, 'phoneTrain'))],
        ['tabletTrain', () => recordTrain(browser, 'file://' + trTmp, 'tabletTrain', path.join(clipsDir, 'tabletTrain'))]]) {
        if (!want(d)) continue;
        fs.rmSync(path.join(clipsDir, d), { recursive: true, force: true });
        console.log('  recording', d); await fn();
      }
    } finally { fs.rmSync(simTmp, { force: true }); fs.rmSync(trTmp, { force: true }); }
  }
  // the stage
  const { W, H } = L, ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), page = await ctx.newPage();
  const devHtml = (id) => `<div class="dev" id="${id}"><div class="frame"></div><img class="scr"><div class="calls"></div></div>`;
  fs.writeFileSync(f('.stage.html'), `<!doctype html><html><head><meta charset="utf-8"><style>${STAGE_CSS(W, H)}</style></head><body><div id="bg"></div>${devHtml('tabletDev')}${devHtml('phoneDev')}<div id="text"></div><div id="logo"></div><div id="fg"></div></body></html>`);
  await page.goto('file://' + f('.stage.html'));
  // (the fonts load before the first frame: with font-display block, text drawn before they arrive is invisible)
  await page.evaluate(() => Promise.all(["700 120px 'IBM Plex Sans Condensed'", "500 40px 'IBM Plex Sans'", "600 28px 'IBM Plex Sans'", "700 52px 'IBM Plex Sans'"].map((x) => document.fonts.load(x))));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(STAGE_JS);
  const times = PREVIEW || Array.from({ length: Math.round(TOTAL * FPS) }, (_, k) => k / FPS);
  const cdp = await ctx.newCDPSession(page), file = f(`ecgstudio-showcase-${FORMAT}${END ? '' : '-noend'}.mp4`);
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const [k, t] of times.entries()) {
    await page.evaluate((s) => window.__render(s), stageState(t, clipsDir));
    const r = await cdp.send('Page.captureScreenshot', { format: PREVIEW ? 'png' : 'jpeg', quality: PREVIEW ? undefined : 95 });
    if (PREVIEW) fs.writeFileSync(f(`stage-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64'));
    else if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (!PREVIEW && k % (FPS * 2) === 0) console.log(`  stage ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  fs.rmSync(f('.stage.html'), { force: true });
  await browser.close();
  console.log(PREVIEW ? 'stills in ' + out : file);
})().catch((e) => { console.error(e); process.exit(1); });
