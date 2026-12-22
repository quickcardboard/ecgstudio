// The screens of the showcase with the Rhythm Devices Module (tools/promo_tour.js): each clip is a real recording of the
// app, stepped by hand. Full-frame hearts (the page's 3D pane over the whole viewport) and phone/tablet screens.
//   node tools/promo_tour_clips.js <clipsdir> <name> [t1,t2,…]     (times: stills of the clip only)
// Writes <clipsdir>/<name>/fNNNN.jpg and track.json: { samples: [[ms, 12 leads…]…], frames: { n: { t, …points } } }.
// The app draws every frame here (DRAW_GAP 0; on touch it draws at most every 30 ms) and nothing while settling (__nodraw).
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const { ease } = require('./promo_logo.js');
const root = path.resolve(__dirname, '..'), FPS = 60;
const lerp = (a, b, u) => a + (b - a) * u, seg = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
const keys = (ks, t) => { const k = ks.findIndex((c) => c[0] > t); if (k < 0) return ks[ks.length - 1].slice(1); if (k === 0) return ks[0].slice(1);
  const a = ks[k - 1], b = ks[k], u = ease((t - a[0]) / (b[0] - a[0])); return a.slice(1).map((v, i) => lerp(v, b[i + 1], u)); };
const HERO = { w: 1280, h: 720, dsf: 1.5 }, PANEL = { w: 480, h: 720, dsf: 1.5 }, PHONE = { w: 390, h: 844, dsf: 2, touch: true }, TAB = { w: 1180, h: 820, dsf: 1.6, touch: true }, TABUP = { w: 800, h: 900, dsf: 1.5, touch: true };
const T = { shock: 1.35, tap: 0.9, cut: 0.7, lbbb: 1.0, tabletAnswer: 1.3, lesson: 0.7, thread: [0.15, 1.15] };

// ---- page helpers
const STEP_JS = () => {
  let q = []; window.__t = performance.now(); performance.now = () => window.__t;
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  const app = window.ECGStudioApp, C = app && app.tour && app.tour.controls(), V = window.THREE && window.THREE.Vector3;
  if (C) {
    const cam = C.object; let off0, up, side;
    window.__rebase = () => { off0 = cam.position.clone().sub(C.target); up = cam.up.clone(); side = new V().crossVectors(up, off0).normalize(); };
    window.__rebase();
    window.__cam = (az, el, dist, roll = 0) => {
      const off = off0.clone().applyAxisAngle(side, -el * Math.PI / 180).applyAxisAngle(up, az * Math.PI / 180).multiplyScalar(dist);
      cam.position.copy(C.target).add(off); cam.up.copy(up); C.update(); cam.up.copy(up).applyAxisAngle(off.clone().normalize(), roll * Math.PI / 180); cam.lookAt(C.target); C.dispatchEvent({ type: 'change' });
    };
    const S = () => app.sim; window.__buf = []; let hooked = null;
    window.__hook = () => { if (hooked === S()) return; hooked = S(); hooked.onSample((t, v) => window.__buf.push([Math.round(t), ...Array.from(v).slice(0, 12).map((x) => +x.toFixed(3))])); };
    window.__hook();
  }
  window.__step = (dt, c) => { window.__t += dt; if (window.__hook) window.__hook(); if (c) window.__cam(...c); const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  window.__settle = (ms) => { window.__nodraw = true; for (let i = 0; i < ms / 31; i++) window.__step(31); window.__nodraw = false; };
};
const POINTER_JS = () => {
  const p = document.createElement('div'); p.id = 'pPtr'; p.style.cssText = 'position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,255,255,.55);border:3px solid #fff;box-shadow:0 3px 14px rgba(0,0,0,.5);z-index:2147483647;pointer-events:none;display:none';
  document.body.appendChild(p);
  window.__ptr = (x, y, on, press) => { p.style.display = on ? 'block' : 'none'; p.style.transform = `translate(${x}px,${y}px) scale(${press ? 0.72 : 1})`; p.style.background = press ? 'rgba(239,91,122,.85)' : 'rgba(255,255,255,.55)'; };
  window.__rect = (sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 0); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; };
};
const CLEAR = () => { window.__clear3d = true; };
const FULL_CSS = `html, body, #pane3d { background: transparent !important; box-shadow: none !important; } body * { visibility: hidden !important; } #c3d { visibility: visible !important; }
  html body #pane3d#pane3d { position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; min-width: 100vw !important; max-width: none !important; max-height: none !important; z-index: 2147483600 !important; border-radius: 0 !important; margin: 0 !important; border: 0 !important; }
  #pane3d > :not(#c3d):not(#genIcon):not(#labels) { display: none !important; } #labels { visibility: hidden; } #c3d { width: 100% !important; height: 100% !important; }
  #genIcon { opacity: 0 !important; position: absolute !important; left: auto !important; right: 70px !important; top: 60px !important; bottom: auto !important; width: 150px !important; height: 150px !important; }`;
