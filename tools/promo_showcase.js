// "Showcase": a ~28 s silent promo of the phone and tablet layouts, in the style the author chose (a light background with
// drifting colour blobs that flood the screen between scenes; devices that slide in, tilt and settle; UI cards that pop
// out of the device and tuck back in; kinetic type; logo intro and outro). Every device screen is a real recording of the
// app: the phone simulator (an LAD occlusion and its ST elevation), the tablet simulator (the 12-lead beside the heart,
// then the four-chamber cut), Training on a phone (a correct Wellens read) and Training's home on a tablet.
// Two steps: the screens are recorded as JPEG sequences (clips/), then a stage page (1920x1080, or a portrait layout
// later: FORMATS) is drawn frame by frame with those frames in the devices.
//   node tools/promo_showcase.js <outdir> [--skip-clips]                     (~25 min; --skip-clips reuses the screens)
//   SHOW_PREVIEW=1.5,6,13,20,26 node tools/promo_showcase.js <outdir> --skip-clips   (stills of the stage)
//   SHOW_FORMAT=landscape (default) | portrait (a layout to add to FORMATS)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { logoSvg, ease } = require('./promo_logo.js');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-clips');
const PREVIEW = process.env.SHOW_PREVIEW ? process.env.SHOW_PREVIEW.split(',').map(Number) : null;
const FORMAT = process.env.SHOW_FORMAT || 'landscape';
const ONLY = process.env.SHOW_CLIPS ? process.env.SHOW_CLIPS.split(',') : null;   // re-record only these screens
const FPS = 60, TOTAL = 28;

// ------------------------------------------------------------------ the timeline (s)
const T = {
  intro: [0, 3.0], flood1: [3.0, 3.6], phone: [3.6, 10.0], wipe2: [10.0, 10.6], tablet: [10.6, 17.0], flood3: [17.0, 17.6],
  both: [17.6, 24.0], outro: [24.0, TOTAL],
};
// the screens: [name, viewport w, h, device scale, seconds]
const CLIPS = { phoneSim: [390, 844, 2, 7.0], tabletSim: [1280, 800, 1.5, 7.0], phoneTrain: [390, 844, 2, 7.0] };
// the text beside the devices: [scene, small line, bold line]
const TEXT = {
  phone: ['Tap the heart.', 'Watch the ECG change.'],
  tablet: ['Optimized for phone and tablet.', 'Simulated live, no ECG templates'],
  both: ['Then test yourself.', 'A fresh ECG at your level, every time.'],
};
// the cards that pop out of a device: [scene, t from the scene's start, kind, label or image, side ('l'|'r'), slot]
const CARDS = {
  phone: [[0.9, 'icon', 'heart', '3D heart'], [1.5, 'icon', 'ecg', '12-lead ECG'], [2.1, 'leads', 'V1 V2 V3 V4 V5 V6'], [3.2, 'icon', 'artery', 'Block an artery']],
  tablet: [[1.0, 'icon', 'ecg', 'Every lead, every beat'], [1.7, 'strip', 'II'], [2.6, 'icon', 'cut', 'Four-chamber cut']],
  both: [[0.8, 'img', 'rating'], [1.4, 'img', 'streak'], [4.4, 'img', 'chip'], [4.9, 'img', 'score']],
};

// ------------------------------------------------------------------ layouts per format (px of the stage)
const FORMATS = {
  landscape: {
    W: 1920, H: 1080,
    phone: { w: 380, h: 822, x: 1240, y: 129 },                  // (the phone scene: device right, text left)
    tablet: { w: 1160, h: 725, x: 690, y: 178 },                 // (the tablet scene: device right, text left)
    bothTablet: { w: 1000, h: 625, x: 820, y: 150 }, bothPhone: { w: 330, h: 714, x: 660, y: 300 },
    text: { x: 140, y: 420, w: 560, small: 34, bold: 76 },
    cards: { phone: [[1070, 260], [1770, 330], [1040, 560], [1770, 640]], tablet: [[930, 150], [1640, 140], [1480, 985]],
      both: [[960, 105], [1210, 105], [1160, 935], [1560, 935]] },
  },
};
const L = FORMATS[FORMAT];

