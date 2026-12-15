// ECG Studio: the pacemaker programmer (app only; docs/PACEMAKER_PLAN.md, the author's mock-up decisions of 2026-12-14).
// A full-screen overlay over the simulator, opened by tapping the generator or from the Devices sheet. The live EGM panel at
// the top (atrial EGM with its markers, ventricular EGM with its markers, lead II); tabs at the bottom: Summary (battery,
// mode, rates, AF burden, the lead measurements, the episodes), Diagnostics (pacing and sensing percentages), Parameters
// (sections that fold, each value set on a drum picker, changes waiting in amber until Program or Undo). The device runs in
// the simulation (src/device.js); the page passes its feed here each frame (feed) with lead II (sample).
//   const P = ECGProgrammer({ device, program, rev });   P.show(), P.hide(), P.open, P.feed(d), P.sample(t, mV)
//     device(): { type, name, leads: { A, V }, cfg } or null; program(changes): the Program button; rev(): changes whenever the
//     device is rebuilt (implanted again, a lead moved, the simulation restarted)
(function () {
  'use strict';
  const CSS = `
.pg{--bg:#0b131a;--surface:#121d27;--raised:#1b2834;--fg:#e3eaf0;--muted:#93a3b1;--line:#24323f;--accent:#ef5b7a;--a:#5aa2ff;--v:#ff6b6b;--ok:#3fbf7f;--pend:#f0b429;--mono:var(--font-data,ui-monospace,monospace);--cond:var(--font-display,sans-serif);
  position:fixed;inset:0;z-index:60;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;font:14px/1.4 var(--font-ui,system-ui,sans-serif);color-scheme:dark}
.pg[hidden]{display:none}
.pg button{color:inherit;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.pg .phd{display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top,0px)) calc(12px + env(safe-area-inset-right,0px)) 8px calc(12px + env(safe-area-inset-left,0px));border-bottom:1px solid var(--line);flex:none}
.pg .phd div{flex:1;min-width:0}
.pg .phd b{display:block;font:600 17px/1.15 var(--cond)}
.pg .phd small{color:var(--muted);font-size:12.5px}
.pg .px{height:36px;padding:0 13px;border-radius:18px;border:1px solid var(--line);background:var(--raised);font-weight:600;font-size:13px;flex:none}
.pg .egm{position:relative;flex:none;background:#0d161e;border-bottom:1px solid var(--line)}
.pg .egm canvas{display:block;width:100%;height:100%}
.pg .pbody{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.pg .pin{max-width:720px;margin:0 auto;padding:14px 14px 96px;box-sizing:border-box}
.pg .ptabs{display:flex;flex:none;background:var(--surface);border-top:1px solid var(--line);padding:0 env(safe-area-inset-right,0px) max(env(safe-area-inset-bottom,0px),6px) env(safe-area-inset-left,0px)}
.pg .ptabs button{flex:1;height:52px;border:0;background:none;font-size:13px;color:var(--muted);font-weight:500}
.pg .ptabs button.on{color:var(--fg);box-shadow:inset 0 2px 0 var(--accent)}
.pg .sum2{font-size:14px;line-height:1.6;margin:0 2px 14px;display:grid;grid-template-columns:auto 1fr auto auto;gap:0 8px;align-items:baseline}
.pg .sum2 span{color:var(--muted)}
.pg .sum2 b{font:600 13.5px var(--mono)}
.pg .sum2 b.ok{color:var(--ok)}
.pg .sum2 em{font:400 12px var(--font-ui,sans-serif);color:var(--muted);font-style:normal}
.pg .sect{font:600 13px var(--font-ui,sans-serif);color:var(--muted);margin:18px 2px 6px}
.pg table{color:var(--fg);font:14px/1.4 var(--font-ui,system-ui,sans-serif);width:100%;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.pg th,.pg td{padding:10px;border-top:1px solid var(--line);text-align:left;font-size:14px}
.pg tr:first-child>th,.pg tr:first-child>td{border-top:0}
.pg thead th{color:var(--muted);font-weight:500;font-size:12.5px;background:var(--raised)}
.pg td.v,.pg th.v{text-align:right;font-family:var(--mono);font-size:13.5px;white-space:nowrap}
.pg td small{color:var(--muted);font-size:11.5px}
.pg tr.tap{cursor:pointer}
.pg tr.tap td:first-child::after{content:" \\203A";color:var(--muted)}
.pg tr.tap:active td{background:#16222c}
.pg .new{display:inline-block;margin-left:6px;font:700 10.5px/16px var(--font-ui,sans-serif);padding:0 5px;border-radius:8px;background:var(--accent);color:#160a0d;vertical-align:1px}
.pg td.set{cursor:pointer;text-align:right}
.pg td.set span{display:inline-block;padding:4px 8px;border-radius:7px;border:1px solid var(--line);background:var(--raised);font-family:var(--mono);font-size:13.5px;white-space:nowrap}
.pg td.set span.pend{background:rgba(240,180,41,.16);color:#f6c95a;border-color:var(--pend)}
.pg .psec{margin-top:14px}
.pg .psec:first-child{margin-top:0}
.pg .psh{display:flex;align-items:center;gap:8px;width:100%;border:0;background:none;padding:4px 2px 6px;text-align:left}
.pg .psh b{font:600 14px var(--font-ui,sans-serif)}
.pg .psh small{flex:1;color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg .psh i{font-style:normal;color:var(--muted);transition:transform .15s;flex:none;width:12px}
.pg .psec.shut .psh i{transform:rotate(-90deg)}
.pg .psec.shut .pbd{display:none}
.pg .pdot{width:7px;height:7px;border-radius:4px;background:var(--pend);flex:none}
.pg .pbd table+table{margin-top:8px}
.pg .note{color:var(--muted);font-size:12.5px;margin:12px 2px 0}
.pg .bars>div{display:grid;grid-template-columns:30px 1fr 52px;gap:8px;align-items:center;margin:7px 0;font:600 12.5px var(--mono)}
.pg .bars i{display:block;height:10px;border-radius:5px;min-width:2px}
.pg .bars span:last-child{text-align:right;color:var(--muted)}
.pg .box{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:10px}
.pg .box h3{margin:0 0 4px;font:600 14px var(--font-ui,sans-serif)}
.pg .box h3 em{font-style:normal;font-weight:400;color:var(--muted);font-size:12px;margin-left:6px}
.pg .kv{display:grid;grid-template-columns:1fr auto;gap:4px 8px;font-size:13.5px}
.pg .kv span:nth-child(2n){font-family:var(--mono);text-align:right}
.pg .back{border:0;background:none;color:var(--muted);padding:0 2px 10px;font-weight:600}
.pg .strip{display:block;width:100%;height:190px;background:#0d161e;border:1px solid var(--line);border-radius:12px}
.pg .pbar{position:absolute;left:12px;right:12px;bottom:calc(66px + max(env(safe-area-inset-bottom,0px),6px));max-width:696px;margin:0 auto;display:flex;align-items:center;gap:8px;background:#2a2412;border:1px solid var(--pend);border-radius:12px;padding:8px 8px 8px 12px;z-index:2;box-shadow:0 6px 18px rgba(0,0,0,.4)}
.pg .pbar[hidden]{display:none}
.pg .pbar span{flex:1;font-size:13.5px;color:#f6c95a;font-weight:600}
.pg .pbar button{height:38px;padding:0 14px;border-radius:9px;border:1px solid #6b5a2a;background:none;font-weight:600}
.pg .pbar button.go{background:var(--pend);border-color:var(--pend);color:#1b1504}
.pg .toast{position:absolute;left:50%;bottom:calc(76px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:var(--ok);color:#04150c;font-weight:600;padding:8px 14px;border-radius:18px;z-index:3}
.pg .toast[hidden]{display:none}
.pg .modal{position:absolute;inset:0;z-index:20;background:rgba(0,0,0,.5);display:flex;align-items:flex-end;justify-content:center}
.pg .modal[hidden]{display:none}
.pg .mbox{width:100%;max-width:520px;background:var(--surface);border-radius:18px 18px 0 0;border-top:1px solid var(--line);padding:14px 0 calc(14px + env(safe-area-inset-bottom,0px))}
.pg .mbox h3{margin:0 16px;font:600 19px var(--cond)}
.pg .mbox .now{margin:2px 16px 8px;color:var(--muted);font-size:13px}
.pg .drum{position:relative;height:200px;margin:4px 16px 0;overflow:hidden}
.pg .drum .band{position:absolute;left:0;right:0;top:80px;height:40px;border-radius:10px;background:var(--raised);border:1px solid #2f3f4d;pointer-events:none}
.pg .drum .fade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(var(--surface),rgba(18,29,39,0) 38%,rgba(18,29,39,0) 62%,var(--surface))}
.pg .wheel{position:relative;height:100%;overflow-y:auto;scroll-snap-type:y mandatory;scrollbar-width:none;padding:80px 0;box-sizing:border-box;overscroll-behavior:contain;cursor:grab;touch-action:pan-y}
.pg .wheel.grab{scroll-snap-type:none;cursor:grabbing}
.pg .wheel::-webkit-scrollbar{display:none}
.pg .wheel button{display:block;width:100%;height:40px;scroll-snap-align:center;border:0;background:none;color:var(--muted);font:500 17px var(--mono);padding:0;transition:color .1s,font-size .1s}
.pg .wheel button.c{color:var(--fg);font-weight:600;font-size:21px}
.pg .wheel small{font-size:13px;color:var(--muted);margin-left:5px;font-weight:500}
.pg .mrow{display:flex;gap:8px;margin:12px 16px 0}
.pg .btn{flex:1;height:44px;border-radius:11px;border:1px solid var(--line);background:var(--raised);font-weight:600}
.pg .btn.pri{background:var(--accent);border-color:var(--accent);color:#160a0d}
`;
  // ----- settings: name, unit, values (the drum's choices) -----
  const range = (a, b, d) => { const r = []; for (let x = a; x <= b + 1e-9; x += d) r.push(Math.round(x * 100) / 100); return r; };
  const VOLTS = range(0.25, 5, 0.25).concat([5.5, 6, 7.5]);
  const PW = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.2, 1.5];
  const POL = ['Bipolar', 'Unipolar'];
  const DEF = {
    mode: ['Mode', '', null],
    aVolts: ['Atrial amplitude', 'V', VOLTS], vVolts: ['Ventricular amplitude', 'V', VOLTS],
    aPw: ['Atrial pulse width', 'ms', PW], vPw: ['Ventricular pulse width', 'ms', PW],
    aSens: ['Atrial sensitivity', 'mV', [0.15, 0.25, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 2.8, 4.0]],
    vSens: ['Ventricular sensitivity', 'mV', [0.45, 0.6, 0.9, 1.2, 1.5, 2.0, 2.5, 2.8, 3.5, 4.0, 5.6, 8.0, 11.3]],
    aPacePolarity: ['Atrial pace polarity', '', POL], vPacePolarity: ['Ventricular pace polarity', '', POL],
    aPolarity: ['Atrial sense polarity', '', POL], vPolarity: ['Ventricular sense polarity', '', POL],
    lowerRate: ['Lower rate', '/min', range(30, 70, 5).concat(range(75, 150, 5))],
    upperTrackRate: ['Max tracking rate', '/min', range(80, 180, 5)],
    upperSensorRate: ['Max sensor rate', '/min', range(80, 180, 5)],
    modeSwitch: ['Mode switch', '', ['On', 'Off']],
    modeSwitchRate: ['Mode switch rate', '/min', range(120, 250, 5)],
    pav: ['Paced AV delay', 'ms', range(30, 350, 10)], sav: ['Sensed AV delay', 'ms', range(30, 350, 10)],
    pvarp: ['PVARP', 'ms', range(150, 500, 10)], vrp: ['Ventricular refractory', 'ms', range(150, 500, 10)],
    arp: ['Atrial refractory', 'ms', range(150, 500, 10)],
    pvab: ['PVAB', 'ms', range(50, 300, 10)], vBlankAfterAP: ['V blanking after A pace', 'ms', [12, 16, 20, 24, 28, 30, 32, 36, 40, 44, 48, 52]],
  };
  const MODES = { dual: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'AAI', 'AAIR', 'VVI', 'VVIR', 'DOO', 'AOO', 'VOO'], single: ['VVI', 'VVIR', 'VOO'] };
  // the device's settings as the programmer shows them (and back)
  function view(s) {
    const cap = (p) => p ? p[0].toUpperCase() + p.slice(1) : p;
    return { mode: s.mode, aVolts: s.aOutput.volts, vVolts: s.vOutput.volts, aPw: s.aOutput.pw, vPw: s.vOutput.pw, aSens: s.aSens, vSens: s.vSens,
      aPacePolarity: cap(s.aPacePolarity || s.aPolarity), vPacePolarity: cap(s.vPacePolarity || s.vPolarity), aPolarity: cap(s.aPolarity), vPolarity: cap(s.vPolarity),
      lowerRate: s.lowerRate, upperTrackRate: s.upperTrackRate, upperSensorRate: s.upperSensorRate, modeSwitch: s.modeSwitch ? 'On' : 'Off',
      modeSwitchRate: s.modeSwitchRate, pav: s.pav, sav: s.sav, pvarp: s.pvarp, vrp: s.vrp, arp: s.arp, pvab: s.pvab, vBlankAfterAP: s.vBlankAfterAP };
  }
  function toDevice(p, cur) {
    const c = {};
    for (const [k, v] of Object.entries(p)) {
      if (k === 'aVolts' || k === 'aPw') c.aOutput = { ...(c.aOutput || cur.aOutput), [k === 'aVolts' ? 'volts' : 'pw']: v };
      else if (k === 'vVolts' || k === 'vPw') c.vOutput = { ...(c.vOutput || cur.vOutput), [k === 'vVolts' ? 'volts' : 'pw']: v };
      else if (/Polarity$/.test(k)) c[k] = v.toLowerCase();
      else if (k === 'modeSwitch') c[k] = v === 'On';
      else c[k] = v;
    }
    return c;
  }
  // what a mode uses
  function uses(mode) {
    const m = mode.replace(/R$/, ''), A = m !== 'VVI' && m !== 'VOO', V = m !== 'AAI' && m !== 'AOO';
    return { A, V, aSense: /^(AAI|DDD|DDI|VDD)$/.test(m), vSense: /^(VVI|DDD|DDI|VDD)$/.test(m), aPace: /^(AAI|AOO|DDD|DDI|DOO)$/.test(m), vPace: V,
      track: m === 'DDD' || m === 'VDD', rr: /R$/.test(mode), dual: /^(DDD|DDI|DOO|VDD)$/.test(m), aai: m === 'AAI', m };
  }
  const fmt = (v, unit) => typeof v !== 'number' ? v : unit === 'V' || unit === 'mV' ? (v < 1 && unit === 'mV' && String(v).length > 3 ? String(v) : v.toFixed(v * 100 % 10 ? 2 : 1)) : unit === 'ms' && v < 2 ? v.toFixed(1) : String(v);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  window.ECGProgrammer = function (api) {
    const st = { open: false, tab: 'Summary', shut: {}, pend: {}, sub: null, rev: null, last: null, eps: [], epsSeen: 0, ahr: [], vhr: [], inAhr: null, inVhr: null, msOn: null, t0: 0 };
    // ----- the live buffers (8 s at 1 kHz): the EGMs, lead II, the markers -----
    const N = 8192, buf = { A: new Float32Array(N).fill(NaN), V: new Float32Array(N).fill(NaN), II: new Float32Array(N).fill(NaN) };
    let tDev = -1, tII = -1, marks = [];
    let el = null, cv = null, raf = 0;
    const $ = (id) => el.querySelector('#' + id);
    function build() {
      const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s);
      el = document.createElement('div'); el.className = 'pg'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Programmer');
      el.innerHTML = `<div class="phd"><div><b id="pgName">Pacemaker</b><small id="pgSub"></small></div><button type="button" class="px" id="pgEnd">End session</button></div>
        <div class="egm" id="pgEgm"><canvas id="pgCv"></canvas></div>
        <div class="pbody" id="pgBody"><div class="pin" id="pgIn"></div></div>
        <div class="pbar" id="pgBar" hidden><span id="pgCount"></span><button type="button" id="pgUndo">Undo</button><button type="button" class="go" id="pgProg">Program</button></div>
        <div class="toast" id="pgToast" hidden>Programmed</div>
        <nav class="ptabs" id="pgTabs"></nav>
        <div class="modal" id="pgModal" hidden></div>`;
      document.body.appendChild(el);
      cv = $('pgCv');
      $('pgEnd').onclick = hide;
      $('pgUndo').onclick = () => { st.pend = {}; render(); };
      $('pgProg').onclick = () => {
        const d = api.device(); if (!d) return;
        const ch = toDevice(st.pend, st.last ? st.last.set : d.cfg); api.program(ch); if (st.last) st.last.set = { ...st.last.set, ...ch }; st.pend = {};
        render(); const t = $('pgToast'); t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 1400);
      };
      addEventListener('resize', () => { if (st.open) sizeEgm(); });
    }
    function sizeEgm() {
      const h = Math.round(Math.min(240, Math.max(170, innerHeight * 0.27)));
      $('pgEgm').style.height = h + 'px';
      const r = devicePixelRatio || 1; cv.width = Math.round(cv.clientWidth * r); cv.height = Math.round(h * r);
    }
    function show() {
      if (!api.device()) return;
      if (!el) build();
      st.open = true; el.hidden = false; st.sub = null; st.tab = 'Summary';
      sizeEgm(); render();
      cancelAnimationFrame(raf); const tick = () => { if (!st.open) return; drawEgm(); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick);
      if (api.onShow) api.onShow(true);
    }
    function hide() {
      if (!el) return; st.open = false; el.hidden = true; $('pgModal').hidden = true; cancelAnimationFrame(raf);
      st.epsSeen = st.eps.length;   // (an episode is "new" until the session that showed it ends)
      if (api.onShow) api.onShow(false);
    }
    // a new device (implanted again, a lead moved, the simulation restarted): the buffers, episodes and pending changes start over
    function checkRev() {
      const r = api.rev(); if (r === st.rev) return;
      st.rev = r; st.pend = {}; st.eps = []; st.epsSeen = 0; st.ahr = []; st.vhr = []; st.inAhr = st.inVhr = null; st.msOn = null; st.last = null;
      for (const k in buf) buf[k].fill(NaN); tDev = -1; tII = -1; marks = [];
    }
    // ----- the feed -----
    function feed(d) {
      checkRev();
      st.last = d;
      for (let i = 0; i < d.A.length; i++) { const j = (d.t0 + i) % N; buf.A[j] = d.A[i]; buf.V[j] = d.V[i]; }
      if (d.A.length) tDev = d.t0 + d.A.length - 1;
      for (const m of d.m) { marks.push(m); episodes(m); }
      const cut = tDev - N; while (marks.length && marks[0].t < cut) marks.shift();
      if (st.open && st.tab === 'Summary' && !st.sub && (st._r = (st._r || 0) + 1) % 30 === 0) render();   // (the measurements refresh about twice a second)
      if (st.open && st.tab === 'Diagnostics' && !st.sub && (st._r = (st._r || 0) + 1) % 30 === 0) render();
      for (const e of st.eps) if (!e.strip && tDev >= e.t + 4000) e.strip = grab(e.t - 2000, 6000);
    }
    function sample(t, v) { checkRev(); buf.II[t % N] = v; tII = t; }
    function grab(t0, n) { const o = { t0, A: new Float32Array(n), V: new Float32Array(n), II: new Float32Array(n), m: marks.filter((m) => m.t >= t0 && m.t < t0 + n) }; for (let i = 0; i < n; i++) { const j = (((t0 + i) % N) + N) % N; o.A[i] = buf.A[j]; o.V[i] = buf.V[j]; o.II[i] = buf.II[j]; } return o; }
    // episodes, from the markers: mode switch (the device's own), high atrial rate (the mean of 8 atrial intervals faster than
    // 175/min, refractory senses included), high ventricular rate (8 ventricular intervals faster than 180/min, sensed)
    function episodes(m) {
      const run = (arr, t, lim, key, type) => {
        arr.push(t); if (arr.length > 9) arr.shift();
        if (arr.length < 9) return;
        const mean = (arr[8] - arr[0]) / 8, rate = 60000 / mean;
        if (mean < lim && !st[key]) { st[key] = { type, t: arr[0], max: rate }; st.eps.push(st[key]); }
        else if (st[key] && mean < lim) st[key].max = Math.max(st[key].max, rate);
        else if (st[key] && mean > lim) { st[key].end = t; st[key] = null; }
      };
      if (m.code === 'AS' || m.code === 'AR') run(st.ahr, m.t, 60000 / 175, 'inAhr', 'ahr');
      if (m.code === 'VS' || m.code === 'VR') run(st.vhr, m.t, 60000 / 180, 'inVhr', 'vhr');
      if (m.code === 'MS') { st.msOn = { type: 'ms', t: m.t }; st.eps.push(st.msOn); }
      if (m.code === 'MS-end' && st.msOn) { st.msOn.end = m.t; st.msOn = null; }
    }
    // ----- the EGM panel: A EGM and A markers, V EGM and V markers, lead II; a sweep at 100 px/s -----
    const ROWS = [{ k: 'A', name: 'A EGM', mv: 2.5, col: '#5aa2ff', h: 0.22 }, { k: 'Am', h: 0.085 }, { k: 'V', name: 'V EGM', mv: 8, col: '#ff6b6b', h: 0.22 }, { k: 'Vm', h: 0.085 }, { k: 'II', name: 'II', mv: 1.6, col: '#cfd8df', h: 0.39 }];
    function drawEgm() {
      const c = cv.getContext('2d'), r = devicePixelRatio || 1, W = cv.width, H = cv.height;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.scale(r, r);
      const w = W / r, h = H / r, pxs = 100 / 1000, span = Math.floor(w / pxs), now = Math.min(tDev, tII >= 0 ? tII : tDev);
      const d = api.device(); const u = uses((st.last && st.last.mode) || (d && d.cfg.mode) || 'DDD');
      let y = 0; const rows = {};
      for (const R of ROWS) { rows[R.k] = { y, h: R.h * h }; y += R.h * h; }
      // grid lines between channels
      c.strokeStyle = '#16222c'; c.lineWidth = 1;
      for (const k of ['Am', 'Vm']) { const R = rows[k]; c.beginPath(); c.moveTo(0, R.y + R.h + 0.5); c.lineTo(w, R.y + R.h + 0.5); c.stroke(); }
      if (now < 0) return;
      const x0 = now - (now % span);                                  // (the sweep: time x0 at the left edge; the newest sample at now)
      const xOf = (t) => ((t % span) + span) % span * pxs;
      const gap = 24 / pxs, mono = st.mono || (st.mono = getComputedStyle(el).getPropertyValue('--mono') || 'monospace');
      for (const R of ROWS) {
        if (!R.name) continue;
        const B = rows[R.k], mid = B.y + B.h / 2, k = (B.h / 2 - 2) / R.mv, show = R.k === 'II' || (R.k === 'A' ? u.A && !!d.leads.A : u.V);
        const label = () => { c.font = '600 10.5px ' + mono; const tw = c.measureText(R.name + (show ? '' : '  off')).width; c.fillStyle = 'rgba(13,22,30,0.85)'; c.fillRect(2, B.y + 2, tw + 8, 14); c.fillStyle = '#7d8c99'; c.fillText(R.name + (show ? '' : '  off'), 6, B.y + 13); };
        if (!show) { label(); continue; }
        const cl = (v) => Math.max(B.y + 1, Math.min(B.y + B.h - 1, mid - v * k));
        c.strokeStyle = R.col; c.lineWidth = 1.3; c.beginPath();
        const src = buf[R.k]; let up = true;
        for (let px = 0; px < w; px++) {
          // each pixel column shows the newest time it can: this sweep left of now, the previous sweep right of the gap
          let t = x0 + px / pxs;
          if (t > now) { if (t <= now + gap) { up = true; continue; } t -= span; }
          let lo = Infinity, hi = -Infinity;
          for (let q = 0; q < 10; q++) { const v = src[((Math.floor(t + q) % N) + N) % N]; if (v === v) { if (v < lo) lo = v; if (v > hi) hi = v; } }
          if (lo === Infinity) { up = true; continue; }
          if (up) { c.moveTo(px, cl(hi)); up = false; } else c.lineTo(px, cl(hi));
          c.lineTo(px, cl(lo));
        }
        c.stroke(); label();
      }
      // markers under their EGM: a short line, the label below (sensed and paced; refractory senses grey, mode switch amber)
      c.textAlign = 'center'; c.font = '600 9.5px ' + mono;
      for (const m of marks) {
        if (m.t > now || m.t < now - span + gap) continue;
        const ch = m.code[0] === 'A' ? 'Am' : m.code[0] === 'V' ? 'Vm' : 'Am', B = rows[ch], x = xOf(m.t);
        c.fillStyle = c.strokeStyle = /R$/.test(m.code) ? '#7d8c99' : m.code.startsWith('MS') ? '#f0b429' : ch === 'Am' ? '#8ec0ff' : '#ff9a9a';
        c.beginPath(); c.moveTo(x + 0.5, B.y); c.lineTo(x + 0.5, B.y + 5); c.stroke();
        c.fillText(m.code === 'MS-end' ? 'MS end' : m.code, x, B.y + B.h - 1);
      }
      c.textAlign = 'left';
    }
    // ----- screens -----
    function cur(k) { const v = view((st.last && st.last.set) || api.device().cfg); return k in st.pend ? st.pend[k] : v[k]; }
    function render() {
      if (!el || !st.open) return;
      const d = api.device(); if (!d) { hide(); return; }
      const set = (st.last && st.last.set) || d.cfg, V = view(set);
      $('pgName').textContent = d.name + ' pacemaker';
      $('pgSub').textContent = `${V.mode} · ${V.lowerRate}${uses(V.mode).track ? '/' + V.upperTrackRate : ''} /min${st.last && st.last.switched ? ' · mode switched' : ''}`;
      $('pgTabs').innerHTML = ['Summary', 'Diagnostics', 'Parameters'].map((x) => `<button type="button" class="${x === st.tab ? 'on' : ''}">${x}</button>`).join('');
      $('pgTabs').querySelectorAll('button').forEach((b) => { b.onclick = () => { st.tab = b.textContent; st.sub = null; render(); $('pgBody').scrollTop = 0; }; });
      const B = $('pgIn'), u = uses(V.mode), L = st.last;
      if (st.sub) subRender(B);
      else if (st.tab === 'Summary') {
        const up = u.track ? V.upperTrackRate : u.rr ? V.upperSensorRate : null;
        const burden = L ? L.burden * 100 : 0;
        const chs = Object.keys(d.leads);
        const leadsOf = d.cfg && L ? L.leads : null;
        const sense = (ch) => { const a = L && L.amp[ch]; return a == null ? '<small>no intrinsic</small>' : `${ch === 'A' ? 'P' : 'R'} ${a.toFixed(1)} mV`; };
        const imp = (ch) => leadsOf ? `${leadsOf[ch === 'A' ? 'atrium' : 'ventricle'].impedance} Ω` : '—';
        const thr = (ch) => leadsOf ? `${leadsOf[ch === 'A' ? 'atrium' : 'ventricle'].threshold.toFixed(2)} V<br><small>@ 0.4 ms</small>` : '—';
        const types = [['vhr', 'High ventricular rate (VHR)'], ['ahr', 'High atrial rate (AHR)'], ['ms', 'Mode switch']];
        B.innerHTML = `<div class="sum2"><span>Battery</span><b class="ok">OK · 10.5 y</b><span>Mode</span><b>${esc(V.mode)}</b>
            <span>Rates</span><b>${V.lowerRate}${up ? '/' + up : ''} <em>/min</em></b><span>AF burden</span><b>${burden < 0.05 ? '0' : burden.toFixed(1)}% <em>mode switch</em></b></div>
          <table><thead><tr><th>Leads</th>${chs.map((ch) => `<th class="v">${ch === 'A' ? 'Atrial' : 'Ventricular'}</th>`).join('')}</tr></thead><tbody>
            <tr><td>Sensing</td>${chs.map((ch) => `<td class="v">${sense(ch)}</td>`).join('')}</tr>
            <tr><td>Impedance</td>${chs.map((ch) => `<td class="v">${imp(ch)}</td>`).join('')}</tr>
            <tr><td>Threshold</td>${chs.map((ch) => `<td class="v">${thr(ch)}</td>`).join('')}</tr></tbody></table>
          <div class="sect">Episodes</div>
          <table><tbody>${types.map(([k, n]) => { const E = st.eps.filter((e) => e.type === k), nn = E.filter((e) => st.eps.indexOf(e) >= st.epsSeen).length; return `<tr class="${E.length ? 'tap' : ''}" data-ep="${k}"><td>${n}${nn ? `<span class="new">${nn} new</span>` : ''}</td><td class="v">${E.length}</td></tr>`; }).join('')}</tbody></table>
          <p class="note">Sensing: the median of the last 8 sensed P or R waves. The threshold and sensing tests come next.</p>`;
        B.querySelectorAll('tr.tap[data-ep]').forEach((r) => { r.onclick = () => { st.sub = { k: 'eps', type: r.dataset.ep }; render(); }; });
      } else if (st.tab === 'Diagnostics') {
        const c = L ? L.counters : { AS: 0, AP: 0, AR: 0, VS: 0, VP: 0, VR: 0 }, nA = c.AS + c.AP, nV = c.VS + c.VP, pc = (x, n) => n ? Math.round(x / n * 1000) / 10 : 0;
        const rows = [['AP', c.AP, nA, '#5aa2ff'], ['AS', c.AS, nA, '#8ec0ff'], ['VP', c.VP, nV, '#ff6b6b'], ['VS', c.VS, nV, '#ff9a9a']].filter(([k]) => d.leads[k[0]] && (k[0] === 'A' ? u.A : u.V));
        B.innerHTML = `<div class="box"><h3>Pacing and sensing<em>since implant</em></h3><div class="bars">${rows.map(([k, x, n, col]) => `<div><span>${k}</span><i style="width:${pc(x, n)}%;background:${col}"></i><span>${pc(x, n)}%</span></div>`).join('')}</div></div>
          <div class="box"><h3>Event counts<em>since implant</em></h3><div class="kv">${rows.map(([k, x]) => `<span>${k}</span><span>${x}</span>`).join('')}${d.leads.A && u.aSense ? `<span>AR (refractory)</span><span>${c.AR}</span>` : ''}${u.vSense ? `<span>VR (refractory)</span><span>${c.VR}</span>` : ''}</div></div>
          <div class="box"><h3>Mode switch</h3><div class="kv"><span>Episodes</span><span>${st.eps.filter((e) => e.type === 'ms').length}</span><span>Time in mode switch (AF burden)</span><span>${L ? (L.burden * 100).toFixed(1) : '0.0'}%</span></div></div>`;
      } else {
        const pu = uses(cur('mode')), A = !!d.leads.A && pu.A, Vv = pu.V;
        const cell = (k, on = true) => on ? `<td class="set" data-k="${k}"><span class="${k in st.pend ? 'pend' : ''}">${esc(fmt(cur(k), DEF[k][1]))}${DEF[k][1] && DEF[k][1] !== '/min' ? ' ' + DEF[k][1] : ''}</span></td>` : '<td></td>';
        const two = (n, ka, kv, on = [A, Vv]) => (on[0] || on[1]) ? `<tr><td>${n}</td>${A ? cell(ka, on[0]) : ''}${Vv ? cell(kv, on[1]) : ''}</tr>` : '';
        const one = (k, on = true) => on ? `<tr><td>${DEF[k][0]}${DEF[k][1] === '/min' ? ' <small>/min</small>' : ''}</td>${cell(k)}</tr>` : '';
        const sec = (id, name, what, keys, body) => { const p = keys.some((k) => k in st.pend); return `<div class="psec ${st.shut[id] ? 'shut' : ''}"><button type="button" class="psh" data-sec="${id}"><i>▾</i><b>${name}</b><small>${what}</small>${p ? '<span class="pdot"></span>' : ''}</button><div class="pbd">${body}</div></div>`; };
        const dualAV = pu.dual && pu.m !== 'VDD';
        B.innerHTML = sec('pace', 'Pacing', 'Mode, output, sensitivity, polarity', ['mode', 'aVolts', 'vVolts', 'aPw', 'vPw', 'aSens', 'vSens', 'aPacePolarity', 'vPacePolarity', 'aPolarity', 'vPolarity'],
            `<table><tbody>${one('mode')}</tbody></table>
            <table><thead><tr><th></th>${A ? '<th class="v">Atrial</th>' : ''}${Vv ? '<th class="v">Ventricular</th>' : ''}</tr></thead><tbody>
            ${two('Amplitude', 'aVolts', 'vVolts', [pu.aPace, pu.vPace])}${two('Pulse width', 'aPw', 'vPw', [pu.aPace, pu.vPace])}${two('Sensitivity', 'aSens', 'vSens', [pu.aSense, pu.vSense])}
            ${two('Pace polarity', 'aPacePolarity', 'vPacePolarity', [pu.aPace, pu.vPace])}${two('Sense polarity', 'aPolarity', 'vPolarity', [pu.aSense, pu.vSense])}</tbody></table>`)
          + sec('rates', 'Rates', 'Lower, tracking, sensor, mode switch', ['lowerRate', 'upperTrackRate', 'upperSensorRate', 'modeSwitch', 'modeSwitchRate'],
            `<table><tbody>${one('lowerRate')}${one('upperTrackRate', pu.track)}${one('upperSensorRate', pu.rr)}${one('modeSwitch', pu.track)}${one('modeSwitchRate', pu.track && cur('modeSwitch') === 'On')}</tbody></table>`)
          + sec('timing', 'Timing', 'AV delays, refractory, blanking', ['pav', 'sav', 'pvarp', 'pvab', 'vrp', 'arp', 'vBlankAfterAP'],
            `<table><tbody>${one('pav', dualAV)}${one('sav', pu.track)}${one('pvarp', pu.dual && pu.aSense)}${one('pvab', pu.dual && pu.aSense)}${one('vrp', pu.vSense)}${one('arp', pu.aai)}${one('vBlankAfterAP', dualAV)}</tbody></table>`)
          + '<p class="note">Only the settings the mode uses are shown. Changes wait (amber) until Program.</p>';
        B.querySelectorAll('[data-k]').forEach((td) => { td.onclick = () => picker(td.dataset.k); });
        B.querySelectorAll('[data-sec]').forEach((b) => { b.onclick = () => { st.shut[b.dataset.sec] = !st.shut[b.dataset.sec]; b.parentNode.classList.toggle('shut'); }; });
      }
      const n = Object.keys(st.pend).length; $('pgBar').hidden = !n; $('pgCount').textContent = `${n} ${n === 1 ? 'change' : 'changes'} waiting`;
    }
    // an episode list, and one episode's EGM (2 s before its onset to 4 s after)
    function subRender(B) {
      const S = st.sub, names = { vhr: 'High ventricular rate', ahr: 'High atrial rate', ms: 'Mode switch' };
      if (S.k === 'eps') {
        const E = st.eps.filter((e) => e.type === S.type), now = tDev;
        const ago = (t) => { const s = Math.max(0, Math.round((now - t) / 1000)); return s < 60 ? `${s} s ago` : `${Math.floor(s / 60)} min ${s % 60} s ago`; };
        B.innerHTML = `<button type="button" class="back" id="pgBack">‹ Summary</button><div class="sect" style="margin-top:0">${names[S.type]}</div>
          <table><tbody>${E.slice().reverse().map((e) => `<tr class="${e.strip ? 'tap' : ''}" data-i="${st.eps.indexOf(e)}"><td>${ago(e.t)}${st.eps.indexOf(e) >= st.epsSeen ? '<span class="new">new</span>' : ''}<br><small>${e.end ? Math.round((e.end - e.t) / 1000) + ' s' : 'ongoing'}${e.max ? ' · max ' + Math.round(e.max) + '/min' : ''}</small></td><td class="v">${e.strip ? 'EGM' : '<small>recording</small>'}</td></tr>`).join('')}</tbody></table>`;
        B.querySelectorAll('tr.tap').forEach((r) => { r.onclick = () => { st.sub = { k: 'ep', i: +r.dataset.i, type: S.type }; render(); }; });
      } else {
        const e = st.eps[S.i];
        B.innerHTML = `<button type="button" class="back" id="pgBack">‹ ${names[S.type]}</button><canvas class="strip" id="pgStrip"></canvas><p class="note">The onset is at 2 s (the dashed line).</p>`;
        requestAnimationFrame(() => drawStrip($('pgStrip'), e.strip));
      }
      $('pgBack').onclick = () => { st.sub = S.k === 'ep' ? { k: 'eps', type: S.type } : null; render(); };
    }
    function drawStrip(c, s) {
      const r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; c.width = w * r; c.height = h * r;
      const g = c.getContext('2d'); g.scale(r, r);
      const n = s.A.length, rows = [['A', 2.5, '#5aa2ff', 0.3], ['V', 8, '#ff6b6b', 0.3], ['II', 1.6, '#cfd8df', 0.4]];
      let y = 0;
      for (const [k, mv, col, f] of rows) {
        const H = h * f, mid = y + H / 2, kk = (H / 2 - 2) / mv; g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); let up = true;
        for (let px = 0; px < w; px++) {
          let lo = Infinity, hi = -Infinity; for (let q = Math.floor(px / w * n); q < Math.floor((px + 1) / w * n); q++) { const v = s[k][q]; if (v === v) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
          if (lo === Infinity) { up = true; continue; } const cl = (v) => Math.max(y + 1, Math.min(y + H - 1, mid - v * kk));
          if (up) { g.moveTo(px, cl(hi)); up = false; } else g.lineTo(px, cl(hi)); g.lineTo(px, cl(lo));
        }
        g.stroke(); g.fillStyle = '#7d8c99'; g.font = '600 10.5px monospace'; g.fillText(k === 'II' ? 'II' : k + ' EGM', 6, y + 12); y += H;
      }
      g.font = '600 9.5px monospace'; g.textAlign = 'center';
      for (const m of s.m) { const x = (m.t - s.t0) / n * w, yy = m.code[0] === 'V' ? h * 0.6 - 3 : h * 0.3 - 3; g.fillStyle = /R$/.test(m.code) ? '#7d8c99' : m.code.startsWith('MS') ? '#f0b429' : '#cfd8df'; g.fillText(m.code === 'MS-end' ? 'MS end' : m.code, x, yy); }
      g.setLineDash([4, 4]); g.strokeStyle = '#f0b429'; g.beginPath(); g.moveTo(w / 3, 0); g.lineTo(w / 3, h); g.stroke();
    }
    // the drum picker: spin the wheel (a finger scrolls it; a mouse or pen drags or flicks it); the value in the band is chosen
    function picker(k) {
      const d = api.device(), [name, unit] = DEF[k], vals = k === 'mode' ? MODES[d.type] : DEF[k][2];
      const programmed = view((st.last && st.last.set) || d.cfg)[k];
      let sel = cur(k);
      const Mo = $('pgModal'); Mo.hidden = false;
      Mo.innerHTML = `<div class="mbox"><h3>${name}</h3><p class="now">Programmed: ${esc(fmt(programmed, unit))}${unit ? ' ' + unit : ''}</p><div class="drum"><div class="band"></div><div class="wheel" id="pgWheel">${vals.map((v) => `<button type="button" data-v="${v}">${esc(fmt(v, unit))}${unit ? `<small>${unit}</small>` : ''}</button>`).join('')}</div><div class="fade"></div></div><div class="mrow"><button class="btn" type="button" id="pkCancel">Cancel</button><button class="btn pri" type="button" id="pkSet">Set</button></div></div>`;
      const W = $('pgWheel'), items = [...W.children];
      const mark = () => items.forEach((b) => b.classList.toggle('c', String(b.dataset.v) === String(sel)));
      const at = (v) => items.find((b) => String(b.dataset.v) === String(v));
      requestAnimationFrame(() => { const b = at(sel); if (b) W.scrollTop = b.offsetTop - 80; mark(); });
      let dg = null;
      W.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; dg = { y: e.clientY, top: W.scrollTop, moved: 0, v: 0, t: e.timeStamp }; W.classList.add('grab'); W.setPointerCapture(e.pointerId); e.preventDefault(); });
      W.addEventListener('pointermove', (e) => { if (!dg) return; const top = dg.top - (e.clientY - dg.y); dg.v = (top - W.scrollTop) / Math.max(1, e.timeStamp - dg.t); dg.t = e.timeStamp; dg.moved = Math.max(dg.moved, Math.abs(e.clientY - dg.y)); W.scrollTop = top; });
      const drop = (e) => {
        if (!dg) return; const g = dg; dg = null; W.classList.remove('grab');
        if (g.moved < 4) { const b = document.elementFromPoint(e.clientX, e.clientY); const bb = b && b.closest('.wheel button'); if (bb) W.scrollTo({ top: bb.offsetTop - 80, behavior: 'smooth' }); return; }
        const fling = Math.max(-6, Math.min(6, g.v * 3)), i = Math.max(0, Math.min(items.length - 1, Math.round(W.scrollTop / 40 + fling)));
        W.scrollTo({ top: i * 40, behavior: 'smooth' });
      };
      W.addEventListener('pointerup', drop); W.addEventListener('pointercancel', drop);
      W.onscroll = () => { const i = Math.max(0, Math.min(items.length - 1, Math.round(W.scrollTop / 40))), v = items[i].dataset.v; sel = isNaN(+v) ? v : +v; mark(); };
      items.forEach((b) => { b.onclick = (e) => { if (e.pointerType && e.pointerType !== 'touch') return; W.scrollTo({ top: b.offsetTop - 80, behavior: 'smooth' }); }; });
      $('pkCancel').onclick = () => { Mo.hidden = true; };
      $('pkSet').onclick = () => { Mo.hidden = true; if (String(sel) === String(programmed)) delete st.pend[k]; else st.pend[k] = sel; render(); };
      Mo.onclick = (e) => { if (e.target === Mo) Mo.hidden = true; };
    }
    return { show, hide, feed, sample, render, get open() { return st.open; }, _st: st };
  };
})();