const ev = (pg, fn, a) => pg.evaluate(fn, a);

async function open(browser, v, url, init) {
  const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dsf, isMobile: !!v.touch, hasTouch: !!v.touch, colorScheme: 'dark' });
  await ctx.addInitScript(() => { for (const k of ['ecgstudio.tour', 'ecgstudio.devicesPreview', 'ecgstudio.owned.devices', 'ecgstudio.premiumPreview', 'ecgstudio.owned.training']) localStorage.setItem(k, '1'); });
  if (init) await ctx.addInitScript(init);
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url); return pg;
}
async function sim(browser, v, urls, query, hash, full) {
  const pg = await open(browser, v, `${urls.sim}?noworker${query}#${hash}`, full && CLEAR);
  await pg.waitForFunction(() => window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 });
  if (full) await pg.addStyleTag({ content: FULL_CSS });
  await ev(pg, () => { window.dispatchEvent(new Event('resize')); window.ECGStudioApp.tour.closeAll(); });
  await pg.waitForTimeout(800); return pg;
}
const step = (pg, dt, c) => ev(pg, ([dt, c]) => window.__step(dt, c), [dt, c]);

// ---- the clips: { v: viewport, secs, setup(browser, urls) → page, frame(pg, t, dt) → tracked points }
const once = () => { const done = new Set(); return async (k, cond, fn) => { if (cond && !done.has(k)) { done.add(k); await fn(); } }; };
const CLIPS = {
  // the hook: VF, a shock, the first normal beats (four-chamber cut)
  hook: () => { const at = once(); return { v: HERO, secs: 3.4,
    setup: async (b, u) => { const pg = await sim(b, HERO, u, '', 'r=84&a=vf', true); await ev(pg, () => window.ECGStudioApp.tour.cut4()); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(5000)); return pg; },
    frame: async (pg, t, dt) => { await at('shock', t >= T.shock, () => ev(pg, () => document.getElementById('btnShock').click())); await step(pg, dt, keys([[0, -16, 6, 0.92, -7], [T.shock, 0, 2, 0.7, 4], [2.35, 4, 0, 0.78, 0], [2.85, Number(process.env.AZ || -38), Number(process.env.EL || 24), 1.05, 0], [3.4, Number(process.env.AZ || -38), Number(process.env.EL || 24), 1.05, 0]], t)); return {}; } }; },
  // the phone: a double tap on the LAD, the ST segments rise
  phoneSim: () => { const at = once(); let node; return { v: PHONE, secs: 4.4,
    setup: async (b, u) => { const pg = await sim(b, PHONE, u, '&app', 'r=84'); await ev(pg, () => { window.ECGStudioApp.tour.outside(); window.ECGStudioApp.tour.group(2); }); await pg.waitForTimeout(800); await ev(pg, STEP_JS); await ev(pg, POINTER_JS);
      await ev(pg, () => window.__settle(6000)); node = await ev(pg, () => { const l = window.ECGStudioApp.model.coronary.branches.LAD; return l[Math.round(l.length * 0.3)]; }); return pg; },
    frame: async (pg, t, dt) => {
      await at('occ', t >= T.tap + 0.18, () => ev(pg, (n) => window.ECGStudioApp.tour.occlude(n), node));
      await step(pg, dt, keys([[0, 35, 6, 0.95], [4.4, 62, 2, 0.83]], t));
      const lad = await ev(pg, (n) => window.ECGStudioApp.coronaryScreen(n), node), k = ease(seg(t, T.tap - 0.7, T.tap - 0.05));
      await ev(pg, (a) => window.__ptr(...a), [lerp(330, lad.x, k), lerp(560, lad.y, k), t > T.tap - 0.7 && t < T.tap + 0.45, [0, 0.18].some((o) => t >= T.tap + o && t < T.tap + o + 0.09)]);
      return { lad }; } }; },
  // the tablet: the heart opened, the left bundle blocked
  tabletSim: () => { const at = once(); return { v: TAB, secs: 3.6,
    setup: async (b, u) => { const pg = await sim(b, TAB, u, '&app', 'r=84'); await ev(pg, () => window.ECGStudioApp.tour.outside()); await pg.waitForTimeout(800); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(7000)); return pg; },
    frame: async (pg, t, dt) => {
      await at('cut', t >= T.cut, () => ev(pg, () => { window.ECGStudioApp.tour.cut4(); window.__rebase(); }));
      await at('lbbb', t >= T.lbbb, () => ev(pg, () => window.ECGStudioApp.tour.block('LBB')));
      await step(pg, dt, t < T.cut ? keys([[0, -20, 6, 1.05], [T.cut, 10, 2, 0.95]], t) : keys([[T.cut, -10, 0, 1.0], [3.6, 11, -2, 0.92]], t));
      return { lbb: t >= T.cut ? await ev(pg, () => window.ECGStudioApp.tour.conductionSpot('LBB')) : null }; } }; },
  // the lead directions around the turning heart, one after another highlighted
  leads: () => ({ v: HERO, secs: 3.6,
    setup: async (b, u) => { const pg = await open(b, HERO, `${u.sim}?learn&noworker`, CLEAR); await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp && window.ECGStudioApp.learn, null, { timeout: 180000 }); await pg.waitForTimeout(1000);
      await ev(pg, () => { const D = window.ECGLearn.data, l = (D.lessons || D).units.find((x) => x.id === 4).lessons.find((x) => x.id === '4.1'); l.steps[0] = { kind: 'Set-up', layout: 'A', heart: { view: 'outside', speed: 1, rate: 84, leads: { show: 'all', vector: false } }, text: ' ' }; window.ECGLearn.start('4.1', 0); });
      await pg.addStyleTag({ content: FULL_CSS + '#labels, #labels * { visibility: visible !important; } #labels > * { font-size: 19px !important; background: #13202b !important; opacity: 1 !important; } ' }); await ev(pg, () => window.dispatchEvent(new Event('resize'))); await pg.waitForTimeout(800); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(5000)); return pg; },
    frame: async (pg, t, dt) => { const L = ['I', 'II', 'V1', 'V5'], hi = L[Math.min(3, Math.floor(t / 0.85))];
      await ev(pg, (h) => { if (window.__hi !== h) { window.__hi = h; window.ECGStudioApp.learn.leads({ show: 'all', hi: [h], vector: false }); } }, hi);
      await step(pg, dt, keys([[0, -42, 10, 1.05, 0], [3.6, 38, 4, 0.92, 0]], t)); return { hi }; } }),
  // the leads threaded into the heart (complete heart block, no escape), then every beat paced
  pace: () => { const at = once(); return { v: HERO, secs: 3.8,
    setup: async (b, u) => { const pg = await sim(b, HERO, u, '&prog', 'r=78&b=AVN.complete&je=0&ve=0', true); await ev(pg, () => window.ECGStudioApp.tour.cut4()); await pg.waitForTimeout(500);
      await ev(pg, () => window.ECGStudioApp.device({ type: 'dual' })); await pg.addStyleTag({ content: '#genIcon { right: 290px !important; }' }); await pg.waitForTimeout(500); await ev(pg, STEP_JS); await ev(pg, () => { window.ECGStudioApp.sim.setDevice(null); window.__settle(8000); });
      await ev(pg, () => {   // (a lead threaded: its tube drawn from the vein to u of its length, the tip riding on the end, the ring shown when it is home)
        const T3 = window.THREE, groups = []; window.ECGStudioApp.scene.traverse((o) => { if (/^lead[AVL]$/.test(o.name)) groups.push(o); });
        window.__thread = (u) => { for (const g of groups) {
          const tubes = g.children.filter((m) => m.geometry.type === 'TubeGeometry'), main = tubes.reduce((a, m) => (m.geometry.index.count > a.geometry.index.count ? m : a), tubes[0]), geo = main.geometry, P = geo.attributes.position, ring = 9, n = P.count / ring - 1, k = Math.max(0, Math.min(n, Math.round(u * n)));
          geo.setDrawRange(0, k * 8 * 6); const c = new T3.Vector3(); for (let j = 0; j < 8; j++) c.add(new T3.Vector3().fromBufferAttribute(P, k * ring + j)); c.multiplyScalar(1 / 8);
          const tips = g.children.filter((m) => m.geometry.type === 'SphereGeometry'); for (const m of tips) { m.userData.home = m.userData.home || m.position.clone(); m.position.copy(u >= 1 ? m.userData.home : c); }
          for (const m of g.children) if (m.geometry.type === 'CylinderGeometry') m.visible = u >= 1;
        } };
      }); return pg; },
    frame: async (pg, t, dt) => {
      const u = ease(seg(t, ...T.thread)); if (t < T.thread[1] + 0.1) await ev(pg, (u) => window.__thread(u), u);
      await at('on', t >= T.thread[1] + 0.05, () => ev(pg, () => { const a = window.ECGStudioApp; a.device({ type: 'dual' }); }));
      await step(pg, dt, keys([[0, -26, 4, 0.92, -5], [1.2, -4, 2, 0.66, 0], [3.8, 13, -2, 0.76, 3]], t));
      return { A: await ev(pg, () => window.ECGStudioApp.deviceTip('A')), V: await ev(pg, () => window.ECGStudioApp.deviceTip('V')) }; } }; },
  // the programmer beside the 12-lead (a dual chamber pacemaker over complete heart block)
  programmer: () => ({ v: TAB, secs: 5.6,
    setup: async (b, u) => { const pg = await sim(b, TAB, u, '&prog&dev=dual', 'r=78'); await ev(pg, () => window.ECGStudioApp.tour.block('AVN')); await pg.waitForTimeout(500); await pg.locator('#genIcon').click({ force: true }); await pg.waitForTimeout(800);
      await ev(pg, STEP_JS); await ev(pg, () => window.__settle(11000)); return pg; },
    frame: async (pg, t, dt) => { await step(pg, dt); return {}; } }),
  // a Device clinic visit: the patient's card
  clinic: () => ({ v: PHONE, secs: 3.2,
    setup: async (b, u) => { const pg = await open(b, PHONE, `${u.sim}?clinic&noworker&case=${process.env.TOUR_CASE || 'rvFx'}&seed=7`); await pg.waitForFunction(() => window.ECGClinic && window.ECGStudioApp && document.getElementById('loading').hidden, null, { timeout: 180000 }); await pg.waitForTimeout(2500);
      await ev(pg, () => { if (!window.ECGClinic.visit) window.ECGClinic.next('brady'); }); await pg.waitForTimeout(1200); await ev(pg, STEP_JS); return pg; },
    frame: async (pg, t, dt) => { await step(pg, dt); return {}; } }),
  // the course: a lesson opened from the list (phone); a question answered (tablet, upright)
  phoneCourse: () => { const at = once(); let row; return { v: PHONE, secs: 3.6,
    setup: async (b, u) => { const pg = await open(b, PHONE, `${u.sim}?learn&app&noworker`); await pg.waitForFunction(() => window.ECGLearn, null, { timeout: 180000 }); await pg.waitForTimeout(1500); await ev(pg, POINTER_JS); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(2000));
      row = await ev(pg, () => { const b = [...document.querySelectorAll('button, [role=button]')].find((e) => /^\s*4\.1/.test(e.textContent)); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }); if (!row) throw new Error('lesson 4.1 not in the list'); return pg; },
    frame: async (pg, t, dt) => { const k = ease(seg(t, 0.05, T.lesson - 0.05)); await ev(pg, (a) => window.__ptr(...a), [lerp(330, row.x, k), lerp(780, row.y, k), t < T.lesson + 0.2, t >= T.lesson && t < T.lesson + 0.12]);
      await at('tap', t >= T.lesson, () => pg.touchscreen.tap(row.x, row.y)); await step(pg, dt); await ev(pg, () => { for (const e of document.querySelectorAll('body *')) if (!e.children.length && /^\s*Course v\d/.test(e.textContent)) e.style.setProperty('visibility', 'hidden', 'important'); }); return {}; } }; },
  tabletCourse: () => { const at = once(); let c; return { v: TABUP, secs: 3.6,
    setup: async (b, u) => { const pg = await open(b, TABUP, `${u.sim}?learn&app&noworker`); await pg.waitForFunction(() => window.ECGLearn, null, { timeout: 180000 }); await pg.waitForTimeout(1500); await ev(pg, () => window.ECGLearn.start('3.5', 2)); await pg.waitForTimeout(800); await ev(pg, POINTER_JS); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(2500)); return pg; },
    frame: async (pg, t, dt) => { c = c || await ev(pg, () => { const e = document.querySelectorAll('#learn .l-choice')[1], b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }); const k = ease(seg(t, 0.3, T.tabletAnswer - 0.05));
      if (c) { await ev(pg, (a) => window.__ptr(...a), [lerp(700, c.x, k), lerp(840, c.y, k), t > 0.3 && t < T.tabletAnswer + 0.25, t >= T.tabletAnswer && t < T.tabletAnswer + 0.12]); await at('tap', t >= T.tabletAnswer, () => pg.touchscreen.tap(c.x, c.y)); await at('check', t >= T.tabletAnswer + 0.4, () => ev(pg, () => [...document.querySelectorAll('#learn button')].find((b) => /^\s*Check/.test(b.textContent))?.click())); }
      await step(pg, dt); await ev(pg, () => { for (const e of document.querySelectorAll('body *')) if (!e.children.length && /^\s*Course v\d/.test(e.textContent)) e.style.setProperty('visibility', 'hidden', 'important'); }); return {}; } }; },
  // Training: a Wellens ECG named right and submitted (the page's own time; the purchase lock off in the copy)
  train: () => { const at = once(); return { v: TAB, secs: 3.6,
    setup: async (b, u) => {
      const pg = await open(b, TAB, u.train + '?app', () => { const sk = (r) => ({ r, rd: 70, v: 0.06 }), days = {}; for (let i = 1; i <= 23; i++) days[new Date(Date.now() - i * 864e5).toISOString().slice(0, 10)] = { n: 3 };
        localStorage.setItem('ecgTraining.v1', JSON.stringify({ skills: { rhythm: sk(1768), conduction: sk(1752), ischemia: sk(1741), conditions: sk(1760) }, hist: Array.from({ length: 40 }, () => ({ mode: 'train', rated: true, score: 0.9, keys: ['sinus'], title: 'Sinus rhythm', delta: 4, time: 30 })), reviews: [], days })); });
      await pg.waitForFunction(() => window.ECGTraining && window.ECGTraining.gen.ready, null, { timeout: 240000 });
      await pg.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
      await ev(pg, () => new Promise((res) => { const g = window.ECGTraining.gen, wk = g.workers.filter((x) => x.ready)[0], req = ++g.req; g.cb[req] = (it) => { g.queue.unshift({ ...it, tag: '' }); res(); }; g.by[req] = wk; wk.busy++; wk.w.postMessage({ type: 'build', recipe: { rhythm: 'sinus', rate: 72, seed: 11, abn: [{ k: 'wellensA' }] }, req }); }));
      await ev(pg, () => window.ECGTraining.startMode('train')); await pg.waitForTimeout(700); return pg; },
    frame: async (pg, t) => { const key = (c) => `#kbd [data-k="${c}"]`;
      for (const [tt, s] of [[0.1, key('s')], [0.18, key('i')], [0.26, '#suggest button[data-id="sinus"]'], [0.45, key('w')], [0.53, key('e')], [0.61, key('l')], [0.75, '#suggest button[data-id="wellens"]'], [1.1, '#submit']]) await at(s + tt, t >= tt, async () => { await pg.waitForTimeout(60); await pg.locator(s).first().tap({ timeout: 8000 }); });
      return {}; } }; },
};
// three rhythms, each its own panel: the opened heart
for (const [name, hash] of [['af', 'a=af&v=110'], ['flutter', 'a=flutter'], ['chb', 'r=78&b=AVN.complete&je=38']]) CLIPS[name] = () => ({ v: PANEL, secs: 3.8,
  setup: async (b, u) => { const pg = await sim(b, PANEL, u, '&app', hash, true); await ev(pg, () => window.ECGStudioApp.tour.cut4()); await pg.waitForTimeout(500); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(7000)); return pg; },
  frame: async (pg, t, dt) => { await step(pg, dt, keys([[0, -10, 3, 1.12, 0], [3.8, 12, 0, 0.98, 0]], t)); return {}; } });