// ------------------------------------------------------------------ screens
function enc(dir) { fs.mkdirSync(dir, { recursive: true }); let n = 0; return async (cdp, clip) => {
  const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, ...(clip ? { clip } : {}) });
  fs.writeFileSync(path.join(dir, `f${String(n++).padStart(4, '0')}.jpg`), Buffer.from(r.data, 'base64'));
}; }
const POINTER_JS = () => {
  const css = document.createElement('style');
  css.textContent = `#pPtr { position: fixed; left: 0; top: 0; width: 28px; height: 28px; z-index: 2147483647; pointer-events: none; display: none; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.6)); }
    .pRip { position: fixed; z-index: 2147483646; pointer-events: none; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%;
      border: 3px solid #ffd23f; box-shadow: 0 0 14px rgba(255,210,63,0.8); display: none; visibility: visible !important; }
    #pPtr { visibility: visible !important; }`;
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
  window.__rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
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

async function simPage(browser, url, w, h, dsf, hash) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?app&noworker#' + hash);
  await pg.waitForFunction(() => window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 });
  await pg.evaluate(() => window.ECGStudioApp.tour.closeAll());
  return { ctx, pg, cdp: await ctx.newCDPSession(pg) };
}

// the phone simulator: the heart from the front (the LAD in view), V1–V3 on the strip; a double tap on the LAD occludes it
async function recordPhoneSim(browser, url, dir) {
  const [w, h, dsf, secs] = CLIPS.phoneSim, P = await simPage(browser, url, w, h, dsf, 'r=72'), pg = P.pg;
  await pg.evaluate(() => { const T = window.ECGStudioApp.tour; T.outside(); T.group(2); });
  await pg.waitForTimeout(1500);
  await pg.evaluate(STEP_JS); await pg.evaluate(POINTER_JS);
  const HEART = [[0, 35, 6, 0.95], [secs, 62, 2, 0.88]];
  for (let i = 0; i < 260; i++) await pg.evaluate((c) => window.__step(1000 / 32, c), keys(HEART, 0));
  const node = await pg.evaluate(() => { const lad = window.ECGStudioApp.model.coronary.branches.LAD; return lad[Math.round(lad.length * 0.3)]; });
  const grab = enc(dir), TAP = [2.6, 2.78];
  let done = false;
  for (let f = 0; f < Math.round(secs * FPS); f++) {
    const t = f / FPS;
    await pg.evaluate(([dt, c]) => window.__step(dt, c), [1000 / FPS, keys(HEART, t)]);
    const lad = await pg.evaluate((n) => window.ECGStudioApp.coronaryScreen(n), node);
    const from = { x: w * 0.86, y: h * 0.62 }, u = ease(Math.min(1, Math.max(0, (t - 1.6) / 0.9)));
    const on = t >= 1.5 && t < 4.2, p = { x: lerp(from.x, lad.x, u), y: lerp(from.y, lad.y, u) };
    const rips = TAP.filter((tt) => t >= tt && t < tt + 0.45).map((tt) => ({ ...lad, k: (t - tt) / 0.45 }));
    if (!done && t >= TAP[1]) { done = true; await pg.evaluate((n) => { const A = window.ECGStudioApp; A.ischemia.occlude(n); A.ischemia.hours(1); }, node); }
    await pg.evaluate(([p, on, r]) => { window.__ptr(p.x, p.y, on); window.__rip(r); }, [p, on, rips]);
    await grab(P.cdp);
  }
  await P.ctx.close();
}
// the tablet simulator: the two panes (heart and the 12-lead), then the four-chamber cut with the conduction system
async function recordTabletSim(browser, url, dir) {
  const [w, h, dsf, secs] = CLIPS.tabletSim, P = await simPage(browser, url, w, h, dsf, 'r=72'), pg = P.pg;
  await pg.evaluate(() => window.ECGStudioApp.tour.outside()); await pg.waitForTimeout(1500);
  await pg.evaluate(STEP_JS);
  const HEART = [[0, -10, 4, 1.0], [3.0, 10, 2, 0.98]], HEART2 = [[3.0, -8, 0, 1.0], [secs, 12, -2, 0.95]];
  for (let i = 0; i < 300; i++) await pg.evaluate((c) => window.__step(1000 / 32, c), keys(HEART, 0));
  const grab = enc(dir); let cut = false;
  for (let f = 0; f < Math.round(secs * FPS); f++) {
    const t = f / FPS;
    if (!cut && t >= 3.0) { cut = true; await pg.evaluate(() => { window.ECGStudioApp.tour.cut4(); window.__rebase(); }); }
    await pg.evaluate(([dt, c]) => window.__step(dt, c), [1000 / FPS, t < 3.0 ? keys(HEART, t) : keys(HEART2, t)]);
    await grab(P.cdp);
  }
  await P.ctx.close();
}
// Training on a phone: an ECG (Wellens type A, a fixed recipe), named right: sinus rhythm and Wellens, Submit, the result
async function trainingPage(browser, url, w, h, dsf) {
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
  return { ctx, pg, cdp: await ctx.newCDPSession(pg) };
}
async function recordPhoneTrain(browser, url, dir, cardsDir) {
  const [w, h, dsf, secs] = CLIPS.phoneTrain, P = await trainingPage(browser, url, w, h, dsf), pg = P.pg;
  await pg.evaluate(POINTER_JS);
  await pg.evaluate(() => new Promise((res) => {
    const g = window.ECGTraining.gen, wk = g.workers.filter((x) => x.ready)[0], req = ++g.req;
    g.cb[req] = (it) => { g.queue.unshift({ ...it, tag: '' }); res(); }; g.by[req] = wk; wk.busy++;
    wk.w.postMessage({ type: 'build', recipe: { rhythm: 'sinus', rate: 72, seed: 11, abn: [{ k: 'wellensA' }] }, req });
  }));
  // the home screen's cards (rating, streak) for the stage
  fs.mkdirSync(cardsDir, { recursive: true });
  const shot = async (sel, name) => { const el = await pg.$(sel); if (el) await el.screenshot({ path: path.join(cardsDir, name) }); else console.log('  WARNING: no', sel); };
  for (const [sel, name] of [['#hRating', 'rating.png'], ['#hStreak', 'streak.png']]) {   // (the whole card around the number)
    const el = await pg.evaluateHandle((s) => document.querySelector(s).parentElement, sel); await el.asElement().screenshot({ path: path.join(cardsDir, name) });
  }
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
    await grab(P.cdp);
  }
  await pg.evaluate(() => { window.__ptr(0, 0, false); window.__rip([]); });
  await shot('.scorebar', 'score.png');
  const chip = await pg.evaluateHandle(() => [...document.querySelectorAll('#rchips > *')].find((e) => /Wellens/.test(e.textContent)));
  if (chip && chip.asElement()) await chip.asElement().screenshot({ path: path.join(cardsDir, 'chip.png') }); else console.log('  WARNING: no Wellens chip');
  await P.ctx.close();
}
// Training's home on a tablet (one still)
async function shotTabletTrainHome(browser, url, file) {
  const P = await trainingPage(browser, url, 1280, 800, 1.5);
  await P.pg.waitForTimeout(600); await P.pg.screenshot({ path: file, type: 'jpeg', quality: 92 }); await P.ctx.close();
}

