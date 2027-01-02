/* =============================================================================
 * ECG Studio app — Three.js heart view, ECG paper, interpretation, controls
 * ========================================================================== */
(function () {
  'use strict';
  const LH = window.ECGStudio;
  const $ = (id) => document.getElementById(id);
  const EDU = !!window.ECGEdu;   // (the copy for signed-in instructors: with the programmer, without the course, the Device clinic and the website's links)
  const INAPP = !!(window.ECGInApp && window.ECGInApp.active);   // (a module inside the app shell: src/inapp.js)
  // the programmer in the simulator comes with the Rhythm Devices Module (store product 'devices', the author 2026-12-19;
  // src/clinic.js): the same switches. The clinic's own page (?clinic) always has it (its free visit needs it); in the app
  // what the store says; elsewhere the preview's stand-in purchase (?key=, src/previewkey.js), or open on branch previews and local files
  const PROG_PREMIUM = /*__PREMIUM__*/false, PROG_CLINIC = !EDU && /(^|[?&])clinic\b/.test(location.search.slice(1));
  const progShop = { app: false, dev: false, ents: {} };
  function progOwned() {
    if (EDU || PROG_CLINIC || !PROG_PREMIUM) return true;
    if (progShop.app) return progShop.dev || !!progShop.ents.devices;
    let pv = false, own = false; try { pv = localStorage.getItem('ecgstudio.devicesPreview') === '1'; own = localStorage.getItem('ecgstudio.owned.devices') === '1'; } catch (e) { /* no storage */ }
    return pv ? own : /(^|\.)githack\.com$/.test(location.hostname) || location.protocol === 'file:';
  }
  // the pacemaker programmer (src/programmer.js): the app's (also ?prog, for previews on the website); made at start-up
  let PG = null;

  const PAGE = 10000;        // ms of ECG on one sheet (10 s)
  const ERASE = 140;         // ms blank gap ahead of the sweep cursor
  const SCALES = [0.05, 0.1, 0.2, 1 / 3, 0.5, 1];
  const SCALE_LABEL = ['1/20×', '1/10×', '1/5×', '1/3×', '1/2×', '1×'];
  const MAX_STEPS_PER_FRAME = 250;
  const ACQ_MS = 10000;      // after a change of rhythm, block or condition the ECG is acquired this long before it is read   // a slow frame drops simulated time instead of catching up (no stutter spiral)

  // Tissue state colours (linear RGB 0..1): spec — pink resting, blue
  // depolarizing, green repolarizing; the conduction system rests in gold.
  const C = {
    rest: [0.95, 0.62, 0.71], front: [0.10, 0.30, 1.00], dep: [0.30, 0.47, 0.90],
    rep: [0.14, 0.72, 0.38], cs: [0.93, 0.71, 0.16], node: [0.97, 0.97, 0.97],
    blocked: [0.88, 0.19, 0.25], partial: [1.0, 0.54, 0.12],
    ischemic: [0.56, 0.36, 0.80], necrotic: [0.40, 0.33, 0.37],
    artery: [0.84, 0.17, 0.20], occluded: [0.30, 0.24, 0.32], narrowed: [0.95, 0.55, 0.20], fibrosis: [0.62, 0.55, 0.47],
  };
  const LEARN = !EDU && /(^|[?&])learn\b/.test(location.search.slice(1));   // the course (src/learn.js): solid arrows, its own views
  const STATIC = { 5: 0xb86e60, 6: 0x6f82ad, 7: 0xe8dcc0, 8: 0xe8dcc0, 9: 0xe8dcc0, 10: 0xe8dcc0, 11: 0x7d6f9c };

  let A, M, S;
  const ui = { tab: 'rhythm', cutFrac: 0, strips: ['II'], rateMode: 'sinus', struct: { rae: false, lae: false, lvh: false, rvh: false, rvs: false, ap: false, dual: false, fib: false }, breaths: 12, ischH: 0, ischPending: null, cutDepth: 0, action: 'stimulate', labels: false, leads: false, leadSet: 'book', scaleIdx: 5, paused: false, view: 'external', rate: 72, acc: 0, last: 0 };
  const bufIdx = (t) => (((Math.round(t) + ecg.t0) % PAGE) + PAGE) % PAGE;   // sim time → paper sample
  const ecg = { t0: 0, buf: LH.LEADS.map(() => new Float32Array(PAGE).fill(NaN)), nb: LH.LEADS.map(() => new Float32Array(PAGE).fill(NaN)) };   // (nb: the normal trace of Compare with normal)
  const g3 = {};
  // what happens on the page, for the interactive tutorial (src/tutorial.js): 'ectopic', 'ischemia', 'blocks', 'layout'
  const hub = {}, emit = (type, d) => { for (const fn of hub[type] || []) try { fn(d); } catch (e) { console.error(e); } };

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  function setLoading(msg) { $('loadMsg').textContent = msg; }
  const tick = () => new Promise((r) => setTimeout(r, 30));

  async function boot() {
    if (!window.THREE) { setLoading('The 3D library could not load. Check your connection and reload.'); return; }
    await tick();
    LH.setDefaultTorso(null); LH.setDefaultTorso2(JSON.parse($('torso-data').textContent));   // limb leads from the solved torso
    startSimWorker();
    const scen = readScenario();
    setMode();
    await buildHeart();
    try { init3D(); } catch (e) { setLoading('WebGL is not available in this browser, so the 3D view cannot start.'); console.error(e); return; }
    initECG(); initUI();
    if (scen) applyScenario(scen);
    $('loading').hidden = true;
    // handle for automation (tests, future quiz mode): simulator, model and a projector
    window.ECGStudioApp = {
      // (model: a getter, as sim is — hypertrophy, heart failure and the other conditions that rebuild the heart make a new one)
      get sim() { return S; }, get model() { return M; }, perf, quality: Q, get gl() { return g3.renderer && g3.renderer.info; }, get scene() { return g3.scene; },
      ischemia: {
        narrow(node) { captureRef(); const id = S.addStenosis(node); if (!ui.ischH) setIschTime(1); else S.setIschemiaTime(ui.ischH); recolorIschemia(); renderIschList(); return id; },
        occlude(node) { captureRef(); const id = S.addOcclusion(node); if (!ui.ischH) setIschTime(1); else S.setIschemiaTime(ui.ischH); recolorIschemia(); renderIschList(); return id; },
        subendo(cell, r = 55) { captureRef(); const id = S.addSubendocardial(cell, r); if (!ui.ischH) setIschTime(1); else S.setIschemiaTime(ui.ischH); recolorIschemia(); renderIschList(); return id; },
        hours(h) { setIschTime(h); recolorIschemia(); },
        clear() { S.clearIschemia(); setIschTime(0); recolorIschemia(); renderIschList(); },
        segmentName: (id) => segmentName(id),
      },
      interpret: () => interpret(),
      link: () => scenarioLink(),   // (the copy for instructors: the heart is as it was when they come back to it)
      device: (d) => setDevice(d), get deviceState() { return ui.device; }, get programmer() { return PG; }, deviceTip: (ch) => g3.devTips && g3.devTips[ch] && screenPt(g3.devTips[ch]), leadSiteScreen: (k) => screenPt(new THREE.Vector3(...M.egmPoint(M.leadSites()[k].tip, 0.5))),
      screenOf(id) {
        const p = new THREE.Vector3(M.x[id], M.y[id], M.z[id]).applyMatrix4(g3.inner.matrixWorld).project(g3.camera);
        const r = $('c3d').getBoundingClientRect();
        return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
      },
      coronaryScreen(node) {   // (page point of a coronary tree node)
        const p = g3.corPos[node].clone().applyMatrix4(g3.inner.matrixWorld).project(g3.camera), r = $('c3d').getBoundingClientRect();
        return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
      },
      coronaryPoint: (node) => g3.corPos[node] && g3.corPos[node].toArray(),   // (where a vessel is drawn, in heart coordinates: tools/amcheck.js)
      // what a tap at page point (x, y) on the heart would act on: a block site
      // (cut view), 'RA', 'LA', 'V', or null for empty space
      tour: tourApi(),
      learn: learnApi(),
      // the Device clinic (src/clinic.js): a case's heart and device, and the programmer
      clinic: {
        device(d) { setDevice(d); },
        get programmer() { return PG; },
      },
      touchTarget(x, y) {
        const r = $('c3d').getBoundingClientRect(), lx = x - r.left, ly = y - r.top, ray = rayAt(lx, ly);
        if (pathwayAt(lx, ly)) return 'AP';
        if (ui.view === 'cutaway') { const site = conductionAt(ray, lx, ly); if (site) return site; }
        if (ray.intersectObject(g3.sanPick, false).length) return 'SAN';
        if (onArtery(ray, lx, ly)) return 'artery';   // (a coronary artery or marker within reach: a tap acts on it first)
        const c = tissueAt(ray); if (c < 0) return null;
        return A.label[c] === LH.LAB.RA ? 'RA' : A.label[c] === LH.LAB.LA ? 'LA' : 'V';
      },
    };
    ui.last = performance.now();
    requestAnimationFrame(loop);
  }

  // anatomy + model for the current structural options (hypertrophy rebuilds both)
  async function buildHeart(keepEcg = false) {
    const ho = LH.hypertrophyOptions(ui.struct);
    setLoading(ui.struct.lvh || ui.struct.rvh ? 'Growing the hypertrophied wall…' : ui.struct.rvs ? 'Loading the right ventricle…' : 'Reading anatomy…'); await tick();
    A = new LH.Anatomy(JSON.parse($('anatomy-data').textContent), ho.anatomy);
    setLoading('Building tissue graph and conduction system…'); await tick();
    M = new LH.Model(A, ho.params);
    setLoading('Tuning repolarization to the sinus beat…'); await tick();
    newSim(keepEcg);
  }
  // Each hypertrophy configuration (anatomy, model and its 3D scene) is kept
  // once built, so switching back to it is immediate.
  const heartCache = new Map();
  const G3_FIXED = new Set(['renderer', 'scene', 'camera', 'world', 'outer', 'inner', 'controls', 'planeDirty']);
  const heartKey = () => CONDITIONS.filter((c) => c.rebuild).map((c) => +!!ui.struct[c.id]).join('');
  function storeHeart(key) {
    if (heartCache.has(key)) return;
    const fields = {}; for (const k of Object.keys(g3)) if (!G3_FIXED.has(k)) fields[k] = g3[k];
    heartCache.set(key, { A, M, fields, children: g3.inner.children.slice(), labels: [...$('labels').childNodes] });
  }
  async function rebuildHeart(prevKey) {
    storeHeart(prevKey);
    const hit = heartCache.get(heartKey());
    g3.inner.clear();
    if (g3.leads) g3.world.remove(g3.leads);   // (each heart has its own lead vectors)
    if (hit) {
      A = hit.A; M = hit.M; newSim(true);
      Object.assign(g3, hit.fields); g3.inner.add(...hit.children); g3.world.add(g3.leads); $('labels').replaceChildren(...hit.labels);
    } else {
      // (a small note instead of the full-screen overlay, so the ECG stays in view)
      $('rebuildNote').hidden = false; await tick();
      await buildHeart(true);
      $('labels').innerHTML = '';
      buildSurfaces(); buildConduction(); buildCoronaries(); buildCutPlane(); buildOverlays();
    }
    placeAPMarker(); recolorIschemia(); buildDevice3D();
    const v = ui.view; setView(v);
    renderBlockList(); setIschTime(0); renderIschList(); ui.ref = null; ui.normalAxis = undefined;
    $('rebuildNote').hidden = true; syncRate();
  }

  // keepEcg: carry on writing the paper where the previous simulation stopped
  // (structure rebuilds), so the old complexes stay beside the new ones
  function newSim(keepEcg = false) {
    if (keepEcg && S) ecg.t0 = (ecg.t0 + S.t) % PAGE; else ecg.t0 = 0;
    S = new LH.Sim(M, { seed: 1 });
    bridgeSim(S);
    S.setRate(ui.rate);
    S.setDualAVN(!!ui.struct.dual);                                  // (off unless the condition is on: the slow pathway is open by default in the engine)
    S.setEscapeArming(true);                                         // (the escapes fire with a partial AV node or His block too: the author, 2026-12-12)
    if (!ui.esc) ui.esc = { ...ESC_DEF };
    if (ui.esc.j !== ESC_DEF.j || ui.esc.v !== ESC_DEF.v) S.setEscapeRates({ junctional: ui.esc.j, ventricular: ui.esc.v });
    for (const c of CONDITIONS) if (c.apply && ui.struct[c.id]) c.apply(ui.struct[c.id]);
    if (ui.ect) applyEctopy();
    if (ui.device) { S.setDevice(devCfg(ui.device)); ui.devRev = (ui.devRev || 0) + 1; }
    if (!keepEcg) for (const b of ecg.buf.concat(ecg.nb)) b.fill(NaN);
    if (cmp.beat) { cmp.beat.reset(); cmp.at = 0; cmp.back = 0; cmp.k = 2 * Math.PI * M.P.ecgHighpass / 1000; }
    ecg.full = true;
    if (g3.apMark) placeAPMarker();
    if (g3.slowPath) g3.slowPath.visible = !!ui.struct.dual;   // (Reset: conditions off are not applied)
    const t0 = ecg.t0;
    S.onSample((t, L) => { const i = (t + t0) % PAGE; for (let k = 0; k < 12; k++) ecg.buf[k][i] = L[k]; if (cmp.beat) cmp.beat.sample(t, L, cmp.k); if (PG && ui.device) PG.sample(t, L[1]); });
    ui.acc = 0; ui.ischPending = null; ui.rhythmFrom = 0; ui.rhythmShown = null;
    ui.acqUntil = ACQ_MS; showAcquiring();
    if (g3.cor) { recolorIschemia(); renderIschList(); }
  }

  // ---------------------------------------------------------------------------
  // Simulation worker (src/simworker.js): the engine steps in a background thread
  // ---------------------------------------------------------------------------
  // The page keeps a replica Sim that never steps. Commands (set…, add…, start…, shock, stimulate…) run on the replica
  // at once, so the controls, lists and interpretation see their effect immediately, and are forwarded to the worker,
  // which steps the time each frame owes and sends a snapshot back: time, per-cell activation (3D colours), the ECG
  // samples, the beat and event logs and the rhythm state, written into the replica. Without workers (or with
  // ?noworker), or if the worker fails, the page steps the engine itself as before.
  const SIMW = { w: null, on: false, pending: 0, carry: 0, owed: 0, bufs: [], simId: 0 };
  const SIM_CMD = /^(set|add|remove|clear|start|stop|shock|give|stimulate|reset)/;
  function startSimWorker() {
    try {
      if (!window.Worker || !window.Blob || /(^|[?&])(noworker|learn)\b/.test(location.search.slice(1))) return;   // (lessons, src/learn.js: on the page, so a beat can be stopped at an exact moment)
      const src = $('engine-js').textContent + '\n' + $('device-js').textContent + '\n' + $('simworker-js').textContent;
      SIMW.w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      SIMW.w.onmessage = onSimMessage;
      SIMW.w.onerror = (e) => { e.preventDefault(); simWorkerFailed(e.message); };
      SIMW.w.postMessage({ type: 'init', anatomy: $('anatomy-data').textContent, torso: JSON.parse($('torso-data').textContent) });
      SIMW.on = true;
    } catch (err) { SIMW.w = null; SIMW.on = false; }
  }
  function simWorkerFailed(msg) {
    if (!SIMW.on) return;
    console.error('Simulation worker stopped; stepping on the page instead:', msg);
    SIMW.on = false; try { SIMW.w.terminate(); } catch (e) { /* (already gone) */ }
    newSim(true);   // (a fresh simulation on the page: the replica's own state never stepped)
  }
  // the replica: commands run here and go to the worker too (only the outermost call: a command that calls
  // another one internally is not sent twice)
  function bridgeSim(sim) {
    if (!SIMW.on) return;
    const proto = Object.getPrototypeOf(sim); let depth = 0;
    for (const m of Object.getOwnPropertyNames(proto)) {
      if (!SIM_CMD.test(m) || typeof proto[m] !== 'function') continue;
      const f = proto[m];
      sim[m] = function (...args) {
        depth++; let r;
        try { r = f.apply(sim, args); } finally { depth--; }
        if (!depth && SIMW.on && sim === S) SIMW.w.postMessage({ type: 'cmd', m, args });
        return r;
      };
    }
    // run (a share link's healthy stretch): the replica runs it too, so its beat is there to compare with at once
    // (its samples are the same as the worker's, written to the same places)
    const run = proto.run;
    sim.run = (ms) => { depth++; try { run.call(sim, ms); } finally { depth--; } if (SIMW.on) SIMW.w.postMessage({ type: 'cmd', m: 'run', args: [ms] }); };
    const ends = proto.beatEnds;
    sim.beatEnds = (vb) => vb.ends || ends.call(sim, vb);
    const ho = LH.hypertrophyOptions(ui.struct);
    SIMW.simId++; SIMW.pending = 0; SIMW.carry = 0;
    SIMW.w.postMessage({ type: 'heart', key: heartKey(), anatomy: ho.anatomy, params: ho.params });
    SIMW.w.postMessage({ type: 'sim', simId: SIMW.simId, opts: { seed: 1 } });
  }
  function onSimMessage(e) {
    const s = e.data;
    if (s.type === 'error') { simWorkerFailed(s.message); return; }
    if (s.type === 'idle') { SIMW.pending = Math.max(0, SIMW.pending - 1); return; }
    if (s.type !== 'snap') return;
    SIMW.pending = Math.max(0, SIMW.pending - 1);
    SIMW.bufs.push(s.tAct, s.apd);
    if (s.simId !== SIMW.simId || !S) return;                  // (a snapshot of a simulation since replaced)
    const tm0 = performance.now(); perf.tSim += s.ms; SIMW.owed = s.owed;
    S.t = s.t; S.tAct.set(s.tAct); S.apd.set(s.apd);
    if (s.nS) {
      const L = new Float32Array(12), ls = S.listeners;
      for (let i = 0; i < s.nS; i++) { L.set(s.samples.subarray(12 * i, 12 * i + 12)); for (const f of ls) f(s.sT0 + i, L); }
      perf.steps += s.nS;
    }
    S.log.vent = s.vent; S.log.atrial = s.atrial;
    S.fireLog = s.fireLog; S.stimLog = s.stimLog; if (s.apLog) S.apLog = s.apLog; if (s.retroLog) S.retroLog = s.retroLog;
    S.rhythmChangedAt = s.rhythmChangedAt; S.sinusPauseUntil = s.sinusPauseUntil; S.adenosine = s.adenosine; S.vResponse = s.vResponse;
    if (s.dipole) S.dipole = Float32Array.from(s.dipole);
    // the rhythm can change by itself (an R-on-T beat starts VF): the replica follows the worker
    if (!s.arr) S.arrhythmia = null;
    else if (!S.arrhythmia || S.arrhythmia.type !== s.arr.type) S.arrhythmia = { ...s.arr };
    else Object.assign(S.arrhythmia, s.arr);
    if (s.cls) { if (!S.drivers[0]) S.drivers[0] = {}; S.drivers[0].cls = s.cls; }
    if (s.dev && PG) PG.feed(s.dev);
    perf.tMain += performance.now() - tm0;
  }

  // ---------------------------------------------------------------------------
  // Main loop: advance simulated time by wall time × time scale (1 ms steps)
  // ---------------------------------------------------------------------------
  let interpTimer = 0;
  const perf = { frames: 0, steps: 0, tSim: 0, t3d: 0, tEcg: 0, tMain: 0 };   // (tMain: simulation work on the page's own thread)
  // Adaptive quality: the simulation and the ECG keep real time first. If the
  // simulation falls behind (slow machine, large window), the 3D view is drawn
  // less often (down to ~15 fps) and then at a lower resolution; it recovers
  // when there is headroom again.
  const Q = { every: 1, dpr: Math.min(1.5, window.devicePixelRatio || 1), lag: 0, ok: 0, frame: 0 };
  function adaptQuality(behind) {
    Q.lag = behind ? Q.lag + 1 : 0; Q.ok = behind ? 0 : Q.ok + 1;
    if (Q.lag > 10) {
      Q.lag = 0;
      if (Q.every < 4) Q.every++;
      else if (Q.dpr > 0.75) { Q.dpr = Math.max(0.75, Q.dpr - 0.25); g3.renderer.setPixelRatio(Q.dpr); resize3D(); }
    } else if (Q.ok > 240) {
      Q.ok = 0;
      const maxDpr = Math.min(1.5, window.devicePixelRatio || 1);
      if (Q.dpr < maxDpr) { Q.dpr = Math.min(maxDpr, Q.dpr + 0.25); g3.renderer.setPixelRatio(Q.dpr); resize3D(); }
      else if (Q.every > 1) Q.every--;
    }
  }
  const DRAW_GAP = matchMedia('(pointer: coarse)').matches ? 30 : 14;
  function loop(now) {
    // (in the app, while another module is showing: no simulation and no drawing; the heart waits where it was)
    if (ui.offstage) { ui.last = now; requestAnimationFrame(loop); return; }
    const raw = now - ui.last, dt = Math.min(250, raw); ui.last = now;
    if (ui.ischPending !== null) { S.setIschemiaTime(ui.ischPending); ui.ischPending = null; recolorIschemia(); interpret(true); }
    if (ui.necTween) animateNecrosis(now);
    // frames slower than ~30 fps (GPU-bound 3D included) count as falling behind
    let behind = raw > 34;
    if (!ui.paused && SIMW.on) {
      // (the simulation steps in the worker: ask for the time this frame owes, at most two requests in flight)
      ui.acc += dt * SCALES[ui.scaleIdx];
      const n = Math.floor(ui.acc); ui.acc -= n; SIMW.carry = Math.min(SIMW.carry + n, 250);
      if (SIMW.pending < 2 && SIMW.carry >= 1) {
        const bufs = SIMW.bufs.splice(0);
        SIMW.w.postMessage({ type: 'advance', ms: SIMW.carry, budget: 30, bufs }, bufs.map((b) => b.buffer));
        SIMW.pending++; SIMW.carry = 0;
      }
      if (SIMW.owed > 60 || SIMW.carry > 60) behind = true;
      checkAvnrt();
      adaptQuality(behind);
    } else if (!ui.paused) {
      ui.acc += dt * SCALES[ui.scaleIdx];
      let n = Math.floor(ui.acc); ui.acc -= n;
      if (n > MAX_STEPS_PER_FRAME) { n = MAX_STEPS_PER_FRAME; ui.acc = 0; behind = true; }
      // a lesson's freeze frame: checked at every step (a time, or a time after the next QRS onset), paused once reached
      const stopCheck = () => {
        if (ui.stopQrs) { const v = S.log.vent[S.log.vent.length - 1]; if (v && v.on >= ui.stopQrs.t0) { ui.stopAt = v.on + ui.stopQrs.after; ui.stopQrs = null; } }
        if (ui.stopAt != null && S.t >= ui.stopAt - 0.5) { ui.stopAt = null; ui.acc = 0; setPaused(true); return true; }
        return false;
      };
      const t0 = performance.now();
      // budget: the QRS costs several times a diastolic step; past ~28 ms the
      // rest carries into the next frames (caught up in diastole)
      for (let i = 0; i < n && !stopCheck(); i++) {
        S.step();
        if ((i & 3) === 3 && performance.now() - t0 > 60) { ui.acc = Math.min(ui.acc + n - i - 1, 150); behind = true; break; }
      }
      stopCheck();
      if (S.device) { const dv = S.device.drain(); if (PG) PG.feed(dv); }   // (the pacemaker's feed: the programmer's EGMs)
      if (ui.acc > 60) behind = true;
      perf.tSim += performance.now() - t0; perf.tMain += performance.now() - t0; perf.steps += n;
      checkAvnrt();
      adaptQuality(behind);
    }
    stageColour();
    const t1 = performance.now();
    // (the 3D view at most ~60 fps, ~30 on touch screens: a phone at 120 Hz drew the heart, and sent its colours to the
    // graphics chip, 120 times a second; with the four-chamber cut, 1.5 MB a frame, and a Pixel 8 lost the view)
    // (the course's screens without the heart, the lesson list, text, paper on top: the hidden heart is not drawn; a Pixel 8
    // lost the 3D view on the lesson list, 2026-12-05)
    const hidden3D = LEARN && document.body.matches('.lay-home, .lay-E, .lay-S, .lay-K');
    if (!hidden3D && !(PG && PG.open) && (++Q.frame % Q.every === 0 || ui.paused) && now - (g3.lastDraw || 0) >= DRAW_GAP) { g3.lastDraw = now; update3D(); }
    const t2 = performance.now();
    compareFrame(); const fullNow = ecg.full; drawECG(); popFrame(fullNow); drawPhone();
    perf.t3d += t2 - t1; perf.tEcg += performance.now() - t2; perf.frames++;
    if ((interpTimer += dt) > 300) { interpTimer = 0; syncRate(); interpret(); compareKey(); updateFloat(); syncRhythmUI(); drawQuick(); }
    requestAnimationFrame(loop);
  }

  // Background of the heart view: a yellow flash on a shock, and blue fading
  // over the adenosine effect (from the dose to the end of the AV-nodal block),
  // in the colours of the phone's Shock and Adenosine buttons
  const STAGE = [0x13, 0x20, 0x2b], SHOCK_RGB = [0xff, 0xcc, 0x33], ADENO_RGB = [0x38, 0xc6, 0xe8], SHOCK_MS = 700;
  function stageColour() {
    if (!g3.renderer) return;
    let tint = null, k = 0;
    const since = performance.now() - (ui.shockAt || -1e9);
    if (since < SHOCK_MS) { tint = SHOCK_RGB; k = 0.85 * (1 - since / SHOCK_MS); }
    else if (ui.adenoFrom != null && S.adenosine && S.t < S.adenosine.end) {
      tint = ADENO_RGB; k = 0.45 * Math.max(0, 1 - (S.t - ui.adenoFrom) / Math.max(1, S.adenosine.end - ui.adenoFrom));
    }
    const c = tint ? STAGE.map((v, i) => Math.round(v + (tint[i] - v) * k)) : STAGE, hex = (c[0] << 16) | (c[1] << 8) | c[2];
    if (hex !== ui.stageHex) { ui.stageHex = hex; g3.renderer.setClearColor(hex, 1); }
  }

  // ---------------------------------------------------------------------------
  // 3D view
  // ---------------------------------------------------------------------------
  function reloadHeart() {
    try {
      if (window.ECGLearn && window.ECGLearn.where) sessionStorage.setItem('learnResume', JSON.stringify(window.ECGLearn.where()));
      else if (!LEARN) history.replaceState(null, '', scenarioLink().replace(/^[^#]*/, ''));
    } catch (e) { /* (a reload all the same) */ }
    location.reload();
  }
  function init3D() {
    const canvas = $('c3d');
    const R = g3.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    R.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    R.localClippingEnabled = true;
    R.setClearColor(0x13202b, 1);
    // the browser can take the 3D view back (a phone's graphics chip resetting, memory running short): the heart froze or
    // turned into the browser's sad face and stayed so. Say so, and reload where the student was (the course at the same
    // step, the simulator with its scenario); at once if the browser gives the view back by itself
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); console.warn('WebGL context lost');
      const box = $('loading'); box.hidden = false;
      box.querySelector('b').textContent = 'The 3D view stopped';
      setLoading('The browser took the 3D view back (this can happen on phones). Reload to carry on where you were.');
      if (!box.querySelector('.lostBtn')) { const b = document.createElement('button'); b.className = 'lostBtn'; b.textContent = 'Reload'; b.addEventListener('click', reloadHeart); box.querySelector('.sheet').appendChild(b); }
    });
    canvas.addEventListener('webglcontextrestored', () => reloadHeart());
    const scene = g3.scene = new THREE.Scene();
    const cam = g3.camera = new THREE.PerspectiveCamera(32, 1, 1, 3000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3040, 0.75));
    const key = new THREE.DirectionalLight(0xffffff, 0.65); key.position.set(150, 220, 300); scene.add(key);
    const rim = new THREE.DirectionalLight(0xbfd8ff, 0.3); rim.position.set(-200, -80, -250); scene.add(rim);
    if (LEARN) { const head = new THREE.DirectionalLight(0xffffff, 0.2); head.position.set(0, 60, 0); cam.add(head); scene.add(cam); }   // (the course turns the heart to views from behind: a light from the camera)

    // heart frame -> display: centre on the ventricles, apply the same chest
    // rotation the ECG lead fields use
    const outer = g3.outer = new THREE.Group();
    const R9 = M.rot;   // same heart-to-torso rotation the lead fields use
    outer.setRotationFromMatrix(new THREE.Matrix4().set(R9[0], R9[1], R9[2], 0, R9[3], R9[4], R9[5], 0, R9[6], R9[7], R9[8], 0, 0, 0, 0, 1));
    const inner = g3.inner = new THREE.Group();
    inner.position.set(-M.center[0], -M.center[1], -M.center[2]);
    // (world: the whole view, heart and lead vectors, turned about the line of sight by a two-finger twist)
    const world = g3.world = new THREE.Group(); scene.add(world);
    outer.add(inner); world.add(outer);

    buildSurfaces();
    buildConduction();
    buildCoronaries();
    buildCutPlane();
    buildOverlays();

    const ctl = g3.controls = new THREE.OrbitControls(cam, canvas);
    ctl.enableDamping = true; ctl.dampingFactor = 0.12; ctl.enablePan = true; ctl.screenSpacePanning = true;   // (two fingers: pinch, pan and, below, twist)
    ctl.minDistance = 140; ctl.maxDistance = 900;
    ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };   // (the author: the middle button pans, the right one turns as the left does; the wheel zooms)
    ctl.enableRotate = false;   // (turning is the trackball's, initTrackball: about the screen's axes, no lock at the poles)
    setView('external'); setCut(0); cameraPreset('front');
    new ResizeObserver(resize3D).observe($('pane3d'));
    resize3D();
  }

  // (the course's heart area: an element as tall as --lh, src/learn.js; 0 where the course does not set it)
  function learnVisH() {
    let pr = g3.lhProbe;
    if (!pr) { pr = g3.lhProbe = document.createElement('div'); pr.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:var(--lh, 0px);visibility:hidden;pointer-events:none'; document.body.appendChild(pr); new ResizeObserver(() => resize3D()).observe(pr); }
    return pr.offsetHeight;
  }
  function resize3D() {
    const el = $('pane3d'), w = el.clientWidth, h = el.clientHeight;
    if (!w || !h || !g3.renderer) return;
    if (w !== g3.drawWH?.[0] || h !== g3.drawWH?.[1]) { g3.drawWH = [w, h]; g3.renderer.setSize(w, h, false); }
    // the course (phones, upright tablets): the 3D view keeps its full height under the lesson's sheet, and the heart is
    // framed in the part above the sheet (its height: --lh, measured). Resizing the view at every change of layout made the
    // browser throw its drawing surfaces away and make new ones; a Pixel 8 lost the 3D view after a few (2026-12-05)
    const hv = LEARN ? Math.min(h, Math.max(1, learnVisH() || h)) : h;
    g3.visH = hv;
    g3.camera.aspect = w / hv;
    // tall, narrow views (the full-screen heart on a phone) keep the width of the
    // two-pane framing: the vertical field of view widens instead of cropping the sides
    const FIT = 0.85;
    g3.camera.fov = w / hv < FIT ? 2 * Math.atan(Math.tan(16 * Math.PI / 180) * FIT / (w / hv)) * 180 / Math.PI : 32;
    // (the heart no longer moves aside when the control panel opens: it jumped each time a menu opened or closed on larger
    // screens; the panel covers it instead (the author, 2026-11-27))
    // centre the heart in the space between the tab row above and the view bar below, measured (it was shifted down by 6% of
    // the pane's height: in the tall, narrow pane of a tablet held sideways the heart sat low, the author 2026-11-28); on
    // phones and upright tablets neither bar is in the pane, and the heart is centred in it
    const pr = el.getBoundingClientRect(), tb = $('tabs'), vbar = el.querySelector('.viewbar');
    const top = tb && tb.offsetHeight ? Math.max(0, tb.getBoundingClientRect().bottom - pr.top) : 0;
    const bot = vbar && vbar.offsetHeight ? Math.max(0, pr.bottom - vbar.getBoundingClientRect().top) : 0;
    const down = Math.round((top - bot) / 2);
    g3.camera.setViewOffset(w, hv, 0, -down, w, h);   // (the frame w × hv at the top; the view goes on below it, under the sheet)
    g3.camera.updateProjectionMatrix();
    if (LEARN && g3.learnRefit && (w !== g3.learnWH?.[0] || hv !== g3.learnWH?.[1])) { g3.learnWH = [w, hv]; g3.learnRefit(); }   // (the course: the view refits its pane when the pane changes size)
  }

  function decodeB64(s, Type) {
    const bin = atob(s), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }

  // nearest excitable voxel to a heart-frame point (within r voxels)
  function nearestTissue(x, y, z, r = 2) {
    const h = A.h, o = A.origin;
    const i0 = Math.floor((x - o[0]) / h), j0 = Math.floor((y - o[1]) / h), k0 = Math.floor((z - o[2]) / h);
    let best = -1, bd = Infinity;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let e = -r; e <= r; e++) {
      const c = A.at(i0 + a, j0 + b, k0 + e); if (c < 0 || !M.kind[c]) continue;
      const dx = A.pos[3 * c] - x, dy = A.pos[3 * c + 1] - y, dz = A.pos[3 * c + 2] - z, d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // The simulated LV free wall is thickened by whole voxel layers on its outer
  // surface; push the displayed epicardium out by the same amount so the
  // picture matches the tissue. The offset fades out at the septal junctions,
  // the base and near other structures, which keeps the surface set closed.
  function thickenLV(geo, dist, others, label = 1, weight = LH.lvThickenWeight) {
    const pos = geo.attributes.position.array, nrm = geo.attributes.normal.array, nv = pos.length / 3;
    const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    const isOutside = (x, y, z) => {
      const i = Math.floor((x - A.origin[0]) / A.h), j = Math.floor((y - A.origin[1]) / A.h), k = Math.floor((z - A.origin[2]) / A.h);
      const c = A.at(i, j, k); if (c === -2) return true; if (c >= 0) return false;
      const [nx, ny, nz] = A.dims; return A.cavityComp[(i * ny + j) * nz + k] === 0;
    };
    // 1. raw weight from the shared thickness map (epicardial vertices only)
    const w = new Float32Array(nv), epi = new Uint8Array(nv);
    for (let v = 0; v < nv; v++) {
      const x = pos[3 * v], y = pos[3 * v + 1], z = pos[3 * v + 2], ax = nrm[3 * v], ay = nrm[3 * v + 1], az = nrm[3 * v + 2];
      if (!isOutside(x + ax * (dist + 2), y + ay * (dist + 2), z + az * (dist + 2))) continue;   // endocardial face
      epi[v] = 1;
      const c = nearestTissue(x, y, z); if (c < 0 || A.label[c] !== label) continue;
      w[v] = weight(A.phi[c], A.zuvc[c]) * smooth((others.nearest(x, y, z) - 3) / 9);
    }
    // 2. smooth the weight over the mesh so neighbouring vertices agree (no voxel-scale noise)
    const idx = geo.index.array, nbr = Array.from({ length: nv }, () => []);
    for (let f = 0; f < idx.length; f += 3) for (let e = 0; e < 3; e++) { const a = idx[f + e], b = idx[f + (e + 1) % 3]; nbr[a].push(b); nbr[b].push(a); }
    let cur = w;
    for (let it = 0; it < 25; it++) {
      const nx = new Float32Array(nv);
      for (let v = 0; v < nv; v++) {
        if (!epi[v]) continue;
        let s = cur[v], n = 1; for (const u of nbr[v]) if (epi[u]) { s += cur[u]; n++; }
        nx[v] = s / n;
      }
      cur = nx;
    }
    for (let v = 0; v < nv; v++) {
      const d = dist * cur[v]; if (!d) continue;
      pos[3 * v] += nrm[3 * v] * d; pos[3 * v + 1] += nrm[3 * v + 1] * d; pos[3 * v + 2] += nrm[3 * v + 2] * d;
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  }

  // spatial hash of vertices of every non-LV surface (distance queries)
  function vertexIndex(list) {
    const cell = 6, map = new Map(), key = (a, b, c) => `${a},${b},${c}`;
    for (const p of list) { const k = key(Math.floor(p[0] / cell), Math.floor(p[1] / cell), Math.floor(p[2] / cell)); if (!map.has(k)) map.set(k, []); map.get(k).push(p); }
    return { nearest(x, y, z) {
      const i = Math.floor(x / cell), j = Math.floor(y / cell), k = Math.floor(z / cell); let best = 40;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) {
        const l = map.get(key(i + a, j + b, k + c)); if (l) for (const p of l) { const d = Math.hypot(p[0] - x, p[1] - y, p[2] - z); if (d < best) best = d; }
      }
      return best;
    } };
  }

  // The ridge where the source mesh trimmed the appendage: the left atrial wall and the cap within about two cap radii
  // of the opening are smoothed together into a smooth patch (the patch's edge is held, so the heart does not shrink);
  // full strength near the opening, fading to none at the edge. Points shared with any other structure stay
  // where they are, and copies of a point in different meshes move together, so the closed surfaces stay closed (the
  // cut view's caps depend on it). Drawing only: the tissue grid, model and ECG are unchanged.
  function smoothLAA(parts, laa) {
    const R = laa.r * 1.9, R1 = laa.r * 1.15, c = laa.c, key = (x, y, z) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    const pts = new Map();   // key → { p, refs: [[pos, i]], labels, nb }
    const at = (pos, i) => {
      const k = key(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]);
      let e = pts.get(k);
      if (!e) { e = { p: [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]], refs: [], labels: new Set(), nb: new Set() }; pts.set(k, e); }
      if (!e.refs.some((r) => r[0] === pos && r[1] === i)) e.refs.push([pos, i]);
      return e;
    };
    const near = (pos, i) => Math.hypot(pos[3 * i] - c[0], pos[3 * i + 1] - c[1], pos[3 * i + 2] - c[2]) < R + 4;
    for (const s of parts) {
      const pos = s.pos, idx = s.idx, lab = s.laaStub ? 'stub' : s.laaCap || s.label === 3 ? 'la' : s.label;   // (the stub's points stay)
      for (let f = 0; f < idx.length; f += 3) {
        const v = [idx[f], idx[f + 1], idx[f + 2]];
        if (!v.some((i) => near(pos, i))) continue;
        const e = v.map((i) => at(pos, i));
        for (const x of e) x.labels.add(lab);
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) e[a].nb.add(e[b]);
      }
    }
    const move = [];
    for (const e of pts.values()) {
      if (e.labels.size !== 1 || !e.labels.has('la')) continue;   // (only the atrial wall and the cap; junctions stay)
      const d = Math.hypot(e.p[0] - c[0], e.p[1] - c[1], e.p[2] - c[2]);
      if (d >= R) continue;
      const t = d <= R1 ? 1 : 1 - (d - R1) / (R - R1);
      e.w = t * t * (3 - 2 * t); move.push(e);
    }
    const pass = (k) => {
      const next = move.map((e) => { const m = [0, 0, 0]; for (const q of e.nb) { m[0] += q.p[0]; m[1] += q.p[1]; m[2] += q.p[2]; } const n = e.nb.size; return e.p.map((v, i) => v + k * e.w * (m[i] / n - v)); });
      move.forEach((e, i) => { e.p = next[i]; });
    };
    for (let it = 0; it < 80; it++) pass(0.6);   // (the patch's edge is held, so it relaxes into a smooth surface without shrinking)
    for (const e of move) for (const [pos, i] of e.refs) { pos[3 * i] = e.p[0]; pos[3 * i + 1] = e.p[1]; pos[3 * i + 2] = e.p[2]; }
  }
  function buildSurfaces() {
    const span = A.dims.map((d) => d * A.h);
    const othersOf = (label) => {
      const list = [];
      for (const s of A.json.surfaces) {
        if (s.label === label) continue;
        const q = decodeB64(s.pos, Uint16Array);
        for (let i = 0; i < q.length; i += 9) list.push([0, 1, 2].map((d) => A.origin[d] + (q[i + d] / 65535) * span[d]));
      }
      return vertexIndex(list);
    };
    const otherVerts = othersOf(1), otherRV = A.rvWallLayers ? othersOf(2) : null, otherRA = A.raWallLayers ? othersOf(4) : null;
    g3.tissueMeshes = []; g3.clipMats = []; g3.allGeos = []; g3.pickTissue = []; g3.meshByLabel = {};
    // The source mesh trims the left atrial appendage and caps it, and the build puts that cap with the vessel caps
    // (label 11, drawn lilac): its pieces are drawn as left atrial tissue instead, so the model shows four pulmonary
    // veins, not five. Each opening is a disc and a short stub wall, separate pieces of the surface: the pieces whose
    // centre is nearest the LAA landmark (of all the openings' landmarks) are the appendage's.
    const laa = A.landmarks && A.landmarks.LAA;
    const laaFaces = (pos, idx) => {
      const key = (i) => `${Math.round(pos[3 * i] * 100)},${Math.round(pos[3 * i + 1] * 100)},${Math.round(pos[3 * i + 2] * 100)}`;
      const par = new Map(), find = (x) => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
      const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par.set(a, b); };
      const fk = [];
      for (let f = 0; f < idx.length; f += 3) {
        const k = [key(idx[f]), key(idx[f + 1]), key(idx[f + 2])]; fk.push(k[0]);
        for (const x of k) if (!par.has(x)) par.set(x, x);
        join(k[0], k[1]); join(k[1], k[2]);
      }
      const sum = new Map();
      for (let f = 0; f < idx.length; f += 3) {
        const r = find(fk[f / 3]), e = sum.get(r) || { n: 0, c: [0, 0, 0] }; sum.set(r, e); e.n++;
        for (let d = 0; d < 3; d++) e.c[d] += pos[3 * idx[f] + d];
      }
      const lms = Object.entries(A.landmarks).filter(([k]) => /^(LAA|[LR][SI]PV|SVC|IVC)$/.test(k)), mine = new Set();
      for (const [r, e] of sum) {
        const m = e.c.map((v) => v / e.n);
        let best = null, bd = Infinity;
        for (const [k, l] of lms) { const d = Math.hypot(m[0] - l.c[0], m[1] - l.c[1], m[2] - l.c[2]); if (d < bd) { bd = d; best = k; } }
        if (best === 'LAA') mine.add(r);
      }
      return (f) => mine.has(find(fk[f / 3]));
    };
    const parts = [];
    for (const s of A.json.surfaces) {
      const q = decodeB64(s.pos, Uint16Array), idx = decodeB64(s.idx, Uint32Array);
      const pos = new Float32Array(q.length);
      for (let i = 0; i < q.length; i++) pos[i] = A.origin[i % 3] + (q[i] / 65535) * span[i % 3];
      if (s.label !== 11 || !laa) { parts.push({ label: s.label, pos, idx }); continue; }
      // (the opening's own faces, within 4 mm of its plane and 1.6 cap radii, are smoothed with the atrial wall; the rest
      // of the stub only takes the tissue colour and stays where it is: much of it lies inside the heart)
      const cap = [], stub = [], rest = [], onLAA = laaFaces(pos, idx);
      const inPlane = (f) => {
        let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { const v = 3 * idx[f + k]; x += pos[v] / 3; y += pos[v + 1] / 3; z += pos[v + 2] / 3; }
        const d = [x - laa.c[0], y - laa.c[1], z - laa.c[2]], along = d[0] * laa.n[0] + d[1] * laa.n[1] + d[2] * laa.n[2];
        return Math.abs(along) < 4 && Math.hypot(...d) < laa.r * 1.6;
      };
      for (let i = 0; i < idx.length; i += 3) (onLAA(i) ? (inPlane(i) ? cap : stub) : rest).push(idx[i], idx[i + 1], idx[i + 2]);
      parts.push({ label: 11, pos, idx: new Uint32Array(rest) });
      if (cap.length) parts.push({ label: 3, pos, idx: new Uint32Array(cap), laaCap: true });
      if (stub.length) parts.push({ label: 3, pos, idx: new Uint32Array(stub), laaCap: true, laaStub: true });
    }
    if (laa) smoothLAA(parts, laa);
    for (const s of parts) {
      const pos = s.pos, idx = s.idx;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      geo.computeVertexNormals();
      if (s.label === 1 && A.lvWallLayers) thickenLV(geo, A.lvWallLayers * A.h, otherVerts);
      if (s.label === 2 && A.rvWallLayers) thickenLV(geo, A.rvWallLayers * A.h, otherRV, 2, LH.rvThickenWeight);
      if (s.label === 4 && A.raWallLayers) thickenLV(geo, A.raWallLayers * A.h, otherRA, 4, () => 1);
      let mat;
      if (s.label <= 4) {
        const nv = pos.length / 3, col = new Float32Array(pos.length), vmap = new Int32Array(nv);
        for (let v = 0; v < nv; v++) {
          vmap[v] = nearestTissue(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]);
          if (vmap[v] < 0) vmap[v] = nearestTissue(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2], 4);
          if (vmap[v] < 0 && s.laaCap) vmap[v] = nearestTissue(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2], 7);   // (the cap spans the opening)
        }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        mat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 22, specular: 0x222222, side: THREE.DoubleSide });
        g3.tissueMeshes.push({ geo, vmap, col });
      } else {
        const valve = s.label >= 7 && s.label <= 10;
        mat = new THREE.MeshPhongMaterial({ color: STATIC[s.label], shininess: 15, side: THREE.DoubleSide, transparent: valve, opacity: valve ? 0.55 : 1 });
      }
      const mesh = new THREE.Mesh(geo, mat); if (s.label <= 4) g3.tissueMeshes[g3.tissueMeshes.length - 1].mesh = mesh;
      if (s.label <= 4) g3.pickTissue.push(mesh);
      (g3.meshByLabel[s.label] = g3.meshByLabel[s.label] || []).push(mesh); mesh.userData.label = s.label;
      g3.clipMats.push(mat);
      g3.inner.add(mesh);
      g3.allGeos.push(geo);
    }
    g3.voxCol = new Float32Array(M.nCells * 3);
  }

  // direction from a voxel toward the chamber cavity it faces (for drawing the
  // conduction system just proud of the endocardium)
  function towardCavity(c) {
    const d = [0, 0, 0]; const i = A.ii[c], j = A.jj[c], k = A.kk[c];
    const [nx, ny, nz] = A.dims;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) {
      const ii = i + a, jj = j + b, kk = k + e;
      if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue;
      if (A.cavityComp[(ii * ny + jj) * nz + kk] > 0) { d[0] += a; d[1] += b; d[2] += e; }
    }
    const l = Math.hypot(d[0], d[1], d[2]);
    return l ? [d[0] / l, d[1] / l, d[2] / l] : [0, 0, 0];
  }
  // Moderator band, drawing only: the model's band (its physics) runs from the mid-septum to the paraseptal anterior RV
  // wall high up (docs/DEVELOPMENT.md, "Moderator band position": the anatomical insertion swings the normal axis), so it
  // is drawn on the anatomical path instead, forward and down to the base of the anterior papillary muscle on the free
  // wall (rotational UVC ~45°, zuvc ~0.33). Each drawn point still takes the colour of the matching band node, so the
  // timing shown is the model's.
  function bandDisplay() {
    const ids = M.rbbBand || [], out = new Map();
    if (ids.length < 2) return out;
    const tgt = 45 * Math.PI / 180; let best = -1, bs = Infinity;
    for (let c = 0; c < A.n; c++) {
      if (A.label[c] !== LH.LAB.RV || !A.endo[c] || !(A.zuvc[c] >= 0)) continue;
      const dphi = Math.abs(Math.atan2(Math.sin(A.phi[c] - tgt), Math.cos(A.phi[c] - tgt))), sc = Math.abs(A.zuvc[c] - 0.33) * 60 + dphi * 40;
      if (sc < bs) { bs = sc; best = c; }
    }
    if (best < 0) return out;
    const end = A.p(best), first = ids[0], prev = M.csSegments.RBB[M.csSegments.RBB.indexOf(first) - 1];
    const start = prev !== undefined ? [M.x[prev], M.y[prev], M.z[prev]] : [M.x[first], M.y[first], M.z[first]];
    ids.forEach((id, i) => { const f = (i + 1) / ids.length; out.set(id, [0, 1, 2].map((k) => start[k] + (end[k] - start[k]) * f)); });
    return out;
  }
  const csPos = (id) => (g3.bandPos && g3.bandPos.get(id)) || [M.x[id], M.y[id], M.z[id]];
  function nodePos(id, lift = 1.6) {
    const p = csPos(id);
    const c = nearestTissue(p[0], p[1], p[2]);
    if (c < 0) return p;
    const d = towardCavity(c);
    return [p[0] + d[0] * lift, p[1] + d[1] * lift, p[2] + d[2] * lift];
  }

  function buildConduction() {
    const grp = g3.cs = new THREE.Group(); g3.inner.add(grp);
    g3.tubes = []; g3.pickTubes = [];
    g3.bandPos = bandDisplay();
    const segs = M.csSegments;
    const last = (a) => a[a.length - 1];
    const paths = [
      // (the AV node and His bundle thicker, white at rest like the sinus node: they open the conduction sliders (the author,
      // 2026-12-01); r: desktop, rM: touch)
      { ids: segs.AVN, r: 2.4, rM: 3.0 },
      { ids: [last(segs.AVN)].concat(segs.HIS), r: 2.0, rM: 2.6 },
      { ids: [last(segs.HIS)].concat(segs.LBB), r: 1.2 },
      { ids: [last(segs.LBB)].concat(segs.LAF), r: 0.9 },
      { ids: [last(segs.LBB)].concat(segs.LPF), r: 0.9 },
      { ids: [last(segs.HIS)].concat(segs.RBB), r: 0.9 },
    ];
    for (const p of paths) {
      const pts = p.ids.map((id) => new THREE.Vector3(...nodePos(id, id === p.ids[0] && p !== paths[0] ? 1.6 : 1.6)));
      if (pts.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(pts);
      const tub = Math.max(4, (pts.length - 1) * 3), rad = 6;
      const geo = new THREE.TubeGeometry(curve, tub, isM() ? p.rM || p.r * 1.6 : p.r, rad, false);
      const nv = geo.attributes.position.count, col = new Float32Array(nv * 3), map = new Int32Array(nv);
      for (let v = 0; v < nv; v++) { const ring = Math.floor(v / (rad + 1)); map[v] = p.ids[Math.round(ring / tub * (p.ids.length - 1))]; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 50, emissive: 0x222222 }));
      grp.add(mesh); g3.tubes.push({ geo, col, map });
      // see-through twin: the parts behind tissue (the left bundle under the septum's cut face) show faintly, so the
      // whole system can be found and clicked
      const ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.45, depthTest: false, depthWrite: false }));
      ghost.renderOrder = 9; grp.add(ghost);
      // invisible, thicker twin for easy clicking
      const pgeo = new THREE.TubeGeometry(curve, tub, isM() ? 5 : 3.2, rad, false);
      const pick = new THREE.Mesh(pgeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      pick.userData.map = map; grp.add(pick); g3.pickTubes.push(pick);
    }
    // slow AV-nodal pathway (dual AV-node physiology): from the coronary-sinus ostium to the lower compact
    // node, yellow like the rest of the conduction system (the compact node above it is the fast pathway);
    // shown with the condition, so AVNRT
    // is seen going down the slow pathway and back up the fast one
    {
      const ids = M.avnSlow.concat([M.avn[M.avn.length - 2]]), pts = ids.map((id) => new THREE.Vector3(...nodePos(id)));
      const curve = new THREE.CatmullRomCurve3(pts), tub = (pts.length - 1) * 4, rad = 6;
      const geo = new THREE.TubeGeometry(curve, tub, isM() ? 2.2 : 1.4, rad, false);
      const nv = geo.attributes.position.count, col = new Float32Array(nv * 3), map = new Int32Array(nv);
      for (let v = 0; v < nv; v++) { const ring = Math.floor(v / (rad + 1)); map[v] = ids[Math.round(ring / tub * (ids.length - 1))]; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mesh = g3.slowPath = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 50, emissive: 0x222222 }));
      grp.add(mesh); g3.tubes.push({ geo, col, map });
      mesh.visible = !!ui.struct.dual;
    }
    // accessory pathway marker (shown when one is set)
    g3.apMark = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1, 10), new THREE.MeshPhongMaterial({ color: 0x38c6e8, emissive: 0x0a3a48 }));
    g3.inner.add(g3.apMark); placeAPMarker();
    // sinus node marker (visible in both views)
    const san = g3.san = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 12), new THREE.MeshPhongMaterial({ color: 0xffffff, emissive: 0x333333 }));
    const sp = nodePos(M.sanCell, -1.0); san.position.set(sp[0], sp[1], sp[2]);
    g3.inner.add(san);
    const sanPick = g3.sanPick = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    sanPick.position.copy(san.position); g3.inner.add(sanPick);
    // conduction points for touch (the nearest one on screen within a fingertip)
    g3.csPts = [{ site: 'SAN', p: san.position.clone() }];
    for (const [site, ids] of Object.entries(segs)) for (const id of ids) g3.csPts.push({ site, p: new THREE.Vector3(...nodePos(id)) });
  }


  // ---- pacemaker hardware (pacemaker module): the generator as a fixed icon (genIcon), the leads in the heart from the SVC
  // into the RA and RV (their course: M.leadPath, through the blood). ui.device:
  // null, or { type, leads: { A: site, V: site } } with sites of M.leadSites(). A lead's tip can be dragged to another site.
  const DEV_TYPES = { single: { name: 'Single chamber', leads: { V: 'rvApex' } }, dual: { name: 'Dual chamber', leads: { A: 'ra', V: 'rvApex' } }, crtp: { name: 'CRT-P', leads: { A: 'ra', V: 'rvApex', L: 'lvLateral' } }, icd: { name: 'ICD', leads: { V: 'rvApex' } }, icdDual: { name: 'Dual chamber ICD', leads: { A: 'ra', V: 'rvApex' } }, crtd: { name: 'CRT-D', leads: { A: 'ra', V: 'rvApex', L: 'lvLateral' } } };   // (ICD: single chamber, claude/pacemaker round 53; the dual chamber ICD and CRT-D: round 62)   // (CRT-P: claude/pacemaker round 44)
  const ICD_TYPES = ['icd', 'icdDual', 'crtd'];   // (the defibrillators: an ICD is not called a pacemaker)
  const isIcd = (t) => ICD_TYPES.includes(t);
  const devName = (d) => (isIcd(d.type) ? DEV_TYPES[d.type].name : DEV_TYPES[d.type].name + ' pacemaker');
  const DEV_SITES = { A: ['ra', 'raLateral', 'raLowSeptal'], V: ['rvApex', 'rvSeptum'], L: ['lvAnterior', 'lvAnterolateral', 'lvLateral', 'lvPosterolateral', 'lvInferior', 'lvLateralApical', 'lvLateralBasal'] };
  const LEAD_COL = { A: 0x5aa2ff, V: 0xff6b6b, L: 0x3fbf7f }, COIL_COL = 0xf2c230;   // (COIL_COL: an ICD's shock coil and high-voltage band)
  function disposeGroup(g) { g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); if (g.parent) g.parent.remove(g); }
  function setDevice(d) {
    ui.devRev = (ui.devRev || 0) + 1;
    ui.device = d ? { type: d.type, leads: { ...DEV_TYPES[d.type].leads, ...(d.leads || {}) }, ...(d.set ? { set: JSON.parse(JSON.stringify(d.set)) } : {}) } : null;   // (d.set: a Device clinic case's programmed settings, leads and history)
    buildDevice3D(); applyDevice(); renderDevices();
  }
  // the device in the simulation (nominal settings; src/device.js steps with the engine)
  // (CRT-P: DDD with short AV delays, so the paced beat comes before the patient's own conduction)
  // (nominal 100/130, website and app: it captures since the atrial lead sits higher and senses the P at 22 ms, 2026-12-26; from
  // 2026-12-25 until then the website had 60 ms, as at the old site, 52 ms, the pulse came after the heart's own QRS had begun)
  // (ICD: VVI 40 and the ICD's zones and therapies, src/device.js ICD_NOMINAL)
  // (an ICD: the nominal settings with a case's own merged into them, zones by position; d.set.icd is usually partial,
  // e.g. only the discriminators a Device clinic case turned off: claude/pacemaker round 61)
  function icdCfg(set) {
    const I = JSON.parse(JSON.stringify(window.ECGDevice.ICD_NOMINAL)); if (!set) return I;
    for (const k of Object.keys(set)) {
      if (k === 'zones') set.zones.forEach((z, i) => { if (z && I.zones[i]) Object.assign(I.zones[i], z); });
      else if (k === 'disc') for (const q of Object.keys(set.disc)) I.disc[q] = { ...I.disc[q], ...set.disc[q] };
      else I[k] = set[k];
    }
    return I;
  }
  const devCfg = (d) => ({ mode: d.type === 'single' || d.type === 'icd' ? 'VVI' : 'DDD', ...(d.type === 'crtp' || d.type === 'crtd' ? { sav: 100, pav: 130 } : {}), ...(isIcd(d.type) ? { lowerRate: 40, vSens: window.ECGDevice.ICD_NOMINAL.sensFloor } : {}), ...(d.set || {}), ...(isIcd(d.type) ? { icd: icdCfg(d.set && d.set.icd) } : {}), aLead: d.leads.A || 'ra', vLead: d.leads.V || 'rvApex', lvLead: d.leads.L || null });   // (d.set: the programmer's settings)
  // the programmer's Program button: the settings kept with the device (a lead moved or the simulation restarted keeps them)
  function programDevice(changes) {
    if (!changes || !Object.keys(changes).length) return;
    if (!ui.device) return;
    ui.device.set = { ...(ui.device.set || {}), ...JSON.parse(JSON.stringify(changes)) };
    S.setDeviceProgram(changes); renderDevices(); interpret(true);
    if ('lvPacePolarity' in changes && ui.device.leads.L && g3.devLeads) buildLead('L');   // (the cathode shown on the lead)
  }
  // (locked: the Rhythm Devices page instead, in the clinic module; the website's preview: the clinic page)
  function openProgrammer() {
    if (progOwned()) { PG.show(); return; }
    if (INAPP) window.ECGInApp.go('clinic', '', 'pay'); else location.href = location.href.split(/[?#]/)[0] + '?clinic#pay';
  }
  if (INAPP) window.ECGInApp.listen('ents', (d) => { progShop.app = !!d.billing; progShop.dev = !!d.dev; progShop.ents = d.ents || {}; if (ui.device) renderDevices(); });
  // a lead or output problem on the implanted device (as Training's pacemaker strips, src/device.js Device.STRIPS):
  // the pulse sometimes does not capture, or the ventricular lead hears too little (undersensing) or too much (oversensing)
  const DEV_FX = { noCapture: ['No capture', 'failure to capture', { ventricle: { capFx: { every: 5200, len: 2700 } } }],
    undersensing: ['Undersensing', 'undersensing', { ventricle: { gain: 0.1 } }], oversensing: ['Oversensing', 'oversensing', { ventricle: { ringFx: { every: 4800, len: 2200 } } }] };
  function setDevFx(fx) {
    if (!ui.device) { if (!fx) return; setDevice({ type: 'single' }); }
    ui.devFx = DEV_FX[fx] ? fx : null;
    // (a pulse that fails to capture, or one withheld, shows only when the pacemaker is the one driving the ventricle: as in
    // Training's pacemaker strips, the His bundle is blocked so every beat is paced. Undersensing needs no block: the device
    // cannot hear the heart, so it paces through it)
    if (ui.devFx && ui.devFx !== 'undersensing' && !isComplete(S.blocks.HIS) && !isComplete(S.blocks.AVN)) { S.setBlock('HIS', 'complete'); renderBlockList(); }
    const set = { ...(ui.device.set || {}) };
    if (ui.devFx) set.leadProps = JSON.parse(JSON.stringify(DEV_FX[ui.devFx][2])); else delete set.leadProps;
    ui.device.set = set; applyDevice(); markChange(); interpret(true);
  }
  function applyDevice() { ui.devRev = (ui.devRev || 0) + 1; if (S) { S.setDevice(ui.device ? devCfg(ui.device) : null); if (ui.act !== undefined) S.setDeviceActivity(ui.act); } }   // (ui.act: the quick bar's activity slider)
  // the Devices tab (desktop): the device cards, the leads, the nominal settings; the programmer is the app's
  const DEV_CARDS = [['single', 'Single chamber', 'Pacemaker'], ['dual', 'Dual chamber', 'Pacemaker'], ['crtp', 'CRT-P', 'Pacemaker'], ['icd', 'ICD', 'Defibrillator'], ['icdDual', 'Dual chamber ICD', 'Defibrillator'], ['crtd', 'CRT-D', 'Defibrillator']];   // (S-ICD dropped, the author 2026-12-18)
  function renderDevices() {
    const box = $('devCards'); if (!box) return; const d = ui.device;
    const mb = $('mDev'); if (mb) { mb.classList.toggle('on', !!d); $('mDevMode').textContent = d ? devCfg(d).mode : ''; mb.setAttribute('aria-label', d ? `${isIcd(d.type) ? DEV_TYPES[d.type].name : 'Pacemaker: ' + DEV_TYPES[d.type].name.toLowerCase()}, ${devCfg(d).mode}. Devices` : 'Pacemaker: none. Add a device'); }
    box.innerHTML = DEV_CARDS.map(([id, n, sub]) => `<button type="button" data-dev="${id}" aria-pressed="${!!d && d.type === id}"${DEV_TYPES[id] ? '' : ' disabled'}>${n}<small>${sub}</small></button>`).join('');
    box.querySelectorAll('button[data-dev]').forEach((b) => b.addEventListener('click', () => setDevice(ui.device && ui.device.type === b.dataset.dev ? null : { type: b.dataset.dev })));
    const L = $('devLeads'); L.hidden = !d; $('devApp').hidden = !d || !!PG;
    $('devNote').textContent = d ? 'Drag a lead tip on the heart to move it, or choose its site here. Click the selected device again to remove it.' : 'Adds a pacemaker at nominal settings.';
    if (!d) { L.innerHTML = ''; return; }
    const S0 = M.leadSites(), lab = { A: 'Atrial lead', V: 'RV lead', L: 'LV lead' };
    L.innerHTML = Object.keys(d.leads).map((ch) => `<div class="devlead"><span>${lab[ch]}</span><select data-ch="${ch}" aria-label="${lab[ch]} site">${DEV_SITES[ch].map((k) => `<option value="${k}"${d.leads[ch] === k ? ' selected' : ''}>${S0[k].name}</option>`).join('')}</select></div>`).join('')
      + `<div class="devlead"><span>Settings</span><span>${devCfg(d).mode} ${devCfg(d).lowerRate || 60}, ${d.set ? 'programmed' : 'nominal'}</span></div>${PG ? `<button type="button" id="devProg" class="devprog">${progOwned() ? 'Open programmer' : 'Programmer · Rhythm Devices'}</button>` : ''}<button type="button" id="devRemove">Remove device</button>`;
    L.querySelectorAll('select').forEach((sel) => sel.addEventListener('change', () => { ui.device.leads[sel.dataset.ch] = sel.value; buildLead(sel.dataset.ch); applyDevice(); }));
    $('devRemove').addEventListener('click', () => setDevice(null));
    if (PG) $('devProg').addEventListener('click', () => { if (document.body.classList.contains('m')) closeLayer('sheet'); openProgrammer(); });
  }
  function buildDevice3D() {
    if (g3.devLeads) { disposeGroup(g3.devLeads); g3.devLeads = null; }
    if (g3.devGen) { disposeGroup(g3.devGen); g3.devGen = null; }
    g3.devTips = {};
    const d = ui.device, b = $('genIcon'); if (b) { b.hidden = !d; $('genPop').hidden = true; }
    if (!d || !g3.inner) return;
    if (b) { b.setAttribute('aria-label', devName(d) + ': programmer'); b.title = devName(d); }
    g3.devLeads = new THREE.Group(); g3.inner.add(g3.devLeads);
    for (const ch of Object.keys(d.leads)) buildLead(ch);
    buildGen(Object.keys(d.leads));
  }
  // the generator (the author, 2026-12-14): a 3D model fixed at the top right of the heart's view (it rides with the camera,
  // so it stays put as the heart turns and zooms), drawn under the same lights as the heart. A rounded can (a flat top, a
  // round bottom), a clear header on top, the leads leaving the header's side and fading out. Not joined to the leads in
  // the heart; the button #genIcon over it opens the programmer. Model units: mm, about 50 × 46 × 7.
  // a matcap (a lit sphere painted on a canvas): the generator keeps one look whichever way the camera faces the scene's lights
  function matcap(base, hi, lo) {
    if (!g3.matcaps) g3.matcaps = {}; const key = base + hi + lo; if (g3.matcaps[key]) return g3.matcaps[key];
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d');
    let g = x.createRadialGradient(50, 46, 2, 70, 72, 70); g.addColorStop(0, hi); g.addColorStop(0.3, base); g.addColorStop(0.75, lo); g.addColorStop(1, lo);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    g = x.createRadialGradient(42, 34, 0, 42, 34, 22); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);   // (the highlight)
    g = x.createLinearGradient(0, 96, 0, 128); g.addColorStop(0, 'rgba(160,190,220,0)'); g.addColorStop(1, 'rgba(160,190,220,.35)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);   // (a cool rim from below)
    const t = new THREE.CanvasTexture(cv); return (g3.matcaps[key] = t);
  }
  function buildGen(chs) {
    const gen = g3.devGen = new THREE.Group(), body = new THREE.Group(); gen.add(body);
    const sh = new THREE.Shape(), W = 25, top = 12, rC = 8;   // (half-width, top edge height, top corner radius; the bottom a half-ellipse)
    sh.moveTo(-W + rC, top); sh.lineTo(W - 1.5, top); sh.quadraticCurveTo(W, top, W, top - 1.5); sh.lineTo(W, -2);   // (the header's side: a square corner, the header flush with it)
   
    sh.absellipse(0, -2, W, 22, 0, -Math.PI, true); sh.lineTo(-W, top - rC); sh.quadraticCurveTo(-W, top, -W + rC, top);
    const canG = new THREE.ExtrudeGeometry(sh, { depth: 3.6, bevelEnabled: true, bevelThickness: 1.8, bevelSize: 1.8, bevelSegments: 5, curveSegments: 28 }); canG.translate(0, 0, -1.8);
    { // (the faces shaded as a shallow dome, as a real can is a little convex: their normals lean out toward the rim)
      const P = canG.attributes.position, N = canG.attributes.normal;
      for (let i = 0; i < P.count; i++) { const nz = N.getZ(i); if (Math.abs(nz) < 0.99) continue; const v = new THREE.Vector3(P.getX(i) / W * 0.55, (P.getY(i) + 6) / 24 * 0.55, Math.sign(nz)).normalize(); N.setXYZ(i, v.x, v.y, v.z); }
      N.needsUpdate = true;
    }
    body.add(new THREE.Mesh(canG, new THREE.MeshMatcapMaterial({ matcap: matcap('#b9c1c8', '#f4f6f8', '#5d6770') })));
    const hw = 17, hh = 10, hr = 3, HX = W + 1.8 - hw - 1.2, xL = HX - hw - 1.2;   // (the header's right edge flush with the can's (both with their bevels); xL: its left end, where the leads come out)
    const hs = new THREE.Shape(); hs.moveTo(-hw + hr, 0); hs.lineTo(hw - hr, 0); hs.quadraticCurveTo(hw, 0, hw, hr); hs.lineTo(hw, hh - hr); hs.quadraticCurveTo(hw, hh, hw - hr, hh); hs.lineTo(-hw + hr, hh); hs.quadraticCurveTo(-hw, hh, -hw, hh - hr); hs.lineTo(-hw, hr); hs.quadraticCurveTo(-hw, 0, -hw + hr, 0);
    const hG = new THREE.ExtrudeGeometry(hs, { depth: 4.4, bevelEnabled: true, bevelThickness: 1.4, bevelSize: 1.2, bevelSegments: 3, curveSegments: 8 }); hG.translate(HX, top + 0.4, -2.2);
    const header = new THREE.Mesh(hG, new THREE.MeshMatcapMaterial({ matcap: matcap('#cfe4ec', '#ffffff', '#7f98a4'), transparent: true, opacity: 0.6, depthWrite: false }));
    header.renderOrder = 2; body.add(header);
    // lead bores along the header (from its left side), a coloured seal at each bore, the leads leaving to the left
    const n = chs.length;
    // the first lead (atrial, blue) in the top bore, the ventricular lead below it
    chs.forEach((ch, i) => {
      const y = top + 0.4 + hh / 2 + (n > 1 ? ((n - 1) / 2 - i) * 4.2 : 0), z = 0, col = LEAD_COL[ch], r = 1.15;
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 22, 10), new THREE.MeshMatcapMaterial({ matcap: matcap('#9aa4ad', '#eef2f5', '#4d5861') }));
      pin.rotation.z = Math.PI / 2; pin.position.set(HX, y, z); body.add(pin);
      const seal = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.45, 3, 14), new THREE.MeshMatcapMaterial({ color: col, matcap: matcap('#c8c8c8', '#ffffff', '#6a6a6a') }));
      seal.rotation.z = Math.PI / 2; seal.position.set(xL - 1.4, y, z); body.add(seal);
      // (an ICD's RV lead: a yellow band just out of the header, the mark of a high-voltage lead; the author, 2026-12-19)
      if (ch === 'V' && ui.device && isIcd(ui.device.type)) { const hv = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.3, r * 1.3, 2.6, 14), new THREE.MeshMatcapMaterial({ color: COIL_COL, matcap: matcap('#c8c8c8', '#ffffff', '#6a6a6a') })); hv.rotation.z = Math.PI / 2; hv.position.set(xL - 5.6, y, z); body.add(hv); }
      // the lead out of the side: a little way left, then curving down and away, fading
      const k = i - (n - 1) / 2, curve = new THREE.CatmullRomCurve3([[xL - 3, y, z], [xL - 12, y + 0.5, z - 1], [xL - 22 - k * 3, y - 4, z - 2.5], [xL - 29 - k * 5, y - 14, z - 4], [xL - 31 - k * 6, y - 26, z - 5]].map((p) => new THREE.Vector3(...p)));
      const nF = 8; for (let s2 = 0; s2 < nF; s2++) {
        const a = s2 / nF, b2 = (s2 + 1) / nF, op = s2 < 3 ? 1 : 1 - (s2 - 2) / (nF - 2);
        const seg = new THREE.CatmullRomCurve3([0, 0.5, 1].map((t) => curve.getPointAt(a + (b2 - a) * t)));
        const m = new THREE.Mesh(new THREE.TubeGeometry(seg, 4, r, 10, false), new THREE.MeshMatcapMaterial({ matcap: matcap('#dde3e8', '#ffffff', '#7d8892'), transparent: op < 1, opacity: op, depthWrite: op >= 1 }));
        body.add(m);
      }
    });
    body.position.set(6, -1, 0); body.rotation.set(0, 0.3, 0.22);   // (as implanted, in the torso frame: its face to the skin, following the chest wall's curve, the header up and toward the midline with the leads leaving medially)
    g3.camera.add(gen); if (!g3.camera.parent) g3.scene.add(g3.camera);
    placeGen();
  }
  // keep the generator under its button (fixed on the screen: the author, 2026-12-14): the button's centre, 160 mm in front
  // of the camera, its height matching; its orientation follows the heart's
  function placeGen() {
    const gen = g3.devGen, b = $('genIcon'); if (!gen || !b || b.hidden) return;
    const c = $('c3d').getBoundingClientRect(), r = b.getBoundingClientRect(); if (!c.width || !r.width) return;
    const D = 160, cam = g3.camera, th = Math.tan(cam.fov * Math.PI / 360), hW = 2 * D * th;   // (the view's height in mm at D)
    const nx = ((r.left + r.width / 2 - c.left) / c.width) * 2 - 1, ny = 1 - ((r.top + r.height / 2 - c.top) / c.height) * 2;
    gen.position.set(nx * D * th * cam.aspect, ny * D * th, -D);
    // (turned with the heart: the torso frame is the world group's, seen from the camera)
    gen.quaternion.copy(cam.quaternion).invert().multiply(g3.world.getWorldQuaternion(new THREE.Quaternion()));
    const s = (r.height / c.height) * hW / 68; gen.scale.setScalar(s);
  }
  // one lead, in the heart only: from above the SVC (fading out as it leaves the heart) to its tip (M.leadPath)
  function buildLead(ch) {
    const d = ui.device, old = g3.devLeads.getObjectByName('lead' + ch); if (old) disposeGroup(old);
    const grp = new THREE.Group(); grp.name = 'lead' + ch; g3.devLeads.add(grp);
    const heart = M.leadPath(d.leads[ch]), o = ch === 'A' ? 1.6 : ch === 'L' ? 4.8 : -1.6;
    // up the SVC: 30 mm along the SVC's axis from where the path enters, the two leads side by side
    const svcN = A.landmarks.SVC.n, up = new THREE.Vector3(-svcN[0], -svcN[1], -svcN[2]).normalize(), side = new THREE.Vector3(1, 0, 0).cross(up).normalize();
    const p0 = new THREE.Vector3(...heart[0]).addScaledVector(side, o), top = [30, 20, 10].map((k) => p0.clone().addScaledVector(up, k));
    const pts = top.concat(heart.map((p, i) => new THREE.Vector3(...p).addScaledVector(side, o * Math.max(0, 1 - i / 3))));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), r = isM() ? 1.3 : 1.0, L = curve.getLength();
    const fadeMm = 26, uF = fadeMm / L, body = new THREE.CatmullRomCurve3(curve.getSpacedPoints(Math.max(12, Math.round(L / 3))).filter((_, i, a) => i / (a.length - 1) >= uF - 1e-6), false, 'centripetal');
    const mat = (op) => new THREE.MeshPhongMaterial({ color: 0xeef1f4, specular: 0x444444, shininess: 40, transparent: op < 1, opacity: op, depthWrite: op >= 1 });
    const geo = new THREE.TubeGeometry(body, Math.round(L / 1.5), r, 8, false);
    grp.add(new THREE.Mesh(geo, mat(1)));
    const ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xeef2f5, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false })); ghost.renderOrder = 9; grp.add(ghost);
    // the fading end, in short pieces each fainter than the last
    const nF = 6; for (let i = 0; i < nF; i++) {
      const a = uF * i / nF, b2 = uF * (i + 1) / nF, seg = new THREE.CatmullRomCurve3([0, 0.5, 1].map((t) => curve.getPointAt(a + (b2 - a) * t)));
      const m = new THREE.Mesh(new THREE.TubeGeometry(seg, 3, r, 8, false), mat((i + 0.5) / nF * 0.9)); m.renderOrder = 8; grp.add(m);
    }
    // ring electrode 10 mm back from the tip, the tip electrode in the lead's colour
    const tr = isM() ? 3.2 : 2.4, col = LEAD_COL[ch];
    const ringAt = (u, c) => { const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.25, r * 1.25, 2.6, 12), new THREE.MeshPhongMaterial({ color: c || 0x8a949e, specular: 0xffffff, shininess: 90, ...(c ? { emissive: c, emissiveIntensity: 0.25 } : {}) }));
      ring.position.copy(curve.getPointAt(u)); ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangentAt(u)); grp.add(ring); };
    const site = M.leadSites()[d.leads[ch]];
    if (ch === 'L' && site.poles) {
      // the quadripolar LV lead (CRT-P): M2, M3, P4 up the vein from the tip (D1); the programmed vector's cathode in the lead's colour
      const cat = (window.ECGDevice.LV_VECTORS[devCfg(d).lvPacePolarity || window.ECGDevice.NOMINAL.lvPacePolarity] || [0])[0], sp = curve.getSpacedPoints(400);
      for (let i = 1; i < 4; i++) {
        const q = new THREE.Vector3(...M.egmPoint(site.poles[i], 1.5)); let bj = 0, bd = Infinity;
        sp.forEach((p, j) => { const dd = p.distanceToSquared(q); if (dd < bd) { bd = dd; bj = j; } });
        ringAt(Math.min(0.985, bj / 400), i === cat ? col : 0);
      }
    } else ringAt(Math.max(0, 1 - (M.P.leadRingMm || 10) / L));
    // (an ICD's RV lead: the shock coil in yellow, about 5 cm long, starting 14 mm back from the tip; the author, 2026-12-19)
    if (ch === 'V' && isIcd(d.type)) {
      const u0 = Math.max(uF + 0.02, 1 - 14 / L), u1 = Math.max(uF + 0.01, 1 - 62 / L), cs = new THREE.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => curve.getPointAt(u1 + (u0 - u1) * i / 12)), false, 'centripetal');
      const cg = new THREE.TubeGeometry(cs, 40, r * 1.4, 10, false);
      grp.add(new THREE.Mesh(cg, new THREE.MeshPhongMaterial({ color: COIL_COL, specular: 0xffffff, shininess: 70, emissive: COIL_COL, emissiveIntensity: 0.2 })));
      const cgh = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: COIL_COL, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false })); cgh.renderOrder = 9.5; grp.add(cgh);
    }
    const tip = new THREE.Mesh(new THREE.SphereGeometry(tr, 16, 12), new THREE.MeshPhongMaterial({ color: col, emissive: col, emissiveIntensity: 0.25 }));
    tip.position.copy(pts[pts.length - 1]); grp.add(tip);
    const tg = new THREE.Mesh(tip.geometry, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false })); tg.renderOrder = 10; tg.position.copy(tip.position); grp.add(tg);
    g3.devTips[ch] = tip;
  }
  // the page point of a model-frame point (or a mesh)
  function screenPt(v) {
    const p = (v.isObject3D ? v.getWorldPosition(new THREE.Vector3()) : v.clone().applyMatrix4(g3.inner.matrixWorld)).project(g3.camera), r = $('c3d').getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }
  // dragging a lead tip: the chamber's sites show as rings, the tip follows the nearest one and the lead is redrawn there
  function initLeadDrag() {
    const canvas = $('c3d'); let drag = null;
    const marks = () => {
      if (g3.devMarks) disposeGroup(g3.devMarks); g3.devMarks = null; if (!drag) return;
      const grp = g3.devMarks = new THREE.Group(), S0 = M.leadSites(), rr = isM() ? 4.5 : 3.4;
      for (const k of DEV_SITES[drag.ch]) {
        const m = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.6, 8, 24), new THREE.MeshBasicMaterial({ color: k === ui.device.leads[drag.ch] ? 0xffffff : LEAD_COL[drag.ch], transparent: true, opacity: 0.9, depthTest: false, depthWrite: false }));
        m.renderOrder = 11; m.position.set(...M.egmPoint(S0[k].tip, 0.5)); m.quaternion.copy(g3.camera.quaternion).premultiply(g3.inner.getWorldQuaternion(new THREE.Quaternion()).invert()); grp.add(m);
      }
      g3.inner.add(grp);
    };
    const label = (txt, x, y) => {
      let el = $('leadTipLabel'); if (!el) { el = document.createElement('div'); el.id = 'leadTipLabel'; el.className = 'leadTipLabel'; document.body.appendChild(el); }
      el.hidden = !txt; if (txt) { el.textContent = txt; el.style.left = x + 'px'; el.style.top = y + 'px'; }
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (!ui.device || !g3.devTips || (e.pointerType === 'mouse' && e.button !== 0)) return;
      const R = e.pointerType === 'touch' ? 28 : 16; let best = null;
      for (const [ch, tip] of Object.entries(g3.devTips)) { const p = screenPt(tip), dd = Math.hypot(p.x - e.clientX, p.y - e.clientY); if (dd < R && (!best || dd < best.d)) best = { ch, d: dd }; }
      if (!best) return;
      e.stopImmediatePropagation(); e.preventDefault(); canvas.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, ch: best.ch }; marks(); canvas.style.cursor = 'grabbing';
      label(M.leadSites()[ui.device.leads[best.ch]].name, e.clientX, e.clientY);
    }, { capture: true });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) { if (ui.device && g3.devTips && e.pointerType === 'mouse') { const hit = Object.values(g3.devTips).some((t) => { const p = screenPt(t); return Math.hypot(p.x - e.clientX, p.y - e.clientY) < 16; }); canvas.style.cursor = hit ? 'grab' : ''; } return; }
      if (e.pointerId !== drag.id) return; e.stopImmediatePropagation();
      const S0 = M.leadSites(); let best = null;
      for (const k of DEV_SITES[drag.ch]) { const p = screenPt(new THREE.Vector3(...M.egmPoint(S0[k].tip, 0.5))), dd = Math.hypot(p.x - e.clientX, p.y - e.clientY); if (!best || dd < best.d) best = { k, d: dd }; }
      if (best.k !== ui.device.leads[drag.ch]) { ui.device.leads[drag.ch] = best.k; buildLead(drag.ch); marks(); }
      label(S0[best.k].name, e.clientX, e.clientY);
    }, { capture: true });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return; e.stopImmediatePropagation();
      drag = null; marks(); label(null); canvas.style.cursor = '';
      applyDevice(); renderDevices();
    };
    canvas.addEventListener('pointerup', end, { capture: true }); canvas.addEventListener('pointercancel', end, { capture: true });
  }
  function initGenIcon() {
    const b = $('genIcon'), pop = $('genPop'); if (!b) return;
    b.addEventListener('click', () => {
      if (ui.onGenerator) return ui.onGenerator(ui.device);
      if (PG && ui.device) { openProgrammer(); return; }
      const d = ui.device; if (!d) return;
      const names = Object.values(d.leads).map((k) => M.leadSites()[k].name).join(', ');
      pop.innerHTML = `<b>${devName(d)}</b>${devCfg(d).mode} ${devCfg(d).lowerRate || 60}, ${d.set ? 'programmed' : 'nominal settings'}<br>Leads: ${names}<br><span style="opacity:.7">The programmer is in the app.</span>`;
      pop.hidden = !pop.hidden;
    });
    document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !b.contains(e.target)) pop.hidden = true; }, true);
  }

  function placeAPMarker() {
    const m = g3.apMark; if (!m) return;
    m.visible = !!(S.ap);
    if (!S.ap) return;
    const a = new THREE.Vector3(...A.p(S.ap.a)), v = new THREE.Vector3(...A.p(S.ap.v)), d = v.clone().sub(a);
    const len = Math.max(4, d.length() + 4);
    m.scale.set(1, len, 1); m.position.copy(a).add(v).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }

  // Epicardial coronary arteries: one tube per branch through the tree nodes,
  // lifted just off the surface, coloured red (perfused) or dusky
  // (downstream of an occlusion). Clicking one occludes it there.
  function outwardOf(c) {
    const d = [0, 0, 0], [nx, ny, nz] = A.dims, i = A.ii[c], j = A.jj[c], k = A.kk[c];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) {
      const ii = i + a, jj = j + b, kk = k + e;
      if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) { d[0] += a; d[1] += b; d[2] += e; continue; }
      if (A.at(ii, jj, kk) < 0 && A.cavityComp[(ii * ny + jj) * nz + kk] <= 0) { d[0] += a; d[1] += b; d[2] += e; }
    }
    const l = Math.hypot(d[0], d[1], d[2]);
    return l ? [d[0] / l, d[1] / l, d[2] / l] : [0, 0, 0];
  }
  const MAJOR = { LM: 1.9, LAD: 1.45, LCx: 1.45, RCA: 1.5, S1: 0.8 };
  const SEE_THROUGH = ['S1'];   // (vessels inside the muscle)
  // The acute marginal's drawn course: the engine's branch is a short stub beside the RCA; it is drawn (and tapped) along the
  // acute margin of the RV towards the apex, a few mm in front of the edge seen from the chest. Drawing only: the
  // nodes, and what an occlusion injures, are the engine's. Returns points from the RCA on, or null.
  function acuteMarginalCourse(start) {
    const R = M.rot, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
    const v = unit([R[6], R[7], R[8]]), lad = M.coronary.branches.LAD.map((i) => M.coronary.nodes[i]), end = lad[lad.length - 1], p0 = [start.x, start.y, start.z];
    let ax = [end.x - p0[0], end.y - p0[1], end.z - p0[2]]; { const d = dot(ax, v); ax = unit(ax.map((x, j) => x - d * v[j])); }   // (along the margin, in the picture plane)
    const e = [v[1] * ax[2] - v[2] * ax[1], v[2] * ax[0] - v[0] * ax[2], v[0] * ax[1] - v[1] * ax[0]]; if (R[3] * e[0] + R[4] * e[1] + R[5] * e[2] > 0) for (let j = 0; j < 3; j++) e[j] = -e[j];   // (towards the lower edge)
    // IN: how far in from the margin the vessel is drawn, and IN_T for a thickened right ventricle (RVH, acute right
    // heart strain), whose margin is a round, bulky shoulder: a fixed inset left the artery on its silhouette, where it
    // read as part of the wall (the author, 2026-12-26). Each slice keeps it within its own width, so the inset never
    // falls off the wall; on an unthickened ventricle the two are equal and the course is the one drawn before.
    const STEP = 4, IN = 7, IN_T = IN + 0.9 * A.h * (A.rvWallLayers || 0), slices = [];
    for (let c = 0; c < A.n; c++) {
      if (A.label[c] !== 2 || !A.epi[c]) continue;
      const q = [A.pos[3 * c], A.pos[3 * c + 1], A.pos[3 * c + 2]], t = dot([q[0] - p0[0], q[1] - p0[1], q[2] - p0[2]], ax), k = Math.round(t / STEP);
      if (k < 2 || k > 30) continue;
      (slices[k] = slices[k] || []).push({ c, q, s: dot(q, e), v: dot(q, v) });
    }
    const out = [p0];
    for (let k = 2; k < slices.length; k++) {
      const sl = slices[k]; if (!sl || !sl.length) break;
      const edge = Math.max(...sl.map((x) => x.s)), wide = edge - Math.min(...sl.map((x) => x.s));
      const inset = Math.max(IN, Math.min(IN_T, 0.45 * wide));
      const band = sl.filter((x) => Math.abs(x.s - (edge - inset)) < 2.5); if (!band.length) break;
      const b = band.reduce((m, x) => (x.v > m.v ? x : m));   // (the front of the two walls there)
      if (Math.min(...lad.map((n) => Math.hypot(n.x - b.q[0], n.y - b.q[1], n.z - b.q[2]))) < 26) break;
      const o = outwardOf(b.c); out.push([0, 1, 2].map((j) => b.q[j] + o[j] * 2.6));
    }
    if (out.length < 6) return null;
    for (let it = 0; it < 2; it++) { const w = out.map((q) => q.slice()); for (let i = 1; i < out.length - 1; i++) for (let j = 0; j < 3; j++) out[i][j] = (w[i - 1][j] + 2 * w[i][j] + w[i + 1][j]) / 4; }
    const line = new THREE.CatmullRomCurve3(out.map((q) => new THREE.Vector3(...q))).getSpacedPoints(3 * (out.length - 1));
    // smoothing pulls the line into a curved wall, so it comes last only in small steps, and the line is lifted clear
    // again after it (a hypertrophied wall is thicker and more curved: both passes used to leave it in the muscle)
    const smooth = (n) => { for (let it = 0; it < n; it++) { const w = line.map((q) => q.clone()); for (let i = 1; i < line.length - 1; i++) line[i].copy(w[i - 1]).add(w[i]).add(w[i]).add(w[i + 1]).multiplyScalar(0.25); } };
    const clear = (steps) => { for (const q of line.slice(3)) for (let k = 0; k < steps; k++) {
      const c = nearestTissue(q.x, q.y, q.z, 4); if (c < 0 || Math.hypot(q.x - A.pos[3 * c], q.y - A.pos[3 * c + 1], q.z - A.pos[3 * c + 2]) >= 3.4) break;
      const o = outwardOf(c); q.x += o[0] * 0.4; q.y += o[1] * 0.4; q.z += o[2] * 0.4;
    } };
    smooth(2); clear(25); smooth(1); clear(10);
    skinLift(line, [2]);   // (and clear of the wall as it is drawn, which on a thickened ventricle stands further out than the cells: see skinLift)
    return line;
  }
  // The wall as it is DRAWN is the source surface pushed out along its normals (thickenLV), by as much as
  // rvWallLayers/lvWallLayers × h = 12 mm, which is further than the model's cells grow. So an artery placed off the
  // cells can clear every one of them and still lie under the skin the viewer sees: that is what swallowed the acute
  // marginal in RVH, and OM1, OM2 in LVH (the author, 2026-12-26). These points are lifted back out along the surface's
  // own normal until they stand `clear` mm proud of it. A point already proud of the surface is left alone, so a heart
  // with its ordinary walls is drawn exactly as it was.
  function skinLift(pts, labels = [1, 2, 4], clear = 2.4, most = 8) {
    const skin = [];
    for (const L of labels) for (const m of g3.meshByLabel[L] || []) skin.push([m.geometry.attributes.position.array, m.geometry.attributes.normal.array]);
    if (!skin.length) return;
    for (const q of pts) {
      let bd = Infinity, bi = -1, bs = null;
      for (const s of skin) { const a = s[0]; for (let i = 0; i < a.length; i += 3) { const d = (a[i] - q.x) ** 2 + (a[i + 1] - q.y) ** 2 + (a[i + 2] - q.z) ** 2; if (d < bd) { bd = d; bi = i; bs = s; } } }
      if (bi < 0) continue;
      const a = bs[0], n = bs[1], h = (q.x - a[bi]) * n[bi] + (q.y - a[bi + 1]) * n[bi + 1] + (q.z - a[bi + 2]) * n[bi + 2];
      if (h >= clear || clear - h > most) continue;   // (already clear, or so deep that the nearest surface is the wrong one: left alone)
      // In a groove (the LAD's, the atrioventricular one) the nearest piece of surface can be the far side of it, facing
      // back at the vessel: pushing along that would bury it. Only a surface facing the way the muscle under the vessel
      // faces is its own, so only then is it lifted.
      const c = nearestTissue(q.x, q.y, q.z, 4); if (c < 0) continue;
      const o = outwardOf(c); if (o[0] * n[bi] + o[1] * n[bi + 1] + o[2] * n[bi + 2] < 0.5) continue;
      q.x += n[bi] * (clear - h); q.y += n[bi + 1] * (clear - h); q.z += n[bi + 2] * (clear - h);
    }
  }
  // A vessel in a groove, on a thickened heart: the walls on both sides grow over it and close the groove (the LAD in RVH
  // came out as broken dashes), and skinLift leaves it there, since neither side's normal alone leads out. So it is
  // stepped out along the two sides' normals together, which point across the groove at each other and cancel, leaving
  // the way out, until it stands `clear` mm off every chamber's surface. The steps are evened out along the vessel, so
  // it does not kink where one point needed more than the next.
  function grooveLift(line, clear = 1.6, most = 12) {
    const skin = [];
    for (const L of [1, 2, 3, 4]) { const ms = g3.meshByLabel[L] || []; if (ms.length) skin.push(ms.map((m) => [m.geometry.attributes.position.array, m.geometry.attributes.normal.array])); }
    const move = line.map((q0) => {
      const near = skin.map((ms) => { const v = []; for (const [a, n] of ms) for (let i = 0; i < a.length; i += 3) if ((n[i] || n[i + 1] || n[i + 2]) && (a[i] - q0.x) ** 2 + (a[i + 1] - q0.y) ** 2 + (a[i + 2] - q0.z) ** 2 < 400) v.push(a[i], a[i + 1], a[i + 2], n[i], n[i + 1], n[i + 2]); return v; });
      const q = q0.clone(), dir = new THREE.Vector3();
      for (let step = 0; step < most * 2; step++) {
        let under = false; dir.set(0, 0, 0);
        for (const v of near) {
          let bd = Infinity, b = -1;
          for (let i = 0; i < v.length; i += 6) { const d = (v[i] - q.x) ** 2 + (v[i + 1] - q.y) ** 2 + (v[i + 2] - q.z) ** 2; if (d < bd) { bd = d; b = i; } }
          if (b < 0 || bd > 100) continue;
          const h = (q.x - v[b]) * v[b + 3] + (q.y - v[b + 1]) * v[b + 4] + (q.z - v[b + 2]) * v[b + 5];
          if (h < clear) under = true;
          dir.x += v[b + 3]; dir.y += v[b + 4]; dir.z += v[b + 5];
        }
        if (!under) break;
        const c = nearestTissue(q0.x, q0.y, q0.z, 4); if (c >= 0) { const o = outwardOf(c); dir.x += o[0]; dir.y += o[1]; dir.z += o[2]; }
        if (dir.length() < 0.2) break;
        q.addScaledVector(dir.normalize(), 0.5);
      }
      return q.sub(q0);
    });
    line.forEach((q, i) => { const m = move[i], p = move[i - 1] || m, n = move[i + 1] || m; if (m.length() + p.length() + n.length() > 0) q.add(p.clone().add(n).multiplyScalar(0.5).lerp(m, 0.6)); });
  }
  // a heart whose walls have been thickened beyond the ones every heart here starts with (LVH, RVH, right heart strain,
  // atrial enlargement): its drawn surface has moved, so its arteries are lifted back onto it
  const BASE_WALL = (() => { const a = (LH.hypertrophyOptions({}) || {}).anatomy || {}; return { lv: a.lvWallLayers !== undefined ? a.lvWallLayers : 2, rv: a.rvWallLayers || 0, ra: a.raWallLayers !== undefined ? a.raWallLayers : 1 }; })();
  const wallThickened = () => (A.lvWallLayers || 0) > BASE_WALL.lv || (A.rvWallLayers || 0) > BASE_WALL.rv || (A.raWallLayers || 0) > BASE_WALL.ra;
  function buildCoronaries() {
    const cor = M.coronary, grp = g3.cor = new THREE.Group(); g3.inner.add(grp);
    g3.corTubes = []; g3.corPick = [];
    const posOf = cor.nodes.map((n) => { const o = outwardOf(n.vox); return new THREE.Vector3(n.x + o[0] * 2.4, n.y + o[1] * 2.4, n.z + o[2] * 2.4); });
    // (a thickened heart only: the septal perforator is meant to run inside the septum, so it stays where it is)
    if (wallThickened()) {
      skinLift(posOf.filter((q, i) => !SEE_THROUGH.includes(cor.nodes[i].branch)));
      for (const name of ['LAD', 'PDA']) if (cor.branches[name]) grooveLift(cor.branches[name].map((id) => posOf[id]));
    }
    g3.corTap = posOf.map((q, i) => [q, i]);   // (points a tap near a vessel is matched to)
    const am = cor.branches.AM, amLine = am && am.length > 1 && cor.nodes[am[0]].parent >= 0 ? acuteMarginalCourse(posOf[cor.nodes[am[0]].parent]) : null;
    if (amLine) {
      const c = new THREE.CatmullRomCurve3(amLine), at = (k) => (k + 1) / am.length;
      am.forEach((id, k) => { posOf[id] = c.getPointAt(at(k)); g3.corTap[id][0] = posOf[id]; });
      for (let k = 0; k < am.length - 1; k++) for (const f of [1 / 3, 2 / 3]) g3.corTap.push([c.getPointAt(at(k + f)), am[k + (f > 0.5 ? 1 : 0)]]);
    }
    for (const [name, ids0] of Object.entries(cor.branches)) {
      const par = cor.nodes[ids0[0]].parent;
      const ids = par >= 0 ? [par].concat(ids0) : ids0, pts = ids.map((id) => posOf[id]);
      if (ids.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(name === 'AM' && amLine ? amLine : pts);
      const tub = Math.max(6, (ids.length - 1) * (name === 'AM' && amLine ? 8 : 4)), rad = 6, r = MAJOR[name] || 1.0;
      const geo = new THREE.TubeGeometry(curve, tub, r, rad, false);
      const nv = geo.attributes.position.count, col = new Float32Array(nv * 3), map = new Int32Array(nv);
      // the joint with the parent belongs to this branch, so occluding a branch's origin greys it
      for (let v = 0; v < nv; v++) { const ring = Math.floor(v / (rad + 1)); map[v] = ids[Math.max(par >= 0 ? 1 : 0, Math.round(ring / tub * (ids.length - 1)))]; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x553333 }));
      if (!SEE_THROUGH.includes(name)) g3.clipMats.push(mesh.material);   // (a vessel inside the muscle is not cut: solid where nothing hides it, as the bundle branches)
      grp.add(mesh); g3.corTubes.push({ geo, col, map });
      // (the septal perforator runs inside the septum: drawn see-through over the tissue, as the conduction system is, and
      // tappable through it)
      const deep = SEE_THROUGH.includes(name);
      if (deep) { const ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false })); ghost.renderOrder = 9; grp.add(ghost); }
      const pick = new THREE.Mesh(new THREE.TubeGeometry(curve, tub, name === 'LM' ? 2.6 : 1.8, rad, false), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      pick.userData.map = map; pick.userData.seeThrough = deep; grp.add(pick); g3.corPick.push(pick);
    }
    // where a see-through vessel leaves its parent: a short stretch of the parent drawn the same way (whole, solid where
    // nothing hides it, see-through where it is hidden), so the branch point shows behind the pulmonary trunk and in cuts
    for (const name of SEE_THROUGH) {
      const ids0 = cor.branches[name]; if (!ids0) continue;
      const par = cor.nodes[ids0[0]].parent, list = par >= 0 ? cor.branches[cor.nodes[par].branch] : null; if (!list) continue;
      const k = list.indexOf(par), ids = list.slice(Math.max(0, k - 2), k + 3); if (ids.length < 2) continue;
      const curve = new THREE.CatmullRomCurve3(ids.map((id) => posOf[id])), tub = (ids.length - 1) * 4, rad = 6, r = MAJOR[cor.nodes[par].branch] || 1.0;
      const geo = new THREE.TubeGeometry(curve, tub, r, rad, false), nv = geo.attributes.position.count, col = new Float32Array(nv * 3), map = new Int32Array(nv);
      for (let v = 0; v < nv; v++) map[v] = ids[Math.round(Math.floor(v / (rad + 1)) / tub * (ids.length - 1))];
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      grp.add(new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x553333 })));
      const ghost = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false })); ghost.renderOrder = 9; grp.add(ghost);
      g3.corTubes.push({ geo, col, map });
    }
    g3.corPos = posOf;
    g3.clots = new THREE.Group(); grp.add(g3.clots);
    g3.restCol = new Float32Array(M.nVox * 3);
    recolorIschemia();
    corVisible();   // (a rebuilt heart in the full cut: still hidden)
  }

  // artery segment name for a tree node, e.g. "proximal LAD"
  const BRANCH_NAME = { S1: 'first septal perforator', LM: 'left main', LAD: 'LAD', D1: 'first diagonal', D2: 'second diagonal', LCx: 'circumflex', OM1: 'first obtuse marginal', OM2: 'second obtuse marginal', RCA: 'RCA', AM: 'acute marginal', PDA: 'posterior descending', PLV: 'posterolateral branch' };
  function segmentName(id) {
    const cor = M.coronary, b = cor.nodes[id].branch, list = cor.branches[b] || (cor.sites && cor.sites[b]) || [id], k = list.indexOf(id), f = k / Math.max(1, list.length - 1);
    if (b === 'LM') return 'left main';
    if (!['LAD', 'LCx', 'RCA'].includes(b)) return BRANCH_NAME[b];
    // proximal = up to the first side branch (D1, OM1, acute marginal)
    let firstK = Infinity;
    for (const n of cor.nodes) if (n.parent >= 0 && n.branch !== b && cor.nodes[n.parent].branch === b) firstK = Math.min(firstK, list.indexOf(n.parent));
    const pos = k <= firstK || f < 0.25 ? 'proximal' : f < 0.65 ? 'mid' : 'distal';
    return `${pos} ${BRANCH_NAME[b]}`;
  }
  // One marker per artery region (proximal/mid/distal LAD, LCx, RCA; left main; each side branch): a click anywhere in
  // a region acts on that region's marker, placed at the region's start, or at the site Training and the validation
  // tools use when it lies inside the region (distal LAD and RCA)
  const REGION_AT = { 'distal LAD': ['LAD', 0.7], 'distal RCA': ['RCA', 0.8] };
  function regionNode(id) {
    const cor = M.coronary, name = segmentName(id), b = cor.nodes[id].branch, list = cor.branches[b];
    const at = REGION_AT[name];
    if (at) { const n = list[Math.round(list.length * at[1])]; if (n !== undefined && segmentName(n) === name) return n; }
    return list.find((n) => segmentName(n) === name);
  }

  // territory tint (resting colour per voxel) and artery colours after any change
  // with no ischemia left the clock restarts, so the next insult begins at 1 h, not at a late stop
  function removeIschemia(id) {
    S.removeInsult(id);
    if (!S.insults.length) setIschTime(0);
    recolorIschemia(); renderIschList(); interpret(true);
  }
  // Tissue colour: ischemic tint by injury level, blended toward the necrotic colour by
  // how far into necrosis the cell is at hours h (S.necrosisDisplay: the infarct grows
  // from the centre of the territory outward). A change of time stop animates h from
  // the shown time to the new one, so the infarct is seen spreading (or receding).
  function paintTissue(h) {
    const rc = g3.restCol, lv = S.ischLevel, nec = S.insults.length ? S.necrosisDisplay(h) : null, cov = S.necCover;
    for (let c = 0; c < M.nVox; c++) {
      const l = lv ? lv[c] : 0, o = 3 * c;
      const n = nec && cov[c] ? nec[c] : l >= 2 ? 1 : 0, k = l >= 2 ? 1 : Math.min(1, l * 1.4);
      for (let d = 0; d < 3; d++) { const isch = C.rest[d] + (C.ischemic[d] - C.rest[d]) * k; rc[o + d] = isch + (C.necrotic[d] - isch) * n; }
    }
    // atrial fibrosis: patches of fibrotic tissue (the cells whose refractoriness the engine changed most)
    const het = S.atrialFibrosis && S._fibHet;
    if (het) for (let c = 0; c < M.nVox; c++) if (Math.abs(het[c] - 1) > 0.15) for (let d = 0; d < 3; d++) rc[3 * c + d] += (C.fibrosis[d] - rc[3 * c + d]) * 0.8;
    ui.necShown = h;
  }
  function animateNecrosis(now) {
    const tw = ui.necTween; if (!tw) return;
    const f = Math.min(1, (now - tw.t0) / tw.ms), e = f * f * (3 - 2 * f);
    paintTissue(Math.expm1(Math.log1p(tw.from) + (Math.log1p(tw.to) - Math.log1p(tw.from)) * e));
    if (f >= 1) ui.necTween = null;
  }
  function recolorIschemia() {
    ui.ischChangedAt = S.t;                                       // beats before this no longer reflect the tissue
    const occl = S.insults.filter((x) => x.kind === 'occlusion'), narrow = S.insults.filter((x) => x.stenosis);
    const from = ui.necShown, to = ui.ischH;
    if (occl.length && from != null && from !== to && from > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      ui.necTween = { from, to, t0: performance.now(), ms: 1200 }; paintTissue(from);
    } else { ui.necTween = null; paintTissue(to); }
    for (const tb of g3.corTubes) {
      for (let v = 0; v < tb.map.length; v++) {
        const dn = occl.some((x) => M.isDownstream(tb.map[v], x.node)), nw = !dn && narrow.some((x) => M.isDownstream(tb.map[v], x.node)), cc = dn ? C.occluded : nw ? C.narrowed : C.artery;
        tb.col[3 * v] = cc[0]; tb.col[3 * v + 1] = cc[1]; tb.col[3 * v + 2] = cc[2];
      }
      tb.geo.attributes.color.needsUpdate = true;
    }
    g3.clots.clear();
    const deepMark = (m, x) => { if (SEE_THROUGH.includes(M.coronary.nodes[x.node].branch)) { m.material.depthTest = false; m.material.transparent = true; m.material.opacity = 0.85; m.renderOrder = 10; m.userData.seeThrough = true; } };
    for (const x of occl) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(2.8, 14, 10), new THREE.MeshPhongMaterial({ color: 0xffd84a, emissive: 0x6a5200 }));
      m.position.copy(g3.corPos[x.node]); m.userData.insult = x.id; deepMark(m, x); g3.clots.add(m);
    }
    for (const x of narrow) {                                     // a narrowing: a smaller orange plaque marker
      const m = new THREE.Mesh(new THREE.SphereGeometry(2.1, 14, 10), new THREE.MeshPhongMaterial({ color: 0xff8a2a, emissive: 0x5a2a00 }));
      m.position.copy(g3.corPos[x.node]); m.userData.insult = x.id; deepMark(m, x); g3.clots.add(m);
    }
  }

  // Four-chamber cut: plane through the LV apex and both AV-valve centres;
  // the anterior half is removed and the cut face filled with tissue voxels.
  function buildCutPlane() {
    const lm = A.landmarks, mv = lm.MV.c, tv = lm.TV.c;
    let apex = [0, 0, 0], n = 0;
    for (let c = 0; c < A.n; c++) if (A.label[c] === 1 && A.zuvc[c] >= 0 && A.zuvc[c] < 0.04 && A.epi[c]) { apex[0] += A.pos[3 * c]; apex[1] += A.pos[3 * c + 1]; apex[2] += A.pos[3 * c + 2]; n++; }
    apex = apex.map((v) => v / n);
    const a = new THREE.Vector3(mv[0] - apex[0], mv[1] - apex[1], mv[2] - apex[2]);
    const b = new THREE.Vector3(tv[0] - mv[0], tv[1] - mv[1], tv[2] - mv[2]);
    const nrm = new THREE.Vector3().crossVectors(a, b).normalize();
    if (nrm.z < 0) nrm.negate();                               // point anterior
    const p0 = new THREE.Vector3((mv[0] + tv[0]) / 2, (mv[1] + tv[1]) / 2, (mv[2] + tv[2]) / 2);
    g3.cutN = nrm; g3.cutP = p0;
    g3.plane = new THREE.Plane();
    // short-axis cut: perpendicular to the LV long axis at mid-ventricular
    // (papillary) level, apical half removed, viewed from the apex
    const lax = new THREE.Vector3(apex[0] - mv[0], apex[1] - mv[1], apex[2] - mv[2]);
    const saN = lax.clone().normalize();                        // points toward the removed (apical) side
    const saP = new THREE.Vector3(mv[0], mv[1], mv[2]).addScaledVector(lax, 0.55);
    // cut presets (heart frame): plane normal points toward the viewer (removed side)
    const lvc = [0, 0, 0]; let nl = 0;
    for (let c = 0; c < A.n; c++) if (A.label[c] === 1) { lvc[0] += A.pos[3 * c]; lvc[1] += A.pos[3 * c + 1]; lvc[2] += A.pos[3 * c + 2]; nl++; }
    g3.lvCenter = new THREE.Vector3(lvc[0] / nl, lvc[1] / nl, lvc[2] / nl);
    g3.lax = lax.clone().normalize();
    g3.cutPresets = {
      anterior: { n: nrm, p: p0, up: [0, 1, 0], leadIUp: true, dist: 395 },   // (rolled so lead I is horizontal, for teaching)
      chest: { world: [0, 0, 1], p: g3.lvCenter, up: [0, 1, 0], dist: 395 },          // true anterior: from the front of the chest, head up (frontal plane faces the viewer)
      lateral: { world: [1, 0.05, 0.1], p: g3.lvCenter, up: [0, 1, 0], dist: 375 },   // from the patient's left
      short: { n: saN, p: saP, up: [0, 0, 1], dist: 330 },
      // the LAD face-on (the tutorial's "tap the LAD", the author 2026-11-27): from the front of the chest the LAD runs down the
      // heart's left border, at a glancing angle; turned 50° toward the patient's left and 10° from above it runs down the
      // middle (97% of it can be tapped, 68% from the front)
      lad: { world: [0.75, 0.17, 0.63], up: [0, 1, 0], dist: 395 },
    };
    // Cut face by stencil capping. Every surface (which together bound the
    // heart wall as one closed solid) is drawn into the stencil buffer only:
    // back faces +1, front faces −1, both clipped by the cut plane. Where the
    // plane lies inside the wall the count is non-zero, so the cap below is
    // drawn exactly inside the smooth contour of the sliced mesh.
    const sg = g3.stencil = new THREE.Group(); g3.inner.add(sg);
    const sMat = (side, op) => new THREE.MeshBasicMaterial({
      side, colorWrite: false, depthWrite: false, depthTest: false, clippingPlanes: [g3.plane],
      stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op,
    });
    const back = sMat(THREE.BackSide, THREE.IncrementWrapStencilOp), front = sMat(THREE.FrontSide, THREE.DecrementWrapStencilOp);
    for (const geo of g3.allGeos) {
      const mb = new THREE.Mesh(geo, back), mf = new THREE.Mesh(geo, front);
      mb.renderOrder = mf.renderOrder = 1; sg.add(mb, mf);
    }
    buildGridMap();
    g3.slab = buildCap();
    const stat = {}; for (const [k, hex] of Object.entries(STATIC)) { const cc = new THREE.Color(hex); stat[k] = [cc.r, cc.g, cc.b]; }
    g3.slab.stat = stat;
  }

  // What the cut face shows at every grid cell: the excitable voxel there, a
  // static structure (−label), or for empty cells next to tissue the nearest
  // excitable voxel (the smooth surface reaches a little beyond the voxels).
  // Precomputed once so a moved cut plane can be re-capped in a few ms.
  function buildGridMap() {
    const [nx, ny, nz] = A.dims, gm = new Int32Array(nx * ny * nz).fill(-1);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      const c = A.at(i, j, k), g = (i * ny + j) * nz + k;
      if (c >= 0) { gm[g] = M.kind[c] ? c : -A.label[c]; continue; }
      let best = -1, bd = 99;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) {
        const w = A.at(i + a, j + b, k + e); if (w < 0 || !M.kind[w]) continue;
        const d = a * a + b * b + e * e; if (d < bd) { bd = d; best = w; }
      }
      gm[g] = best;
    }
    g3.gridMap = gm;
  }

  // The cap: a fine grid lying on the current cut plane, vertex-coloured from
  // the tissue underneath, drawn only where the stencil says the plane lies
  // inside the heart wall. The grid is re-laid whenever the plane moves.
  const CAP_R = 120, CAP_STEP = 1.25, CAP_N = Math.ceil(2 * CAP_R / CAP_STEP) + 1;
  function buildCap() {
    const nV = CAP_N * CAP_N, pos = new Float32Array(nV * 3), map = new Int32Array(nV).fill(-1), idx = [];
    for (let i = 1; i < CAP_N; i++) for (let j = 1; j < CAP_N; j++) {
      const a0 = (i - 1) * CAP_N + j - 1, a1 = i * CAP_N + j - 1, a2 = i * CAP_N + j, a3 = (i - 1) * CAP_N + j;
      idx.push(a0, a1, a2, a0, a2, a3);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const ccol = new Float32Array(nV * 3);
    cg.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
    cg.setIndex(idx);
    const cap = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc,
      stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp,
    }));
    cap.renderOrder = 2;
    cap.onAfterRender = (r) => r.clearStencil();
    g3.inner.add(cap); cap.visible = false;
    return { im: cap, map, col: ccol, geo: cg };
  }

  // lay the cap grid on a plane given in the heart frame (n toward the removed side)
  function layCap(nL, pL) {
    const cap = g3.slab, pos = cap.geo.attributes.position.array, map = cap.map, gm = g3.gridMap;
    const ref = Math.abs(nL.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(nL, ref).normalize(), v = new THREE.Vector3().crossVectors(u, nL).normalize();
    // centre the grid on the heart centre's projection onto the plane
    const hc = new THREE.Vector3(...M.center), c0 = hc.clone().addScaledVector(nL, pL.clone().sub(hc).dot(nL)).addScaledVector(nL, -0.05);
    const [nx, ny, nz] = A.dims, o = A.origin, h = A.h;
    for (let i = 0; i < CAP_N; i++) for (let j = 0; j < CAP_N; j++) {
      const a = -CAP_R + i * CAP_STEP, b = -CAP_R + j * CAP_STEP, q = i * CAP_N + j;
      const x = c0.x + u.x * a + v.x * b, y = c0.y + u.y * a + v.y * b, z = c0.z + u.z * a + v.z * b;
      pos[3 * q] = x; pos[3 * q + 1] = y; pos[3 * q + 2] = z;
      const gi = Math.floor((x - o[0]) / h), gj = Math.floor((y - o[1]) / h), gk = Math.floor((z - o[2]) / h);
      map[q] = gi < 0 || gj < 0 || gk < 0 || gi >= nx || gj >= ny || gk >= nz ? -1 : gm[(gi * ny + gj) * nz + gk];
    }
    cap.geo.attributes.position.needsUpdate = true;
    cap.geo.computeBoundingSphere();
  }

  // The cut plane always faces the viewer: its normal is the camera's viewing
  // direction and the depth slider slides it along that axis.
  function applyCutPlane() {
    g3.planeDirty = false;
    const cam = g3.camera, tgt = g3.controls.target;
    const dir = cam.position.clone().sub(tgt).normalize();
    const pW = tgt.clone().addScaledVector(dir, ui.cutDepth);
    g3.plane.setFromNormalAndCoplanarPoint(dir.clone().negate(), pW);
    g3.scene.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g3.inner.matrixWorld).invert();
    const pL = pW.clone().applyMatrix4(inv), nL = dir.clone().transformDirection(inv);
    layCap(nL, pL);
    placeCutLabels(nL, pL, cam.position.clone().applyMatrix4(inv));
  }

  const LEADS_DIST = 480;   // camera distance with the lead vectors shown (they reach past the heart)
  function rollView() { if (g3.viewRoll) { g3.camera.rotateZ(g3.viewRoll); g3.camera.updateMatrixWorld(); } }
  function cutPreset(name) {
    markCam('');
    const pr = g3.cutPresets[name], cam = g3.camera, ctl = g3.controls;
    g3.world.position.set(0, 0, 0); g3.world.quaternion.identity();   // (a preset undoes any twist and pan)
    g3.scene.updateMatrixWorld(true);
    const mw = g3.inner.matrixWorld;
    const dir = pr.world ? new THREE.Vector3(...pr.world).normalize() : pr.n.clone().transformDirection(mw);
    ctl.target.set(0, 0, 0);
    cam.position.copy(dir).multiplyScalar(ui.leads ? LEADS_DIST : pr.dist);
    // the screen's "up" for this preset: lead I level (the four-chamber view, for teaching) or the preset's own direction
    const f = dir.clone().negate();
    let up;
    if (pr.leadIUp) {
      // roll about the view axis so lead I (the patient's right→left line, world +x) runs level across the screen
      const l = new THREE.Vector3(1, 0, 0).addScaledVector(f, -f.x).normalize();
      up = new THREE.Vector3().crossVectors(l, f).normalize(); if (up.y < 0) up.negate();
    } else up = new THREE.Vector3(...pr.up);
    // the camera stays upright; the preset's roll is given to the heart (the world group turns about the view axis), and
    // drags then turn the heart about the screen's own axes (initTrackball)
    up.addScaledVector(f, -up.dot(f)).normalize();
    const y = new THREE.Vector3(0, 1, 0).addScaledVector(f, -f.y).normalize();
    if (up.lengthSq() > 0.5 && y.lengthSq() > 0.5) g3.world.quaternion.setFromAxisAngle(f, Math.atan2(f.dot(new THREE.Vector3().crossVectors(up, y)), up.dot(y)));
    g3.viewRoll = 0;
    cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); ctl.update();
    centreHeart();
    g3.planeDirty = true;
  }
  // centre the heart's outline as seen from the camera (the anatomy's centre, which the camera aims at, includes the
  // great vessels and the parts hidden behind; seen from the four-chamber direction it left the heart ~10% of the view's
  // width left of centre on a phone): the world group is panned so the outline's angular box is on the view axis
  function centreHeart() {
    const cam = g3.camera; if (!g3.tissueMeshes || !g3.tissueMeshes.length) return;
    g3.scene.updateMatrixWorld(true); cam.updateMatrixWorld();
    const m = new THREE.Matrix4().multiplyMatrices(cam.matrixWorldInverse, g3.inner.matrixWorld), v = new THREE.Vector3();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const t of g3.tissueMeshes) {
      if (t.mesh && !t.mesh.visible) continue;   // (the atria lifted off: the valve view)
      const p = t.geo.attributes.position;
      for (let i = 0; i < p.count; i += 7) {
        v.fromBufferAttribute(p, i).applyMatrix4(m); if (v.z > -1) continue;
        const x = v.x / -v.z, y = v.y / -v.z;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (!isFinite(x0)) return;
    const d = cam.position.length(), right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    g3.world.position.addScaledVector(right, -d * (x0 + x1) / 2).addScaledVector(up, -d * (y0 + y1) / 2);
    g3.world.updateMatrixWorld(true);
    return { w: x1 - x0, h: y1 - y0 };
  }

  // ---------------------------------------------------------------------------
  // Overlays: anatomical labels and ECG lead vectors
  // ---------------------------------------------------------------------------
  function buildOverlays() {
    const layer = $('labels');
    const Cv = M.center, V3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);
    const farthest = (f, d) => {
      let best = -1, bs = -Infinity; const l = Math.hypot(...d);
      for (let c = 0; c < A.n; c++) { if (!f(c)) continue; const sc = ((A.pos[3 * c] - Cv[0]) * d[0] + (A.pos[3 * c + 1] - Cv[1]) * d[1] + (A.pos[3 * c + 2] - Cv[2]) * d[2]) / l; if (sc > bs) { bs = sc; best = c; } }
      return A.p(best);
    };
    const lab = (L) => (c) => A.label[c] === L;
    const epiOf = (L) => (c) => A.label[c] === L && A.epi[c];
    const mid = (ids, f = 0.5) => csPos(ids[Math.floor((ids.length - 1) * f)]);
    g3.labels = [];
    const add = (text, p, view, kind = 'anat', nrm = null, cosMin = 0) => {
      const el = document.createElement('div'); el.className = `tag ${kind}`; el.textContent = text; layer.appendChild(el);
      const pos = V3(p);
      g3.labels.push({ el, pos, view, nrm: nrm || pos.clone().sub(V3(Cv)).normalize(), space: 'heart', cosMin });
    };
    // external view: surface anchors, hidden when they face away from the camera
    add('Right atrium', farthest(epiOf(4), [-1, 0.2, 0.3]), 'external');
    add('Left atrium', farthest(epiOf(3), [0.2, 0.3, -1]), 'external');
    add('Right ventricle', farthest(epiOf(2), [-0.3, -0.3, 1]), 'external');
    add('Left ventricle', farthest(epiOf(1), [1, -0.2, -0.2]), 'external');
    add('Apex', farthest(epiOf(1), [0.5, -0.64, 0.58]), 'external');
    add('Aorta', farthest(lab(5), [0, 1, 0]), 'external');
    add('Pulmonary trunk', farthest(lab(6), [0.2, 0.7, 0.7]), 'external');
    add('SVC', A.landmarks.SVC.c, 'external');
    add('IVC', A.landmarks.IVC.c, 'external');
    add('SA node', [M.x[M.sanCell], M.y[M.sanCell], M.z[M.sanCell]], 'both', 'cs');
    // coronary arteries (external view): a point along each named branch, lifted off the surface
    for (const [b, text, f] of [['LM', 'Left main', 0.5], ['LAD', 'LAD', 0.45], ['D1', 'Diagonal', 0.6], ['LCx', 'Circumflex', 0.5], ['OM1', 'OM1', 0.6], ['OM2', 'OM2', 0.6], ['RCA', 'RCA', 0.4], ['AM', 'Acute marginal', 0.7], ['PDA', 'PDA', 0.5]]) {
      const ids = M.coronary.branches[b]; if (!ids || !ids.length) continue;
      const id = ids[Math.floor((ids.length - 1) * f)], am = b === 'AM' && g3.corPos ? g3.corPos[id] : null, n = am || M.coronary.nodes[id];
      const near = am ? nearestTissue(am.x, am.y, am.z, 3) : -1, o = outwardOf(near >= 0 ? near : M.coronary.nodes[id].vox);   // (the acute marginal: where it is drawn)
      // the left main runs behind the pulmonary trunk to the left atrial appendage: it is seen from the
      // left (lateral view), so its label shows only within ~60° of a left, slightly superior view
      const R = M.rot, t = [1, 0.4, 0.15], lm = b === 'LM';
      const nrm = lm ? V3([0, 1, 2].map((j) => R[j] * t[0] + R[3 + j] * t[1] + R[6 + j] * t[2])).normalize() : V3(o);
      add(text, [n.x + o[0] * 3, n.y + o[1] * 3, n.z + o[2] * 3], 'external', 'cor', nrm, lm ? 0.5 : 0);
    }
    // cut views: chamber/wall names are placed on the current plane by placeCutLabels()
    for (const key of ['RA', 'LA', 'RV', 'LV', 'Septum', 'Anterior wall', 'Lateral wall', 'Inferior wall', 'Mitral valve', 'Tricuspid valve']) {
      const el = document.createElement('div'); el.className = `tag ${key.length <= 2 ? 'chamber' : 'anat'}`; el.textContent = key; layer.appendChild(el);
      g3.labels.push({ el, pos: new THREE.Vector3(), view: 'cut-dyn', key, off: true, space: 'heart' });
    }
    // cavity cells per ventricle (for chamber-centre labels), collected once
    g3.cavCells = { 1: [], 2: [] };
    { const [nx, ny, nz] = A.dims;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const cid = A.cavityComp[(i * ny + j) * nz + k], L = cid > 0 ? A.cavityLabel[cid] : 0;
        if (L === 1 || L === 2) g3.cavCells[L].push(A.origin[0] + (i + 0.5) * A.h, A.origin[1] + (j + 0.5) * A.h, A.origin[2] + (k + 0.5) * A.h);
      } }
    const S_ = M.csSegments;
    add('AV node', mid(S_.AVN), 'cutaway', 'cs');
    add('His bundle', mid(S_.HIS, 0.7), 'cutaway', 'cs');
    add('Left bundle', mid(S_.LBB), 'cutaway', 'cs');
    add('Left anterior fascicle', mid(S_.LAF, 0.75), 'cutaway', 'cs');
    add('Left posterior fascicle', mid(S_.LPF, 0.75), 'cutaway', 'cs');
    add('Right bundle', mid(S_.RBB, 0.45), 'cutaway', 'cs');
    add('Moderator band', mid(S_.RBB, 0.85), 'cutaway', 'cs');

    // Lead vectors in the torso frame, from the heart centre. Two sets:
    //  textbook — Einthoven's hexaxial frontal-plane axes and the standard
    //    horizontal-plane fan of the chest leads (the teaching reference);
    //  measured — the directions this model's ECG uses (limb leads: torso
    //    lead field blended with Einthoven, as in the engine; chest leads:
    //    electrode directions blended toward Dower's lead vectors).
    const grp = g3.leads = new THREE.Group(); grp.visible = false; g3.world.add(grp);
    const sets = g3.leadSets = { book: new THREE.Group(), meas: new THREE.Group() };
    grp.add(sets.book, sets.meas);
    const hc = M.heartCenterTorso;
    const arrowMat = (hex) => new THREE.MeshBasicMaterial({ color: hex, depthTest: false, transparent: true, opacity: 0.95 });
    // (the course: solid arrows, a cylinder and a cone, that can be drawn thicker; ArrowHelper's line is one pixel wide)
    const solidArrow = (dir, len, hex, head, r, lit) => {
      const g = new THREE.Group();
      const mat = lit ? new THREE.MeshPhongMaterial({ color: hex, emissive: 0x2a2a2a, specular: 0x666666, shininess: 50, depthTest: false, transparent: true, opacity: 0.97 }) : arrowMat(hex);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16), mat), cone = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 24), mat);
      g.add(shaft, cone); g.line = shaft; g.cone = cone; g.thick = 1;
      for (const m of [g, shaft, cone]) m.renderOrder = lit ? 12 : 10;
      g.setDirection = (d) => { g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()); };
      g.setLength = (L, hl = g.hl, hw = g.hw) => {
        const k = g.thick; hl = Math.min(hl, L * 0.6); g.len = L; g.hl = hl; g.hw = hw;
        shaft.scale.set(r * k, Math.max(0.01, L - hl), r * k); shaft.position.y = (L - hl) / 2;
        cone.scale.set(hw * 0.5 * k, hl, hw * 0.5 * k); cone.position.y = L - hl / 2;
      };
      g.setDirection(dir); g.setLength(len, head, head * 0.75); g.baseLen = len;
      return g;
    };
    const arrow = (into, dir, len, hex, head = 7) => {
      if (LEARN) { const a = solidArrow(dir, len, hex, head, 0.8); into.add(a); return a; }
      const a = new THREE.ArrowHelper(dir.clone().normalize(), new THREE.Vector3(), len, hex, head, head * 0.55);
      a.line.material.depthTest = false; a.line.material.transparent = true; a.cone.material.depthTest = false;
      a.renderOrder = 10; a.line.renderOrder = 10; a.cone.renderOrder = 10;
      into.add(a); return a;
    };
    const leadTag = (text, p, kind, set = null) => {
      const el = document.createElement('div'); el.className = `tag ${kind}`; el.textContent = text; layer.appendChild(el);
      g3.labels.push({ el, pos: p, view: 'leads', space: 'scene', set, lead: text });
      return g3.labels[g3.labels.length - 1];
    };
    const limbFan = (set, LIMB, Rl = 72) => {
      const Lmax = Math.max(...LIMB.map((x) => x[1].length()));
      for (const [name, vec] of LIMB) {
        const len0 = vec.length(), d = vec.clone().normalize(), Rk = Rl * (0.55 + 0.45 * len0 / Lmax);
        const neg = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), d.clone().multiplyScalar(-Rk)]),
          new THREE.LineDashedMaterial({ color: 0xf0b429, dashSize: 4, gapSize: 3, depthTest: false, transparent: true, opacity: 0.45 }));
        neg.computeLineDistances(); neg.renderOrder = 10; sets[set].add(neg); neg.userData.lead = name; neg.userData.neg = true;
        arrow(sets[set], d, Rk, 0xf0b429).userData.lead = name;
        const at = d.clone().multiplyScalar(Rk + 9); if (set === 'book' && name === 'I') at.y += 9;   // clear of V6, which lies on the same line seen from the front
        leadTag(name, at, 'lead limb', set);
      }
    };
    const chestFan = (set, dirs, lens) => {
      ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].forEach((k, i) => {
        const q = dirs[i].clone().normalize().multiplyScalar(lens[i]);
        arrow(sets[set], q, q.length() - 3, 0x38c6e8, 6).userData.lead = k;
        const dot = new THREE.Mesh(new THREE.SphereGeometry(3.2, 14, 10), arrowMat(0x38c6e8)); dot.position.copy(q); dot.renderOrder = 11; sets[set].add(dot); dot.userData.lead = k;
        const tagAt = q.clone().multiplyScalar(1.07); if (set === 'book' && i >= 3) tagAt.y -= 9;   // (V4–V6 lie near lead I's line seen from the front: keep their labels off it)
        leadTag(k, tagAt, 'lead chest', set);
      });
    };
    const fromDeg = (deg) => { const a = deg * Math.PI / 180; return new THREE.Vector3(Math.cos(a), -Math.sin(a), 0); };   // frontal plane, + = inferior
    const hexaxial = (I, II) => { const III = II.clone().sub(I);
      return [['I', I], ['II', II], ['III', III], ['aVR', I.clone().add(II).multiplyScalar(-0.5)], ['aVL', I.clone().sub(III).multiplyScalar(0.5)], ['aVF', II.clone().add(III).multiplyScalar(0.5)]]; };
    // textbook: hexaxial (equal lengths) and V1 120°, V2 90°, V3 75°, V4 60°, V5 30°, V6 0° (from the patient's left toward anterior)
    limbFan('book', [['I', 0], ['II', 60], ['III', 120], ['aVR', -150], ['aVL', -30], ['aVF', 90]].map(([n, d]) => [n, fromDeg(d)]), 64);
    // (each tilted to its electrode's height: V1/V2 in the 4th intercostal space above V4–V6 in the 5th, V3 between)
    chestFan('book', [120, 90, 75, 60, 30, 0].map((d, i) => {
      const e = M.electrodes[['V1', 'V2', 'V3', 'V4', 'V5', 'V6'][i]], el = Math.atan2(e[1] - hc[1], Math.hypot(e[0] - hc[0], e[2] - hc[2])), a = d * Math.PI / 180;
      return new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
    }), [70, 70, 70, 70, 70, 70]);
    // measured: the limb vectors the ECG computation uses (engine blend of the torso field and Einthoven)
    const lv = M.limbLeadVectors, V3v = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    if (lv) {
      const P = M.P, b = P.torsoBlend, lr = P.limbRotation * Math.PI / 180, tv = M.limbTorsoVec;
      // Einthoven part of the blend acts on the heart vector turned by limbRotation: its lead vectors are the turned-back axes
      const ein = (deg) => { const v = fromDeg(deg); return new THREE.Vector3(Math.cos(lr) * v.x - Math.sin(lr) * v.y, Math.sin(lr) * v.x + Math.cos(lr) * v.y, 0); };
      const I = V3v(tv.I).multiplyScalar(b).add(ein(0).multiplyScalar(1 - b));
      const II = V3v(tv.II).multiplyScalar(b * P.torsoIIGain).add(ein(60).multiplyScalar(1 - b));
      limbFan('meas', hexaxial(I, II));
    } else limbFan('meas', hexaxial(fromDeg(0), fromDeg(60)));
    chestFan('meas', M.leadDir.map((u) => V3v(u)), ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((k) => { const e = M.electrodes[k]; return 0.65 * Math.hypot(e[0] - hc[0], e[1] - hc[1], e[2] - hc[2]); }));   // (scaled: the full electrode distance needs the heart zoomed far out)
    if (LEARN) { g3.heartVec = solidArrow(new THREE.Vector3(1, 0, 0), 40, 0xffffff, 18, 2.6, true); grp.add(g3.heartVec); }
    else g3.heartVec = arrow(grp, new THREE.Vector3(1, 0, 0), 10, 0xffffff, 9);
    g3.heartVecTag = leadTag('Heart vector', new THREE.Vector3(), 'lead hv');
  }

  // put chamber and wall names at the centre of each region's cross-section
  // on the current cut plane; LV wall names only for short-axis-like cuts
  function placeCutLabels(nL, pL, camL) {
    const d = (x, y, z) => (x - pL.x) * nL.x + (y - pL.y) * nL.y + (z - pL.z) * nL.z;
    const acc = {}, put = (k, x, y, z) => { const a = acc[k] || (acc[k] = [0, 0, 0, 0]); a[0] += x; a[1] += y; a[2] += z; a[3]++; };
    const shortish = Math.abs(nL.dot(g3.lax)) > 0.7;
    for (let c = 0; c < A.n; c++) {
      const x = A.pos[3 * c], y = A.pos[3 * c + 1], z = A.pos[3 * c + 2];
      if (Math.abs(d(x, y, z)) > 3) continue;
      const L = A.label[c];
      if (L === 3) put('LA', x, y, z); else if (L === 4) put('RA', x, y, z);
      else if (L === 1) {
        const ph = A.phi[c];
        if (shortish) {
          if (ph > 0.7 && ph < 2.2) put('Anterior wall', x, y, z);
          else if (Math.abs(ph) >= 2.4) put('Lateral wall', x, y, z);
          else if (ph < -0.7 && ph > -2.2) put('Inferior wall', x, y, z);
        }
      }
    }
    for (const L of [1, 2]) { const a = g3.cavCells[L]; for (let q = 0; q < a.length; q += 3) if (Math.abs(d(a[q], a[q + 1], a[q + 2])) < 3) put(L === 1 ? 'LV' : 'RV', a[q], a[q + 1], a[q + 2]); }
    { // septum: walk from the RV cavity's centre to the LV cavity's (both in the cut) and label the middle of the wall crossed
      const rv = acc.RV, lv = acc.LV, [gx, gy, gz] = A.dims, o = A.origin, h = A.h;
      const wall = (x, y, z) => { const i = Math.floor((x - o[0]) / h), j = Math.floor((y - o[1]) / h), k = Math.floor((z - o[2]) / h);
        if (i < 0 || j < 0 || k < 0 || i >= gx || j >= gy || k >= gz) return false; const c = A.grid[(i * gy + j) * gz + k]; return c >= 0 && A.label[c] === 1; };
      const cav = (x, y, z, L) => { const i = Math.floor((x - o[0]) / h), j = Math.floor((y - o[1]) / h), k = Math.floor((z - o[2]) / h);
        if (i < 0 || j < 0 || k < 0 || i >= gx || j >= gy || k >= gz) return false; const id = A.cavityComp[(i * gy + j) * gz + k]; return id > 0 && A.cavityLabel[id] === L; };
      if (rv && lv && rv[3] >= 25 && lv[3] >= 25) {
        // parallel crossings at steps along the long axis (kept to the cut plane); the middle of those that run RV cavity →
        // one wall → LV cavity is mid-septum
        const ax = g3.lax.clone().addScaledVector(nL, -g3.lax.dot(nL)).normalize(), hits = [];
        for (let off = -40; off <= 50; off += 3) {
          const a = [0, 1, 2].map((q) => rv[q] / rv[3] + ax.getComponent(q) * off), b = [0, 1, 2].map((q) => lv[q] / lv[3] + ax.getComponent(q) * off);
          let t0 = -1, t1 = -1, inR = false, ok = false;
          for (let s = 0; s <= 200; s++) { const t = s / 200, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t;
            if (t0 < 0) { if (cav(x, y, z, 2)) inR = true; else if (inR && wall(x, y, z)) t0 = t1 = t; }
            else if (wall(x, y, z)) t1 = t; else { ok = cav(x, y, z, 1); break; } }
          if (ok) { const t = (t0 + t1) / 2; hits.push([0, 1, 2].map((q) => a[q] + (b[q] - a[q]) * t)); }
        }
        if (hits.length) acc.Septum = hits[hits.length >> 1].map((v) => v * 25).concat(25);   // (as a sum of 25, like the others)
      }
    }
    const valve = { 'Mitral valve': A.landmarks.MV.c, 'Tricuspid valve': A.landmarks.TV.c };
    for (const l of g3.labels) {
      if (l.view !== 'cut-dyn') continue;
      if (valve[l.key]) {
        const v = valve[l.key], dd = d(v[0], v[1], v[2]);
        l.off = Math.abs(dd) > 12;
        if (!l.off) l.pos.set(v[0], v[1], v[2]).addScaledVector(nL, -dd);
        continue;
      }
      const a = acc[l.key];
      l.off = !a || a[3] < 25;
      if (!l.off) l.pos.set(a[0] / a[3], a[1] / a[3], a[2] / a[3]);
    }
    // conduction-system labels: hidden when their structure is behind remaining wall
    // (march through the voxel grid toward the camera, ignoring the removed half)
    const [gx, gy, gz] = A.dims, o = A.origin, h = A.h;
    const solid = (x, y, z) => {
      const i = Math.floor((x - o[0]) / h), j = Math.floor((y - o[1]) / h), k = Math.floor((z - o[2]) / h);
      if (i < 0 || j < 0 || k < 0 || i >= gx || j >= gy || k >= gz) return false;
      const c = A.grid[(i * gy + j) * gz + k]; return c >= 0 && A.label[c] <= 6;
    };
    for (const l of g3.labels) {
      if (l.view !== 'cutaway' && l.view !== 'both') continue;
      const dir = camL.clone().sub(l.pos).normalize();
      let blocked = false;
      for (let t = 4; t < 160; t += 1.5) {
        const x = l.pos.x + dir.x * t, y = l.pos.y + dir.y * t, z = l.pos.z + dir.z * t;
        if (d(x, y, z) > 0) break;                       // reached the removed half: nothing in front
        if (solid(x, y, z)) { blocked = true; break; }
      }
      l.off = blocked;
    }
  }

  function updateOverlays() {
    const showLabels = ui.labels, showLeads = ui.leads;
    g3.leads.visible = showLeads;
    g3.leadSets.book.visible = ui.leadSet !== 'meas'; g3.leadSets.meas.visible = ui.leadSet === 'meas';
    if (showLeads) {
      const D0 = S.dipole || [0, 0, 0], D = g3.heartVecFrontal ? [D0[0], D0[1], 0] : D0, mag = Math.hypot(D[0], D[1], D[2]);   // lessons: as the limb leads see it (frontal plane)
      const on = mag > 0.04 && !g3.heartVecOff;
      g3.heartVec.visible = on; g3.heartVecTag.hidden = !on;
      if (on) {
        g3.heartVec.setDirection(new THREE.Vector3(D[0] / mag, D[1] / mag, D[2] / mag));
        if (LEARN) {   // (the course: a solid arrow, long enough to see when small; its name only where it does not cover it)
          const L = Math.min(88, 30 + mag * 55); g3.heartVec.setLength(L, 16, 14);
          g3.heartVecTag.pos.set(D[0] / mag, D[1] / mag, D[2] / mag).multiplyScalar(L + 26); g3.heartVecTag.hidden = L < 60;
        } else {
          const L = Math.min(150, 12 + mag * 75); g3.heartVec.setLength(L, 9, 5);
          g3.heartVecTag.pos.set(D[0] / mag, D[1] / mag, D[2] / mag).multiplyScalar(L + 10);
        }
      }
    }
    if (!showLabels && !showLeads) { for (const l of g3.labels) l.el.hidden = true; return; }
    const cam = g3.camera, el = $('pane3d'), w = el.clientWidth, h = el.clientHeight;
    const mw = g3.inner.matrixWorld, nmat = new THREE.Matrix3().getNormalMatrix(mw);
    const tmp = new THREE.Vector3(), nw = new THREE.Vector3(), toCam = new THREE.Vector3();
    const cut = ui.view === 'cutaway';
    for (const l of g3.labels) {
      let vis;
      if (l.view === 'leads') vis = showLeads && !(l.hidden) && (!l.set || l.set === (ui.leadSet === 'meas' ? 'meas' : 'book')) && !(l.lead && g3.leadShow && !g3.leadShow.has(l.lead));
      else if (l.view === 'cut-dyn') vis = showLabels && ui.view === 'cutaway' && !l.off;
      else if (l.view === 'cutaway') vis = showLabels && ui.view === 'cutaway' && !l.off;
      else if (l.view === 'both' && ui.view === 'cutaway') vis = showLabels && !l.off;
      else vis = showLabels && (l.view === 'both' || l.view === ui.view);
      if (l === g3.heartVecTag) vis = showLeads && !g3.heartVecTag.hidden;
      if (vis) {
        if (l.space === 'heart') tmp.copy(l.pos).applyMatrix4(mw); else tmp.copy(l.pos).applyMatrix4(g3.world.matrixWorld);
        if (l.view === 'external' || (l.view === 'both' && !cut)) {
          nw.copy(l.nrm).applyMatrix3(nmat).normalize(); toCam.copy(cam.position).sub(tmp);
          if (nw.dot(toCam) < (l.cosMin ? l.cosMin * toCam.length() : 0)) vis = false;   // anchor faces away from the viewer (or outside its viewing cone)
        }
        if (vis) {
          tmp.project(cam);
          if (tmp.z > 1) vis = false;
          else { l.sx = (tmp.x + 1) / 2 * w; l.sy = (1 - tmp.y) / 2 * h; if (l === g3.heartVecTag && LEARN && (l.sx < 50 || l.sx > w - 50)) vis = false; }
        }
      }
      l.el.hidden = !vis;
      l.vis = vis;
    }
    // simple de-overlap: place labels in order, nudging each clear of those already placed
    const placed = [];
    for (const l of g3.labels) {
      if (!l.vis) continue;
      if (!l.w) { l.w = l.el.offsetWidth; l.hh = l.el.offsetHeight; }
      let y = l.sy;
      const hit = (yy) => placed.some((q) => l.sx < q.x + q.w && l.sx + l.w > q.x && yy - 9 < q.y - 9 + q.h + 2 && yy - 9 + l.hh + 2 > q.y - 9);
      for (let k = 1; k <= 6 && hit(y); k++) y = l.sy + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (l.hh + 3);
      placed.push({ x: l.sx, y, w: l.w, h: l.hh });
      l.el.style.transform = `translate(${l.sx.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }

  // 'external' when nothing is cut away, 'cutaway' otherwise (set by the Cut away slider)
  function setView(v) {
    ui.view = v;
    const cut = v === 'cutaway';
    g3.slab.im.visible = cut;
    // clip tissue and arteries; the conduction system stays whole so it can be seen (and clicked)
    for (const m of g3.clipMats) { m.clippingPlanes = cut ? [g3.plane] : null; m.needsUpdate = true; }
    g3.cs.visible = cut; g3.stencil.visible = cut; corVisible();
    updateActionNote(); hideBlockMenu();
    $('hint').textContent = cut ? 'Drag to rotate · the cut always faces you' : DRAG_HINT;
    if (cut) g3.planeDirty = true;
  }
  // the coronary arteries hide in the full cut (the author: as the conduction system hides in the outside view); hidden,
  // they take no taps
  function corVisible() { if (g3.cor) g3.cor.visible = !(ui.view === 'cutaway' && ui.cutFrac >= 100); }
  const CUT_R = 85;   // mm from the centre at which the cut plane clears the heart
  function setCut(f) {
    ui.cutFrac = f; ui.cutDepth = (1 - f / 100) * CUT_R;
    $('cutDepth').value = f; $('cutExt').setAttribute('aria-pressed', String(f === 0)); $('cutFull').setAttribute('aria-pressed', String(f === 100));
    $('mExt').setAttribute('aria-pressed', String(f === 0)); $('mCut').setAttribute('aria-pressed', String(f > 0));   // (phones: the same two pictures, no slider)
    const v = f > 0 ? 'cutaway' : 'external';
    if (v !== ui.view) setView(v);
    corVisible();
    g3.planeDirty = true;
  }
  // (phones: the angle the heart is seen from, marked in the View row until the heart is turned)
  function markCam(name) { for (const b of $('mCams').querySelectorAll('[data-cam]')) b.setAttribute('aria-pressed', String(b.dataset.cam === name)); }
  // camera presets: 4-chamber (the default, as at the start), Anterior (from the chest), Lateral, Apex (short axis)
  function cameraPreset(name) {
    cutPreset(name === 'short' ? 'short' : name === 'left' ? 'lateral' : name === 'chest' ? 'chest' : 'anterior'); markCam(name);
  }

  // colour of a cell from its action-potential phase
  // (no allocation: called for every cell every frame)
  function stateColor(c, t, out, o, restArr, ro = 0) {
    const s = t - S.tAct[c], apd = S.apd[c], w = S.repW[c] || 100;
    const r0 = restArr[ro], g0 = restArr[ro + 1], b0 = restArr[ro + 2];
    if (s < 0 || s >= apd + 0.35 * w) { out[o] = r0; out[o + 1] = g0; out[o + 2] = b0; return; }
    if (s < apd - 0.35 * w) {
      const k = Math.min(1, s / 35), F = C.front, D = C.dep;
      out[o] = F[0] + (D[0] - F[0]) * k; out[o + 1] = F[1] + (D[1] - F[1]) * k; out[o + 2] = F[2] + (D[2] - F[2]) * k;
      return;
    }
    const k = Math.max(0, (s - (apd - 0.35 * w)) / (0.7 * w)), kk = k * k, P = C.rep;
    out[o] = P[0] + (r0 - P[0]) * kk; out[o + 1] = P[1] + (g0 - P[1]) * kk; out[o + 2] = P[2] + (b0 - P[2]) * kk;
  }

  function update3D() {
    // paused (a lesson's freeze frame, a question): the colours are sent again only when the time moved, the cut moved,
    // or every 250 ms (a tint or a condition shows within that); the camera still turns every frame
    const now = performance.now();
    placeGen();
    if (ui.paused && S.t === g3.colT && !g3.planeDirty && now - (g3.colAt || 0) < 250) { g3.controls.update(); rollView(); g3.renderer.render(g3.scene, g3.camera); updateOverlays(); return; }
    g3.colT = S.t; g3.colAt = now;
    const t = S.t, vc = g3.voxCol;
    const ischemic = S.insults.length > 0 || S.atrialFibrosis, rc = g3.learnRest || g3.restCol;   // (per-cell resting colours: ischemia, atrial fibrosis; a lesson's tint)
    for (let c = 0; c < M.nVox; c++) if (M.kind[c]) {
      if (ischemic || g3.learnRest) stateColor(c, t, vc, 3 * c, rc, 3 * c); else stateColor(c, t, vc, 3 * c, C.rest);
    }
    for (const m of g3.tissueMeshes) {
      const { vmap, col } = m;
      for (let v = 0; v < vmap.length; v++) {
        const c = vmap[v];
        if (c < 0) { col[3 * v] = 0.8; col[3 * v + 1] = 0.6; col[3 * v + 2] = 0.65; continue; }
        col[3 * v] = vc[3 * c]; col[3 * v + 1] = vc[3 * c + 1]; col[3 * v + 2] = vc[3 * c + 2];
      }
      m.geo.attributes.color.needsUpdate = true;
    }
    const sc = [0, 0, 0];
    stateColor(M.sanCell, t, sc, 0, S.blocks.SAN ? blockColour('SAN') : [1, 1, 1]); g3.san.material.color.setRGB(sc[0], sc[1], sc[2]);
    if (ui.view === 'cutaway') {
      if (g3.planeDirty) applyCutPlane();
      const sl = g3.slab, cc = sl.col, mp = sl.map;
      for (let i = 0; i < mp.length; i++) {
        const c = mp[i], o = 3 * i;
        if (c >= 0) { cc[o] = vc[3 * c] * 0.88; cc[o + 1] = vc[3 * c + 1] * 0.88; cc[o + 2] = vc[3 * c + 2] * 0.88; }   // cut face slightly darker
        else { const st = sl.stat[-c] || C.rest; cc[o] = st[0] * 0.88; cc[o + 1] = st[1] * 0.88; cc[o + 2] = st[2] * 0.88; }
      }
      sl.geo.attributes.color.needsUpdate = true;
      for (const tb of g3.tubes) {
        for (let v = 0; v < tb.map.length; v++) stateColor(tb.map[v], t, tb.col, 3 * v, restColourOf(tb.map[v]));
        tb.geo.attributes.color.needsUpdate = true;
      }
    }
    g3.controls.update(); rollView();
    g3.renderer.render(g3.scene, g3.camera);
    updateOverlays();
  }

  // ---------------------------------------------------------------------------
  // Blocks and stimulation by clicking
  // ---------------------------------------------------------------------------
  const SITE_NAME = { SAN: 'SA node', AVN: 'AV node', HIS: 'His bundle', LBB: 'Left bundle branch', RBB: 'Right bundle branch', LAF: 'Left anterior fascicle', LPF: 'Left posterior fascicle', LSF: 'Septal fascicle' };
  const BLOCK_MENU = {
    SAN: [['sa-exit', '2nd-degree SA exit block (3:2)', { n: 3 }], ['sa-exit4', '2nd-degree SA exit block (4:3)', { n: 4 }], ['pause', 'Sinus pause (2.8 s)', { ms: 2800 }], ['pauses', 'recurrent sinus pauses'], ['arrest', 'Sinus arrest']],
    AVN: [['first', '1st-degree AV block'], ['wenckebach', '2nd-degree AV block, Mobitz I (Wenckebach)'], ['two-to-one', '2:1 AV block'], ['complete', '3rd-degree (complete) AV block']],
    HIS: [['mobitz2', '2nd-degree AV block, Mobitz II (4:3)', { n: 4 }], ['complete', '3rd-degree (complete) block in the His bundle']],
    LBB: [['complete', 'Left bundle branch block']], RBB: [['complete', 'Right bundle branch block'], ['delay', 'Incomplete right bundle branch block', { mul: 3 }]],   // (delay: the right bundle conducts, 3× slower: QRS ~106 ms with an rSr′ in V1)
    LAF: [['complete', 'Left anterior fascicular block']], LPF: [['complete', 'Left posterior fascicular block']],
  };
  const SEG_SITE = { [LH.SEG.AVN]: 'AVN', [LH.SEG.HIS]: 'HIS', [LH.SEG.LBB]: 'LBB', [LH.SEG.RBB]: 'RBB', [LH.SEG.LAF]: 'LAF', [LH.SEG.LPF]: 'LPF' };   // septal fibres: drawn and blocked with the LPF
  const isComplete = (b) => b && (b.type === 'complete' || b.type === 'arrest' || (b.type === 'severity' && b.s >= 0.97));
  function blockColour(site) { const b = S.blocks[site]; return isComplete(b) ? C.blocked : C.partial; }
  function restColourOf(id) { const site = SEG_SITE[M.seg[id]]; return site && S.blocks[site] ? blockColour(site) : site === 'AVN' || site === 'HIS' ? C.node : C.cs; }
  // graded AV conduction (the AV node and His–Purkinje sliders, 2026-11-19): a severity 0–1; the degree of block emerges
  // from it and the rate (engine: setBlock(site, 'severity', { s }))
  // (the author: named levels, not percentages) each level's severity, chosen so that at 72/min the AV node gives 1st degree,
  // Wenckebach, 2:1 and complete block, and the His–Purkinje occasional drops, frequent drops, high grade and complete
  const AV_LEVELS = ['Normal', 'Mild', 'Moderate', 'Severe', 'Complete'];
  const LEVEL_SEV = { AVN: [0, 0.3, 0.6, 0.8, 1], HIS: [0, 0.45, 0.7, 0.85, 1] };
  const levelOf = (site, v) => { const L = LEVEL_SEV[site]; let k = 0; for (let i = 0; i < L.length; i++) if (Math.abs(L[i] - v) < Math.abs(L[k] - v)) k = i; return k; };
  // The AV node and His sliders keep the five named settings, four steps apart, so the degree of disease can be set
  // between them: how long the PR runs in 1st-degree block, how often a beat drops (the author, 2026-12-26). The named
  // settings land on exactly the severities they always had, so shared links, Training and the course presets are
  // unchanged. AV_STEP is how many slider steps one named setting is worth.
  const AV_STEP = 5, AV_SLOTS = AV_STEP * 4;
  const sevAt = (site, slot) => { const L = LEVEL_SEV[site], i = Math.min(3, Math.floor(slot / AV_STEP)), f = (slot - i * AV_STEP) / AV_STEP; return L[i] + (L[i + 1] - L[i]) * f; };
  const slotOf = (site, v) => { let k = 0; for (let i = 0; i <= AV_SLOTS; i++) if (Math.abs(sevAt(site, i) - v) < Math.abs(sevAt(site, k) - v)) k = i; return k; };
  const OLD_SEV = { AVN: { first: 0.3, wenckebach: 0.6, 'two-to-one': 0.8, complete: 1 }, HIS: { mobitz2: 0.5, complete: 1 } };   // (named blocks from Training and old links: where the slider shows them)
  const sevOf = (site) => { const b = S.blocks[site]; return !b ? 0 : b.type === 'severity' ? b.s : (OLD_SEV[site] || {})[b.type] || 0; };
  // what the slider is producing, in the words the reading uses: the measured PR while every beat still conducts, else
  // the degree read off the trace (Wenckebach, 2:1, …). It follows the ECG, so it lags the slider by a beat or two.
  const AV_SHORT = { '1st-degree': '1st degree', '2nd-degree, Mobitz I (Wenckebach)': 'Wenckebach', '2nd-degree, Mobitz II': 'Mobitz II', '2nd-degree, 2:1': '2:1', 'high-grade': 'high grade', '3rd-degree (complete)': 'complete' };
  function avSliderText(site, k) {
    const name = AV_LEVELS[k], b = S.blocks[site];
    if (!b || b.type !== 'severity' || k === 4) return name;
    const pr = site === 'AVN' && ui.avPR ? `${name} · PR ${Math.round(ui.avPR)} ms` : name;
    if (!ui.avDegree || (S.blocks.AVN && S.blocks.HIS)) return pr;   // (with both sites blocked the reading cannot say which is doing it)
    if (ui.avDegree === '1st-degree') return site === 'AVN' ? pr : `${name} · 1st degree`;
    return `${name} · ${AV_SHORT[ui.avDegree] || ui.avDegree}`;
  }
  function syncAvSliders() {
    for (const [site, id, val] of [['AVN', 'avnSev', 'avnVal'], ['HIS', 'hisSev', 'hisVal']]) {
      const v = sevOf(site), k = levelOf(site, v); $(id).value = slotOf(site, v); $(val).textContent = avSliderText(site, k);
    }
    { const k = sanLevel(); $('sanSev').value = k; $('sanVal').textContent = AV_LEVELS[k]; }
  }
  function setSeverity(site, v) {
    if (v > 0) S.setBlock(site, 'severity', { s: v }); else S.setBlock(site, null);
    syncAvSliders();
  }
  // SA node slider (above the AV sliders, named by severity as they are; the author 2026-11-25): mild 2nd-degree SA exit
  // block 4:3, moderate 3:2, severe recurrent sinus pauses (2–3 s, at least one in every 10 s), complete sinus arrest
  const SA_LEVELS = [null, ['sa-exit', { n: 4 }], ['sa-exit', { n: 3 }], ['pauses', {}], ['arrest', {}]];
  const SA_DESC = ['', '2nd-degree SA exit block, 4:3', '2nd-degree SA exit block, 3:2', 'recurrent sinus pauses', 'sinus arrest'];
  function sanLevel() {
    const b = S.blocks.SAN; if (!b) return 0;
    return b.type === 'arrest' ? 4 : b.type === 'pauses' || b.type === 'pause' ? 3 : b.type === 'sa-exit' || b.type === 'sa-exit4' ? ((b.n || 3) >= 4 ? 1 : 2) : 0;
  }
  function setSanLevel(k) {
    const e = SA_LEVELS[k]; if (e) S.setBlock('SAN', e[0], e[1]); else S.setBlock('SAN', null);
    syncAvSliders();
  }
  // escape pacemaker rates (Rhythm tab, shown once an escape rhythm can come on): the far left of each slider is off, so
  // sinus arrest or complete block can show no escape at all; faster: accelerated junctional / idioventricular rhythm
  const ESC_DEF = { j: LH.DEFAULTS.junctionalRate, v: LH.DEFAULTS.ventEscapeRate }, ESC_OFF = { j: 18, v: 14 };
  function escRate(kind, sliderVal) { return sliderVal <= ESC_OFF[kind] ? 0 : sliderVal; }
  // repeating premature beats (engine setEctopy): 'v' a PVC or 'a' a PAC, then one after every n-th beat (0: now and then)
  // (codes: 0 now and then, 1 bigeminy, 2 trigeminy, 3 quadrigeminy, c couplets, r short runs)
  const ECT = { v0: ['PVCs', 'PVCs'], v1: ['PVC bigeminy', 'ventricular bigeminy'], v2: ['PVC trigeminy', 'ventricular trigeminy'], v3: ['PVC quadrigeminy', 'ventricular quadrigeminy'], vc: ['PVC couplets', 'ventricular couplets'], vr: ['NSVT', 'runs of non-sustained VT'], a0: ['PACs', 'PACs'], a1: ['PAC bigeminy', 'atrial bigeminy'], a2: ['PAC trigeminy', 'atrial trigeminy'], a3: ['PAC quadrigeminy', 'atrial quadrigeminy'], ac: ['PAC couplets', 'atrial couplets'], ar: ['Atrial runs', 'short runs of atrial tachycardia'] };
  const ectFits = (k, rh) => rh === 'sinus' || rh === 'ectopic' || rh === 'at' || (k[0] === 'v' && ['af', 'flutter', 'mat'].includes(rh));
  function applyEctopy() {
    const k = ui.ect, c = k && k[1], v = k && k[0] === 'v';
    S.setEctopy(k ? { chamber: k[0], every: /^\d$/.test(c) ? +c : 0, burst: c === 'c' ? 2 : c === 'r' ? (v ? 4 : 5) : 1, cyc: v ? 360 : 390 } : null);
  }
  function setEct(k) { ui.ect = k || null; applyEctopy(); markChange(); }
  // atrial flutter: the AV node lets through a fixed share of the flutter waves, or a share that changes beat by beat
  // (variable block: an irregular response; the regular sawtooth still tells it from AF)
  function setFlutterVar(on) {
    ui.fVar = on ? [2, 3, 4] : null;
    S.setVentricularResponse(ui.vRate || S.vResponse || (on ? 100 : null), { variable: ui.fVar });   // (variable block needs a conduction ratio to vary: a mean of 3:1 unless a rate is set)
    markChange(); interpret(true);
  }
  function applyEscape() {
    S.setEscapeRates({ junctional: ui.esc.j, ventricular: ui.esc.v });
    $('junRate').value = ui.esc.j || ESC_OFF.j; $('venRate').value = ui.esc.v || ESC_OFF.v;
    $('junVal').textContent = ui.esc.j ? `${ui.esc.j} bpm` : 'Off'; $('venVal').textContent = ui.esc.v ? `${ui.esc.v} bpm` : 'Off';
  }
  // (one slider, for the escape that would take over (the author): ventricular when conduction is lost below the AV node
  // (His–Purkinje severe or complete, both bundle branches), junctional when it is lost at the SA or AV node (severe or
  // complete); else the escape that fired in the last 10 s; none: both hidden)
  function escapeKind() {
    const B = S.blocks, sev = (k, min) => B[k] && (B[k].type === 'severity' ? levelOf(k, B[k].s) >= min : B[k].type === 'complete');
    if (sev('HIS', 3) || (B.RBB && (B.LBB || (B.LAF && B.LPF)))) return 'v';
    if (sanLevel() >= 3 || sev('AVN', 3)) return 'j';
    const f = S.fireLog.filter((x) => x.t > S.t - 10000 && /junctional|ventricular/.test(x.name)).pop();
    return f ? (f.name === 'junctional' ? 'j' : 'v') : null;
  }
  function syncEscapeCtl() {
    const k = escapeKind();
    if ($('escCtl').hidden !== !k) $('escCtl').hidden = !k;
    for (const [kind, ids] of [['j', ['junRow', 'junRate']], ['v', ['venRow', 'venRate']]]) for (const id of ids) if ($(id).hidden !== (k !== kind)) $(id).hidden = k !== kind;
  }
  // the escape rhythm's name at the rate set (escape ≤ 60 junctional / ≤ 40 ventricular; faster: accelerated)
  function escName(kind) {
    if (kind === 'junctional') return ui.esc.j > 100 ? 'junctional tachycardia' : ui.esc.j > 60 ? 'accelerated junctional rhythm' : 'junctional escape rhythm';
    return ui.esc.v > 40 ? 'accelerated idioventricular rhythm' : 'ventricular escape rhythm';
  }
  // a tap on the AV node or His bundle: the sliders (Blocks panel; phones: the sheet), instead of a list or cycling
  // phones and tablets: the conduction sliders stay hidden in the Blocks sheet until the SA or AV node is tapped (the
  // author, 2026-11-27), or while an SA, AV or His block is on (to change or undo it); the desktop panel the same (the
  // author, 2026-12-01: the sliders showed without a node clicked), hidden again on leaving the Blocks tab
  function syncAvVisible() {
    const show = ui.avShown || !!(S.blocks.SAN || S.blocks.AVN || S.blocks.HIS);
    if ($('avCtl').hidden === show) $('avCtl').hidden = !show;
  }
  function showAvSliders(x, y, site = 'AVN') {
    if (quick() && $('controls').classList.contains('collapsed')) { openQuickPop(`B:${site}`); if (x !== undefined) flash(x, y, SITE_NAME[site]); return; }
    ui.avShown = true; syncAvVisible();
    if (isM()) openSheet('blocks'); else if (INAPP) setTab('blocks', false, true); else autoTab('blocks');
    const el = $('avCtl'); el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
    if (x !== undefined) flash(x, y, 'Conduction: use the sliders');
  }
  function blockLabel(site) {
    const b = S.blocks[site]; if (!b) return '';
    if (b.type === 'severity') return `${AV_LEVELS[levelOf(site, b.s)].toLowerCase()}`;
    if (site === 'SAN' && b.type !== 'pause') return `${AV_LEVELS[sanLevel()].toLowerCase()} (${SA_DESC[sanLevel()]})`;
    const item = BLOCK_MENU[site].find((x) => x[0] === b.type);
    return item ? item[1] : `${SITE_NAME[site]} block`;
  }

  function renderBlockList() {
    markChange(); updateBadges(); emit('blocks'); syncAvSliders(); drawBlockChips(); syncEscapeCtl(); syncAvVisible();
  }
  // the Active blocks list (also redrawn when a graded AV block's reading changes, without restarting the reading)
  // (the AV node and His–Purkinje make one entry, "AV block: <the degree it is producing>", and its × clears both)
  function drawBlockChips() {
    const sites = Object.keys(S.blocks), av = sites.filter((k) => k === 'AVN' || k === 'HIS'), rest = sites.filter((k) => !av.includes(k));
    $('noBlocks').hidden = !!sites.length;
    const chip = (key, cls, text, aria) => `<div class="bchip${cls}"><span>${text}</span><button type="button" data-site="${key}" aria-label="Remove ${aria}">×</button></div>`;
    const avChip = av.length ? chip('AV', av.some((k) => isComplete(S.blocks[k])) ? '' : ' partial', `AV block: ${avDegreeText(av)}`, 'the AV block') : '';
    $('blockList').innerHTML = avChip + rest.map((k) => chip(k, isComplete(S.blocks[k]) ? '' : ' partial', `${SITE_NAME[k]}: ${blockLabel(k)}`, `${SITE_NAME[k]} block`)).join('');
    for (const b of $('blockList').querySelectorAll('button')) b.addEventListener('click', () => { for (const k of b.dataset.site === 'AV' ? ['AVN', 'HIS'] : [b.dataset.site]) S.setBlock(k, null); renderBlockList(); interpret(true); });
  }
  // the degree and type the AV conduction is producing: from the reading for the sliders (before a reading, or with 1:1
  // conduction and a normal PR, the levels set); a named block (Training, old links) by its own name
  function avDegreeText(av) {
    const named = av.filter((k) => S.blocks[k].type !== 'severity');
    if (named.length) return named.map((k) => blockLabel(k)).join(', ');
    if (ui.avDegree) return ui.avDegree;
    return av.map((k) => `${k === 'AVN' ? 'AV node' : 'His–Purkinje'} ${AV_LEVELS[levelOf(k, S.blocks[k].s)].toLowerCase()}`).join(', ') + ' (conducting at this rate)';
  }

  function showBlockMenu(site, defType, x, y) {
    const menu = $('blockMenu'), pane = $('pane3d');
    $('blockMenuTitle').textContent = SITE_NAME[site];
    const cur = S.blocks[site];
    const items = BLOCK_MENU[site].map(([type, label, opts]) => {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'menuitem');
      b.textContent = (cur && cur.type === type ? '✓ ' : '') + label;
      if (type === defType) b.classList.add('default');
      b.addEventListener('click', () => { S.setBlock(site, type, opts || {}); hideBlockMenu(); renderBlockList(); interpret(true); autoTab('blocks'); });
      return b;
    });
    if (cur) {
      const r = document.createElement('button'); r.type = 'button'; r.className = 'remove'; r.textContent = 'Remove block';
      r.addEventListener('click', () => { S.setBlock(site, null); hideBlockMenu(); renderBlockList(); interpret(true); });
      items.push(r);
    }
    $('blockMenuItems').replaceChildren(...items);
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(pane.clientWidth - w - 8, x + 12))}px`;
    menu.style.top = `${Math.max(46, Math.min(pane.clientHeight - h - 8, y - 20))}px`;
    (items.find((b) => b.classList.contains('default')) || items[0]).focus();
  }
  function hideBlockMenu() { $('blockMenu').hidden = true; }

  function flash(x, y, text) {
    const f = $('flash'); $('flashText').textContent = text;
    f.hidden = true; void f.offsetWidth; f.hidden = false;
    f.style.transform = `translate(${x}px, ${y}px)`;
    clearTimeout(flash.timer); flash.timer = setTimeout(() => { f.hidden = true; }, 1200);
  }

  // (the author, 2026-12-01: "Drag to rotate · Two fingers to pan and zoom"; true on a touch screen; with a mouse or a
  // trackpad the wheel zooms and two fingers do not pan)
  const DRAG_HINT = navigator.maxTouchPoints > 0 ? 'Drag to rotate · Two fingers to pan and zoom' : 'Drag to rotate · scroll to zoom';
  // (gone once the heart has been turned, for good on this browser: the author, 2026-12-28)
  function initDragHint() {
    const KEY = 'ecgstudio.dragged', h = $('hint'), c = $('c3d'); let from = null;
    try { if (localStorage.getItem(KEY)) return; } catch (e) { /* no storage: shown again next time */ }
    h.hidden = false;
    c.addEventListener('pointerdown', (e) => { from = e.button === 1 ? null : [e.clientX, e.clientY]; });   // (the middle button moves it)
    window.addEventListener('pointerup', (e) => {
      const far = from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 12; from = null;
      if (!far || h.hidden) return;
      h.hidden = true; try { localStorage.setItem(KEY, '1'); } catch (err) { /* no storage */ }
    }, true);
  }
  function updateActionNote() {
    const note = isM() ? PHONE_NOTE[ui.tab] : { stimulate: 'Click on the heart to stimulate an ectopic beat. Multiple clicks can trigger fibrillation.', block: 'Click on the conduction system to block', ischemia: 'Click a coronary artery to narrow it, double-click to occlude it. Click a marker again to remove it.' }[ui.action];
    $('actionNote').hidden = !note || ui.tab === 'learn';
    $('actionNote').textContent = note || '';
  }
  const PHONE_NOTE = {
    rhythm: 'Tap the heart for isolated ectopics, triple tap to start re-entry arrhythmia. Four taps to start fibrillation.',
    blocks: 'Tap the conduction system to cycle through blocks; the SA node, AV node and His bundle open the sliders below.',
    ischemia: 'Tap a coronary artery to narrow it (partial flow), double-tap to occlude it. Tap a marker again to remove it.',
  };

  // pointer handling on the 3D canvas: a click (not a drag) acts
  function initPicking() {
    const canvas = $('c3d'), ray = new THREE.Raycaster();
    let down = null; const ischClick = { last: null };
    canvas.addEventListener('pointerdown', (e) => { down = e.pointerType === 'mouse' && e.button !== 0 ? null : { x: e.clientX, y: e.clientY }; });   // (the right and middle buttons only move the heart)
    canvas.addEventListener('pointerup', (e) => {
      if (isM()) { down = null; return; }                       // phones: see initTouch
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > (e.pointerType === 'touch' ? 10 : 5)) { down = null; return; }   // (fingers wobble more than a mouse)
      down = null;
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (ui.learnTap) { ui.learnTap(e.clientX, e.clientY); return; }   // (a lesson: the tap answers its question)
      // a finger (a tablet held sideways, which has this layout): the phone's tap rules, as on phones (the conduction
      // segment nearest the finger, blocks set at once, bursts start arrhythmias); a mouse: the rules below
      if (e.pointerType === 'touch') { mobileTap(x, y, e.timeStamp); return; }
      ray.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), g3.camera);
      hideBlockMenu();
      // what a click does depends only on where it lands, whatever tab is open (as on phones): the conduction system
      // (sinus node; the rest in the cut view) blocks, a coronary artery or its marker narrows/occludes, muscle stimulates
      // (the conduction system is drawn in the cut view, see-through over the tissue; the sinus node marker in both views)
      if (ray.intersectObject(g3.sanPick, false).length || (ui.view === 'cutaway' && ray.intersectObjects(g3.pickTubes, false).length)) { pickBlock(ray, x, y); return; }
      // (three quick clicks in one spot on the muscle start flutter or VT, four AF or VF, as taps do on phones)
      const n = countTap(x, y, e.timeStamp, 12);
      if (onArtery(ray, x, y)) {
        if (n >= 3) { const c = tissueAt(ray); if (c >= 0 && quickBurst(c, n, x, y)) { cancelArteryTaps(ischClick); return; } }
        // a click narrows the artery (after a moment, so a double-click can occlude it instead)
        const r0 = new THREE.Raycaster(); r0.ray.copy(ray.ray);
        ischPress(ischClick, x, y, e.timeStamp, (mode) => pickIschemia(r0, x, y, mode), 12);
        return;
      }
      { const c = tissueAt(ray); if (c >= 0 && n >= 3 && quickBurst(c, n, x, y)) return; }
      pickStimulus(ray, x, y);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideBlockMenu(); });
    $('blockMenuCancel').addEventListener('click', hideBlockMenu);
  }

  function pickBlock(ray, x, y) {
    const targets = [g3.sanPick].concat(ui.view === 'cutaway' ? g3.pickTubes : []);
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit) { flash(x, y, ui.view === 'cutaway' ? 'Click the conduction system' : 'Use Cutaway for blocks'); return; }
    if (hit.object === g3.sanPick) { showAvSliders(x, y, 'SAN'); return; }   // (the SA node slider, above the AV ones)
    // (the part nearest the click, as for a tap: the left bundle's short trunk lies under the start of its fascicles, so the
    // tube hit first there was always the anterior fascicle's)
    const id = hit.object.userData.map[hit.face.a], site = conductionAt(ray, x, y) || SEG_SITE[M.seg[id]];
    if (!site) return;
    // a single choice (bundle branches, fascicles) needs no menu
    if (BLOCK_MENU[site].length === 1) {
      if (S.blocks[site]) { S.setBlock(site, null); renderBlockList(); interpret(true); flash(x, y, 'Block removed'); return; }
      const [type, label, opts] = BLOCK_MENU[site][0];
      S.setBlock(site, type, opts || {}); renderBlockList(); interpret(true); autoTab('blocks');
      flash(x, y, label);
      return;
    }
    if (site === 'AVN' || site === 'HIS') { showAvSliders(x, y, site); return; }   // (the AV conduction sliders)
    showBlockMenu(site, BLOCK_MENU[site][0][0], x, y);
  }

  function tissueAt(ray) {
    const cut = ui.view !== 'external';
    const targets = g3.pickTissue.concat(cut ? [g3.slab.im] : []);
    for (const hit of ray.intersectObjects(targets, false)) {
      if (cut && hit.object !== g3.slab.im && g3.plane.distanceToPoint(hit.point) < -0.3) continue;   // clipped away
      const p = g3.inner.worldToLocal(hit.point.clone());
      const c = nearestTissue(p.x, p.y, p.z, hit.object === g3.slab.im ? 1 : 3);
      if (c >= 0) return c;
    }
    return -1;
  }
  function stimulateAt(c, x, y) {
    const rec = S.stimulate(c);
    // (with the worker the page's replica keeps no refractory state: estimated from the snapshot's activation)
    const refractory = SIMW.on ? S.t < S.tAct[c] + S.apd[c] * S.P.erpFrac + (S.erpExtra[c] || 0) : S.t < S.refEnd[c];
    flash(x, y, refractory ? 'No capture (refractory)' : rec.ronT ? 'R-on-T!' : rec.kind === 'atrial' ? 'PAC' : 'PVC');
    if (!refractory) emit('ectopic', { kind: rec.kind }); else emit('refractory', { c, x, y });
  }
  function pickStimulus(ray, x, y) {
    const c = tissueAt(ray);
    if (c >= 0) stimulateAt(c, x, y);
  }

  // Which wall surface a picked point lies on: the nearest ventricular surface
  // voxel is either endocardial (beside a cavity) or epicardial.
  function ventricularSide(x, y, z) {
    const h = A.h, o = A.origin, r = 3;
    const i0 = Math.floor((x - o[0]) / h), j0 = Math.floor((y - o[1]) / h), k0 = Math.floor((z - o[2]) / h);
    let best = -1, bd = Infinity;
    for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let e = -r; e <= r; e++) {
      const c = A.at(i0 + a, j0 + b, k0 + e);
      if (c < 0 || (A.label[c] !== 1 && A.label[c] !== 2) || !(A.endo[c] || A.epi[c])) continue;
      const dx = A.pos[3 * c] - x, dy = A.pos[3 * c + 1] - y, dz = A.pos[3 * c + 2] - z, d = dx * dx + dy * dy + dz * dz;
      if (d < bd) { bd = d; best = c; }
    }
    return best < 0 ? null : { cell: best, endo: !!A.endo[best] };
  }

  // Subendocardial ischemia from the 3D view is switched off for now: a local patch gives
  // territory-specific reciprocal ST elevation (e.g. III, aVL) that real subendocardial
  // ischemia does not show (see docs/DEVELOPMENT.md). The engine keeps addSubendocardial.
  const SUBENDO_ON = false;
  // Ischemia clicks: an artery (or the outer surface near one) occludes it; with
  // the heart cut, the cut face or the inner (endocardial) wall of a ventricle
  // starts a subendocardial patch.
  // Only what is drawn under the finger counts. The first visible surface along a ray: tissue not removed by the cut,
  // or the cut face where it has muscle (the cut plane spans the cavities too)
  const onSlab = (h) => { const q = g3.inner.worldToLocal(h.point.clone()); return nearestTissue(q.x, q.y, q.z, 1) >= 0; };
  function surfaceHit(ray) {
    const cut = ui.view !== 'external';
    return ray.intersectObjects(g3.pickTissue.concat(cut ? [g3.slab.im] : []), false)
      .find((h) => !cut || (h.object === g3.slab.im ? onSlab(h) : g3.plane.distanceToPoint(h.point) >= -0.3));
  }
  // is a point (world) in sight: not cut away, and no tissue or cut face in front of it (arteries lie on the surface:
  // a few mm of slack)
  const sightRay = new THREE.Raycaster();
  function inSight(w) {
    if (ui.view !== 'external' && g3.plane.distanceToPoint(w) < 0) return false;
    const cam = g3.camera.position, dist = cam.distanceTo(w);
    sightRay.set(cam, w.clone().sub(cam).normalize());
    const h = surfaceHit(sightRay);
    return !h || h.distance >= dist - 3;
  }
  // the artery node a tap at canvas point (x, y) is on or near (-1: none): a vessel hit where it is in sight, or the
  // nearest vessel on screen within a fingertip (phones) or a few pixels (mouse) that is in sight (only the vessels
  // offered: side-branch nodes are not). Vessels behind the heart or behind the cut face do not count.
  function arteryAt(ray, x, y) {
    if (!g3.cor.visible) return -1;
    const corHit = ray.intersectObjects(g3.corPick, false).find((h) => h.object.userData.seeThrough || inSight(h.point));
    if (corHit) return corHit.object.userData.map[corHit.face.a];
    const cor = M.coronary, rect = $('c3d').getBoundingClientRect(), v = new THREE.Vector3(), mw = g3.inner.matrixWorld, R = (isM() ? 12 : 12) ** 2, near = [];
    g3.corTap.forEach(([q, i]) => {
      if (!cor.branches[cor.nodes[i].branch]) return;
      v.copy(q).applyMatrix4(mw).project(g3.camera);
      const d = ((v.x + 1) / 2 * rect.width - x) ** 2 + ((1 - v.y) / 2 * rect.height - y) ** 2;
      if (d < R) near.push([d, i, q]);
    });
    near.sort((a, b) => a[0] - b[0]);
    for (const [, i, q] of near.slice(0, 12)) if (SEE_THROUGH.includes(cor.nodes[i].branch) || inSight(q.clone().applyMatrix4(mw))) return i;
    return -1;
  }
  const clotAt = (ray) => g3.cor.visible && ray.intersectObjects(g3.clots.children, false).find((h) => h.object.userData.seeThrough || inSight(h.point));
  const onArtery = (ray, x, y) => !!clotAt(ray) || arteryAt(ray, x, y) >= 0;   // (a marker counts too)
  function pickIschemia(ray, x, y, mode = 'occlude') {
    const cut = ui.view !== 'external';
    let added = null;
    // first surface the ray meets: tissue, or the cut face where it has muscle (the
    // cut plane spans the cavities too), ignoring what the cut removed
    const front = ray.intersectObjects(g3.pickTissue.concat(cut ? [g3.slab.im] : []), false)
      .find((h) => !cut || (h.object === g3.slab.im ? onSlab(h) : g3.plane.distanceToPoint(h.point) >= -0.3));
    const corHit = ray.intersectObjects(g3.corPick, false)
      .find((h) => (!cut || g3.plane.distanceToPoint(h.point) >= -0.3) && (!front || h.distance <= front.distance + 3));
    const p = front ? g3.inner.worldToLocal(front.point.clone()) : null;
    // a click on an occlusion marker removes that occlusion
    const clot = clotAt(ray);
    // a marker: the same gesture removes it, the other switches narrowing ↔ occlusion (below, by its node)
    const clotOf = clot && S.insults.find((v) => v.id === clot.object.userData.insult);
    let subCell = -1;
    if (SUBENDO_ON && !corHit && cut && front) {
      if (front.object === g3.slab.im) { const c = nearestTissue(p.x, p.y, p.z, 1); if (c >= 0 && (A.label[c] === 1 || A.label[c] === 2)) subCell = c; else { flash(x, y, `${isM() ? 'Tap' : 'Click'} ventricular muscle`); return; } }
      else { const side = ventricularSide(p.x, p.y, p.z); if (side && side.endo) subCell = side.cell; }
    }
    if (subCell >= 0) {
      captureRef(); added = S.addSubendocardial(subCell, 55);
      flash(x, y, 'Subendocardial ischemia');
    } else {
      let node = -1;
      if (clotOf) node = clotOf.node;
      else if (corHit) node = corHit.object.userData.map[corHit.face.a];
      else node = arteryAt(ray, x, y);
      const verb = isM() ? 'Tap' : 'Click';
      if (node < 0) { flash(x, y, SUBENDO_ON && cut ? `${verb} an artery, the cut face or the inner wall` : `${verb} a coronary artery`); return; }
      // the same region again (one marker per region): the same action removes it, the other one replaces it
      // (narrowing ↔ occlusion)
      const region = segmentName(node);
      node = regionNode(node);
      const same = S.insults.find((v) => (v.kind === 'occlusion' || v.stenosis) && segmentName(v.node) === region);
      const did = { node, region, prev: same ? (same.stenosis ? 'narrow' : 'occlude') : null, x, y };
      // a marker in the region: one tap removes it, narrowing or occlusion; a double tap turns a narrowing into an
      // occlusion (and removes an occlusion)
      if (same) {
        removeIschemia(same.id);
        if (mode === 'narrow' || did.prev === 'occlude') { flash(x, y, did.prev === 'narrow' ? 'Narrowing removed' : 'Occlusion removed'); return did; }
      }
      added = did;
      captureRef();
      if (mode === 'narrow') { S.addStenosis(node); flash(x, y, `Narrowed: ${segmentName(node)}`); }
      else { S.addOcclusion(node); flash(x, y, `Occluded: ${segmentName(node)}`); }
    }
    if (ui.ischH === 0) setIschTime(1);                         // start an hour in, so the change is visible
    else S.setIschemiaTime(ui.ischH);
    recolorIschemia(); renderIschList(); interpret(true);
    if (added) autoTab('ischemia');
    return added;
  }
  // click/tap = narrow (after DOUBLE_MS, so a second one can occlude instead); a second within DOUBLE_MS (by the
  // events' own times) = occlude. On a busy page the narrowing may already be done when the second arrives: it is then
  // turned into what the double click means (an occlusion, or removal of the occlusion that was there).
  function ischPress(st, x, y, now, run, tol) {
    const l = st.last;
    if (l && now - l.t < DOUBLE_MS && Math.hypot(x - l.x, y - l.y) < tol) {
      st.last = null;
      // (the occlusion waits DOUBLE_MS: a third quick tap in the same spot is an arrhythmia burst instead, quickBurst)
      if (l.timer) { clearTimeout(l.timer); st.occTimer = setTimeout(() => { st.occTimer = 0; run('occlude'); }, DOUBLE_MS); return; }
      const d = l.done;
      if (!d || !d.region) return;
      const cur = S.insults.find((v) => (v.kind === 'occlusion' || v.stenosis) && segmentName(v.node) === d.region);
      if (cur) removeIschemia(cur.id);
      if (d.prev === 'occlude') { flash(d.x, d.y, 'Occlusion removed'); return; }
      captureRef(); S.addOcclusion(d.node); flash(d.x, d.y, `Occluded: ${segmentName(d.node)}`);
      if (ui.ischH === 0) setIschTime(1); else S.setIschemiaTime(ui.ischH);
      recolorIschemia(); renderIschList(); interpret(true); autoTab('ischemia');
      return;
    }
    const e = st.last = { t: now, x, y, done: null };
    e.timer = setTimeout(() => { e.timer = 0; e.done = run('narrow'); }, DOUBLE_MS);
  }

  function insultLabel(v) {
    if (v.kind === 'occlusion') return `Occlusion: ${segmentName(v.node)}`;
    if (v.stenosis) return `Narrowing: ${segmentName(v.node)}`;
    const c = v.cell, wall = A.label[c] === 2 ? 'RV' : Math.abs(A.phi[c]) < 0.4 ? 'septal' : A.phi[c] > 0.7 && A.phi[c] < 2.2 ? 'anterior' : A.phi[c] < -0.7 && A.phi[c] > -2.2 ? 'inferior' : 'lateral';
    return `Subendocardial: ${wall} wall`;
  }
  function renderIschList() {
    const list = S.insults;
    if (stopOf(ui.ischH) > ischLast()) { setIschTime(ISCH_STOPS[ischLast()][0]); recolorIschemia(); }   // (the last occlusion gone, narrowings left: back inside their range)
    $('ischWrap').hidden = !list.length; updateBadges(); emit('ischemia');
    $('ischList').innerHTML = list.map((v) => `<div class="bchip isch"><span>${insultLabel(v)}</span><button type="button" data-id="${v.id}" aria-label="Remove">×</button></div>`).join('');
    for (const b of $('ischList').querySelectorAll('button')) b.addEventListener('click', () => {
      removeIschemia(+b.dataset.id);
    });
    $('ischStage').textContent = ischStage(ui.ischH);
    syncScrub();
  }
  // the time slider stops only where the ECG changes character
  const ISCH_STOPS = [
    [0, 'Onset', 'No electrical change yet.'],
    [0.25, '15 min', 'Hyperacute: K-ATP channels shorten the action potential. Tall, broad T waves over the territory (mirror-image T inversion in the opposite leads) with early, modest ST elevation; the injury current is only starting.'],
    [1, '1 h', 'Acute injury: depolarised ischemic cells drive an injury current. ST elevation at its peak over the territory, reciprocal depression opposite; T waves still tall.'],
    [4, '4 h', 'Necrosis spreads from endocardium toward epicardium. ST elevation past its peak (about two thirds) but still marked; Q waves forming as the R waves over the infarct shrink.'],
    [12, '12 h', 'Evolving infarct: Q waves established, ST elevation about half its peak, T waves starting to invert while the ST is still raised.'],
    [48, '2 days', 'Recent infarct: ST elevation mostly resolved, deep T inversion over the infarct, Q waves persist. Nodal ischemia recovering.'],
    [720, '1 month', 'Old infarct: ST back to baseline (persisting elevation would suggest aneurysm). Q waves remain; T inversion often persists for months.'],
  ];
  // A narrowing is not an infarct: its ST depression peaks within the hour, eases through the day and is back to
  // baseline by two days, so the last two stops would show nothing at all. With narrowings alone the slider ends at
  // 12 h (the author, 2026-12-26).
  const ISCH_LAST_NARROW = 4;
  const ischLast = () => (S.insults.length && S.insults.every((x) => x.stenosis) ? ISCH_LAST_NARROW : ISCH_STOPS.length - 1);
  const stopOf = (h) => ISCH_STOPS.reduce((b, s, i) => (Math.abs(Math.log1p(s[0]) - Math.log1p(h)) < Math.abs(Math.log1p(ISCH_STOPS[b][0]) - Math.log1p(h)) ? i : b), 0);
  // subendocardial ischemia alone follows a different course (ST depression, no Q waves)
  const SUBENDO_STAGE = [
    'No electrical change yet.',
    'Minutes: the inner wall is starved first. T waves may flatten or invert; the ST segment is still near baseline.',
    'Subendocardial injury: horizontal or down-sloping ST depression with ST elevation in aVR, often with T inversion. The leads with ST depression do not show which wall is ischemic. No STEMI pattern.',
    'The inner layer starts to die (non-Q-wave infarct). ST depression and aVR elevation persist; no Q waves, because the outer wall and the Purkinje network still conduct.',
    'ST depression easing and T waves recovering.',
    'ST back to baseline. No Q waves: a non-Q-wave (NSTEMI) infarct.',
    'Old subendocardial infarct: the ECG can look almost normal.',
  ];
  // the circumflex territory is poorly seen by the standard 12 leads
  const LCX_NOTE = ' Circumflex: look for ST depression in V1–V3 (posterior injury seen from the front) and only slight ST elevation in V5–V6; distal circumflex infarcts often never form Q waves.';
  function ischStage(h) {
    if (!S.insults.length) return '';
    if (S.insults.every((x) => x.kind === 'subendo')) return SUBENDO_STAGE[stopOf(h)];
    const lcx = h > 0 && S.insults.every((x) => x.kind === 'occlusion' && ['LCx', 'OM1', 'OM2'].includes(x.branch));
    return ISCH_STOPS[stopOf(h)][2] + (lcx ? LCX_NOTE : '');
  }
  function fmtHours(h) { return ISCH_STOPS[stopOf(h)][1]; }
  function setIschTime(h) {
    const last = ischLast(); if (stopOf(h) > last) h = ISCH_STOPS[last][0];
    $('ischTime').max = last;
    ui.ischH = h; $('ischTime').value = stopOf(h); $('ischVal').textContent = fmtHours(h);
    S.setIschemiaTime(h); $('ischStage').textContent = ischStage(h);
    syncScrub();
  }

  function toggleControls(show) {
    const c = $('controls').classList.toggle('collapsed', show === undefined ? undefined : !show);
    for (const b of document.querySelectorAll('#tabs button, #mTabs button')) b.setAttribute('aria-selected', String(!c && b.dataset.tab === ui.tab));
    document.body.classList.toggle('qopen', !c); $('btnCtl').setAttribute('aria-pressed', String(!c)); $('btnType').setAttribute('aria-pressed', String(c));
    const tb = document.querySelector(`#mTabs [data-tab="${ui.tab}"] span`); $('stitle').textContent = tb ? tb.textContent : ui.tab === 'learn' ? 'Learn' : ui.tab === 'devices' ? 'Devices' : '';
    resize3D();
  }
  // tabs (top row of the heart view): the open tab also sets what a click on
  // the heart does; clicking the open tab again hides the panel
  // the website (not phones or the app): a block or an occlusion/narrowing just added opens its tab, so its settings (the
  // time since onset) are at hand; the view stays as it is (the author, 2026-11-19)
  // (with the tabs put away behind Controls: the artery just clicked opens its own settings in the strip instead)
  function autoTab(t) {
    if (INAPP || isM()) return;
    if (quick() && $('controls').classList.contains('collapsed')) {
      drawQuick(); const v = S.insults[S.insults.length - 1];
      if (t === 'ischemia' && v && v.node >= 0 && !(window.ECGTour && window.ECGTour.running)) openQuickPop(`I:${segmentName(v.node)}`);
      return;
    }
    if (ui.tab !== t) setTab(t, false, true);
  }
  function setTab(t, fromClick = false, keepView = false) {
    const collapsed = $('controls').classList.contains('collapsed');
    if (fromClick && t === ui.tab && !collapsed) { toggleControls(false); return; }
    const changed = t !== ui.tab;
    if (changed && t !== 'blocks' && !isM() && S) { ui.avShown = false; syncAvVisible(); }
    ui.tab = t; ui.action = t === 'blocks' ? 'block' : t === 'ischemia' ? 'ischemia' : t === 'rhythm' ? 'stimulate' : 'none';
    for (const p of document.querySelectorAll('#controls .tabpanel')) p.hidden = p.dataset.panel !== t;
    $('controls').classList.toggle('wide', t === 'learn' || (t === 'conditions' && !$('condCatalog').hidden));
    toggleControls(true);
    // opening a tab shows the view it works in: blocks cut open (the conduction system), ischemia from the outside (the
    // arteries). Only the cut changes: the heart keeps the way the user turned it (Round 66, the author)
    if ((changed || fromClick) && !keepView) {
      if (t === 'blocks' && ui.cutFrac < 100) setCut(100);
      if (t === 'ischemia' && ui.cutFrac > 0) setCut(0);
    }
    if (t === 'learn') { learnPage(false); renderLearn(); }
    updateActionNote(); hideBlockMenu();
  }

  // The rate slider sets the sinus rate, or, while AF or flutter runs, the
  // ventricular response (AF: mean of an irregular response; flutter: N:1).
  function syncRate() {
    const arr = S.arrhythmia && S.arrhythmia.type, vent = arr === 'af' || arr === 'flutter', r = $('rate');
    const atr = arr === 'ectopic' || arr === 'mat', mode = vent ? 'ventricular' : atr ? 'atrial' : 'sinus';
    if (mode === ui.rateMode && !(vent && S.vResponse == null && ui.vRate)) return;
    if (ui.rateMode === 'atrial' && ui.preAtrRate) { ui.rate = ui.preAtrRate; S.setRate(ui.rate); }   // back to the sinus rate set before MAT
    ui.preAtrRate = mode === 'atrial' ? ui.preAtrRate : null;
    ui.rateMode = mode;
    if (vent) {
      if (ui.vRate) S.setVentricularResponse(ui.vRate, { variable: ui.fVar });
      const v = S.vResponse || (arr === 'af' ? LH.DEFAULTS.afDefaultRate : 145);
      $('rateLab').textContent = 'Ventricular rate'; r.min = 30; r.max = 180; r.value = v; $('rateVal').textContent = `${Math.round(v)} bpm`;
    } else {
      $('rateLab').textContent = atr ? 'Atrial rate' : 'Sinus rate'; r.min = 30; r.max = 180; r.value = ui.rate; $('rateVal').textContent = `${ui.rate} bpm`;
    }
  }

  // rhythm strips: up to three leads. Each strip's lead name on the paper is a button (the author, 2026-12-28; a row of twelve
  // under the interpretation before); it opens the leads, laid out as on the paper, and stays open to choose several
  function initStrips() {
    const box = $('strips'), menu = $('stripMenu');
    for (const n of LAYOUT.flat()) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = n; b.dataset.lead = n;
      b.addEventListener('click', () => {
        const i = ui.strips.indexOf(n);
        if (i >= 0) { if (ui.strips.length > 1) ui.strips.splice(i, 1); }
        else { ui.strips.push(n); if (ui.strips.length > 3) ui.strips.shift(); }
        resizeECG();
      });
      box.appendChild(b);
    }
    $('stripTags').addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (!menu.hidden) { stripMenu(false); return; }
      const w = $('ecgWrap').getBoundingClientRect(), r = t.getBoundingClientRect(); menu.hidden = false;
      menu.style.left = `${Math.round(r.left - w.left)}px`;   // (it keeps its place while the strips under it move)
      menu.style.top = `${Math.max(6, Math.round(r.top - w.top - menu.offsetHeight - 6))}px`;
      stripTags();
    });
    document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !e.target.closest('#stripMenu, #stripTags')) stripMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { stripMenu(false); const t = $('stripTags').querySelector('button'); if (t) t.focus(); } });
  }
  function stripMenu(on) { $('stripMenu').hidden = !on; stripTags(); }
  // the lead names, at their strips (after each new size or choice of strips; phones and tablets show them drawn: resizeECG)
  function stripTags() {
    const box = $('stripTags'), dpr = ecg.canvas.width / $('ecgWrap').clientWidth || 1, open = String(!$('stripMenu').hidden);
    while (box.children.length > ui.strips.length) box.lastChild.remove();
    ui.strips.forEach((n, i) => {
      let b = box.children[i];
      if (!b) { b = document.createElement('button'); b.type = 'button'; b.className = 'striptag'; b.title = 'Choose the rhythm strips'; b.setAttribute('aria-controls', 'stripMenu'); box.appendChild(b); }
      b.textContent = n; b.setAttribute('aria-label', `Rhythm strip ${n}: choose the leads`); b.setAttribute('aria-expanded', open);
      b.style.left = `${Math.round((ecg.ox + (PAPER.left + 1.2) * ecg.mm) / dpr) - 6}px`; b.style.top = `${Math.round((rowBase(3 + i) - 9.6 * ecg.mm) / dpr)}px`;
    });
    for (const x of $('strips').children) x.setAttribute('aria-pressed', String(ui.strips.includes(x.dataset.lead)));
    $('calnote').textContent = `${ui.strips.join(', ')} rhythm strip${ui.strips.length > 1 ? 's' : ''} · 10 s`;
  }

  // AVNRT induction as in the EP lab: a PAC after a sinus beat, each one more
  // premature than the last, until one blocks in the fast pathway, conducts
  // down the slow one and re-enters (the window moves with the sinus rate)
  // AVNRT / AVRT induction: an atrial extrastimulus a set interval after a sinus beat (high RA for AVNRT, LA appendage for
  // AVRT over the left lateral pathway), 20 ms earlier each time it fails, down to 140 ms. Success is re-entry in the
  // engine's logs (retrograde slow-pathway echoes; retrograde-only pathway conduction), not a fast rate: sinus tachycardia
  // above 133/min passed the old RR < 450 ms test, so induction stopped as if it had worked
  function reentryNow(kind) {
    const from = S.t - 1200;
    if (kind === 'avnrt') return (S.retroLog || []).filter((x) => x.t > from).length >= 3;
    if (kind === 'antidromic') return S.ap && S.ap.antegradeOnly && (S.apLog || []).filter((x) => x.t > from && x.dir === 'antegrade').length >= 3 && (S.retroLog || []).filter((x) => x.t > from).length >= 3;
    const ap = (S.apLog || []).filter((x) => x.t > from);
    return ap.filter((x) => x.dir === 'retrograde').length >= 3 && !ap.some((x) => x.dir === 'antegrade');
  }
  function inductionTrial(kind, c) {
    if (kind === 'antidromic') {
      // (an RV apical extrastimulus c ms after the next QRS: the sinus beat reaches the ventricles about 110 ms after it fires;
      // the apex looked up each time, as the heart can be rebuilt)
      let rvApex = -1; { let bz = Infinity; for (let x = 0; x < A.n; x++) if (A.label[x] === 2 && A.epi[x] && M.kind[x] === LH.KIND.VENT && A.zuvc[x] < bz) { bz = A.zuvc[x]; rvApex = x; } }
      const tq = S.nextSinus() + 110 + c;
      S.stimulateAt(rvApex, tq);
      ui.avnrt = { kind, c, checkAt: tq + 1800, stimAt: tq };
      return;
    }
    const t0 = S.nextSinus(), cell = kind === 'avnrt' ? A.nearest(A.landmarks.SVC.c, (x) => A.label[x] === 4) : A.nearest(A.landmarks.LAA.c, (x) => A.label[x] === 3);
    S.stimulateAt(cell, t0 + c);
    ui.avnrt = { kind, c, checkAt: t0 + c + 1600, stimAt: t0 + c };
  }
  function checkAvnrt() {
    const a = ui.avnrt;
    if (a) {
      if (a.startAt !== undefined) { if (S.t >= a.startAt) inductionTrial(a.kind, a.c0); }
      else if (S.t >= a.checkAt) {
        if (reentryNow(a.kind) || S.arrhythmia) { ui.avnrt = null; if (!S.arrhythmia) ui.pendingRhythm = { type: a.kind, until: S.t + 2500 }; }   // (the label holds until the rhythm read confirms it)
        else if (a.kind === 'antidromic' ? a.c + 40 <= 420 : a.c - 20 >= 140) inductionTrial(a.kind, a.kind === 'antidromic' ? a.c + 40 : a.c - 20);
        else { ui.avnrt = null; toast(`${a.kind === 'avnrt' ? 'AVNRT' : a.kind === 'antidromic' ? 'Antidromic AVRT' : 'AVRT'} could not be started this time: choose it again.`, 3200); }
      }
    }
    // (the sinus rate set while AVNRT/AVRT ran (or the slower drive for AVRT) applies once the rhythm is sinus again)
    if (ui.rateHeld && !ui.avnrt && !['avnrt', 'avrt', 'antidromic'].includes(currentRhythm())) { S.setRate(ui.rate); ui.rateHeld = false; }
    // (antidromic AVRT over: its pathway back to normal)
    if (ui.antiPath && !ui.avnrt && currentRhythm() !== 'antidromic') setAntidromicPath(false);
  }
  // Rhythm menu (Rhythm tab): shows the rhythm running now (sinus after a shock or
  // adenosine, VF after an R-on-T PVC…) and starts the one chosen. The rate slider
  // applies to sinus and the atrial rhythms only.
  const RHYTHMS = [
    ['sinus', 'Sinus rhythm', ''],
    ['af', 'Atrial fibrillation', 'Atrial'], ['flutter', 'Atrial flutter', 'Atrial'], ['ectopic', 'Ectopic atrial rhythm', 'Atrial'], ['at', 'Atrial tachycardia', 'Atrial'], ['mat', 'WAP/MAT', 'Atrial'],
    ['avnrt', 'AVNRT', 'Re-entry through the AV node'], ['avrt', 'Orthodromic AVRT', 'Re-entry through the AV node'], ['antidromic', 'Antidromic AVRT', 'Re-entry through the AV node'],
    ['vt', 'Ventricular tachycardia', 'Ventricular'], ['tdp', 'Torsades de pointes', 'Ventricular'], ['vf', 'Ventricular fibrillation', 'Ventricular'],
  ];
  const RATE_RHYTHMS = ['sinus', 'af', 'flutter', 'ectopic', 'at', 'mat'];   // ('at', atrial tachycardia: the ectopic atrial focus above 100/min, one slider for both; the author, 2026-12-26)
  // antidromic AVRT (the author, 2026-12-01; simulator only, not in Training): a pathway that conducts antegradely only, a little
  // slower (40 ms) and recovering at 240 ms, carries every beat down; the impulse returns up the His bundle and AV node.
  // Started by a right-ventricular extrastimulus with the sinus drive held at 60/min (measured on the app's heart: 300–420 ms
  // after the QRS start it at about 178/min). The pathway is set back to normal when another rhythm is chosen, on a shock,
  // and whenever antidromic AVRT has ended (adenosine, a failed induction)
  const ANTI_PATH = { antegradeOnly: true, delay: 40, erp: 240 };
  function antidromicNow(from) {
    if (!S.ap || !S.ap.antegradeOnly) return false;
    const ap = (S.apLog || []).filter((x) => x.t > from);
    return ap.filter((x) => x.dir === 'antegrade').length >= 4 && !ap.some((x) => x.dir === 'retrograde') && (S.retroLog || []).filter((x) => x.t > from).length >= 4;
  }
  function setAntidromicPath(on) {
    if (on) { S.setAccessoryPathway('left-lateral', ANTI_PATH); ui.antiPath = true; }
    else if (ui.antiPath) { ui.antiPath = false; S.setAccessoryPathway(ui.struct.ap ? 'left-lateral' : null); }
    placeAPMarker();
  }
  // VT exit site (claude/pacemaker round 59): the Exit site menu under the rhythm while VT runs. Auto: from the scar's border
  // after a healed infarct (engine scarSubstrate), otherwise one of the named sites (engine VT_EXITS) at random
  function vtExitPick() {
    const sel = ui.vtExit || 'auto', keys = Object.keys(LH.VT_EXITS);
    if (sel === 'scar' || (sel === 'auto' && S.scarSubstrate())) { const c = S.scarExitCell(Math.random()); if (c >= 0) return { key: 'scar', cell: c }; }
    const key = LH.VT_EXITS[sel] ? sel : keys[Math.floor(Math.random() * keys.length)];
    return { key, cell: S.vtExitCell(key) };
  }
  function vtExitName(k) { return k === 'scar' ? 'Scar border' : LH.VT_EXITS[k] ? LH.VT_EXITS[k].name : ''; }
  function initVtExit() {
    $('vtExit').innerHTML = `<option value="auto">Auto</option><option value="scar">Scar border (old infarct)</option>` + Object.keys(LH.VT_EXITS).map((k) => `<option value="${k}">${esc(LH.VT_EXITS[k].name)}</option>`).join('');
    $('vtExit').addEventListener('change', (e) => { ui.vtExit = e.target.value; if (currentRhythm() === 'vt') startRhythm('vt'); });
  }
  function currentRhythm() {
    const arr = S.arrhythmia && S.arrhythmia.type;
    if (arr) return arr === 'ectopic' && ui.rate > 100 ? 'at' : arr;
    if (ui.avnrt) return ui.avnrt.kind || 'avnrt';                 // induction under way
    if (ui.pendingRhythm && S.t < ui.pendingRhythm.until) return ui.pendingRhythm.type;
    const from = Math.max(S.t - 3000, ui.rhythmFrom || 0);          // (beats before a return to sinus or a shock do not count)
    const apWin = (S.apLog || []).filter((x) => x.t > from);
    if (S.ap && apWin.filter((x) => x.dir === 'retrograde').length >= 4 && !apWin.some((x) => x.dir === 'antegrade')) return 'avrt';
    if (antidromicNow(from)) return 'antidromic';
    if (S.dualAVN && (S.retroLog || []).filter((x) => x.t > from).length >= 4) return 'avnrt';
    return 'sinus';
  }
  function syncRhythmUI() {
    const cur0 = currentRhythm(), ex = cur0 === 'vt' && S.arrhythmia ? S.arrhythmia.exit || '' : '', cur = cur0;
    if (cur + ex === ui.rhythmShown) return;
    ui.rhythmShown = cur + ex;
    $('vtExitCtl').hidden = cur !== 'vt'; $('vtExitVal').textContent = vtExitName(ex);
    if ($('vtExit').value !== (ui.vtExit || 'auto')) $('vtExit').value = ui.vtExit || 'auto';
    $('rhythmCur').textContent = RHYTHMS.find((r) => r[0] === cur)[1];
    $('rateCtl').hidden = !RATE_RHYTHMS.includes(cur);
    for (const b of $('rhythmList').querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.arr === cur));
  }
  function showRhythmList(open) {
    $('rhythmList').hidden = !open; $('rhythmBtn').setAttribute('aria-expanded', String(open));
    if (open && isM()) { setSheetFull(true); requestAnimationFrame(() => $('rhythmBtn').scrollIntoView({ block: 'start' })); }   // phones: room for the whole list
    if (open) { const b = $('rhythmList').querySelector('[aria-selected="true"]') || $('rhythmList').querySelector('button'); if (b && !matchMedia('(pointer: coarse)').matches) b.focus(); }
  }
  function initRhythmMenu() {
    let html = '', grp = null;
    for (const [id, name, g] of RHYTHMS) {
      if (g !== grp) { grp = g; if (g) html += `<h5>${esc(g)}</h5>`; }
      html += `<button type="button" role="option" data-arr="${id}" aria-selected="${id === 'sinus'}">${esc(name)}</button>`;
    }
    $('rhythmList').innerHTML = html;
    $('rhythmBtn').addEventListener('click', () => showRhythmList($('rhythmList').hidden));
    $('rhythmList').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-arr]'); if (!b) return;
      showRhythmList(false); chooseRhythm(b.dataset.arr); $('rhythmBtn').focus({ preventScroll: true });
      if (isM()) setSheetFull(false);                              // phones: back to the half sheet, the heart in view
    });
    $('rhythmList').addEventListener('keydown', (e) => {
      const items = [...$('rhythmList').querySelectorAll('button')], i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.stopPropagation(); showRhythmList(false); $('rhythmBtn').focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus(); }
    });
    syncRhythmUI();
  }
  function chooseRhythm(type) {
    if (type === 'sinus' && S.arrhythmia && S.arrhythmia.type === 'af') leaveAF();   // (other rhythms: in startRhythm)
    if (type === 'sinus' && S.arrhythmia && S.arrhythmia.type === 'flutter') leaveFlutter();
    ui.fVar = null;   // (variable flutter block comes only from a share link)
    S.setSinusArrhythmia(ui.struct.sinarr && type === 'sinus' ? window.ECGQuickParse.breathing(ui.breaths) : null);   // (sinus arrhythmia stays while the rhythm is sinus; any other rhythm ends it)
    if (type === 'sinus') {
      const cur = currentRhythm();
      ui.avnrt = null; ui.pendingRhythm = null; ui.rhythmFrom = S.t; S.stopArrhythmia(); markChange();
      if (['avnrt', 'avrt', 'antidromic'].includes(cur)) S.shock();             // (re-entry has no driver to stop: end it as a pace-terminated circuit would)
      setAntidromicPath(false);
    } else startRhythm(type);
    syncRate(); interpret(); updateFloat(); syncRhythmUI();
  }
  // leaving AF for another rhythm: its substrate (atrial fibrosis, added with it) goes too, and every atrial wavelet is
  // ended, so the left atrium does not keep fibrillating under the new rhythm (the author, 2026-11-18)
  function leaveAF() {
    if (ui.struct.fib) setCondition('fib', false);
    S.resetAtria();
  }
  // leaving flutter for another rhythm: its circuit is ended in the atria too. Stopping the driver left the wave going round
  // the atria (read as sinus tachycardia), and the atrial and ventricular extrastimuli that start AVNRT and AVRT were timed
  // from a sinus node it overrode: they failed after flutter (2026-12-01)
  function leaveFlutter() { S.stopArrhythmia(); S.resetAtria(); }
  // start a rhythm (Rhythm menu and the heart gestures)
  function startRhythm(type) {
    if (type !== 'af' && S.arrhythmia && S.arrhythmia.type === 'af') leaveAF();
    if (type !== 'flutter' && S.arrhythmia && S.arrhythmia.type === 'flutter') leaveFlutter();
    // (AVNRT and AVRT have no driver to stop: a running circuit kept going under the new rhythm, and AVNRT → AVRT stayed
    // AVNRT (the author). It ends first, as a return to sinus ends it)
    const cur = currentRhythm();
    if (['avnrt', 'avrt', 'antidromic'].includes(cur) && type !== cur) { S.shock(); ui.rhythmFrom = S.t; }
    if (type !== 'antidromic') setAntidromicPath(false);
    if (ui.ect && !ectFits(ui.ect, type)) setEct(null);
    ui.avnrt = null; ui.pendingRhythm = null; markChange();
    if (ui.rateHeld) { S.setRate(ui.rate); ui.rateHeld = false; }   // (a sinus rate held during AVNRT/AVRT applies again)
    if (type === 'avnrt') {
      if (S.ap) setCondition('ap', false);
      if (!ui.struct.dual) setCondition('dual', true);             // AVNRT needs dual AV-nodal pathways (as AVRT needs a pathway)
      S.stopArrhythmia();
      // (the sinus rate sets the AV node's tone, and with it the circuit's rate: 156/min at a sinus 50, 207 at 130. The
      // drive moves to 72 for 2.5 s first (AVNRT ~174/min, as in Training) and stays there while AVNRT runs; the slider's
      // rate applies again afterwards, as for AVRT)
      if (ui.rate !== 72) { S.setRate(72); ui.rateHeld = true; ui.avnrt = { kind: 'avnrt', startAt: S.t + 2500, c0: 280 }; }
      else inductionTrial('avnrt', 280);
      return;
    }
    if (type === 'antidromic') {
      if (!S.ap) setCondition('ap', true);                           // (the WPW condition, as for orthodromic AVRT)
      if (ui.struct.dual) setCondition('dual', false);
      S.stopArrhythmia();
      setAntidromicPath(true);
      S.setRate(60); ui.rateHeld = true; ui.avnrt = { kind: 'antidromic', startAt: S.t + (ui.rate <= 60 ? 0 : 2500), c0: 300 };   // (already at 60: no wait)
      return;
    }
    if (type === 'avrt') {
      if (!S.ap || S.apLocation !== 'left-lateral') setCondition('ap', true);
      if (ui.struct.dual) setCondition('dual', false);             // (as AVNRT takes the pathway away: one circuit at a time)
      S.stopArrhythmia();
      // (above 80/min no atrial extrastimulus finds the window where the pathway is refractory and the AV node conducts, nor
      // at 50/min and below (measured on the app's heart, 2026-12-01: 40 and 50 fail at every coupling, 55–80 start at 270 ms):
      // outside 60–80 the sinus drive moves to 60 for 2.5 s first, as the EP lab paces at a set cycle, and stays there while
      // AVRT runs: the sinus rate also sets the AV node's tone, and a faster node ends the circuit)
      if (ui.rate > 80 || ui.rate < 60) { S.setRate(60); ui.rateHeld = true; ui.avnrt = { kind: 'avrt', startAt: S.t + 2500, c0: 270 }; }
      else inductionTrial('avrt', 270);
      return;
    }
    if (type === 'af' && !ui.struct.fib) setCondition('fib', true);
    if (type === 'vt') { const x = vtExitPick(); S.startArrhythmia('vt', { cell: x.cell, circuit: true, exit: x.key }); ui.rhythmShown = null; syncRhythmUI(); return; }   // (a reentrant circuit: pacing can reset or end it, engine vtcErpOMin)
    if (type === 'at' || type === 'ectopic') {
      ui.preAtrRate = ui.preAtrRate || ui.rate; ui.rateMode = '';
      if (type === 'at') { if (ui.rate <= 100) ui.rate = 150; } else if (ui.rate > 100) ui.rate = 75;
      S.setRate(ui.rate); type = 'ectopic';
    }
    if (type === 'mat') { ui.preAtrRate = ui.preAtrRate || ui.rate; ui.rateMode = ''; }   // WAP/MAT starts at the current rate (below 100: wandering atrial pacemaker); the slider sets it
    S.startArrhythmia(type, type === 'tdp' ? { runs: true } : {});   // (torsades in self-ending runs that recur)
    syncRate();
  }

  // ---------------------------------------------------------------------------
  // ECG paper: 3×4 layout (2.5 s per column) + 10 s lead II rhythm strip,
  // standard calibration 25 mm/s and 10 mm/mV, white paper with pink grid.
  // ---------------------------------------------------------------------------
  const LAYOUT = [['I', 'aVR', 'V1', 'V4'], ['II', 'aVL', 'V2', 'V5'], ['III', 'aVF', 'V3', 'V6']];
  const PAPER = { w: 262, h: 128, left: 9, rowH: 31, top: 3 };   // mm; rowH grows with space

  function initECG() {
    ecg.canvas = $('cecg'); ecg.ctx = ecg.canvas.getContext('2d');
    ecg.grid = document.createElement('canvas');
    new ResizeObserver(resizeECG).observe($('ecgWrap'));
    resizeECG();
  }

  function resizeECG(size) {
    const o = size && size.w ? size : null, wrap = $('ecgWrap'), W = o ? o.w : wrap.clientWidth, H = o ? o.h : wrap.clientHeight;
    if (!W || !H) return;
    const dpr = o ? o.dpr : Math.min(2, window.devicePixelRatio || 1);
    for (const cv of [ecg.canvas, ecg.grid]) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    // width sets the scale (25 mm/s); spare height goes to taller rows
    const NR = 3 + ui.strips.length;
    const mmCss = Math.min(W / PAPER.w, H / (NR * 27 + 4));
    PAPER.rowH = Math.min(52, Math.max(27, (H / mmCss - 4) / NR));
    PAPER.h = NR * PAPER.rowH + 4;
    const mm = mmCss * dpr;
    ecg.mm = mm; ecg.W = W * dpr; ecg.H = H * dpr; ecg.full = true;
    ecg.ox = (ecg.W - PAPER.w * mm) / 2; ecg.oy = (ecg.H - PAPER.h * mm) / 2;
    // grid aligned to the paper origin, covering the whole canvas
    const g = ecg.grid.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, ecg.W, ecg.H);
    const startX = ecg.ox - Math.ceil(ecg.ox / mm) * mm, startY = ecg.oy - Math.ceil(ecg.oy / mm) * mm;
    const line = (major) => {
      g.beginPath();
      g.strokeStyle = major ? '#ec8fa3' : '#f7d3da'; g.lineWidth = major ? Math.max(1, 0.9 * dpr) : Math.max(0.6, 0.5 * dpr);
      const step = major ? 5 * mm : mm;
      const sx = major ? ecg.ox - Math.ceil(ecg.ox / step) * step : startX, sy = major ? ecg.oy - Math.ceil(ecg.oy / step) * step : startY;
      for (let x = sx; x <= ecg.W; x += step) { g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, ecg.H); }
      for (let y = sy; y <= ecg.H; y += step) { g.moveTo(0, Math.round(y) + 0.5); g.lineTo(ecg.W, Math.round(y) + 0.5); }
      g.stroke();
    };
    if (mm >= 2.2) line(false);
    line(true);
    // calibration pulses and labels
    g.strokeStyle = '#111'; g.lineWidth = Math.max(1.2, 1.1 * dpr); g.fillStyle = '#111';
    g.font = `600 ${Math.max(10, 3.2 * mm)}px "IBM Plex Sans", system-ui, sans-serif`;
    for (let r = 0; r < NR; r++) {
      const y = rowBase(r), x = ecg.ox + 1.5 * mm;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1.5 * mm, y); g.lineTo(x + 1.5 * mm, y - 10 * mm); g.lineTo(x + 6.5 * mm, y - 10 * mm); g.lineTo(x + 6.5 * mm, y); g.lineTo(x + 8 * mm, y); g.stroke();
      const names = r < 3 ? LAYOUT[r] : [ui.strips[r - 3]];
      if (r < 3 || o || isM()) names.forEach((n, c) => g.fillText(n, ecg.ox + (PAPER.left + c * 62.5 + 1.2) * mm, y - 10.5 * mm));   // (a strip's name: a button on this page, stripTags)
      if (r < 3) for (let c = 1; c < 4; c++) {
        const x2 = ecg.ox + (PAPER.left + c * 62.5) * mm;
        g.beginPath(); g.moveTo(x2, y - 3 * mm); g.lineTo(x2, y + 3 * mm); g.stroke();
      }
    }
    if (!o) { if (isM()) $('stripMenu').hidden = true; stripTags(); }
  }
  function rowBase(r) { return ecg.oy + (PAPER.top + PAPER.rowH * r + PAPER.rowH * 0.6) * ecg.mm; }

  // draw samples [t0, t1) of one lead into an x-range, min/max per pixel column
  function trace(ctx, buf, t0, t1, x0, y0, cursor) {
    const mm = ecg.mm, pxPerMs = 0.025 * mm, gain = 10 * mm;
    const cols = Math.max(1, Math.round((t1 - t0) * pxPerMs));
    let pen = false, lastY = 0;
    for (let px = 0; px < cols; px++) {
      const a = t0 + Math.floor(px / pxPerMs), b = Math.min(t1, t0 + Math.floor((px + 1) / pxPerMs));
      let mn = Infinity, mx = -Infinity, first = NaN;
      for (let s = a; s < b; s++) {
        const ahead = (s - cursor + PAGE) % PAGE;
        if (cursor >= 0 && ahead > 0 && ahead < ERASE) continue;           // erase bar ahead of the cursor (none on a saved sheet: cursor −1)
        const v = buf[s]; if (v !== v) continue;
        if (first !== first) first = v;
        if (v < mn) mn = v; if (v > mx) mx = v;
      }
      if (mn === Infinity) { pen = false; continue; }
      const x = x0 + px, yMin = y0 - mx * gain, yMax = y0 - mn * gain, yF = y0 - first * gain;
      if (!pen) { ctx.moveTo(x, yF); pen = true; } else ctx.lineTo(x, yF);
      if (Math.abs(lastY - yMin) < Math.abs(lastY - yMax)) { ctx.lineTo(x, yMin); ctx.lineTo(x, yMax); lastY = yMax; }
      else { ctx.lineTo(x, yMax); ctx.lineTo(x, yMin); lastY = yMin; }
    }
  }

  // The paper is drawn incrementally: each frame restores the grid only over
  // the slice the cursor swept since the last frame (plus the blank gap ahead
  // of it) and draws that slice of every row. Time maps to the same x in every
  // row (the four 2.5-s columns run on at 25 mm/s), so one band covers them all.
  // A full redraw happens only after a resize, a strip change or a new run.
  function drawECG() {
    if (!ecg.mm || (ecg.canvas.isConnected && !ecg.canvas.offsetWidth)) return;   // (phones show it only full screen)
    const ctx = ecg.ctx, mm = ecg.mm;
    if (ecg.export) { ctx.drawImage(ecg.grid, 0, 0); drawRange(ctx, 0, PAGE, -1); return; }   // (a saved sheet: no sweep cursor or erase bar)
    const cursor = Math.floor((S.t + ecg.t0) % PAGE);
    if (ecg.full) {
      ctx.drawImage(ecg.grid, 0, 0);
      drawRange(ctx, 0, PAGE, cursor);
      ecg.full = false;
    } else {
      const last = ecg.lastCursor;
      if (cursor === last) return;
      const back = ui.compare ? cmp.back : 0;   // (a normal beat starts at a P or QRS that ended a few ms ago: that much is drawn again)
      if (back > cursor) { ecg.full = true; drawECG(); return; }
      const a = Math.max(0, cursor > last ? Math.min(last - 3, cursor - back) : last - 3);
      const lap = Math.max(0, a - Math.ceil(80 / mm));   // (drawn from two pixels before the wiped slice: it joins the line already there, with no gap at each frame's seam)
      if (cursor > last) { clearRange(a, cursor + ERASE); drawRange(ctx, lap, cursor + 1, cursor); }
      else { clearRange(a, PAGE); drawRange(ctx, lap, PAGE, cursor); clearRange(0, cursor + ERASE); drawRange(ctx, 0, cursor + 1, cursor); }
      if (cursor + ERASE > PAGE) clearRange(0, cursor + ERASE - PAGE);
    }
    ecg.lastCursor = cursor;
    // sweep cursor (wiped with the next slice)
    const x = ecg.ox + (PAPER.left + cursor * 0.025) * mm;
    ctx.fillStyle = 'rgba(194,48,79,0.18)'; ctx.fillRect(x, ecg.oy, Math.max(2, 0.6 * mm), PAPER.h * mm);
  }
  const xOfT = (t) => ecg.ox + (PAPER.left + t * 0.025) * ecg.mm;
  function clearRange(ta, tb) {
    const x0 = Math.max(0, Math.floor(xOfT(ta))), x1 = Math.min(ecg.W, Math.ceil(xOfT(Math.min(tb, PAGE))) + Math.ceil(0.6 * ecg.mm) + 2);
    if (x1 > x0) ecg.ctx.drawImage(ecg.grid, x0, 0, x1 - x0, ecg.H, x0, 0, x1 - x0, ecg.H);
  }
  function drawRange(ctx, ta, tb, cursor) {
    if (ui.compare && !isM()) strokeRange(ctx, ta, tb, cursor, ecg.nb, NORMAL_BLUE);   // (under the ECG: blue shows only where the two part)
    strokeRange(ctx, ta, tb, cursor, ecg.buf, '#111');
  }
  function strokeRange(ctx, ta, tb, cursor, buf, colour) {
    ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1.1, 0.32 * ecg.mm); ctx.lineJoin = 'round';
    ctx.beginPath();
    tb = Math.min(tb, PAGE);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      const s0 = Math.max(ta, c * 2500), s1 = Math.min(tb, (c + 1) * 2500);
      if (s1 <= s0) continue;
      trace(ctx, buf[LH.LEADS.indexOf(LAYOUT[r][c])], s0, s1, xOfT(s0), rowBase(r), cursor);
    }
    ui.strips.forEach((n, i) => trace(ctx, buf[LH.LEADS.indexOf(n)], ta, tb, xOfT(ta), rowBase(3 + i), cursor));
    ctx.stroke();
  }

  // ---------------------------------------------------------------------------
  // Compare with normal (the ECG's header, on computers; the author, 2026-12-27): a normal heart's beat, recorded and not simulated
  // (src/normalbeat.js), laid in blue under each beat of the ECG. The normal trace is kept all the time (it costs next to nothing),
  // so the button fills the whole page at once, also when paused.
  // ---------------------------------------------------------------------------
  const NORMAL_BLUE = '#2f6fd6';
  const cmp = { beat: null, at: 0, back: 0, k: 0 };
  function initCompare() {
    const el = $('normal-beats'); if (LEARN || PROG_CLINIC || !window.ECGNormalBeat || !el) { $('btnCompare').hidden = true; return; }
    cmp.beat = new window.ECGNormalBeat(JSON.parse(el.textContent));
    $('btnCompare').addEventListener('click', () => {
      ui.compare = !ui.compare; $('btnCompare').setAttribute('aria-pressed', String(ui.compare)); ecg.full = true; compareKey();
    });
  }
  function compareFrame() {
    const nb = cmp.beat; if (!nb || !S || nb.t < 0) return;
    const from = Math.floor(Math.max(Math.min(nb.events(S), cmp.at), nb.t - PAGE + ERASE));   // (whole ms: the trace's samples)
    cmp.back = nb.t - from + 1; if (cmp.back <= 0) return;
    nb.render(from, nb.t, ecg.nb, bufIdx); cmp.at = nb.t + 1;
  }
  // what the blue line is, beside the rhythm strip's name, in the pop-out and on a saved picture
  function compareText() {
    const a = S && S.arrhythmia && !S.arrhythmia.pausedRun ? S.arrhythmia.type : null;
    return !ui.compare ? '' : a === 'vf' || a === 'tdp' ? `No normal beat to match in ${a === 'vf' ? 'VF' : 'torsades'}` : 'Normal heart, same rhythm';
  }
  function compareKey() {
    const t = compareText(); if (t === cmp.text) return; cmp.text = t;
    $('cmpKey').hidden = !t; $('cmpKey').lastChild.textContent = t; $('cmpKey').classList.toggle('none', /^No /.test(t));
  }

  // ---------------------------------------------------------------------------
  // Interpretation banner (ground truth from the simulator + measurements)
  // ---------------------------------------------------------------------------
  // The rhythm statement is the simulator's ground truth (which pacemaker
  // fired, which blocks are active, which beats were stimulated); intervals
  // and the axis are measured from the simulated activation and ECG.
  // A change restarts acquisition: "Acquiring…" for a full strip (ACQ_MS of
  // simulated time), then the reading. Outside that window a reading that
  // cannot be made (too few beats) keeps the last one instead of flickering.
  function showAcquiring() { $('rhythm').textContent = 'Acquiring…'; $('chips').innerHTML = ''; $('findings').innerHTML = ''; syncAcq(); }
  // the bar beside "Acquiring…" fills over the strip's ten seconds (simulated time: slower at a slow speed, still when paused)
  function syncAcq() {
    const r = $('rhythm'), on = r.textContent === 'Acquiring…'; r.classList.toggle('acq', on);
    if (on) r.style.setProperty('--acq', (100 * Math.max(0, Math.min(1, 1 - (ui.acqUntil - (S ? S.t : 0)) / ACQ_MS))).toFixed(1) + '%');
  }
  function markChange() { if (!S) return; ui.acqUntil = S.t + ACQ_MS; showAcquiring(); }
  function interpret() { readEcg(); syncAcq(); }
  function readEcg() {
    syncEscapeCtl();
    const arr = S.arrhythmia ? S.arrhythmia.type : null;
    if (arr === 'vf') {
      $('rhythm').textContent = 'Ventricular fibrillation';
      $('chips').innerHTML = '<span class="chip flag"><em>QRS</em>none</span>'; $('findings').innerHTML = '';
      ui.snap = { rhythm: $('rhythm').textContent, arr: 'vf', B: S.blocks, findings: [] }; if (ui.tab === 'learn') renderLearn(); return;
    }
    if (S.t < ui.acqUntil) { if ($('rhythm').textContent !== 'Acquiring…') showAcquiring(); return; }
    const V = S.log.vent.filter((b) => S.t > b.repEnd + 60), Aa = S.log.atrial;
    // no QRS for 6 s (sinus arrest or complete block with the escapes off): asystole, or ventricular standstill when P
    // waves go on (the reading needs two beats, so it stayed on "Acquiring…")
    if (!S.log.vent.some((v) => v.on > S.t - 6000)) {
      const pw = Aa.some((a) => a.on > S.t - 6000);
      $('rhythm').textContent = arr === 'af' || arr === 'flutter' ? `${arr === 'af' ? 'Atrial fibrillation' : 'Atrial flutter'} with no QRS: ventricular standstill (complete AV block, no escape rhythm)` : pw ? 'P waves with no QRS: ventricular standstill (complete AV block, no escape rhythm)' : 'Asystole (sinus arrest, no escape rhythm)';
      $('chips').innerHTML = '<span class="chip flag"><em>QRS</em>none</span>'; $('findings').innerHTML = '';
      ui.snap = { rhythm: $('rhythm').textContent, arr: null, B: S.blocks, findings: [] }; if (ui.tab === 'learn') renderLearn(); return;
    }
    if (V.length < 2) return;
    // (with repeating PVCs or PACs the measurements are of the rhythm's own beats)
    const early = S.ectopy ? S.stimLog.filter((x) => x.captured && !x.paced) : [], own = (v) => !early.some((x) => (x.kind === 'atrial' ? x.t < v.on - 40 && x.t > v.on - 400 : Math.abs(x.t - v.on) < 60));
    let vi = V.length - 1; if (S.ectopy) { while (vi > 0 && !own(V[vi])) vi--; if (!own(V[vi]) || vi < 1) vi = V.length - 1; }
    const vb = V[vi];
    // orthodromic AVRT: every beat returns to the atria through the pathway
    const apWin = (S.apLog || []).filter((x) => x.t > S.t - 3000);
    const escRun = S.fireLog.filter((f) => f.t > S.t - 3000 && ['junctional', 'ventricular', 'idioventricular'].includes(f.name)).length >= 2;   // (a junctional or ventricular focus that runs back up the pathway is no re-entry)
    const avrt = S.ap && !escRun && apWin.filter((x) => x.dir === 'retrograde').length >= 4 && !apWin.some((x) => x.dir === 'antegrade');
    // typical AVNRT: every beat returns to the atria up the fast pathway
    const avnrt = !arr && !avrt && S.dualAVN && (S.retroLog || []).filter((x) => x.t > S.t - 3000).length >= 4;
    const anti = !arr && !avrt && antidromicNow(S.t - 3000);
    // (an ectopic atrial rhythm, WAP, MAT and atrial tachycardia have P waves: conduction, findings and rates are read as in sinus rhythm; the audit of Round 110)
    const pWave = arr === 'ectopic' || arr === 'mat', tachy = avrt || avnrt || anti || (!pWave && arr);
    // window: the last few seconds, never reaching back past a change of rhythm (start, shock)
    const since = (S.rhythmChangedAt || -1e9) + 400;
    const recent = V.filter((b) => b.on > Math.max(since, S.t - (tachy && arr !== 'af' && arr !== 'flutter' ? 3000 : 10000)));
    if (recent.length < 2) {
      if (S.adenosine && S.t < S.adenosine.end) { $('rhythm').textContent = 'Transient AV block (adenosine)'; $('chips').innerHTML = ''; $('findings').innerHTML = ''; }
      return;                                                   // otherwise keep the last reading
    }
    const rrs = recent.slice(1).map((b, i) => b.on - recent[i].on);
    const RR = rrs.length ? rrs.reduce((a, c) => a + c, 0) / rrs.length : vb.on - V[V.length - 2].on, rate = 60000 / RR;
    const aRecent = Aa.filter((a) => a.on > Math.max(since, S.t - (tachy ? 3000 : 10000)));
    const aRate = aRecent.length > 1 ? 60000 * (aRecent.length - 1) / (aRecent[aRecent.length - 1].on - aRecent[0].on) : 0;
    const prOf = (v) => { const a = Aa.filter((x) => x.on < v.on - 40 && x.on > v.on - 480).pop(); return a ? v.on - a.on : null; };
    // the beats that come from an escape focus, and where the beat measured comes from: a ventricular beat (an escape, a paced one, VT, down the pathway alone) is not read for a bundle branch block or an infarct
    const fromEsc = (v, names = ['junctional', 'ventricular', 'idioventricular']) => S.fireLog.some((f) => names.includes(f.name) && f.t > v.on - 160 && f.t <= v.on + 1);
    const escMost = recent.filter((v) => fromEsc(v)).length > recent.length / 2;
    const vBeat = anti || arr === 'vt' || arr === 'tdp' || fromEsc(vb, ['ventricular', 'idioventricular']) || S.stimLog.some((x) => x.paced && x.captured && x.kind === 'ventricular' && x.t > vb.on - 60 && x.t <= vb.on + 5);
    const PRs = recent.filter((v) => (!S.ectopy || own(v)) && !fromEsc(v)).map(prOf).filter((x) => x !== null);
    const PR = escMost || fromEsc(vb) ? null : prOf(vb);
    const prVar = PRs.length > 1 && Math.max(...PRs) - Math.min(...PRs) > 25, prLong = PR !== null && PR > 200 && (!prVar || Math.min(...PRs) > 200);
    const E = S.beatEnds(vb), QRS = E.last - vb.on + 4;
    const lastRR = S.ectopy && !arr ? 60000 / ui.rate : vb.on - V[Math.max(0, vi - 1)].on;
    // QT by the tangent method, as read off paper: the steepest downslope of the
    // T wave extended to the baseline, in II and V5 (the later end counts);
    // falls back to the end of repolarisation when the T wave is flat
    const qtT = qtTangent(vb, E), rep = E.repEnd - vb.on, QT = !qtT || qtT < rep - 60 ? rep + 20 : Math.min(qtT, rep + 110), QTc = QT / Math.cbrt(Math.max(lastRR, 300) / 1000);   // Fridericia (Bazett over-corrects at fast rates)
    // QRS axis as read off paper, and as Training and the blind reader take it: R minus S in I and aVF, against the level at
    // the QRS onset, aVF scaled by 2/√3 (its lead vector is shorter). (Until claude/redesign-1 round 14: areas, unscaled,
    // which read LAFB as −34° and RBBB + LPFB as a normal axis.) With RBBB the delayed terminal RV forces are excluded
    // (clinical convention: first 60 ms of the QRS).
    const B = S.blocks;
    const escapeOnly = B.RBB && (B.LBB || (B.LAF && B.LPF)) || (B.HIS && B.HIS.type === 'complete') || (B.AVN && B.AVN.type === 'complete');
    const axisWin = B.RBB && !vBeat && !B.LBB && !escapeOnly && QRS >= 110 ? 60 : QRS;
    const t0 = Math.floor(vb.on), net = (k) => { const z = ecg.buf[k][bufIdx(t0)]; let hi = 0, lo = 0; for (let t = t0; t <= Math.ceil(vb.on + axisWin); t++) { const y = ecg.buf[k][bufIdx(t)] - z; hi = Math.max(hi, y); lo = Math.min(lo, y); } return hi + lo; };
    let axis = Math.round(Math.atan2(net(5) * 2 / Math.sqrt(3), net(0)) * 180 / Math.PI);
    // Isolated RBBB leaves the LV forces, and so the frontal axis, unchanged;
    // in this model the missing early RV forces still tilt the first 60 ms,
    // so the axis shown is that of the heart's own conducted (LV) beat.
    const plain = !Object.keys(B).length && !S.arrhythmia && !S.ap && !S.insults.length;
    if (plain && V.length > 2) ui.normalAxis = axis;
    const rbbOnly = B.RBB && !vBeat && QRS >= 105 && !B.LBB && !B.LAF && !B.LPF && !escapeOnly && !S.ap && !S.insults.length;
    if (rbbOnly && ui.normalAxis !== undefined) axis = ui.normalAxis;

    // the rate of the rhythm's own beats, without extra beats, and its name by it: kept while the rate is within 4/min of the limit (AF at about 60 changed its name every second or two)
    const ownRR = rrs.filter((x, i) => !S.ectopy || (own(recent[i]) && own(recent[i + 1]))), fewOwn = S.ectopy && ((ui.ect === 'v1' && recent.some((v) => !own(v))) || ownRR.length < 3), ownRate = fewOwn ? ui.rate : ownRR.length > 1 ? 60000 * ownRR.length / ownRR.reduce((a, c) => a + c, 0) : rate;
    const band = (k, x) => {
      const at = (y) => (k === 'mat' ? (y > 100 ? 1 : 0) : y < 60 ? -1 : y > 100 ? 1 : 0), was = ui.band, v = at(x);
      if (was && was.k === k && was.S === S && was.from === S.rhythmChangedAt && was.rate === ui.rate && was.v !== v && (at(x + 4) === was.v || at(x - 4) === was.v)) return was.v;
      ui.band = { k, S, from: S.rhythmChangedAt, rate: ui.rate, v }; return v;
    };

    // ---- rhythm (ground truth)
    const recentFires = S.fireLog.filter((f) => f.t > S.t - 10000);
    const fired = (name) => recent.some((v) => recentFires.some((f) => f.name === name && f.t > v.on - 160 && f.t <= v.on + 1));
    const stims = S.stimLog.filter((x) => x.captured && !x.paced && x.t > S.t - 10000);   // (a pacemaker's pulses are not ectopic beats)
    const nPVC = stims.filter((x) => x.kind === 'ventricular').length;
    // a PAC with no QRS within 450 ms was blocked in the AV node (non-conducted PAC)
    const pacs = stims.filter((x) => x.kind === 'atrial' && x.t < S.t - 450);
    const nBlockedPAC = pacs.filter((x) => !S.log.vent.some((v) => v.on > x.t + 40 && v.on < x.t + 450)).length;
    const nPAC = stims.filter((x) => x.kind === 'atrial').length - nBlockedPAC;
    const sinusLabel = (r) => r < 60 ? 'Sinus bradycardia' : r > 100 ? 'Sinus tachycardia' : 'Normal sinus rhythm';
    // complete AV block at any level: AV node, His, or every ventricular route
    // (RBB + LBB, or RBB + both left fascicles = bilateral/trifascicular block)
    const distal = B.RBB && (B.LBB || (B.LAF && B.LPF));
    const sevFull = (b, k) => b && b.type === 'severity' && b.s >= S.P[k];
    // (WPW: the pathway carries every beat past a block of the AV node, the His bundle or the branches, so the ECG shows no AV block: sinus rhythm with WPW)
    const byPath = !!S.ap && !avrt && !avnrt && apWin.some((x) => x.dir === 'antegrade');
    const avComplete = !byPath && ((B.AVN && B.AVN.type === 'complete') || (B.HIS && B.HIS.type === 'complete') || distal || sevFull(B.AVN, 'avnSevComplete') || sevFull(B.HIS, 'hisSevComplete'));
    // graded AV conduction (the sliders): the degree is read from the beats, as on paper. Every P in the last 10 s
    // (before the last 0.7 s): conducted if a QRS follows within 650 ms and before the next P; then 2:1 (alternate P's
    // blocked), high-grade (two in a row blocked), Mobitz I (the PR before a blocked P longer than after it by > 25 ms) or
    // Mobitz II (a constant PR around the blocked P's)
    let sevPattern = null;
    const atrialName = arr === 'ectopic' ? (ui.rate > 100 ? 'Atrial tachycardia' : 'Ectopic atrial rhythm') : arr === 'mat' ? (band('mat', ownRate) ? 'Multifocal atrial tachycardia' : 'Wandering atrial pacemaker') : null, base = atrialName || 'Sinus rhythm';
    if (((B.AVN && B.AVN.type === 'severity') || (B.HIS && B.HIS.type === 'severity')) && !avComplete && (!arr || pWave) && !byPath) {
      // (an early atrial beat that is not conducted, and a P wave hidden behind a PVC, are no AV block: they part the strip, and each part is read by itself)
      const byExtra = (a) => S.stimLog.some((x) => x.captured && !x.paced && (x.kind === 'atrial' ? a.on >= x.t - 5 && a.on < x.t + 60 : a.on > x.t - 250 && a.on < x.t + 450));
      const As = Aa.filter((a) => a.on > Math.max(since, S.t - 10000) && a.on < S.t - 700);
      const pr = As.map((a, i) => { const nx = As[i + 1] ? As[i + 1].on : a.on + 2000, v = S.log.vent.find((q) => q.on > a.on + 60 && q.on < Math.min(a.on + 650, nx + 60)); return v ? v.on - a.on : null; });
      As.forEach((a, i) => { if (pr[i] === null && byExtra(a)) pr[i] = undefined; });
      const drops = pr.map((x, i) => (x === null ? i : -1)).filter((i) => i >= 0);
      if (drops.length && As.length >= 4) {
        const alt = drops.length >= 2 && pr.every((x, i) => x === undefined || ((pr[i - 1] === undefined || (x === null) !== (pr[i - 1] === null)) && (pr[i + 1] === undefined || (x === null) !== (pr[i + 1] === null))));
        const run = drops.some((i, k) => k > 0 && i - drops[k - 1] === 1);
        const steps = drops.filter((i) => pr[i - 1] != null && pr[i + 1] != null).map((i) => pr[i - 1] - pr[i + 1]);
        sevPattern = alt ? `${base} with 2:1 AV block` : run ? `${base} with high-grade AV block`
          : steps.length && steps.reduce((x, y) => x + y, 0) / steps.length > 25 ? `${base} with 2nd-degree AV block, Mobitz I (Wenckebach)` : `${base} with 2nd-degree AV block, Mobitz II`;
      }
    }
    let rhythm;
    const vr = Math.round(rate), ownMean = ownRR.length ? ownRR.reduce((a, c) => a + c, 0) / ownRR.length : RR, rrSd = ownRR.length > 2 ? Math.sqrt(ownRR.reduce((a, c) => a + (c - ownMean) ** 2, 0) / ownRR.length) : 0;
    const flutterCl = arr === 'flutter' && S.drivers[0] && S.drivers[0].cls.length ? S.drivers[0].cls.reduce((a, c) => a + c, 0) / S.drivers[0].cls.length : 0;
    const pre = (arr === 'af' || arr === 'flutter') && S.ap && apWin.some((x) => x.dir === 'antegrade');
    // (enlarged atria: the wandering foci can start a circuit, and what is on the paper is then a flutter)
    const aCl = arr === 'mat' ? aRecent.slice(-9).map((a, i, l) => (i ? a.on - l[i - 1].on : 0)).slice(1) : [], circ = aCl.length === 8 && Math.max(...aCl) < 260 && Math.max(...aCl) - Math.min(...aCl) < 30;
    if (circ && !avComplete) { const n = ownMean * 8 / aCl.reduce((a, c) => a + c, 0); rhythm = `Atrial flutter with ${rrSd < 25 && Math.abs(n - Math.round(n)) < 0.2 ? Math.round(n) + ':1' : 'variable'} AV conduction`; }
    else if ((arr === 'af' || arr === 'flutter' || pWave) && avComplete) rhythm = `${atrialName || (arr === 'af' ? 'Atrial fibrillation' : 'Atrial flutter')} with complete AV block${distal ? (B.LBB ? ' (bilateral bundle branch block)' : ' (trifascicular block)') : ''} and ${escName(fired('idioventricular') || fired('ventricular') ? 'ventricular' : 'junctional')}`;
    else if (arr === 'af') {
      const v = band('af', ownRate);
      rhythm = pre ? 'Pre-excited atrial fibrillation' : `Atrial fibrillation with ${v < 0 ? 'slow' : v > 0 ? 'rapid' : 'controlled'} ventricular response`;
    } else if (arr === 'flutter') {
      const ar = flutterCl ? 60000 / flutterCl : 0, ratio = ar ? ar * ownMean / 60000 : 0, fixed = rrSd < 25 && Math.abs(ratio - Math.round(ratio)) < 0.2;
      rhythm = `${pre ? 'Pre-excited atrial' : 'Atrial'} flutter${fewOwn ? '' : ` with ${fixed ? Math.round(ratio) + ':1' : 'variable'} AV conduction`}`;   // (bigeminy: no two flutter beats in a row)
    } else if (pWave) rhythm = byPath ? atrialName : B.AVN && B.AVN.type === 'wenckebach' ? `${base} with 2nd-degree AV block, Mobitz I (Wenckebach)` : B.AVN && B.AVN.type === 'two-to-one' ? `${base} with 2:1 AV block` : B.HIS && B.HIS.type === 'mobitz2' ? `${base} with 2nd-degree AV block, Mobitz II` : sevPattern || atrialName;
    else if (arr === 'vt') rhythm = 'Monomorphic ventricular tachycardia';
    else if (arr === 'tdp') rhythm = 'Torsades de pointes';
    else if (avnrt) rhythm = 'AVNRT';
    else if (avrt) rhythm = 'Orthodromic AVRT';
    else if (anti) rhythm = 'Antidromic AVRT';
    // (the escape at the rate set: escape, accelerated, or none at all: the escape sliders' far left)
    else if (B.SAN && B.SAN.type === 'arrest') rhythm = !recent.length && S.t - since > 3000 ? 'Sinus arrest with no escape rhythm (asystole)' : `Sinus arrest with ${escName(fired('ventricular') || fired('idioventricular') ? 'ventricular' : 'junctional')}`;
    else if (avComplete) {
      const esc = fired('idioventricular') || fired('ventricular') ? 'ventricular' : 'junctional';
      const level = distal && !(B.HIS && B.HIS.type === 'complete') && !(B.AVN && B.AVN.type === 'complete')
        ? (B.LBB ? ' (bilateral bundle branch block)' : ' (trifascicular block)') : '';
      rhythm = !recent.length && S.t - since > 3000 ? `Complete AV block${level} with no escape rhythm (ventricular standstill)` : `Complete AV block${level} with ${escName(esc)}`;
    } else if (B.SAN && B.SAN.type === 'pauses') rhythm = `Sinus rhythm with recurrent sinus pauses${fired('junctional') ? ' and junctional escape beats' : fired('ventricular') || fired('idioventricular') ? ' and ventricular escape beats' : ''}`;
    else if (B.SAN && B.SAN.type === 'pause' && S.t < S.sinusPauseUntil + 6000) rhythm = `Sinus rhythm with sinus pause${fired('junctional') ? ' and junctional escape beats' : ''}`;
    else if (B.SAN && B.SAN.type === 'sa-exit') rhythm = `Sinus rhythm with 2nd-degree SA exit block (${B.SAN.n || 3}:${(B.SAN.n || 3) - 1})`;
    else if (byPath) rhythm = S.sinusArr ? 'Sinus arrhythmia' : sinusLabel(S.ectopy ? ui.rate : aRate || rate);
    else if (B.AVN && B.AVN.type === 'wenckebach') rhythm = 'Sinus rhythm with 2nd-degree AV block, Mobitz I (Wenckebach)';
    else if (B.AVN && B.AVN.type === 'two-to-one') rhythm = 'Sinus rhythm with 2:1 AV block';
    else if (B.HIS && B.HIS.type === 'mobitz2') rhythm = 'Sinus rhythm with 2nd-degree AV block, Mobitz II';
    else if (sevPattern) rhythm = sevPattern;
    else if (fired('junctional')) rhythm = escName('junctional').replace(/^./, (c) => c.toUpperCase());
    else if (fired('ventricular') || fired('idioventricular')) rhythm = escName('ventricular').replace(/^./, (c) => c.toUpperCase());
    else rhythm = S.sinusArr ? (ownRate < 60 ? 'Sinus bradycardia with sinus arrhythmia' : ownRate > 100 ? 'Sinus tachycardia with sinus arrhythmia' : 'Sinus arrhythmia') : sinusLabel(S.ectopy ? ui.rate : aRate || rate);
    // (a partial AV node or His block with escape beats (armed in the simulator, 2026-12-12): named with the block as complete
    // block names its escape; fewer than half the beats from the escape: "… and <kind> escape beats", as the sinus pauses name
    // theirs)
    // (when the escape drives most beats, the P–QRS pattern no longer shows the block's degree: "High-grade AV block with …")
    const gradedBlk = (k) => B[k] && B[k].type === 'severity';
    if (!avComplete && !byPath && (!arr || pWave) && (gradedBlk('AVN') || gradedBlk('HIS') || /AV block/.test(rhythm)) && recent.length) {
      const escN = (n) => recent.filter((v) => recentFires.some((f) => f.name === n && f.t > v.on - 160 && f.t <= v.on + 1)).length;
      const nv = escN('ventricular') + escN('idioventricular'), nj = escN('junctional'), kind = nv >= nj ? 'ventricular' : 'junctional';
      if (nv + nj >= Math.max(1, recent.length / 2)) rhythm = atrialName ? `${atrialName} with high-grade AV block and ${escName(kind)}` : `High-grade AV block with ${escName(kind)}`;
      else if (nv + nj && /AV block/.test(rhythm)) rhythm = `${rhythm} and ${kind} escape beats`;
    }
    { // (graded AV conduction: what each slider is producing, for the Active blocks list)
      const graded = ['AVN', 'HIS'].filter((k) => B[k] && B[k].type === 'severity');
      if (graded.length) {
        const deg = sevPattern ? (/Mobitz I \(/.test(sevPattern) ? '2nd-degree, Mobitz I (Wenckebach)' : /Mobitz II/.test(sevPattern) ? '2nd-degree, Mobitz II' : /2:1/.test(sevPattern) ? '2nd-degree, 2:1' : 'high-grade')
          : avComplete ? '3rd-degree (complete)' : prLong && !tachy ? '1st-degree' : null;
        const moved = deg !== ui.avDegree || PR !== ui.avPR;
        if (deg !== ui.avDegree) { ui.avDegree = deg; drawBlockChips(); }
        ui.avPR = PR; if (moved) syncAvSliders();   // (the sliders name what they are producing: the PR, or the degree read)
      } else if (ui.avDegree) { ui.avDegree = null; ui.avPR = null; syncAvSliders(); }
    }
    if (!byPath && (B.AVN && B.AVN.type === 'first') || ((!B.AVN || B.AVN.type === 'severity') && !byPath && !sevPattern && !avComplete && !tachy && prLong)) rhythm += `${/ with /.test(rhythm) ? ' and' : ' with'} 1st-degree AV block`;
    // an implanted pacemaker (the Devices tab): the paced beats name the rhythm (a ventricular pulse at the QRS onset, an
    // atrial pulse before it); a paced QRS is not read for bundle branch block
    let pacedV = 0, pacedA = 0;
    if (ui.device && recent.length) {
      const pl = S.stimLog.filter((x) => x.paced && x.captured && x.t > S.t - 10500);
      const mine = recent.filter((v) => !S.ectopy || own(v));
      for (const v of mine) {
        if (pl.some((x) => x.kind === 'ventricular' && x.t > v.on - 60 && x.t <= v.on + 5)) pacedV++;
        if (pl.some((x) => x.kind === 'atrial' && x.t > v.on - 450 && x.t < v.on - 40)) pacedA++;
      }
      const cf = devCfg(ui.device), n = Math.max(1, mine.length), fV = pacedV / n, fA = pacedA / n, mode = cf.mode + ' ' + (cf.lowerRate || 60);
      const pr = fV >= 0.5 && fA >= 0.5 ? 'AV sequential paced rhythm' : fV >= 0.5 ? (/^(DDD|VDD|AAI)/.test(cf.mode) && !arr ? 'Atrial-sensed ventricular paced rhythm' : 'Ventricular paced rhythm') : fA >= 0.5 ? 'Atrial paced rhythm' : null;
      const biv = cf.lvLead && (cf.crtPace || 'BiV') === 'BiV';   // (a CRT-P pacing both ventricles)
      if (pr) rhythm = `${biv && fV >= 0.5 ? pr.replace('ventricular paced', 'biventricular paced').replace('AV sequential paced', 'AV sequential biventricular paced') : pr} (${mode})`;
      else if (pacedV || pacedA) rhythm += ` with intermittent ${pacedV ? 'ventricular' : 'atrial'} pacing (${mode})`;
      // (a fault set on the device, named when its pulses show it: pulses with no capture, or pulses at all for the sensing faults)
      if (ui.devFx && S.stimLog.some((x) => x.paced && x.t > S.t - 10500)) rhythm += `, ${DEV_FX[ui.devFx][1]}`;   // (a pulse that does not capture is not logged, so the fault is named from the setting once the device is pacing)
      if (fV >= 0.5) pacedV = -1;   // (mostly paced: no bundle branch reading)
    }
    // ventricular conduction
    const iv = [];
    // (not on ventricular beats; behind a complete block the junctional escape goes down the blocked branch; a block the QRS does not show is not named: an old proximal RCA infarct takes the right ventricle with it)
    if (pacedV >= 0 && !vBeat && !(avComplete && distal) && !((B.LBB || (B.RBB && B.RBB.type !== 'delay')) && QRS < 105)) {
      if (B.LBB) iv.push('left bundle branch block');
      else {
        if (B.RBB && B.LAF) iv.push('bifascicular block (RBBB + LAFB)');
        else if (B.RBB && B.LPF) iv.push('bifascicular block (RBBB + LPFB)');
        else {
          if (B.RBB) iv.push(B.RBB.type === 'delay' ? 'incomplete right bundle branch block' : 'right bundle branch block');
          if (B.LAF) iv.push('left anterior fascicular block');
          if (B.LPF) iv.push('left posterior fascicular block');
        }
      }
    }
    if (iv.length) rhythm += `; ${iv.join(', ')}`;
    const ect = [];
    if (nPAC) ect.push(`${nPAC} PAC${nPAC > 1 ? 's' : ''}`);
    if (nBlockedPAC) ect.push(`${nBlockedPAC} non-conducted PAC${nBlockedPAC > 1 ? 's' : ''}`);
    if (nPVC) ect.push(`${nPVC} PVC${nPVC > 1 ? 's' : ''}`);
    if (S.adenosine && S.t >= S.adenosine.start) rhythm += '; transient AV block (adenosine)';
    if (S.ectopy && ui.ect && (nPVC || nPAC || nBlockedPAC)) rhythm += `${/ with /.test(rhythm) ? ' and' : ' with'} ${ECT[ui.ect][1]}${nBlockedPAC && !nPAC && !nPVC ? ' (not conducted)' : ''}`;
    else if (ect.length && !tachy) rhythm += ` with ${ect.join(' and ')}`;

    const axisTxt = axis < -90 ? 'extreme axis deviation' : axis < -30 ? 'left axis deviation' : axis > 90 ? 'right axis deviation' : 'normal axis';   // (beyond −90°, to ±180°: the northwest quadrant, as Training names it)
    $('rhythm').textContent = rhythm;
    const chip = (k, v, flag) => `<span class="chip${flag ? ' flag' : ''}"><em>${k}</em>${v}</span>`;
    const tracked = ui.device && ['dual', 'crtp', 'icdDual', 'crtd'].includes(ui.device.type) && pacedV < 0;   // (a dual-chamber pacemaker paces the ventricles after each P: AV association restored)
    const dissociated = (!tachy || (avComplete && arr === 'af')) && !tracked && aRecent.length > 1 && (avComplete || Math.abs(aRate - rate) > 4);
    $('chips').innerHTML = [
      chip(dissociated || ((arr === 'af' || arr === 'flutter') && avComplete) ? 'Ventricular' : 'Rate', `${Math.round(rate)} bpm`, rate < 60 || rate > 100),
      dissociated && aRate ? chip('Atrial', `${Math.round(aRate)} bpm`, aRate < 60 || aRate > 100) : '',
      arr === 'af' ? chip('Atrial', 'fibrillatory', true) : arr === 'flutter' && flutterCl ? chip('Atrial', `${Math.round(60000 / flutterCl)}/min`, true) : '',
      arr === 'af' || arr === 'flutter' || arr === 'vt' || arr === 'tdp' ? '' : avrt ? chip('RP', (() => { const a = Aa.find((x) => x.on > vb.on); return a ? `${Math.round(a.on - vb.on)} ms (retrograde P)` : '—'; })()) : tracked ? chip('AV', PR !== null ? `${Math.round(PR)} ms (paced)` : '—') : chip('PR', avComplete ? (aRecent.length > 1 ? 'dissociated' : '—') : escMost ? '—' : prVar ? `${Math.round(Math.min(...PRs))}–${Math.round(Math.max(...PRs))} ms` : PR !== null ? `${Math.round(PR)} ms` : '—', !avComplete && PR !== null && (PR > 200 || PR < 120 || prVar)),
      arr === 'tdp' ? '' : chip('QRS', `${Math.round(QRS)} ms`, QRS >= 120),   // (torsades: one QRS runs into the next)
      arr === 'tdp' ? '' : chip('QT/QTcF', `${Math.round(QT)}/${Math.round(QTc)} ms`, QTc > 450),
      arr === 'tdp' ? '' : chip(rbbOnly && ui.normalAxis !== undefined ? 'Axis (LV forces)' : axisWin === 60 ? 'Axis (first 60 ms)' : 'Axis', `${axis > 0 ? '+' : ''}${axis}° · ${axisTxt}`, axis < -30 || axis > 90),
    ].join('');
    const f = tachy && arr !== 'af' ? (vBeat ? [] : structFindings(vb, false).filter((x) => /hypertrophy|yperkalemia/.test(x)).map((x) => x.replace(' with strain', ''))) : structFindings(vb, vBeat).concat(vBeat ? [] : ischFindings(vb));   // (AF: on the mean of its last beats; flutter and the fast re-entry rhythms: their waves lie on the ST and T, so only what the QRS shows, and hyperkalaemia)
    $('findings').innerHTML = f.map((x, i) => `<li${i === 0 && x.head ? ' class="head"' : ''}>${x.text || x}</li>`).join('');
    ui.snap = { rhythm, arr, rate, aRate, PR, PRs, prVar, QRS, QT, QTc, axis, axisTxt, axisWin, rbbOnly, rrSd, RR, tachy, avComplete, distal, avnrt, avrt, anti,
      B, nPAC, nPVC, nBlockedPAC, flutterCl, dissociated, escape: fired('junctional') ? 'junctional' : fired('ventricular') || fired('idioventricular') ? 'ventricular' : '',
      iv: iv.length > 0, findings: f.map((x) => x.text || x) };
    if (ui.tab === 'learn') renderLearn();
  }

  // ---------------------------------------------------------------------------
  // Learn tab: how to read the ECG on screen, generated from the current state
  // and the interpreter's own measurements (ui.snap)
  // ---------------------------------------------------------------------------
  const TEACH = {
    sinus: { t: 'Sinus rhythm', f: ['A P wave before every QRS, upright in I, II and aVF and inverted in aVR (the impulse starts high in the right atrium and spreads down and to the left).', 'Constant PR interval, 120–200 ms.', 'Rate 60–100 bpm (below 60 sinus bradycardia, above 100 sinus tachycardia); the name follows the P waves, not the rate.'], p: ['A sinus P is upright in II: if P is inverted in II, III and aVF the rhythm is not sinus (ectopic atrial or junctional).'] },
    af: { t: 'Atrial fibrillation', f: ['No P waves: a wavy or flat baseline of fibrillatory (f) waves, often clearest in V1 and II.', 'Irregularly irregular RR intervals with no repeating pattern.', 'Narrow QRS unless there is bundle branch block or pre-excitation.'], p: ['A fast AF can look regular at a glance: measure several RR intervals.', 'AF with WPW gives broad, bizarre, very fast beats (pre-excited AF): AV-nodal blockers are dangerous there.'] },
    flutter: { t: 'Atrial flutter', f: ['Sawtooth flutter (F) waves, about 300/min, best seen in II, III, aVF (negative in typical counterclockwise flutter) and V1.', 'Fixed AV conduction gives a regular rhythm: 2:1 (≈150 bpm), 3:1, 4:1; variable conduction gives an irregular one.'], p: ['2:1 flutter at 150 bpm hides every other F wave in the QRS or T: suspect it whenever a regular narrow tachycardia runs at ~150.', 'Adenosine slows the ventricular response and unmasks the F waves; it does not stop flutter.'] },
    ectopic: { t: 'Ectopic atrial rhythm', f: ['A P wave before each QRS but with an abnormal axis: here inverted in II, III and aVF (low right-atrial focus).', 'PR often short (the focus lies close to the AV node); P shape constant, unlike MAT.'], p: ['Inverted inferior P waves with a short PR can also be junctional rhythm with retrograde P: in junctional rhythm the PR is usually < 120 ms or the P falls after the QRS.'] },
    mat: { t: 'Wandering atrial pacemaker / multifocal atrial tachycardia', f: ['At least three different P-wave shapes in one lead, each followed by a QRS.', 'Varying PR and RR intervals: irregular. Rate below 100: wandering atrial pacemaker (WAP); above 100: multifocal atrial tachycardia (MAT). Set the rate with the slider.'], p: ['Easily mistaken for AF: look for a distinct P before every QRS. Classically seen in severe lung disease.'] },
    at: { t: 'Atrial tachycardia', f: ['Regular, over 100 bpm, with one P wave before each QRS and a flat baseline between the P waves.', 'The P wave has an abnormal axis: here inverted in II, III and aVF (low right-atrial focus). At faster rates it sits on the T wave before it.'], p: ['Sinus tachycardia has upright P waves in II and speeds up gradually; atrial flutter has continuous sawtooth waves.', 'Adenosine blocks the AV node and shows the P waves, often without ending the tachycardia.'] },
    avnrt: { t: 'AVNRT', f: ['Regular narrow-complex tachycardia, typically 140–180 bpm, starting abruptly (often after a PAC with a long PR).', 'No visible P before the QRS: the retrograde P is buried in the QRS or seen as a pseudo-r′ in V1 / pseudo-S in II.'], p: ['Adenosine (or vagal manoeuvres) terminates it, unlike atrial flutter or atrial tachycardia.'] },
    antidromic: { t: 'Antidromic AVRT', f: ['Regular wide-complex tachycardia, often 150–250 bpm, with a fully pre-excited QRS: the ventricles are activated down the accessory pathway and the impulse returns to the atria up the AV node.', 'The QRS looks like a maximally pre-excited sinus beat; P waves are hidden or follow the QRS.'], p: ['On a single ECG it cannot be told from VT: treat a regular wide-complex tachycardia as VT until proven otherwise.', 'Here: a pathway that conducts only from atrium to ventricle, the circuit started by a ventricular premature beat.'] },
    avrt: { t: 'Orthodromic AVRT', f: ['Regular narrow-complex tachycardia, typically faster than AVNRT (often above 200 bpm); retrograde P after the QRS with RP > 70 ms (the impulse returns up the accessory pathway).', 'In sinus rhythm the same patient may show pre-excitation (short PR, delta wave).'], p: ['A rate above 200 bpm and RP > 70 ms favour AVRT over typical AVNRT (140–180 bpm, the P hidden in the QRS).'] },
    tdp: { t: 'Torsades de pointes', f: ['Polymorphic VT (often 200–250/min) whose QRS axis twists around the baseline: the complexes grow, shrink and change polarity in spindles every 5–20 beats.', 'It arises on a long QT (congenital, drugs, low potassium or magnesium, bradycardia), typically after a short–long–short sequence of beats.', 'Here: one ventricular focus that moves a step every beat around the left ventricle, between apex and base, so the activation direction turns through a full circle.'], p: ['Treatment differs from monomorphic VT: magnesium, raise the heart rate (pacing, isoprenaline), correct potassium, stop QT-prolonging drugs; defibrillate if it does not stop.', 'Runs often stop on their own and recur; it can degenerate into VF.'] },
    vt: { t: 'Ventricular tachycardia', f: ['Regular broad-complex tachycardia (QRS ≥ 120 ms), rate > 100.', 'The QRS shape points to the exit: RBBB-like (V1 positive) from the LV free wall, LBBB-like from the RV or the septum; an inferior axis from the outflow tracts, a superior one from the inferior wall or apex. After an old infarct, VT usually exits at the scar\'s border.', 'AV dissociation: P waves march through at their own slower rate; capture and fusion beats prove it.', 'Concordance (all chest leads positive or all negative) and extreme axis favour VT.'], p: ['A broad regular tachycardia is VT until proven otherwise, even if the patient looks well.'] },
    vf: { t: 'Ventricular fibrillation', f: ['Chaotic, irregular deflections of varying amplitude; no identifiable QRS, P or T waves.'], p: ['Check leads and the patient: artefact can mimic VF, but if pulseless, defibrillate now.'] },
    first: { t: '1st-degree AV block', f: ['PR > 200 ms and constant; every P is followed by a QRS.'], p: [] },
    wenckebach: { t: 'Mobitz I (Wenckebach)', f: ['PR lengthens beat by beat until a P is not conducted (dropped QRS); the cycle repeats.', 'The longest PR is before the drop, the shortest just after; RR intervals shorten through the cycle (grouped beating).'], p: ['Usually AV-nodal and benign; compare with Mobitz II, where the PR does not change before the drop.'] },
    twoone: { t: '2:1 AV block', f: ['Every second P is not conducted: two P waves for each QRS.'], p: ['With 2:1 block you cannot tell Mobitz I from II (there are no two consecutive conducted PRs). A narrow QRS favours the AV node; a broad QRS a lower block.'] },
    mobitz2: { t: 'Mobitz II', f: ['Constant PR in conducted beats with sudden non-conducted P waves.', 'Block below the AV node (His–Purkinje); often with a broad QRS.'], p: ['High risk of progression to complete heart block: pacing indication.'] },
    complete: { t: '3rd-degree (complete) AV block', f: ['P waves and QRS complexes are independent: regular P–P, regular R–R, PR varies at random.', 'Escape rhythm: junctional (40–60 bpm, narrow QRS) or ventricular (20–40 bpm, broad QRS).'], p: ['Some P waves fall by chance at a "normal" PR: march out the P waves with calipers to prove dissociation.'] },
    saexit: { t: '2nd-degree SA exit block', f: ['Dropped P–QRS–T complexes; the pause is an exact multiple of the P–P interval.'], p: ['Distinguish from sinus arrest, where the pause is not a multiple of the P–P interval.'] },
    pause: { t: 'Sinus pause / arrest', f: ['No P wave for a period that is not a multiple of the P–P interval; escape beats may appear (junctional: narrow, no preceding P).'], p: [] },
    escape: { t: 'Escape rhythm', f: ['Junctional: narrow QRS at 40–60 bpm with absent or retrograde P waves.', 'Ventricular (idioventricular): broad QRS at 20–40 bpm.'], p: ['An escape rhythm is the heart rescuing itself: treat the cause, not the escape.'] },
    pac: { t: 'Premature atrial contraction (PAC)', f: ['An early P wave with a different shape, usually followed by a normal narrow QRS.', 'Non-compensatory pause (the sinus node is reset).', 'A very early PAC may not conduct at all (non-conducted PAC, P hidden in the T wave) or conduct with RBBB aberrancy.'], p: ['A non-conducted PAC hidden in the T wave looks like a sinus pause: look for a notch on the preceding T.'] },
    pvc: { t: 'Premature ventricular contraction (PVC)', f: ['An early broad bizarre QRS without a preceding P, with the T wave opposite to the QRS.', 'Usually a fully compensatory pause (the sinus node keeps its rhythm).'], p: ['A PVC on the T wave of an ischemic heart (R-on-T) can start VF.'] },
    rbbb: { t: 'Right bundle branch block', f: ['QRS ≥ 120 ms; rSR′ ("M") in V1–V2; wide slurred S in I, aVL, V5–V6.', 'Secondary T inversion in V1–V3 is expected.', 'The axis is unchanged (LV activation is normal): read it from the first 60 ms.'], p: ['A new RBBB with LAFB (bifascicular block) or with a long PR deserves attention.'] },
    lbbb: { t: 'Left bundle branch block', f: ['QRS ≥ 120 ms; broad notched R in I, aVL, V5–V6 without septal q; deep QS or rS in V1–V3.', 'ST and T opposite to the main QRS deflection (appropriate discordance).'], p: ['LBBB hides ischemia and mimics anterior Q waves; use Sgarbossa criteria for infarction.'] },
    lafb: { t: 'Left anterior fascicular block', f: ['Left axis deviation, −45° or beyond.', 'qR in I and aVL; rS in II, III and aVF; QRS < 120 ms.'], p: ['Exclude other causes of left axis deviation (inferior MI, LVH) before calling LAFB.'] },
    lpfb: { t: 'Left posterior fascicular block', f: ['Right axis deviation (> +90°).', 'rS in I and aVL; qR in II, III and aVF; QRS < 120 ms.'], p: ['A diagnosis of exclusion: rule out RVH, lateral MI and a vertical heart first.'] },
    lvh: { t: 'Left ventricular hypertrophy', f: ['Voltage: Sokolow–Lyon S V1 + R V5/V6 ≥ 3.5 mV.', 'Repolarisation abnormality ("strain"): down-sloping ST depression and asymmetric T inversion in I, aVL, V5–V6.'], p: ['Voltage alone is common in thin young adults; strain and left atrial enlargement add weight.'] },
    rvh: { t: 'Right ventricular hypertrophy', f: ['Right axis deviation; dominant R in V1 (R/S > 1); deep S in V5–V6.', 'Right ventricular strain: T inversion in V1–V3; often P pulmonale.'], p: ['Dominant R in V1 has other causes: posterior MI, RBBB, WPW (left-sided pathway), dextrocardia.'] },
    rvs: { t: 'Acute right heart strain (S1Q3T3)', f: ['S wave in I, Q wave in III and inverted T in III: a sudden load on the right ventricle, classically a large pulmonary embolism (acute cor pulmonale).', 'T inversion in V1–V4 is the commoner sign of right ventricular strain; the axis shifts to the right.', 'Often with sinus tachycardia, the most frequent ECG change in pulmonary embolism; sometimes RBBB or P pulmonale.'], p: ['Only a minority of pulmonary embolisms show S1Q3T3, and other causes of right heart strain can too: it neither proves nor excludes one.', 'T inversion in both III and V1 favours pulmonary embolism over anterior ischemia (Wellens).'] },
    rae: { t: 'Right atrial enlargement', f: ['Tall peaked P ≥ 0.25 mV (2.5 mm) in II, III, aVF ("P pulmonale"); P duration normal.'], p: [] },
    lae: { t: 'Left atrial enlargement', f: ['Broad P ≥ 120 ms, notched in II with the humps ≥ 40 ms apart ("P mitrale").', 'Deep, broad negative terminal P in V1 (≥ 1 mm × 1 mm).'], p: [] },
    wpw: { t: 'Wolff–Parkinson–White pattern', f: ['Short PR (< 120 ms), delta wave (slurred QRS upstroke), QRS > 110 ms.', 'Secondary ST/T changes opposite to the delta wave.', 'Delta-wave polarity localises the pathway (e.g. negative delta in I/aVL: left lateral).'], p: ['Delta waves can mimic Q waves (pseudo-infarction) and hide in some leads: look in all twelve.'] },
    nsstt: { t: 'Non-specific ST-T changes', f: ['Flat T waves (between −1 and +1 mm) or minimal T inversion, with at most slight ST sagging, in leads where T is normally upright.', 'They follow no coronary territory, and there is no ST depression of 1 mm or more and no Q waves.'], p: ['Common and usually benign: electrolytes (low potassium or magnesium), drugs (digoxin, antiarrhythmics), fast heart rate, hyperventilation, posture, or a meal. Report them as non-specific and compare with an earlier ECG; they are not a diagnosis of ischemia.', 'Here: the gradient that makes the T wave upright (endocardium repolarising after epicardium) is reduced in patches across the ventricles.'] },
    erepol: { t: 'Early repolarization', f: ['J-point elevation of 1 mm or more with a notched or slurred end to the QRS, largest in V2–V5 and modest in the limb leads.', 'Concave ST elevation that falls away from the J point into a tall, asymmetric T wave; only aVR is depressed.', 'ST elevation divided by T height in V6 stays under 0.25 (here 0.09), and the PR segment is not depressed.'], p: ['A normal variant, common in young and athletic hearts, and stable over time: an infarct evolves within hours.', 'Pericarditis: the ST stays up across the limb leads too, with PR depression and a V6 ratio above 0.25. The Osborn wave of hypothermia is a hump that is over before the ST segment.'] },
    digoxin: { t: 'Digoxin effect', f: ['Scooped ("sagging") ST depression running out of the QRS, deepest where the R wave is tall: I, II, V5–V6.', 'Short QT (here 338 ms at 72/min, against 373 normal); the T flattens and merges into the ST.', 'Mirror-image ST elevation in aVR and in the leads with deep S waves.'], p: ['The ST-T shape appears at ordinary doses and is not by itself a sign of toxicity: toxicity shows as rhythm disturbance.'] },
    effusion: { t: 'Pericardial effusion', f: ['Low voltage: the QRS under 5 mm in every limb lead (and under 10 mm in the chest leads), because the fluid conducts the signal away.', 'Electrical alternans: the QRS height alternates from beat to beat as the heart swings inside the fluid.', 'A large effusion under pressure usually also brings sinus tachycardia.'], p: ['Low voltage alone has other causes (a thick chest wall, emphysema, infiltration); it is low voltage together with alternans that points to a large effusion.'] },
    peri: { t: 'Acute pericarditis', f: ['Diffuse concave ST elevation across many territories (I, II, aVL, aVF, V2–V6), with ST depression in aVR (and often V1).', 'PR-segment depression (PR elevation in aVR) from the inflamed atria.', 'No Q waves, no reciprocal depression outside aVR/V1; ST elevation often larger in II than in III. Sinus tachycardia is common.'], p: ['STEMI has territorial ST elevation with reciprocal depression and often convex ST: compare the distribution.', 'Early repolarisation can look similar; the ST/T ratio in V6 > 0.25 favours pericarditis.'] },
    sgarbossa: { t: 'STEMI in LBBB: Sgarbossa criteria', f: ['LBBB normally has discordant ST-T: ST elevation where the QRS is negative (V1–V3) and depression where it is positive (I, aVL, V5–V6).', 'Smith-modified Sgarbossa, any one positive: concordant ST elevation ≥ 1 mm in a lead with a positive QRS; concordant ST depression ≥ 1 mm in V1–V3; discordant ST elevation ≥ 1 mm and ≥ 25% of the depth of the preceding S wave.', 'Here: the injury current adds to the block\'s secondary ST-T, so it shows where the two point the same way, or where the elevation is out of proportion to the QRS.'], p: ['A new or presumed-new LBBB alone is no longer treated as a STEMI equivalent: use the criteria and the clinical picture.', 'Q waves and T inversion cannot be read for infarction in LBBB.'] },
    wellens: { t: 'Wellens syndrome', f: ['T-wave changes in V2–V3 (often V1–V4) in a patient whose chest pain has settled: type A biphasic T (up, then down), type B deep symmetric T inversion.', 'No Q waves, R waves preserved, ST at or near baseline (under 1 mm), normal or slightly raised troponin.', 'Here: the anterior wall reperfused before it died; its action potentials stay long, most in the outer wall, so the T reverses over it.'], p: ['It marks a critical proximal LAD stenosis about to occlude: angiography, not a stress test.', 'Type A evolves into type B; both can be missed because the patient is pain-free when the ECG is taken.'] },
    hyperK: { t: 'Hyperkalemia', f: ['Tall, narrow-based, peaked ("tented") T waves, symmetric, best seen in V2–V4 and II: the earliest sign (K about 6–7 mmol/L).', 'Higher: the P wave flattens and widens, the PR lengthens, and the QRS widens; at the extreme the QRS merges with the T into a sine wave.', 'Here: faster repolarisation (more potassium current) makes every cell repolarise steeply and the T narrow; at higher levels conduction slows in the atria and ventricles.'], p: ['The ECG can be normal even at dangerous potassium levels: treat the number, not only the ECG.', 'Tall T waves of early repolarisation and hyperacute T waves of ischemia are broader-based; the hyperkalemic T is narrow and pointed.'] },
    hypoK: { t: 'Hypokalemia', f: ['Flattened T waves with prominent U waves (a second hump after the T), best seen in V2–V3; the U can exceed the T.', 'Slight ST depression; the T and U merge into a long "QU" interval.', 'Here: less potassium current slows the last part of repolarisation: a share of it is left to a slow tail, which writes the U wave.'], p: ['Measure the QT to the end of the T, not the U: hypokalemia mimics long QT.', 'A U wave is normal in V2–V3 at slow heart rates if small (under ~1.5 mm and much smaller than the T).'] },
    hypoCa: { t: 'Hypocalcemia', f: ['Long QTc from a long, flat ST segment; the T wave itself keeps its normal shape and width.', 'Here: a longer plateau (phase 2) of the action potential, so repolarisation starts later everywhere.'], p: ['Distinguish from congenital long QT and drugs, which mostly broaden or change the T wave itself.'] },
    hyperCa: { t: 'Hypercalcemia', f: ['Short QTc with a short or absent ST segment: the T wave starts almost right after the QRS.', 'Here: a shorter plateau (phase 2) of the action potential.'], p: ['Severe hypercalcemia can show J waves (like hypothermia) and bradyarrhythmias.'] },
    hypothermia: { t: 'Hypothermia', f: ['J (Osborn) waves: a positive hump at the junction of the QRS and ST, best seen in the inferior and lateral leads; it grows as the temperature falls.', 'Sinus bradycardia, long PR, long QT, slightly wide QRS; shivering artefact is common; atrial fibrillation and ventricular arrhythmias at lower temperatures.', 'Here: a notch-and-dome of the epicardial action potential (transient outward current), a longer action potential and slower conduction.'], p: ['J waves also appear in hypercalcemia, brain injury and early repolarisation; the clinical context decides.'] },
    brugada: { t: 'Brugada syndrome (type 1)', f: ['Coved ST elevation ≥ 2 mm (J point) in V1–V2, descending into a negative T wave.', 'Often an rSR′ or a terminal r′ in V1; limb leads usually normal.', 'Only type 1 is diagnostic; higher V1–V2 placement (2nd–3rd intercostal space) can unmask it.'], p: ['Fever and sodium-channel blockers accentuate the pattern; RBBB, pectus excavatum and high-K can mimic it.'] },
    adenosine: { t: 'Adenosine', f: ['Transient AV-nodal block for seconds: P or flutter waves continue without QRS complexes.'], p: [] },
  };
  const ISCH_TEACH = {
    stemi: { t: 'ST-elevation myocardial infarction', f: ['ST elevation ≥ 1 mm in two contiguous leads (≥ 1.5–2.5 mm in V2–V3, depending on age and sex), measured at the J point.', 'Reciprocal ST depression in the opposite leads supports a true infarction.', 'Territory: V1–V2 (with V3 and aVR) septal (septal perforator); V1–V4 anterior (LAD; add I, aVL for proximal); I and aVL high lateral (first diagonal); II, III, aVF inferior (RCA or LCx; ST elevation III > II suggests RCA); I, aVL, V5–V6 lateral (LCx, diagonals); ST depression V1–V3 posterior.'], p: ['Pericarditis gives diffuse concave ST elevation without reciprocal depression (except aVR) and with PR depression.'] },
    rvInv: { t: 'Right ventricular involvement', f: ['Any inferior STEMI can involve the right ventricle when the RCA is blocked proximally. ST elevation in V1, or more ST elevation in III than in II, makes it more likely.', 'An isolated right ventricular infarct (acute marginal branch) raises the ST in V1–V2 and looks like an anteroseptal STEMI; ST elevation in III with ST depression in I points to the right ventricle.', 'The standard 12 leads can only suggest it. Record a 15-lead ECG: ST elevation ≥ 1 mm in the right-sided lead V4R confirms it.'], p: ['A right ventricular infarct depends on its filling pressure: nitrates and diuretics can drop the blood pressure sharply; treat hypotension with fluids.'] },
    postInv: { t: 'Posterior involvement', f: ['Horizontal ST depression in V1–V3, often with upright T waves and a tall R wave in V2, is the mirror image of ST elevation on the posterior wall.', 'The standard 12 leads can only suggest it. Record a 15-lead ECG: ST elevation ≥ 0.5 mm in the posterior leads V7–V9 confirms a posterior STEMI.'], p: ['Read as anterior ischemia (an NSTEMI pattern), a posterior STEMI loses the urgent reperfusion it needs.'] },
    hyper: { t: 'Hyperacute phase', f: ['The first minutes: tall, broad, symmetric T waves over the territory before ST elevation develops.', 'Judge the T against the QRS in front of it: a T whose area is large for a small QRS, in two contiguous leads, is more telling than height alone.', 'Symmetric: the T falls about as slowly as it rises, on a broad base (a normal T rises slowly and falls faster).'], p: ['Compare with the patient’s baseline: hyperacute T waves are easy to miss on a single ECG.', 'Peaked but narrow-based T waves suggest hyperkalemia rather than ischemia.'] },
    evolving: { t: 'Evolving infarct', f: ['Q waves (≥ 40 ms or ≥ 1 mm deep in two contiguous leads) or QS complexes appear within hours.', 'ST elevation resolves over days while T waves invert.', 'Lost R waves (poor R-wave progression) are the precordial equivalent of Q waves.'], p: ['Persistent ST elevation weeks after an infarct suggests a ventricular aneurysm.'] },
    old: { t: 'Old (healed) infarct', f: ['Q waves remain; ST is at baseline; T inversion often persists for months but may normalise.'], p: ['Q waves alone cannot date an infarct.'] },
    subendo: { t: 'Subendocardial ischemia (NSTEMI pattern)', f: ['Horizontal or down-sloping ST depression, often widest in V4–V6 and II, with ST elevation in aVR.', 'T waves may flatten or invert; no Q waves; the ECG may normalise after the episode.'], p: ['Caused by a narrowed artery or by demand outstripping supply: flow is reduced, not stopped, so the inner wall (farthest from the epicardial arteries, under the highest wall stress) suffers first. A complete occlusion makes the whole wall ischemic instead: ST elevation.', 'ST elevation in aVR with widespread depression suggests left main or three-vessel disease.'] },
  };
  function learnHTML(snap) {
    const s = snap || {}, B = s.B || {}, keys = [], ischK = [];
    const arr = s.arr;
    if (arr && TEACH[arr]) {
      keys.push(arr === 'ectopic' && ui.rate > 100 ? 'at' : arr);
      if (s.avComplete) keys.push('complete', 'escape'); else if (/Mobitz I \(/.test(s.rhythm || '')) keys.push('wenckebach'); else if (/2:1 AV block/.test(s.rhythm || '')) keys.push('twoone'); else if (/Mobitz II|high-grade/i.test(s.rhythm || '')) keys.push('mobitz2');
    }
    else if (s.avnrt) keys.push('avnrt'); else if (s.avrt) keys.push('avrt'); else if (s.anti) keys.push('antidromic');
    else if (s.avComplete) keys.push('complete', 'escape');
    else if ((B.AVN && B.AVN.type === 'wenckebach') || /Mobitz I \(/.test(s.rhythm || '')) keys.push('sinus', 'wenckebach');
    else if (/2:1 AV block/.test(s.rhythm || '')) keys.push('sinus', 'twoone');
    else if (/Mobitz II|high-grade/i.test(s.rhythm || '')) keys.push('sinus', 'mobitz2');
    else if (B.AVN && B.AVN.type === 'two-to-one') keys.push('sinus', 'twoone');
    else if (B.HIS && B.HIS.type === 'mobitz2') keys.push('sinus', 'mobitz2');
    else if (B.SAN && B.SAN.type === 'sa-exit') keys.push('sinus', 'saexit');
    else if (B.SAN && (B.SAN.type === 'pause' || B.SAN.type === 'pauses' || B.SAN.type === 'arrest')) keys.push('pause', 'escape');
    else if (s.escape) keys.push('escape');
    else keys.push('sinus');
    if (/1st-degree/.test(s.rhythm || '')) keys.push('first');
    if (s.iv) { if (B.LBB) keys.push('lbbb'); else { if (B.RBB) keys.push('rbbb'); if (B.LAF) keys.push('lafb'); if (B.LPF) keys.push('lpfb'); } }
    if (s.nPAC || s.nBlockedPAC) keys.push('pac'); if (s.nPVC) keys.push('pvc');
    if (S.adenosine) keys.push('adenosine');
    const st = ui.struct || {};
    if (st.erepol) keys.push('erepol'); if (st.digoxin) keys.push('digoxin'); if (st.effusion) keys.push('effusion');
    if (S.ap) keys.push('wpw'); if (st.peri) keys.push('peri'); if (st.nsstt) keys.push('nsstt'); if (st.brugada) keys.push('brugada'); if (st.lvh) keys.push('lvh'); if (st.rvh) keys.push('rvh'); if (st.rvs) keys.push('rvs'); if (st.rae) keys.push('rae'); if (st.lae) keys.push('lae'); for (const k of ['hyperK', 'hypoK', 'hypoCa', 'hyperCa', 'hypothermia', 'wellens']) if (st[k]) keys.push(k); if (S.blocks.LBB && S.insults.length) keys.push('sgarbossa');
    if (S.insults.length) {
      const sub = S.insults.every((x) => x.kind === 'subendo'), h = ui.ischH;
      if (sub) ischK.push('subendo');
      else { if (h < 0.5) ischK.push('hyper'); if (h >= 0.5 && h < 100) ischK.push('stemi'); if (h >= 3 && h < 300) ischK.push('evolving'); if (h >= 300) ischK.push('old'); }
      // (involvement the 12 leads only suggest, read from the analysis: right ventricle from V1, posterior wall from V1–V3)
      const fl = (s.findings || []).join(' | ');
      if (/right ventricular involvement|inferior STEMI|inferolateral STEMI/.test(fl)) ischK.push('rvInv');   // (right-sided leads for every inferior STEMI)
      if (/posterior/i.test(fl)) ischK.push('postInv');
    }
    const sec = (title, list) => list.length ? `<h4>${title}</h4><ul>${list.map((x) => `<li>${x}</li>`).join('')}</ul>` : '';
    const items = keys.map((k) => TEACH[k]).filter(Boolean).concat(ischK.map((k) => ISCH_TEACH[k]));
    return `<p class="now">${s.rhythm || 'Reading…'}</p>`
      + items.map((it) => sec(`Key features: ${it.t}`, it.f)).join('')
      + sec('Pitfalls', items.flatMap((it) => it.p));
  }
  function learnPage(explain) { document.querySelector('[data-panel="learn"]').classList.toggle('explain', explain); $('controls').scrollTop = 0; }   // (phones)
  function renderLearn() {
    const html = learnHTML(ui.snap);
    if (html !== ui.learnHTML) { ui.learnHTML = html; $('learn').innerHTML = html; }
  }

  // ST, Q and T measurements on the last complete beat, read off the ECG
  // like a reader would: ST at J + 40 ms against the PR segment, pathological
  // Q (≥ 30 ms and ≥ 0.1 mV), T polarity and size against this heart's own
  // healthy T waves.
  const L_IDX = Object.fromEntries(LH.LEADS.map((n, k) => [n, k]));
  const CONTIG = [['II', 'III', 'aVF'], ['I', 'aVL'], ['V1', 'V2'], ['V2', 'V3'], ['V3', 'V4'], ['V4', 'V5'], ['V5', 'V6'], ['I', 'V6'], ['aVL', 'I']];
  // baseline for QRS/ST measurements: the PR segment, or just before the P
  // wave when a long P (LA enlargement) runs into the QRS
  function qrsBaseT(vb) {
    const ab = S.log.atrial.filter((x) => x.on < vb.on - 30 && x.on > vb.on - 450).pop();
    return ab && ab.last + 20 > vb.on - 15 ? ab.on - 8 : vb.on - 15;
  }
  function measureBeat(vb) {
    const at = (k, t) => ecg.buf[k][bufIdx(t)];
    const out = {};
    for (const [n, k] of Object.entries(L_IDX)) {
      const base = at(k, qrsBaseT(vb)), E = S.beatEnds(vb), J = E.last + 6;
      // ST deviation must hold from early ST (J+20) to J+40, so the upstroke of an early tall T is not read as ST shift
      const s20 = at(k, J + 20) - base, s40 = at(k, J + 40) - base;
      const st = s20 * s40 > 0 ? Math.sign(s40) * Math.min(Math.abs(s20), Math.abs(s40)) : 0;
      const stJ = at(k, J) - base, st80 = at(k, J + 80) - base;   // (textbook ST depression: at the J point; J+80 for its slope)
      let qDur = 0, qAmp = 0, rMax = 0;
      for (let t = vb.on; t < vb.on + 60; t++) { const v = at(k, t) - base; if (v > 0.05) break; if (v < -0.04) qDur = t - vb.on + 1; qAmp = Math.min(qAmp, v); }
      for (let t = vb.on; t <= J; t++) rMax = Math.max(rMax, at(k, t) - base);
      let tv = 0; for (let t = J + 60; t < E.repEnd + 40; t++) { const v = at(k, t) - base; if (Math.abs(v) > Math.abs(tv)) tv = v; }
      let sMin = 0, r40 = 0; for (let t = vb.on; t <= J; t++) { const v = at(k, t) - base; sMin = Math.min(sMin, v); if (t < vb.on + 40) r40 = Math.max(r40, v); }
      out[n] = { st, stJ, st80, qDur, qAmp, rMax, r40, s: -sMin, t: tv };
    }
    return out;
  }
  // Structural findings read off the ECG: P-wave size and duration, voltage
  // criteria, dominant R in V1, pre-excitation (short PR + delta wave).
  // AF, and P waves that wander over the beats (MAT, complete block): the mean of the last six beats, which they leave alone
  function readBeat(vb) {
    const arr = S.arrhythmia && S.arrhythmia.type, apart = isComplete(S.blocks.AVN) || isComplete(S.blocks.HIS);
    if (arr !== 'af' && arr !== 'mat' && !(apart && !arr)) return measureBeat(vb);
    const l = S.log.vent.filter((v) => v.on <= vb.on && v.on > S.t - 9000 && S.t > v.repEnd + 60 && !S.stimLog.some((x) => x.captured && Math.abs(x.t - v.on) < 60)).slice(-6).map(measureBeat); if (l.length < 2) return measureBeat(vb);
    return Object.fromEntries(Object.keys(l[0]).map((n) => [n, Object.fromEntries(Object.keys(l[0][n]).map((k) => [k, l.reduce((a, x) => a + x[n][k], 0) / l.length]))]));
  }
  function structFindings(vb, vBeat) {
    if (!vb || !isFinite(vb.repEnd)) return [];
    const out = [], m = readBeat(vb), arr = S.arrhythmia, st = ui.struct;
    const at = (k, t) => ecg.buf[k][bufIdx(t)];
    const ab = S.log.atrial.filter((x) => x.on < vb.on - 30 && x.on > vb.on - 400).pop();
    // (a paced P wave has another path and shape: not read for enlargement)
    if (ab && !arr && !(S.blocks.SAN && S.blocks.SAN.type === 'arrest') && S.t > ab.on + 400 && !S.stimLog.some((x) => x.paced && x.kind === 'atrial' && Math.abs(x.t - ab.on) < 60)) {
      const base = at(1, ab.on - 8); let pII = 0;
      const pw = [];
      for (let t = ab.on; t < Math.min(ab.last + 25, vb.on - 2); t++) { const v = at(1, t) - base; pw.push(v); pII = Math.max(pII, v); }
      // notch: two humps at least 40 ms apart with a dip between them
      const pk = []; for (let i = 3; i < pw.length - 3; i++) if (pw[i] > 0.05 && pw[i] >= pw[i - 3] && pw[i] >= pw[i + 3] && pw[i] >= pw[i - 1] && pw[i] >= pw[i + 1]) pk.push(i);
      let notch = 0;
      for (let a = 0; a < pk.length; a++) for (let b = a + 1; b < pk.length; b++) {
        if (pk[b] - pk[a] < 40) continue;
        const dip = Math.min(...pw.slice(pk[a], pk[b])), lo = Math.min(pw[pk[a]], pw[pk[b]]);
        if (lo - dip > 0.015) notch = Math.max(notch, pk[b] - pk[a]);
      }
      const pDur = ab.last - ab.on + 12;                          // atrial activation plus the last front's own width
      // hypothermia slows atrial conduction too (P 118 -> 145 ms): a P broadened that way is not left atrial enlargement,
      // so the width is read against the cold heart's own conduction (an enlarged LA still reads: 188 / 1.25 = 150 ms)
      const pSlow = ui.struct.hypothermia ? S.P.elecHypothermiaCv : 1;
      // (at a fast rate the P lies on the T before it and looks tall; severe hyperkalaemia slows the atria: neither is an enlarged atrium)
      const before = S.log.vent.filter((v) => v.on < ab.on).pop(), onT = before && !(before.repEnd + 40 < ab.on);
      const tall = pII >= 0.25 && (!onT || st.rae), broad = pDur / pSlow >= 120 && (st.hyperK !== 'severe' || st.lae);
      if (tall && broad) out.push('Biatrial enlargement');
      else if (tall) out.push('Right atrial enlargement');
      else if (broad) out.push('Left atrial enlargement');
    }
    const PR = ab ? vb.on - ab.on : null, QRS = S.beatEnds(vb).last - vb.on + 4;
    if (S.ap && PR !== null && !vBeat && (PR < 120 || (arr && arr.type !== 'af' && QRS >= 110))) out.push('WPW pattern');
    if (!vBeat && !S.ap && !['LBB', 'RBB', 'LAF', 'LPF'].some((k) => S.blocks[k])) {   // (an SA or AV block does not change the QRS)
      // (after an infarct the muscle left opposite it is unopposed: tall R in V5 after an inferior one, in V1 after a lateral
      // one. Hypertrophy is then called only if this heart's healthy beat showed it)
      const sokOf = (x) => x.V1.s + Math.max(x.V5.rMax, x.V6.rMax), domOf = (x) => x.V1.rMax > x.V1.s && x.V1.rMax >= 0.5;
      const had = (f, on) => !S.insults.length || (ui.ref ? f(ui.ref) : on), sok = sokOf(m);
      const strainLat = ['I', 'aVL', 'V5', 'V6'].filter((n) => m[n].t < -0.08).length >= 2;
      const domR = domOf(m) && had(domOf, st.rvh);
      if (sok >= 3.5 && had((x) => sokOf(x) >= 3.5, st.lvh)) out.push(`Left ventricular hypertrophy${strainLat ? ' with strain' : ''}`);   // (Sokolow–Lyon only)
      if (domR) out.push(`Right ventricular hypertrophy${['V1', 'V2'].every((n) => m[n].t < -0.1) ? ' with strain' : ''}`);
    }
    // acute right heart strain, S1Q3T3: S in I and Q in III of at least 1.5 mm, inverted T in III, T inversion in two of V1–V3
    if (!vBeat && ui.struct.rvs && m.I.s >= 0.15 && m.III.qAmp <= -0.15 && m.III.t <= -0.1 && ['V1', 'V2', 'V3'].filter((n) => m[n].t <= -0.1).length >= 2) out.push('Acute right heart strain (S1Q3T3)');
    // pericarditis: diffuse ST elevation, ST depression in aVR, PR depression (PR segment against TP)
    const noPR = arr || ['SAN', 'AVN', 'HIS'].some((k) => S.blocks[k]), steLeads = ['I', 'II', 'III', 'aVL', 'aVF', 'V2', 'V3', 'V4', 'V5', 'V6'].filter((n) => m[n].st >= (noPR ? 0.05 : 0.08));   // (without the depressed PR segment before the QRS the ST measures a little lower)
    if (!vBeat && ui.struct.peri && steLeads.length >= 5 && m.aVR.st <= (noPR ? -0.03 : -0.05) && !S.insults.length && !ui.struct.hypothermia) {   // (hypothermia's J waves raise the J point everywhere: read as Osborn waves, not pericarditis)
      out.push('Acute pericarditis');
    }
    // Brugada type 1: coved J-point elevation ≥ 2 mm in V1–V2 ending in a negative T wave
    const cov = ['V1', 'V2'].filter((n) => { const k = L_IDX[n], b0 = at(k, qrsBaseT(vb)), J = S.beatEnds(vb).last + 6; return at(k, J + 10) - b0 >= 0.2 && at(k, vb.on + 300) - b0 < -0.05; });
    if (cov.length && !vBeat && (st.brugada || (!S.insults.length && !arr))) out.push('Brugada type 1 pattern');
    // non-specific ST-T changes: flat T waves (within ±0.5 mm) in two contiguous leads where T is normally
    // upright, without ischemia or a cause read elsewhere (the normal heart's flattest such T, V6, is 1.2 mm)
    // electrolytes and temperature: the patterns they set (Round 51)
    if (st.hyperK) out.push(st.hyperK === 'severe' ? 'Severe hyperkalemia pattern' : 'Hyperkalemia pattern');
    if (st.hypoK) out.push('Hypokalemia pattern');
    if (st.hypoCa) out.push('Hypocalcemia pattern');
    if (st.hyperCa) out.push('Hypercalcemia pattern');
    if (st.erepol) out.push('Early repolarization');
    if (st.digoxin) out.push('Digoxin effect');
    // fluid around the heart: small complexes in every limb lead (under 5 mm), alternating beat to beat as the heart swings
    if (!vBeat && (st.effusion || !S.ectopy) && ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].every((n) => m[n].rMax + m[n].s < 0.5)) out.push(`Low voltage in the limb leads${st.effusion ? ' with electrical alternans' : ''}`);
    if (st.hypothermia) out.push('Hypothermia pattern (Osborn waves)');
    // STEMI in LBBB: Smith-modified Sgarbossa criteria (Round 52)
    if (!vBeat && S.blocks.LBB && S.insults.some((x) => x.kind === 'occlusion')) {
      const L = Object.keys(m), net = (n) => m[n].rMax - m[n].s;
      const conc = L.filter((n) => net(n) > 0 && m[n].stJ >= 0.1), dep = ['V1', 'V2', 'V3'].filter((n) => net(n) < 0 && m[n].stJ <= -0.1), exc = L.filter((n) => n !== 'aVR' && net(n) < 0 && m[n].stJ >= 0.1 && m[n].stJ >= 0.25 * m[n].s);
      out.push(conc.length || dep.length || exc.length ? 'Acute STEMI in LBBB (Sgarbossa positive)' : 'Sgarbossa negative');
    }
    if (st.wellens) out.push(`Wellens pattern type ${st.wellens}`);
    if (!vBeat && (!arr || st.nsstt) && !S.insults.length && !S.ap && !st.lvh && !st.rvh && !st.rvs && !st.peri && !st.brugada && !st.hypoK && !st.hyperK && !st.hypothermia && !st.wellens && !Object.keys(S.blocks).some((b) => ['LBB', 'RBB'].includes(b))) {
      const flat = ['I', 'II', 'aVF', 'V3', 'V4', 'V5', 'V6'].filter((n) => Math.abs(m[n].t) <= 0.05);   // (flat: within ±0.5 mm)
      const nb = { I: [], II: ['aVF'], aVF: ['II'], V3: ['V4'], V4: ['V3', 'V5'], V5: ['V4', 'V6'], V6: ['V5'] }, fc = flat.filter((n) => nb[n].some((x) => flat.includes(x)));
      if (fc.length >= 2) out.push('Non-specific ST-T changes');
    }
    return out;
  }

  function qtTangent(vb, E) {
    const at = (k, t) => ecg.buf[k][bufIdx(t)];
    const next = S.log.vent.find((v) => v.on > vb.on + 50);
    const pNext = S.log.atrial.find((a) => a.on > E.repEnd - 20);
    const J = E.last + 6, tMax = Math.min(next ? next.on - 30 : Infinity, pNext ? pNext.on + 2 : Infinity, vb.on + 700, S.t - 2, E.repEnd + 80);   // (not past the end of recovery: at a fast rate the next P wave, taller than a small T in II, was taken for the T; Round 74)
    const ends = [];
    for (const k of [1, 10]) {                                  // II, V5; a T less than a third of the other's is too flat to measure
      const b0 = at(k, qrsBaseT(vb));
      let pk = -1, pv = 0;
      for (let t = Math.ceil(J + 40); t < tMax; t++) { const v = at(k, t) - b0; if (v !== v) return 0; if (Math.abs(v) > Math.abs(pv)) { pv = v; pk = t; } }
      if (pk < 0 || Math.abs(pv) < 0.05) continue;              // flat T: no tangent
      const sgn = Math.sign(pv);
      let sl = 0, ts = pk;
      for (let t = pk + 1; t < Math.min(tMax - 1, pk + 200); t++) { const d = sgn * (at(k, t + 1) - at(k, t - 1)) / 2; if (d < sl) { sl = d; ts = t; } }
      if (sl >= 0) continue;
      const end = ts + sgn * (at(k, ts) - b0) / -sl;
      if (end > pk && end < tMax + 40) ends.push([Math.abs(pv), end - vb.on]);
    }
    return Math.max(0, ...ends.filter((e) => !ends.some((o) => o[0] > 3 * e[0])).map((e) => e[1]));
  }

  // the healthy reference beat, taken just before the first ischemic insult
  function captureRef() {
    if (S.insults.length || Object.keys(S.blocks).length) return;
    const V = S.log.vent.filter((b) => S.t > b.repEnd + 60 && b.on > (ui.ischChangedAt || 0) + 1500);
    if (V.length) ui.ref = measureBeat(V[V.length - 1]);
  }
  function ischFindings(vb) {
    if (!vb || !isFinite(vb.repEnd)) return [];
    if (vb.on < (ui.ischChangedAt || 0) + 1500) return S.insults.length ? [{ head: true, text: 'Updating…' }] : [];   // wait for a beat (and the baseline filter) to settle
    const m = readBeat(vb);
    if (!S.insults.length) {                                      // remember this heart's healthy beat
      if (!Object.keys(S.blocks).length) ui.ref = m;
      return [];
    }
    // (a left bundle branch block and a hypertrophied ventricle have an ST of their own, against the QRS: up where it points down, down where it points up. Only what is more than that counts, a quarter of the S
    // or 30% of the R (Smith, Armstrong); a Q wave, a lost R or an inverted T says nothing in LBBB; RBBB inverts the T in V1-V3 itself)
    const LBB = !!S.blocks.LBB, RBB = !!S.blocks.RBB, big = LBB || (!RBB && m.V1.s + Math.max(m.V5.rMax, m.V6.rMax) >= 3.5), net = (n) => m[n].rMax - m[n].s;
    const ste = (n) => m[n].st >= (n === 'V2' || n === 'V3' ? 0.15 : 0.1) && !(big && net(n) < 0 && n !== 'aVR' && m[n].st < 0.25 * m[n].s);
    const std = (n) => m[n].st <= -0.08 && !(big && net(n) > 0 && m[n].st > -(LBB ? 0.3 : 0.1) * m[n].rMax);
    const contiguous = (pred) => { const hit = new Set(); for (const g of CONTIG) if (g.filter(pred).length >= 2) g.filter(pred).forEach((n) => hit.add(n)); return hit; };
    const order = (set) => LH.LEADS.filter((n) => set.has(n));
    const span = (list) => {                                      // "V2–V4", "II, III, aVF"
      const v = list.filter((n) => n[0] === 'V').map((n) => +n.slice(1)), limb = list.filter((n) => n[0] !== 'V');
      const parts = limb.slice();
      if (v.length) {
        let a = v[0], b = v[0];
        const flush = () => parts.push(a === b ? `V${a}` : b === a + 1 ? `V${a}, V${b}` : `V${a}–V${b}`);
        for (const x of v.slice(1)) { if (x === b + 1) b = x; else { flush(); a = b = x; } }
        flush();
      }
      return parts.join(', ');
    };
    const E = contiguous(ste), D = new Set(LH.LEADS.filter(std));
    const inf = ['II', 'III', 'aVF'].filter((n) => E.has(n)).length >= 2;
    const ant = ['V1', 'V2', 'V3', 'V4'].filter((n) => E.has(n)).length >= 2;
    const lat = ['I', 'aVL', 'V5', 'V6'].filter((n) => E.has(n)).length >= 2;
    const post = ['V1', 'V2', 'V3'].filter((n) => D.has(n) && !E.has(n)).length >= 2;
    // new findings only: compared with this heart's own healthy beat
    // (without a healthy reference yet, leads with normal Q/negative T are skipped)
    const ref = ui.ref, NORMQ = ['aVR', 'aVL', 'III', 'V1'], was = (n, f) => (ref ? f(ref[n]) : NORMQ.includes(n));
    // pathological Q: ≥30 ms and ≥1 mm deep, or ≥40 ms wide whatever its depth (≥0.5 mm)
    const isQ = (v) => (v.qDur >= 30 && v.qAmp <= -0.1) || (v.qDur >= 40 && v.qAmp <= -0.05);
    // QS: the initial R has shrunk to ≤1 mm (from ≥2 mm) and the complex is mainly negative
    const isQS = (n) => ref && ref[n].r40 >= 0.2 && m[n].r40 < 0.1 && m[n].s >= 0.3 && m[n].s > 2 * m[n].rMax;
    // new: absent from the healthy beat, or at least 0.2 mV deeper than its physiological q
    // (a q that only just crosses 30 ms counts when it is clearly longer or deeper than the healthy one: 5 ms or 1 mm)
    const newQ = (n) => isQ(m[n]) && ((!was(n, isQ) && (!ref || m[n].qDur >= ref[n].qDur + 5 || m[n].qAmp < ref[n].qAmp - 0.1)) || (ref && m[n].qAmp < ref[n].qAmp - 0.2));
    // (not in leads with reciprocal ST depression: the depressed ST pulls the whole complex down)
    // (Round 78: none in the first half hour of an occlusion, when no muscle has died: a small q made a hyperacute LAD read as an
    // old infarct)
    const early = S.ischemiaHours > 0 && S.ischemiaHours <= 0.5;
    const Q0 = early || LBB ? [] : order(new Set(LH.LEADS.filter((n) => n !== 'aVR' && !std(n) && (newQ(n) || isQS(n)))));
    const Q = Q0.length && Q0.includes('V1') && !Q0.includes('V2') ? Q0.filter((n) => n !== 'V1') : Q0;   // (V1 alone: a normal place for one)
    // R waves lost over the infarct (the precordial Q-wave equivalent)
    const rLoss = ref && !early && !LBB ? ['V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'I', 'aVL', 'II', 'III', 'aVF'].filter((n) => ref[n].rMax > 0.2 && m[n].rMax < 0.65 * ref[n].rMax && ref[n].rMax - m[n].rMax > 0.1 && !std(n) && !Q.includes(n)) : [];
    const rLossC = order(contiguous((n) => rLoss.includes(n)));
    // T inversion (4th UDMI): ≥ 1 mm with a prominent R wave (R/S > 1), new compared with the healthy beat;
    // behind Q/QS waves (an infarct) the R is gone and inverted T still counts
    const twi = LBB ? [] : order(new Set(LH.LEADS.filter((n) => !['aVR', 'V1', 'III'].includes(n) && !(RBB && (n === 'V2' || n === 'V3')) && m[n].t <= -0.1 && (m[n].rMax > m[n].s || Q.includes(n) || isQS(n)) && !was(n, (r) => r.t < -0.05))));
    // (early: the T inversion is the mirror image, in the opposite leads)
    const hyper = ref && !LBB && !Q.length && (early || !twi.length) ? order(new Set(LH.LEADS.filter((n) => ref[n].t > 0.15 && m[n].t > ref[n].t * 1.35 && m[n].t > 0.3 && Math.abs(m[n].st) < 0.25))) : [];
    const out = [];
    const sub = S.insults.every((x) => x.kind === 'subendo');
    if (sub) {
      // subendocardial injury points into the cavity: ST depression over the
      // region (elevation in the opposite leads is its mirror image, not a STEMI).
      // Textbook (4th UDMI, at the teaching threshold): ≥ 1 mm at the J point, horizontal or downsloping (the ST at J+80
      // rising < 0.5 mm from the J point), in two contiguous leads, aVR and V1 not counted; upsloping is nonspecific
      const hd = (n) => !['aVR', 'V1'].includes(n) && m[n].stJ <= -0.1 && m[n].st80 - m[n].stJ < 0.05;
      const Ds = order(contiguous(hd)), Es = order(new Set(LH.LEADS.filter((n) => m[n].st >= 0.08)));
      if (Ds.length >= 2) {
        out.push({ head: true, text: `ST depression in ${span(Ds)}` });
        if (Es.length) out.push(`ST elevation in ${span(Es)}`);
      } else if (ui.ischH > 0.04) out.push({ head: true, text: 'No diagnostic ST change' });
      if (twi.length) out.push(`T-wave inversion in ${span(twi)}`);
      return out;
    }
    if (inf || ant || lat) {
      const sept = ant && !lat && !['V4', 'V5', 'V6'].some((n) => E.has(n));   // (V1–V3 only: the septal perforator)
      const where = [ant && (lat ? 'anterolateral' : sept ? 'anteroseptal' : 'anterior'), inf && (lat && !ant ? 'inferolateral' : 'inferior'), lat && !ant && !inf && 'lateral'].filter(Boolean).join(' and ');
      const stage = Q.length && twi.some((n) => E.has(n) || Q.includes(n)) ? 'evolving' : 'acute';   // (T waves turning over in the infarct's own leads, not in the opposite ones)
      out.push({ head: true, text: `${stage[0].toUpperCase() + stage.slice(1)} ${where} STEMI: ST elevation in ${span(order(E))}` });
      const recip = order(new Set([...D].filter((n) => n !== 'aVR' || !inf)));
      if (recip.length) out.push(`Reciprocal ST depression in ${span(recip)}`);
      // (V1–V3 only with ST up in III and down in I: the right ventricle (an acute marginal occlusion), not the septum, whose
      // limb leads go the other way; Round 76)
      if ((inf && E.has('V1')) || (sept && !inf && m.III.st >= 0.05 && m.I.st <= -0.04)) out.push('Possible right ventricular involvement');
      if (post && !ant) out.push('Possible posterior extension');
    } else if (post) {
      out.push({ head: true, text: `Possible posterior STEMI: ST depression in ${span(['V1', 'V2', 'V3'].filter((n) => D.has(n)))}` });
    } else if (Q.length || rLossC.length || (twi.length >= 2 && !early)) {
      // ST resolved: an infarct read from its Q waves, lost R waves and T waves
      const leads = new Set(Q.concat(twi, rLossC)), has = (g) => g.filter((n) => leads.has(n)).length >= 2;
      const where = [(has(['V1', 'V2', 'V3', 'V4']) || has(['V3', 'V4', 'V5'])) && 'anterior', has(['II', 'III', 'aVF']) && 'inferior', has(['I', 'aVL', 'V5', 'V6']) && 'lateral'].filter(Boolean).join(' and ');
      // (T inversion with Q waves is seen days to months after an infarct: the age cannot be read)
      const age = twi.length >= 2 ? 'Q-wave' : 'Old';
      out.push({ head: true, text: `${age === 'Old' ? 'Old' : 'Infarct'}${where ? ' ' + where : ''}${age === 'Old' ? ' infarct' : ', age undetermined'}: ${[Q.length && `Q waves in ${span(Q)}`, rLossC.length && `R waves lost in ${span(rLossC)}`, twi.length && `T inversion in ${span(twi)}`].filter(Boolean).join(', ')}` });
      return out;
    } else if (hyper.length >= 2) {
      out.push({ head: true, text: `Hyperacute T waves in ${span(hyper)}` });
      if (D.size) out.push(`ST depression in ${span(order(D))}`);
    } else if (D.size >= 2) {
      out.push({ head: true, text: `ST depression in ${span(order(D))}${m.aVR.st >= 0.08 ? ', ST elevation in aVR' : ''}` });
    } else if (ui.ischH > 0.04) {
      out.push({ head: true, text: 'No diagnostic ST change' });
    }
    const hyperE = hyper.filter((n) => E.has(n));
    if (hyperE.length >= 2 && out.length && !out[0].text.startsWith('Hyperacute')) out.push(`Hyperacute T waves in ${span(hyperE)}`);
    if (!S.blocks.LBB) {   // (in LBBB, Q/QS waves, R progression and T inversion cannot be read for infarction)
      if (Q.length) out.push(`Q waves in ${span(Q)}`);
      if (rLossC.length) out.push(`R waves lost in ${span(rLossC)}`);
      if (twi.length) out.push(`${early && hyper.length >= 2 ? 'Reciprocal T-wave inversion' : 'T-wave inversion'} in ${span(twi)}`);
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Controls, focus and divider
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Conditions tab. Each condition is one entry here; the tab (active list,
  // searchable catalogue, recently used), Reset, share links and the heart
  // rebuild all read this list. A condition is on/off (ui.struct[id] true/false)
  // or, with options, holds the chosen option ('' when off). apply(value) sets
  // the simulation; rebuild: true conditions rebuild the heart instead.
  // ---------------------------------------------------------------------------
  const atrialSize = () => S.setAtrialEnlargement({ ra: ui.struct.rae, la: ui.struct.lae });
  const CONDITIONS = [
    { id: 'rae', cat: 'Chambers', label: 'RAE', name: 'Right atrial enlargement', also: 'RAE P pulmonale atrium peaked P', apply: atrialSize },
    { id: 'lae', cat: 'Chambers', label: 'LAE', name: 'Left atrial enlargement', also: 'LAE P mitrale atrium notched P', apply: atrialSize },
    { id: 'lvh', cat: 'Chambers', label: 'LVH', name: 'Left ventricular hypertrophy', also: 'LVH ventricle voltage strain', rebuild: true },
    { id: 'rvh', cat: 'Chambers', label: 'RVH', name: 'Right ventricular hypertrophy', also: 'RVH ventricle right axis deviation', rebuild: true },
    // acute right heart strain (Round 74): S1Q3T3, the engine's rvs heart; not with RVH (one right ventricle: setCondition)
    { id: 'rvs', cat: 'Chambers', label: 'Right heart strain', name: 'Acute right heart strain (S1Q3T3)', also: 'S1Q3T3 PE pulmonary embolism embolus RV strain right ventricular strain acute cor pulmonale McGinn-White', rebuild: true },
    // WPW: a left lateral pathway (the engine's setAccessoryPathway has other sites)
    { id: 'ap', cat: 'Conduction abnormalities', label: 'WPW', name: 'Accessory pathway (WPW)', also: 'Wolff-Parkinson-White pre-excitation bypass tract delta wave short PR left lateral',
      apply: (v) => S.setAccessoryPathway(v ? 'left-lateral' : null) },
    { id: 'dual', cat: 'Conduction abnormalities', label: 'Dual AV-node pathways', name: 'Dual AV-nodal pathways', also: 'AVNRT slow pathway fast pathway dual AV node physiology',
      apply: (v) => { S.setDualAVN(!!v); if (g3.slowPath) g3.slowPath.visible = !!v; } },
    // atrial fibrosis: the substrate of AF (uneven atrial refractoriness, so AF breaks into wavelets); a
    // structural condition, so it stays after a shock; starting AF adds it
    // heart failure (claude/pacemaker round 43): the CRT substrate; shows with LBBB (wider, about 175 ms) or RV pacing
    { id: 'hf', cat: 'Chambers', label: 'Heart failure', name: 'Heart failure (dilated LV)', also: 'HF cardiomyopathy dilated CRT resynchronisation LBBB dyssynchrony biventricular',
      apply: (v) => S.setHeartFailure(!!v) },
    { id: 'fib', cat: 'Chambers', label: 'Atrial fibrosis', name: 'Atrial fibrosis (AF substrate)', also: 'fibrosis remodelling scar substrate atrial fibrillation AF',
      apply: (v) => { S.setAtrialFibrosis(!!v); if (g3.restCol) recolorIschemia(); } },
    // non-specific ST-T changes: patchy flattening of the repolarisation gradient (no territory)
    { id: 'nsstt', cat: 'Repolarization', label: 'Non-specific ST-T', name: 'Non-specific ST-T changes', also: 'flat T waves nonspecific T wave flattening electrolytes drugs repolarisation',
      apply: (v) => S.setNonspecificSTT(!!v) },
    { id: 'peri', cat: 'Pericardium', label: 'Pericarditis', name: 'Acute pericarditis', also: 'ST elevation PR depression', apply: (v) => S.setPericarditis(!!v) },
    // fluid around the heart (the engine's setEffusion): every lead smaller, and the swinging heart makes the size alternate
    // beat to beat (low voltage with electrical alternans; limb leads under 5 mm, V2 under 10)
    { id: 'effusion', cat: 'Pericardium', label: 'Pericardial effusion', name: 'Pericardial effusion', also: 'tamponade cardiac tamponade low voltage small complexes electrical alternans fluid around the heart',
      apply: (v) => S.setEffusion(!!v) },
    { id: 'brugada', cat: 'Channelopathies', label: 'Brugada', name: 'Brugada syndrome, type 1', also: 'sodium channel coved ST elevation', apply: (v) => S.setBrugada(!!v) },
    // Wellens (Sim.setWellens; Round 52): a reperfused critical proximal LAD lesion
    { id: 'wellens', cat: 'Ischemia patterns', label: 'Wellens', name: 'Wellens syndrome', also: 'critical proximal LAD stenosis reperfused biphasic T deep T inversion V2 V3 pain free',
      options: [['A', 'Type A: biphasic T'], ['B', 'Type B: deep T inversion']], apply: (v) => S.setWellens(v || null) },
    // electrolytes and temperature (Sim.setElectrolyte; Round 51)
    { id: 'hyperK', cat: 'Electrolytes', label: 'Hyperkalemia', name: 'Hyperkalemia', also: 'high potassium K peaked T tented T wide QRS flat P sine wave',
      options: [['mild', 'Peaked T (K 6–7)'], ['severe', 'Wide QRS, flat P (K > 7)']], apply: (v) => S.setElectrolyte('hyperK', v === 'severe' ? 2 : v ? 1 : 0) },
    { id: 'hypoK', cat: 'Electrolytes', label: 'Hypokalemia', name: 'Hypokalemia', also: 'low potassium K U wave flat T ST depression long QU', apply: (v) => S.setElectrolyte('hypoK', v) },
    { id: 'hypoCa', cat: 'Electrolytes', label: 'Hypocalcemia', name: 'Hypocalcemia', also: 'low calcium Ca long QT long ST segment', apply: (v) => S.setElectrolyte('hypoCa', v) },
    { id: 'hyperCa', cat: 'Electrolytes', label: 'Hypercalcemia', name: 'Hypercalcemia', also: 'high calcium Ca short QT short ST segment', apply: (v) => S.setElectrolyte('hyperCa', v) },
    // long QT (the engine's elecLongQT: every ventricular action potential longer and wider; drugs, inherited): QT 473 ms, QTcF ~500 ms at 72/min
    { id: 'longqt', cat: 'Repolarization', label: 'Long QT', name: 'Long QT', also: 'LQTS long QT syndrome drugs torsades prolonged QT interval',
      apply: (v) => S.setElectrolyte('longQT', v ? 1 : 0) },
    // early repolarisation (the engine's setEarlyRepol): a notched J point with concave ST elevation, largest in V2-V5
    // (J up 2.5 mm V3, 2.4 V4, under 1 mm in the limb leads), falling away into a tall T; only aVR down, the PR segment
    // unchanged and V6 ST/T 0.09: not pericarditis
    { id: 'erepol', cat: 'Repolarization', label: 'Early repolarization', name: 'Early repolarization', also: 'benign early repolarization BER J point elevation J wave notched slurred athlete young normal variant',
      apply: (v) => S.setEarlyRepol(!!v) },
    // digoxin effect (the engine's elecDig…): a scooped, sagging ST in the leads with tall R waves, with a short QT
    { id: 'digoxin', cat: 'Repolarization', label: 'Digoxin effect', name: 'Digoxin effect', also: 'digitalis dig scooped ST sagging ST reverse tick short QT drug',
      apply: (v) => S.setElectrolyte('digoxin', v ? 1 : 0) },
    // respiratory sinus arrhythmia (the engine's setSinusArrhythmia): the sinus rate rises and falls with breathing (RR ~700–980 ms at 72/min)
    { id: 'sinarr', cat: 'Other', label: 'Sinus arrhythmia', name: 'Sinus arrhythmia (respiratory)', also: 'respiratory variation irregular sinus normal variant breathing',
      apply: (v) => S.setSinusArrhythmia(v ? window.ECGQuickParse.breathing(ui.breaths) : null) },
    { id: 'hypothermia', cat: 'Other', label: 'Hypothermia', name: 'Hypothermia', also: 'cold Osborn J wave camel hump bradycardia long QT',
      apply: (v) => { S.setElectrolyte('hypothermia', v); if (v && !S.arrhythmia && ui.rate > 50) { ui.rate = 45; S.setRate(45); if (ui.rateMode === 'sinus') { $('rate').value = 45; $('rateVal').textContent = '45 bpm'; } } } },   // (hypothermia slows the sinus node: 45/min)
  ];
  const COND = Object.fromEntries(CONDITIONS.map((c) => [c.id, c]));
  const RECENT_KEY = 'ecgstudio.recentConditions';

  // sinus arrhythmia's one setting: breaths a minute (its chip, and under it in the Conditions tab)
  function setBreaths(b) {
    if (b === ui.breaths) return;
    ui.breaths = b; if (S.sinusArr) S.setSinusArrhythmia(window.ECGQuickParse.breathing(b));
    for (const x of document.querySelectorAll('[data-brv]')) x.textContent = `${b} breaths/min`;
    for (const x of document.querySelectorAll('[data-breath]')) if (x !== document.activeElement) x.value = b;
  }
  const breathHtml = () => { const r = window.ECGQuickParse.BREATHS; return `<div class="breath"><div class="row"><span class="lab">Breathing</span><span class="val" data-brv>${ui.breaths} breaths/min</span></div><input type="range" data-breath min="${r.min}" max="${r.max}" step="1" value="${ui.breaths}" aria-label="Breathing rate"></div>`; };
  // a rebuilt heart (hypertrophy, heart failure) keeps the rhythm, the blocks and the occlusions it had (the audit, 2026-12-30: LVH typed onto flutter gave sinus rhythm). Its vessels
  // have other node numbers: an artery's place is kept as its branch and how far along
  function heartNow() {
    const cor = M.coronary, list = (b) => cor.branches[b] || (cor.sites && cor.sites[b]) || [], at = (n) => { const b = cor.nodes[n].branch, l = list(b); return { b, f: l.indexOf(n) / Math.max(1, l.length - 1) }; };
    return { rh: currentRhythm(), rate: ui.rate, vx: S.arrhythmia && S.arrhythmia.exit, vtExit: ui.vtExit, pre: ui.preAtrRate, fVar: ui.fVar, vRate: ui.vRate, ect: ui.ect, h: ui.ischH, blocks: JSON.parse(JSON.stringify(S.blocks)), mi: S.insults.filter((x) => x.kind === 'occlusion' || x.stenosis).map((x) => ({ ...at(x.node), narrow: !!x.stenosis, sev: x.sev })) };
  }
  function heartBack(w) {
    const cor = M.coronary, sites = Object.entries(w.blocks);
    if (sites.length || w.mi.length) captureRef();
    for (const [site, b] of sites) { const { type, ...o } = b; S.setBlock(site, type, o); } if (sites.length) renderBlockList();
    for (const x of w.mi) { const l = cor.branches[x.b] || (cor.sites && cor.sites[x.b]) || [], n = l[Math.round(Math.max(0, x.f) * (l.length - 1))]; if (n === undefined) continue; if (x.narrow) S.addStenosis(n, x.sev ? { sev: x.sev } : undefined); else S.addOcclusion(n); }
    if (w.mi.length) { setIschTime(w.h); recolorIschemia(); renderIschList(); }
    if (w.rh !== 'sinus') {
      ui.vRate = w.vRate; if (w.vx) ui.vtExit = w.vx; startRhythm(w.rh); ui.vtExit = w.vtExit; ui.preAtrRate = w.pre;
      if (['at', 'ectopic', 'mat'].includes(w.rh)) { ui.rate = w.rate; S.setRate(w.rate); } if (w.rh === 'flutter' && w.fVar) { ui.fVar = w.fVar; S.setVentricularResponse(ui.vRate || S.vResponse || 100, { variable: ui.fVar }); }
      if (w.ect && ui.ect !== w.ect) setEct(w.ect); syncRate(); syncRhythmUI();
    }
    markChange(); interpret(true);
  }
  async function setCondition(id, v) {
    const c = COND[id];
    v = c.options ? (c.options.some((o) => o[0] === v) ? v : '') : !!v;
    if (ui.struct[id] === v || ui.rebuilding) return;
    const prev = heartKey(), was = c.rebuild && heartNow();
    ui.struct[id] = v;
    if (v && (id === 'rvs' || id === 'rvh')) ui.struct[id === 'rvs' ? 'rvh' : 'rvs'] = false;   // (the right ventricle is either strained or hypertrophied)
    if (c.rebuild) {
      ui.rebuilding = true; renderConditions();
      try { await rebuildHeart(prev); heartBack(was); } finally { ui.rebuilding = false; }
    } else {
      c.apply(v); placeAPMarker(); markChange(); interpret();
    }
    renderConditions();
  }
  const lowFirst = (t) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);   // ("Wide QRS" → "wide QRS", abbreviations kept)
  const condText = (c, v = ui.struct[c.id]) => c.options ? `${c.name}: ${lowFirst(c.options.find((o) => o[0] === v)[1])}` : c.name;
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

  // recently used (this browser only): 'peri' or 'ap:left-lateral'
  function readRecent() {
    let list = []; try { list = JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { /* storage unavailable */ }
    // (entries saved when a condition still had options, e.g. 'ap:left-lateral', read as the plain condition)
    return [...new Set(list.map((k) => { const id = String(k).split(':')[0]; return COND[id] && !COND[id].options ? id : k; }))];
  }
  function noteRecent(id, v) {
    const key = COND[id].options ? `${id}:${v}` : id;
    const list = [key].concat(readRecent().filter((k) => k !== key && !k.startsWith(`${id}:`))).slice(0, 4);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* storage unavailable */ }
  }
  function choose(id, v) { if (v) noteRecent(id, v); setCondition(id, v); }

  // what is switched on, shown outside its tab: a count on the Blocks, Ischemia and Conditions tabs (phone and desktop); on desktop also
  // the active conditions under the view name (most of them do not change the model)
  function updateBadges() {
    const n = { blocks: S ? Object.keys(S.blocks).length : 0, ischemia: S ? S.insults.length : 0, conditions: CONDITIONS.filter((c) => ui.struct[c.id]).length };
    for (const [tab, k] of Object.entries(n)) {
      for (const b of document.querySelectorAll(`#mTabs [data-tab="${tab}"], #tabs [data-tab="${tab}"]`)) {   // (phone tabs and, the author: desktop tabs too)
        let el = b.querySelector('.badge');
        if (!k) { if (el) el.remove(); b.removeAttribute('aria-label'); continue; }
        if (!el) { el = document.createElement('span'); el.className = 'badge'; el.setAttribute('aria-hidden', 'true'); b.appendChild(el); }
        el.textContent = k;
        b.setAttribute('aria-label', `${b.textContent.replace(/\d+$/, '').trim()}, ${k} active`);
      }
    }
    const on = CONDITIONS.filter((c) => ui.struct[c.id]), sum = $('condSum');
    sum.hidden = !on.length;
    if (on.length) {
      const names = on.map((c) => esc(condText(c)));
      sum.innerHTML = `<b>Conditions</b>${names.slice(0, 3).join(' · ')}${names.length > 3 ? ` · +${names.length - 3}` : ''}`;
      sum.title = on.map((c) => condText(c)).join(', ');
    }
  }
  function renderConditions() {
    const busy = !!ui.rebuilding, on = CONDITIONS.filter((c) => ui.struct[c.id]);
    updateBadges();
    $('noCond').hidden = !!on.length;
    $('condActive').innerHTML = on.map((c) => `<div class="bchip cond"><span>${esc(condText(c))}</span><button type="button" data-id="${c.id}" aria-label="Remove ${esc(c.name)}"${busy && c.rebuild ? ' disabled' : ''}>×</button></div>${c.id === 'sinarr' ? breathHtml() : ''}`).join('');
    const recent = readRecent().map((k) => k.split(':')).filter(([id, v]) => COND[id] && (COND[id].options ? COND[id].options.some((o) => o[0] === v) && ui.struct[id] !== v : !ui.struct[id]));
    $('condRecent').hidden = !recent.length;
    $('condRecentList').innerHTML = recent.map(([id, v]) => `<button type="button" data-id="${id}" data-v="${v || ''}"${busy && COND[id].rebuild ? ' disabled' : ''}>${esc(COND[id].options ? `${COND[id].label}, ${lowFirst(COND[id].options.find((o) => o[0] === v)[1])}` : COND[id].label)}</button>`).join('');
    const q = $('condSearch').value.trim().toLowerCase();
    const match = (c) => !q || [c.name, c.label, c.cat, c.also || ''].concat((c.options || []).map((o) => o[1])).join(' ').toLowerCase().includes(q);
    let html = '', cat = '';
    for (const c of CONDITIONS.filter(match)) {
      if (c.cat !== cat) { cat = c.cat; html += `<h4>${esc(cat)}</h4>`; }
      const dis = busy && c.rebuild ? ' disabled' : '';
      if (c.options) {
        html += `<div class="crow${ui.struct[c.id] ? ' on' : ''}"><b>${esc(c.name)}</b><div class="copts" role="group" aria-label="${esc(c.name)}">` +
          c.options.map(([v, lab, note]) => `<button type="button" data-id="${c.id}" data-v="${v}" aria-pressed="${ui.struct[c.id] === v}"${dis}>${esc(lab)}${note ? `<i>${esc(note)}</i>` : ''}</button>`).join('') + '</div></div>';
      } else {
        html += `<button type="button" class="crow" data-id="${c.id}" aria-pressed="${!!ui.struct[c.id]}"${dis}><b>${esc(c.name)}</b></button>`;
      }
    }
    $('condList').innerHTML = html;
    $('condNone').hidden = !!html;
  }
  function showCatalog(open) {
    $('condCatalog').hidden = !open; $('condHome').hidden = open;
    $('controls').classList.toggle('wide', ui.tab === 'learn' || (ui.tab === 'conditions' && open));
    if (open) { $('condSearch').value = ''; renderConditions(); if (!matchMedia('(pointer: coarse)').matches) $('condSearch').focus(); }
    else renderConditions();
  }
  function initConditions() {
    $('condSum').addEventListener('click', () => setTab('conditions'));
    $('condActive').addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) setCondition(b.dataset.id, COND[b.dataset.id].options ? '' : false); });
    $('condActive').addEventListener('input', (e) => { if ('breath' in e.target.dataset) setBreaths(+e.target.value); });
    $('condRecentList').addEventListener('click', (e) => { const b = e.target.closest('button[data-id]'); if (b) choose(b.dataset.id, b.dataset.v || true); });
    $('condList').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-id]'); if (!b) return;
      const c = COND[b.dataset.id];
      if (c.options) choose(c.id, ui.struct[c.id] === b.dataset.v ? '' : b.dataset.v);
      else choose(c.id, !ui.struct[c.id]);
      showCatalog(false); $('btnAddCond').focus({ preventScroll: true });   // back to the active list
      $('controls').scrollTop = 0;
    });
    $('btnAddCond').addEventListener('click', () => showCatalog(true));
    $('btnCondDone').addEventListener('click', () => { showCatalog(false); $('btnAddCond').focus(); });
    $('condSearch').addEventListener('input', renderConditions);
    $('condSearch').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); showCatalog(false); $('btnAddCond').focus(); } });
    renderConditions();
  }

  // ---------------------------------------------------------------------------
  // The quick bar (the website on a computer; the author, 2026-12-25): a text bar at the top of the heart (what is typed is
  // read by src/quickparse.js), under it one strip of what is on the heart (a click opens its slider or choices, ✕ takes it
  // off), and the tabs behind Controls, closed at first. Not in the app, the course, the clinic or the touch layout.
  // ---------------------------------------------------------------------------
  const QBAR = !INAPP && !LEARN && !PROG_CLINIC;
  const quick = () => QBAR && !isM();
  const qb = { sugs: [], sel: -1, key: null, sig: '', fresh: null };
  // an artery's node by its key in quickparse.js: Training's tested sites, else the middle of the segment as a click finds it
  function arteryNode(k) {
    const b = { ...M.coronary.branches, ...(M.coronary.sites || {}) }, at = { pLAD: ['LAD', 0], mLAD: ['LAD', 0.22], pRCA: ['RCA', 0], mRCA: ['RCA', 0.45], dRCA: ['RCA', 0.8], pLCx: ['LCx', 0] }[k];
    if (at) return b[at[0]][Math.round(b[at[0]].length * at[1])];
    const seg = /^([md])(LAD|LCx)$/.exec(k);
    if (seg) { const w = { m: 'mid', d: 'distal' }[seg[1]], l = b[seg[2]].filter((n) => segmentName(n) === `${w} ${BRANCH_NAME[seg[2]]}`); return l.length ? (REGION_AT[`${w} ${BRANCH_NAME[seg[2]]}`] ? regionNode(l[0]) : l[Math.floor(l.length / 3)]) : -1; }
    return b[k] && b[k].length ? b[k][0] : -1;
  }
  const nudge = (id, v, ...ev) => { $(id).value = v; for (const e of ev) $(id).dispatchEvent(new Event(e, { bubbles: true })); };   // (a control moved as if by hand)
  const insAt = (name) => S.insults.find((v) => (v.kind === 'occlusion' || v.stenosis) && segmentName(v.node) === name);
  function putIschemia(node, narrow, h) {
    const old = insAt(segmentName(node)); if (old) S.removeInsult(old.id); else captureRef();
    if (narrow) S.addStenosis(node); else S.addOcclusion(node);
    setIschTime(h); recolorIschemia(); renderIschList(); interpret(true);
  }
  function clearBlock(k) {
    S.setBlock(k, null);
    if (!['SAN', 'AVN', 'HIS'].some((x) => S.blocks[x])) { ui.esc = { ...ESC_DEF }; applyEscape(); }   // (an escape rate set for it goes too)
    renderBlockList(); interpret(true);
  }
  // put the items on the heart: the slow ones (a rebuilt heart) first, the rhythm and its rate last
  async function qApply(items) {
    // an escape rhythm typed: from sinus arrest (the ventricular one with the His bundle blocked too: the engine fires it only
    // with conduction lost below the AV node). Typed with complete AV block, or onto it, the block is the cause and the sinus
    // node goes on (so too with a rhythm typed beside it, "sinus 90, ventricular escape", or another atrial rhythm there already, which stays: the author, 2026-12-30): in the AV node for a junctional escape, in the His bundle for a ventricular one
    const esc = items.find((x) => x.k === 'esc' && /^(Junctional|Accelerated|Ventricular escape)/.test(x.name || ''));
    if (esc) {
      const low = /entricular/.test(esc.name), ab = (x) => (x.k === 'block' || x.k === 'level') && (x.site === 'AVN' || x.site === 'HIS'), mine = (x) => x.name === esc.name && x !== esc;
      const typed = items.some((x) => ab(x) && !mine(x) && (x.type === 'complete' || x.v === 4) && !x.off), cause = typed || items.some((x) => x.k === 'rhythm' && !mine(x) && !x.off) || (RATE_RHYTHMS.includes(currentRhythm()) && currentRhythm() !== 'sinus' && !items.some((x) => x.k === 'act')) || (sanLevel() !== 4 && ['AVN', 'HIS'].some((k) => isComplete(S.blocks[k])));
      if (cause) items = items.filter((x) => !ab(x) && !mine(x)).concat({ k: 'block', site: low ? 'HIS' : 'AVN', type: 'complete' });
      else if (!low && isComplete(S.blocks.HIS)) items = items.concat({ k: 'block', site: 'HIS', off: true });
    }
    const of = (k) => items.filter((x) => x.k === k);
    if (of('act').some((x) => x.v === 'reset')) { await resetAll(); setPaused(false); }
    for (let i = 0; ui.rebuilding && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
    for (const x of of('cond')) { const v = x.off ? (COND[x.id].options ? '' : false) : x.v; if (v) noteRecent(x.id, v); if (x.b) setBreaths(x.b); await setCondition(x.id, v); }
    const time = of('time').pop();
    for (const x of of('mi')) {
      const n = arteryNode(x.site); if (!(n >= 0)) continue;
      if (x.off) { const o = insAt(segmentName(n)) || S.insults.find((v) => M.coronary.nodes[v.node] && M.coronary.nodes[v.node].branch === M.coronary.nodes[n].branch); if (o) removeIschemia(o.id); } else putIschemia(n, !!x.narrow, ui.ischH || 1);
    }
    if (time && S.insults.length) { setIschTime(time.h); recolorIschemia(); interpret(true); }
    let blk = false;
    for (const x of of('block')) {
      blk = true;
      if (x.site === 'AVN' || x.site === 'HIS') { S.setBlock('AVN', null); S.setBlock('HIS', null); }   // (one degree of AV block at a time)
      if (x.off) { clearBlock(x.site); continue; }
      const m = BLOCK_MENU[x.site].find((y) => y[0] === x.type); S.setBlock(x.site, x.type, (m && m[2]) || {});
    }
    for (const x of of('level')) { blk = true; const o = { AVN: 'HIS', HIS: 'AVN' }[x.site]; if (o && !x.off && !items.some((y) => y.site === o)) S.setBlock(o, null); if (x.site === 'SAN') setSanLevel(x.off ? 0 : x.v); else setSeverity(x.site, x.off ? 0 : x.s !== undefined ? x.s : LEVEL_SEV[x.site][x.v]); }
    for (const x of of('esc')) { ui.esc = { j: x.j !== undefined ? x.j : ui.esc.j, v: x.v !== undefined ? x.v : ui.esc.v }; applyEscape(); }
    if (blk) { renderBlockList(); interpret(true); }
    for (const x of of('dev')) {
      if (x.off) { setDevice(null); continue; }
      const modes = window.ECGQuickParse.MODES, fits = (t) => !x.mode || modes[t].includes(x.mode), now = ui.device && ui.device.type;
      const type = x.type && fits(x.type) ? x.type : !x.type && now && fits(now) ? now : x.type === 'icd' ? 'icdDual' : /^VV|^VOO/.test(x.mode || '') ? 'single' : 'dual';
      if (now !== type) { ui.act = 0; setDevice({ type }); }
      const set = { ...(x.mode ? { mode: x.mode } : {}), ...(x.lower ? { lowerRate: x.lower } : {}) }; if (Object.keys(set).length) programDevice(set);
      if (x.act !== undefined) { ui.act = x.act; S.setDeviceActivity(ui.act); }
    }
    const rh = of('rhythm').pop(), rate = of('rate').pop(), ec = of('ect').pop();
    if (rh) {
      if (rh.off) chooseRhythm('sinus');
      else {
        // (a rhythm from the sinus node or the atria needs the sinus node working: an arrest typed earlier goes, unless typed with it)
        if (sanLevel() === 4 && !of('block').some((x) => x.site === 'SAN')) endArrest();
        if (rh.v !== currentRhythm() || rh.v === 'sinus') chooseRhythm(rh.v);
      }
    }
    if (rate) { syncRate(); nudge('rate', rate.v, 'input'); }
    if (ec) { if (!ec.off && !ectFits(ec.v, currentRhythm())) chooseRhythm('sinus'); setEct(ec.off ? null : ec.v); }
    for (const it of of('fvar')) { if (currentRhythm() !== 'flutter') chooseRhythm('flutter'); setFlutterVar(!it.off); }
    for (const it of of('devfx')) setDevFx(it.off ? null : it.v);
    for (const x of of('act')) { if (x.v === 'shock') $('btnShock').click(); if (x.v === 'adenosine') $('btnAdeno').click(); }
    interpret(true); syncRhythmUI(); syncEscapeCtl(); drawQuick(true); emit('quick', items);
  }

  // ---- the strip: what is on the heart now
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  // back to the sinus node: the arrest goes, and the His block that came with a ventricular escape
  function endArrest() { if (isComplete(S.blocks.HIS)) S.setBlock('HIS', null); clearBlock('SAN'); }
  // ✕ on the escape rhythm in the strip: give the heart its conduction back, whatever is leaving the escape in charge —
  // the sinus node stopped, complete block at the AV node or the His bundle, or both bundle branches (the author,
  // 2026-12-26: it had an ✕ only with sinus arrest, so there was no way out of the others from the strip). With both
  // bundle branches blocked, the right one goes and the heart conducts again with the left-sided block it had.
  function endEscape() {
    const B = S.blocks, bi = B.RBB && (B.LBB || (B.LAF && B.LPF));
    let any = bi || sanLevel() === 4 || ['AVN', 'HIS'].some((k) => isComplete(B[k]));
    if (sanLevel() === 4) S.setBlock('SAN', null);
    for (const k of ['AVN', 'HIS']) if (isComplete(B[k])) S.setBlock(k, null);
    if (bi) S.setBlock('RBB', null);
    // escape beats between conducted ones: the block that is dropping them goes
    if (!any) for (const k of ['SAN', 'AVN', 'HIS']) if (B[k]) { S.setBlock(k, null); any = true; }
    ui.esc = { ...ESC_DEF }; applyEscape();
    renderBlockList(); interpret(true);
  }
  // the escape rhythm's own settings: where it comes from, and the sinus node stopped or working. The blocks follow: a ventricular
  // escape needs the His bundle blocked, a junctional one the sinus node stopped or the AV node blocked
  function setEscape(low, sinus) {
    S.setBlock('SAN', sinus ? null : 'arrest'); S.setBlock('AVN', !low && sinus ? 'complete' : null); S.setBlock('HIS', low ? 'complete' : null);
    const k = low ? 'v' : 'j'; if (!ui.esc[k]) { ui.esc[k] = ESC_DEF[k]; applyEscape(); }
    renderBlockList(); interpret(true);
  }
  // the escape rhythm that has taken over, listed with the block or sinus arrest behind it (the author, 2026-12-26): null, or
  // { kind: 'j' | 'v' | '' (off), gone: conduction or the sinus node lost altogether, low: below the AV node, own: with sinus arrest }
  function quickEscape() {
    const B = S.blocks, av = isComplete(B.AVN) || isComplete(B.HIS) || !!(B.RBB && (B.LBB || (B.LAF && B.LPF))), sa = sanLevel() === 4, gone = av || sa;
    const f = S.fireLog.filter((x) => x.t > S.t - (Object.keys(B).length ? 10000 : 2500) && /junctional|ventricular/.test(x.name)).pop();
    if (!f && !(gone && !ui.device && !S.arrhythmia)) return null;
    const low = isComplete(B.HIS) || (av && !isComplete(B.AVN)), kind = !gone && f ? (f.name === 'junctional' ? 'j' : 'v') : low ? (ui.esc.v ? 'v' : '') : ui.esc.j ? 'j' : '';
    return { kind, gone, low: gone ? low : kind === 'v', own: sa, set: gone && !(low && !isComplete(B.HIS)) };   // (set: its source can be chosen; not with both bundle branches blocked)
  }
  // short names for the strip (the author: the pills were too long); the ECG's title and the item's tooltip have the full name
  const SHORT = { af: 'AF', flutter: 'Flutter', at: 'Atrial tach.', ectopic: 'Ectopic atrial', vt: 'VT', tdp: 'Torsades', vf: 'VF', AVN: 'AV node', HIS: 'His bundle', LBB: 'LBBB', RBB: 'RBBB', LAF: 'LAFB', LPF: 'LPFB', dual: 'Pacemaker', single: 'Pacemaker', icdDual: 'ICD' };
  const shorten = (x) => x.replace(/^(2nd-degree(, | AV block, )?)?(high-grade)( AV block)?.*$/i, 'High-grade AV block').replace(/^.*Mobitz II\b.*$/, 'Mobitz II').replace(/^.*(Mobitz I|Wenckebach)\b.*$/, 'Mobitz I').replace(/^.*\b2:1\b.*$/, '2:1 AV block').replace(/^1st-degree.*$/, '1st-degree AV block').replace(/^.*block in the His bundle$/, 'Complete His block').replace(/^3rd-degree.*$/, 'Complete AV block').replace(/^2nd-degree SA/, 'SA').replace(/^Recurrent sinus/, 'Sinus').replace(/ escape rhythm$/, ' escape').replace(/^Accelerated junctional rhythm$/, 'Accel. junctional').replace(/^Accelerated idioventricular rhythm$/, 'AIVR');
  // the underlying rhythm, whatever leads the ventricles: the sinus node stopped is one of them (the author, 2026-12-30: an escape rhythm with any of them under it)
  const underNow = () => (sanLevel() === 4 && currentRhythm() === 'sinus' ? 'arrest' : currentRhythm());
  function chooseUnder(v) {
    const B = S.blocks, low = isComplete(B.HIS);
    if (v === 'arrest') { if (currentRhythm() !== 'sinus') chooseRhythm('sinus'); return setEscape(low, false); }
    // (from sinus arrest: a ventricular escape keeps its His block; a junctional one gets a block at the AV node, or it would not show)
    if (sanLevel() === 4) { if (RATE_RHYTHMS.includes(v) && !low && !isComplete(B.AVN) && ui.esc.j) setEscape(false, true); else { S.setBlock('SAN', null); renderBlockList(); } }
    if (v !== currentRhythm()) chooseRhythm(v); interpret(true);
  }
  // (AF or flutter over a complete block: nothing of it reaches the ventricles, so it has no ventricular rate to set)
  const hasRate = (c) => RATE_RHYTHMS.includes(c) && !(['af', 'flutter'].includes(c) && (isComplete(S.blocks.AVN) || isComplete(S.blocks.HIS)));
  function quickItems() {
    const out = [], cur = currentRhythm(), name = RHYTHMS.find((r) => r[0] === cur)[1];
    if (underNow() === 'arrest') out.push({ key: 'R', cls: 'blk', full: 'Sinus arrest', text: 'Sinus arrest', x: true }); else out.push({ key: 'R', full: name, text: `${SHORT[cur] || name}${hasRate(cur) ? ` · ${$('rate').value}` : ''}`, x: cur !== 'sinus' });
    if (ui.ect) out.push({ key: 'X', text: ECT[ui.ect][0], full: cap(ECT[ui.ect][1]), x: true });
    const e = quickEscape();
    if (e) out.push({ key: 'E', full: e.kind ? cap(escName(e.kind === 'j' ? 'junctional' : 'ventricular')) : '', text: !e.kind ? 'No escape' : `${e.gone ? shorten(cap(escName(e.kind === 'j' ? 'junctional' : 'ventricular'))) : `${e.kind === 'j' ? 'Junctional' : 'Ventricular'} escape beats`} · ${ui.esc[e.kind]}`, x: true });
    for (const k of ['SAN', 'AVN', 'HIS', 'RBB', 'LBB', 'LAF', 'LPF']) {
      const b = S.blocks[k]; if (!b && qb.key !== `B:${k}`) continue;
      if (k === 'SAN' && underNow() === 'arrest' && qb.key !== 'B:SAN') continue;   // (it is the rhythm's own item)
      const lone = !(S.blocks.AVN && S.blocks.HIS), sev = b && b.type === 'severity';
      const text = !b ? `${SITE_NAME[k]}: normal` : k === 'AVN' || k === 'HIS' ? (sev ? `${k === 'AVN' ? 'AV node' : 'His–Purkinje'}: ${lone && ui.avDegree ? ui.avDegree : AV_LEVELS[levelOf(k, b.s)].toLowerCase()}` : blockLabel(k)) : k === 'SAN' ? cap(SA_DESC[sanLevel()] || blockLabel(k)) : blockLabel(k);
      out.push({ key: `B:${k}`, cls: 'blk', full: text, text: b && SHORT[k] && k !== 'AVN' && k !== 'HIS' ? (b.type === 'delay' ? 'Incomplete RBBB' : SHORT[k]) : sev && isComplete(b) ? (k === 'AVN' ? 'Complete AV block' : 'Complete His block') : sev && k === 'HIS' && levelOf(k, b.s) === 3 ? 'High-grade AV block' : shorten(text), x: !!b });
    }
    for (const v of S.insults) out.push(v.node >= 0 && (v.kind === 'occlusion' || v.stenosis) ? { key: `I:${segmentName(v.node)}`, cls: 'isch', text: `${cap(segmentName(v.node))} ${v.stenosis ? 'narrowed' : 'occluded'} · ${fmtHours(ui.ischH)}`, x: true } : { key: `S:${v.id}`, cls: 'isch', text: insultLabel(v), x: true });
    for (const c of CONDITIONS) if (ui.struct[c.id] && !(c.id === 'fib' && cur === 'af')) out.push({ key: `C:${c.id}`, full: condText(c), text: c.id === 'wellens' ? `Wellens ${ui.struct.wellens}` : c.id === 'hyperK' && ui.struct.hyperK === 'severe' ? 'Severe hyperkalemia' : c.label, x: true });
    if (ui.device) { const g = devCfg(ui.device); out.push({ key: 'D', cls: 'dev', full: DEV_TYPES[ui.device.type].name, text: `${SHORT[ui.device.type] || DEV_TYPES[ui.device.type].name} · ${g.mode} ${g.lowerRate || 60}`, x: true }); }
    if (ui.device && ui.devFx) out.push({ key: 'F', cls: 'dev', full: `Pacemaker: ${DEV_FX[ui.devFx][1]}`, text: DEV_FX[ui.devFx][0], x: true });
    return out;
  }
  function quickRemove(key) {
    const [t, id] = [key[0], key.slice(2)];
    if (t === 'R') { if (underNow() === 'arrest') clearBlock('SAN'); else chooseRhythm('sinus'); }
    if (t === 'E') endEscape();
    if (t === 'X') setEct(null);
    if (t === 'F') setDevFx(null);
    if (t === 'B') clearBlock(id);
    if (t === 'I') { const v = insAt(id); if (v) removeIschemia(v.id); }
    if (t === 'S') removeIschemia(+id);
    if (t === 'C') setCondition(id, COND[id].options ? '' : false);
    if (t === 'D') { ui.act = 0; ui.devFx = null; setDevice(null); interpret(true); }
    if (qb.key === key) closeQuickPop();
    drawQuick(true);
  }
  function drawQuick(now) {
    if (!quick()) { if (qb.key) closeQuickPop(); return; }
    const list = quickItems(); for (const x of list) x.m = /<select|<input|class="seg"/.test(popHtml(x.key));   // (m: it has settings, an arrow says so)
    const sig = JSON.stringify(list) + qb.key;
    if (qb.key && !list.some((x) => x.key === qb.key)) closeQuickPop();
    if (sig !== qb.sig) {
      qb.sig = sig;
      const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('.qchip'), hk = had && had.dataset.key;
      $('qChips').innerHTML = list.map((x) => `<span class="qchip ${x.cls || ''}${x.m ? ' set' : ''}${x.key === qb.key ? ' on' : ''}" data-key="${esc(x.key)}"><button type="button" aria-haspopup="dialog" aria-expanded="${x.key === qb.key}"${x.full && !x.text.startsWith(x.full) ? ` title="${esc(x.full)}"` : ''}>${esc(x.text)}</button>${x.x ? `<button type="button" class="x" aria-label="Remove ${esc(x.text)}">✕</button>` : ''}</span>`).join('');
      if (hk) { const b = [...$('qChips').children].find((c) => c.dataset.key === hk); if (b) b.firstChild.focus({ preventScroll: true }); }
    }
    if (qb.key) { syncQuickPop(); if (now) placeQuickPop(); }
  }
  // ---- one item's settings, under it in the strip. The sliders move the ones in the tabs, so both always agree
  const mirror = (id, lab, val) => `<div data-of="${id}"><div class="row"><span class="lab">${lab}</span><span class="val" data-val="${val}"></span></div><input type="range" data-mirror="${id}" min="${$(id).min}" max="${$(id).max}" step="${$(id).step || 1}" value="${$(id).value}" aria-label="${lab}"></div>`;
  const segs = (name, opts, cur) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button type="button" data-${name}="${v}" aria-pressed="${v === cur}">${t}</button>`).join('')}</div>`;
  function popHtml(key) {
    const id = key.slice(2), rm = (t = 'Remove') => `<button type="button" data-rm>${t}</button>`;
    if (key === 'R') {
      const cur = underNow(), arr = S.arrhythmia && S.arrhythmia.type;
      return `<select data-rhythm aria-label="Rhythm">${RHYTHMS.flatMap((r) => (r[0] === 'sinus' ? [r, ['arrest', 'Sinus arrest']] : [r])).map(([v, n]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${n}</option>`).join('')}</select>` + (hasRate(cur) ? mirror('rate', $('rateLab').textContent, 'rateVal') : '')
        + (arr === 'flutter' && hasRate(cur) ? segs('fvar', [['0', 'Fixed block'], ['1', 'Variable block']], ui.fVar ? '1' : '0') : '')
        + (['af', 'flutter', 'vt', 'tdp', 'vf'].includes(arr) ? '<button type="button" data-do="btnShock">Shock</button>' : '') + (['avnrt', 'avrt', 'antidromic'].includes(cur) ? '<button type="button" data-do="btnAdeno">Adenosine</button>' : '');
    }
    if (key[0] === 'B') {
      const s = { SAN: ['sanSev', 'SA node', 'sanVal'], AVN: ['avnSev', 'AV node', 'avnVal'], HIS: ['hisSev', 'His–Purkinje', 'hisVal'] }[id];
      return (s ? mirror(...s) : '') + (S.blocks[id] ? rm() : '');
    }
    if (key === 'X') { const [c, n] = ui.ect || 'v0'; return (ectFits('a0', currentRhythm()) ? segs('ect', [['v', 'PVC'], ['a', 'PAC']], c) : '') + segs('every', [['0', 'Single'], ['1', 'Bigeminy'], ['2', 'Trigeminy']], n) + segs('every', [['c', 'Couplets'], ['r', 'Runs']], n) + rm(); }
    if (key === 'E') { const e = quickEscape() || {}, two = (lab, name, opts, cur) => `<div><div class="row"><span class="lab">${lab}</span></div>${segs(name, opts, cur)}</div>`;
      return (e.set ? two('Comes from', 'from', [['j', 'Junction'], ['v', 'Ventricle']], e.low ? 'v' : 'j') : '') + (e.low ? mirror('venRate', 'Rate', 'venVal') : mirror('junRate', 'Rate', 'junVal')) + rm('Restore conduction'); }
    if (key[0] === 'I') { const v = insAt(id); return segs('isch', [['narrow', 'Narrowed'], ['occlude', 'Occluded']], v && v.stenosis ? 'narrow' : 'occlude') + mirror('ischTime', S.insults.length > 1 ? 'Time since onset (all arteries)' : 'Time since onset', 'ischVal') + rm(); }
    if (key[0] === 'C' && COND[id].options) return segs('opt', COND[id].options.map((o) => [o[0], esc(o[1])]), ui.struct[id]) + rm();
    if (key === 'C:sinarr') return breathHtml() + rm();
    if (key === 'D') {   // (its faults, no capture, undersensing and oversensing, are typed and have a chip of their own: their row ran out of this box)
      const g = devCfg(ui.device), modes = window.ECGQuickParse.MODES[ui.device.type];
      return `<select data-devtype aria-label="Device">${Object.keys(DEV_TYPES).map((t) => `<option value="${t}"${t === ui.device.type ? ' selected' : ''}>${DEV_TYPES[t].name}</option>`).join('')}</select>`
        + `<label><span class="lab">Mode</span><select data-mode>${modes.map((m) => `<option${m === g.mode ? ' selected' : ''}>${m}</option>`).join('')}</select></label>`
        + `<div><div class="row"><span class="lab">Lower rate</span><span class="val" data-lrv>${g.lowerRate || 60} bpm</span></div><input type="range" data-lower min="30" max="120" step="5" value="${g.lowerRate || 60}" aria-label="Lower rate"></div>`
        + (/R$/.test(g.mode) ? `<div><div class="row"><span class="lab">Patient activity</span><span class="val" data-actv>${actText()}</span></div><input type="range" data-act min="0" max="100" step="10" value="${Math.round((ui.act || 0) * 100)}" aria-label="Patient activity, for the rate response"></div>` : '') + rm();
    }
    return rm();
  }
  const actText = () => (!ui.act ? 'At rest' : ui.act < 0.4 ? 'Walking' : ui.act < 0.8 ? 'Brisk' : 'Running');
  // (which controls it holds: redrawn when that changes, e.g. an escape rhythm comes on; the values alone are only synced)
  const popShape = (key) => popHtml(key).replace(/ (value|selected)(="[^"]*")?/g, '').replace(/data-(lrv|actv)>[^<]*/g, '');
  function openQuickPop(key) {
    if (!quick()) return;
    hideQuickList(); qb.key = key; qb.shape = '';
    drawQuick(true);
  }
  function closeQuickPop() { if (!qb.key) return; qb.key = null; $('qPop').hidden = true; drawQuick(); }
  function placeQuickPop() {
    const c = [...$('qChips').children].find((x) => x.dataset.key === qb.key), p = $('pane3d').getBoundingClientRect(); if (!c) return;
    const r = c.getBoundingClientRect(); $('qPop').style.left = `${Math.max(8, Math.min(p.width - 258, r.left - p.left))}px`; $('qPop').style.top = `${r.bottom - p.top + 7}px`;
  }
  function syncQuickPop() {
    const rs = qb.key === 'R' && $('qPop').querySelector('[data-rhythm]'); if (rs && qb.rs !== underNow()) { qb.rs = underNow(); rs.value = qb.rs; }   // (atrial tachycardia ↔ ectopic atrial rhythm by the slider)
    const p = $('qPop'), sh = popShape(qb.key);
    if (sh !== qb.shape) { const f = p.contains(document.activeElement); qb.shape = sh; p.innerHTML = popHtml(qb.key); p.hidden = false; placeQuickPop(); if (f) { const el = p.querySelector('input,select,button'); if (el) el.focus({ preventScroll: true }); } }
    for (const v of p.querySelectorAll('[data-val]')) if (v.textContent !== $(v.dataset.val).textContent) v.textContent = $(v.dataset.val).textContent;
    for (const i of p.querySelectorAll('[data-mirror]')) if (i !== document.activeElement && i.value !== $(i.dataset.mirror).value) i.value = $(i.dataset.mirror).value;
    const g = qb.key === 'D' && devCfg(ui.device); if (g) { p.querySelector('[data-lrv]').textContent = `${g.lowerRate || 60} bpm`; }
  }

  // ---- the suggestions
  // with nothing typed: what would usually come next on this heart, then everything, by group
  function quickIdle() {
    const Q = window.ECGQuickParse, by = (n) => Q.LIST.find((e) => e.name.startsWith(n)), cur = currentRhythm(), s = [];
    const add = (n, label) => { const e = by(n); if (e) s.push({ label: label || e.name, group: 'For this heart', items: e.items }); };
    if (['vt', 'vf', 'tdp', 'af', 'flutter'].includes(cur)) add('Shock');
    if (['avnrt', 'avrt', 'antidromic'].includes(cur)) add('Adenosine');
    if (!ui.device && ((S.blocks.AVN && isComplete(S.blocks.AVN)) || S.blocks.HIS || sanLevel() >= 3)) add('Dual chamber pacemaker');
    if (!ui.device && S.blocks.LBB && ui.struct.hf) add('CRT-D');
    if (S.insults.length) for (const h of [1, 12, 720]) if (h !== ui.ischH && stopOf(h) <= ischLast()) s.push({ label: `Time since onset: ${Q.timeText(h)}`, group: 'For this heart', items: [{ k: 'time', h }] });
    return s.concat(Q.LIST.map((e) => ({ label: e.name, group: e.group, items: e.items })));
  }
  function hideQuickList() { $('qList').hidden = true; $('qIn').setAttribute('aria-expanded', 'false'); $('qIn').removeAttribute('aria-activedescendant'); qb.sel = -1; }
  function drawQuickList() {
    const Q = window.ECGQuickParse, t = $('qIn').value, p = Q.parse(t, qNow()), idle = !t.trim();
    qb.sugs = idle ? quickIdle() : Q.suggest(t);
    // a word still being typed: its first suggestion is ready for Enter; a line understood as it is: Enter adds the line
    const last = p.toks[p.toks.length - 1], half = !idle && last && last.ok === false && !/[\s,;]$/.test(t);
    qb.sel = half && qb.sugs.length && !qb.sugs[0].near ? 0 : -1;   // (near: a list to choose from, nothing chosen)
    const sum = Q.summary(p.items); let html = '';
    if (sum.length) html += `<div class="qsum"><kbd>Enter ↵</kbd><b>${sum.map(esc).join(' · ')}</b></div>`;
    const seen = p.toks.filter((x) => x.see).map((x) => t.slice(x.at, x.end)), rest = half && qb.sugs.length ? qb.sugs[0].unknown || [] : null, no = p.unknown.filter((u) => !seen.includes(u) && (!rest || rest.includes(u)));   // ("av b": the suggestions take both words, so neither is a mistake)
    const timed = p.items.some((x) => x.k === 'time') && !p.items.some((x) => x.k === 'mi') && !S.insults.length;
    if (p.notes.length || no.length || timed) html += `<div class="qno${p.see.length ? ' see' : ''}">${esc(p.notes.length ? p.notes.join('. ') : no.length ? `Not understood: ${no.join(' ')}` : 'A time needs an occluded or narrowed artery')}</div>`;
    let g = '';
    qb.sugs.forEach((s, i) => { if (s.group !== g) { g = s.group; html += `<h5>${esc(g)}</h5>`; } html += `<div role="option" id="qo${i}" data-i="${i}" aria-selected="${i === qb.sel}">${esc(s.label)}</div>`; });
    $('qList').innerHTML = html; $('qList').hidden = !html; $('qList').scrollTop = 0;
    $('qIn').setAttribute('aria-expanded', String(!!html)); markQuick();
  }
  function markQuick() {
    for (const o of $('qList').querySelectorAll('[role=option]')) o.setAttribute('aria-selected', String(+o.dataset.i === qb.sel));
    const o = qb.sel >= 0 && $(`qo${qb.sel}`); if (o) { o.scrollIntoView({ block: 'nearest' }); $('qIn').setAttribute('aria-activedescendant', o.id); } else $('qIn').removeAttribute('aria-activedescendant');
  }
  // what is on the heart that a typed finding must be able to stand beside, as the parser's items: a rhythm that is not the sinus node's, or the escape of a stopped sinus node
  function qNow() {
    const cur = currentRhythm(); if (cur !== 'sinus') return [{ k: 'rhythm', v: cur, name: RHYTHMS.find((r) => r[0] === cur)[1] }]; if (sanLevel() !== 4) return [];
    const low = isComplete(S.blocks.HIS), rate = low ? ui.esc.v : ui.esc.j, name = low ? (rate > 50 ? 'Accelerated idioventricular rhythm' : 'Ventricular escape rhythm') : rate > 100 ? 'Junctional tachycardia' : rate > 60 ? 'Accelerated junctional rhythm' : 'Junctional rhythm';
    return [{ k: 'block', site: 'SAN', type: 'arrest', name }, ...(rate ? [{ k: 'esc', [low ? 'v' : 'j']: rate, name }] : [])];
  }
  function quickTake(items, unknown) {
    if (!items.length) return;
    items = [...items]; unknown = [...(unknown || [])]; window.ECGQuickParse.fit(items, unknown, [], qNow());   // (a suggestion picked from the list too)
    if (!items.length) { if (unknown.length) { $('qIn').value = unknown.join(' '); drawQuickList(); } return; }
    const left = unknown.join(' ');
    $('qIn').value = left; if (left) drawQuickList(); else hideQuickList();   // (what was not understood stays in the bar, named)
    qb.busy = (qb.busy || Promise.resolve()).then(() => qApply(items)).catch((e) => console.error(e));
  }
  function initQuick() {
    if (!QBAR) return;
    document.body.classList.add('qbar');
    if (!isM()) toggleControls(false);
    // (a very narrow bar, the ECG expanded: the tabs as the phone's pictures, the open one by its name)
    for (const t of document.querySelectorAll('#tabs button')) {
      const n = document.createElement('span'); n.className = 'tn'; n.textContent = t.title = t.firstChild.textContent.trim();
      t.replaceChild(n, t.firstChild); t.prepend(document.querySelector(t.dataset.tab === 'devices' ? '#mDev svg' : `#mTabs [data-tab="${t.dataset.tab}"] svg`).cloneNode(true));
    }
    const inp = $('qIn'), Q = window.ECGQuickParse;
    inp.addEventListener('focus', () => { closeQuickPop(); drawQuickList(); });
    inp.addEventListener('click', () => { if ($('qList').hidden) drawQuickList(); });
    inp.addEventListener('input', drawQuickList);
    inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) hideQuickList(); }, 120));
    inp.addEventListener('keydown', (e) => {
      const n = qb.sugs.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if ($('qList').hidden) drawQuickList(); if (!n) return; qb.sel = e.key === 'ArrowDown' ? (qb.sel + 1) % n : qb.sel <= 0 ? n - 1 : qb.sel - 1; markQuick(); }
      else if (e.key === 'Tab' && qb.sel >= 0 && inp.value.trim() && qb.sugs[qb.sel].text) { e.preventDefault(); inp.value = `${qb.sugs[qb.sel].text} `; drawQuickList(); }   // (completes the word, to go on typing)
      else if (e.key === 'Enter') { e.preventDefault(); const s = qb.sel >= 0 && qb.sugs[qb.sel]; if (s) quickTake(s.items, s.unknown); else { const p = Q.parse(inp.value, qNow()); quickTake(p.items, p.unknown); } }
      else if (e.key === 'Escape') { e.stopPropagation(); if ($('qList').hidden) inp.blur(); else hideQuickList(); }
    });
    $('qList').addEventListener('mousedown', (e) => e.preventDefault());   // (the bar keeps the cursor)
    $('qList').addEventListener('click', (e) => { const o = e.target.closest('[role=option]'); if (o) { const s = qb.sugs[+o.dataset.i]; quickTake(s.items, s.unknown); } });
    $('btnCtl').addEventListener('click', () => { closeQuickPop(); const open = $('controls').classList.contains('collapsed'); if (!open) { toggleControls(false); return; } setTab(ui.tab, false, true); emit('tab', ui.tab); });
    // (the switch's other half: the tabs put away, the bar back and ready to type in)
    $('btnType').addEventListener('click', () => { closeQuickPop(); if (!$('controls').classList.contains('collapsed')) toggleControls(false); inp.focus(); });
    $('qChips').addEventListener('click', (e) => { const c = e.target.closest('.qchip'); if (!c) return; if (e.target.closest('.x')) quickRemove(c.dataset.key); else if (qb.key === c.dataset.key) closeQuickPop(); else openQuickPop(c.dataset.key); });
    const setLower = (v) => { if (ui.device && v !== (devCfg(ui.device).lowerRate || 60)) programDevice({ lowerRate: v }); };   // (the device follows the slider as it moves, as the rate slider)
    const P = $('qPop');
    P.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.mirror) nudge(t.dataset.mirror, t.value, 'input');
      if ('lower' in t.dataset) setLower(+t.value);
      if ('breath' in t.dataset) setBreaths(+t.value);
      if ('act' in t.dataset) { ui.act = +t.value / 100; S.setDeviceActivity(ui.act); P.querySelector('[data-actv]').textContent = actText(); }
      drawQuick();
    });
    P.addEventListener('change', (e) => {
      const t = e.target, d = t.dataset;
      if (d.mirror) nudge(d.mirror, t.value, 'change');
      if ('rhythm' in d) chooseUnder(t.value);
      if ('lower' in d) setLower(+t.value);
      if ('mode' in d) programDevice({ mode: t.value });
      if ('devtype' in d) { ui.act = 0; setDevice({ type: t.value }); interpret(true); }
      drawQuick();
    });
    P.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; const d = b.dataset, id = qb.key && qb.key.slice(2);
      if ('rm' in d) quickRemove(qb.key);
      else if (d.do) { $(d.do).click(); closeQuickPop(); }
      else if (d.isch) { const v = insAt(id); if (v && !!v.stenosis !== (d.isch === 'narrow')) putIschemia(v.node, d.isch === 'narrow', ui.ischH); }
      else if (d.opt) setCondition(id, d.opt);
      else if (d.ect || d.every) setEct((d.ect || ui.ect[0]) + (d.every || ui.ect[1]));
      else if ('fvar' in d) setFlutterVar(d.fvar === '1');
      else if (d.from) { const e = quickEscape(); if (e) setEscape(d.from === 'v', !e.own); }
      drawQuick();
    });
    document.addEventListener('pointerdown', (e) => { if (qb.key && !e.target.closest('#qPop, #qChips')) closeQuickPop(); }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeQuickPop(); });
    new ResizeObserver(() => {
      const h = document.querySelector('#pane3d .pane-head'), c = $('qChips'), p = $('pane3d'), y = p.getBoundingClientRect().top; if (!h.offsetHeight) return;
      p.style.setProperty('--qh', `${h.offsetHeight}px`); p.style.setProperty('--qh1', `${Math.round(c.getBoundingClientRect().top - y)}px`); if (qb.key) placeQuickPop();
    }).observe(document.querySelector('#pane3d .pane-head'));
    drawQuick();
  }

  // ---------------------------------------------------------------------------
  // Shareable scenario links (#r=72&a=af&b=LAF.complete&o=812&h=12&s=lvh,peri…)
  // and ECG export. The link holds settings, not the simulation, so a shared
  // scenario re-runs from the same starting point.
  // ---------------------------------------------------------------------------
  const STRUCT_KEYS = CONDITIONS.filter((c) => !c.options).map((c) => c.id);
  const ARR_TYPES = ['af', 'flutter', 'ectopic', 'mat', 'avnrt', 'avrt', 'antidromic', 'vt', 'tdp', 'vf'];
  // Coronary node numbers in share links. Links made before the left main was lengthened
  // (no c=2) number the nodes of the old tree: each is mapped to the same branch, at the
  // same fraction along it, in the current tree.
  const CORONARY_VERSION = '2';
  const LEGACY_TREE = [['LM', 3], ['LAD', 31], ['D1', 13], ['D2', 13], ['LCx', 16], ['OM1', 21], ['OM2', 19], ['RCA', 29], ['AM', 8], ['PDA', 23], ['PLV', 16]];
  function legacyNode(id) {
    let k = id;
    for (const [b, n] of LEGACY_TREE) {
      if (k < n) { const ids = M.coronary.allBranches[b]; return ids && ids.length ? ids[Math.round(k / Math.max(1, n - 1) * (ids.length - 1))] : -1; }
      k -= n;
    }
    return -1;
  }
  function scenarioLink() {
    const q = new URLSearchParams();
    q.set('r', ui.rate);
    const arr = S.arrhythmia && S.arrhythmia.type;
    if (arr && ARR_TYPES.includes(arr)) q.set('a', arr);
    if (arr === 'vt' && S.arrhythmia.exit) q.set('vx', S.arrhythmia.exit);   // (VT exit site)
    else if (ui.avnrt || (S.retroLog || []).filter((x) => x.t > S.t - 3000).length >= 4) q.set('a', 'avnrt');
    if (arr && (arr === 'af' || arr === 'flutter') && S.vResponse) q.set('v', Math.round(S.vResponse));
    if (arr === 'flutter' && S.vVariable) q.set('fv', S.vVariable.join('-'));
    if (S.sinusArr) q.set('sar', `${S.sinusArr.amp}-${S.sinusArr.period}`);   // (variable flutter block, e.g. fv=2-4)
    const blocks = Object.entries(S.blocks).map(([site, b]) => (b.type === 'severity' ? `${site}.s${Math.round(b.s * 100)}` : site === 'SAN' && b.type === 'sa-exit' && b.n === 4 ? 'SAN.sa-exit4' : `${site}.${b.type}`));
    if (ui.esc.j !== ESC_DEF.j) q.set('je', ui.esc.j);
    if (ui.esc.v !== ESC_DEF.v) q.set('ve', ui.esc.v);
    if (blocks.length) q.set('b', blocks.join(','));
    if (ui.ect) q.set('ec', ui.ect);   // (repeating PVCs or PACs)
    if (ui.fVar) q.set('fv', ui.fVar.join('-'));
    if (ui.devFx) q.set('dfx', ui.devFx);
    const occ = S.insults.filter((x) => x.kind === 'occlusion').map((x) => x.node), sub = S.insults.filter((x) => x.kind === 'subendo' && !x.stenosis).map((x) => x.cell), nar = S.insults.filter((x) => x.stenosis).map((x) => x.node);
    if (occ.length) q.set('o', occ.join(','));
    if (nar.length) q.set('n', nar.join(','));
    if (sub.length) q.set('se', sub.join(','));
    if (occ.length || nar.length) q.set('c', CORONARY_VERSION);
    if (S.insults.length) q.set('h', ui.ischH);
    const st = STRUCT_KEYS.filter((k) => ui.struct[k]);
    if (st.length) q.set('s', st.join(','));
    for (const c of CONDITIONS) if (c.options && ui.struct[c.id]) q.set(c.id, ui.struct[c.id]);
    return `${INAPP ? window.ECGInApp.site : EDU ? 'https://ecgstudio.app/' : location.origin + location.pathname}#${q.toString()}`;
  }
  // Parse (and validate: links come from anywhere) the scenario in the address,
  // applying what has to be known before the heart is built.
  function readScenario(hash = location.hash.slice(1)) {
    if (hash.length < 2) return null;
    const q = new URLSearchParams(hash), ints = (k) => (q.get(k) || '').split(',').filter((x) => /^\d+$/.test(x)).map(Number);
    const r = +q.get('r');
    if (r >= 30 && r <= 180) { ui.rate = Math.round(r); $('rate').value = ui.rate; $('rateVal').textContent = `${ui.rate} bpm`; }
    for (const k of (q.get('s') || '').split(',')) if (STRUCT_KEYS.includes(k)) ui.struct[k] = true;
    for (const c of CONDITIONS) { const v = q.get(c.id); if (c.options && c.options.some((o) => o[0] === v)) ui.struct[c.id] = v; }
    const sar = /^[\d.]+-(\d{4,5})$/.exec(q.get('sar') || ''), br = window.ECGQuickParse.BREATHS;   // (sinus arrhythmia: how fast the breathing is; Training's links say only this)
    if (sar) { ui.struct.sinarr = true; ui.breaths = Math.max(br.min, Math.min(br.max, Math.round(60000 / sar[1]))); }
    if (ui.struct.rvh) ui.struct.rvs = false;
    if (q.get('ap')) ui.struct.ap = true;   // links made when WPW had a site option (ap=left-lateral)
    // (lp=, in Training's links until claude/redesign-1 round 14, named a heart of its own for RBBB or LPFB: ignored)
    const a = q.get('a'), v = +q.get('v'), h = +q.get('h');
    return {
      arr: ARR_TYPES.includes(a) ? a : null, dfx: Object.prototype.hasOwnProperty.call(DEV_FX, q.get('dfx')) ? q.get('dfx') : null, ect: Object.prototype.hasOwnProperty.call(ECT, q.get('ec')) ? q.get('ec') : null, vx: q.get('vx') === 'scar' || Object.prototype.hasOwnProperty.call(LH.VT_EXITS, q.get('vx')) ? q.get('vx') : null, vRate: v >= 30 && v <= 180 ? Math.round(v) : null, fVar: (q.get('fv') || '').split('-').map(Number).filter((x) => x >= 2 && x <= 6), sar: (q.get('sar') || '').split('-').map(Number),
      blocks: (q.get('b') || '').split(',').map((x) => x.split('.')).filter(([site, type]) => BLOCK_MENU[site] && (BLOCK_MENU[site].some((m) => m[0] === type) || ((site === 'AVN' || site === 'HIS') && /^s\d{1,3}$/.test(type)))),
      esc: ['je', 've'].map((k) => (q.has(k) && isFinite(+q.get(k)) ? Math.max(0, Math.min(140, Math.round(+q.get(k)))) : null)),
      occ: ints('o'), nar: ints('n'), nsev: +q.get('ns') || 1, legacyCor: q.get('c') !== CORONARY_VERSION, sub: ints('se'), pm: (/^([A-Za-z]+)\.(\d{2,3})$/.exec(q.get('pm') || '') || []).slice(1), h: isFinite(h) && h > 0 ? ISCH_STOPS[stopOf(h)][0] : 1,
    };
  }
  function applyScenario(sc) {
    if (sc.esc && (sc.esc[0] !== null || sc.esc[1] !== null)) { ui.esc = { j: sc.esc[0] !== null ? sc.esc[0] : ESC_DEF.j, v: sc.esc[1] !== null ? sc.esc[1] : ESC_DEF.v }; applyEscape(); }
    const nodes = M.coronary.nodes.length, sub = !SUBENDO_ON ? [] : sc.sub.filter((c) => c < A.n && (A.label[c] === LH.LAB.LV || A.label[c] === LH.LAB.RV));
    const cor = M.coronary, offered = (list) => (sc.legacyCor ? list.map(legacyNode) : list).filter((n) => n >= 0).filter((n) => n < nodes && (cor.branches[cor.nodes[n].branch] || (cor.sites && cor.sites[cor.nodes[n].branch])));   // (site branches too: S1, D1 from Training)   // offered vessels only (links made before an anatomy change may name side branches)
    const occ = offered(sc.occ), nar = offered(sc.nar);
    // a healthy stretch first, so the interpretation has this heart's normal beat to compare with
    if (sc.blocks.length || occ.length || nar.length || sub.length) { S.run(2600); captureRef(); ecg.full = true; }
    for (const [site, type] of sc.blocks) {
      if (/^s\d/.test(type)) { const v = Math.min(100, +type.slice(1)) / 100; if (v > 0) S.setBlock(site, 'severity', { s: v }); continue; }   // (AV conduction sliders: AVN.s45)
      const m = BLOCK_MENU[site].find((x) => x[0] === type); S.setBlock(site, type === 'sa-exit4' ? 'sa-exit' : type, m[2] || {});
    }
    renderBlockList();
    if (occ.length || nar.length || sub.length) {
      for (const n of occ) S.addOcclusion(n);
      for (const n of nar) S.addStenosis(n, { sev: sc.nsev >= 0.3 && sc.nsev <= 2 ? sc.nsev : 1 });   // (ns: narrowing severity, from Training)
      if (SUBENDO_ON) for (const c of sub) S.addSubendocardial(c, 55);
      setIschTime(sc.h); recolorIschemia(); renderIschList();
    }
    // (a pacemaker ECG from Training: pm=<strip>.<lower rate>, the settings and lead fault of Device.STRIPS)
    const strips = window.ECGDevice.STRIPS, pm = sc.pm[0];
    if (pm && Object.prototype.hasOwnProperty.call(strips, pm)) setDevice({ type: strips[pm].type, set: { ...strips[pm].set, lowerRate: Math.max(40, Math.min(100, +sc.pm[1])) } });
    if (sc.sar[0] > 0) S.setSinusArrhythmia({ amp: sc.sar[0], period: sc.sar[1] || 5000 });   // (sinus arrhythmia: share links from Training)
    if (sc.arr) {
      if (sc.vRate) ui.vRate = sc.vRate;
      ui.fVar = sc.arr === 'flutter' && sc.fVar.length ? sc.fVar : null;
      const r = ui.rate;
      if (sc.arr === 'vt') { ui.vtExit = sc.vx || 'auto'; }
      if (sc.arr === 'ectopic' && r > 100) ui.preAtrRate = 72;   // (atrial tachycardia: its rate is not the sinus rate to go back to)
      startRhythm(sc.arr === 'ectopic' && r > 100 ? 'at' : sc.arr);
      if (sc.arr === 'mat' || sc.arr === 'ectopic') { ui.rate = r; S.setRate(r); }
      syncRate();
    }
    if (sc.ect && ectFits(sc.ect, currentRhythm())) setEct(sc.ect);
    if (sc.dfx && ui.device) setDevFx(sc.dfx);
    placeAPMarker(); interpret(true);
  }
  function toast(html, ms = 2600) {
    const t = $('toast'); t.innerHTML = html; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(() => { t.hidden = true; }, ms);
  }
  async function shareScenario() {
    const url = scenarioLink();
    if (!INAPP) history.replaceState(null, '', url.replace(/^[^#]*/, ''));
    try { await navigator.clipboard.writeText(url); toast('Link copied: it reopens this scenario (rhythm, blocks, ischemia and conditions).'); }
    catch (e) {                                                   // no clipboard access (http, some browsers): show the link to copy by hand
      toast('Copy this link to share the scenario:<input readonly>', 12000);
      const inp = $('toast').querySelector('input'); inp.value = url; inp.focus(); inp.select();
    }
  }
  // ---------------------------------------------------------------------------
  // Pop-out ECG (website, desktop; the author: the ECG on the main screen for students while the heart is driven on a
  // side screen). A second window of this page's origin: the same paper drawn into its canvas each frame (the drawing
  // state swapped in, as for the PNG sheet), the analysis copied in, and a button that hides it (measurements only).
  // ---------------------------------------------------------------------------
  const POP_KEYS = ['canvas', 'ctx', 'grid', 'mm', 'W', 'H', 'ox', 'oy', 'lastCursor', 'full'];
  const pop = { win: null, st: null, paper: null, size: '', strips: '', text: '' };
  const POP_ONLY_KEY = 'ecgstudio.popMeasOnly';
  function popOpen() {
    if (pop.win && !pop.win.closed) { pop.win.focus(); return; }
    const w = window.open('', 'ecgstudio-ecg', 'popup,width=1280,height=800');
    if (!w) { toast('The browser blocked the new window: allow pop-ups for this site, then try again.'); return; }
    let only = false; try { only = localStorage.getItem(POP_ONLY_KEY) === '1'; } catch (e) { /* storage unavailable */ }
    const d = w.document;
    d.open();
    d.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ECG Studio · ECG</title><style>
html, body { margin: 0; height: 100%; background: #ffffff; color: #121b26; font: 15px/1.4 "IBM Plex Sans", system-ui, sans-serif; }
body { display: flex; flex-direction: column; }
header { display: flex; gap: 14px; align-items: flex-start; padding: 12px 16px 10px; border-bottom: 1px solid #e3e8ec; }
#info { flex: 1; min-width: 0; }
#rhythm { font-weight: 600; font-size: 18px; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.chip { font: 500 14px/1 "IBM Plex Mono", ui-monospace, monospace; padding: 6px 9px; border-radius: 5px; background: #f2f5f7; border: 1px solid #dde3e8; }
.chip em { font: normal 13px/1 "IBM Plex Sans", system-ui, sans-serif; color: #5d6c79; margin-right: 6px; }
.chip.flag { border-color: #e6a0b0; background: #fdf0f3; }
ul { margin: 6px 0 0; padding-left: 20px; }
li.head { font-weight: 600; }
button { font: inherit; font-size: 14px; padding: 7px 13px; border-radius: 6px; border: 1px solid #c9d2d9; background: #ffffff; color: inherit; cursor: pointer; white-space: nowrap; }
button:hover { background: #f2f5f7; }
#wrap { flex: 1; min-height: 0; position: relative; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
#key { position: absolute; left: 10px; bottom: 8px; padding: 4px 7px; border-radius: 4px; background: rgba(255,255,255,0.88); color: #2559b0; font-size: 14px; } #key[hidden] { display: none; }
#key i { display: inline-block; width: 20px; height: 3px; margin-right: 7px; vertical-align: 4px; background: #2f6fd6; } #key.none i { display: none; }
body.only #rhythm, body.only ul, body.only .ax { display: none; }
body.only .chip.flag { border-color: #dde3e8; background: #f2f5f7; }
body.only .chips { margin-top: 0; }
</style></head><body${only ? ' class="only"' : ''}><header><div id="info"><div id="rhythm"></div><div class="chips" id="chips"></div><ul id="findings"></ul></div>
<button type="button" id="toggle">${only ? 'Show analysis' : 'Measurements only'}</button></header><div id="wrap"><canvas id="c"></canvas><div id="key" hidden><i></i><span></span></div></div></body></html>`);
    d.close();
    d.getElementById('toggle').addEventListener('click', () => {
      const on = d.body.classList.toggle('only');
      d.getElementById('toggle').textContent = on ? 'Show analysis' : 'Measurements only';
      try { localStorage.setItem(POP_ONLY_KEY, on ? '1' : '0'); } catch (e) { /* storage unavailable */ }
    });
    const cv = d.getElementById('c');
    pop.win = w; pop.st = { canvas: cv, ctx: cv.getContext('2d'), grid: document.createElement('canvas'), full: true }; pop.paper = Object.assign({}, PAPER);
    pop.size = ''; pop.text = '';
    $('btnPopout').textContent = 'ECG window open';
  }
  // draw into the pop-out with its own size and paper (the main page's state put back afterwards)
  function withPop(fn) {
    const keep = {}, keepP = Object.assign({}, PAPER);
    for (const k of POP_KEYS) keep[k] = ecg[k];
    for (const k of POP_KEYS) ecg[k] = pop.st[k];
    Object.assign(PAPER, pop.paper);
    try { fn(); } finally {
      for (const k of POP_KEYS) pop.st[k] = ecg[k];
      pop.paper = Object.assign({}, PAPER);
      for (const k of POP_KEYS) ecg[k] = keep[k];
      Object.assign(PAPER, keepP);
    }
  }
  function popFrame(full) {
    if (!pop.win) return;
    if (pop.win.closed) { pop.win = null; pop.st = null; $('btnPopout').textContent = 'Pop out'; return; }
    const d = pop.win.document, wrap = d.getElementById('wrap'); if (!wrap) return;
    const w = wrap.clientWidth, h = wrap.clientHeight, dpr = Math.min(2, pop.win.devicePixelRatio || 1), size = `${w}x${h}x${dpr}`, strips = ui.strips.join();
    if (!w || !h) return;
    if (size !== pop.size || strips !== pop.strips) { pop.size = size; pop.strips = strips; withPop(() => resizeECG({ w, h, dpr })); }
    else if (full) pop.st.full = true;   // (the main paper redrawn in full: a new run, a share link)
    withPop(drawECG);
    const key = d.getElementById('key'), kt = compareText();
    if (key.lastChild.textContent !== kt) { key.lastChild.textContent = kt; key.hidden = !kt; key.classList.toggle('none', /^No /.test(kt)); }
    // the analysis, as on the main page (copied when it changes)
    const text = $('rhythm').textContent + '|' + $('chips').innerHTML + '|' + $('findings').innerHTML;
    if (text !== pop.text) {
      pop.text = text;
      d.getElementById('rhythm').textContent = $('rhythm').textContent;
      d.getElementById('chips').innerHTML = $('chips').innerHTML.replace(/ · ([a-z ]+)</g, '<span class="ax"> · $1</span><');   // (measurements only: no "normal axis", no highlighted values)
      d.getElementById('findings').innerHTML = $('findings').innerHTML;
    }
  }
  // The ECG as shown, with the interpretation above it and a "simulated" stamp
  // The 12-lead sheet of a saved picture, drawn offscreen at the size given
  // (from the last 10 s in time order: the sheet on
  // screen is a sweep, split at the drawing line with an erase bar ahead of it, so a save mid-sweep cut the strip in two)
  function sheetCanvas(size) {
    const keep = { canvas: ecg.canvas, ctx: ecg.ctx, grid: ecg.grid, mm: ecg.mm, W: ecg.W, H: ecg.H, ox: ecg.ox, oy: ecg.oy, lastCursor: ecg.lastCursor, buf: ecg.buf, nb: ecg.nb }, keepP = Object.assign({}, PAPER);
    // the ring buffer rotated so index 0 is the oldest sample (the newest is at the sweep's cursor)
    // (the last 10 s in order, oldest first; a page not yet full (under 10 s since a reset or a new scenario) is drawn from the
    // left as on screen: rotated, its blank start pushed the trace to the right edge (the ECG library's VF image))
    const cur = Math.floor((S.t + ecg.t0) % PAGE), full = !Number.isNaN(ecg.buf[0][(cur + 1) % PAGE]);
    const turn = (list) => list.map((b) => { const r = new Float32Array(PAGE); for (let i = 0; i < PAGE; i++) r[i] = full ? b[(cur + 1 + i) % PAGE] : (i <= cur ? b[i] : NaN); return r; });
    const cv = document.createElement('canvas');
    Object.assign(ecg, { canvas: cv, ctx: cv.getContext('2d'), grid: document.createElement('canvas'), buf: turn(ecg.buf), nb: turn(ecg.nb), export: true });
    try { resizeECG(size); ecg.full = true; drawECG(); }
    finally { Object.assign(ecg, keep, { full: true, export: false }); Object.assign(PAPER, keepP); }
    return cv;
  }
  function saveEcgPng() {
    // (16:9, 2560 × 1440, whatever the window's shape: it fills a slide or a projector. The type is sized to be read from a seat)
    const W = 1280, H = 720, dpr = 2, pad = 16, FF = '"IBM Plex Sans", system-ui, sans-serif';
    const cv = document.createElement('canvas'); cv.width = W * dpr; cv.height = H * dpr;
    const g = cv.getContext('2d'); g.scale(dpr, dpr); g.textBaseline = 'top';
    // words packed into lines of the sheet's width: an item starts a new line only when it does not fit on this one
    const pack = (items, gap, font) => {
      g.font = font; const out = []; let line = '';
      for (const it of items) {
        if (line && g.measureText(line + gap + it).width > W - 2 * pad) { out.push(line); line = ''; }
        line = line ? line + gap + it : it;
        while (g.measureText(line).width > W - 2 * pad) {
          let i = line.length; while (i > 0 && g.measureText(line.slice(0, i)).width > W - 2 * pad) i = line.lastIndexOf(' ', i - 1);
          if (i <= 0) break; out.push(line.slice(0, i)); line = line.slice(i + 1);
        }
      }
      return line ? out.concat(line) : out;
    };
    const F1 = `600 21px ${FF}`, F2 = `500 15.5px ${FF}`, F3 = `15.5px ${FF}`;
    const rows = pack([$('rhythm').textContent.trim()], '', F1).map((t) => [t, F1, '#121b26', 29])
      .concat(pack([...$('chips').children].map((c) => [...c.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' ')), '   ·   ', F2).map((t) => [t, F2, '#3c4a57', 23]))
      .concat(pack([...$('findings').querySelectorAll('li')].map((li) => '• ' + li.textContent.trim()), '     ', F3).map((t) => [t, F3, '#121b26', 23]));
    const head = 12 + rows.reduce((s, x) => s + x[3], 0) + 6, foot = 26;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    let y = 12; for (const [t, f, c, h] of rows) { g.font = f; g.fillStyle = c; g.fillText(t, pad, y); y += h; }
    g.drawImage(sheetCanvas({ w: W, h: H - head - foot, dpr }), 0, head, W, H - head - foot);
    const fy = H - foot + 7; g.font = `12px ${FF}`; g.fillStyle = '#5d6c79';
    g.fillText('ECG Studio · simulated 12-lead ECG, for education; not a patient record · 25 mm/s · 10 mm/mV', pad, fy);
    g.textAlign = 'right'; g.fillText(new Date().toLocaleString(), W - pad, fy);
    const key = compareText();
    if (key) {
      const x = W - pad - 190; g.fillStyle = '#2559b0'; g.fillText(key, x, fy);
      if (!/^No /.test(key)) { g.fillStyle = NORMAL_BLUE; g.fillRect(x - g.measureText(key).width - 28, fy + 6, 22, 2); }
    }
    cv.toBlob(async (blob) => {
      const a = document.createElement('a'), d = new Date(), z = (n) => String(n).padStart(2, '0');
      const name = `ecgstudio-ecg-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.png`;
      if (isM()) {                                                // phones: the share sheet (save to Photos, send…)
        const file = new File([blob], name, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: 'ECG Studio ECG' }); return; } catch (e) { if (e.name === 'AbortError') return; }
        }
      }
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }, 'image/png');
  }

  // ---------------------------------------------------------------------------
  // Phones (portrait). Heart above, ECG one lead group at a time below, controls
  // in a bottom sheet opened from the tab bar. Gestures on the heart replace the
  // tab-dependent clicks: tap = PAC/PVC (bursts start arrhythmias), tap the
  // conduction system in the cut view = blocks, press and hold = ischemia.
  // Sheets, menus and full-screen views close with the system back button.
  // ---------------------------------------------------------------------------
  const MQ_PORT = matchMedia('(max-width: 743px) and (orientation: portrait)');
  const MQ_LAND = matchMedia('(max-height: 500px) and (orientation: landscape) and (pointer: coarse)');
  // tablets held upright (744 px and wider: the iPad mini up): the phone layout, with the full 12-lead sheet and a lead II
  // rhythm strip in the ECG pane instead of one lead group (body.t). Narrower tablets (7") keep the phone's lead groups;
  // tablets held sideways get the desktop layout.
  const MQ_TAB = matchMedia('(min-width: 744px) and (max-width: 1100px) and (orientation: portrait) and (pointer: coarse)');
  // touch tablets held sideways (body.t.tl; taller than a phone, up to the 12.9" iPad Pro): the same touch layout, heart and
  // ECG side by side, the tab bar and its sheets under and over the heart (the author, 2026-11-28: the desktop layout
  // wrapped and scrolled sideways on an iPad mini)
  const MQ_TABL = matchMedia('(min-width: 900px) and (max-width: 1400px) and (min-height: 501px) and (orientation: landscape) and (pointer: coarse)');
  const isT = () => document.body.classList.contains('t');
  const isM = () => document.body.classList.contains('m');
  const GROUPS = [['I', 'II', 'III'], ['aVR', 'aVL', 'aVF'], ['V1', 'V2', 'V3'], ['V4', 'V5', 'V6']];
  const SECS = [2500, 5000, 10000];
  const BURST_MS = 500, BURST_PX = 40, DOUBLE_MS = 350;
  const ph = { group: 0, peek: null, win: 5000, live: 'II', fsEcg: false, fsHeart: false, flip: false };
  const buzz = (ms = 10) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* no vibration */ } };

  function setMode() {
    const b = document.body, was = isM(), tl = MQ_TABL.matches, tab = MQ_TAB.matches || tl, m = MQ_PORT.matches || MQ_LAND.matches || tab;
    b.classList.toggle('m', m); b.classList.toggle('ml', m && !MQ_PORT.matches && !tab); b.classList.toggle('t', tab); b.classList.toggle('tl', tl);
    if (S) syncAvVisible();   // (turned sideways: the desktop layout, sliders shown)
    // phones (website and app): dark only, as the app; desktop follows the system setting
    if (m) document.documentElement.dataset.theme = 'dark'; else if (!INAPP) delete document.documentElement.dataset.theme;
    const ctl = $('controls');
    if (m && ctl.parentNode !== $('app')) $('app').insertBefore(ctl, $('mTabs'));
    if (!m && ctl.parentNode !== $('pane3d')) $('pane3d').insertBefore(ctl, $('blockMenu'));
    if (!m && was && !INAPP && ui.tab === 'learn') setTab('rhythm', false, true);   // (a tablet turned, a window widened: no Learn tab there)
    if (m && !was) { ui.strips = ['II']; if (g3.renderer) toggleControls(false); }
    if (!m && was) {
      layers.length = 0; ph.fsEcg = ph.fsHeart = false;
      for (const k of ['interp-open', 'sheet-full', 'cams']) b.classList.remove(k);
      $('mMenu').hidden = true;
    }
    fsClass(); updateActionNote(); if (S) syncScrub();
  }
  function fsClass() {
    const b = document.body, m = isM(), ml = b.classList.contains('ml');
    b.classList.toggle('fs-ecg', m && (ph.fsEcg || ml));
    b.classList.toggle('upr', ml && !b.classList.contains('learn') && (!ph.fsEcg || b.classList.contains('clinic')));   // (phones are used upright: sideways, only a full 12-lead opened upright stays; src/template.html .upright-sim)
    b.classList.toggle('fs-heart', m && ph.fsHeart && !ml);
    b.classList.toggle('flip', m && ph.flip && !ml);
    sizeSheet(); emit('layout');
  }

  // back button: each open sheet, menu or full-screen view is a history entry
  const layers = [];
  function openLayer(name, close) {
    if (layers.some((l) => l.name === name)) return;
    layers.push({ name, close }); history.pushState({ ecgLayer: layers.length }, '');
  }
  function closeLayer(name) {
    const i = layers.findIndex((l) => l.name === name);
    if (i < 0) return;
    if (i === layers.length - 1) history.back();                // popstate closes it
    else layers.splice(i, 1)[0].close();
  }
  // replace the top layer (e.g. the ⋯ menu) by another (Help) on the same history entry:
  // going back and pushing would let the late popstate close the new layer at once
  function swapLayer(from, name, close) {
    const top = layers[layers.length - 1];
    if (!top || top.name !== from) { closeLayer(from); openLayer(name, close); return; }
    layers.pop().close(); layers.push({ name, close }); history.replaceState({ ecgLayer: layers.length }, '');
  }
  const hasLayer = (name) => layers.some((l) => l.name === name);
  // Help: phones have their own Getting started, Control panel and About pages (.mo),
  // larger screens the original ones (.dk); Resources is shared
  function guidePage(page) {
    for (const x of document.querySelectorAll('#guide .toc button')) x.setAttribute('aria-selected', String(x.dataset.page === page));
    for (const pg of document.querySelectorAll('#guide .hpage')) pg.hidden = pg.dataset.page !== page;
    const tab = document.querySelector(`#guide .toc button[data-page="${page}"]`); if (tab) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('guide').querySelector('.sheet').scrollTop = 0;
  }
  function showGuide() {
    $('guide').hidden = false;
    const cur = document.querySelector('#guide .toc button[aria-selected="true"]');
    if (!cur || getComputedStyle(cur).display === 'none') guidePage(isM() ? 'mstart' : 'start');   // (layout changed since last opened)
  }
  function hideGuide() { if (hasLayer('help')) closeLayer('help'); else $('guide').hidden = true; }
  // the interactive tutorial (src/tutorial.js): what it needs from the page
  function tourApi() {
    const cv = () => $('c3d').getBoundingClientRect();
    const page = (v) => { const r = cv(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; };
    const onCanvas = (q, pad = 30) => { const r = cv(); return q.x > r.left + pad && q.x < r.right - pad && q.y > r.top + pad && q.y < r.bottom - pad; };
    const corOnScreen = () => { const mw = g3.inner.matrixWorld; return g3.corTap.filter(([, i]) => M.coronary.branches[M.coronary.nodes[i].branch]).map(([p, i]) => { const v = p.clone().applyMatrix4(mw).project(g3.camera); return Object.assign(page(v), { z: v.z, i }); }); };
    let saved = null;
    return {
      // where three points of the heart are on screen, and the cut: the same numbers while the view is still
      viewKey() { const c = g3.lvCenter; return [[0, 0, 0], [40, 0, 0], [0, 40, 0], [0, 0, 40]].flatMap(([x, y, z]) => { const q = page(new THREE.Vector3(c.x + x, c.y + y, c.z + z).applyMatrix4(g3.inner.matrixWorld).project(g3.camera)); return [q.x, q.y]; }).concat(ui.cutFrac * 1000); },
      on(type, fn) { (hub[type] = hub[type] || []).push(fn); },
      get phone() { return isM(); },
      get fsEcg() { return document.body.classList.contains('fs-ecg') || document.body.classList.contains('ecgmax'); },
      get desktop() { return !isM(); }, get quick() { return quick(); }, get quickOpen() { return !!qb.key; },
      // (the bar's switch: the text bar, or the tabs in its place)
      get typing() { return $('controls').classList.contains('collapsed'); }, type() { if (quick() && !this.typing) toggleControls(false); }, openQuick(k) { if (k) openQuickPop(k); else closeQuickPop(); }, quickAdd(t) { quickTake(window.ECGQuickParse.parse(t).items); },
      // the camera's direction from the target (a drag that turns the heart changes it)
      camDir() { return g3.camera.position.clone().sub(g3.controls.target).normalize().applyQuaternion(g3.world.quaternion.clone().invert()); },
      controls: () => g3.controls,
      // close sheets, menus, help and full-screen views
      closeAll() {
        while (layers.length) layers.pop().close();   // (their history entries stay; going back over them does nothing)
        if (!$('guide').hidden) $('guide').hidden = true;
        if (isM() && sheetOpen()) toggleControls(false);   // (the desktop panel stays as the user left it)
        hideBlockMenu();
      },
      saveView() { saved = { pos: g3.camera.position.clone(), up: g3.camera.up.clone(), tgt: g3.controls.target.clone(), wp: g3.world.position.clone(), wq: g3.world.quaternion.clone(), cut: ui.cutFrac, roll: g3.viewRoll || 0 }; },
      restoreView() {
        if (!saved) return;
        setCut(saved.cut);
        g3.world.position.copy(saved.wp); g3.world.quaternion.copy(saved.wq);
        g3.viewRoll = saved.roll; g3.controls.target.copy(saved.tgt); g3.camera.position.copy(saved.pos); g3.camera.up.copy(saved.up); g3.camera.lookAt(saved.tgt); g3.controls.update(); rollView();
        g3.planeDirty = true;
      },
      get speed() { return SCALES[ui.scaleIdx]; },
      setSpeed(v) { setSpeed(SCALES.indexOf(v)); },
      get cams() { return document.body.classList.contains('cams'); },   // (phones: the View row)
      openCams() { if (isM()) openCams(); else showViews(true); },
      outside() { setCut(0); cameraPreset('front'); },
      ladView() { setCut(0); cutPreset('lad'); },
      cut4() { setCut(100); cameraPreset('front'); },
      group(i) { if (isM()) { setGroup(i); drawPhone(); } },
      get leadGroup() { return ph.group; },
      get cut() { return ui.cutFrac; },
      setCut(f) { setCut(f); },
      home() { cameraPreset('front'); emit('cam', 'front'); },   // (4-chamber: the angle the heart opens at)
      // a sheet on phones and tablets (its tab on the tab bar), opened as a tap on its tab does
      get sheet() { return isM() && sheetOpen() ? ui.tab : ''; },
      openSheet(t) { if (isM()) openSheet(t); },
      openTab(t) { if (isM()) openSheet(t); else setTab(t); },
      get arrhythmia() { return S.arrhythmia && !['ectopic', 'mat'].includes(S.arrhythmia.type) ? S.arrhythmia.type : ''; },   // (not those a shock does not treat: the tutorial said "Tap Shock")
      arrName: (t) => ARR_NAME[t] || t,
      startVT() { startRhythm('vt'); syncRate(); interpret(); updateFloat(); },
      shock() { $('btnShock').click(); updateFloat(); syncRhythmUI(); },
      // where a control is, or null while it is hidden (the View buttons are in the View sheet on phones, always there on the desktop)
      rectOf(sel) {
        const b = document.querySelector(sel); if (!b || !b.offsetParent) return null;
        const r = b.getBoundingClientRect(), at = r.width && document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return at && at.includes(b) ? r : null;
      },
      reset() { $('btnReset').click(); setPaused(false); if (isM()) { setGroup(0); drawPhone(); } },
      // a spot on the ventricular muscle, in sight, away from the arteries and the sinus node (a tap there stimulates)
      // (a ray against the heart's mesh takes about 1 ms, more on a phone: the places are chosen from the arteries' positions
      // on screen, and rays only confirm the choice; hundreds of rays a search froze the page, Round 80)
      muscleSpot() {
        const r = cv(), c = g3.lvCenter.clone().applyMatrix4(g3.inner.matrixWorld).project(g3.camera), o = page(c), cand = [];
        for (let dy = -0.3; dy <= 0.3001; dy += 0.05) for (let dx = -0.3; dx <= 0.3001; dx += 0.05) cand.push({ x: o.x + dx * r.width, y: o.y + dy * r.height });
        cand.sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y));
        const front = corOnScreen().filter((v) => v.z < c.z);   // (the arteries on the near side)
        for (const q of cand) {
          if (!onCanvas(q, 40) || (g3.cor.visible && front.some((v) => Math.hypot(v.x - q.x, v.y - q.y) < 30))) continue;
          const lx = q.x - r.left, ly = q.y - r.top, ok = [[0, 0], [24, 0], [-24, 0], [0, 24], [0, -24]].every(([a, b]) => {
            const ray = rayAt(lx + a, ly + b), cell = tissueAt(ray);
            return cell >= 0 && (A.label[cell] === 1 || A.label[cell] === 2) && !onArtery(ray, lx + a, ly + b) && !ray.intersectObject(g3.sanPick, false).length;
          });
          if (ok) return q;
        }
        return null;
      },
      // the marker of a blocked or narrowed artery (a tap on it removes it), where it is in sight
      markerSpot() {
        for (const m of g3.clots.children) { const w = m.position.clone().applyMatrix4(g3.inner.matrixWorld), q = page(w.clone().project(g3.camera)); if (onCanvas(q, 10) && (m.userData.seeThrough || inSight(w))) return q; }
        return null;
      },
      // the artery segment a tap at page point (x, y) picks (tests)
      arteryName(x, y) { const r = cv(), n = arteryAt(rayAt(x - r.left, y - r.top), x - r.left, y - r.top); return n >= 0 ? segmentName(n) : ''; },
      // a node of an artery's segment (the mid LAD) in sight (a double tap there occludes it), away from the other arteries: near the first
      // diagonal's origin half of the taps inside the ring landed on a branch
      arterySpot(branch = 'LAD', seg = 'mid LAD') {
        const lad = M.coronary.branches[branch], mw = g3.inner.matrixWorld, r = cv();
        const at = (x, y) => { const n = arteryAt(rayAt(x - r.left, y - r.top), x - r.left, y - r.top); return n < 0 ? '' : segmentName(n); };
        // the nodes farthest on screen from the other arteries and segments first (up to 40 px); the first that a tap picks, with
        // nothing else picked around it
        const others = corOnScreen().filter((v) => segmentName(v.i) !== seg), cand = [];
        for (const i of lad) {
          if (segmentName(i) !== seg) continue;
          const w = g3.corPos[i].clone().applyMatrix4(mw), q = page(w.clone().project(g3.camera)); if (!onCanvas(q)) continue;
          cand.push({ x: q.x, y: q.y, node: i, w, room: Math.min(40, ...others.map((v) => Math.hypot(v.x - q.x, v.y - q.y))) });
        }
        cand.sort((a, b) => b.room - a.room);
        let best = null;
        for (const q of cand) {
          if (!inSight(q.w) || at(q.x, q.y) !== seg) continue;
          const s = { x: q.x, y: q.y, node: q.node }; best = best || s;
          if ([0, 1, 2, 3].every((k) => { const a = at(q.x + 14 * Math.cos(k * Math.PI / 2), q.y + 14 * Math.sin(k * Math.PI / 2)); return !a || a.includes(branch); })) return s;
        }
        return best;
      },
      // a point of the conduction system that a tap would pick for this site (cut view), the one with the most room around
      // it: near the end of the left bundle a click a few pixels off falls on its anterior fascicle
      conductionSpot(site) {
        if (ui.view !== 'cutaway') return null;
        const r = cv(), mw = g3.inner.matrixWorld, pts = g3.csPts.filter((q) => q.site === site);
        const at = (x, y) => conductionAt(rayAt(x - r.left, y - r.top), x - r.left, y - r.top) === site;
        let best = null, room = -1;
        for (const q of pts) {
          const s = page(q.p.clone().applyMatrix4(mw).project(g3.camera));
          if (!onCanvas(s) || !at(s.x, s.y)) continue;
          let n = 0; for (const d of [7, 14]) for (let k = 0; k < 8; k++) if (at(s.x + d * Math.cos(k * Math.PI / 4), s.y + d * Math.sin(k * Math.PI / 4))) n++;
          if (n > room) { room = n; best = s; }
        }
        return best;
      },
      // the same actions as the gestures (the tutorial's Next when the user is stuck)
      stimulate(q) { const r = cv(), c = tissueAt(rayAt(q.x - r.left, q.y - r.top)); if (c >= 0) stimulateAt(c, q.x - r.left, q.y - r.top); },
      occlude(node) { captureRef(); S.addOcclusion(node); if (!ui.ischH) setIschTime(1); else S.setIschemiaTime(ui.ischH); recolorIschemia(); renderIschList(); interpret(true); },
      clearIschemia() { S.clearIschemia(); setIschTime(0); recolorIschemia(); renderIschList(); interpret(true); },
      block(site) { setBlockFrom(site, 'complete'); renderBlockList(); interpret(true); },
      again(d) { stimulateAt(d.c, d.x, d.y); },   // (a tap that fell in the refractory period, once more)
      setFsEcg(on) { if (isM()) setFsEcg(on); else setEcgMax(on); },
      // the Devices tab (the website's desktop tour): its tab, a device card, the device implanted
      get device() { return ui.device; },
      devicesOpen: () => ui.tab === 'devices' && !$('controls').classList.contains('collapsed'),
      devicesTab() { const b = document.querySelector('#tabs [data-tab="devices"]'); return b && b.offsetParent ? b.getBoundingClientRect() : null; },
      devCard(t) { const b = document.querySelector(`#devCards [data-dev="${t}"]`); return b && b.offsetParent ? b.getBoundingClientRect() : null; },
      openDevices() { setTab('devices'); },
      addDevice(t) { if (!quick() || sheetOpen()) setTab('devices'); setDevice({ type: t }); interpret(true); },
      siteName: (s) => SITE_NAME[s] || s,
      branchName: (b) => BRANCH_NAME[b] || (b === 'LM' ? 'left main' : b),
      segmentName: (n) => segmentName(n),
    };
  }

  // ---------------------------------------------------------------------------
  // Lessons (src/learn.js, ?learn): what a lesson can do to the heart. Views, tints over regions, the valves, the
  // fibrous ring, highlighted arteries, the lead layer limited to some leads, a quiet heart that beats only when told,
  // freeze frames, and what a tap at a page point lands on.
  // ---------------------------------------------------------------------------
  function learnApi() {
    const cv = () => $('c3d').getBoundingClientRect();
    // (the part of the view above the lesson's sheet: where the heart is framed, and what can be seen and tapped)
    const vis = () => { const r = cv(), h = Math.min(r.height, g3.visH || r.height); return { left: r.left, top: r.top, width: r.width, height: h, right: r.right, bottom: r.top + h }; };
    const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    const toPage = (w) => { const p = w.clone().project(g3.camera), r = cv(); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, z: p.z }; };
    const heartPage = (p) => toPage(V(p).applyMatrix4(g3.inner.matrixWorld));
    // a ring on a region sits where a tap would land on that region: if the region's middle is hidden (behind another
    // chamber, cut away) or lands on something else, the region's visible spot nearest to it, a fingertip of it all round
    const ringMemo = {};
    function regionInSight(name, p0, cell0) {
      const r = vis(), f = cell0 === undefined ? REGION[name] : (c) => A.label[c] === A.label[cell0] && !!A.epi[c];
      const key = [g3.camera.position.toArray(), g3.camera.quaternion.toArray(), g3.world.quaternion.toArray(), g3.inner.position.toArray(), ui.cutFrac, ui.view, r.width, r.height, r.left, r.top].join();
      const m = ringMemo[name];
      if (m && m.key === key) return m.cell === null ? null : m.cell < 0 ? p0 : heartPage([A.pos[3 * m.cell], A.pos[3 * m.cell + 1], A.pos[3 * m.cell + 2]]);
      if (m && performance.now() - m.at < 400) return m.cell === null ? null : m.cell < 0 ? p0 : heartPage([A.pos[3 * m.cell], A.pos[3 * m.cell + 1], A.pos[3 * m.cell + 2]]);   // (turning: at most a search every 0.4 s)
      const under = (q) => { const t = api.pick(q.x, q.y, ['tissue']); return !!t && f(t.cell); };
      const round = (q) => under(q) && [[14, 0], [-14, 0], [0, 14], [0, -14]].every(([a, b]) => under({ x: q.x + a, y: q.y + b }));
      // (a spot: in sight if a tap on it lands within 8 mm of it; hidden, its ring goes on the same chamber nearest to it in sight)
      const seen = (q) => { const t = api.pick(q.x, q.y, ['tissue']); return !!t && Math.hypot(M.x[t.cell] - M.x[cell0], M.y[t.cell] - M.y[cell0], M.z[t.cell] - M.z[cell0]) < 8; };
      let cell = -1;
      if (cell0 === undefined ? !round(p0) : !seen(p0)) {
        cell = null;
        const cand = [];
        for (let c = 0; c < A.n; c += 2) if (f(c) && A.epi[c]) { const q = heartPage([A.pos[3 * c], A.pos[3 * c + 1], A.pos[3 * c + 2]]); if (q.z < 1 && onCanvas(q, 24)) cand.push([Math.hypot(q.x - p0.x, q.y - p0.y), c, q]); }
        cand.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < cand.length && i < 400; i++) if (round(cand[i][2])) { cell = cand[i][1]; break; }
      }
      ringMemo[name] = { key, cell, at: performance.now() };
      return cell === null ? null : cell < 0 ? p0 : heartPage([A.pos[3 * cell], A.pos[3 * cell + 1], A.pos[3 * cell + 2]]);
    }
    const onCanvas = (q, pad = 30) => { const r = cv(); return q.x > r.left + pad && q.x < r.right - pad && q.y > r.top + pad && q.y < r.bottom - pad; };
    const FAMILY = { LM: 'LM', LAD: 'LAD', D1: 'LAD', D2: 'LAD', S1: 'LAD', LCx: 'LCX', OM1: 'LCX', OM2: 'LCX', RCA: 'RCA', AM: 'RCA', PDA: 'RCA', PLV: 'RCA' };
    const NAME = {
      LV: 'the left ventricle', RV: 'the right ventricle', LA: 'the left atrium', RA: 'the right atrium', SEPTUM: 'the septum', IAS: 'the wall between the atria',
      MV: 'the mitral valve', TV: 'the tricuspid valve', AOV: 'the aortic valve', PUV: 'the pulmonary valve',
      LM: 'the left main', LAD: 'the LAD', LCX: 'the circumflex', RCA: 'the right coronary artery (RCA)',
      SAN: 'the sinus node', AVN: 'the AV node', HIS: 'the bundle of His', LBB: 'the left bundle branch', RBB: 'the right bundle branch', LAF: 'the left anterior fascicle', LPF: 'the left posterior fascicle',
      AO: 'the aorta', PA: 'the pulmonary trunk', VEIN: 'a vein', AP: 'the accessory pathway',
      ANTERIOR: 'the anterior wall', LATERAL: 'the lateral wall', INFERIOR: 'the inferior wall', POSTERIOR: 'the posterior wall', ENDO: 'the inner layer',
    };
    for (const n of LH.LEADS) NAME[n] = `lead ${n}`;
    const VALVE = { MV: 7, TV: 8, AOV: 9, PUV: 10 }, VALVE_LM = { MV: 'MV', TV: 'TV', AOV: 'AoV', PUV: 'PuV' };
    // regions as voxel tests
    let ias = null;
    const interatrial = () => {
      if (ias) return ias;
      ias = new Uint8Array(A.n);
      for (let c = 0; c < A.n; c++) {
        const L = A.label[c]; if (L !== 3 && L !== 4) continue;
        const o = L === 3 ? 4 : 3, i = A.ii[c], j = A.jj[c], k = A.kk[c];
        search: for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) { const w = A.at(i + a, j + b, k + e); if (w >= 0 && A.label[w] === o) { ias[c] = 1; break search; } }
      }
      return ias;
    };
    const isSeptum = (c) => A.label[c] === 1 && A.phi[c] > -0.7 && A.phi[c] < 1.7 && A.zuvc[c] >= 0.12;
    const famRoot = (f) => { const b = M.coronary.branches[f === 'LCX' ? 'LCx' : f]; return b ? b[0] : -1; };
    const REGION = {
      LV: (c) => A.label[c] === 1 && !isSeptum(c), RV: (c) => A.label[c] === 2, LA: (c) => A.label[c] === 3, RA: (c) => A.label[c] === 4,
      LVALL: (c) => A.label[c] === 1, SEPTUM: isSeptum, IAS: (c) => !!interatrial()[c],
      ATRIA: (c) => A.label[c] === 3 || A.label[c] === 4, VENTRICLES: (c) => A.label[c] === 1 || A.label[c] === 2,
      ENDO: (c) => (A.label[c] === 1 || A.label[c] === 2) && !!A.endo[c],
      // the left ventricle's walls, as the cut view's labels name them (rotational coordinate)
      ANTERIOR: (c) => A.label[c] === 1 && A.phi[c] > 0.7 && A.phi[c] < 2.4 && !isSeptum(c),
      LATERAL: (c) => A.label[c] === 1 && Math.abs(A.phi[c]) >= 2.2,
      INFERIOR: (c) => (A.label[c] === 1 && A.phi[c] < -0.7 && A.phi[c] > -2.2) || (A.label[c] === 2 && A.phi[c] < -0.9),
      // (unit 12: the posterior wall, for tinting only: the upper (basal) half of the left ventricle's back, the part of the
      // inferior wall seen from behind that no standard lead faces)
      POSTERIOR: (c) => A.label[c] === 1 && A.phi[c] < -0.7 && A.phi[c] > -2.4 && A.zuvc[c] >= 0.5,
      // (unit 13: the whole heart's surface, for the pericardium; the right ventricle's outflow below the pulmonary valve,
      // the Brugada pattern's area: as the engine's brugadaMm)
      ALL: (c) => A.label[c] >= 1 && A.label[c] <= 4,
      RVOT: (c) => { const p = A.landmarks.PuV.c; return A.label[c] === 2 && Math.hypot(A.pos[3 * c] - p[0], A.pos[3 * c + 1] - p[1], A.pos[3 * c + 2] - p[2]) < (M.P.brugadaMm || 32); },
    };
    for (const f of ['LAD', 'LCX', 'RCA']) REGION[f] = (c) => { const vn = M.coronary.voxNode[c], r = famRoot(f); return vn >= 0 && r >= 0 && M.isDownstream(vn, r) && !(f === 'LCX' && false); };
    const HI = [0.99, 0.80, 0.30], DIM = 0.55;
    // the region a tissue voxel is in, as a lesson names it
    const regionOf = (c) => A.label[c] === 3 ? 'LA' : A.label[c] === 4 ? 'RA' : A.label[c] === 2 ? 'RV' : isSeptum(c) ? 'SEPTUM' : 'LV';
    // the fibrous skeleton: a band round each valve and a plate joining them (the valve plane, holes at the four valves),
    // drawn over the tissue so it shows from above
    let ring = null;
    const buildRing = () => {
      ring = new THREE.Group(); g3.inner.add(ring);
      const mat = ring.userData.mat = new THREE.MeshPhongMaterial({ color: 0xf3ead6, emissive: 0x332a18, shininess: 30, side: THREE.DoubleSide, depthTest: false });
      const K = ['MV', 'TV', 'AoV', 'PuV'], lms = K.map((k) => A.landmarks[k]);
      for (const lm of lms) {
        const m = new THREE.Mesh(new THREE.TorusGeometry(lm.r * 1.02, 1.9, 10, 48), mat); m.renderOrder = 6;
        m.position.copy(V(lm.c)); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(lm.n).normalize()); ring.add(m);
      }
      // the skeleton: a flat band round each valve in its own plane, joined by fibrous bridges that narrow between the
      // rings (aortic-mitral and aortic-tricuspid: the trigones; mitral-tricuspid: the central fibrous body; aortic-
      // pulmonary: the conus tendon)
      const band = (lm) => {
        const g = new THREE.RingGeometry(lm.r * 0.98, lm.r * 1.24, 48, 1), m = new THREE.Mesh(g, mat); m.renderOrder = 5;
        m.position.copy(V(lm.c)); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), V(lm.n).normalize()); ring.add(m);
      };
      for (const lm of lms) band(lm);
      const L = Object.fromEntries(K.map((k, i) => [k, lms[i]]));
      const bridge = (ka, kb, hw, pinch) => {
        const a = L[ka], b = L[kb], ca = V(a.c), cb = V(b.c), na = V(a.n).normalize(), nb = V(b.n).normalize(), d = cb.clone().sub(ca);
        const ea = d.clone().addScaledVector(na, -d.dot(na)).normalize(), eb = d.clone().negate().addScaledVector(nb, d.dot(nb)).normalize();
        const pa = new THREE.Vector3().crossVectors(na, ea), pb = new THREE.Vector3().crossVectors(nb, eb); if (pb.dot(pa) < 0) pb.negate();
        const Ra = a.r * 1.2, Rb = b.r * 1.2, fa = Math.asin(Math.min(0.95, hw / Ra)), fb = Math.asin(Math.min(0.95, hw / Rb)), NI = 14, NT = 10;
        const arc = (c, R, e, p, f, k) => { const t = -f + (2 * f * k) / NI; return c.clone().addScaledVector(e, R * Math.cos(t)).addScaledVector(p, R * Math.sin(t)); };
        const A0 = ca.clone().addScaledVector(ea, Ra), B0 = cb.clone().addScaledVector(eb, Rb);
        const pos = [], idx = [];
        for (let k = 0; k <= NI; k++) for (let j = 0; j <= NT; j++) {
          const t = j / NT, P = arc(ca, Ra, ea, pa, fa, k).lerp(arc(cb, Rb, eb, pb, fb, k), t), Q = A0.clone().lerp(B0, t);
          P.sub(Q).multiplyScalar(1 - pinch * Math.sin(Math.PI * t)).add(Q); pos.push(P.x, P.y, P.z);
        }
        for (let k = 0; k < NI; k++) for (let j = 0; j < NT; j++) { const q = k * (NT + 1) + j; idx.push(q, q + 1, q + NT + 1, q + 1, q + NT + 2, q + NT + 1); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat); m.renderOrder = 5; ring.add(m);
      };
      const rr = Math.min(...lms.map((l) => l.r));
      bridge('AoV', 'MV', rr * 0.95, 0.2); bridge('AoV', 'TV', rr * 0.8, 0.25); bridge('MV', 'TV', rr * 0.7, 0.3); bridge('AoV', 'PuV', rr * 0.5, 0.35);
      ring.visible = false;
    };
    const setCam = (dirW, upW, dist) => {
      const cam = g3.camera, ctl = g3.controls;
      g3.world.position.set(0, 0, 0); g3.world.quaternion.identity(); g3.scene.updateMatrixWorld(true);
      const dir = dirW.clone().normalize(); ctl.target.set(0, 0, 0);
      cam.position.copy(dir).multiplyScalar(dist);
      const f = dir.clone().negate(), up = upW.clone().addScaledVector(f, -upW.dot(f)).normalize(), y = new THREE.Vector3(0, 1, 0).addScaledVector(f, -f.y);
      if (y.lengthSq() > 0.01) { y.normalize(); g3.world.quaternion.setFromAxisAngle(f, Math.atan2(f.dot(new THREE.Vector3().crossVectors(up, y)), up.dot(y))); cam.up.set(0, 1, 0); }
      else cam.up.copy(up);   // (looking straight down or up: the camera's own up)
      g3.viewRoll = 0; cam.lookAt(0, 0, 0); ctl.update(); centreHeart(); g3.planeDirty = true;
    };
    const heartDirW = (d) => d.clone().transformDirection(g3.outer.matrixWorld);
    const showLabels = (L, on) => { for (const m of g3.meshByLabel[L] || []) m.visible = on; };
    // the course's views (torso frame: x the patient's left, y up, z anterior)
    const VIEWS = {
      outside: { preset: 'chest' }, cut: { preset: 'anterior', cut: 100 }, lad: { preset: 'lad' }, left: { preset: 'lateral' },
      short: { preset: 'short', cut: 100, top: ['PUV', ['MV', 'TV']] },   // (short axis: the right ventricle and pulmonary valve at the top)
      four: { preset: 'anterior' },                                 // the four-chamber view, uncut: the outside from the same angle
      below: { dir: [0.25, -0.75, 0.6], up: [0, 0, -1], dist: 395 },
      fronthigh: { dir: [0.12, 0.5, 1], dist: 470 },
      above: { dir: [0, 1, 0.05], up: [0, 0, -1], dist: 420 },
      ostia: { dir: [0.1, 0.9, 0.8], dist: 330, zoom: 0.75, hide: [6] },   // above and in front, the pulmonary trunk lifted off: both coronary origins
      lmsplit: { dir: [0.75, 0.75, 0.35], dist: 360, zoom: 0.75 },                                     // left and above: the left main dividing
      rightpost: { dir: [-0.85, -0.15, -0.55], dist: 400 },                                            // right and behind: the RCA to the crux
      lcx: { dir: [0.6, 0.75, -0.3], dist: 400 },                                                      // left and above: the circumflex round the left side (the author's angle)
      rcapost: { dir: [-1, -0.6, 0], axisUp: true, dist: 400 },                                        // upright, from the right and below: the RCA to the crux and down (the author's angle)
      sanright: { dir: [-0.9, 0.3, 0.2], up: [0, 0, -1], dist: 400 },                                  // from the right, turned so the top of the heart points right: the sinus node (the author's angle)
    };
    let vs = {};
    g3.learnRefit = () => api.refit();
    const api = {
      names: NAME,
      get sim() { return S; }, get model() { return M; }, get anatomy() { return A; },
      // a fresh simulation: sinus rhythm at the rate given, normal speed, nothing cut, tinted or blocked
      fresh(bpm = 72) {
        // (a lesson's rhythm and its conditions go: dual AV-nodal pathways, the accessory pathway, atrial fibrosis)
        ui.avnrt = null; ui.pendingRhythm = null; ui.rateHeld = false; ui.antiPath = false; ui.struct.ap = ui.struct.dual = ui.struct.fib = false;
        ui.struct.rae = ui.struct.lae = false; ui.struct.wellens = ''; ui.ischH = 0;   // (units 10-11: the atria's size, Wellens, the time since onset; a new simulation has no ischaemia)
        ui.rate = bpm; ui.esc = { ...ESC_DEF }; newSim(); S.setRate(bpm); ui.stopAt = null; setPaused(false); setSpeed(5);
        api.tint(null); api.valves(null); api.fibrous(false); api.arteries(null); api.leads(null); api.labels(false); api.atria(true);
        api.translucent(false); api.vessels(null); vs = {};
      },
      speed(x) { setSpeed({ 1: 5, 0.5: 4, 0.2: 2, 0.1: 1, 0.05: 0 }[x] ?? 5); },
      pause(p) { if (!p) ui.stopAt = ui.stopAt; setPaused(!!p); },
      get paused() { return ui.paused; },
      stopAt(t) { ui.stopAt = t; ui.stopQrs = null; },
      stopAfterQrs(t0, after) { ui.stopAt = null; ui.stopQrs = { t0, after }; },   // (pause `after` ms past the next QRS onset at or after t0)
      rate(bpm) { ui.rate = bpm; S.setRate(bpm); },
      // a quiet heart: no sinus beats and no escape beats; it beats only when stimulated
      quiet(on) {
        S.setBlock('SAN', on ? 'arrest' : null);
        S.setEscapeRates(on ? { junctional: 0, ventricular: 0 } : { junctional: ui.esc.j, ventricular: ui.esc.v });
      },
      stimulate(c) { return S.stimulate(c); },
      // conduction blocks (the course's units 7-9): { SAN: 'pause' | ['sa-exit', { n }] | 'arrest' | 'pauses', AVN: 'first' |
      // 'wenckebach' | 'complete', HIS: ['mobitz2', { n }] | 'complete', RBB, LBB, LAF, LPF: 'complete' }; a site not named
      // has its block taken away; null: none
      block(map) {
        for (const site of ['SAN', 'AVN', 'HIS', 'LBB', 'RBB', 'LAF', 'LPF']) {
          const b = map && map[site], [type, o] = Array.isArray(b) ? b : [b, {}];
          if (type) S.setBlock(site, type, o || {}); else if (S.blocks[site]) S.setBlock(site, null);
        }
      },
      // the escape pacemakers' rates (bpm; 0: that escape does not fire); null: the simulator's own (48 and 32)
      escape(o) {
        ui.esc = { j: o && o.j != null ? o.j : ESC_DEF.j, v: o && o.v != null ? o.v : ESC_DEF.v };
        S.setEscapeRates({ junctional: ui.esc.j, ventricular: ui.esc.v });
      },
      // the accessory pathway (WPW, left lateral) on or off
      ap(on) { if (!!ui.struct.ap !== !!on) setCondition('ap', !!on); },
      sanCell: () => M.sanCell,
      // AVNRT/AVRT being started: until the extrastimulus has gone in and the loop's first lap is under way (a lesson runs
      // that part at 1×; a trial that fails tries again at the lesson's speed)
      // (true until the loop is confirmed running, or given up: the course plays it at 1× until then; it was false 350 ms
      // after each try, so the lesson slowed down between tries, the author 2026-12-05)
      inducing: () => !!ui.avnrt,
      // the whole heart at rest (no cell depolarized or repolarizing): a new beat can start cleanly
      atRest() { for (let c = 0; c < M.nVox; c++) if (S.tAct[c] > 0 && S.t - S.tAct[c] < S.apd[c] + 0.35 * (S.repW[c] || 100) + 60) return false; return true; },
      // a new simulation at the same settings, everything at rest (a step that starts its own beat after Back)
      restart() { newSim(); },
      // a rhythm (the course's unit 5): 'sinus' (o.rate), 'af' (o.vr: the ventricular rate; on fibrosed atria, as in the simulator), 'flutter' (o.vr, o.variable: set again by the lesson
      // once the circuit's cycle is measured), 'ectopic' (o.cell, o.rate), 'mat' (o.cells, o.rate), and 'avnrt', 'avrt',
      // 'antidromic' started as the simulator starts them (an extrastimulus, retried until the loop runs)
      rhythm(type, o = {}) {
        const vent = S.arrhythmia && ['vt', 'tdp', 'vf'].includes(S.arrhythmia.type);
        chooseRhythm('sinus');
        if (S.arrhythmia) S.stopArrhythmia();
        if (vent) S.shock();   // (unit 6: the ventricles' waves end with the rhythm, as a shock ends them)
        if (type !== 'af' && ui.struct.fib) setCondition('fib', false);
        if (type === 'sinus' || !type) { for (const id of ['ap', 'dual']) if (ui.struct[id]) setCondition(id, false); if (o.rate) api.rate(o.rate); return; }
        if (['avnrt', 'avrt', 'antidromic'].includes(type)) { startRhythm(type); return; }
        if (o.rate) api.rate(o.rate);
        if (type === 'af') { if (!ui.struct.fib) setCondition('fib', true); S.startArrhythmia('af'); if (o.vr) S.setVentricularResponse(o.vr); }
        else if (type === 'flutter') { S.startArrhythmia('flutter'); S.setVentricularResponse(o.vr || null, o.variable ? { variable: o.variable } : {}); }
        else if (type === 'ectopic') {   // (its first beat when the next sinus beat would come at the new rate, not at once: no early beat as it takes over)
          const pm = S.pacemakers.find((p) => p.name === 'sinus'), last = pm ? S.tAct[pm.cell] : -1e9;
          S.startArrhythmia('ectopic', { cell: o.cell });
          const d = S.drivers[S.drivers.length - 1]; if (pm && d && d.kind === 'focus') d.next = Math.max(S.t + 20, last + pm.cl - 30);
        }
        else if (type === 'mat') S.startArrhythmia('mat', { cells: o.cells });
        else if (type === 'vt') S.startArrhythmia('vt', { cell: o.cell, cl: o.rate ? 60000 / o.rate : undefined, circuit: true });   // (unit 6: VT from o.cell at o.rate; torsades and VF as the simulator starts them)
        else if (type === 'tdp' || type === 'vf') S.startArrhythmia(type, { runs: type === 'tdp' });
      },
      // a premature ventricular beat from cell c (unit 6): after the T wave of the last conducted beat (max(400 ms, 55% of
      // the cycle, the QT + 40), as Training times them), or of the next one if that moment has passed
      pvc(c) {
        const pm = S.pacemakers.find((p) => p.name === 'sinus'), cl = pm ? pm.cl : 800, v = S.log.vent[S.log.vent.length - 1];
        const k = Math.max(400, 0.55 * cl, S.qtEnd() + 40);
        if (v && v.on + k > S.t + 20) { S.stimulateAt(c, v.on + k); return v.on + k; }
        const t = S.nextSinus() + 160 + k; S.stimulateAt(c, t); return t;   // (about the PR)
      },
      // a premature atrial beat from cell c: `coupling` ms after the last sinus P (or after the next one, if that moment
      // has passed), so it comes after the T wave and is conducted
      pac(c, coupling) {
        const pm = S.pacemakers.find((p) => p.name === 'sinus'); if (!pm) return;
        const k = coupling || Math.round(0.65 * pm.cl), last = S.tAct[pm.cell];
        S.stimulateAt(c, last + k > S.t + 20 ? last + k : S.nextSinus() + k);
      },
      lastVentOnset() { const v = S.log.vent; return v.length ? v[v.length - 1].on : null; },
      cellState(c) { return { t: S.t, tAct: S.tAct[c], apd: S.apd[c], repW: S.repW[c] || 100 }; },
      // views: a name (below), or { dir, up } in the torso frame (x the patient's left, y up, z anterior), with { up:
      // 'PUV' } turning the heart so that structure is at the top of the screen; then zoom (1 the preset's distance)
      view(name) {
        api.atria(true); if (g3.cor) g3.cor.visible = true; showLabels(5, true); showLabels(6, true);
        const spec = typeof name === 'object' && name ? name : VIEWS[name] || {};
        vs = { name, zoom: spec.zoom || 0.8, focus: null, top: spec.top || null };
        if (spec.preset) { setCut(spec.cut || 0); cutPreset(spec.preset); }
        else if (spec.dir && spec.axisUp) {   // (the heart's long axis upright on the screen, the base on top; the view across it)
          setCut(spec.cut || 0); g3.world.position.set(0, 0, 0); g3.world.quaternion.identity(); g3.scene.updateMatrixWorld(true);
          const ax = heartDirW(g3.lax.clone().negate()).normalize(), d = V(spec.dir).normalize(); d.addScaledVector(ax, -d.dot(ax)).normalize();
          setCam(d, ax, spec.dist || 400);
        }
        else if (spec.dir) { setCut(spec.cut || 0); setCam(V(spec.dir), V(spec.up || [0, 1, 0]), spec.dist || 400); }
        else if (name === 'valves') {
          // looking down on the valves from the base, the atria and great vessels lifted off
          setCut(0); api.atria(false);
          g3.world.position.set(0, 0, 0); g3.world.quaternion.identity(); g3.scene.updateMatrixWorld(true);
          setCam(heartDirW(g3.lax.clone().negate()), new THREE.Vector3(0, 0, 1), 300);
          g3.cor.visible = false;   // (the valves alone)
          vs.zoom = 0.85; vs.top = ['PUV', ['MV', 'TV']];
        }
        if (spec.hide) for (const L of spec.hide) showLabels(L, false);
        if (spec.noCor) g3.cor.visible = false;
        vs.dir = g3.camera.position.clone().normalize(); vs.dist = g3.camera.position.length();
        api.refit();
      },
      // zoom toward a structure (a voxel, a site), k times closer; null: back to the view
      focus(target, k = 2.2) { vs.focus = target === null || target === undefined ? null : { target, k }; api.refit(); },
      // the camera for the current view and pane: its distance, the heart turned so vs.top is up, centred; with the lead
      // layer, as far as needed for every shown lead's name to be inside the pane
      refit() {
        if (!vs.dir) return;
        const cam = g3.camera, ctl = g3.controls;
        let box = null;
        const place = (d) => { cam.position.copy(vs.dir).multiplyScalar(d); ctl.target.set(0, 0, 0); cam.lookAt(0, 0, 0); ctl.update(); g3.world.position.set(0, 0, 0); box = centreHeart(); g3.scene.updateMatrixWorld(true); cam.updateMatrixWorld(); };
        // the heart's outline inside the pane: never cut off (at most 90% of the pane's height or width), and never lost in
        // it (at least 60%)
        const fit = () => { if (!box) return; const tv = Math.tan((cam.fov * Math.PI) / 360), m = Math.max(box.w / (2 * tv * cam.aspect), box.h / (2 * tv)); if (m > 0.9) { d *= m / 0.9; place(d); } else if (m < 0.6 && m > 0.05) { d *= m / 0.6; place(d); } };
        let d = vs.dist * vs.zoom; place(d);
        if (vs.top && !vs.rolled) {   // (once per view: turn about the view axis so the first structure is straight above the second)
          const mid = (k) => { const q = [].concat(k).map((x) => api.point(x, true)); return q.every(Boolean) ? { x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length } : null; };
          const ang = () => { const a = mid(vs.top[0]), b = mid(vs.top[1]); return a && b ? Math.atan2(a.x - b.x, b.y - a.y) : 0; };
          const f = vs.dir.clone().negate(), turn = (x) => { g3.world.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(f, x)); place(d); };
          const a0 = ang(); turn(a0); if (Math.abs(ang()) > Math.abs(a0) * 0.5) turn(-2 * a0);
          vs.rolled = true;
        }
        fit(); fit();
        // (each tag fitted as if highlighted, 1.12× out: highlighting one lead after another does not move the camera, 3.1.2)
        const tags = ui.leads && g3.leadShow ? g3.labels.filter((l) => l.view === 'leads' && l.set === 'book' && l.lead && g3.leadShow.has(l.lead)) : [];
        if (tags.length) {
          const r = vis(), H = cv().height;
          for (let it = 0; it < 5; it++) {
            let m = 0;
            for (const l of tags) { const q = (l.base || l.pos).clone().multiplyScalar(1.12).applyMatrix4(g3.leads.matrixWorld).project(cam), y = ((1 - q.y) / 2 * H - r.height / 2) / (r.height / 2); m = Math.max(m, Math.abs(q.x) / (1 - 2 * 30 / r.width), Math.abs(y) / (1 - 2 * 18 / r.height)); }
            if (!(m > 1.02)) break;   // (only ever farther: the view's own distance is the closest)
            d *= m; place(d);
          }
        }
        if (vs.focus) {   // (a closer look: the structure on the view axis, k times closer)
          const t = vs.focus.target, P = typeof t === 'number' ? [M.x[t], M.y[t], M.z[t]] : null;
          if (P) {
            const w = V(P).applyMatrix4(g3.inner.matrixWorld), f = vs.dir.clone(), off = w.clone().addScaledVector(f, -w.dot(f));
            g3.world.position.sub(off); d /= vs.focus.k; cam.position.copy(vs.dir).multiplyScalar(d); ctl.update(); g3.scene.updateMatrixWorld(true);
          }
        }
        g3.planeDirty = true;
      },
      // show or hide the atria, great vessels and vein openings (the valve-level view)
      atria(on) { for (const L of [3, 4, 5, 6, 11]) showLabels(L, on); if (g3.san) g3.san.visible = on; },
      labels(on) { ui.labels = !!on; },
      // tint regions a highlight colour and dim the rest: names in REGION, or [name, [r, g, b]] pairs (the first that
      // matches wins); null: normal colours
      tint(names) {
        g3.colAt = 0;   // (the new colours at the next frame, paused or not)
        if (!names || !names.length) { g3.learnRest = null; return; }
        const tests = names.map((n) => (Array.isArray(n) ? [REGION[n[0]], n[1]] : [REGION[n], HI])).filter((x) => x[0]), rc = g3.learnRest = new Float32Array(M.nVox * 3);
        for (let c = 0; c < M.nVox; c++) {
          const hit = tests.find((x) => x[0](c)), col = hit ? hit[1] : C.rest, k = hit ? 1 : DIM;
          rc[3 * c] = col[0] * k; rc[3 * c + 1] = col[1] * k; rc[3 * c + 2] = col[2] * k;
        }
      },
      // valves: the ones named glow, the others stay as they are
      valves(names) {
        for (const [k, L] of Object.entries(VALVE)) for (const m of g3.meshByLabel[L] || []) {
          const on = names && names.includes(k);
          m.material.color.setHex(on ? 0xffd34d : STATIC[L]); m.material.emissive.setHex(on ? 0x5a4000 : 0x000000); m.material.opacity = on ? 0.95 : 0.55;
        }
      },
      // the four chambers see-through (the valves and vessels stay solid)
      translucent(on) {
        for (const L of [1, 2, 3, 4]) for (const m of g3.meshByLabel[L] || []) { m.material.transparent = !!on; m.material.opacity = on ? 0.38 : 1; m.material.depthWrite = !on; m.material.needsUpdate = true; }
      },
      // the great vessels glow: AO the aorta, PA the pulmonary trunk, VC the venae cavae, PV the pulmonary veins
      vessels(names) {
        const want = new Set(names || []), GLOW = 0xffd34d;
        for (const [L, k] of [[5, 'AO'], [6, 'PA']]) for (const m of g3.meshByLabel[L] || []) { m.material.color.setHex(want.has(k) ? GLOW : STATIC[L]); m.material.emissive.setHex(want.has(k) ? 0x5a4000 : 0); }
        for (const m of g3.meshByLabel[11] || []) {   // (the vein openings: each vertex to its nearest vein)
          const geo = m.geometry, pos = geo.attributes.position;
          if (!m.userData.vein) {
            const VC = ['SVC', 'IVC'].map((k) => A.landmarks[k].c), PV = ['LSPV', 'LIPV', 'RIPV', 'RSPV'].map((k) => A.landmarks[k].c);
            const near = (x, y, z, L) => Math.min(...L.map((c) => Math.hypot(x - c[0], y - c[1], z - c[2])));
            m.userData.vein = new Uint8Array(pos.count);
            for (let v = 0; v < pos.count; v++) { const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v); m.userData.vein[v] = near(x, y, z, VC) < near(x, y, z, PV) ? 1 : 2; }
            geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3)); m.material.vertexColors = true; m.material.color.setHex(0xffffff); m.material.needsUpdate = true;
          }
          const col = geo.attributes.color, base = new THREE.Color(STATIC[11]), glow = new THREE.Color(GLOW);
          for (let v = 0; v < pos.count; v++) { const c = want.has(m.userData.vein[v] === 1 ? 'VC' : 'PV') ? glow : base; col.setXYZ(v, c.r, c.g, c.b); }
          col.needsUpdate = true;
        }
      },
      fibrous(mode) {
        if (!ring) buildRing();
        ring.visible = !!mode;
        ring.userData.mat.emissive.setHex(mode === 'hi' ? 0x4a3c1c : 0x332a18); ring.userData.mat.color.setHex(mode === 'hi' ? 0xf1e2bd : 0xe6d8b8);
      },
      // coronary arteries: the families named bright, the rest dimmed; null: normal
      arteries(fams) {
        for (const tb of g3.corTubes) {
          for (let v = 0; v < tb.map.length; v++) {
            const f = FAMILY[M.coronary.nodes[tb.map[v]].branch], on = !fams || fams.includes(f);
            const cc = !fams ? C.artery : on ? [1.0, 0.22, 0.16] : [0.36, 0.17, 0.19];
            tb.col[3 * v] = cc[0]; tb.col[3 * v + 1] = cc[1]; tb.col[3 * v + 2] = cc[2];
          }
          tb.geo.attributes.color.needsUpdate = true;
        }
        if (!fams) recolorIschemia();
      },
      // the lead layer: null off; { show: [leads] | 'all' | 'limb' | 'chest' | [], vector: bool }
      leads(o) {
        if (!o) { ui.leads = false; g3.leadShow = null; api.refit(); return; }
        ui.leadSet = 'book'; ui.leads = true;
        const lim = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'], ch = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
        const show = new Set(o.show === 'all' ? lim.concat(ch) : o.show === 'limb' ? lim : o.show === 'chest' ? ch : o.show || []), hi = new Set(o.hi || []);
        g3.leadShow = show;
        // (drawn thick: the highlighted leads, or the few shown when none is; those also a little longer)
        const thick = hi.size ? hi : show.size <= 3 ? show : new Set();
        g3.leadSets.book.traverse((ob) => {
          const n = ob.userData && ob.userData.lead; if (!n) return;
          ob.visible = show.has(n);
          const dim = hi.size && !hi.has(n);
          ob.traverse((q) => { if (q.material) { q.material.transparent = true; q.material.opacity = dim ? 0.42 : (q.userData.neg || ob.userData.neg ? 0.5 : 0.97); } });
          if (ob.setLength && ob.baseLen) { ob.thick = thick.has(n) ? 2.1 : 1; ob.setLength(ob.baseLen * (hi.has(n) ? 1.12 : 1)); }
        });
        for (const l of g3.labels) if (l.lead && l.view === 'leads') {
          l.el.style.opacity = hi.size && !hi.has(l.lead) ? '0.55' : '';
          if (l.set === 'book') { l.base = l.base || l.pos.clone(); l.pos.copy(l.base).multiplyScalar(hi.has(l.lead) ? 1.12 : 1); l.el.style.transform = thick.has(l.lead) ? 'scale(1.25)' : ''; }
        }
        g3.heartVecOff = o.vector === false;
        g3.heartVecFrontal = o.frontal !== false;
        api.refit();
      },
      // the page point of a named structure (or a voxel id, or a heart-frame point), for rings; null when out of sight
      point(name, any) {
        let p = null;
        const corAt = (b, f) => toPage(g3.corPos[b[Math.floor((b.length - 1) * f)]].clone().applyMatrix4(g3.inner.matrixWorld));
        if (typeof name === 'number') { p = heartPage([M.x[name], M.y[name], M.z[name]]); if (!any && name < M.nVox && M.kind[name]) p = regionInSight(`cell${name}`, p, name); }
        else if (Array.isArray(name)) p = heartPage(name);
        else if (name === 'SAN') p = toPage(g3.san.getWorldPosition(new THREE.Vector3()));
        else if (name === 'AP') { if (S.ap) p = heartPage(A.p(S.ap.a).map((v, i) => (v + A.p(S.ap.v)[i]) / 2)); }
        else if (M.csSegments[name]) { const ids = M.csSegments[name]; p = heartPage(csPos(ids[Math.floor(ids.length * (name === 'RBB' ? 0.4 : 0.5))])); }
        else if (VALVE_LM[name]) p = heartPage(A.landmarks[VALVE_LM[name]].c);
        else if (name === 'LM_ORIGIN') p = corAt(M.coronary.branches.LM, 0);
        else if (name === 'RCA_ORIGIN') p = corAt(M.coronary.branches.RCA, 0);
        else if (name === 'LM_SPLIT') p = corAt(M.coronary.branches.LM, 1);
        else if (name === 'AORTIC_ROOT') { const lm = A.landmarks.AoV; p = heartPage(lm.c.map((v, i) => v + lm.n[i] * 16)); }
        else if (['LAD', 'LCX', 'RCA', 'LM'].includes(name)) { const b = M.coronary.branches[name === 'LCX' ? 'LCx' : name]; p = toPage(g3.corPos[b[Math.floor((b.length - 1) * (name === 'LM' ? 0.5 : 0.35))]].clone().applyMatrix4(g3.inner.matrixWorld)); }
        else if (REGION[name]) {
          const lab = g3.labels.find((l) => l.view === 'cut-dyn' && l.key === ({ LV: 'LV', RV: 'RV', LA: 'LA', RA: 'RA', SEPTUM: 'Septum' })[name]);
          if (ui.view === 'cutaway' && lab && !lab.off) p = heartPage([lab.pos.x, lab.pos.y, lab.pos.z]);
          else { const f = REGION[name], s = [0, 0, 0]; let n = 0; for (let c = 0; c < A.n; c += 3) if (f(c) && A.epi[c]) { s[0] += A.pos[3 * c]; s[1] += A.pos[3 * c + 1]; s[2] += A.pos[3 * c + 2]; n++; } if (n) p = heartPage(s.map((v) => v / n)); }
          if (p && !any) p = regionInSight(name, p);
        } else if (LH.LEADS.includes(name)) {
          const l = g3.labels.find((q) => q.lead === name && q.view === 'leads' && q.set === 'book'); if (l && l.vis) { const r = cv(); p = { x: r.left + l.sx + l.el.offsetWidth / 2, y: r.top + l.sy + 6 }; }
        }
        if (!p) return null;
        if (any) return p;
        const r = vis(); if (p.z > 1 || p.x < r.left || p.x > r.right || p.y < r.top || p.y > r.bottom) return null;
        return p;
      },
      // what a tap at page point (x, y) lands on: { kind, id, cell } (null: empty space)
      pick(px, py, want = null) {
        const r = cv(), x = px - r.left, y = py - r.top, ray = rayAt(x, y);
        const wants = (k) => !want || want.includes(k);
        if (ui.leads && wants('lead')) {
          let best = null, bd = 30 * 30;
          for (const l of g3.labels) if (l.lead && l.vis) { const d = (l.sx + l.el.offsetWidth / 2 - x) ** 2 + (l.sy + 6 - y) ** 2; if (d < bd) { bd = d; best = l.lead; } }
          if (best) return { kind: 'lead', id: best };
        }
        if (wants('ap') && pathwayAt(x, y)) return { kind: 'ap', id: 'AP' };   // (the accessory pathway's marker, in any view)
        if (wants('cs')) {
          const site = ui.view === 'cutaway' ? conductionAt(ray, x, y) : ray.intersectObject(g3.sanPick, false).length && g3.san.visible ? 'SAN' : null;
          if (site) return { kind: 'cs', id: site };
        }
        if (wants('valve')) {
          const vm = []; for (const L of [7, 8, 9, 10]) for (const m of g3.meshByLabel[L] || []) if (m.visible) vm.push(m);
          const h = ray.intersectObjects(vm, false)[0];
          const front = ray.intersectObjects(g3.pickTissue.filter((m) => m.visible), false)[0];
          if (h && (!front || h.distance <= front.distance + 2)) return { kind: 'valve', id: Object.keys(VALVE).find((k) => VALVE[k] === h.object.userData.label) };
          if (!ui.view || ui.view === 'external') {   // (a valve within a fingertip on screen)
            let best = null, bd = 26 * 26;
            for (const k of Object.keys(VALVE)) { if (!(g3.meshByLabel[VALVE[k]] || []).some((m) => m.visible)) continue; const q = api.point(k); if (!q) continue; const d = (q.x - px) ** 2 + (q.y - py) ** 2; if (d < bd) { bd = d; best = k; } }
            if (best && want && want.length === 1) return { kind: 'valve', id: best };
          }
        }
        if (wants('artery')) { const n = arteryAt(ray, x, y); if (n >= 0) return { kind: 'artery', id: FAMILY[M.coronary.nodes[n].branch], node: n }; }
        // (unit 11: the left ventricle's walls, as the lead groups name them; muscle outside them answers as its chamber)
        if (wants('wall')) { const t = api.pick(px, py, ['tissue']); if (t) { const w = ['SEPTUM', 'ANTERIOR', 'LATERAL', 'INFERIOR'].find((k) => REGION[k](t.cell)); return w ? { kind: 'wall', id: w, cell: t.cell } : t; } }
        if (wants('tissue')) {
          const vis = g3.pickTissue.filter((m) => m.visible), cut = ui.view !== 'external';
          for (const hit of ray.intersectObjects(vis.concat(cut ? [g3.slab.im] : []), false)) {
            if (cut && hit.object !== g3.slab.im && g3.plane.distanceToPoint(hit.point) < -0.3) continue;
            const p = g3.inner.worldToLocal(hit.point.clone()), c = nearestTissue(p.x, p.y, p.z, hit.object === g3.slab.im ? 1 : 3);
            if (c >= 0) return { kind: 'tissue', id: regionOf(c), cell: c, ias: !!interatrial()[c] };
          }
        }
        return null;
      },
      onTap(fn) { ui.learnTap = fn; },
      drawStrip(canvas, leads, win, note, fit) { drawLeads(canvas, leads, win, note, false, fit); },
      vector(on) { g3.heartVecOff = !on; },
      occlude(node) { captureRef(); S.addOcclusion(node); setIschTime(1); recolorIschemia(); },
      clearIschemia() { S.clearIschemia(); setIschTime(0); recolorIschemia(); },
      // units 10-11. The atria's size ({ ra, la }: right and left atrial enlargement, as the Conditions tab sets them)
      atrialSize(o) { const ra = !!(o && o.ra), la = !!(o && o.la); if (ui.struct.rae === ra && ui.struct.lae === la) return; ui.struct.rae = ra; ui.struct.lae = la; atrialSize(); },
      // the hypertrophied heart ('lvh', 'rvh' or null): the heart is rebuilt (kept once built), as the Conditions tab does;
      // resolves once the new heart and its simulation are up
      async hyp(kind) {
        for (const k of ['lvh', 'rvh']) if (k !== kind && ui.struct[k]) await setCondition(k, false);
        if (kind && !ui.struct[kind]) await setCondition(kind, true);
      },
      get hypNow() { return ui.struct.lvh ? 'lvh' : ui.struct.rvh ? 'rvh' : null; },
      // ischaemia at Training's sites (src/training_gen.js MI_SITES: the proximal and mid LAD, the proximal and mid RCA, the
      // proximal circumflex): { occl: [site], narrow: [site], sev, h } (h: hours since onset); null: none
      siteNode(k) { const b = { ...M.coronary.branches, ...(M.coronary.sites || {}) }; return { pLAD: b.LAD[0], mLAD: b.LAD[Math.round(b.LAD.length * 0.22)], pRCA: b.RCA[0], mRCA: b.RCA[Math.round(b.RCA.length * 0.45)], pLCx: b.LCx[0], dLCx: b.LCx[Math.round(b.LCx.length * 0.6)], OM1: b.OM1 && b.OM1[0] }[k]; },   // (unit 12: the distal circumflex, the posterior wall; the first obtuse marginal, the high lateral wall: tools/ischaudit.js's sites)
      ischemia(o) {
        const node = new Proxy({}, { get: (t, k) => api.siteNode(k) });
        S.clearIschemia();
        if (o) { for (const k of o.occl || []) S.addOcclusion(node[k]); for (const k of o.narrow || []) S.addStenosis(node[k], { sev: o.sev || 1 }); }
        setIschTime(o ? (o.h != null ? o.h : 1) : 0); recolorIschemia(); renderIschList();
      },
      ischTime(h) { setIschTime(h); recolorIschemia(); },
      get ischH() { return ui.ischH; },
      // Wellens syndrome ('A', 'B' or null), as the Conditions tab sets it
      // (unit 11: { type, site, k }: the same reperfused pattern below one of Training's sites, k its strength: the T wave
      // inversion of one wall with a normal QRS complex and ST segment)
      wellens(o) {
        const key = JSON.stringify(o || null); if (api._wk && api._wk.S === S && api._wk.key === key) return; api._wk = { S, key };
        const t = (o && (typeof o === 'string' ? o : o.type)) || '', site = o && typeof o === 'object' && o.site;
        ui.struct.wellens = site ? '' : t; S.setWellens(t || null, site ? api.siteNode(site) : undefined, (o && o.k) || 1);
      },
      // unit 13: electrolytes (the course's long QT among them), pericarditis, the Brugada pattern, non-specific ST-T changes;
      // null: none of them
      disease(o) {
        const key = JSON.stringify(o || null); if (api._dk && api._dk.S === S && api._dk.key === key) return; api._dk = { S, key };
        const e = (o && o.elec) || {};
        for (const k of ['hyperK', 'hypoK', 'hypoCa', 'hyperCa', 'hypothermia', 'longQT']) if ((S.elec && S.elec[k]) || e[k]) S.setElectrolyte(k, e[k] || 0);
        if (!!S.pericarditis !== !!(o && o.peri)) S.setPericarditis(!!(o && o.peri));
        if (!!S.brugada !== !!(o && o.brugada)) S.setBrugada(!!(o && o.brugada));
        if (!!S.nsstt !== !!(o && o.nsstt)) S.setNonspecificSTT(!!(o && o.nsstt));
      },
      ladMid() { const b = M.coronary.branches.LAD; return b[Math.floor(b.length * 0.3)]; },
      resize: () => resize3D(),
    };
    return api;
  }

  // the controls sheet
  const sheetOpen = () => !$('controls').classList.contains('collapsed');
  function setSheetFull(f) { document.body.classList.toggle('sheet-full', f); }
  function sizeSheet() {
    if (!isM()) return;
    // (tablets held sideways: the tab bar and the sheets span the heart pane only; the sheet may rise to the pane's top)
    if (document.body.classList.contains('tl')) {
      const r = $('pane3d').getBoundingClientRect(), tabs = $('mTabs').getBoundingClientRect().top;
      document.body.style.setProperty('--heartR', `${Math.round(r.right + 6)}px`);
      document.body.style.setProperty('--sheetmax', `${Math.max(160, Math.round(tabs - r.top))}px`);
      return;
    }
    const tabs = $('mTabs').getBoundingClientRect().top, b = document.body.classList;
    const top = b.contains('fs-heart') ? (() => { const r = $('pane3d').getBoundingClientRect(); return r.top + 0.55 * r.height; })() : $('paneEcg').getBoundingClientRect().top;
    document.body.style.setProperty('--sheetmax', `${Math.max(160, Math.round(tabs - top))}px`);
  }
  // View (phones): the four angles in place of the row of buttons on the heart; ✕, a tap on the heart or back closes it
  function openCams() {
    if (hasLayer('cams')) return;
    const close = () => { document.body.classList.remove('cams'); $('mView').setAttribute('aria-expanded', 'false'); };
    document.body.classList.add('cams'); $('mView').setAttribute('aria-expanded', 'true');
    openLayer('cams', close);
  }
  function openSheet(tab) {
    const was = sheetOpen();
    setTab(tab);
    syncAvVisible();
    const shut = () => { toggleControls(false); setSheetFull(false); ui.avShown = false; syncAvVisible(); };
    if (hasLayer('cams')) swapLayer('cams', 'sheet', shut); else if (!was) openLayer('sheet', shut);
  }

  function showViews(on) { $('vMore').classList.toggle('open', on); $('btnViews').setAttribute('aria-expanded', on); }
  function setPaused(p) {
    ui.paused = p; $('btnPause').classList.toggle('paused', p); $('btnPause').title = p ? 'Resume' : 'Pause'; $('btnPause').setAttribute('aria-label', p ? 'Resume' : 'Pause');
    $('mPlay').classList.toggle('paused', p); $('mPlay').setAttribute('aria-label', p ? 'Resume' : 'Pause');
  }
  function setSpeed(i) {
    ui.scaleIdx = i; $('timescale').value = i; $('tsVal').textContent = SCALE_LABEL[i];
    $('mSpeed').textContent = SCALE_LABEL[i]; $('mSpeed').setAttribute('aria-label', `Simulation speed: ${SCALE_LABEL[i]}. Tap to change`);
  }
  // phones: the ischemia time scrubber on the heart (shown while ischemia is present)
  function syncScrub() {
    const on = isM() && S.insults.length > 0, i = stopOf(ui.ischH), last = ischLast();
    document.body.classList.toggle('has-isch', on); $('mScrub').hidden = !on;
    $('mScrubR').max = last; $('mScrubR').value = i; $('mScrubVal').textContent = ISCH_STOPS[i][1];
    [...$('mScrub').querySelectorAll('.sticks i')].forEach((t, k) => { t.style.display = k > last ? 'none' : ''; });
  }
  function updateFloat() {
    if (!isM()) return;
    const arr = S.arrhythmia && S.arrhythmia.type, s = ui.snap || {};
    const cur = currentRhythm();
    $('mShock').hidden = !['af', 'flutter', 'vt', 'tdp', 'vf'].includes(arr);   // (not WAP, MAT or an ectopic atrial rhythm: a shock does not treat them, the author 2026-12-24)
    $('mAdeno').hidden = !(s.avnrt || s.avrt || s.anti || ['avnrt', 'avrt', 'antidromic'].includes(cur));
  }

  // ECG strips for phones: a lead group (or the one live lead under the
  // full-screen heart) swept across the width at 25 mm/s, 10 mm/mV
  function paperGrid(w, h, mm) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    const lines = (step, colour, width) => {
      g.beginPath(); g.strokeStyle = colour; g.lineWidth = width;
      for (let x = 0; x <= w; x += step) { g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, h); }
      for (let y = h; y >= 0; y -= step) { g.moveTo(0, Math.round(y) + 0.5); g.lineTo(w, Math.round(y) + 0.5); }
      g.stroke();
    };
    if (mm >= 3) lines(mm, '#f7d3da', 1);
    lines(5 * mm, '#ec8fa3', 1.2);
    return cv;
  }
  function stripTrace(ctx, buf, t0, t1, x0, y0, gain, pxPerMs) {
    let pen = false, lastY = 0;
    const cols = Math.ceil((t1 - t0) * pxPerMs);
    for (let px = 0; px < cols; px++) {
      const a = t0 + Math.floor(px / pxPerMs), b = Math.max(a + 1, Math.min(t1, t0 + Math.floor((px + 1) / pxPerMs)));
      let mn = Infinity, mx = -Infinity, first = NaN;
      for (let s = a; s < b; s++) {
        if (s < 0) continue;
        const v = buf[bufIdx(s)]; if (v !== v) continue;
        if (first !== first) first = v;
        if (v < mn) mn = v; if (v > mx) mx = v;
      }
      if (mn === Infinity) { pen = false; continue; }
      const x = x0 + px, yMin = y0 - mx * gain, yMax = y0 - mn * gain, yF = y0 - first * gain;
      if (!pen) { ctx.moveTo(x, yF); pen = true; } else ctx.lineTo(x, yF);
      if (Math.abs(lastY - yMin) < Math.abs(lastY - yMax)) { ctx.lineTo(x, yMin); ctx.lineTo(x, yMax); lastY = yMax; }
      else { ctx.lineTo(x, yMax); ctx.lineTo(x, yMin); lastY = yMin; }
    }
  }
  function drawLeads(cv, leads, win, note, noLabel, fit) {   // fit (lessons): at most 10 mm/mV, less where 3 mV would not fit a row
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = Math.round(W * dpr), h = Math.round(H * dpr);
    // (fit: a row holds −1.2 to +1.8 mV, widened, for as long as the strip is shown, to what the leads have drawn in the
    // window: a ventricular escape's deep S in II, units 7-9)
    if (fit) for (const n of leads) { const b = ecg.buf[LH.LEADS.indexOf(n)]; for (let t = Math.max(0, Math.floor(S.t) - win); t <= S.t; t += 4) { const v = b[bufIdx(t)]; if (v < (cv.fitLo ?? -1.2)) cv.fitLo = v; if (v > (cv.fitHi ?? 1.8)) cv.fitHi = v; } }
    const lo = fit ? Math.min(-1.2, cv.fitLo ?? -1.2) - 0.05 * (cv.fitLo < -1.2) : -1.2, hi = fit ? Math.max(1.8, cv.fitHi ?? 1.8) + 0.05 * (cv.fitHi > 1.8) : 1.8;
    const mm = w / (win * 0.025), pxPerMs = 0.025 * mm, gain = fit ? Math.min(10 * mm, h / leads.length / (hi - lo) * (leads.length > 1 ? 0.86 : 1)) : 10 * mm, key = `${w}x${h}:${win}`;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (cv.gridKey !== key) { cv.grid = paperGrid(w, h, mm); cv.gridKey = key; }
    const ctx = cv.getContext('2d');
    ctx.drawImage(cv.grid, 0, 0);
    const now = Math.floor(S.t), ws = Math.floor(now / win) * win, rowH = h / leads.length;
    ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1.1 * dpr / 1.5, 0.3 * mm); ctx.lineJoin = 'round';
    leads.forEach((n, i) => {
      const buf = ecg.buf[LH.LEADS.indexOf(n)], y0 = rowH * (i + (fit ? hi / (hi - lo) : 0.6));
      ctx.beginPath();
      stripTrace(ctx, buf, ws, now + 1, 0, y0, gain, pxPerMs);                                   // this sweep
      const t0 = Math.max(0, now - win + ERASE);                                                // the last one, ahead of the cursor
      if (t0 < ws) stripTrace(ctx, buf, t0, ws, (t0 - ws + win) * pxPerMs, y0, gain, pxPerMs);
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(194,48,79,0.25)'; ctx.fillRect((now - ws) * pxPerMs, 0, Math.max(2, 0.5 * mm), h);
    ctx.font = `600 ${12 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.textBaseline = 'top';
    if (!noLabel) leads.forEach((n, i) => {
      const y = rowH * i + 5 * dpr, tw = ctx.measureText(n).width;
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(4 * dpr, y - 2 * dpr, tw + 8 * dpr, 17 * dpr);
      ctx.fillStyle = '#111'; ctx.fillText(n, 8 * dpr, y);
    });
    if (note) {
      ctx.font = `${11 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.fillStyle = '#8a5a66'; ctx.textAlign = 'right';
      ctx.fillText(note, w - 8 * dpr, 5 * dpr); ctx.textAlign = 'left';
    }
  }
  function drawPhone() {
    if (!isM()) return;
    const b = document.body.classList;
    if (b.contains('fs-heart')) drawLeads($('clive'), [ph.live], 5000, 'double-tap: back', true);
    else if (!b.contains('fs-ecg') && !b.contains('t')) {   // (tablets: the 12-lead sheet, drawn by drawECG)
      drawLeads($('cgroup'), GROUPS[ph.group], ph.win);
      if (ph.peek !== null) drawLeads($('cgroup2'), GROUPS[ph.peek], ph.win);
    }
  }
  function setGroup(i) {
    ph.group = (i + GROUPS.length) % GROUPS.length;
    for (const [k, d] of [...$('mDots').children].entries()) d.setAttribute('aria-selected', String(k === ph.group));
  }
  function setFsEcg(on) {
    if (on && !ph.fsEcg) {
      ph.fsEcg = true; ui.strips = ['II']; fsClass();
      openLayer('fs-ecg', () => { ph.fsEcg = false; fsClass(); });
    } else if (!on && ph.fsEcg) closeLayer('fs-ecg');
  }
  // the desktop layout (tablets held sideways): the ECG alone, the heart hidden (double tap on the ECG, or back)
  function setEcgMax(on) {
    if (on && !document.body.classList.contains('ecgmax')) {
      document.body.classList.add('ecgmax'); $('btnEdu').before($('simctl')); resize3D(); buzz();   // (speed, pause and Reset stay in reach: in the header while the heart is hidden)
      openLayer('ecgmax', () => { document.body.classList.remove('ecgmax'); $('pane3d').querySelector('.viewbar').before($('simctl')); resize3D(); });
    } else if (!on) closeLayer('ecgmax');
  }
  function toggleFsHeart() {
    if (ph.fsHeart) { closeLayer('fs-heart'); return; }
    ph.fsHeart = true; fsClass(); buzz();
    openLayer('fs-heart', () => { ph.fsHeart = false; fsClass(); if (hasLayer('leads')) closeLayer('leads'); });
  }

  // gestures on the heart
  const ARR_NAME = { flutter: 'Atrial flutter', af: 'Atrial fibrillation', vt: 'Ventricular tachycardia', vf: 'Ventricular fibrillation' };
  const avTaps = { n: 0, timer: 0, last: 0, commit: null };
  let lastEmpty = null;
  function rayAt(x, y) {
    const r = $('c3d').getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), g3.camera);
    return ray;
  }
  // block site under a tap in the cut view: the SA node, a conduction tube, or
  // the nearest conduction point on screen within a fingertip
  // (the segment nearest the finger on screen: the fat touch tubes overlap where the bundle branches divide, so the first
  // tube along the ray could be a neighbour; a tube hit only when no point is within a fingertip)
  // how far a tap reaches for each site, × the 22 px fingertip. The AV node and His bundle are one target (one AV-block
  // cycle, conductionTap), kept small; the left bundle's trunk is short (3 points) and lies just below it, so it reaches
  // further (else taps meant for it step the AV block)
  const CS_REACH = { LBB: 1.7, AVN: 0.75, HIS: 0.75 };
  function conductionAt(ray, x, y) {
    if (ray.intersectObject(g3.sanPick, false).length) return 'SAN';
    const r = $('c3d').getBoundingClientRect(), v = new THREE.Vector3();
    let best = null, bd = 1;
    for (const q of g3.csPts) {
      v.copy(q.p).applyMatrix4(g3.inner.matrixWorld).project(g3.camera);
      const d = (((v.x + 1) / 2 * r.width - x) ** 2 + ((1 - v.y) / 2 * r.height - y) ** 2) / (22 * (CS_REACH[q.site] || 1)) ** 2;
      if (d < bd) { bd = d; best = q.site === 'HIS' ? 'AVN' : q.site; }
    }
    if (best) return best;
    const hit = ray.intersectObjects(g3.pickTubes, false)[0];
    return hit ? SEG_SITE[M.seg[hit.object.userData.map[hit.face.a]]] || null : null;
  }
  const blockText = (site, type) => (BLOCK_MENU[site].find((m) => m[0] === type) || [])[1];
  function setBlockFrom(site, type) {
    const m = BLOCK_MENU[site].find((x) => x[0] === type);
    S.setBlock(site, type, (m && m[2]) || {});
    autoTab('blocks');   // (tablets held sideways; nothing on phones)
  }
  // (AVNRT and AVRT from taps start with normal AV conduction)
  function clearAV() {
    S.setBlock('AVN', null); S.setBlock('HIS', null);
    renderBlockList(); interpret(true);
  }
  function conductionTap(site, x, y, now) {
    if (site === 'AVN' || site === 'HIS') {
      // one tap steps through the AV blocks (after a short wait), three start AVNRT/AVRT
      clearTimeout(avTaps.timer);
      if (avTaps.n && now - avTaps.last > DOUBLE_MS) avTaps.commit();       // a slow second tap starts a new group
      avTaps.n++; avTaps.last = now; buzz(8);
      avTaps.commit = () => {
        clearTimeout(avTaps.timer);
        const n = avTaps.n; avTaps.n = 0;
        if (n >= 3) { clearAV(); startRhythm('avnrt'); syncRate(); interpret(); buzz(40); flash(x, y, 'Inducing AVNRT'); return; }
        showAvSliders(x, y, site);   // (one or two taps: the AV node and His–Purkinje sliders)
      };
      avTaps.timer = setTimeout(avTaps.commit, DOUBLE_MS);
      return;
    }
    if (site === 'SAN') { showAvSliders(x, y, 'SAN'); return; }   // (the SA node slider, as the AV node's)
    {
      const on = !S.blocks[site];
      if (on) setBlockFrom(site, 'complete'); else S.setBlock(site, null);
      flash(x, y, on ? blockText(site, 'complete') : `${SITE_NAME[site]}: conducting`);
    }
    buzz(); renderBlockList(); interpret(true);
  }
  // quick taps (or clicks) in one spot, whatever they land on: the third (and fourth) start an arrhythmia when the spot is
  // muscle, even within reach of a coronary artery, whose pending narrowing or occlusion is then cancelled (the arteries'
  // fingertip zones cover about two thirds of the heart on a phone, so bursts there never reached the muscle)
  const tapSeq = { n: 0, t: -1e9, x: 0, y: 0 };
  function countTap(x, y, now, px) {
    const same = now - tapSeq.t < BURST_MS && Math.hypot(x - tapSeq.x, y - tapSeq.y) < px;
    if (same) tapSeq.n++; else Object.assign(tapSeq, { n: 1, x, y });
    tapSeq.t = now; return tapSeq.n;
  }
  function cancelArteryTaps(st) { if (!st) return; if (st.last && st.last.timer) clearTimeout(st.last.timer); clearTimeout(st.occTimer); st.occTimer = 0; st.last = null; }
  function quickBurst(c, n, x, y) {
    const lab = A.label[c], region = lab === LH.LAB.RA || lab === LH.LAB.LA ? 'A' : 'V';
    const arr = n === 3 ? (region === 'A' ? 'flutter' : 'vt') : n === 4 ? (region === 'A' ? 'af' : 'vf') : null;
    if (!arr) return false;
    startRhythm(arr); syncRate(); interpret(); updateFloat(); flash(x, y, ARR_NAME[arr]); buzz(40);
    return true;
  }
  // taps on muscle stimulate; three quick ones on an atrium or ventricle start
  // a tachyarrhythmia (as burst pacing does), a fourth on the ventricles VF
  // taps in one spot (within BURST_PX of the first) count as a burst: in either
  // atrium three start flutter and a fourth AF; on the ventricles three start VT, a fourth VF
  function burstTap(c, x, y, n) {
    if (quickBurst(c, n, x, y)) return;
    stimulateAt(c, x, y); buzz();
  }
  // the accessory pathway marker (any view) within a fingertip of the tap
  function pathwayAt(x, y) {
    if (!S.ap || !g3.apMark || !g3.apMark.visible) return false;
    const r = $('c3d').getBoundingClientRect(), scr = (i) => { const v = new THREE.Vector3(...A.p(i)).applyMatrix4(g3.inner.matrixWorld).project(g3.camera); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height]; };
    const [ax, ay] = scr(S.ap.a), [vx, vy] = scr(S.ap.v), dx = vx - ax, dy = vy - ay;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / Math.max(1, dx * dx + dy * dy)));
    return Math.hypot(x - ax - k * dx, y - ay - k * dy) < 24;
  }
  const apTaps = { n: 0, timer: 0, last: 0 };
  function pathwayTap(x, y, now) {
    clearTimeout(apTaps.timer);
    apTaps.n = apTaps.n && now - apTaps.last < DOUBLE_MS ? apTaps.n + 1 : 1; apTaps.last = now; buzz(8);
    apTaps.timer = setTimeout(() => {
      const n = apTaps.n; apTaps.n = 0;
      if (n < 3) { flash(x, y, 'Accessory pathway: three quick taps start AVRT'); return; }
      const moved = S.apLocation !== 'left-lateral';                  // (the model induces AVRT over a left lateral pathway)
      clearAV(); startRhythm('avrt'); syncRate(); interpret(); buzz(40);
      flash(x, y, moved ? 'Inducing orthodromic AVRT (left lateral pathway)' : 'Inducing orthodromic AVRT');
    }, DOUBLE_MS);
  }
  // (now: when the finger touched, so a busy main thread does not stretch a burst)
  function mobileTap(x, y, now) {
    hideBlockMenu();
    const ray = rayAt(x, y), n = countTap(x, y, now, BURST_PX);
    if (pathwayAt(x, y)) { lastEmpty = null; pathwayTap(x, y, now); return; }
    // a tap on (or within a fingertip of) a coronary artery acts on it, whatever tab is open: one tap narrows it (after a
    // moment, so a second tap can occlude it instead); elsewhere on the muscle, taps stimulate
    // what is drawn under the finger: the conduction system (cut view, drawn over the tissue; the sinus node marker in
    // both views), then a coronary artery in sight, then the muscle
    const site = ui.view === 'cutaway' ? conductionAt(ray, x, y) : ray.intersectObject(g3.sanPick, false).length ? 'SAN' : null;
    if (site) { lastEmpty = null; conductionTap(site, x, y, now); return; }
    if (onArtery(ray, x, y)) {
      lastEmpty = null;
      if (n >= 3) { const c = tissueAt(ray); if (c >= 0 && quickBurst(c, n, x, y)) { cancelArteryTaps(ischTap); return; } }
      ischPress(ischTap, x, y, now, (mode) => { buzz(mode === 'narrow' ? 15 : 35); return mobileIsch(x, y, mode); }, 40);
      return;
    }
    const c = tissueAt(ray);
    if (c >= 0) { lastEmpty = null; burstTap(c, x, y, n); return; }
    // empty space: a double-tap fills the screen with the heart (and back)
    if (isM() && lastEmpty && now - lastEmpty.t < DOUBLE_MS && Math.hypot(x - lastEmpty.x, y - lastEmpty.y) < 40) { lastEmpty = null; toggleFsHeart(); }
    else lastEmpty = { x, y, t: now };
  }
  const ischTap = { last: null };
  function mobileIsch(x, y, mode) {
    // (the sheet stays as it is: the time scrubber appears on the heart, and opening the Ischemia tab would move the view)
    return pickIschemia(rayAt(x, y), x, y, mode);
  }
  // trackball (the author, 2026-11-19): a one-finger drag, or a mouse drag with the left or right button, turns the heart about the screen's axes, a
  // sideways drag about the screen's vertical and an up-down drag about its horizontal, with no lock at the top or bottom
  // (OrbitControls orbits about one fixed axis and stops at the poles). The heart (the world group) turns about the view's
  // centre; zoom and pan stay the orbit controls', the two-finger twist is initTwist's. Taps keep their own movement checks.
  function initTrackball() {
    const canvas = $('c3d'), live = new Set(); let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      live.add(e.pointerId);
      if (live.size > 1 || (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) || e.ctrlKey || e.metaKey || e.shiftKey) { drag = null; return; }   // (two fingers, the middle button, modifier keys: pan and zoom)
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id || live.size > 1) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (!dx && !dy) return;
      const k = 2 * Math.PI / Math.max(200, canvas.clientHeight), cam = g3.camera;
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
      const q = new THREE.Quaternion().setFromAxisAngle(up, dx * k).multiply(new THREE.Quaternion().setFromAxisAngle(right, dy * k));
      const tgt = g3.controls.target, w = g3.world;
      w.position.sub(tgt).applyQuaternion(q).add(tgt); w.quaternion.premultiply(q);
      if (ui.view === 'cutaway') g3.planeDirty = true;
    });
    const end = (e) => { live.delete(e.pointerId); if (drag && drag.id === e.pointerId) drag = null; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }
  // two-finger twist (touch screens): turns the view about the line of sight, as in a map; the pinch and pan of the
  // same gesture are the orbit controls'
  function initTwist() {
    const canvas = $('c3d'), pts = new Map();
    let ang = null;
    const angle = () => { const [a, b] = [...pts.values()]; return Math.atan2(b.y - a.y, b.x - a.x); };
    canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); ang = pts.size === 2 ? angle() : null; });
    canvas.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size !== 2 || ang === null) return;
      const a = angle(); let d = a - ang; ang = a;
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      if (!d) return;
      const tgt = g3.controls.target, axis = g3.camera.position.clone().sub(tgt).normalize();
      const q = new THREE.Quaternion().setFromAxisAngle(axis, -d), w = g3.world;
      w.position.sub(tgt).applyQuaternion(q).add(tgt); w.quaternion.premultiply(q);
      g3.planeDirty = true;
    });
    const up = (e) => { pts.delete(e.pointerId); ang = pts.size === 2 ? angle() : null; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  }
  function initTouch() {
    const canvas = $('c3d');
    let down = null, pointers = 0;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.addEventListener('contextmenu', (e) => { if (isM()) e.preventDefault(); });
    canvas.addEventListener('pointerdown', (e) => {
      if (!isM()) return;
      if (++pointers > 1) { down = null; return; }                  // two fingers: zoom, turn and pan
      const p = at(e); down = { x: p.x, y: p.y };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!down) return;
      const p = at(e); if (Math.hypot(p.x - down.x, p.y - down.y) > 10) down = null;   // a drag rotates
    });
    const end = (e) => {
      if (!isM()) return;
      pointers = Math.max(0, pointers - 1);
      const d = down; down = null;
      if (d && e.type === 'pointerup' && ui.learnTap) { const r = canvas.getBoundingClientRect(); ui.learnTap(d.x + r.left, d.y + r.top); return; }
      if (d && e.type === 'pointerup') mobileTap(d.x, d.y, e.timeStamp);
    };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  }

  // ECG: swipe between lead groups (the strip follows the finger and slides on),
  // double-tap for the full 12 leads (and back)
  function slideGroup(dir, from = 0) {
    const wrap = $('ecgWrap'), a = $('cgroup'), b2 = $('cgroup2'), W = a.clientWidth;
    ph.peek = (ph.group + dir + GROUPS.length) % GROUPS.length;
    b2.hidden = false; drawPhone();
    const place = (x) => { a.style.transform = `translateX(${x}px)`; b2.style.transform = `translateX(${x + dir * W}px)`; };
    wrap.classList.remove('slide'); place(from); void a.offsetWidth;
    wrap.classList.add('slide'); place(-dir * W);
    clearTimeout(slideGroup.timer);
    slideGroup.timer = setTimeout(() => finishSlide(true), 240);
  }
  function finishSlide(moved) {
    const wrap = $('ecgWrap'), a = $('cgroup'), b2 = $('cgroup2');
    if (moved && ph.peek !== null) setGroup(ph.peek);
    ph.peek = null; drawPhone();
    wrap.classList.remove('slide'); a.style.transform = b2.style.transform = ''; b2.hidden = true;
  }
  function initEcgTouch() {
    const wrap = $('ecgWrap'), a = $('cgroup'), b2 = $('cgroup2'); $('mFull').addEventListener('click', () => setFsEcg(true));
    let down = null, lastTap = null, lastType = '';
    // a mouse on the desktop layout: a double-click gives the ECG the whole width, and another gives it back (as the
    // Expand button and a finger's double tap; a finger's own double tap is handled below, so its dblclick is ignored)
    wrap.addEventListener('pointerdown', (e) => { lastType = e.pointerType; }, true);
    wrap.addEventListener('dblclick', (e) => {
      if (isM() || lastType === 'touch' || e.target.closest('button, .stripmenu')) return;
      setEcgMax(!document.body.classList.contains('ecgmax'));
    });
    wrap.addEventListener('pointerdown', (e) => {
      if ((!isM() && e.pointerType !== 'touch') || e.target.closest('button, .stripmenu')) return;
      const r = wrap.getBoundingClientRect();
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, edge: e.clientX - r.left < 24 || r.right - e.clientX < 24, drag: 0 };
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
    });
    wrap.addEventListener('pointermove', (e) => {
      const d = down;
      if (!d || d.edge || !isM() || isT() || document.body.classList.contains('fs-ecg')) return;   // (tablets: no lead groups to swipe)
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.drag && Math.abs(dx) > 8 && Math.abs(dx) > 1.2 * Math.abs(dy)) d.drag = dx < 0 ? 1 : -1;
      if (!d.drag) return;
      const dir = dx < 0 ? 1 : -1, W = a.clientWidth;
      if (ph.peek !== (ph.group + dir + GROUPS.length) % GROUPS.length) { ph.peek = (ph.group + dir + GROUPS.length) % GROUPS.length; b2.hidden = false; }
      wrap.classList.remove('slide');
      a.style.transform = `translateX(${dx}px)`; b2.style.transform = `translateX(${dx + dir * W}px)`;
    });
    wrap.addEventListener('pointerup', (e) => {
      const d = down; down = null;
      if (!d) return;
      if (!isM()) {   // (a finger on the desktop layout, a tablet held sideways: a double tap gives the ECG the whole width)
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
        if (lastTap && e.timeStamp - lastTap.t < DOUBLE_MS) { lastTap = null; setEcgMax(!document.body.classList.contains('ecgmax')); } else lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
        return;
      }
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.drag) {
        // past a quarter of the width, or a quick flick: slide on; otherwise slide back
        const W = a.clientWidth, fast = Math.abs(dx) / Math.max(1, e.timeStamp - d.t) > 0.5 && Math.abs(dx) > 30;
        if (Math.abs(dx) > W / 4 || fast) slideGroup(dx < 0 ? 1 : -1, dx);
        else {
          wrap.classList.add('slide'); a.style.transform = 'translateX(0)'; b2.style.transform = `translateX(${(dx < 0 ? 1 : -1) * W}px)`;
          clearTimeout(slideGroup.timer); slideGroup.timer = setTimeout(() => finishSlide(false), 240);
        }
        lastTap = null; return;
      }
      if (Math.hypot(dx, dy) > 10) return;
      const now = e.timeStamp;
      if (lastTap && now - lastTap.t < DOUBLE_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
        lastTap = null;
        if (!document.body.classList.contains('ml')) setFsEcg(!ph.fsEcg);
      } else lastTap = { x: e.clientX, y: e.clientY, t: now };
    });
    wrap.addEventListener('pointercancel', () => { if (down && down.drag) finishSlide(false); down = null; });
  }

  // sheet: drag the handle down to close (or back to half), up for full height;
  // the content scrolls freely and never closes the sheet
  function initSheet() {
    const head = $('shead'), ctl = $('controls'), body = ctl.querySelector('.body');
    let y0 = null;
    head.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; y0 = e.clientY; head.setPointerCapture(e.pointerId); });
    head.addEventListener('pointermove', (e) => { if (y0 !== null) ctl.style.transform = `translateY(${Math.max(-30, e.clientY - y0)}px)`; });
    const end = (e) => {
      if (y0 === null) return;
      const dy = e.clientY - y0; y0 = null; ctl.style.transform = '';
      const full = document.body.classList.contains('sheet-full');
      if (dy > 60) { if (full) setSheetFull(false); else closeLayer('sheet'); }
      else if (dy < -40 || Math.abs(dy) < 6) setSheetFull(dy < -40 ? true : !full);   // a tap on the handle toggles the height
    };
    head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
    $('sclose').addEventListener('click', () => closeLayer('sheet'));
    for (const b of $('mTabs').querySelectorAll('button')) b.addEventListener('click', () => {
      if (sheetOpen() && ui.tab === b.dataset.tab) closeLayer('sheet'); else { openSheet(b.dataset.tab); emit('tab', b.dataset.tab); }
    });
  }

  // Offline use of the website (service worker, only when served, not from file://). The site is no longer offered as an
  // installable web app (the Android app is on Google Play); instead "Get the app" opens the app's page (/training: what the
  // app adds, and the Google Play link).
  const ALPHA_URL = 'training/';
  function initAlpha() {
    if (/^https?:$/.test(location.protocol) && !INAPP && !EDU && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* offline use unavailable */ });
    const join = () => { if (hasLayer('menu')) closeLayer('menu'); location.href = ALPHA_URL; };
    if (EDU) document.documentElement.classList.add('edu');
    $('mAlpha').addEventListener('click', join); $('btnAlpha').addEventListener('click', join);
  }

  function initPhone() {
    MQ_PORT.addEventListener('change', setMode); MQ_LAND.addEventListener('change', setMode); MQ_TAB.addEventListener('change', setMode); MQ_TABL.addEventListener('change', setMode);
    window.addEventListener('popstate', () => { const l = layers.pop(); if (l) l.close(); });
    document.addEventListener('gesturestart', (e) => { if (isM()) e.preventDefault(); });   // iOS page pinch-zoom
    initTouch(); initEcgTouch(); initSheet(); initAlpha();
    new ResizeObserver(sizeSheet).observe($('split')); sizeSheet();
    // header: speed, pause (hold to reset), more
    $('mSpeed').addEventListener('click', () => { setSpeed(ui.scaleIdx > 0 ? ui.scaleIdx - 1 : SCALES.length - 1); emit('tab', 'speed'); });
    $('mPlay').addEventListener('click', () => setPaused(!ui.paused));
    $('mReset').addEventListener('click', phoneReset);
    // the heart, whole or cut open, and the angles ('tab': their first-use lessons, src/tutorial.js)
    $('mExt').addEventListener('click', () => setCut(0));
    $('mCut').addEventListener('click', () => { setCut(100); emit('tab', 'cut'); });
    $('mView').addEventListener('click', () => { openCams(); emit('tab', 'view'); });
    $('mCamsX').addEventListener('click', () => closeLayer('cams'));
    for (const b of $('mCams').querySelectorAll('[data-cam]')) b.addEventListener('click', () => { cameraPreset(b.dataset.cam); emit('cam', b.dataset.cam); });
    { let at = null;
      $('c3d').addEventListener('pointerdown', (e) => { at = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; }, true);
      $('c3d').addEventListener('pointermove', (e) => { if (at && e.buttons && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 8) { at = null; markCam(''); } }, true);
      $('c3d').addEventListener('pointerup', () => { if (at && hasLayer('cams')) closeLayer('cams'); at = null; }, true); }
    // the closed reading above the ECG names the main finding too, and Learn what it will explain
    const head = () => {
      const li = $('findings').querySelector('li.head') || $('findings').querySelector('li');
      const t = li && !/^(Updating|No diagnostic|Sgarbossa negative)/.test(li.textContent) ? li.textContent.split(':')[0] : '';
      $('mFind').textContent = t; $('mFind').hidden = !t; $('lNow').textContent = t ? `${t} · ${$('rhythm').textContent}` : $('rhythm').textContent;
    };
    const mo = new MutationObserver(head); for (const id of ['rhythm', 'findings']) mo.observe($(id), { childList: true }); head();
    const menu = $('mMenu'), more = $('mMore');
    const showMenu = (on) => { menu.hidden = !on; more.setAttribute('aria-expanded', String(on)); };
    more.addEventListener('click', () => { if (menu.hidden) { showMenu(true); openLayer('menu', () => showMenu(false)); } else closeLayer('menu'); });
    document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !more.contains(e.target)) closeLayer('menu'); }, true);
    $('mShare').addEventListener('click', async () => {
      closeLayer('menu');
      const url = scenarioLink();
      if (navigator.share) { try { await navigator.share({ title: 'ECG Studio scenario', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      shareScenario();
    });
    $('mPng').addEventListener('click', () => { closeLayer('menu'); saveEcgPng(); });
    for (const id of ['mEdu', 'mContact']) $(id).addEventListener('click', () => { if (hasLayer('menu')) closeLayer('menu'); });   // (the link opens the contact page)
    // heart: view options, floating actions, live lead
    // Learn (phones: the middle tab, the author 2026-12-24): explain this ECG, the tutorial, Help
    $('lExplain').addEventListener('click', () => { learnPage(true); renderLearn(); });
    $('lBack').addEventListener('click', () => learnPage(false));
    $('lTour').addEventListener('click', () => { closeLayer('sheet'); setTimeout(() => window.ECGTour && window.ECGTour.start(), 350); });
    $('lHelp').addEventListener('click', () => { showGuide(); swapLayer('sheet', 'help', () => { $('guide').hidden = true; }); });
    // Labels, Leads: the page's own switches, in the ••• menu
    for (const b of menu.querySelectorAll('.msw[data-for]')) {
      const c = $(b.dataset.for), sync = () => b.setAttribute('aria-checked', String(c.checked));
      b.addEventListener('click', () => c.click()); c.addEventListener('change', sync); sync();
    }
    // the pacemaker button (beside •••): the Devices sheet; its icon shows the device (outline: none; filled, with the mode)
    $('mDev').addEventListener('click', () => { if (sheetOpen() && ui.tab === 'devices') closeLayer('sheet'); else { openSheet('devices'); emit('tab', 'devices'); } });
    $('mScrubR').addEventListener('input', (e) => {
      if (+e.target.value === +$('ischTime').value) return;
      $('ischTime').value = e.target.value; $('ischTime').dispatchEvent(new Event('input')); buzz(8);
    });
    $('mShock').addEventListener('click', () => { buzz(40); $('btnShock').click(); updateFloat(); syncRhythmUI(); });
    $('mAdeno').addEventListener('click', () => { buzz(); $('btnAdeno').click(); });
    // live lead: its label opens a lead menu; a double-tap on the strip returns to two panes
    let liveTap = null;
    $('liveWrap').addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      if (liveTap && e.timeStamp - liveTap < DOUBLE_MS) { liveTap = null; toggleFsHeart(); } else liveTap = e.timeStamp;
    });
    const lm = $('leadMenu'), lb = $('leadBtn');
    const showLeads = (on) => {
      lm.hidden = !on; lb.setAttribute('aria-expanded', String(on));
      if (on) lm.innerHTML = LH.LEADS.map((n) => `<button type="button" role="menuitemradio" aria-checked="${n === ph.live}" data-lead="${n}">${n}</button>`).join('');
    };
    lb.addEventListener('click', () => { if (lm.hidden) { showLeads(true); openLayer('leads', () => showLeads(false)); } else closeLayer('leads'); });
    lm.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-lead]'); if (!b) return;
      ph.live = b.dataset.lead; lb.textContent = `${ph.live} ▾`; lb.setAttribute('aria-label', `Live lead: ${ph.live}. Change lead`); buzz(); closeLayer('leads');
    });
    document.addEventListener('pointerdown', (e) => { if (!lm.hidden && !lm.contains(e.target) && !lb.contains(e.target)) closeLayer('leads'); }, true);
    // ECG: interpretation bar, lead groups, seconds, full-screen controls
    $('interp').addEventListener('click', (e) => {
      if (!isM() || document.body.classList.contains('fs-ecg') || e.target.closest('button')) return;
      if (hasLayer('interp')) closeLayer('interp');
      // (opened, the reading drops down over the ECG as a panel; the ECG keeps its size and place: the pane keeps the closed
      // reading's height at its top. It grew into the ECG before, squeezing the strips (the author, 2026-11-28))
      else { $('paneEcg').style.setProperty('--interpH', `${$('interp').offsetHeight}px`); document.body.classList.add('interp-open'); openLayer('interp', () => document.body.classList.remove('interp-open')); }
    });
    // (a tap outside the open reading closes it)
    document.addEventListener('pointerdown', (e) => { if (hasLayer('interp') && !$('interp').contains(e.target)) closeLayer('interp'); }, true);
    $('mDots').innerHTML = GROUPS.map((g, i) => `<button type="button" role="tab" aria-label="${g.join(', ')}" aria-selected="${i === ph.group}"></button>`).join('');
    [...$('mDots').children].forEach((d, i) => d.addEventListener('click', () => { if (i !== ph.group && ph.peek === null) { const f = (i - ph.group + GROUPS.length) % GROUPS.length; if (f === 1 || f === GROUPS.length - 1) slideGroup(f === 1 ? 1 : -1); else setGroup(i); } }));
    $('mSecs').addEventListener('click', () => {
      ph.win = SECS[(SECS.indexOf(ph.win) + 1) % SECS.length];
      const t = `${ph.win / 1000} s`; $('mSecs').textContent = t; $('mSecs').setAttribute('aria-label', `Seconds shown: ${t}. Tap to change`);
    });
    $('fsExit').addEventListener('click', () => setFsEcg(false));
    $('fsFlip').addEventListener('click', () => { ph.flip = !ph.flip; fsClass(); });
    $('fsInterp').addEventListener('click', () => { const off = document.body.classList.toggle('fs-nointerp'); $('fsInterp').setAttribute('aria-pressed', String(!off)); });
  }

  // Reset: normal sinus rhythm at 72 bpm with no abnormalities (the view stays)
  async function resetAll() {
    ui.avnrt = null; ui.pendingRhythm = null; ui.preAtrRate = null; ui.vRate = null; ui.fVar = null; ui.rateHeld = false; ui.vtExit = 'auto'; $('vtExit').value = 'auto';
    S.setSinusArrhythmia(null);
    ui.rate = 72; $('rate').value = 72;
    ui.esc = { ...ESC_DEF }; applyEscape();
    const prev = heartKey(), rebuild = CONDITIONS.some((c) => c.rebuild && ui.struct[c.id]);
    ui.breaths = window.ECGQuickParse.BREATHS.def;
    for (const c of CONDITIONS) ui.struct[c.id] = c.options ? '' : false;
    ui.ect = null; ui.devFx = null; if (ui.act) ui.act = 0;
    if (ui.device) { ui.device = null; buildDevice3D(); renderDevices(); }   // (Reset: no device)
    placeAPMarker(); showCatalog(false); renderConditions();
    if (rebuild) await rebuildHeart(prev); else newSim();
    renderBlockList(); hideBlockMenu(); setIschTime(0); renderIschList(); ui.rateMode = ''; syncRate();
    emit('reset');
  }
  // phones: one tap, with no message (the author, 2026-12-24: no Undo and no pop-up)
  async function phoneReset() {
    if (ui.rebuilding) return;
    buzz(30); ui.rebuilding = true;
    try { await resetAll(); } finally { ui.rebuilding = false; }
    renderConditions(); setPaused(false);
  }

  function initUI() {
    const rate = $('rate');
    rate.addEventListener('input', () => {
      if (ui.rateMode === 'ventricular') { ui.vRate = +rate.value; S.setVentricularResponse(ui.vRate, { variable: ui.fVar }); $('rateVal').textContent = `${ui.vRate} bpm`; return; }
      ui.rate = +rate.value; $('rateVal').textContent = `${ui.rate} bpm`;
      // (during AVNRT/AVRT the sinus rate is kept for afterwards: setting it now would also change the AV node's tone,
      // which can end the tachycardia)
      if (ui.avnrt || ['avnrt', 'avrt', 'antidromic'].includes(currentRhythm())) { ui.rateHeld = true; return; }
      S.setRate(ui.rate);
    });
    const ts = $('timescale');
    ts.addEventListener('change', () => emit('tab', 'speed'));   // (its first-use lesson, src/tutorial.js)
    ts.addEventListener('input', () => { ui.scaleIdx = +ts.value; $('tsVal').textContent = SCALE_LABEL[ui.scaleIdx]; });
    $('ovLabels').addEventListener('change', (e) => { ui.labels = e.target.checked; });
    $('ovLeads').addEventListener('change', (e) => {
      ui.leads = e.target.checked;
      // pull back so the chest electrodes fit in view
      if (ui.leads && g3.camera.position.length() < LEADS_DIST - 40) { g3.camera.position.setLength(LEADS_DIST); g3.controls.update(); }
    });
    $('btnPause').addEventListener('click', () => setPaused(!ui.paused));
    // Reset: normal sinus rhythm at 72 bpm with no abnormalities
    $('btnReset').addEventListener('click', resetAll);
    $('ischTime').addEventListener('input', (e) => {
      ui.ischH = ISCH_STOPS[+e.target.value][0]; $('ischVal').textContent = fmtHours(ui.ischH); $('ischStage').textContent = ischStage(ui.ischH);
      ui.ischPending = ui.ischH;                                  // applied once per frame
      syncScrub();
    });
    // AV conduction sliders: the block follows the slider as it moves; the list, badge and reading when it is let go
    for (const [site, id] of [['AVN', 'avnSev'], ['HIS', 'hisSev']]) {
      $(id).addEventListener('input', (e) => setSeverity(site, sevAt(site, +e.target.value)));
      $(id).addEventListener('change', () => { renderBlockList(); interpret(true); });
    }
    $('sanSev').addEventListener('input', (e) => setSanLevel(+e.target.value));
    $('sanSev').addEventListener('change', () => { renderBlockList(); interpret(true); });
    for (const [k, id] of [['j', 'junRate'], ['v', 'venRate']]) {
      $(id).addEventListener('input', (e) => { ui.esc[k] = escRate(k, +e.target.value); applyEscape(); markChange(); });
      $(id).addEventListener('change', () => interpret(true));
    }
    initVtExit(); initRhythmMenu();
    $('btnAdeno').addEventListener('click', () => { S.giveAdenosine(); ui.adenoFrom = S.t; });
    $('btnShock').addEventListener('click', () => { ui.avnrt = null; ui.pendingRhythm = null; ui.rhythmFrom = S.t; S.shock(); setAntidromicPath(false); ui.shockAt = performance.now(); markChange(); syncRate(); interpret(); syncRhythmUI(); });
    initConditions(); initQuick();
    for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => { setTab(b.dataset.tab, true); if (sheetOpen()) emit('tab', b.dataset.tab); });   // ('tab': the section's first-use lesson, src/tutorial.js)
    // (the website: a device at nominal settings and its lead positions only, the author 2026-12-19; the programmer and the
    // Device clinic are the app's. ?prog and ?clinic open them on the branch previews, a local file, and on the website only
    // with the Devices preview on this browser, ?key=: the author's testing and demonstrations; src/clinic.js)
    const devPreview = (() => { const q = null /* (the old ?premium=1 and ?devices=1 went, the author 2026-12-19: the private ?key=, src/previewkey.js) */; try { if (q) { if (q[1] === '1') localStorage.setItem('ecgstudio.devicesPreview', '1'); else localStorage.removeItem('ecgstudio.devicesPreview'); } return localStorage.getItem('ecgstudio.devicesPreview') === '1'; } catch (e) { return false; } })();
    const devHost = /(^|\.)githack\.com$/.test(location.hostname) || location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    if (window.ECGProgrammer && (EDU || INAPP || (/(^|[?&])(prog|clinic)\b/.test(location.search.slice(1)) && (devHost || devPreview)) || /(^|\.)githack\.com$/.test(location.hostname))) {   // (and on the branch previews)
      PG = window.ECGProgrammer({
        device: () => ui.device && { type: ui.device.type, name: DEV_TYPES[ui.device.type].name, leads: ui.device.leads, cfg: { ...JSON.parse(JSON.stringify(window.ECGDevice.NOMINAL)), ...devCfg(ui.device) } },
        program: programDevice, rev: () => ui.devRev,
        temp: (t) => { if (S) S.setDeviceTemp(t); },
        pause: (p) => setPaused(p), paused: () => ui.paused,   // (the EGM's pause button: the whole simulation, as the page's own)
        // (the Device clinic, src/clinic.js: the patient's card in the programmer, and End session grades the visit)
        patient: () => window.ECGClinic && window.ECGClinic.patientHtml(),
      patientStatus: () => window.ECGClinic && window.ECGClinic.status(), onEnd: (r) => { if (window.ECGClinic) window.ECGClinic.ended(r); },
        // (over the heart's pane when the 12-lead shows beside or under it: the desktop and tablets; phones: the whole screen)
        paneHost: () => { const b = document.body; return !b.classList.contains('m') || b.classList.contains('t') ? $('pane3d') : null; },
      });
    }
    initPicking(); initDragHint(); initLeadDrag(); initGenIcon(); renderDevices(); initTrackball(); initTwist(); updateActionNote();
    { const dv = new URLSearchParams(location.search).get('dev'); if (DEV_TYPES[dv]) setDevice({ type: dv }); }   // (preview: ?dev=single or ?dev=dual)
    for (const b of $('presets').querySelectorAll('button')) b.addEventListener('click', () => { cameraPreset(b.dataset.cam); emit('cam', b.dataset.cam); });
    $('cutDepth').addEventListener('input', (e) => setCut(+e.target.value));
    { // a pane too narrow for the whole view bar: the angles, Labels and Leads go into a pop-up behind View
      const vb = document.querySelector('.viewbar'), pane = $('pane3d');
      const fit = () => { if (isM()) { pane.classList.remove('narrow'); return; } const was = pane.classList.contains('narrow'); pane.classList.remove('narrow'); const n = vb.scrollWidth > vb.clientWidth + 1; pane.classList.toggle('narrow', n); if (was && !n) showViews(false); };
      new ResizeObserver(fit).observe(vb); fit(); if (document.fonts) document.fonts.ready.then(fit);
      $('btnViews').addEventListener('click', () => showViews(!$('vMore').classList.contains('open')));
      document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#vMore, #btnViews, #tour')) showViews(false); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') showViews(false); });
    }
    $('cutExt').addEventListener('click', () => setCut(0));
    $('cutFull').addEventListener('click', () => setCut(100));
    initStrips(); initCompare();
    g3.controls.addEventListener('change', () => { if (ui.view === 'cutaway') g3.planeDirty = true; });
    if (isM()) toggleControls(false);   // phones: the sheet opens from the tab bar
    initPhone();
    $('btnHelp').addEventListener('click', showGuide);
    $('btnShare').addEventListener('click', shareScenario);
    // computers: Help and Contact behind one button
    { const list = $('topList'), b = $('btnMenu'), open = (on) => { list.hidden = !on; b.setAttribute('aria-expanded', String(on)); };
      b.addEventListener('click', () => open(list.hidden)); list.addEventListener('click', () => open(false));
      document.addEventListener('pointerdown', (e) => { if (!list.hidden && !$('topMenu').contains(e.target)) open(false); }, true);
      $('topMenu').addEventListener('keydown', (e) => { if (list.hidden) return; const l = [...list.children].filter((x) => x.offsetParent), i = l.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.stopPropagation(); open(false); b.focus(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - (i < 0 ? 0 : 1))) % l.length].focus(); } }); }
    window.addEventListener('hashchange', () => location.reload());   // a scenario link pasted into an open tab (in the app: Training's Model)
    if (INAPP) {   // the app shell: pause everything while another module shows
      window.ECGInApp.listen('hide', () => { ui.offstage = true; });
      window.ECGInApp.listen('show', () => { ui.offstage = false; });
      // Android back: close the open layer (menu, sheet, full-screen view, help), as the browser's back does here
      if (!LEARN && !/(^|[?&])clinic\b/.test(location.search.slice(1))) window.ECGInApp.listen('back', () => {   // (the course and the Device clinic answer their own: src/learn.js, src/clinic.js)
        let handled = true;
        if (layers.length) history.back(); else if (!$('guide').hidden) hideGuide(); else handled = false;
        window.ECGInApp.post('back', { handled });
      });
    }
    $('btnSavePng').addEventListener('click', saveEcgPng);
    if (INAPP) $('btnPopout').hidden = true;   // (the website only: not the app or its /app copy)
    else {
      $('btnPopout').addEventListener('click', popOpen);
      window.addEventListener('pagehide', () => { if (pop.win && !pop.win.closed) pop.win.close(); });
    }
    $('guideClose').addEventListener('click', hideGuide);
    $('guideTour').addEventListener('click', () => { hideGuide(); setTimeout(() => window.ECGTour && window.ECGTour.start(), 350); });
    // (Help's "Show me": one part of the tutorial)
    for (const b of document.querySelectorAll('#guide [data-tour]')) b.addEventListener('click', () => { hideGuide(); setTimeout(() => window.ECGTour && window.ECGTour.start(b.dataset.tour), 350); });
    for (const b of document.querySelectorAll('#guide .toc button')) b.addEventListener('click', () => guidePage(b.dataset.page));
    for (const b of document.querySelectorAll('#guide [data-goto]')) b.addEventListener('click', () => guidePage(b.dataset.goto));
    $('guide').addEventListener('click', (e) => { if (e.target.id === 'guide') hideGuide(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideGuide(); });

    // split: focus buttons and draggable divider
    const split = $('split');
    const setSplit = (pct) => split.style.setProperty('--split', `${Math.max(18, Math.min(82, pct))}%`);
    $('focus3d').addEventListener('click', () => setSplit(split.style.getPropertyValue('--split') === '70%' ? 50 : 70));
    $('focusEcg').addEventListener('click', () => setSplit(split.style.getPropertyValue('--split') === '30%' ? 50 : 30));
    const div = $('divider');
    div.addEventListener('dblclick', () => setSplit(50));
    div.addEventListener('pointerdown', (e) => {
      div.setPointerCapture(e.pointerId); div.classList.add('drag');
      const vertical = getComputedStyle(split).flexDirection === 'column';
      const move = (ev) => {
        const r = split.getBoundingClientRect();
        setSplit(vertical ? (ev.clientY - r.top) / r.height * 100 : (ev.clientX - r.left) / r.width * 100);
      };
      const up = () => { div.classList.remove('drag'); div.removeEventListener('pointermove', move); div.removeEventListener('pointerup', up); };
      div.addEventListener('pointermove', move); div.addEventListener('pointerup', up);
    });
    div.addEventListener('keydown', (e) => {
      const cur = parseFloat(split.style.getPropertyValue('--split')) || 50;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') setSplit(cur - 4);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setSplit(cur + 4);
    });
  }

  boot();
})();