// a normal and a thick-walled left ventricle, side by side
for (const [name, hash] of [['wallNormal', 'r=80'], ['wallThick', 'r=80&s=lvh']]) CLIPS[name] = () => ({ v: { w: 640, h: 720, dsf: 1.5 }, secs: 3.8,
  setup: async (b, u) => { const pg = await sim(b, { w: 640, h: 720, dsf: 1.5 }, u, '&app', hash, true); await ev(pg, () => window.ECGStudioApp.tour.cut4()); await pg.waitForTimeout(500); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(6000)); return pg; },
  frame: async (pg, t, dt) => { await step(pg, dt, keys([[0, -14, 3, 1.0, 0], [3.8, 12, 0, 0.88, 0]], t)); return {}; } });
// an LAD infarct from 15 minutes to a month: the app's own time slider moved one stop between beats
CLIPS.infarct = () => { const STOPS = [['15 min', 1], ['1 h', 2], ['12 h', 4], ['2 days', 5], ['1 month', 6]]; let k = 0, last = 0; const log = []; return { v: HERO, secs: 4.8,
  setup: async (b, u) => { const pg = await sim(b, HERO, u, '', 'r=84', true); await ev(pg, () => window.ECGStudioApp.tour.outside()); await pg.waitForTimeout(800); await ev(pg, STEP_JS); await ev(pg, () => window.__settle(3000));
    await ev(pg, () => { const A = window.ECGStudioApp, l = A.model.coronary.branches.LAD; A.tour.occlude(l[Math.round(l.length * 0.3)]); window.__stop = (i) => { const e = document.getElementById('ischTime'); e.value = i; e.dispatchEvent(new Event('input', { bubbles: true })); }; window.__stop(1); window.__settle(5200); });
    last = await ev(pg, () => { const V = window.ECGStudioApp.sim.log.vent; return V[V.length - 1].on; }); log.push([last, STOPS[0][0]]); return pg; },
  frame: async (pg, t, dt) => {
    const s = await ev(pg, () => { const S = window.ECGStudioApp.sim, V = S.log.vent; return { t: S.t, on: V[V.length - 1].on }; });
    if (s.on > last + 200) { last = s.on; log.push([last, STOPS[k][0]]); log[log.length - 1].done = false; }
    if (t > 0.9 && k < STOPS.length - 1 && s.t > last + 430 && !log[log.length - 1].done) { log[log.length - 1].done = true; k++; await ev(pg, (i) => window.__stop(i), STOPS[k][1]); }
    await step(pg, dt, keys([[0, 34, 6, 0.86, 0], [4.8, 60, 0, 0.74, 0]], t)); return { k, beats: log.map((x) => [x[0], x[1]]) }; } }; };