// ------------------------------------------------------------------ the stage
const STAGE_CSS = (W, H) => `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #f7f8fb; font-family: 'IBM Plex Sans', sans-serif; }
#bg { position: absolute; inset: 0; }
.dev { position: absolute; transform-origin: 50% 60%; will-change: transform; }
.dev .frame { position: absolute; inset: 0; border-radius: var(--r); background: #0d1116; box-shadow: 0 40px 90px rgba(20,30,50,0.28), 0 8px 24px rgba(20,30,50,0.18), inset 0 0 0 2px #2a313a; }
.dev img.scr { position: absolute; left: var(--b); top: var(--b); width: calc(100% - 2 * var(--b)); height: calc(100% - 2 * var(--b)); border-radius: calc(var(--r) - var(--b)); object-fit: cover; background: #0b131a; }
.card { position: absolute; display: flex; align-items: center; gap: 16px; padding: 18px 26px 18px 18px; border-radius: 22px; background: #fff;
  box-shadow: 0 18px 40px rgba(20,30,50,0.16), 0 3px 10px rgba(20,30,50,0.1); font: 600 28px/1.1 'IBM Plex Sans', sans-serif; color: #17202a; white-space: nowrap; transform-origin: 50% 50%; }
.card .ic { width: 58px; height: 58px; border-radius: 16px; display: grid; place-items: center; }
.card.img { padding: 10px; background: #0b131a; } .card.img img { display: block; border-radius: 14px; max-height: 110px; max-width: 420px; }
.card.leads { gap: 8px; padding: 16px 20px; font: 700 24px 'IBM Plex Sans Condensed', sans-serif; }
.card.leads span { padding: 8px 12px; border-radius: 10px; background: #fde7ec; color: #c2304f; }
.card.strip { padding: 14px; } .card.strip svg { display: block; }
#text { position: absolute; color: #17202a; }
#text .small { font-weight: 500; color: #5d6b78; white-space: nowrap; }
#text .bold { font: 700 var(--bold)/1.06 'IBM Plex Sans Condensed', sans-serif; margin-top: 12px; }
#text .bold span { display: inline-block; }
#logo { position: absolute; display: flex; flex-direction: column; align-items: center; left: 50%; transform: translateX(-50%); }
#logo .mark { width: 300px; height: 300px; } #logo .mark svg { width: 100%; height: 100%; display: block; } #logo .name { font: 700 120px/1 'IBM Plex Sans Condensed', sans-serif; color: #17202a; margin-top: 10px; }
#logo .name span { color: #ef5b7a; } #logo .tag { font-size: 40px; font-weight: 500; color: #5d6b78; margin-top: 18px; min-height: 52px; white-space: nowrap; }
#logo .row { display: flex; gap: 24px; margin-top: 34px; align-items: center; }
#logo .url { padding: 20px 46px; border-radius: 999px; background: #ef5b7a; color: #160a0d; font-size: 52px; font-weight: 700; }
#logo .play { display: flex; align-items: center; gap: 20px; padding: 16px 38px 16px 28px; border-radius: 22px; background: #000; border: 3px solid #a6a6a6; }
#logo .play svg { width: 62px; height: 70px; } #logo .play .t1 { font: 500 22px/1 'IBM Plex Sans'; letter-spacing: 2px; color: #fff; } #logo .play .t2 { font: 600 48px/1.05 'IBM Plex Sans'; color: #fff; white-space: nowrap; }`;
const PLAY_SVG = '<svg viewBox="0 0 90 100"><g stroke-linejoin="round" stroke-width="6"><path d="M6 6 L52 50 L6 94 Z" fill="#00a0ff" stroke="#00a0ff"/><path d="M6 6 L67 36 L52 50 Z" fill="#00d26a" stroke="#00d26a"/><path d="M6 94 L52 50 L67 64 Z" fill="#ff3a44" stroke="#ff3a44"/><path d="M52 50 L67 36 L86 47 Q90 50 86 53 L67 64 Z" fill="#ffc400" stroke="#ffc400"/></g></svg>';
const ICONS = {   // simple line icons on a tinted tile
  heart: ['#fde7ec', '<path d="M12 21s-7.5-4.6-9.3-9.4C1.4 8 3.6 4.5 7 4.5c2 0 3.6 1.2 5 3 1.4-1.8 3-3 5-3 3.4 0 5.6 3.5 4.3 7.1C19.5 16.4 12 21 12 21z" fill="#ef5b7a"/>'],
  ecg: ['#e6f0ff', '<path d="M2 13h4l2-5 3 10 3-14 2 9h6" fill="none" stroke="#3d7bf2" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>'],
  artery: ['#f3e8ff', '<path d="M12 3c-3 5-6 8-6 12a6 6 0 0 0 12 0c0-4-3-7-6-12z" fill="#8b5cf6"/><path d="M9 15a3 3 0 0 0 3 3" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>'],
  cut: ['#e3f8ee', '<path d="M12 3a9 9 0 1 0 0 18" fill="#2fbf71"/><path d="M12 3a9 9 0 1 1 0 18" fill="none" stroke="#2fbf71" stroke-width="2"/><path d="M12 2v20" stroke="#17202a" stroke-width="2" stroke-dasharray="2 2"/>'],
};

// the stage at time t: returns the HTML state (applied by the page's own render function)
const STAGE_JS = () => {
  const $ = (id) => document.getElementById(id);
  window.__render = (s) => {
    // background blobs (SVG paths, drifting and changing shape) and the flood transitions
    $('bg').innerHTML = s.blobs;
    for (const [id, d] of Object.entries(s.devs)) {
      const el = $(id); el.style.display = d ? 'block' : 'none'; if (!d) continue;
      el.style.left = d.x + 'px'; el.style.top = d.y + 'px'; el.style.width = d.w + 'px'; el.style.height = d.h + 'px';
      el.style.transform = `perspective(2400px) translate(${d.tx}px, ${d.ty}px) rotateY(${d.ry}deg) rotateZ(${d.rz}deg) scale(${d.sc})`;
      el.style.opacity = d.op;
      const img = el.querySelector('img'); if (img.dataset.src !== d.src) { img.src = d.src; img.dataset.src = d.src; }
    }
    $('cards').innerHTML = s.cards; $('text').innerHTML = s.text; $('text').style.cssText = s.textCss;
    $('logo').innerHTML = s.logo; $('logo').style.top = s.logoTop + 'px'; $('logo').style.display = s.logo ? 'flex' : 'none';
    return Promise.all([...document.images].map((i) => (i.complete && i.naturalWidth ? null : i.decode().catch(() => null))));
  };
};
function blobPath(cx, cy, r, t, seed) {   // a soft blob: a radius that breathes with three slow waves
  const n = 64, pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + 0.1 * Math.sin(3 * a + t * 0.9 + seed) + 0.07 * Math.sin(5 * a - t * 1.3 + seed * 2) + 0.05 * Math.sin(2 * a + t * 0.6 + seed * 3);
    pts.push([cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]);
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; d += ` Q${p[0].toFixed(1)},${p[1].toFixed(1)} ${m[0].toFixed(1)},${m[1].toFixed(1)}`; }
  return d + 'Z';
}
const PINK = '#ef5b7a', BLUE = '#3d7bf2', GREEN = '#2fbf71';
const seg = (t, [a, b]) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const back = (u) => { const c = 1.6; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };   // ease out with a slight overshoot