// AVNRT: the circuit in the AV node face on (quarter speed), then the whole heart at real speed and adenosine breaking it.
// (The course's page has the dual pathways. Adenosine's AV block is shortened from the app's 3 s to 1.5 s for the video.)
CLIPS.circuit = () => { const at = once(); return { v: HERO, secs: 6.6,
  setup: async (b, u) => { const pg = await open(b, HERO, `${u.sim}?learn&noworker`, CLEAR); await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp && window.ECGStudioApp.learn && window.__g3, null, { timeout: 180000 }); await pg.waitForTimeout(800);
    await ev(pg, () => { const D = window.ECGLearn.data, l = (D.lessons || D).units.find((x) => x.id === 4).lessons.find((x) => x.id === '4.1'); l.steps[0] = { kind: 'Set-up', layout: 'A', heart: { view: 'cut', speed: 1, rate: 84, rhythm: { type: 'avnrt' }, leads: { show: [], vector: false } }, text: ' ' }; window.ECGLearn.start('4.1', 0); });
    await pg.addStyleTag({ content: FULL_CSS }); await ev(pg, () => window.dispatchEvent(new Event('resize'))); await pg.waitForTimeout(1000); await ev(pg, STEP_JS);
    for (let i = 0; i < 60; i++) { if (await ev(pg, () => { window.__settle(400); const S = window.ECGStudioApp.sim; return S.t > 8000 && !window.ECGStudioApp.learn.inducing(); })) break; }
    await ev(pg, () => {
      const L = window.ECGStudioApp.learn, M = window.ECGStudioApp.model, g3 = window.__g3, cam = g3.camera, T3 = window.THREE, cv = g3.renderer.domElement, W = cv.clientWidth, H = cv.clientHeight;
      for (const m of [g3.slowPath, g3.cs.children[0]]) { m.material.depthTest = false; m.renderOrder = 10; }
      L.focus(null); window.__step(16); g3.scene.updateMatrixWorld(true); g3.controls.update = () => false; g3.controls.enabled = false;
      const w = (i) => new T3.Vector3(M.x[i], M.y[i], M.z[i]).applyMatrix4(g3.inner.matrixWorld), sl = M.avnSlow.concat([M.avn[M.avn.length - 2]]).map(w), fa = M.avn.slice(0, M.avn.length - 1).map(w), all = sl.concat(fa);
      const F = all.reduce((a, p) => a.add(p), new T3.Vector3()).multiplyScalar(1 / all.length), T0 = g3.controls.target.clone(), D = cam.position.distanceTo(T0), d0 = cam.position.clone().sub(T0).normalize(), F0 = cam.fov, up = cam.up.clone();
      const n = sl[sl.length - 1].clone().sub(sl[0]).cross(fa[fa.length - 1].clone().sub(fa[0])).normalize(); if (n.dot(d0) < 0) n.negate();
      const q1 = new T3.Quaternion().setFromUnitVectors(d0, n), q0 = new T3.Quaternion(); let K = 1;
      const lerpU = (a, b, x) => a + (b - a) * x, set = (u, k, near) => { const d = d0.clone().applyQuaternion(q0.clone().slerp(q1, u)), t = T0.clone().lerp(F, u); cam.position.copy(t).addScaledVector(d, D * near); cam.up.copy(up); cam.lookAt(t); cam.fov = Math.atan(Math.tan(F0 * Math.PI / 360) / Math.pow(k, u)) * 360 / Math.PI; cam.setViewOffset(W, H, -W * 0.17, H * lerpU(0.06, 0.12, u), W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
      set(1, 1, 1); const sp = all.map((p) => p.clone().project(cam)), xs = sp.map((p) => p.x * W / 2), ys = sp.map((p) => p.y * H / 2); K = Math.min(14, Math.max(3, 235 / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))));
      window.__zoom = (u, near) => set(u, K, near);
      const rings = (mesh, upto) => { const pa = mesh.geometry.attributes.position, N = pa.count / 7, out = []; for (let r = 0; r <= Math.round((N - 1) * upto); r++) { const v = new T3.Vector3(); for (let j = 0; j < 6; j++) v.add(new T3.Vector3().fromBufferAttribute(pa, r * 7 + j)); v.multiplyScalar(1 / 6).applyMatrix4(mesh.matrixWorld).project(cam); out.push([+((v.x + 1) / 2 * W).toFixed(1), +((1 - v.y) / 2 * H).toFixed(1)]); } return out; };
      window.__paths = () => ({ slow: rings(g3.slowPath, 1), fast: rings(g3.cs.children[0], (M.avn.length - 2) / (M.avn.length - 1)).reverse() });
      window.__zoom(0, 0.8); window.__step(16);
    }); return pg; },
  frame: async (pg, t, dt) => { const z = 1 - ease(seg(t, 2.3, 3.1));
    await at('adeno', t >= 1.9, () => ev(pg, () => { const S = window.ECGStudioApp.sim; S.P.adenosineBlock = 1500; S.giveAdenosine(); }));
    await ev(pg, ([u, n]) => window.__zoom(u, n), [z, lerp(0.86, 0.74, t / 6.6)]); await step(pg, dt * lerp(1, 0.25, z));
    return { z, ...(z > 0.4 ? await ev(pg, () => window.__paths()) : {}), broke: await ev(pg, () => { const S = window.ECGStudioApp.sim; return !!(S.adenosine && S.t >= S.adenosine.start); }) }; } }; };