function stageState(t, clipsDir, cardsDir) {
  const { W, H } = L, D = Math.hypot(W, H);
  // blobs: [colour, cx, cy, r] per scene, drifting; a flood: one blob grows past the corners, then shrinks away
  const sc = t < T.flood1[1] ? 'intro' : t < T.wipe2[1] ? 'phone' : t < T.flood3[1] ? 'tablet' : t < T.outro[0] ? 'both' : 'outro';
  const set = {
    intro: [[PINK, 0.16, 0.2, 0.2], [BLUE, 0.86, 0.82, 0.22], [GREEN, 0.92, 0.12, 0.1]],
    phone: [[PINK, 0.78, 0.5, 0.34], [BLUE, 0.1, 0.92, 0.16], [GREEN, 0.95, 0.1, 0.08]],
    tablet: [[BLUE, 0.7, 0.46, 0.36], [GREEN, 0.06, 0.12, 0.14], [PINK, 0.94, 0.94, 0.1]],
    both: [[GREEN, 0.64, 0.58, 0.32], [PINK, 0.2, 0.1, 0.14], [BLUE, 0.92, 0.14, 0.12]],
    outro: [[PINK, 0.12, 0.18, 0.18], [BLUE, 0.88, 0.84, 0.2], [GREEN, 0.9, 0.14, 0.09]],
  }[sc];
  let blobs = set.map(([c, x, y, r], i) => `<path d="${blobPath(x * W + 40 * Math.sin(t * 0.5 + i), y * H + 30 * Math.cos(t * 0.4 + i * 2), r * H * (sc === 'intro' || sc === 'outro' ? 1 : 1.15), t, i + 1)}" fill="${c}" opacity="${i ? 0.9 : 0.95}"/>`).join('');
  for (const [win, col, ox, oy] of [[T.flood1, PINK, 0.16, 0.2], [T.wipe2, BLUE, 0.1, 0.92], [T.flood3, GREEN, 0.64, 0.58]]) {
    if (t >= win[0] - 0.35 && t < win[1] + 0.35) {   // grows to cover (to the scene's cut), then shrinks away into the next
      const mid = (win[0] + win[1]) / 2, u = t < mid ? ease(seg(t, [win[0] - 0.35, mid])) : 1 - ease(seg(t, [mid, win[1] + 0.35]));
      blobs += `<path d="${blobPath(ox * W, oy * H, 40 + u * D * 1.05, t, 7)}" fill="${col}"/>`;
    }
  }
  blobs = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${blobs}</svg>`;
  // devices: slide in (from below-right with a tilt that settles), drift, slide out
  const frame = (name, at) => path.join(clipsDir, name, `f${String(Math.max(0, Math.min(Math.round(at * FPS), Math.round(CLIPS[name][3] * FPS) - 1))).padStart(4, '0')}.jpg`);
  const dev = (box, src, inT, outT, dirIn, dirOut, extra = {}) => {
    if (t < inT - 0.01 || t > outT + 0.7) return null;
    const ui = back(Math.min(1, (t - inT) / 0.9)), uo = ease(seg(t, [outT, outT + 0.6]));
    const tx = (1 - ui) * dirIn[0] + uo * dirOut[0], ty = (1 - ui) * dirIn[1] + uo * dirOut[1] + Math.sin(t * 1.1) * 6;
    return { ...box, src: 'file://' + src, tx, ty, ry: (1 - ui) * -18 + uo * 14 + Math.sin(t * 0.7) * 1.5, rz: (1 - ui) * 6 - uo * 4, sc: (extra.sc || 1) * (1 + 0.02 * seg(t, [inT, outT])), op: 1 };
  };
  const devs = {
    phoneDev: t < T.both[0] - 0.1 ? dev(L.phone, frame('phoneSim', t - T.phone[0]), T.phone[0], T.wipe2[0], [300, 700], [-1400, 80]) : dev(L.bothPhone, frame('phoneTrain', t - T.both[0]), T.both[0] + 0.25, T.outro[0], [200, 900], [-300, 1100]),
    tabletDev: t < T.both[0] - 0.1 ? dev(L.tablet, frame('tabletSim', t - T.tablet[0]), T.tablet[0], T.flood3[0], [900, 300], [-300, 900], { sc: 1 }) : dev(L.bothTablet, path.join(clipsDir, 'tablet-train-home.jpg'), T.both[0], T.outro[0], [900, -200], [600, -900]),
  };
  // cards: pop out of the device (from its edge, overshooting), float, tuck back in before the scene ends
  const scene = t >= T.both[0] ? 'both' : t >= T.tablet[0] ? 'tablet' : t >= T.phone[0] ? 'phone' : null;
  let cards = '';
  if (scene) {
    const [s0, s1] = T[scene], box = scene === 'phone' ? L.phone : scene === 'tablet' ? L.tablet : L.bothPhone;
    CARDS[scene].forEach(([at, kind, a, b], i) => {
      const u = back(Math.min(1, Math.max(0, (t - s0 - at) / 0.55))), v = ease(seg(t, [s1 - 0.55 - 0.06 * i, s1 - 0.15 - 0.06 * i]));
      const k = Math.max(0, u - v * 1.0); if (t - s0 < at || k <= 0.001) return;
      const [x1, y1] = L.cards[scene][i], side = x1 < box.x + box.w / 2 ? 'l' : 'r';
      const x0 = box.x + box.w / 2, y0 = box.y + box.h / 2;
      const x = lerp(x0, x1, k) + Math.sin(t * 1.3 + i) * 5, y = lerp(y0, y1, k) + Math.cos(t * 1.1 + i) * 6;
      let inner;
      if (kind === 'icon') inner = `<div class="ic" style="background:${ICONS[a][0]}"><svg viewBox="0 0 24 24" width="34" height="34">${ICONS[a][1]}</svg></div>${b}`;
      else if (kind === 'leads') inner = a.split(' ').map((x) => `<span>${x}</span>`).join('');
      else if (kind === 'strip') inner = `<svg width="300" height="96" viewBox="0 0 300 96"><rect width="300" height="96" rx="12" fill="#fff4f5"/>${Array.from({ length: 31 }, (_, j) => `<path d="M${j * 10} 0V96" stroke="${j % 5 ? '#f6c9d1' : '#eb8d9f'}" stroke-width="${j % 5 ? 0.6 : 1.1}"/>`).join('')}${Array.from({ length: 10 }, (_, j) => `<path d="M0 ${j * 10 + 3}H300" stroke="${j % 5 ? '#f6c9d1' : '#eb8d9f'}" stroke-width="${j % 5 ? 0.6 : 1.1}"/>`).join('')}<path d="M0 63 h20 q5 -8 10 0 h10 l4 6 l6 -46 l6 52 l4 -12 h16 q12 -16 24 0 h28 q5 -8 10 0 h10 l4 6 l6 -46 l6 52 l4 -12 h16 q12 -16 24 0 h30" fill="none" stroke="#141414" stroke-width="2.6" stroke-linejoin="round"/><text x="12" y="22" font-family="IBM Plex Sans Condensed" font-weight="700" font-size="18" fill="#5b2430">II</text></svg>`;
      else inner = `<img src="file://${path.join(cardsDir, a + '.png')}">`;
      cards += `<div class="card ${kind === 'icon' ? '' : kind}" style="left:${x}px;top:${y}px;transform:translate(-50%,-50%) scale(${0.3 + 0.7 * k}) rotate(${(1 - k) * (side === 'l' ? -10 : 10)}deg);opacity:${Math.min(1, k * 1.6)}">${inner}</div>`;
    });
  }
  // the text: the small line types on, the bold line's words rise and sharpen one by one
  let text = '', textCss = 'display:none';
  if (scene) {
    const [s0, s1] = T[scene], [small, bold] = TEXT[scene], lt = t - s0 - 0.5, fade = 1 - ease(seg(t, [s1 - 0.45, s1 - 0.05]));
    if (lt > 0) {
      const n = Math.min(small.length, Math.floor(lt / 0.035));
      const words = bold.split(' '), w = words.map((word, i) => { const u = ease(Math.max(0, Math.min(1, (lt - 0.9 - i * 0.12) / 0.35)));
        return `<span style="opacity:${u};transform:translateY(${(1 - u) * 26}px);filter:blur(${(1 - u) * 8}px)">${word}</span>`; }).join(' ');
      text = `<div class="small" style="font-size:${L.text.small}px">${small.slice(0, n)}</div><div class="bold">${w}</div>`;
      const tx = scene === 'both' ? L.text.x - 40 : L.text.x;
      textCss = `left:${tx}px;top:${L.text.y}px;width:${L.text.w}px;--bold:${L.text.bold}px;opacity:${fade}`;
    }
  }
  // the logo: intro (the voxel logo builds, the name, the tagline types) and outro (with the address and Google Play)
  let logo = '', logoTop = 0;
  if (t < T.flood1[0] + 0.3) {
    const lt = t - 0.1, nm = ease(seg(lt, [1.0, 1.4])), tag = 'A 3D heart that computes its own ECG', n = Math.max(0, Math.min(tag.length, Math.floor((lt - 1.5) / 0.028)));
    logo = `<div class="mark">${logoSvg(Math.max(0, lt * 1.1))}</div><div class="name" style="opacity:${nm};transform:translateY(${(1 - nm) * 20}px)">ECG <span>Studio</span></div><div class="tag">${tag.slice(0, n)}</div>`;
    logoTop = (L.H - 620) / 2;
  } else if (t >= T.outro[0] + 0.3) {
    const lt = t - T.outro[0] - 0.3, nm = ease(seg(lt, [0.9, 1.3])), tg = ease(seg(lt, [1.2, 1.6])), ur = back(Math.min(1, Math.max(0, (lt - 1.5) / 0.5)));
    logo = `<div class="mark">${logoSvg(Math.max(0, lt * 1.1))}</div><div class="name" style="opacity:${nm};transform:translateY(${(1 - nm) * 20}px)">ECG <span>Studio</span></div><div class="tag" style="opacity:${tg}">A 3D heart that computes its own ECG</div>`
      + `<div class="row" style="opacity:${Math.min(1, ur)};transform:scale(${0.85 + 0.15 * ur})"><div class="url">ecgstudio.app</div><div class="play">${PLAY_SVG}<div><div class="t1">GET IT ON</div><div class="t2">Google Play</div></div></div></div>`;
    logoTop = (L.H - 820) / 2;
  }
  return { blobs, devs, cards, text, textCss, logo, logoTop };
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n), clipsDir = f('clips'), cardsDir = f('cards');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'] });
  if (ONLY || !SKIP || !fs.existsSync(path.join(clipsDir, 'phoneTrain'))) {
    // temporary pages: the simulator with the canvas pixel-ratio caps raised; Training with the purchase lock off
    const simTmp = path.join(root, '.rec-index.html'), trTmp = path.join(root, 'app', '.rec-training.html');
    fs.writeFileSync(simTmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8').split('Math.min(1.5, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio'));
    fs.writeFileSync(trTmp, fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8').replace('<meta name="premium" content="1">', '<meta name="premium" content="0">'));
    try {
      const want = (d) => !ONLY || ONLY.includes(d);
      for (const d of ['phoneSim', 'tabletSim', 'phoneTrain']) if (want(d)) fs.rmSync(path.join(clipsDir, d), { recursive: true, force: true });
      if (want('phoneSim')) { console.log('  recording the phone simulator'); await recordPhoneSim(browser, 'file://' + simTmp, path.join(clipsDir, 'phoneSim')); }
      if (want('tabletSim')) { console.log('  recording the tablet simulator'); await recordTabletSim(browser, 'file://' + simTmp, path.join(clipsDir, 'tabletSim')); }
      if (want('phoneTrain')) { console.log('  recording Training on a phone'); await recordPhoneTrain(browser, 'file://' + trTmp, path.join(clipsDir, 'phoneTrain'), cardsDir);
        await shotTabletTrainHome(browser, 'file://' + trTmp, path.join(clipsDir, 'tablet-train-home.jpg')); }
    } finally { fs.rmSync(simTmp, { force: true }); fs.rmSync(trTmp, { force: true }); }
  }
  // the stage
  const { W, H } = L, ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), page = await ctx.newPage();
  const devHtml = (id, box, r, b) => `<div class="dev" id="${id}" style="--r:${r}px;--b:${b}px"><div class="frame"></div><img class="scr"></div>`;
  fs.writeFileSync(f('.stage.html'), `<!doctype html><html><head><meta charset="utf-8"><style>${STAGE_CSS(W, H)}</style></head><body><div id="bg"></div>${devHtml('tabletDev', L.tablet, 40, 18)}${devHtml('phoneDev', L.phone, 56, 13)}<div id="cards"></div><div id="text"></div><div id="logo"></div></body></html>`);
  await page.goto('file://' + f('.stage.html'));
  // (the fonts load before the first frame: with font-display block, text drawn before they arrive is invisible)
  await page.evaluate(() => Promise.all(["700 120px 'IBM Plex Sans Condensed'", "500 40px 'IBM Plex Sans'", "600 28px 'IBM Plex Sans'", "700 52px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(STAGE_JS);
  const times = PREVIEW || Array.from({ length: Math.round(TOTAL * FPS) }, (_, k) => k / FPS);
  const cdp = await ctx.newCDPSession(page);
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-shortest', '-movflags', '+faststart', f(`ecgstudio-showcase-${FORMAT}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const [k, t] of times.entries()) {
    await page.evaluate((s) => window.__render(s), stageState(t, clipsDir, cardsDir));
    if (process.env.SHOW_DEBUG) console.log(t, await page.evaluate(() => [...document.querySelectorAll('#logo > *')].map((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return `${e.className} ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} op${c.opacity} vis${c.visibility} col${c.color}`; }).join(' | ')));
    const r = await cdp.send('Page.captureScreenshot', { format: PREVIEW ? 'png' : 'jpeg', quality: PREVIEW ? undefined : 95 });
    if (PREVIEW) fs.writeFileSync(f(`stage-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64'));
    else if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (!PREVIEW && k % (FPS * 2) === 0) console.log(`  stage ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  fs.rmSync(f('.stage.html'), { force: true });
  await browser.close();
  console.log(PREVIEW ? 'stills in ' + out : f(`ecgstudio-showcase-${FORMAT}.mp4`));
})().catch((e) => { console.error(e); process.exit(1); });