function tempPages(tag) {
  const simTmp = path.join(root, `.rec-tour-${tag}.html`), trTmp = path.join(root, 'app', `.rec-tour-${tag}.html`), src = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const rep = (s, a, b) => { if (!s.includes(a)) throw new Error('not in index.html: ' + a); return s.split(a).join(b); };
  let s = rep(src, "const DRAW_GAP = matchMedia('(pointer: coarse)').matches ? 30 : 14;", 'const DRAW_GAP = 0;');
  s = rep(s, '!hidden3D && !(PG && PG.open) && (++Q.frame % Q.every === 0 || ui.paused) && now - (g3.lastDraw || 0) >= DRAW_GAP', '!hidden3D && !window.__nodraw');
  s = rep(s, 'Math.min(1.5, window.devicePixelRatio', 'Math.min(3, window.devicePixelRatio'); s = s.split('Math.min(2, window.devicePixelRatio').join('Math.min(3, window.devicePixelRatio');
  // (full-frame hearts on a clear background: the stage's light page shows behind; body.clear3d)
  s = rep(s, 'new THREE.WebGLRenderer({ canvas, antialias: true });', 'new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!window.__clear3d });');
  s = rep(s, 'g3.renderer.setClearColor(hex, 1); }', 'g3.renderer.setClearColor(hex, window.__clear3d ? 0 : 1); }'); s = rep(s, 'R.setClearColor(0x13202b, 1);', 'R.setClearColor(0x13202b, window.__clear3d ? 0 : 1);');
  s = rep(s, 'const grp = g3.cs = new THREE.Group();', 'const grp = g3.cs = new THREE.Group(); window.__g3 = g3;');
  // (the circuit's two pathways as neat strands in the close-up)
  if (tag.startsWith('circuit')) for (const [a, b] of [['{ ids: segs.AVN, r: 2.4, rM: 3.0 }', '{ ids: segs.AVN, r: 1.3, rM: 1.3 }'], ['r: 2.0, rM: 2.6 }', 'r: 1.5, rM: 1.5 }'], ['TubeGeometry(curve, tub, isM() ? 2.2 : 1.4, rad, false)', 'TubeGeometry(curve, tub, 1.1, rad, false)']]) s = rep(s, a, b);
  fs.writeFileSync(simTmp, s);
  fs.writeFileSync(trTmp, rep(fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8'), '<meta name="premium" content="1">', '<meta name="premium" content="0">'));
  return { sim: 'file://' + simTmp, train: 'file://' + trTmp, clean: () => { fs.rmSync(simTmp, { force: true }); fs.rmSync(trTmp, { force: true }); } };
}
async function record(name, dir, times) {
  const c = CLIPS[name](), urls = tempPages(name + process.pid), d = path.join(dir, name);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true });
    const pg = await c.setup(browser, urls), cdp = await pg.context().newCDPSession(pg), n = Math.round(c.secs * FPS), want = times && new Set(times.map((t) => Math.round(t * FPS))), clear = await ev(pg, () => !!window.__clear3d), last = want ? Math.max(...want) : n - 1, frames = {};
    if (clear) await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    // (stills: two frames of time per step on the way, none drawn but the wanted ones)
    for (let f = 0; f <= last; f++) {
      const shot = !want || want.has(f); if (want && !shot && f % 2) continue;
      if (want) await ev(pg, (x) => { window.__nodraw = x; }, !shot);
      const pts = await c.frame(pg, f / FPS, want && !shot ? 2000 / FPS : 1000 / FPS);
      if (!shot) continue;
      if (want) await pg.waitForTimeout(150);
      const r = await cdp.send('Page.captureScreenshot', { format: clear ? 'webp' : 'jpeg', quality: 93 });
      fs.writeFileSync(path.join(d, `f${String(f).padStart(4, '0')}.${clear ? 'webp' : 'jpg'}`), Buffer.from(r.data, 'base64'));
      frames[f] = { t: await ev(pg, () => (window.ECGStudioApp ? window.ECGStudioApp.sim.t : 0)), ...pts };
    }
    const samples = await ev(pg, () => (window.__buf || []).slice(-16000));
    fs.writeFileSync(path.join(d, 'track.json'), JSON.stringify({ samples, frames }));
  } finally { await browser.close(); urls.clean(); }
}
module.exports = { CLIPS, T, FPS, record, lerp, seg, keys };
if (require.main === module) record(process.argv[3], path.resolve(process.argv[2]), process.argv[4] ? process.argv[4].split(',').map(Number) : null).then(() => console.log(process.argv[3], 'done')).catch((e) => { console.error(process.argv[3], e.message); process.exit(1); });
