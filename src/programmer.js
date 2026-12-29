// ECG Studio: the pacemaker programmer (app only; docs/PACEMAKER_PLAN.md, the author's decisions of 2026-12-14 and 12-15).
// Opened by tapping the generator or from the Devices sheet; over the heart's pane when the 12-lead shows beside or under it
// (desktop, tablets), else the whole screen. The live EGM panel at the top (atrial EGM and markers, ventricular EGM and
// markers, lead II, the rates); tabs at the bottom: Summary (battery, mode, rates, AF burden, the leads with their manual
// tests, pacing, episodes; Export report, End session), Diagnostics (pacing, rate histograms, trends since implant),
// Parameters (sections that fold, drum pickers, changes waiting in amber until Program or Undo). Minimize keeps the session.
// The device runs in the simulation (src/device.js); the page passes its feed here each frame (feed) with lead II (sample).
//   const P = ECGProgrammer({ device, program, temp, rev, paneHost });   P.show(), P.hide(), P.open, P.feed(d), P.sample(t, mV)
//     device(): { type, name, leads: { A, V }, cfg } or null; program(changes): the Program button; temp(changes or null): a
//     test's temporary settings; rev(): changes whenever the device is rebuilt; paneHost(): the heart's pane, or null for the
//     whole screen
(function () {
  'use strict';
  const CSS = `
.pg{--bg:#0b131a;--surface:#121d27;--raised:#1b2834;--fg:#e3eaf0;--muted:#93a3b1;--line:#24323f;--accent:#ef5b7a;--a:#5aa2ff;--v:#ff6b6b;--ok:#3fbf7f;--pend:#f0b429;--mono:var(--font-data,ui-monospace,monospace);--cond:var(--font-display,sans-serif);
  position:fixed;inset:0;z-index:60;background:var(--bg);color:var(--fg);display:flex;flex-direction:column;font:14px/1.4 var(--font-ui,system-ui,sans-serif);color-scheme:dark}
.pg[hidden]{display:none}
.pg button{color:inherit;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.pg .phd{display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top,0px)) calc(12px + env(safe-area-inset-right,0px)) 8px calc(12px + env(safe-area-inset-left,0px));border-bottom:1px solid var(--line);flex:none}
.pg .phd[hidden]{display:none}
.pg .phd div{flex:1;min-width:0}
.pg .phd b{display:block;font:600 17px/1.15 var(--cond)}
.pg .phd small{color:var(--muted);font-size:12.5px}
.pg .px{height:36px;padding:0 13px;border-radius:18px;border:1px solid var(--line);background:var(--raised);font-weight:600;font-size:13px;flex:none}
.pg .egm{position:relative;flex:none;background:#0d161e;border-bottom:1px solid var(--line)}
.pg .egm canvas{display:block;width:100%;height:100%}
.pg .pstat{flex:none;display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:6px 12px 6px 16px;box-sizing:border-box;border:0;border-bottom:1px solid var(--line);background:#101b24;color:var(--fg);text-align:left;font:inherit;cursor:pointer}
.pg .pstat[hidden]{display:none}
.pg .pmin[hidden]{display:none}
.pg .pstat .pl{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13.5px;color:var(--muted)}
.pg .pstat .ps{display:flex;align-items:center;gap:7px;flex:0 1 auto;min-width:0;font-weight:600;font-size:14px}
.pg .pstat .ps em{font-style:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pg .pstat .ps i{flex:none}
.pg .pstat .ps i{width:10px;height:10px;border-radius:5px;background:#3fbf7f}
.pg .pstat[data-lv="1"] .ps i{background:#f0b429} .pg .pstat[data-lv="2"] .ps i{background:#f08a29} .pg .pstat[data-lv="3"] .ps i{background:#ef4444}
.pg .pstat[data-lv="2"],.pg .pstat[data-lv="3"]{background:#2a1418}
.pg .pstat svg{width:18px;height:18px;flex:none;fill:none;stroke:var(--muted);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.pg .ppause{position:absolute;right:8px;bottom:8px;width:36px;height:36px;border-radius:18px;border:1px solid var(--line);background:rgba(18,29,39,.92);color:var(--fg);display:grid;place-items:center;padding:0}
.pg .ppause svg{width:18px;height:18px;fill:currentColor}
.pg .ppause .ir,.pg .ppause.paused .ip{display:none}
.pg .ppause.paused .ir{display:inline}
.pg .pbody{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}
.pg .pin{max-width:720px;margin:0 auto;padding:14px 14px 96px;box-sizing:border-box}
.pg .ptabs{display:flex;flex:none;background:var(--surface);border-top:1px solid var(--line);padding:0 env(safe-area-inset-right,0px) max(env(safe-area-inset-bottom,0px),6px) env(safe-area-inset-left,0px)}
.pg .ptabs button{flex:1;height:52px;border:0;background:none;font-size:13px;color:var(--muted);font-weight:500}
.pg .ptabs button.on{color:var(--fg);box-shadow:inset 0 2px 0 var(--accent)}
.pg .ptabs button.endb{flex:none;align-self:center;height:34px;margin:0 10px 0 4px;padding:0 14px;border:1px solid var(--line);border-radius:17px;background:var(--raised);color:var(--fg);font-size:12.5px;font-weight:600}
.pg .sum2{font-size:14px;line-height:1.6;margin:0 2px 14px;display:grid;grid-template-columns:auto 1fr auto auto;gap:0 8px;align-items:baseline}
.pg .sum2 span{color:var(--muted)}
.pg .sum2 b{font:600 13.5px var(--mono)}
.pg .sum2 b.ok{color:var(--ok)}
.pg .sum2 b.warn{color:#f0b429}
.pg .sum2 em{font:400 12px var(--font-ui,sans-serif);color:var(--muted);font-style:normal}
.pg .sect{font:600 13px var(--font-ui,sans-serif);color:var(--muted);margin:18px 2px 6px}
.pg table{color:var(--fg);font:14px/1.4 var(--font-ui,system-ui,sans-serif);width:100%;border-collapse:separate;border-spacing:0;background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.pg th,.pg td{padding:10px;border-top:1px solid var(--line);text-align:left;font-size:14px}
.pg tr:first-child>th,.pg tr:first-child>td{border-top:0}
.pg thead th{color:var(--muted);font-weight:500;font-size:12.5px;background:var(--raised)}
.pg td.v,.pg th.v{text-align:right;font-family:var(--mono);font-size:13.5px;white-space:nowrap}
.pg td small{color:var(--muted);font-size:11.5px}
.pg .tapnote{margin:6px 2px 0;color:var(--muted);font-size:12.5px}
.pg table.ltab{table-layout:fixed}.pg table.ltab td.v{white-space:normal}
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
  const CSS2 = `
.pg.inpane{position:absolute;z-index:40;border-radius:inherit;overflow:hidden}
.pg.inpane .phd{padding-top:8px}
.pg .pmin{width:38px;height:38px;border-radius:19px;border:1px solid var(--line);background:var(--raised);flex:none;display:grid;place-items:center;padding:0}
.pg .pmin svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round}
.pg .endr{margin-top:22px}
.pg .mcol{display:flex;flex-direction:column;gap:8px;margin:14px 16px 0}.pg .mcol .btn{flex:none;width:100%}
.pg .btn.end{background:#d63a45;border-color:#d63a45;color:#fff}
.pg .strip.pick{height:min(210px,34vh);cursor:pointer}
.pg .thd{display:flex;align-items:baseline;gap:8px;margin:0 0 8px;min-height:32px}
.pg .thd .back{margin:0;padding:4px 10px 4px 2px;font-size:20px;line-height:1}
.pg .thd b{font:600 15px var(--font-ui,sans-serif)}
.pg .thd span{margin-left:auto;color:var(--muted);font-size:13px}
.pg .tgrid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.pg .tgrid button{all:unset;box-sizing:border-box;cursor:pointer;display:flex;flex-direction:column;gap:1px;padding:6px 10px;border-radius:10px;border:1px solid var(--line);background:var(--raised);min-height:44px}
.pg .tgrid button small{font:500 11.5px var(--font-ui,sans-serif);color:var(--muted)}
.pg .tgrid button span{font:600 15px var(--mono);color:var(--fg)}
.pg .tgrid button:focus-visible{outline:2px solid var(--accent)}
.pg .pickres{margin-top:10px;color:var(--muted);font-size:13.5px}
.pg .pickres b{color:var(--fg);font-family:var(--mono)}
.pg .lng{display:block;color:var(--muted);font-size:12px}
.pg .ftag{display:inline-block;margin-right:5px;font:700 10.5px/16px var(--font-ui,sans-serif);padding:0 6px;border-radius:8px;background:var(--raised);color:var(--fg);border:1px solid var(--line)}
.pg table.eps td.v{white-space:nowrap}
.pg table.eps tr.tap td:first-child::after{content:none}
.pg .egmic{display:inline-grid;place-items:center;width:34px;height:26px;border-radius:7px;border:1px solid var(--line);background:var(--raised);color:var(--accent)}.pg .egmic.seen{color:var(--muted)}
.pg svg.trc{width:20px;height:12px;vertical-align:-2px}.pg .note svg.trc{color:var(--accent)}
.pg table.eps tr.open td{border-bottom:0}.pg table.eps tr.egmrow td{padding:0 0 10px}.pg table.eps tr.egmrow canvas{margin:0}
.pg .repck{all:unset;display:inline-flex;align-items:center;gap:6px;cursor:pointer;font:600 12.5px var(--font-ui,sans-serif);color:var(--muted);padding:4px 0}
.pg .repck i{width:16px;height:16px;border-radius:4px;border:2px solid var(--muted);box-sizing:border-box;display:grid;place-items:center;font-style:normal;font-size:11px;font-weight:800;color:#160a0d}
.pg .repck.on{color:var(--fg)}.pg .repck.on i{background:var(--accent);border-color:var(--accent)}.pg .repck.on i::after{content:"✓"}
.pg .eph{display:flex;align-items:center;gap:10px;margin:4px 2px 8px}.pg .eph span{flex:1}
.pg .hist{display:flex;align-items:flex-end;gap:2px;height:84px;margin-top:6px}
.pg .hist i{flex:1;border-radius:3px 3px 0 0;min-height:0;position:relative;display:flex;flex-direction:column;overflow:hidden}
.pg .hist i b{display:block;min-height:0}
.pg .hleg{display:flex;gap:16px;margin-top:6px;color:var(--muted);font-size:12.5px}
.pg .hleg span{display:inline-flex;align-items:center;gap:6px}
.pg .hleg b{width:10px;height:10px;border-radius:2px;display:inline-block}
.pg .hlab{display:flex;justify-content:space-between;color:var(--muted);font:500 11px var(--mono);margin-top:4px}
.pg .trend{display:block;max-width:100%;overflow:visible}
.pg .trend text{font:500 10.5px var(--mono);fill:var(--muted)}
.pg .trend .lab{font-weight:600}
.pg .sim{color:var(--muted);font-size:11.5px;margin:2px 0 0}
.pg .big{text-align:center;font:600 40px/1.1 var(--mono);margin:10px 0 2px}
.pg .big small{font-size:16px;color:var(--muted);font-weight:500}
.pg .cap{text-align:center;color:var(--muted);font-size:13px;margin-bottom:12px}
.pg .row2{display:flex;gap:8px;margin-top:12px}
.pg .btn.warn{background:var(--pend);border-color:var(--pend);color:#1b1504}
.pg .res{background:var(--surface);border:1px solid var(--ok);border-radius:12px;padding:12px;margin-top:4px}
.pg .res b{font:600 22px var(--mono)}
.pg .res.none{border-color:var(--line)}
.pg table.c3 th,.pg table.c3 td{padding:9px 6px}.pg table.c3 td:first-child,.pg table.c3 th:first-child{padding-left:10px}
.pg table.c3 td.set span{padding:4px 6px;font-size:12.5px}
.pg table.vec th,.pg table.vec td{padding:7px 5px;font-size:13px}.pg table.vec td:first-child,.pg table.vec th:first-child{padding-left:8px;font-family:var(--mono)}
.pg .btn.hold{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:none}.pg .btn.hold.on{background:#ff9f43;border-color:#ff9f43;color:#10161c}.pg .cap .warn{color:#ff9f43}.pg table.vec tr.best td{background:rgba(63,191,127,.12)}.pg table.vec .warn{color:#ff9f43}.pg table.vec .btn.sm{padding:4px 10px;font-size:12px;min-height:0;height:auto;line-height:1.4}
@media (max-width:440px){.pg table.c3 td:first-child{font-size:13px}}
`;

  // the ICD's Tachy screen (claude/pacemaker round 53; the author's mock-up, docs/PACEMAKER_PLAN.md "ICD programmer")
  const CSS3 = `
.pg .tz-dot{display:inline-block;width:10px;height:10px;border-radius:5px;margin-right:8px}
.pg tr.one td:first-child{white-space:nowrap}
.pg tr.one .lng{display:inline;margin-left:10px}
.pg .discl{display:block;margin-top:2px;font-size:12px;color:var(--muted)}
.pg .discl i{font-style:normal;color:#f6c95a}
.pg .ftag.ok{background:#143524;color:#7fdcaa;border-color:#1f5a3b}
.pg .ftag.no{color:var(--muted)}
.pg .epres{display:block;margin-top:2px;font-size:12.5px;color:var(--fg)}
.pg .clipl{display:flex;justify-content:space-between;font-size:12.5px;font-weight:600;color:var(--fg);margin:10px 2px 6px}
.pg .clipl small{font-weight:400;color:var(--muted)}
.pg .clipl:first-child{margin-top:2px}
.pg{--z1:#f0b429;--z2:#ff8a3d;--z3:#ef4444;--zoff:#56636f}
.pg .tz-seg{display:flex;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:3px;gap:3px}
.pg .tz-seg button{flex:1;min-height:40px;border:0;border-radius:9px;background:none;color:var(--muted);font-weight:600}
.pg .tz-seg button.on{background:var(--raised);color:var(--fg)}
.pg .tz-seg.pt{margin-bottom:14px}
.pg .tz-seg.master button.on[data-v=on]{background:#143524;color:#7fdcaa}
.pg .tz-seg.master button.on[data-v=monitor]{background:#2b2306;color:#f6c95a}
.pg .tz-seg.master button.on[data-v=off]{background:#3a1216;color:#ff9a9a}
.pg .tz-seg button.pend{box-shadow:inset 0 0 0 1px var(--pend)}
.pg .tz-sect{font-weight:600;font-size:13px;color:var(--muted);margin:18px 2px 8px;display:flex;justify-content:space-between;gap:8px}
.pg .tz-sect em{font-style:normal;font-weight:400}
.pg .tz-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.pg .tz-graph{padding:10px 6px 4px;touch-action:pan-y}
.pg .tz-graph svg{display:block;width:100%;height:auto;user-select:none;-webkit-user-select:none}
.pg .tz-graph .hdl{touch-action:none}
.pg .tz-legend{display:flex;flex-wrap:wrap;gap:6px 14px;padding:4px 12px 12px;color:var(--muted);font-size:12px}
.pg .tz-legend span{display:inline-flex;align-items:center;gap:6px}
.pg .tz-legend i{display:inline-block;width:12px;height:12px;border-radius:6px}
.pg .tz-warn{margin:8px 0 0;padding:10px 12px;border-radius:10px;background:#2b2306;border:1px solid #5a4710;color:#f6c95a;font-size:13px}
.pg .tz-warn[hidden]{display:none}
.pg .tz-kv{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:8px 12px;border:0;border-top:1px solid var(--line);background:none;text-align:left;box-sizing:border-box}
.pg .tz-kv:first-child{border-top:0}
.pg .tz-kv>span{flex:1;min-width:0}
.pg .tz-kv>span small{display:block;color:var(--muted);font-size:12px}
.pg .tz-kv b,.pg .tz-ev{font:600 13.5px var(--mono);padding:6px 10px;border-radius:8px;background:var(--raised);border:1px solid var(--line);min-width:64px;text-align:center;box-sizing:border-box;white-space:nowrap}
.pg .tz-kv b.dim{opacity:.45}
.pg .tz-kv b.pend,.pg .tz-ev.pend{background:rgba(240,180,41,.16);color:#f6c95a;border-color:var(--pend)}
.pg .tz-tg{width:46px;height:28px;border-radius:14px;background:#2a3846;position:relative;flex:none;border:0;padding:0}
.pg .tz-tg::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:11px;background:#cfd8df;transition:left .15s}
.pg .tz-tg.on{background:var(--ok)}.pg .tz-tg.on::after{left:21px}
.pg .tz-tg.pend{box-shadow:0 0 0 2px var(--pend)}
.pg .tz-ph{display:flex;align-items:center;gap:10px;margin-bottom:12px}
.pg .tz-ph i{width:12px;height:28px;border-radius:4px;flex:none}
.pg .tz-ph b{flex:1;font:600 17px var(--cond)}
.pg .tz-done{height:38px;padding:0 16px;border-radius:19px;border:1px solid var(--accent);background:var(--accent);color:#160a0d;font-weight:700}
.pg .tz-trow{display:flex;align-items:center;border-top:1px solid var(--line);min-height:52px}
.pg .tz-card>.tz-trow:first-child{border-top:0}
.pg .tz-trow .tm{flex:1;min-width:0;display:flex;align-items:center;gap:10px;min-height:52px;padding:10px 4px 10px 12px;border:0;background:none;text-align:left}
.pg .tz-trow .tm b{flex:1;font-weight:600}
.pg .tz-trow .tm .v{font:600 12.5px var(--mono);color:var(--muted);text-align:right}
.pg .tz-trow.op{background:#16222c}
.pg .tz-trow .chev{width:16px;height:16px;flex:none;fill:none;stroke:var(--muted);stroke-width:2;transition:transform .15s}
.pg .tz-x{width:44px;height:44px;flex:none;border:0;background:none;display:grid;place-items:center;border-radius:22px}
.pg .tz-x svg{width:16px;height:16px;fill:none;stroke:#7d8c99;stroke-width:2.2;stroke-linecap:round}
.pg .tz-x:hover svg{stroke:#ff9a9a}
.pg .tz-xp{background:#0d1821;box-shadow:inset 3px 0 0 var(--zc);border-top:1px solid var(--line)}
.pg .tz-xp .tz-kv{border-top:1px solid #1d2a36}
.pg .tz-xp .tz-ty{padding:10px 12px 6px}
.pg .tz-xp .tz-seg{padding:2px}.pg .tz-xp .tz-seg button{min-height:32px;font-size:13px}
.pg .tz-add{display:flex;gap:8px;margin-top:10px}
.pg .tz-add button{flex:1;height:44px;border-radius:12px;border:1px dashed #3a4a59;background:none;color:var(--muted);font-weight:600}
.pg .tz-add button:disabled{opacity:.4;cursor:default}
.pg .tz-undo{display:flex;align-items:center;gap:10px;padding:10px 12px;border-top:1px solid var(--line);background:#1b1504;color:#f6c95a;font-size:13px}
.pg .tz-undo button{margin-left:auto;height:32px;padding:0 12px;border-radius:16px;border:1px solid #5a4710;background:none;color:#f6c95a;font-weight:700}
.pg .tz-badge{display:inline-flex;align-items:center;height:28px;padding:0 10px;border-radius:14px;font-weight:700;font-size:12px;white-space:nowrap;flex:none}
.pg .tz-badge[hidden]{display:none}
.pg .tz-badge.off{background:#3a1216;color:#ff9a9a;border:1px solid #6b1f27}
.pg .tz-badge.monitor{background:#2b2306;color:#f6c95a;border:1px solid #5a4710}
.pg .tz-note{color:var(--muted);font-size:12px;margin:8px 2px 0}
@media (prefers-reduced-motion:reduce){.pg .tz-tg::after,.pg .tz-trow .chev{transition:none}}
`;
  // ----- settings: name, unit, values (the drum's choices) -----
  const range = (a, b, d) => { const r = []; for (let x = a; x <= b + 1e-9; x += d) r.push(Math.round(x * 100) / 100); return r; };
  const VOLTS = range(0.25, 5, 0.25).concat([5.5, 6, 7.5]);
  const PW = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0, 1.2, 1.5];
  const POL = ['Bipolar', 'Unipolar'];
  // the LV–RV timing: + the LV first ("+40 ms": the RV 40 ms after the LV), − the RV first
  function vvLbl(vv) { return !vv ? '0 ms' : vv > 0 ? `+${vv} ms` : `−${-vv} ms`; }
  function vvHint(vv) { return !vv ? 'LV and RV together' : vv > 0 ? `RV ${vv} ms after LV` : `LV ${-vv} ms after RV`; }
  function c2vv(v) { return typeof v === 'number' ? v : (/^[−-]/.test(v) ? -1 : 1) * (parseInt(String(v).replace(/\D+/g, ''), 10) || 0); }
  const DEF = {
    mode: ['Mode', '', null],
    aVolts: ['Atrial amplitude', 'V', VOLTS], vVolts: ['RV amplitude', 'V', VOLTS],
    aPw: ['Atrial pulse width', 'ms', PW], vPw: ['RV pulse width', 'ms', PW],
    aSens: ['Atrial sensitivity', 'mV', [0.15, 0.25, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 2.8, 4.0]],
    vSens: ['RV sensitivity', 'mV', [0.3, 0.45, 0.6, 0.9, 1.2, 1.5, 2.0, 2.5, 2.8, 3.5, 4.0, 5.6, 8.0, 11.3]],
    aPacePolarity: ['Atrial pace polarity', '', POL], vPacePolarity: ['RV pace polarity', '', POL],
    aPolarity: ['Atrial sense polarity', '', POL], vPolarity: ['RV sense polarity', '', POL],
    lowerRate: ['Lower rate', '/min', range(30, 70, 5).concat(range(75, 150, 5))],
    upperTrackRate: ['Max tracking rate', '/min', range(80, 180, 5)],
    upperSensorRate: ['Max sensor rate', '/min', range(80, 180, 5)],
    modeSwitch: ['Mode switch', '', ['On', 'Off']],
    modeSwitchRate: ['Mode switch rate', '/min', range(120, 250, 5)],
    ahrRate: ['AHR detection rate', '/min', range(120, 250, 5)], vhrRate: ['VHR detection rate', '/min', range(120, 250, 5)],
    pav: ['Paced AV delay', 'ms', range(30, 350, 10)], sav: ['Sensed AV delay', 'ms', range(30, 350, 10)],
    pvarp: ['PVARP', 'ms', range(150, 500, 10)], vrp: ['Ventricular refractory', 'ms', range(150, 500, 10)],
    arp: ['Atrial refractory', 'ms', range(150, 500, 10)],
    // CRT-P (claude/pacemaker round 44): the LV output, the quadripolar lead's pacing vector (in the polarity button), the
    // LV–RV delay in a row below it, and which ventricles each pulse paces
    lvVolts: ['LV amplitude', 'V', VOLTS], lvPw: ['LV pulse width', 'ms', PW],
    lvPacePolarity: ['LV pacing vector', '', ['D1–M2', 'D1–P4', 'M2–P4', 'M3–P4', 'D1–RV', 'M2–RV', 'M3–RV', 'P4–RV']],
    // (LV 30 ms: the LV paced 30 ms before the RV)
    vvDelay: ['LV–RV timing', '', [80, 70, 60, 50, 40, 30, 20, 10, 0, -10, -20, -30, -40, -50, -60, -70, -80].map((x) => vvLbl(x))],   // (+: the LV paced first; claude/pacemaker round 47)
    crtPace: ['Ventricular pacing', '', ['Biventricular', 'LV only', 'RV only']],
    pvab: ['PVAB', 'ms', range(20, 300, 10)], vBlankAfterAP: ['V blanking after A pace', 'ms', [12, 16, 20, 24, 28, 30, 32, 36, 40, 44, 48, 52]],
  };
  const MODES = { dual: ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'AAI', 'AAIR', 'VVI', 'VVIR', 'DOO', 'AOO', 'VOO'], single: ['VVI', 'VVIR', 'VOO'], crtp: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR', 'DOO', 'VOO'], icd: ['VVI', 'VVIR'],
    // (the author, 2026-12-19: the dual chamber ICD and CRT-D had no list, so their mode could not be changed; no asynchronous modes in a defibrillator)
    icdDual: ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR'], crtd: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR'] };
  // the device's settings as the programmer shows them (and back)
  const CRT_PACE = { BiV: 'Biventricular', LV: 'LV only', RV: 'RV only' };
  function view(s) {
    const cap = (p) => p ? p[0].toUpperCase() + p.slice(1) : p;
    return { mode: s.mode, aVolts: s.aOutput.volts, vVolts: s.vOutput.volts, aPw: s.aOutput.pw, vPw: s.vOutput.pw, aSens: s.aSens, vSens: s.vSens,
      aPacePolarity: cap(s.aPacePolarity || s.aPolarity), vPacePolarity: cap(s.vPacePolarity || s.vPolarity), aPolarity: cap(s.aPolarity), vPolarity: cap(s.vPolarity),
      lowerRate: s.lowerRate, upperTrackRate: s.upperTrackRate, upperSensorRate: s.upperSensorRate, modeSwitch: s.modeSwitch ? 'On' : 'Off',
      modeSwitchRate: s.modeSwitchRate, ahrRate: s.ahrRate || 170, vhrRate: s.vhrRate || 160, pav: s.pav, sav: s.sav, pvarp: s.pvarp, vrp: s.vrp, arp: s.arp, pvab: s.pvab, vBlankAfterAP: s.vBlankAfterAP,
      ...(s.lvLead ? { lvVolts: s.lvOutput.volts, lvPw: s.lvOutput.pw, lvPacePolarity: String(s.lvPacePolarity || 'D1-M2').replace('-', '–'),
        vvDelay: vvLbl(s.vvDelay || 0), crtPace: CRT_PACE[s.crtPace] || 'Biventricular' } : {}) };
  }
  function toDevice(p, cur) {
    const c = {};
    for (const [k, v] of Object.entries(p)) {
      if (k === 'aVolts' || k === 'aPw') c.aOutput = { ...(c.aOutput || cur.aOutput), [k === 'aVolts' ? 'volts' : 'pw']: v };
      else if (k === 'vVolts' || k === 'vPw') c.vOutput = { ...(c.vOutput || cur.vOutput), [k === 'vVolts' ? 'volts' : 'pw']: v };
      else if (k === 'lvVolts' || k === 'lvPw') c.lvOutput = { ...(c.lvOutput || cur.lvOutput), [k === 'lvVolts' ? 'volts' : 'pw']: v };
      else if (k === 'lvPacePolarity') c[k] = v.replace('–', '-');
      else if (k === 'vvDelay') c[k] = c2vv(v);
      else if (k === 'crtPace') c[k] = Object.keys(CRT_PACE).find((x) => CRT_PACE[x] === v) || 'BiV';
      else if (/Polarity$/.test(k)) c[k] = v.toLowerCase();
      else if (k === 'modeSwitch') c[k] = v === 'On';
      else c[k] = v;
    }
    return c;
  }
  // what a mode uses
  function uses(mode) {
    const m = mode.replace(/R$/, '').replace(/R-/, '-'), adm = m === 'AAI-DDD', A = m !== 'VVI' && m !== 'VOO', V = m !== 'AAI' && m !== 'AOO';
    return { A, V, aSense: /^(AAI|DDD|DDI|VDD|AAI-DDD)$/.test(m), vSense: /^(VVI|DDD|DDI|VDD|AAI-DDD)$/.test(m), aPace: /^(AAI|AOO|DDD|DDI|DOO|AAI-DDD)$/.test(m), vPace: V,
      track: m === 'DDD' || m === 'VDD' || adm, rr: /R$/.test(mode), dual: /^(DDD|DDI|DOO|VDD|AAI-DDD)$/.test(m), aai: m === 'AAI' || adm, adm, m };
  }
  const fmt = (v, unit) => typeof v !== 'number' ? v : unit === 'V' || unit === 'mV' ? (v < 1 && unit === 'mV' && String(v).length > 3 ? String(v) : v.toFixed(v * 100 % 10 ? 2 : 1)) : unit === 'ms' && v < 2 ? v.toFixed(1) : String(v);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dur = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min`; };
  const CHN = { A: 'Atrial', V: 'RV', L: 'LV' };   // (L: a CRT-P's LV lead, claude/pacemaker round 44)
  const LEADKEY = { A: 'atrium', V: 'ventricle', L: 'lv' };
  const SHORT = { A: 'A', V: 'RV', L: 'LV' }, COL = { A: '#5aa2ff', V: '#ff6b6b', L: '#3fbf7f' };
  const sensed = (chs) => chs.filter((ch) => ch !== 'L');   // (the LV lead paces only: its sensing is off)
  // the manual tests' settings (the author, 2026-12-14: set up by hand, then Start)
  const TEST = {
    thr: {
      mode: { A: ['AAI', 'DDD', 'AOO'], V: ['VVI', 'DDD', 'VOO'], L: ['VVI', 'DDD', 'VOO'] }, rate: range(50, 150, 5), volts: VOLTS.filter((v) => v >= 0.5), pw: PW,
      step: [0.1, 0.25, 0.5], beats: [2, 3, 4, 5, 6], av: [80, 100, 120, 150, 180, 200, 250],
    },
    sense: { mode: { dual: ['DDD', 'DDI', 'VVI', 'AAI'], single: ['VVI'] }, rate: range(30, 60, 5), av: [200, 250, 300, 350] },
  };
  const NAMES = { mode: 'Test mode', rate: 'Test rate', volts: 'Starting amplitude', pw: 'Pulse width', step: 'Step', beats: 'Beats per step', av: 'AV delay', ch: 'Chamber', pol: 'Pace polarity', apol: 'Atrial sense polarity', vpol: 'RV sense polarity' };
  const UNITS = { rate: '/min', volts: 'V', pw: 'ms', step: 'V', beats: '', av: 'ms', mode: '', ch: '', pol: '', apol: '', vpol: '' };
  // the simulated history since implant (implant to today: getTrend()): the device's own trends are not
  // simulated over months, so these are made up around the leads' set values and today's measurements, and say so
  function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }

  window.ECGProgrammer = function (api) {
    const st = { open: false, tab: 'Summary', ptab: 'Brady', clips: new Map(), icdSeen: new Set(), icdRep: new Set(), hv0: null, pIcd: null, tzOpen: null, tzUndo: null, shut: {}, pend: {}, sub: null, rev: null, last: null, eps: [], ahr: [], vhr: [], inAhr: null, inVhr: null, msOn: null,
      session: null, tests: {}, done: {}, test: null, progAt: null, since: null, progLog: [], hist: null, trend: null, lastEv: { A: null, V: null } };
    // ----- the live buffers (32 s at 1 kHz): the EGMs, lead II, the markers -----
    const N = 32768, buf = { A: new Float32Array(N).fill(NaN), L: new Float32Array(N).fill(NaN), V: new Float32Array(N).fill(NaN), II: new Float32Array(N).fill(NaN) };
    let tDev = -1, tII = -1, marks = [];
    let el = null, cv = null, raf = 0;
    const $ = (id) => el.querySelector('#' + id);
    const dev = () => api.device();
    const L = () => st.last;
    function build() {
      const s = document.createElement('style'); s.textContent = CSS + CSS2 + CSS3; document.head.appendChild(s);
      el = document.createElement('div'); el.className = 'pg'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Programmer');
      el.innerHTML = `<div class="phd"><div><b id="pgName">Pacemaker</b><small id="pgSub"></small></div><span class="tz-badge" id="pgBadge" hidden></span><button type="button" class="pmin" id="pgMin" aria-label="Minimize the session (changes not yet programmed are kept)" title="Minimize"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button></div>
        <button type="button" class="pstat" id="pgPat" hidden><span class="pl" id="pgPatL"></span><span class="ps" id="pgPatS"><i></i><em></em></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
        <div class="egm" id="pgEgm"><canvas id="pgCv"></canvas><button type="button" class="ppause" id="pgPause" aria-label="Pause the simulation"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="ip" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/><path class="ir" d="M8 5l11 7-11 7z"/></svg></button></div>
        <div class="pbody" id="pgBody"><div class="pin" id="pgIn"></div></div>
        <div class="pbar" id="pgBar" hidden><span id="pgCount"></span><button type="button" id="pgUndo">Undo</button><button type="button" class="go" id="pgProg">Program</button></div>
        <div class="toast" id="pgToast" hidden>Programmed</div>
        <nav class="ptabs" id="pgTabs"></nav>
        <div class="modal" id="pgModal" hidden></div>`;
      cv = el.querySelector('#pgCv');
      el.querySelector('#pgMin').onclick = hide;
      el.querySelector('#pgPat').onclick = () => { const h = api.patient && api.patient(); if (h) modal(`${h}<div class="mrow"><button class="btn pri" type="button" data-x>Close</button></div>`); };
      el.querySelector('#pgPause').onclick = () => { if (api.pause) { api.pause(!api.paused()); syncPause(); } };
      el.querySelector('#pgUndo').onclick = () => { st.pend = {}; st.pIcd = null; st.tzUndo = null; render(); };
      el.querySelector('#pgProg').onclick = () => {
        const d = dev(); if (!d) return;
        const ch = toDevice(st.pend, L() ? L().set : d.cfg); if (st.pIcd) ch.icd = JSON.parse(JSON.stringify(st.pIcd));   // (the ICD's tachy settings: sent whole)
        api.program(ch); if (L()) L().set = { ...L().set, ...ch };
        st.progLog.push({ t: tDev, changes: { ...st.pend, ...(st.pIcd ? { tachy: icdDiff(st.pIcd, icdProg(d)) } : {}) } }); st.progAt = tDev; st.since = { AS: 0, AP: 0, VS: 0, VP: 0 }; st.pend = {}; st.pIcd = null; st.tzUndo = null;
        render();
      };
      addEventListener('resize', () => { if (st.open) { place(); render(); } });
    }
    function syncPause() {
      const b = $('pgPause'), p = !!(api.paused && api.paused()); if (!api.pause) { b.hidden = true; return; }
      if (b.classList.contains('paused') !== p) { b.classList.toggle('paused', p); b.setAttribute('aria-label', p ? 'Resume the simulation' : 'Pause the simulation'); }
    }
    // the patient (Device clinic): who, and how they are now; a tap opens the history and the status log
    function syncPat() {
      const b = $('pgPat'), p = api.patientStatus && api.patientStatus();
      $('pgMin').hidden = !!p;   // (a clinic visit: the programmer stays open)
      if (!p) { if (!b.hidden) { b.hidden = true; sizeEgm(); } return; }
      // the device goes beside "Device clinic" in the page's own bar, not in a second one; its warning to the patient's row
      const bar = document.getElementById('clinicBar'), hd = el.querySelector('.phd');
      if (bar && !hd.hidden) { const t = hd.querySelector('div'); t.className = 'mb-dev'; bar.insertBefore(t, bar.querySelector('.mb-more')); b.insertBefore($('pgBadge'), $('pgPatS')); hd.hidden = true; sizeEgm(); }
      if (b.hidden) { b.hidden = false; sizeEgm(); }
      const k = p.line + '|' + p.label + '|' + p.level; if (b._k === k) return; b._k = k;
      $('pgPatL').textContent = p.line; b.querySelector('#pgPatS em').textContent = p.label; b.dataset.lv = p.level;
      b.setAttribute('aria-label', `Patient: ${p.line}. ${p.label}. Show the history`);
    }
    function toast(t) { const e = $('pgToast'); e.textContent = t; e.hidden = false; clearTimeout(e._h); e._h = setTimeout(() => { e.hidden = true; }, 1400); }
    // where it sits: over the heart's pane when the 12-lead shows beside or under it (desktop, tablets), else the whole screen
    function place() {
      const host = api.paneHost && api.paneHost();
      const want = host || document.body;
      if (el.parentNode !== want) want.appendChild(el);
      el.classList.toggle('inpane', !!host);
      sizeEgm();
    }
    function sizeEgm() {
      const H = el.classList.contains('inpane') ? el.parentNode.clientHeight : innerHeight;
      const h = Math.round(Math.min(240, Math.max(150, H * 0.27)));
      $('pgEgm').style.height = h + 'px';
      const r = devicePixelRatio || 1; cv.width = Math.round(cv.clientWidth * r); cv.height = Math.round(h * r);
    }
    function show() {
      const d = dev(); if (!d) return;
      if (!el) build();
      checkRev();
      const fresh = !st.session;
      if (!st.session) { st.session = { start: view(L() ? L().set : d.cfg), t: tDev }; st.tab = 'Summary'; }   // (a new session: the settings it began with, for the report; it opens at the Summary's top)
      st.open = true; el.hidden = false; st.sub = st.test ? st.sub : null; $('pgPat').hidden = !(api.patientStatus && api.patientStatus());
      if (fresh) st.scr = {};
      scrWatch(); place(); render(); scrBack();
      cancelAnimationFrame(raf); const tick = () => { if (!st.open) return; drawEgm(); raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick);
      if (api.onShow) api.onShow(true);
    }
    // minimize: the session stays (changes not yet programmed are kept; a running test stops)
    function hide() {
      if (!el) return;
      if (st.test && st.test.phase === 'run') stopTest();
      st.open = false; el.hidden = true; $('pgModal').hidden = true; cancelAnimationFrame(raf);
      if (api.onShow) api.onShow(false);
    }
    // the End session button (the tab bar's right, the author 2026-12-18): export the report (the session stays: the author,
    // 2026-12-19), or end
    function endAsk() {
      modal(`<h3>End session</h3><p class="now">Export the session report before ending?</p><div class="mcol"><button class="btn pri" type="button" data-ex>Export report</button><button class="btn" type="button" data-en>End session</button><button class="btn" type="button" data-x>Cancel</button></div>`,
        (box) => { box.querySelector('[data-ex]').onclick = () => { closeModal(); report(); }; box.querySelector('[data-en]').onclick = () => { closeModal(); endSession(); }; });
    }
    // end the session (the report is its own button): the session's state (new episodes seen, tests to do again next time)
    function endSession() {
      const n = Object.keys(st.pend).length;
      if (n) {
        modal(`<h3>End session</h3><p class="now">${n} ${n === 1 ? 'change is' : 'changes are'} not programmed and will be discarded.</p><div class="mrow"><button class="btn" type="button" data-x>Cancel</button><button class="btn pri" type="button" data-go>Discard and end</button></div>`,
          (box) => { box.querySelector('[data-go]').onclick = () => { closeModal(); st.discarded = n; st.pend = {}; endSession(); }; });
        return;
      }
      if (api.onEnd) { api.onEnd(results(st.discarded || 0)); st.discarded = 0; }   // (the Device clinic: the visit is graded on what was done and left programmed)
      for (const e of st.eps) e.seen = true; st.tests = {}; st.done = {}; st.progLog = []; st.progAt = null; st.since = null; st.session = null; st.sub = null; st.tab = 'Summary';
      hide();
    }
    // what the Device clinic grades: the tests done and measured, the settings left programmed, the rhythm since the last Program
    function results(discarded) {
      const d = dev(), Ld = L();
      return { done: { ...st.done }, tests: JSON.parse(JSON.stringify(st.tests)), set: JSON.parse(JSON.stringify((Ld && Ld.set) || (d && d.cfg) || {})),
        leads: Ld ? JSON.parse(JSON.stringify(Ld.leads)) : null, since: st.since ? { ...st.since } : null, progLog: st.progLog.slice(), discarded: discarded || 0,
        counters: Ld ? { ...Ld.counters } : null,
        eps: ['vhr', 'ahr', 'ms'].map((type) => ({ type, n: st.eps.filter((e) => e.type === type).length, feat: featured(type).map((e) => ({ viewed: !!e.viewed, rep: !!e.rep, has: !!e.strip && !!e.past })) })).filter((x) => x.n) };   // (graded: only the episodes stored before the visit, not today's own or a test's: the author, 2026-12-17)
    }
    // a new device (implanted again, a lead moved, the simulation restarted): everything starts over
    function checkRev() {
      const r = api.rev(); if (r === st.rev) return;
      st.rev = r; st.pend = {}; st.eps = []; st.clips = new Map(); st.icdSeen = new Set(); st.icdRep = new Set(); st.hv0 = null; st.icdPast = null;   // (the stored ICD episodes belong to the patient: the author 2026-12-19, icdAtp showed none after another visit)
      st.ahr = []; st.vhr = []; st.inAhr = st.inVhr = null; st.msOn = null; st.last = null;
      st.tests = {}; st.done = {}; st.progAt = null; st.since = null; st.progLog = []; st.test = null; st.tw = null; st.tws = []; st.histFrom = null; st.session = null; st.hist = { A: { p: new Array(18).fill(0), s: new Array(18).fill(0) }, V: { p: new Array(18).fill(0), s: new Array(18).fill(0) } }; st.lastEv = { A: null, V: null }; st.trend = null; st.seeded = false;
      if (st.sub && st.sub.k === 'test') st.sub = null;
      for (const k in buf) buf[k].fill(NaN); tDev = -1; tII = -1; marks = [];
    }
    // ----- the feed -----
    function feed(d) {
      checkRev();
      st.last = d;
      if (!st.seeded) { st.seeded = true; seedPast(); }
      for (let i = 0; i < d.A.length; i++) { const j = (d.t0 + i) % N; buf.A[j] = d.A[i]; buf.V[j] = d.V[i]; buf.L[j] = d.L ? d.L[i] : NaN; }
      if (d.A.length) tDev = d.t0 + d.A.length - 1;
      for (const m of d.m) { marks.push(m); episodes(m); histo(m); if (st.since && !st.test && m.t > st.progAt + 300 && m.code in st.since) st.since[m.code]++; }   // (since the last Program, outside tests: what the clinic grades)
      const cut = tDev - N; while (marks.length && marks[0].t < cut) marks.shift();
      for (const e of st.eps) if (!e.past && !e.strip && tDev >= e.t + 4000) e.strip = grab(e.t - 2000, 6000);
      if (d.icd) icdFeed(d.icd.episodes);
      if (st.test && st.test.phase === 'run') testStep(d);
      if (st.open && (st._r = (st._r || 0) + 1) % 30 === 0) { if (!st.sub && st.tab !== 'Parameters') render(); else header(); }   // (about twice a second)
    }
    // an LV test (the LV threshold test, the LV vector test): the top row shows the LV EGM in place of the atrial one, with
    // the LV pulses' markers (LVP) under it
    function lvView() { const T = st.test; return !!T && ((T.kind === 'thr' && T.cfg.ch === 'L') || T.kind === 'lvauto'); }
    // (an ICD's markers: TP, TD/FD, CE, CD, END, RX-END, under the RV EGM; detection, charge and shock amber)
    const ICDM = /^(TP|TD|FD|SVT|CE|CD|END|RX-END)$/, icdAmber = (c) => c !== 'TP' && ICDM.test(c);
    const markRow = (m, lv) => (m.code[0] === 'V' || ICDM.test(m.code)) && !(lv && m.lab === 'LVP') ? 'V' : 'A';
    // ICD episodes (claude/pacemaker round 55): the device's own list (drain().icd.episodes), each with EGM clips of 6 s
    // recorded as they pass: the detection, each therapy (an ATP sequence from 1.5 s before; a shock or an aborted charge 3 s
    // either side), keyed by the episode's start. A high ventricular rate episode that became an ICD episode is kept only as that
    function icdWins(ep) {
      const w = [{ label: ep.svt ? 'SVT: therapy withheld' : (ep.zone === 'VF' ? 'VF' : 'VT') + ' detected', a: ep.t0 - 4000, at: ep.t0 }];
      if (ep.svt && ep.td) w.push({ label: (ep.timeout ? 'Time-out: ' : '') + (ep.zone === 'VF' ? 'VF' : 'VT') + ' detected', a: ep.td - 4000, at: ep.td });
      for (const r of ep.rx) {
        if (r.k === 'atp') w.push({ label: `${r.type}${r.charging ? ' while charging' : ` · sequence ${r.seq}`}`, a: r.t - 1500, at: r.t });
        else if (r.delivered) w.push({ label: `Shock ${r.j} J`, a: r.at - 3000, at: r.at });
        else if (r.aborted) w.push({ label: 'Charge aborted', a: r.t + r.chargeMs - 3000, at: r.t + r.chargeMs });
      }
      return w;
    }
    function icdFeed(E) {
      for (const ep of E) {
        let C = st.clips.get(ep.t0); if (!C) st.clips.set(ep.t0, (C = []));
        icdWins(ep).forEach((w, i) => { if (!C[i] && tDev >= w.a + 6000) C[i] = { ...w, strip: w.a > tDev - N + 500 ? grab(w.a, 6000) : null }; });
      }
      st.eps = st.eps.filter((e) => !(e.type === 'vhr' && !e.past && E.some((ep) => e.t < (ep.end || tDev) + 1000 && (e.end || tDev) > ep.t0 - 15000)));   // (any overlap: detection comes up to ~10 s after the onset)
    }
    // the shock (HV) impedance: the coil's, about 40–75 Ω (a case may set set.hvImp)
    function hvNow() { const s = L() && L().set; if (s && s.hvImp) return s.hvImp; if (!st.hv0) st.hv0 = 40 + Math.round(rng(77 + (st.rev || 0) * 131)() * 35); return st.hv0; }
    function sample(t, v) { checkRev(); buf.II[t % N] = v; tII = t; }
    function grab(t0, n) { const o = { t0, lv: lvView(), noA: !(dev() && dev().leads.A), L: new Float32Array(n), A: new Float32Array(n), V: new Float32Array(n), II: new Float32Array(n), m: marks.filter((m) => m.t >= t0 && m.t < t0 + n) }; for (let i = 0; i < n; i++) { const j = (((t0 + i) % N) + N) % N; o.A[i] = buf.A[j]; o.L[i] = buf.L[j]; o.V[i] = buf.V[j]; o.II[i] = buf.II[j]; } return o; }
    // episodes, from the markers. High atrial rate: the mean of 5 atrial intervals faster than the AHR rate (170/min;
    // refractory senses included), recorded in any mode with an atrial lead; mode switch: the device's own (8 intervals faster
    // than its rate, 170/min, tracking modes only), so a short atrial run counts as AHR without a mode switch. High
    // ventricular rate: 8 ventricular intervals faster than the VHR rate (160/min). The rates: Parameters, Detection
    function episodes(m) {
      const run = (arr, n, t, lim, key, type) => {
        arr.push(t); if (arr.length > n + 1) arr.shift();
        if (arr.length < n + 1) return;
        const mean = (arr[n] - arr[0]) / n, rate = 60000 / mean;
        // (no new episode while a test runs: a device suspends detection under temporary programming; by the device's own
        // time, as the markers come in batches after the test has ended. One event, one episode (the author, 2026-12-17):
        // no AHR during a mode switch; the author, 2026-12-19: an event both AHR and VHR is a VHR episode only, so no AHR during a
        // VHR, and a VHR starting during an AHR episode replaces it)
        const busy = type === 'ahr' ? !!(st.msOn || st.inVhr) : !!st.msOn;
        if (type === 'vhr' && mean < lim && !st[key] && !busy && st.inAhr && !inTest(arr[0]) && !inTest(t) && !(st.test && st.test.phase === 'run')) { st.eps = st.eps.filter((e) => e !== st.inAhr); st.inAhr = null; st.ahr = []; }
        if (mean < lim && !st[key] && !busy && !inTest(arr[0]) && !inTest(t) && !(st.test && st.test.phase === 'run')) {
          // (a run starting within 20 s of the last one's end continues it: one episode for a rhythm that hovers at the rate)
          const p = st.eps.filter((e) => e.type === type && !e.past).pop();
          if (p && p.end && arr[0] - p.end < 20000) { p.end = undefined; p.below = 0; p.max = Math.max(p.max, rate); st[key] = p; }
          else { st[key] = { type, t: arr[0], max: rate }; st.eps.push(st[key]); }
        }
        else if (st[key] && mean < lim) { st[key].max = Math.max(st[key].max, rate); st[key].below = 0; }
        // (the episode ends after 8 beats in a row below the rate, from the first of them: a rhythm hovering around the rate,
        // e.g. AF, is one episode, not several; the author, 2026-12-18)
        else if (st[key] && mean > lim) { const e = st[key]; if (!e.below) e.endAt = t; e.below = (e.below || 0) + 1; if (e.below >= 8) { e.end = e.endAt; st[key] = null; } }
      };
      const set = (L() && L().set) || {};
      if (m.code === 'AS' || m.code === 'AR') run(st.ahr, 5, m.t, 60000 / (set.ahrRate || 170), 'inAhr', 'ahr');
      if (m.code === 'VS' || m.code === 'VR') run(st.vhr, 8, m.t, 60000 / (set.vhrRate || 160), 'inVhr', 'vhr');
      if (m.code === 'MS' && !inTest(m.t)) {
        // (the atrial run that led to the mode switch is the same event: kept as the mode switch only)
        if (st.inAhr) { st.eps = st.eps.filter((e) => e !== st.inAhr); st.inAhr = null; st.ahr = []; }
        if (st.inVhr && st.inVhr.t >= m.t - 10000) { st.eps = st.eps.filter((e) => e !== st.inVhr); st.inVhr = null; }
        st.msOn = { type: 'ms', t: m.t }; st.eps.push(st.msOn);
      }
      if (m.code === 'MS-end' && st.msOn) { st.msOn.end = m.t; st.msOn = null; }
    }
    const epLen = (e) => (e.past ? e.len : (e.end || tDev) - e.t);
    // the device's memory since the last visit (a Device clinic case: set.history.diag; src/clinic.js diagFor): the stored
    // episodes join today's, with their EGMs (recorded on the app's heart: src/clinic_episodes.json, tools/clinic_episodes.js)
    const diag = () => { const h = L() && L().set && L().set.history; return (h && h.diag) || null; };
    let EPI;
    function epiStrip(clip, type) {
      if (EPI === undefined) { try { EPI = JSON.parse(document.getElementById('clinic-episodes').textContent); } catch (e) { EPI = null; } }
      const L0 = EPI && EPI[clip.kind]; if (!L0 || !L0.length) return null;
      const e0 = L0[clip.i % L0.length], c = e0[type] || e0[type === 'ms' ? 'ms' : 'ahr']; if (!c) return null;   // (vhr: an NSVT or noise strip)
      const dec = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return Float32Array.from(new Int16Array(u.buffer), (x) => x / 1000); };
      const A = dec(c.A), II = c.II ? dec(c.II) : (() => { const q = dec(c.II4), o = new Float32Array(A.length); for (let i = 0; i < o.length; i++) { const x = i / 4, j = Math.min(q.length - 1, Math.floor(x)), k = Math.min(q.length - 1, j + 1); o[i] = q[j] + (q[k] - q[j]) * (x - j); } return o; })();
      return { t0: 0, noA: !(dev() && dev().leads.A), A, V: dec(c.V), II, m: c.m.map(([t, code, lab]) => (lab ? { t, code, lab } : { t, code })) };
    }
    // ---- the ICD episodes a clinic case's device stored since the last visit (claude/pacemaker round 61) ----
    // diag().icdEps: [{ ago (days), kind, i }] naming a recording in src/clinic_icd.json (tools/clinic_icd.js: real
    // episodes of src/device.js, with the EGM windows of the detection and every therapy). They are shown beside today's
    // own, oldest first, with t0 set far in the past so the two never collide.
    let ICDJ;
    function icdStored() {
      const D = diag(); if (!D || !D.icdEps) return [];
      if (st.icdPast && st.icdPastD === D) return st.icdPast;
      if (ICDJ === undefined) { try { ICDJ = JSON.parse(document.getElementById('clinic-icd').textContent); } catch (e) { ICDJ = null; } }
      const out = [];
      for (const e of D.icdEps) {
        const L0 = ICDJ && ICDJ[e.kind]; if (!L0 || !L0.length) continue;
        const rec = L0[e.i % L0.length], ep = JSON.parse(JSON.stringify(rec.ep));
        ep.past = true; ep.ago = e.ago; ep.t0 = -e.ago * 86400000 + out.length * 1000; ep.wins = rec.wins;   // (+1 s each: two on one day stay apart)
        out.push(ep);
      }
      out.sort((a, b) => a.t0 - b.t0);
      st.icdPast = out; st.icdPastD = D;
      return out;
    }
    // a stored episode's EGM windows, decoded on first view
    function icdPastClips(ep) {
      if (ep._clips) return ep._clips;
      const dec = (x) => { const b = atob(x), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return Float32Array.from(new Int16Array(u.buffer), (v) => v / 1000); };
      ep._clips = (ep.wins || []).map((w) => {
        const A = dec(w.A), q = dec(w.II4), II = new Float32Array(A.length);
        for (let i = 0; i < II.length; i++) { const x = i / 4, j = Math.min(q.length - 1, Math.floor(x)), k2 = Math.min(q.length - 1, j + 1); II[i] = q[j] + (q[k2] - q[j]) * (x - j); }
        return { label: w.label, at: w.at, strip: { t0: 0, noA: !(dev() && dev().leads.A), A, V: dec(w.V), II, m: w.m.map(([t, code, lab]) => (lab ? { t, code, lab } : { t, code })) } };
      });
      return ep._clips;
    }
    const icdAll = () => icdStored().concat((L() && L().icd && L().icd.episodes) || []);
    function seedPast() {
      const D = diag(); if (!D) return;
      for (const e of D.eps) st.eps.push({ type: e.type, past: true, ago: e.ago, len: e.len, max: e.max, t: -e.ago * 86400000, clip: e.clip, strip: null });
    }
    const recency = (e) => (e.past ? -e.ago * 86400000 : e.t);
    function featured(type) {
      const E = st.eps.filter((e) => e.type === type); if (!E.length) return [];
      const tag = new Map(), add = (e, t) => { if (!e) return; if (!tag.has(e)) tag.set(e, []); tag.get(e).push(t); };
      add(E.reduce((a, b) => (epLen(b) > epLen(a) ? b : a)), 'Longest');
      const wm = E.filter((e) => e.max); if (wm.length) add(wm.reduce((a, b) => (b.max > a.max ? b : a)), 'Fastest');
      add(E.reduce((a, b) => (recency(b) > recency(a) ? b : a)), 'Most recent');
      let k = 0; for (const [e, t] of tag) { e.feat = t; if (e.past && !e.strip && e.clip) e.strip = epiStrip({ kind: e.clip.kind, i: e.clip.i !== undefined ? e.clip.i : (e.clip.base || 0) + k }, type); k++; }
      return [...tag.keys()];
    }
    const agoTxt = (days) => { const dt = new Date(Date.now() - days * 86400000); return dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };   // (the date with its year; the author, 2026-12-18)
    // rate histograms (this simulation): each atrial event (paced, sensed, refractory) and each ventricular one (paced,
    // sensed), by the rate of its interval; bins of 10/min from below 40 to 200 and above
    // a test's temporary settings and the device time they ran (from the drained time when set, to 2.5 s after the drained
    // time when cleared: the markers arrive in batches, after the test may have ended on screen)
    function setTemp(cfg) {
      if (cfg && !st.tw) st.tw = { a: tDev };
      if (!cfg && st.tw) { st.tws = (st.tws || []).concat({ a: st.tw.a, b: tDev + 2500 }).slice(-20); st.tw = null; }
      api.temp(cfg);
    }
    const inTest = (t) => (st.tw && t >= st.tw.a) || (st.tws || []).some((w) => t >= w.a && t <= w.b);
    function histo(m) {
      const ch = /^A[SPR]$/.test(m.code) ? 'A' : /^V[SP]$/.test(m.code) ? 'V' : null; if (!ch) return;
      const p = st.lastEv[ch]; st.lastEv[ch] = m.t; if (p === null || m.t <= p) return;
      const r = 60000 / (m.t - p), i = Math.max(0, Math.min(17, Math.floor((r - 30) / 10)));
      if (st.histFrom == null) st.histFrom = m.t + 2000;   // (the device's first 2 s: its timers start mid-cycle, a stray short interval)
      if (m.t < st.histFrom || inTest(m.t)) return;   // (a test's temporary rates are not the patient's: kept out, as a device suspends its counters)
      st.hist[ch][/P$/.test(m.code) ? 'p' : 's'][i]++;   // (paced, or sensed: the patient's own rate)
    }
    // the rates now: the mean of the last 4 intervals of each chamber's events
    function rateNow(ch) {
      const re = ch === 'A' ? /^A[SPR]$/ : /^V[SP]$/, ts = [];
      for (let i = marks.length - 1; i >= 0 && ts.length < 5; i--) if (re.test(marks[i].code)) ts.push(marks[i].t);
      if (ts.length < 3 || tDev - ts[0] > 2500 || (ts[0] - ts[ts.length - 1]) / (ts.length - 1) > 2500) return null;
      return Math.round(60000 / ((ts[0] - ts[ts.length - 1]) / (ts.length - 1)));
    }
    // ----- the EGM panel: A EGM and A markers, V EGM and V markers, lead II; a sweep at 100 px/s (at most 16 s) -----
    const ROWS = [{ k: 'A', name: 'A EGM', mv: 2.5, col: '#5aa2ff', h: 0.22 }, { k: 'Am', h: 0.085 }, { k: 'V', name: 'RV EGM', mv: 8, col: '#ff6b6b', h: 0.22 }, { k: 'Vm', h: 0.085 }, { k: 'II', name: 'II', mv: 1.6, col: '#cfd8df', h: 0.39 }];
    const LVROW = { k: 'L', name: 'LV EGM', mv: 8, col: '#3fbf7f' };
    const MARKLAB = { 'MS-end': 'MS end', 'SW>DDD': '→DDD', 'SW>AAI': '→AAI' };
    function drawEgm() {
      const r = devicePixelRatio || 1;
      if (Math.abs(Math.round(cv.clientWidth * r) - cv.width) > 1) sizeEgm();   // (the panel moved or resized since)
      syncPause(); syncPat();
      const c = cv.getContext('2d'), W = cv.width, H = cv.height;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.scale(r, r);
      const w = W / r, h = H / r, pxs = Math.max(100, w / 16) / 1000, span = Math.floor(w / pxs), now = Math.min(tDev, tII >= 0 ? tII : tDev);
      const d = dev(); if (!d) return; const u = uses((L() && L().mode) || d.cfg.mode);
      const lv = lvView();
      // (a device with no atrial lead, a single chamber pacemaker or ICD: no atrial rows; the others share the height)
      const RW = !d.leads.A && !lv ? ROWS.filter((R) => R.k !== 'A' && R.k !== 'Am') : ROWS, hs = RW.reduce((a, R) => a + R.h, 0);
      let y = 0; const rows = {};
      for (const R of RW) { rows[R.k] = { y, h: R.h / hs * h }; y += R.h / hs * h; }
      c.strokeStyle = '#16222c'; c.lineWidth = 1;
      for (const k of ['Am', 'Vm']) { const R = rows[k]; if (!R) continue; c.beginPath(); c.moveTo(0, R.y + R.h + 0.5); c.lineTo(w, R.y + R.h + 0.5); c.stroke(); }
      if (now < 0) return;
      const x0 = now - (now % span);                                  // (the sweep: time x0 at the left edge; the newest sample at now)
      const xOf = (t) => ((t % span) + span) % span * pxs;
      const gap = 24 / pxs, mono = st.mono || (st.mono = getComputedStyle(el).getPropertyValue('--mono') || 'monospace');
      const tag = (x, yy, txt, col, right) => { c.font = '600 10.5px ' + mono; const tw = c.measureText(txt).width; const xx = right ? x - tw - 8 : x; c.fillStyle = '#0d161e'; c.fillRect(xx, yy, tw + 8, 15); c.fillStyle = col; c.fillText(txt, xx + 4, yy + 11); };
      for (const R0 of RW) {
        if (!R0.name) continue;
        const R = lv && R0.k === 'A' ? LVROW : R0;
        const B = rows[R0.k], mid = B.y + B.h / 2, k = (B.h / 2 - 2) / R.mv, show = R.k !== 'A' || !!d.leads.A;   // (every channel the device has, whichever the mode or test uses)
        if (show) {
          const cl = (v) => Math.max(B.y + 1, Math.min(B.y + B.h - 1, mid - v * k));
          c.strokeStyle = R.col; c.lineWidth = 1.3; c.beginPath();
          const src = buf[R.k], per = Math.max(1, Math.round(1 / pxs)); let up = true;
          for (let px = 0; px < w; px++) {
            // each pixel column shows the newest time it can: this sweep left of now, the previous sweep right of the gap
            let t = x0 + px / pxs;
            if (t > now) { if (t <= now + gap) { up = true; continue; } t -= span; }
            let lo = Infinity, hi = -Infinity;
            for (let q = 0; q < per; q++) { const v = src[((Math.floor(t + q) % N) + N) % N]; if (v === v) { if (v < lo) lo = v; if (v > hi) hi = v; } }
            if (lo === Infinity) { up = true; continue; }
            if (up) { c.moveTo(px, cl(hi)); up = false; } else c.lineTo(px, cl(hi));
            c.lineTo(px, cl(lo));
          }
          c.stroke();
        }
        tag(2, B.y + 2, R.name + (show ? '' : '  off'), '#7d8c99');
      }
      // markers under their EGM: a short line, the label below (refractory senses grey; mode switch and AAI-DDD switches amber)
      c.textAlign = 'center'; c.font = '600 9.5px ' + mono; st.ax = -1e9; st.ay = 0;
      for (const m of marks) {
        if (m.t > now || m.t <= now + gap - span) continue;
        if (lv && m.code[0] !== 'V' && !/^(MS|SW)/.test(m.code)) continue;   // (an LV test: the top row is the LV's, no atrial markers)
        const ch = markRow(m, lv) + 'm', B = rows[ch], x = xOf(m.t), sw = /^(MS|SW)/.test(m.code);
        if (!B) continue;
        c.fillStyle = c.strokeStyle = /R$/.test(m.code) && !sw ? '#7d8c99' : sw || icdAmber(m.code) ? '#f0b429' : m.lab === 'LVP' ? '#7fdcaa' : ch === 'Am' ? '#8ec0ff' : '#ff9a9a';
        c.beginPath(); c.moveTo(x + 0.5, B.y); c.lineTo(x + 0.5, B.y + 5); c.stroke();
        if (icdAmber(m.code)) { c.textAlign = 'left'; const tx = m.code + (m.lab ? ' ' + m.lab : ''); st.ay = x + 3 < st.ax && x > st.ax - 200 ? st.ay + 1 : 0; st.ax = x + 7 + c.measureText(tx).width; c.fillText(tx, x + 3, rows.V.y + 11 + st.ay * 11); c.textAlign = 'center'; }
        else c.fillText(m.lab || MARKLAB[m.code] || m.code, x, B.y + B.h - 1);
        const T = st.test;   // (a threshold test: each tested pulse's output beside its marker)
        if (T && T.pv && T.pv.has(m.t)) { c.textAlign = 'left'; c.fillStyle = '#e3eaf0'; c.fillText(T.pv.get(m.t).toFixed(2), x + 9, B.y + B.h - 1); c.textAlign = 'center'; }
      }
      c.textAlign = 'left';
      // the rates now, top right
      const ra = d.leads.A && u.A ? rateNow('A') : null, rv = rateNow('V');
      tag(w - 4, 3, `${ra !== null ? 'A ' + ra + '  ' : ''}RV ${rv !== null ? rv : '--'} /min`, '#e3eaf0', true);
    }
    // ----- screens -----
    function cur(k) { const v = view((L() && L().set) || dev().cfg); return k in st.pend ? st.pend[k] : v[k]; }
    function chambers(d) { const u = uses(view((L() && L().set) || d.cfg).mode); return Object.keys(d.leads).filter((ch) => ch === 'A' ? true : u.V || true); }
    const batt = () => (L() && L().set && L().set.battery) || { years: 10.5, volts: 3.08 };   // (a clinic case sets its own)
    const yrsTxt = (y, long) => (y < 2 ? `${Math.round(y * 12)} ${long ? 'months' : 'mo'}` : `${y} ${long ? 'years' : 'y'}`);   // (under 2 years: in months)
    const battTxt = () => (batt().eri ? 'ERI' : yrsTxt(batt().years));
    const lastLbl = () => { const h = L() && L().set && L().set.history; return (h && h.label) || 'last visit'; };   // (a first check: 'at implant')
    function measured(ch) {
      const T = st.tests[ch] || {}, trend = getTrend();
      return {
        sense: T.sense ? T.sense.v : null, thr: T.thr ? T.thr.v : null, thrPw: T.thr ? T.thr.pw : 0.4, thrPol: T.thr ? T.thr.pol : null, imp: T.imp ? T.imp.v : null,
        lastSense: trend.sense[ch][trend.iLast], lastThr: trend.thr[ch][trend.iLast], lastImp: trend.imp[ch][trend.iLast],
      };
    }
    // (the author, 2026-12-19: Summary, Diagnostics and each Parameters page come back where they were left; a new
    // interrogation opens them at the top. st.scr: the scroll position of each, kept as the list is scrolled)
    const scrKey = () => (st.sub ? null : st.tab + (st.tab === 'Parameters' ? ':' + (st.ptab || '') : ''));
    function scrBack() { const b = $('pgBody'), k = scrKey(), y = (k && st.scr && st.scr[k]) || 0; b.scrollTop = y; requestAnimationFrame(() => { b.scrollTop = y; }); }
    function scrWatch() { const b = $('pgBody'); if (b._scr) return; b._scr = true; b.addEventListener('scroll', () => { const k = scrKey(); if (k && st.open && !el.hidden) (st.scr = st.scr || {})[k] = b.scrollTop; }, { passive: true }); }
    function render() {
      if (!el || !st.open) return;
      const d = dev(); if (!d) { st.session = null; hide(); return; }
      const V = view((L() && L().set) || d.cfg), u = uses(V.mode);
      header();
      $('pgTabs').innerHTML = ['Summary', 'Diagnostics', 'Parameters'].map((x) => `<button type="button" class="${x === st.tab && !(st.sub && st.sub.k === 'test') ? 'on' : ''}">${x}</button>`).join('') + '<button type="button" class="endb" id="pgEndB">End session</button>';
      $('pgEndB').onclick = endAsk;
      $('pgTabs').querySelectorAll('button:not(.endb)').forEach((b) => { b.onclick = () => { if (st.test && st.test.phase === 'run') stopTest(); st.tab = b.textContent; st.sub = null; render(); scrBack(); }; });
      const B = $('pgIn');
      if (st.sub) subRender(B, d);
      else if (st.tab === 'Summary') summary(B, d, V, u);
      else if (st.tab === 'Diagnostics') diagnostics(B, d, u);
      else parameters(B, d);
      const n = pendCount(d); $('pgBar').hidden = !n || !!st.sub; $('pgCount').textContent = `${n} ${n === 1 ? 'change' : 'changes'} waiting`;
      // (the author, 2026-12-16: a test screen, and each of its phases, opens at the top)
      const vk = st.sub && st.sub.k === 'test' && st.test ? `test:${st.test.kind}:${st.test.phase}` : null;
      if (vk && vk !== st.viewKey) { $('pgBody').scrollTop = 0; requestAnimationFrame(() => { $('pgBody').scrollTop = 0; }); }
      st.viewKey = vk;
      { const k = scrKey(); if (k && k !== st.scrLast) scrBack(); st.scrLast = k; }   // (back on a tab from anywhere: where it was left)
    }
    function header() {
      const d = dev(); if (!d || !el) return;
      const V = view((L() && L().set) || d.cfg), u = uses(V.mode), Ld = L();
      document.getElementById('pgName').textContent = d.cfg.icd || el.querySelector('.phd').hidden ? d.name : d.name + ' pacemaker';   // (in the clinic's bar the short name: there is little room; a defibrillator is not called a pacemaker)
      // (an ICD with therapies off or monitor only: a badge on every screen)
      // (the author, 2026-12-19: set zone by zone, no master switch: off when every zone is off, monitor when none treats)
      const IP = d.cfg.icd ? icdProg(d) : null, zm = IP ? IP.zones.map((z) => (IP.tachy !== 'on' ? IP.tachy : z.mode)) : [];
      const ti = !IP || zm.includes('on') ? 'on' : zm.every((m) => m === 'off') ? 'off' : 'monitor', vfOff = IP && ti === 'on' && zm[zm.length - 1] !== 'on', bg = $('pgBadge');
      bg.hidden = ti === 'on' && !vfOff; bg.className = 'tz-badge ' + (vfOff ? 'off' : ti); bg.textContent = vfOff ? 'VF therapy off' : ti === 'off' ? 'Tachy therapies off' : 'Monitor only';
      const sub = u.adm && Ld && Ld.adm ? ` · in ${Ld.adm.sub}` : '';
      document.getElementById('pgSub').textContent = `${V.mode}${sub} · ${V.lowerRate}${u.track ? '/' + V.upperTrackRate : ''} /min${Ld && Ld.switched ? ' · mode switched' : ''}${st.test && st.test.phase === 'run' ? ' · test running' : ''}`;
    }
    // ----- the ICD's Summary (claude/pacemaker round 55; docs/PACEMAKER_PLAN.md "ICD programmer"): the tachy episodes first
    // (each zone's count, treated and monitored; lines with none hidden), the therapies (ATP and shocks given and
    // successful, lifetime shocks), then the leads with the shock impedance, then the battery with the last charge time
    function icdStats(d) {
      const E = icdAll(), rx = E.flatMap((e) => e.rx), h = (L() && L().set && L().set.history) || {};
      const atp = rx.filter((r) => r.k === 'atp'), sh = rx.filter((r) => r.k === 'shock' && r.delivered), ch = rx.filter((r) => r.k === 'shock' && r.chargeMs).pop();
      // (no charge today: the last capacitor reform, a full-energy charge the device makes every few months)
      const charge = ch ? { s: ch.chargeMs / 1000, j: ch.j, lbl: 'today' } : h.charge ? { s: h.charge.s, j: h.charge.j || 40, lbl: h.charge.lbl || 'capacitor reform' } : { s: (window.ECGDevice.ICD.chargeBase + window.ECGDevice.ICD.chargePerJ * 40) / 1000 + 0.1, j: 40, lbl: 'capacitor reform' };
      return { E, atp: atp.length, atpOk: atp.filter((r) => r.success).length, sh: sh.length, shOk: sh.filter((r) => r.success).length, life: (h.shocks || 0) + sh.length, charge };
    }
    const hvLast = () => { const h = L() && L().set && L().set.history; return (h && h.hv) || hvNow() + Math.round((rng(91 + (st.rev || 0))() - 0.5) * 8); };
    const zoneIdx = (d, id) => Math.max(0, icdProg(d).zones.findIndex((z) => z.id === id));
    const epTreated = (e) => e.rx.some((r) => r.k === 'atp' || r.delivered);
    // (the author, 2026-12-19: two lists. "Therapies delivered", by zone: the episodes with ATP or a shock given. "Monitored":
    // everything else the device stored, by what happened: therapy withheld for SVT, a charge aborted with nothing
    // delivered, a monitor-only zone, a tachycardia that ended before therapy, one still being detected, and the VHR counts)
    const ICDCAT = [['svt', 'SVT: therapy withheld'], ['abort', 'Charge aborted, no therapy'], ['mon', 'Monitor zone'], ['ended', 'Ended before therapy'], ['now', 'In progress']];
    const icdCat = (e) => (epTreated(e) ? 'rx' : e.svt || e.result === 'withheld' ? 'svt' : e.rx.some((r) => r.aborted) ? 'abort' : e.result === 'monitored' ? 'mon' : !e.result ? 'now' : 'ended');
    function icdEpsHtml(d, X) {
      const zs = icdProg(d).zones.slice().reverse(), vhr = st.eps.filter((e) => e.type === 'vhr');
      const rows = zs.map((z) => {
        const E = X.E.filter((e) => e.zone === z.id && icdCat(e) === 'rx'); if (!E.length) return '';
        const atp = E.filter((e) => !e.rx.some((r) => r.delivered)).length, sh = E.length - atp;
        const sub = [atp ? `${atp} by ATP` : '', sh ? `${sh} with a shock` : ''].filter(Boolean).join(' · ');
        return `<tr class="tap one" data-iz="${z.id}"><td><i class="tz-dot" style="background:${ZHEX[zoneIdx(d, z.id)]}"></i>${z.id === 'VF' ? 'VF' : z.id}<span class="lng">${sub}</span></td><td class="v">${E.length}</td></tr>`;
      }).join('');
      const mons = ICDCAT.map(([k, n]) => {
        const E = X.E.filter((e) => icdCat(e) === k); if (!E.length) return '';
        const zz = [...new Set(E.map((e) => e.zone))].join(', ');
        return `<tr class="tap one" data-ic="${k}"><td>${n}<span class="lng">${zz}</span></td><td class="v">${E.length}</td></tr>`;
      }).join('') + (vhr.length ? `<tr class="tap one" data-ep="vhr"><td>High ventricular rate (VHR)<span class="lng">counted, below the zones</span></td><td class="v">${vhr.length}</td></tr>` : '')
        // (the author, 2026-12-19: an ICD with an atrial lead stores the atrial episodes too, as a pacemaker does)
        + (d.leads.A ? [['ahr', 'High atrial rate (AHR)'], ['ms', 'Mode switch']].map(([k, n]) => { const E = st.eps.filter((e) => e.type === k); if (!E.length) return ''; const nn = E.filter((e) => !e.seen).length, lg = k !== 'ms' ? Math.max(...E.map(epLen)) : 0;
          return `<tr class="tap one" data-ep="${k}"><td>${n}${nn ? `<span class="new">${nn} new</span>` : ''}${lg ? `<span class="lng">Longest ${dur(lg)}</span>` : ''}</td><td class="v">${E.length}</td></tr>`; }).join('') : '');
      return `<div class="sect">Therapies delivered</div>
        ${rows ? `<table><tbody>${rows}</tbody></table>` : '<p class="sim">No therapy delivered</p>'}
        <div class="sect">Monitored</div>
        ${mons ? `<table><tbody>${mons}</tbody></table>` : '<p class="sim">No episodes</p>'}
        ${rows || mons ? '<p class="note">Tap a row to see its episodes and EGMs.</p>' : ''}
`;
    }
    function summary(B, d, V, u) {
      const D = diag(), Ld = L(), up = u.track ? V.upperTrackRate : u.rr ? V.upperSensorRate : null, burden = D ? D.burden : Ld ? Ld.burden * 100 : 0, chs = Object.keys(d.leads);
      const cell = (ch, k) => {
        const m = measured(ch);
        if (k === 'sense' && ch === 'L') return '–<br><small>paces only</small>';
        if (k === 'sense') { const v = m.sense !== null ? m.sense : m.lastSense; return `${ch === 'A' ? 'P' : 'R'} ${v.toFixed(1)} mV${m.sense === null ? `<br><small>${lastLbl()}</small>` : '<br><small>today</small>'}`; }
        if (k === 'imp') { const v = m.imp !== null ? m.imp : m.lastImp; return `${Math.round(v)} Ω${m.imp === null ? `<br><small>${lastLbl()}</small>` : '<br><small>today</small>'}`; }
        const v = m.thr !== null ? m.thr : m.lastThr; if (v == null) return '--'; return `${v.toFixed(2)} V<br><small>${(m.thr !== null ? m.thrPw : 0.4).toFixed(1)} ms${m.thr !== null && m.thrPol ? ' · ' + esc(m.thrPol) : ''}<br>${m.thr === null ? lastLbl() : 'today'}</small>`;
      };
      const c = Ld ? Ld.counters : { AS: 0, AP: 0, VS: 0, VP: 0 }, pc = (x, n) => n ? Math.round(x / n * 100) : 0;
      const types = [['vhr', 'High ventricular rate (VHR)'], ['ahr', 'High atrial rate (AHR)'], ['ms', 'Mode switch']].filter(([k]) => k === 'vhr' || d.leads.A);
      const icd = !!d.cfg.icd, X = icd ? icdStats(d) : null;
      const topH = `<div class="sum2"><span>Battery</span><b${batt().eri ? ' class="warn"' : ''}>${battTxt()}${icd ? ` <em>charge ${X.charge.s.toFixed(1)} s</em>` : ''}</b><span>Mode</span><b>${esc(V.mode)}</b>
          <span>Rates</span><b>${V.lowerRate}${up ? '/' + up : ''} <em>/min</em></b>${d.leads.A ? `<span>AF burden</span><b${D && burden >= 0.05 ? ' class="warn"' : ''}>${burden < 0.05 ? '0' : burden.toFixed(1)}% <em>${D ? 'since last visit' : 'mode switch'}</em></b>` : '<span></span><span></span>'}</div>`;
      const hvM = st.tests.V && st.tests.V.hv;
      // (the shock coil's impedance, under the pacing impedances (the author, 2026-12-18), in the RV column: the coil is on the RV lead)
      const hvRow = icd ? `<tr class="tap" id="pgHv"><td>Shock impedance</td>${chs.map((ch) => (ch === 'V' ? `<td class="v">${hvM ? hvM.v : hvLast()} Ω<br><small>${hvM ? 'today' : lastLbl()}</small></td>` : '<td class="v"></td>')).join('')}</tr>` : '';
      const leadsH = `<table class="ltab"><colgroup><col style="width:${chs.length > 1 ? 32 : 50}%">${chs.map(() => '<col>').join('')}</colgroup><thead><tr><th>Leads</th>${chs.map((ch) => `<th class="v">${CHN[ch]}</th>`).join('')}</tr></thead><tbody>
          <tr class="tap" id="pgPaced"><td>Pacing</td>${chs.map((ch) => `<td class="v">${D ? `${Math.round(D.pct[ch] != null ? D.pct[ch] : D.pct.V)}%<br><small>since last visit</small>` : `${ch === 'A' ? pc(c.AP, c.AP + c.AS) : pc(c.VP, c.VP + c.VS)}%`}</td>`).join('')}</tr>
          ${[['sense', 'Sensing'], ['imp', 'Impedance'], ['thr', 'Threshold']].map(([k, n]) => `<tr class="tap" data-t="${k}"><td>${n}</td>${chs.map((ch) => `<td class="v" data-ch="${ch}">${cell(ch, k)}</td>`).join('')}</tr>${k === 'imp' ? hvRow : ''}`).join('')}
          ${d.leads.L ? `<tr class="tap" id="pgVec"><td>LV vectors</td><td class="v" colspan="${chs.length}">${st.tests.L && st.tests.L.vec ? `${st.tests.L.vec.filter((v) => v.thr !== null).length} of 8 capture${st.tests.L.best ? ` · best ${esc(st.tests.L.best)}` : ''}<br><small>today</small>` : 'Automatic test<br><small>threshold, phrenic, QRS</small>'}</td></tr>
          <tr class="tap" id="pgVVrow"><td>LV–RV timing</td><td class="v" colspan="${chs.length}">${esc(vvLbl(c2vv(cur('vvDelay'))))}<br><small>${esc(vvHint(c2vv(cur('vvDelay'))))} · QRS sweep</small></td></tr>` : ''}
        </tbody></table><p class="tapnote">Tap a value to begin testing</p>`;
      const epsH = icd ? icdEpsHtml(d, X) : `<div class="sect">Episodes</div>
        <table><tbody>${types.map(([k, n]) => {
          const E = st.eps.filter((e) => e.type === k), nn = E.filter((e) => !e.seen).length, lg = E.length && k !== 'ms' ? Math.max(...E.map(epLen)) : 0;
          return `<tr class="${E.length ? 'tap' : ''}" data-ep="${k}"><td>${n}${nn ? `<span class="new">${nn} new</span>` : ''}${lg ? `<span class="lng">Longest ${dur(lg)}</span>` : ''}</td><td class="v">${E.length}</td></tr>`;
        }).join('')}</tbody></table>
        <p class="note">Tap an episode type to see its episodes.</p>`;
      B.innerHTML = icd ? topH + epsH + '<div class="sect"></div>' + leadsH : topH + leadsH + epsH;
      B.querySelectorAll('tr.tap[data-t]').forEach((r) => { r.onclick = (e) => { const td = e.target.closest('td[data-ch]'); openTest(r.dataset.t, td ? td.dataset.ch : (d.leads.V ? 'V' : chs[0])); }; });
      B.querySelectorAll('tr.tap[data-ep]').forEach((r) => { r.onclick = () => { st.sub = { k: 'eps', type: r.dataset.ep, open: -1 }; render(); $('pgBody').scrollTop = 0; }; });
      $('pgPaced').onclick = () => { st.tab = 'Diagnostics'; render(); scrBack(); };
      if ($('pgVec')) $('pgVec').onclick = () => openTest('lvauto', 'L');
      if ($('pgHv')) $('pgHv').onclick = () => openTest('hv', 'V');
      B.querySelectorAll('[data-iz]').forEach((r) => { r.onclick = () => { st.sub = { k: 'icdeps', zone: r.dataset.iz, open: null }; render(); $('pgBody').scrollTop = 0; }; });
      B.querySelectorAll('[data-ic]').forEach((r) => { r.onclick = () => { st.sub = { k: 'icdeps', cat: r.dataset.ic, open: null }; render(); $('pgBody').scrollTop = 0; }; });
      if ($('pgVVrow')) $('pgVVrow').onclick = () => { openTest('lvauto', 'L'); st.test.vv = { name: String(cur('lvPacePolarity') || 'D1–M2').replace('-', '–'), solo: true }; st.test.phase = 'run'; startTest(); };
    }
    // ----- diagnostics: pacing, rate histograms, trends -----
    // the trends from implant to the last visit, on a real time axis (the author, 2026-12-16): a clinic case gives the
    // months since implant and the days since the last visit (set.history.months, .diag.days); the points are weekly up to
    // 6 months, monthly up to 2 years, then every 3 months. Battery impedance follows the battery's voltage (it climbs
    // steeply as the cell depletes: ~150 Ω new, ~700 Ω at 2.8 V, ~1.8 kΩ at ERI).
    // the LV lead's pacing impedance: the lead's own plus the programmed vector's (D1–M2 the reference)
    function impOf(ch, Ld) {
      if (ch !== 'L') return Ld.impedance;
      const s = (L() && L().set) || (dev() && dev().cfg) || {}, V = window.ECGDevice && window.ECGDevice.LV_VECTORS, x = V && V[s.lvPacePolarity || 'D1-M2'];
      return Ld.impedance + (x ? x[2] : 0);
    }
    const bimpAt = (v) => Math.round(100 * Math.exp((3.2 - v) * 5));
    function getTrend() {
      if (st.trend) return st.trend;
      const lv = (L() && L().leads) || { atrium: { threshold: 0.75, impedance: 550 }, ventricle: { threshold: 0.75, impedance: 650 } }, R = rng(1000 + (st.rev || 0) * 7919);
      const hist = (L() && L().set && L().set.history) || null;   // (a Device clinic case: the values at the last visit)
      const mo = hist && hist.months ? hist.months : 13, days = hist && hist.diag ? hist.diag.days : 365;
      // (round 33: the device measures battery, lead impedance and sensing every day, so those run to yesterday; the
      // capture thresholds are the ones measured at the visits, implant to the last visit)
      const tl = Math.max(0, mo - days / 30.44), dt = mo <= 6 ? 0.25 : mo <= 24 ? 1 : 3, tEnd = Math.max(tl, mo - 1 / 30.44);
      const tt = []; for (let x = 0; x < tl - 1e-6; x += dt) tt.push(Math.round(x * 100) / 100); tt.push(Math.round(tl * 100) / 100);
      const iLast = tt.length - 1;
      for (let x = tl + Math.min(dt, (tEnd - tl) / 3); x < tEnd - 1e-6; x += Math.min(dt, (tEnd - tl) / 3)) tt.push(Math.round(x * 100) / 100);
      if (tEnd > tl + 1e-6) tt.push(Math.round(tEnd * 100) / 100);
      const T = { mo, tt, iLast, batt: [], bimp: [], imp: { A: [], V: [], L: [] }, thr: { A: [], V: [], L: [] }, sense: { A: [], V: [], L: [] } };
      const ampNow = { A: (L() && L().amp.A) || 2.5, V: (L() && L().amp.V) || 11, L: 0 };
      // (a case's falling P wave: hist.amp = { A: now, A0: at implant }; undersensed waves give the device no amplitude)
      const fall = { A: 1, V: 1, L: 1 }; if (hist && hist.amp) for (const ch of ['A', 'V']) if (hist.amp[ch]) { ampNow[ch] = hist.amp[ch]; fall[ch] = (hist.amp[ch + '0'] || hist.amp[ch]) / hist.amp[ch]; }
      const fallAt = (ch, x) => 1 + (fall[ch] - 1) * (1 - x / mo);
      const bLast = hist && hist.batt != null ? hist.batt : 3.2 - 0.012 * tl / 12, b0 = Math.max(3.18, bLast + 0.02), bNow = batt().volts;
      tt.forEach((x, i) => {
        // the battery: a slow fall to the last visit's voltage (a little faster near the end), then on to today's
        let v;
        if (i <= iLast) { const f = tl ? x / tl : 1; v = i === iLast ? bLast : b0 - (b0 - bLast) * (0.7 * f + 0.3 * f * f) + (i ? 0.004 * (R() - 0.5) : 0); }
        else v = bLast + (bNow - bLast) * (x - tl) / Math.max(1e-6, mo - tl) + 0.003 * (R() - 0.5);
        v = Math.round(v * 1000) / 1000;
        T.batt.push(v); T.bimp.push(Math.round(bimpAt(v) * (0.97 + 0.06 * R())));
        for (const ch of ['A', 'V', 'L']) {
          if (!lv[LEADKEY[ch]]) continue;
          const now = ch === 'L' ? { ...lv.lv, impedance: impOf(ch, lv.lv) } : lv[LEADKEY[ch]], lead = { ...now };
          if (hist && hist.thr && hist.thr[ch] != null) lead.threshold = hist.thr[ch];
          if (hist && hist.imp && hist.imp[ch] != null) lead.impedance = hist.imp[ch];
          if (i > iLast) {   // (after the last visit: impedance drifts to today's; sensing around today's)
            const f = (x - tl) / Math.max(1e-6, mo - tl);
            T.imp[ch].push(now.ringFx && f > 0.62 ? Math.round((now.ringFx.imp || 3000) * (0.9 + 0.2 * R())) : Math.round(lead.impedance + (now.impedance - lead.impedance) * f + (R() - 0.5) * 30));   // (a fracture: a sudden jump)
            T.sense[ch].push(ampNow[ch] * fallAt(ch, x) * (0.9 + 0.2 * R())); continue;
          }
          if (i === iLast) { T.imp[ch].push(lead.impedance); T.thr[ch].push(lead.threshold); T.sense[ch].push(ampNow[ch] * fallAt(ch, x) * (0.95 + 0.1 * R())); continue; }
          // impedance: higher at implant, settling within weeks; threshold: lower at implant, an early rise peaking about
          // 4 weeks after (lead maturation), then chronic
          T.imp[ch].push(Math.round(lead.impedance * (1 + 0.35 * Math.exp(-x * 1.6)) + (R() - 0.5) * 30));
          const bump = (ch === 'A' ? 0.4 : ch === 'L' ? 0.8 : 0.6) * Math.exp(-Math.pow((x - 1) / 0.6, 2));
          T.thr[ch].push(Math.max(0.25, Math.round((lead.threshold * (x === 0 ? 0.7 : 1) + (x === 0 ? 0 : bump) + (R() - 0.5) * 0.15) * 20) / 20));
          T.sense[ch].push(ampNow[ch] * fallAt(ch, x) * (x === 0 ? 0.8 : 0.9 + 0.2 * R()));
        }
      });
      if (L() && L().leads) st.trend = T;   // (not cached before the device's lead data arrive)
      return T;
    }
    function trendSvg(series, unit, dec, opt = {}) {
      // one axis; months on x (implant … today); a direct label at each line's end; today's tests as filled dots
      const W = Math.max(260, Math.round(($('pgIn').clientWidth || 360) - 26)), H = 96, pl = 40, pr = 60, pt = 8, pb = 16, all = series.flatMap((s) => s.v.concat(s.today !== undefined && s.today !== null ? [s.today] : []));
      let lo = Math.min(...all), hi = Math.max(...all); if (opt.zero) lo = 0; if (hi - lo < (opt.span || 1e-6)) { const m = (hi + lo) / 2, h = (opt.span || 2) / 2; hi = m + h; lo = opt.zero ? 0 : m - h; } const padv = (hi - lo) * 0.12; lo -= opt.zero ? 0 : padv; hi += padv;
      const TR = getTrend(), X = (i) => pl + (W - pl - pr) * (i >= TR.tt.length ? TR.mo : TR.tt[i]) / TR.mo, XT = () => pl + (W - pl - pr), Y = (v) => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo));
      const mlab = (m) => { const d = new Date(); d.setMonth(d.getMonth() - Math.round(m)); return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }); };
      let g = `<line x1="${pl}" y1="${H - pb}" x2="${W - pr}" y2="${H - pb}" stroke="#24323f"/><text x="${pl - 4}" y="${Y(hi - padv) + 4}" text-anchor="end">${fmtN(hi - padv, dec)}</text><text x="${pl - 4}" y="${Y(lo + (opt.zero ? 0 : padv)) + 4}" text-anchor="end">${fmtN(lo + (opt.zero ? 0 : padv), dec)}</text><text x="${pl}" y="${H - 3}">${mlab(TR.mo)}</text><text x="${W - pr}" y="${H - 3}" text-anchor="end">Today</text>`;
      const ys = [];
      for (const s of series) {
        const pts = s.v.map((v, i) => [X(i), Y(v)]);
        if (pts.length === 1) g += `<circle cx="${pts[0][0].toFixed(1)}" cy="${pts[0][1].toFixed(1)}" r="3" fill="${s.col}"/>`;
        g += `<polyline points="${pts.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${s.col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
        s.v.forEach((v, i) => { g += `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="6" fill="transparent"><title>${i === 0 ? 'Implant' : i === TR.iLast && TR.iLast ? 'Last visit' : mlab(TR.mo - TR.tt[i])}: ${fmtN(v, dec)} ${unit}</title></circle>`; });
        const endV = s.today !== undefined && s.today !== null ? s.today : s.v[s.v.length - 1];
        if (s.today !== undefined && s.today !== null) g += `<circle cx="${XT().toFixed(1)}" cy="${Y(s.today).toFixed(1)}" r="4" fill="${s.col}" stroke="#121d27" stroke-width="2"><title>Today: ${fmtN(s.today, dec)} ${unit}</title></circle>`;
        let yy = Y(endV) + 4; for (const p of ys) if (Math.abs(p - yy) < 12) yy = p + (yy >= p ? 12 : -12); ys.push(yy);
        g += `<text class="lab" x="${W - pr + 6}" y="${yy.toFixed(1)}" style="fill:#e3eaf0">${s.name ? s.name + ' ' : ''}${fmtN(endV, dec)}</text>`;
      }
      return `<svg class="trend" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(opt.label || '')}">${g}</svg>`;
    }
    const fmtN = (v, dec) => dec ? v.toFixed(dec) : String(Math.round(v));
    // (the author, 2026-12-16: paced and sensed apart, stacked: a paced peak at the lower rate and few sensed beats above it
    // suggest rate response is needed)
    function histSvg(h, col, label) {
      const tot = h.p.map((v, i) => v + h.s[i]), mx = Math.max(1, ...tot), n = tot.reduce((a, b) => a + b, 0), np = h.p.reduce((a, b) => a + b, 0);
      if (!n) return `<p class="sim">No ${label.toLowerCase()} events yet.</p>`;
      const bin = (i) => (i === 0 ? '<40' : i === 17 ? '≥200' : (30 + i * 10) + '–' + (39 + i * 10));
      return `<div class="hist" role="img" aria-label="${label} rate histogram, paced and sensed">${tot.map((v, i) => `<i style="height:${(v / mx * 100).toFixed(1)}%" title="${bin(i)}/min: paced ${Math.round(h.p[i] / n * 100)}%, sensed ${Math.round(h.s[i] / n * 100)}%"><b style="flex:${h.s[i]};background:${col};opacity:.45"></b><b style="flex:${h.p[i]};background:${col}"></b></i>`).join('')}</div><div class="hlab"><span>&lt;40</span><span>80</span><span>120</span><span>160</span><span>200+ /min</span></div>
        <div class="hleg"><span><b style="background:${col}"></b>Paced ${Math.round(np / n * 100)}%</span><span><b style="background:${col};opacity:.45"></b>Sensed ${Math.round((n - np) / n * 100)}%</span></div>`;
    }
    function diagnostics(B, d, u) {
      const Ld = L(), c = Ld ? Ld.counters : { AS: 0, AP: 0, VS: 0, VP: 0 }, pc = (x, n) => n ? Math.round(x / n * 1000) / 10 : 0, T = getTrend(), chs = Object.keys(d.leads);
      const bars = chs.map((ch) => { const v = ch === 'A' ? pc(c.AP, c.AP + c.AS) : pc(c.VP, c.VP + c.VS); return `<div><span>${SHORT[ch]}</span><i style="width:${v}%;background:${COL[ch]}"></i><span>${v}%</span></div>`; }).join('');
      const col = COL, sch = sensed(chs), today = (ch, k) => st.tests[ch] && st.tests[ch][k] ? st.tests[ch][k].v : null;
      let adm = '';
      if (Ld && Ld.adm) adm = `<div class="box"><h3>AAI-DDD</h3><div class="kv"><span>Now in</span><span>${Ld.adm.sub}</span><span>Switches to DDD</span><span>${Ld.adm.toDDD}</span><span>Time in DDD</span><span>${pc(Ld.adm.inDDD, Math.max(1, Ld.t - (st.session ? 0 : 0)))}%</span>${Ld.adm.nextCheck !== null ? `<span>Next conduction check</span><span>in ${dur(Ld.adm.nextCheck - Ld.t)}</span>` : ''}</div></div>`;
      const D = diag(), barsOf = (p) => chs.map((ch) => { const v = p[ch] != null ? p[ch] : p.V; return `<div><span>${SHORT[ch]}</span><i style="width:${v}%;background:${col[ch]}"></i><span>${v}%</span></div>`; }).join('');
      const past = D ? `<div class="sect" style="margin-top:0">Since last visit<em> · ${D.days} days</em></div>
        <div class="box"><h3>Pacing<em>since last visit</em></h3><div class="bars">${barsOf(D.pct)}</div></div>
        ${sch.map((ch) => `<div class="box"><h3>${CHN[ch]} rate histogram<em>since last visit</em></h3>${histSvg(D.hist[ch], col[ch], CHN[ch])}</div>`).join('')}
        <div class="sect">Today</div>` : '';
      B.innerHTML = `${past}<div class="box"><h3>Pacing<em>${D ? 'today' : 'this simulation'}</em></h3><div class="bars">${bars}</div></div>${adm}
        <div class="box"><h3>Mode switch</h3><div class="kv"><span>Episodes</span><span>${st.eps.filter((e) => e.type === 'ms').length}</span><span>Time in mode switch (AF burden)</span><span>${D ? D.burden.toFixed(1) + '% since last visit' : (Ld ? (Ld.burden * 100).toFixed(1) : '0.0') + '%'}</span></div></div>
        <div class="sect">Trends since implant</div>
        <div class="box"><h3>Battery voltage</h3>${trendSvg([{ v: T.batt, col: '#3fbf7f', today: batt().volts }], 'V', 2, { label: 'Battery voltage', span: 0.1 })}</div>
        <div class="box"><h3>Battery impedance<em>Ω</em></h3>${trendSvg([{ v: T.bimp, col: '#3fbf7f', today: bimpAt(batt().volts) }], 'Ω', 0, { label: 'Battery impedance', span: 60 })}</div>
        <div class="box"><h3>Lead impedance<em>Ω</em></h3>${trendSvg(chs.map((ch) => ({ name: SHORT[ch], v: T.imp[ch], col: col[ch], today: today(ch, 'imp') })), 'Ω', 0, { label: 'Lead impedance', span: 150 })}</div>
        <div class="box"><h3>Capture threshold<em>V @ 0.4 ms</em></h3>${trendSvg(chs.map((ch) => ({ name: SHORT[ch], v: T.thr[ch], col: col[ch], today: today(ch, 'thr') })), 'V', 2, { label: 'Capture threshold', zero: true })}</div>
        ${sch.map((ch) => `<div class="box"><h3>${ch === 'A' ? 'P wave' : 'R wave'} amplitude<em>mV</em></h3>${trendSvg([{ name: ch === 'A' ? 'P' : 'R', v: T.sense[ch], col: col[ch], today: today(ch, 'sense') }], 'mV', 1, { label: ch === 'A' ? 'P wave amplitude' : 'R wave amplitude', zero: true })}</div>`).join('')}
        <p class="sim">Trends before today are simulated (the follow-up since implant, made up around this patient's leads); dots at the right are today's tests.</p>`;
    }
    // ----- parameters -----
    function parameters(B, d) {
      if (d.cfg.icd && st.ptab === 'Tachy') { tachy(B, d); return; }
      const pu = uses(cur('mode')), A = !!d.leads.A && pu.A, Vv = pu.V, Lv = !!d.leads.L && pu.V;
      const cell = (k, on = true) => on ? `<td class="set" data-k="${k}"><span class="${k in st.pend ? 'pend' : ''}">${esc(fmt(cur(k), DEF[k][1]))}${DEF[k][1] && DEF[k][1] !== '/min' ? ' ' + DEF[k][1] : ''}</span></td>` : '<td></td>';
      // (a CRT-P: a third column, the LV lead's; kl null: nothing for the LV in that row)
      const two = (n, ka, kv, on = [A, Vv], kl = null) => (on[0] && A) || (on[1] && Vv) ? `<tr><td>${n}</td>${A ? cell(ka, on[0]) : ''}${Vv ? cell(kv, on[1]) : ''}${Lv ? (kl ? cell(kl, on[1]) : '<td></td>') : ''}</tr>` : '';
      const one = (k, on = true) => on ? `<tr><td>${DEF[k][0]}${DEF[k][1] === '/min' ? ' <small>/min</small>' : ''}</td>${cell(k)}</tr>` : '';
      const sec = (id, name, what, keys, body) => { const p = keys.some((k) => k in st.pend); return `<div class="psec ${st.shut[id] ? 'shut' : ''}"><button type="button" class="psh" data-sec="${id}"><i>▾</i><b>${name}</b><small>${what}</small>${p ? '<span class="pdot"></span>' : ''}</button><div class="pbd">${body}</div></div>`; };
      const dualAV = pu.dual && pu.m !== 'VDD';
      const crtRow = (k) => `<tr><td>${DEF[k][0]}<br><small>${esc(vvHint(c2vv(cur(k))))}</small></td>${A ? '<td></td>' : ''}<td></td>${cell(k)}</tr>`;
      B.innerHTML = ptabs(d) + sec('pace', 'Pacing', 'Mode, output, sensitivity, polarity', ['mode', 'aVolts', 'vVolts', 'aPw', 'vPw', 'aSens', 'vSens', 'aPacePolarity', 'vPacePolarity', 'aPolarity', 'vPolarity', 'lvVolts', 'lvPw', 'lvPacePolarity', 'vvDelay', 'crtPace'],
          `<table><tbody>${one('mode')}${Lv ? one('crtPace') : ''}</tbody></table>
          <table${Lv ? ' class="c3"' : ''}><thead><tr><th></th>${A ? '<th class="v">Atrial</th>' : ''}${Vv ? '<th class="v">RV</th>' : ''}${Lv ? '<th class="v">LV</th>' : ''}</tr></thead><tbody>
          ${two('Amplitude', 'aVolts', 'vVolts', [pu.aPace, pu.vPace], 'lvVolts')}${two('Pulse width', 'aPw', 'vPw', [pu.aPace, pu.vPace], 'lvPw')}${two('Sensitivity', 'aSens', 'vSens', [pu.aSense, pu.vSense])}
          ${two('Pace polarity', 'aPacePolarity', 'vPacePolarity', [pu.aPace, pu.vPace], 'lvPacePolarity')}${Lv ? crtRow('vvDelay') : ''}${two('Sense polarity', 'aPolarity', 'vPolarity', [pu.aSense, pu.vSense])}</tbody></table>`)
        + sec('rates', 'Rates', 'Lower, tracking, sensor', ['lowerRate', 'upperTrackRate', 'upperSensorRate'],
          `<table><tbody>${one('lowerRate')}${one('upperTrackRate', pu.track)}${one('upperSensorRate', pu.rr)}</tbody></table>`)
        + sec('detect', 'Detection', `${d.leads.A ? 'AHR, ' : ''}VHR${d.leads.A ? ', mode switch' : ''}`, ['ahrRate', 'vhrRate', 'modeSwitch', 'modeSwitchRate'],
          `<table><tbody>${one('ahrRate', !!d.leads.A)}${one('vhrRate')}${one('modeSwitch', pu.track)}${one('modeSwitchRate', pu.track && cur('modeSwitch') === 'On')}</tbody></table>`)
        + sec('timing', 'Timing', 'AV delays, refractory, blanking', ['pav', 'sav', 'pvarp', 'pvab', 'vrp', 'arp', 'vBlankAfterAP'],
          `<table><tbody>${one('pav', dualAV)}${one('sav', pu.track)}${one('pvarp', pu.dual && pu.aSense)}${one('pvab', pu.dual && pu.aSense)}${one('vrp', pu.vSense)}${one('arp', pu.aai)}${one('vBlankAfterAP', dualAV)}</tbody></table>`);
      B.querySelectorAll('[data-k]').forEach((td) => { td.onclick = () => picker(td.dataset.k); });
      B.querySelectorAll('[data-sec]').forEach((b) => { b.onclick = () => { st.shut[b.dataset.sec] = !st.shut[b.dataset.sec]; b.parentNode.classList.toggle('shut'); }; });
      bindPtabs(B);
    }
    // ----- the ICD's Tachy screen (claude/pacemaker round 53) -----
    // the programmed settings (the device's), the ones shown (pending ones when changed), a change (copied to pending first;
    // back to none when it matches the programmed again)
    const icdProg = (d) => (L() && L().set && L().set.icd) || d.cfg.icd;
    const icdCur = (d) => st.pIcd || icdProg(d);
    const clone = (o) => JSON.parse(JSON.stringify(o));
    function icdEdit(d, fn, redraw) {
      if (!st.pIcd) st.pIcd = clone(icdProg(d));
      fn(st.pIcd);
      if (JSON.stringify(st.pIcd) === JSON.stringify(icdProg(d))) st.pIcd = null;
      if (redraw !== false) render();
    }
    // (the changes, as lines: what the report and the change count use)
    function icdDiff(a, b) {
      const out = [], walk = (x, y, p) => {
        if (x && typeof x === 'object') { const ks = new Set([...Object.keys(x), ...Object.keys(y && typeof y === 'object' ? y : {})]); if (Array.isArray(x) && Array.isArray(y) && x.length !== y.length && p.endsWith('rx')) { out.push(p); return; } for (const k of ks) walk(x[k], y && y[k], p ? p + '.' + k : k); return; }
        if (JSON.stringify(x) !== JSON.stringify(y)) out.push(p);
      };
      walk(a, b, ''); return out;
    }
    function pendCount(d) { return Object.keys(st.pend).length + (st.pIcd && d && d.cfg.icd ? icdDiff(st.pIcd, icdProg(d)).length : 0); }
    // (a value's path in the settings, e.g. 'zones.0.from': amber when pending)
    const getP = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
    const isPend = (d, p) => !!st.pIcd && JSON.stringify(getP(st.pIcd, p)) !== JSON.stringify(getP(icdProg(d), p));
    function ptabs(d) { return d.cfg.icd ? `<div class="tz-seg pt" id="pgPt">${['Brady', 'Tachy'].map((x) => `<button type="button" class="${st.ptab === x ? 'on' : ''}">${x}</button>`).join('')}</div>` : ''; }
    function bindPtabs(B) { B.querySelectorAll('#pgPt button').forEach((b) => { b.onclick = () => { st.ptab = b.textContent; render(); scrBack(); }; }); }
    const ZCOL = ['var(--z1)', 'var(--z2)', 'var(--z3)'], ZHEX = ['#f0b429', '#ff8a3d', '#ef4444'], R0 = 120, R1 = 280;   // (the axis: the zones' own range, 120–280/min)
    const msOf = (bpm) => Math.round(60000 / bpm);
    // the patient on the graph: the fastest own rate counted since the session began (the rate histogram), the device's
    // fastest brady rate (upper tracking or sensor rate), the stored tachy episodes
    function patientRates(d, I) {
      const h = st.hist, ch = d.leads.A ? 'A' : 'V'; let fast = null;
      if (h && h[ch]) for (let i = h[ch].s.length - 1; i >= 0; i--) if (h[ch].s[i]) { fast = 30 + 10 * i + 10; break; }
      const V = view((L() && L().set) || d.cfg), u = uses(V.mode);
      const brady = u.track ? ['upper track', V.upperTrackRate] : u.rr ? ['max sensor', V.upperSensorRate] : null;
      const eps = icdAll().map((e) => ({ r: Math.round(60000 / e.cl), k: `${e.zone}${e.rx.length ? ', treated' : ', not treated'}`, z: e.rx.length ? 'treated' : 'below' }));
      return { fast, brady, eps };
    }
    // (the author, 2026-12-18: close edges were hard to tap and their numbers covered each other. The number pills are the
    // drag handles and drop to a second or third row when they would overlap, with a thin line up to their edge; a zone
    // too narrow to tap has its name as a tag above the graph, which opens it)
    function graphSvg(d, w) {
      const I = icdCur(d), Z = I.zones, Lx = 14, Rr = w - 14, top = 62, bot = 172, X = (r) => Lx + (Math.max(R0, Math.min(R1, r)) - R0) / (R1 - R0) * (Rr - Lx);
      const act = (z) => I.tachy !== 'off' && z.mode !== 'off', pt = patientRates(d, I), PW = 46, PH = 22, RH = 28, TW = 46;
      // the pills' rows: each takes the first row where it clears the pills already there
      const px = Z.map((z) => X(z.from)), rowOf = [], rows = [];
      px.forEach((x, i) => { let r = 0; while ((rows[r] || []).some((x2) => Math.abs(x - x2) < PW + 4)) r++; (rows[r] = rows[r] || []).push(x); rowOf[i] = r; });
      const nRows = rows.length, axisY = bot + 10 + nRows * RH + 8, h = axisY + 50;
      let g = `<svg viewBox="0 0 ${w} ${h}" id="pgZg" role="img" aria-label="Detection zones on a heart-rate axis">`;
      g += `<defs><pattern id="pgHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="#f6c95a" stroke-opacity=".35" stroke-width="2"/></pattern></defs>`;
      g += `<rect x="${Lx}" y="${top}" width="${Math.max(0, X(Z[0].from) - Lx)}" height="${bot - top}" fill="#16222c"/>`;
      if (X(Z[0].from) - Lx > 90) g += `<text x="${Lx + 6}" y="${top + 18}" fill="#56636f" font-size="12">no detection</text>`;
      const tags = [];
      Z.forEach((z, i) => {
        const a = X(z.from), b = i < 2 ? X(Z[i + 1].from) : Rr, on = act(z), mon = on && (z.mode === 'monitor' || I.tachy === 'monitor'), col = on ? ZHEX[i] : '#7d8c99';
        g += `<rect class="zb" data-z="${i}" x="${a}" y="${top}" width="${b - a}" height="${bot - top}" fill="${on ? ZHEX[i] : '#56636f'}" fill-opacity="${on ? (mon ? 0.16 : 0.3) : 0.12}" style="cursor:pointer"/>`;
        if (mon) g += `<rect x="${a}" y="${top}" width="${b - a}" height="${bot - top}" fill="url(#pgHatch)" pointer-events="none"/>`;
        if (b - a >= 44) g += `<text x="${(a + b) / 2}" y="${top + 18}" text-anchor="middle" fill="${col}" font-size="13" font-weight="700" pointer-events="none">${z.id}</text>`;
        else tags.push({ i, c: (a + b) / 2, col, on });
        if (b - a >= 76) g += `<text x="${(a + b) / 2}" y="${top + 33}" text-anchor="middle" fill="#93a3b1" font-size="11" pointer-events="none">${!on ? 'off' : mon ? 'monitor' : z.rx.some((t) => t.t === 'atp') ? 'ATP, shock' : z.rx.length ? 'shock' : 'no therapy'}</text>`;
      });
      // (the tags of narrow zones, above the graph, spread so they do not overlap; each with a short line down to its zone)
      let last = -1e9; tags.forEach((t) => { t.x = Math.max(t.c, last + TW + 4, Lx + TW / 2); last = t.x; });
      for (let k = tags.length - 1; k >= 0; k--) { const lim = k < tags.length - 1 ? tags[k + 1].x - TW - 4 : Rr - TW / 2; if (tags[k].x > lim) tags[k].x = lim; }
      tags.forEach((t) => { g += `<path d="M${t.c} ${top}V${top - 6}H${t.x}V${top - 8}" fill="none" stroke="${t.col}" stroke-width="1" pointer-events="none"/><rect class="zb" data-z="${t.i}" x="${t.x - TW / 2}" y="${top - 30}" width="${TW}" height="22" rx="6" fill="${t.on ? t.col : '#56636f'}" fill-opacity=".25" stroke="${t.col}" stroke-width="1" style="cursor:pointer"/><text x="${t.x}" y="${top - 15}" text-anchor="middle" fill="${t.col}" font-size="12" font-weight="700" pointer-events="none">${Z[t.i].id}</text>`; });
      const s0 = X(Z[0].from), s1 = X(Math.min(I.svtLimit, R1)), by = tags.length ? top - 38 : top - 6;
      if (s1 > s0) g += `<path d="M${s0} ${by}v-8H${s1}v8" fill="none" stroke="#8ec0ff" stroke-width="1.5" pointer-events="none"/><text x="${(s0 + s1) / 2}" y="${by - 12}" text-anchor="middle" fill="#8ec0ff" font-size="11" pointer-events="none">discriminators up to ${I.svtLimit}/min</text>`;
      // (the patient's rates: drawn only within the axis; the legend names them in any case)
      const lines = []; if (pt.fast && pt.fast >= R0) lines.push([pt.fast, '#7fdcaa', `fastest own ${pt.fast}`]); if (pt.brady && pt.brady[1] >= R0) lines.push([pt.brady[1], '#cfd8df', `${pt.brady[0]} ${pt.brady[1]}`]);
      lines.forEach(([r, c]) => { g += `<line x1="${X(r)}" x2="${X(r)}" y1="${top}" y2="${bot}" stroke="${c}" stroke-dasharray="4 4" stroke-width="1.5" pointer-events="none"/>`; });
      if (w >= 520 && lines.length) { const xl = Math.min(...lines.map((l) => X(l[0]))) - 5; lines.forEach(([, c, t], j) => { g += `<text x="${xl}" y="${bot - 8 - 14 * (lines.length - 1 - j)}" text-anchor="end" fill="${c}" font-size="11" pointer-events="none">${t}</text>`; }); }
      pt.eps.slice(-12).forEach((e, j) => { const y = top + 52 + (j % 3) * 17, col = e.z === 'treated' ? '#ff9a9a' : '#f6c95a'; g += `<circle cx="${X(e.r)}" cy="${y}" r="6" fill="${col}" stroke="#0b131a" stroke-width="2" pointer-events="none"><title>${esc(e.k)}, ${e.r}/min</title></circle>`; });
      // the edges: the line (not touchable) and its pill (the handle: a 48 × 34 target around it)
      Z.forEach((z, i) => {
        const x = px[i], pd = isPend(d, `zones.${i}.from`), py = bot + 10 + rowOf[i] * RH, cx = Math.max(Lx + PW / 2, Math.min(Rr - PW / 2, x));
        g += `<line x1="${x}" x2="${x}" y1="${top}" y2="${py}" stroke="#e3eaf0" stroke-width="2" pointer-events="none"/>`;
        g += `<g class="hdl" data-h="${i}" style="cursor:ew-resize" tabindex="0" role="slider" aria-label="${z.id} starts at" aria-valuenow="${z.from}" aria-valuemin="${R0}" aria-valuemax="${R1}"><rect x="${cx - 24}" y="${py - 6}" width="48" height="34" fill="transparent"/><rect x="${cx - PW / 2}" y="${py}" width="${PW}" height="${PH}" rx="11" fill="${pd ? '#3a2e0b' : '#1b2834'}" stroke="${pd ? '#f0b429' : ZHEX[i]}" stroke-width="1.5"/><text x="${cx}" y="${py + 15}" text-anchor="middle" fill="${pd ? '#f6c95a' : '#e3eaf0'}" font-size="12" font-weight="700" font-family="ui-monospace,monospace">${z.from}</text></g>`;
      });
      for (let r = R0; r <= R1; r += w < 520 ? 40 : 20) { const x = X(r); g += `<line x1="${x}" x2="${x}" y1="${axisY}" y2="${axisY + 5}" stroke="#56636f"/><text x="${x}" y="${axisY + 18}" text-anchor="middle" fill="#93a3b1" font-size="11" font-family="ui-monospace,monospace">${r}</text><text x="${x}" y="${axisY + 34}" text-anchor="middle" fill="#56636f" font-size="10.5" font-family="ui-monospace,monospace">${msOf(r)}</text>`; }
      g += `<text x="${Rr}" y="${axisY + 48}" text-anchor="end" fill="#56636f" font-size="10.5">/min above · ms below</text>`;
      return g + '</svg>';
    }
    function warnings(d) {
      const I = icdCur(d), z1 = I.zones[0], pt = patientRates(d, I), w = [];
      if (z1.mode !== 'off' && pt.fast && pt.fast >= z1.from) w.push(`The patient's fastest own rate (${pt.fast}/min) reaches the ${z1.id} zone: exercise could be treated as VT unless the discriminators withhold it.`);
      if (z1.mode !== 'off' && pt.brady && pt.brady[1] >= z1.from) w.push(`The ${pt.brady[0] === 'upper track' ? 'upper tracking' : 'maximum sensor'} rate (${pt.brady[1]}/min) reaches ${z1.id} (from ${z1.from}/min): paced beats at that rate could be counted as VT.`);
      if (I.svtLimit < I.zones[1].from && I.zones[1].mode !== 'off') w.push(`The discriminators stop at ${I.svtLimit}/min, below the start of VT-2.`);
      return w;
    }
    const clampZ = (I, i, r) => { const lo = i ? I.zones[i - 1].from + 10 : 120, hi = i < 2 ? I.zones[i + 1].from - 10 : 280; return Math.max(lo, Math.min(hi, Math.round(r / 5) * 5)); };
    const DISC = [['onset', 'Sudden onset', '%', range(50, 100, 5)], ['stab', 'R-R stability', 'ms', range(20, 120, 10)], ['av', 'A>V count', null, null], ['morph', 'Morphology', '%', range(50, 95, 5)], ['timeout', 'Sustained rate time-out', 'min', [1, 2, 3, 5, 10, 15, 20, 30]]];
    function tachy(B, d) {
      const I = icdCur(d), gw = Math.max(300, Math.min(760, (B.clientWidth || 360) - 14));
      const discRow = ([k, n, u]) => {
        const x = I.disc[k], pv = isPend(d, `disc.${k}.v`), po = isPend(d, `disc.${k}.on`);
        return `<div class="tz-kv"><span>${n}</span>${'v' in x ? `<b class="${x.on ? '' : 'dim'}${pv ? ' pend' : ''}" data-dv="${k}" role="button" tabindex="0">${x.v}${u === '%' ? '%' : ' ' + u}</b>` : ''}<button type="button" class="tz-tg ${x.on ? 'on' : ''}${po ? ' pend' : ''}" data-dt="${k}" aria-pressed="${x.on}" aria-label="${n}"></button></div>`;
      };
      const pt = patientRates(d, I), ws = warnings(d);
      B.innerHTML = ptabs(d)
        + `<div class="tz-sect">Zones<em>drag an edge, or tap a zone</em></div>`
        + `<div class="tz-card"><div class="tz-graph" id="pgGw">${graphSvg(d, gw)}</div><div class="tz-legend">${pt.eps.length ? '<span><i style="background:#ff9a9a"></i>treated episode</span><span><i style="background:#f6c95a"></i>not treated</span>' : ''}${pt.fast ? `<span><i style="border:1.5px dashed #7fdcaa"></i>fastest own rate ${pt.fast}</span>` : ''}${pt.brady ? `<span><i style="border:1.5px dashed #cfd8df"></i>${pt.brady[0]} ${pt.brady[1]}</span>` : ''}</div></div>`
        + `<p class="tz-warn" id="pgGwarn"${ws.length ? '' : ' hidden'}>${ws.map(esc).join('<br>')}</p>`
        + `<div class="tz-sect">Discriminators<em>VT zones only</em></div><div class="tz-card"><button type="button" class="tz-kv" data-svt><span>SVT limit</span><b class="${isPend(d, 'svtLimit') ? 'pend' : ''}">${I.svtLimit}/min</b></button>${DISC.filter(([k]) => k !== 'av' || d.leads.A).map(discRow).join('')}</div>`
        + `<p class="tz-note">Used at the first detection in the VT zones, below the SVT limit: therapy is withheld when one of them says SVT.</p>`;
      bindPtabs(B);
      const sv = B.querySelector('[data-svt]'); sv.onclick = () => drum('SVT limit', '/min', range(150, 260, 5), I.svtLimit, icdProg(d).svtLimit, (v) => icdEdit(d, (P) => { P.svtLimit = v; }));
      B.querySelectorAll('[data-dt]').forEach((b) => { b.onclick = () => icdEdit(d, (P) => { P.disc[b.dataset.dt].on = !P.disc[b.dataset.dt].on; }); });
      B.querySelectorAll('[data-dv]').forEach((b) => { b.onclick = () => { const [k, n, u, vals] = DISC.find((x) => x[0] === b.dataset.dv); drum(n, u, vals, I.disc[k].v, icdProg(d).disc[k].v, (v) => icdEdit(d, (P) => { P.disc[k].v = v; })); }; });
      // (the graph: a drag is caught by its wrapper, which stays while the drawing inside is redrawn at each 5/min step; an
      // edge is grabbed by its number pill)
      const gwr = $('pgGw'); let drag = null;
      const toRate = (cx) => { const bb = $('pgZg').getBoundingClientRect(), x = (cx - bb.left) / bb.width * gw; return R0 + (x - 14) / (gw - 28) * (R1 - R0); };   // (the drag follows the finger, whichever row its pill is in)
      const redraw = () => { gwr.innerHTML = graphSvg(d, gw); const w2 = warnings(d), e = $('pgGwarn'); e.hidden = !w2.length; e.innerHTML = w2.map(esc).join('<br>'); const n = pendCount(d); $('pgBar').hidden = !n; $('pgCount').textContent = `${n} ${n === 1 ? 'change' : 'changes'} waiting`; };
      gwr.onpointerdown = (e) => { const h = e.target.closest('.hdl'); if (!h) return; e.preventDefault(); drag = +h.dataset.h; gwr.setPointerCapture(e.pointerId); };
      gwr.onpointermove = (e) => { if (drag === null) return; const I2 = icdCur(d), v = clampZ(I2, drag, toRate(e.clientX)); if (v !== I2.zones[drag].from) { icdEdit(d, (P) => { P.zones[drag].from = v; }, false); redraw(); } };
      gwr.onpointerup = gwr.onpointercancel = () => { if (drag !== null) { drag = null; render(); } };
      gwr.onclick = (e) => { const z = e.target.closest('.zb'); if (z) { st.sub = { k: 'zone', i: +z.dataset.z }; st.tzOpen = null; st.tzUndo = null; render(); $('pgBody').scrollTop = 0; } };
      gwr.onkeydown = (e) => { const h = e.target.closest('.hdl'); if (!h) return; const i = +h.dataset.h, dd = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 5 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -5 : 0; if (dd) { e.preventDefault(); icdEdit(d, (P) => { P.zones[i].from = clampZ(P, i, P.zones[i].from + dd); }, false); redraw(); gwr.querySelector(`.hdl[data-h="${i}"]`).focus(); } };
    }
    // the zone panel (tap a zone): its mode, detection, therapies in order (an ATP line opens in a darker block; a shock's
    // energy is tapped; x removes, with Undo), + ATP, + Shock
    function zoneRender(B, d) {
      const i = st.sub.i, I = icdCur(d), z = I.zones[i], zc = ZCOL[i], pz = `zones.${i}`;
      const kv = (id, name, sub, val, path) => `<button type="button" class="tz-kv" data-w="${id}"><span>${name}${sub ? `<small>${sub}</small>` : ''}</span><b class="${path && isPend(d, path) ? 'pend' : ''}">${val}</b></button>`;
      const to = i < 2 ? I.zones[i + 1].from - 1 : null;
      let h = `<div class="tz-ph"><i style="background:${zc}"></i><b>${z.id} zone</b><button type="button" class="tz-done" id="pgZdone">Done</button></div>`;
      h += `<div class="tz-seg" id="pgZmode">${['on', 'monitor', 'off'].map((m) => `<button type="button" data-m="${m}" class="${z.mode === m ? 'on' : ''}${z.mode === m && isPend(d, pz + '.mode') ? ' pend' : ''}">${m === 'on' ? 'On' : m === 'monitor' ? 'Monitor only' : 'Off'}</button>`).join('')}</div>`;
      h += `<div class="tz-sect">Detection</div><div class="tz-card">`
        + kv('from', 'Starts at', `${msOf(z.from)} ms · ${to ? 'up to ' + to + '/min' : 'and faster'}`, `${z.from}/min`, pz + '.from')
        + (z.id === 'VF' ? kv('x', 'Intervals to detect', `of the last ${z.y}`, `${z.x}/${z.y}`, pz + '.x')
          : kv('nid', 'Intervals to detect', 'in a row, faster than the zone', z.nid, pz + '.nid') + kv('rnid', 'Intervals to redetect', 'after a therapy', z.rnid, pz + '.rnid'))
        + (z.id === 'VF' ? `<div class="tz-kv"><span>ATP while charging<small>one burst as the capacitors charge, for a cycle of 240 ms or longer</small></span><button type="button" class="tz-tg ${z.atpCharging ? 'on' : ''}${isPend(d, pz + '.atpCharging') ? ' pend' : ''}" id="pgZchg" aria-pressed="${!!z.atpCharging}" aria-label="ATP while charging"></button></div>` : '')
        + `</div>`;
      h += `<div class="tz-sect">Therapies<em>given in this order</em></div><div class="tz-card">`;
      const sum = (t) => `${t.pulses} · ${t.cl}%${t.type === 'Burst' ? '' : ` · −${t.dec}`} · ×${t.seq}`;
      const x = (k) => `<button type="button" class="tz-x" data-rm="${k}" aria-label="Remove therapy ${k + 1}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
      const pr = icdProg(d).zones[i].rx, same = st.pIcd ? JSON.stringify(z.rx) === JSON.stringify(pr) : true;
      z.rx.forEach((t, k) => {
        const tp = !same && JSON.stringify(t) !== JSON.stringify(pr[k]);
        if (t.t === 'shock') { h += `<div class="tz-trow"><span class="tm"><b>${k + 1}. Shock</b></span><button type="button" class="tz-ev${tp ? ' pend' : ''}" data-w="r${k}.j">${t.j} J</button>${x(k)}</div>`; return; }
        const open = st.tzOpen === k;
        h += `<div class="tz-trow${open ? ' op' : ''}"><button type="button" class="tm" data-op="${k}" aria-expanded="${open}"><b>${k + 1}. ATP ${t.type}</b><span class="v"${tp ? ' style="color:#f6c95a"' : ''}>${sum(t)}</span><svg class="chev" viewBox="0 0 24 24" style="transform:rotate(${open ? 90 : 0}deg)"><path d="M9 6l6 6-6 6"/></svg></button>${x(k)}</div>`;
        if (!open) return;
        const pk = (f) => `${pz}.rx.${k}.${f}`;
        h += `<div class="tz-xp" style="--zc:${zc}"><div class="tz-ty"><div class="tz-seg" data-ty="${k}">${['Burst', 'Ramp', 'Scan'].map((y) => `<button type="button" class="${t.type === y ? 'on' : ''}">${y}</button>`).join('')}</div></div>`
          + kv(`r${k}.pulses`, 'Pulses per sequence', '', t.pulses, same ? null : pk('pulses'))
          + kv(`r${k}.cl`, 'Coupling interval', 'percent of the VT cycle length', `${t.cl}%`, same ? null : pk('cl'))
          + (t.type === 'Burst' ? '' : kv(`r${k}.dec`, t.type === 'Ramp' ? 'Decrement within a sequence' : 'Decrement between sequences', '', `${t.dec} ms`, same ? null : pk('dec')))
          + kv(`r${k}.seq`, 'Sequences', '', t.seq, same ? null : pk('seq'))
          + kv(`r${k}.min`, 'Minimum interval', '', `${t.min} ms`, same ? null : pk('min')) + '</div>';
      });
      if (!z.rx.length) h += `<div class="tz-kv"><span style="color:var(--muted)">No therapy: detected and stored only</span></div>`;
      if (st.tzUndo && st.tzUndo.z === i) h += `<div class="tz-undo">Therapy ${st.tzUndo.k + 1} removed<button type="button" id="pgZundo">Undo</button></div>`;
      const nS = z.rx.filter((t) => t.t === 'shock').length;
      h += `</div><div class="tz-add">${z.id !== 'VF' ? '<button type="button" id="pgAddA">+ ATP</button>' : ''}<button type="button" id="pgAddS"${nS >= 6 ? ' disabled' : ''}>+ Shock</button></div>`;
      B.innerHTML = h;
      const ed = (fn) => icdEdit(d, (P) => fn(P.zones[i]));
      $('pgZdone').onclick = () => { st.sub = null; st.tzUndo = null; st.tzOpen = null; render(); };
      B.querySelectorAll('#pgZmode button').forEach((b) => { b.onclick = () => ed((Z) => { Z.mode = b.dataset.m; }); });
      if ($('pgZchg')) $('pgZchg').onclick = () => ed((Z) => { Z.atpCharging = !Z.atpCharging; });
      B.querySelectorAll('[data-ty]').forEach((sg) => sg.querySelectorAll('button').forEach((b) => { b.onclick = () => ed((Z) => { Z.rx[+sg.dataset.ty].type = b.textContent; }); }));
      if ($('pgZundo')) $('pgZundo').onclick = () => { const u = st.tzUndo; st.tzUndo = null; ed((Z) => { Z.rx.splice(u.k, 0, u.t); }); };
      B.querySelectorAll('[data-op]').forEach((b) => { b.onclick = () => { const k = +b.dataset.op; st.tzOpen = st.tzOpen === k ? null : k; render(); }; });
      B.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { const k = +b.dataset.rm; st.tzUndo = { z: i, k, t: clone(z.rx[k]) }; st.tzOpen = null; ed((Z) => { Z.rx.splice(k, 1); }); }; });
      if ($('pgAddA')) $('pgAddA').onclick = () => ed((Z) => { const n = Z.rx.findIndex((t) => t.t === 'shock'); Z.rx.splice(n < 0 ? Z.rx.length : n, 0, { t: 'atp', type: 'Burst', pulses: 8, cl: 84, dec: 10, seq: 1, min: 200 }); });
      $('pgAddS').onclick = () => ed((Z) => { if (Z.rx.filter((t) => t.t === 'shock').length < 6) Z.rx.push({ t: 'shock', j: 40 }); });
      B.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => zoneWheel(d, i, b.dataset.w); });
    }
    function zoneWheel(d, i, w) {
      const I = icdCur(d), z = I.zones[i], P0 = icdProg(d).zones[i], ed = (fn) => icdEdit(d, (P) => fn(P.zones[i]));
      if (w === 'from') { const lo = i ? I.zones[i - 1].from + 10 : 120, hi = i < 2 ? I.zones[i + 1].from - 10 : 280; return drum(`${z.id} starts at`, '/min', range(lo, hi, 5), z.from, P0.from, (v) => ed((Z) => { Z.from = v; })); }
      if (w === 'nid') return drum('Intervals to detect', '', range(8, 60, 2), z.nid, P0.nid, (v) => ed((Z) => { Z.nid = v; }));
      if (w === 'rnid') return drum('Intervals to redetect', '', range(6, 30, 2), z.rnid, P0.rnid, (v) => ed((Z) => { Z.rnid = v; }));
      if (w === 'x') return drum(`Intervals to detect, of ${z.y}`, '', range(12, z.y, 1), z.x, P0.x, (v) => ed((Z) => { Z.x = v; }));
      const m = w.match(/^r(\d+)\.(\w+)$/), k = +m[1], f = m[2], t = z.rx[k], pt = P0.rx[k];
      const o = { pulses: [range(2, 20, 1), '', 'Pulses per sequence'], cl: [range(50, 97, 1), '%', 'Coupling interval'], dec: [range(0, 40, 5), 'ms', 'Decrement'], seq: [range(1, 10, 1), '', 'Sequences'], min: [range(150, 400, 10), 'ms', 'Minimum interval'], j: [range(20, 40, 1), 'J', 'Shock energy'] }[f];
      drum(o[2], o[1], o[0], t[f], pt && pt.t === t.t ? pt[f] : null, (v) => ed((Z) => { Z.rx[k][f] = v; }));
    }
    // ----- the tests: set up by hand, then Start; the device runs at temporary settings until the test ends -----
    // sensing and impedance test both leads at once (the author, round 21); the threshold test one chamber
    function openTest(kind, ch) {
      const d = dev(), Ld = L(), V = view((Ld && Ld.set) || d.cfg);
      const cfg = { ch };
      if (kind === 'thr') {
        // (the author, 2026-12-16: start from the programmed output and mode; the rate stays above the patient's own)
        const modes = testOpts('thr', 'mode', ch), pm = String((Ld && Ld.set && Ld.set.mode) || d.cfg.mode || '').replace(/R$/, '').replace(/R-/, '-');
        const tm = modes.includes(pm) ? pm : /^(DDD|DDI|VDD|AAI-DDD)$/.test(pm) && modes.includes('DDD') ? 'DDD' : modes[0];
        const vs = TEST.thr.volts, cur = ch === 'A' ? V.aVolts : ch === 'L' ? V.lvVolts : V.vVolts, v0 = vs.includes(cur) ? cur : vs.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a), vs[0]);
        // (the author, 2026-12-17: steps of 0.25 V only; the pacing polarity, or the LV pacing vector, chosen for the test)
        Object.assign(cfg, { mode: tm, rate: 90, volts: v0, pw: ch === 'A' ? V.aPw : ch === 'L' ? V.lvPw : V.vPw, step: 0.25, beats: 3, av: ch === 'A' ? 200 : 100, pol: ch === 'A' ? V.aPacePolarity : ch === 'L' ? V.lvPacePolarity : V.vPacePolarity });
      } else if (kind === 'sense') Object.assign(cfg, { mode: d.leads.A ? 'DDD' : 'VVI', rate: 30, av: 300, apol: V.aPolarity, vpol: V.vPolarity });
      else if (kind === 'lvauto') Object.assign(cfg, { volts: 7.5, pw: V.lvPw, rate: 90 });   // (volts: the phrenic check's output)
      st.test = { kind, phase: kind === 'imp' || kind === 'hv' ? 'run' : 'setup', cfg, t0: tDev };
      st.sub = { k: 'test' };
      if (kind === 'imp' || kind === 'hv') startTest(); else render();
    }
    function testOpts(kind, k, ch, c) {
      const d = dev();
      if (kind === 'thr' && k === 'volts' && c && c.step === 0.1) return TEST.thr.volts.filter((v) => Math.abs(v * 2 - Math.round(v * 2)) < 1e-9);   // (a 0.1 V step starts from a whole half volt)
      if (k === 'ch') return Object.keys(d.leads);   // (a CRT-P: the LV too)
      if (k === 'pol') return ch === 'L' ? DEF.lvPacePolarity[2] : POL;
      if (k === 'apol' || k === 'vpol') return POL;
      if (kind === 'lvauto') return k === 'volts' ? VOLTS.filter((v) => v >= 3) : k === 'pw' ? PW : range(70, 120, 5);
      const o = TEST[kind][k];
      if (k === 'mode') return kind === 'sense' ? o[d.leads.A ? 'dual' : 'single'] : o[ch].filter((m) => d.leads.A || !/^(D|A)/.test(m));
      return o;
    }
    const testChs = () => { const c = Object.keys(dev().leads); return st.test && st.test.kind === 'sense' ? sensed(c) : c; };
    const OUT = { A: 'aOutput', V: 'vOutput', L: 'lvOutput' };
    function startTest() {
      const T = st.test, c = T.cfg, d = dev(), cur0 = (L() && L().set) || d.cfg;
      T.phase = 'run'; T.t0 = tDev; T.amps = { A: [], V: [] }; T.n = 0; T.pulses = []; T.pv = new Map();
      if (T.kind === 'imp' || T.kind === 'hv') { T.until = tDev + 1500; setTemp(null); render(); return; }
      if (T.kind === 'lvauto') { vecStart(d, cur0); return; }
      const t = { mode: c.mode, lowerRate: c.rate, modeSwitch: false };
      if (T.kind === 'thr') {
        T.volts = c.volts;
        t[OUT[c.ch]] = { volts: c.volts, pw: c.pw };
        t[{ A: 'aPacePolarity', V: 'vPacePolarity', L: 'lvPacePolarity' }[c.ch]] = c.ch === 'L' ? c.pol.replace('–', '-') : c.pol.toLowerCase();
        if (c.mode === 'DDD') { t.pav = c.av; t.sav = c.av; }
        // (near threshold capture comes and goes: the first 0 to 2 pulses at the first output below it may still capture,
        // always fewer than the pulses per step, so the loss shows on any pulse of that step, not always its first)
        t.capGrace = Math.floor(rng(Math.round(tDev) + 13)() * Math.min(3, c.beats));
        // (the other chambers' outputs kept; their polarity and the rest programmed)
        for (const o of ['A', 'V', 'L']) if (o !== c.ch && cur0[OUT[o]]) t[OUT[o]] = { ...cur0[OUT[o]] };
        // (a CRT-P: one ventricle paced during a ventricular threshold test, so each lead's capture shows on its own)
        if (cur0.lvLead && c.ch !== 'A') { t.crtPace = c.ch === 'L' ? 'LV' : 'RV'; t.vvDelay = 0; }
      } else {
        if (c.mode === 'DDD') { t.pav = c.av; t.sav = c.av; }
        // (the sensing test measures the waves however small: the device senses at its most sensitive meanwhile)
        t.aSens = 0.15; t.vSens = Math.min(1, cur0.vSens);
        if (c.apol) t.aPolarity = c.apol.toLowerCase(); if (c.vpol) t.vPolarity = c.vpol.toLowerCase();
      }
      T.temp = t; setTemp(t); render();
    }
    // a lead's pacing impedance now: a broken ring conductor (lead.ringFx, the Device clinic) reads very high when pacing
    // bipolar, normal unipolar (tip to can)
    function impNow(d, ch) {
      const Ld = d.leads[LEADKEY[ch]], s = (L() && L().set) || d.cfg || {}, pol = ch === 'A' ? s.aPacePolarity || s.aPolarity : ch === 'L' ? 'bipolar' : s.vPacePolarity || s.vPolarity;
      return Ld.ringFx && pol !== 'unipolar' ? Ld.ringFx.imp || 3000 : impOf(ch, Ld);
    }
    function testStep(d) {
      const T = st.test, c = T.cfg, chs = testChs();
      if (T.kind === 'hv') { if (tDev >= T.until) finishTest({ V: { v: hvNow() + Math.round((rng(Math.round(tDev))() - 0.5) * 6) } }); return; }   // (a painless test pulse through the shock coil)
      if (T.kind === 'imp') {
        if (tDev >= T.until) { const R = rng(Math.round(tDev)), per = {}; for (const ch of chs) per[ch] = { v: impNow(d, ch) + Math.round((R() - 0.5) * 24) }; finishTest(per); }
        return;
      }
      if (T.kind === 'sense') {
        // each chamber the test mode senses: done at 3 sensed waves, or 5 s without one (after 1.5 s to settle at the test
        // settings); a chamber the mode does not sense has no result (the author, round 22)
        const t1 = T.t0 + 1500, sensed = (ch) => c.mode[0] === 'D' || c.mode[0] === ch;
        T.last = T.last || {}; T.paced = T.paced || { A: 0, V: 0 };
        for (const a of d.amps || []) if (a.t > t1 && T.amps[a.ch]) { T.amps[a.ch].push(a.v); T.last[a.ch] = a.t; }
        for (const m of d.m) if (m.t > t1) { if (m.code === 'AP' || m.code === 'VP') T.paced[m.code[0]]++; }
        const done = (ch) => !sensed(ch) || T.amps[ch].length >= 3 || tDev - Math.max(t1, T.last[ch] || 0) > 5000;
        if (chs.every(done)) {
          const med = (x) => { const s = x.slice(0, 3).sort((p, q) => p - q); return s[s.length >> 1]; }, per = {};
          for (const ch of chs) {
            const w = ch === 'A' ? 'P waves' : 'R waves';
            per[ch] = !sensed(ch) ? { v: null, why: `not sensed in ${c.mode}.` }
              : T.amps[ch].length ? { v: med(T.amps[ch]) }
              : { v: null, why: `no ${w} sensed in 5 s at ${c.mode} ${c.rate}/min${c.mode === 'DDD' ? `, AV delay ${c.av} ms` : ''}.` };
          }
          finishTest(per);
        } else if ((st._t = (st._t || 0) + 1) % 15 === 0) render();
        return;
      }
      if (T.kind === 'lvauto') { vecStep(d); return; }
      // threshold: each of this chamber's pulses remembers its output (shown beside its marker); every few, one step down
      const code = c.ch === 'A' ? 'AP' : 'VP';
      for (const m of d.m) if (m.code === code) {
        T.n++; T.pulses.push({ t: m.t, v: T.volts }); T.pv.set(m.t, T.volts);
        if (T.n % c.beats === 0) {
          const nv = Math.round((T.volts - c.step) * 100) / 100;
          // (the lowest output: it stays there until the tech says capture was lost, or kept (the audit, 2026-12-18: it used to
          // end by itself after 3 pulses, recording "below 0.25 V" even when capture was lost at 0.25 V))
          if (nv < 0.1 - 1e-9) { if (!T.atMin) { T.atMin = true; render(); } continue; }
          T.volts = nv; T.temp[OUT[c.ch]] = { volts: nv, pw: c.pw }; setTemp(T.temp); render();
        }
      }
    }
    // ----- the automatic LV vector test (claude/pacemaker round 46, the author 2026-12-17) -----
    // Each of the 8 vectors in turn: its capture threshold and pacing impedance (measured by the device), then 3
    // biventricular beats at twice the threshold (at least the programmed output) for the paced QRS width (the ventricles'
    // activation time, the last two beats), then 2 LV-only pulses at the phrenic check's output (7.5 V): phrenic nerve
    // stimulation if the diaphragm twitches. A vector that does not capture at that output is skipped. The ranking: a vector
    // is safe when it captures and has no phrenic stimulation, or 2 V or more between the two thresholds; among the safe
    // ones, the narrowest QRS with a low threshold (score QRS ms + 8 × threshold V). Then the V-V timing sweep on one vector:
    // the QRS at +80, +40, +20, 0, −20, −40, −80 ms (+: the LV first). It also runs on its own (Summary, LV–RV timing) on the
    // programmed vector.
    const sdAt = (Ld, pw) => (1 + (Ld.chronaxie || 0.3) / pw) / (1 + (Ld.chronaxie || 0.3) / 0.4);
    const up25 = (v) => Math.ceil(v / 0.25 - 1e-9) * 0.25;
    function vecStart(d, cur0) {
      const T = st.test, c = T.cfg, lv = (L() && L().lv) || { thr: {}, pns: [] }, Ld = (L() && L().leads && L().leads.lv) || { threshold: 1, impedance: 750, chronaxie: 0.3 }, VX = (window.ECGDevice && window.ECGDevice.LV_VECTORS) || {}, R = rng(Math.round(tDev) + 7), sd = sdAt(Ld, c.pw);
      T.cur0 = cur0;
      const mk = () => DEF.lvPacePolarity[2].map((name) => {
          const k = name.replace('–', '-'), X = VX[k] || [0, 1, 0], t0 = lv.thr[k], pn = lv.pns[X[0]];
          return { name, k, thr: t0 == null ? null : up25(t0 * sd), imp: Math.round(Ld.impedance + X[2] + (R() - 0.5) * 24), pnsThr: pn == null ? null : up25(pn * sd), pns: null, qrs: null };
        });
      if (!T.vv) {
        T.vec = mk();
        T.seq = [];
        for (const v of T.vec) {
          if (v.thr === null || v.thr > c.volts) { v.nocap = true; continue; }
          const out = Math.min(c.volts, VOLTS.find((x) => x >= Math.max((cur0.lvOutput || {}).volts || 2.5, 2 * v.thr)) || c.volts);
          T.seq.push({ v, what: 'qrs', volts: out, crt: 'BiV', vv: cur0.vvDelay || 0, n: 3 }, { v, what: 'pns', volts: c.volts, crt: 'LV', vv: 0, n: 2 });
        }
      } else {
        if (!T.vec) T.vec = mk();
        const v = T.vec.find((x) => x.name === T.vv.name) || T.vec.find((x) => x.thr !== null), out = Math.min(c.volts, VOLTS.find((x) => x >= Math.max((cur0.lvOutput || {}).volts || 2.5, 2 * v.thr)) || c.volts);
        T.vv.res = [80, 40, 20, 0, -20, -40, -80].map((vv) => ({ vv, qrs: null }));
        T.seq = T.vv.res.map((r) => ({ v, r, what: 'vv', volts: out, crt: 'BiV', vv: r.vv, n: 3 }));
      }
      T.i = -1; vecNext(d);
    }
    function vecNext(d) {
      const T = st.test, c = T.cfg, cur0 = T.cur0;
      T.i++;
      if (T.i >= T.seq.length) { vecDone(); return; }
      const S = T.seq[T.i];
      S.t0 = tDev; S.vp = []; S.q = []; S.p0 = (L() && L().counters && L().counters.PNS) || 0;
      const t = { mode: dev().leads.A ? 'DDD' : 'VVI', lowerRate: c.rate, modeSwitch: false, pav: 100, sav: 100, lvPacePolarity: S.v.k, lvOutput: { volts: S.volts, pw: c.pw }, crtPace: S.crt, vvDelay: S.vv };
      for (const o of ['A', 'V']) if (cur0[OUT[o]]) t[OUT[o]] = { ...cur0[OUT[o]] };
      T.temp = t; setTemp(t); render();
    }
    function vecStep(d) {
      const T = st.test, S = T.seq && T.seq[T.i]; if (!S) return;
      for (const m of d.m) if (m.code === 'VP' && m.t > S.t0) S.vp.push(m.t);
      if (d.qrs && S.vp.length >= 2 && d.qrs.on >= S.vp[1] - 5 && !S.q.some((q) => q.on === d.qrs.on)) S.q.push(d.qrs);
      const pns = ((L() && L().counters && L().counters.PNS) || 0) > S.p0;
      const enough = S.vp.length >= S.n && (S.what === 'pns' || S.q.length >= S.n - 1);
      if (!enough && tDev - S.t0 < 7000) return;
      const med = S.q.length ? S.q.map((q) => q.dur).sort((a, b) => a - b)[S.q.length >> 1] : null;
      if (S.what === 'qrs') S.v.qrs = med; else if (S.what === 'pns') S.v.pns = pns; else S.r.qrs = med;
      vecNext(d);
    }
    function vecDone() {
      const T = st.test; setTemp(null);
      T.phase = 'done'; st.done.lvauto = true;
      const o = (st.tests.L = st.tests.L || {});
      if (T.vv) { o.vv = T.vv.res.map((r) => ({ ...r })); const b = T.vv.res.filter((r) => r.qrs !== null).sort((a, b2) => a.qrs - b2.qrs)[0]; T.vv.best = b ? b.vv : null; render(); return; }
      const safe = (v) => v.thr !== null && !v.nocap && (!v.pns || (v.pnsThr !== null && v.pnsThr - v.thr >= 2));
      const sc = (v) => (v.qrs || 250) + 8 * v.thr, ok = T.vec.filter(safe).sort((a, b) => sc(a) - sc(b));
      T.best = ok.length ? ok[0].name : null;
      o.vec = T.vec.map((v) => ({ name: v.name, thr: v.nocap ? null : v.thr, imp: v.imp, pns: v.pns, pnsThr: v.pns ? v.pnsThr : null, qrs: v.qrs })); o.best = T.best;
      // (the programmed vector's threshold counts as today's LV threshold)
      const pv = T.vec.find((v) => v.k === String(T.cur0.lvPacePolarity || 'D1-M2'));
      if (pv && pv.thr !== null && !pv.nocap) { o.thr = { v: pv.thr, pw: T.cfg.pw, t: tDev, pol: pv.name }; st.done.thrL = true; }
      render();
    }
    function vecRender(B, d) {
      const T = st.test, c = T.cfg;
      let h = `<div class="thd"><button type="button" class="back" id="pgBack" aria-label="Back to Summary">‹</button><b>LV vector test${T.vv ? ' · V-V timing' : ''}</b></div>`;
      const row = (v, act) => `<tr${T.best === v.name && !T.vv ? ' class="best"' : ''}><td>${esc(v.name)}${T.best === v.name ? ' <span class="ftag">best</span>' : ''}</td><td class="v">${v.nocap ? '<small>no capture</small>' : v.thr === null ? '' : `${v.thr.toFixed(2)} V <small>@ ${(T.cfg.pw || 0.4).toFixed(2)} ms</small>`}</td><td class="v">${v.imp} Ω</td>`
        + `<td class="v">${v.nocap ? '–' : v.pns === null ? '…' : v.pns ? `<b class="warn">${v.pnsThr !== null ? v.pnsThr.toFixed(2) + ' V' : 'yes'}</b>` : 'none'}</td><td class="v">${v.qrs === null ? (v.nocap ? '–' : '…') : v.qrs + ' ms'}</td>${act ? `<td class="v">${v.nocap ? '' : `<button type="button" class="btn sm" data-use="${esc(v.name)}">Use</button>`}</td>` : ''}</tr>`;
      const head = (act) => `<table class="eps vec"><thead><tr><th>Vector</th><th class="v">Thr</th><th class="v">Imp</th><th class="v">PNS</th><th class="v">QRS</th>${act ? '<th></th>' : ''}</tr></thead><tbody>`;
      if (T.phase === 'setup') {
        const keys = ['volts', 'pw', 'rate'], nm = { volts: 'Phrenic check at', pw: 'Pulse width', rate: 'Test rate' }, un = { volts: 'V', pw: 'ms', rate: '/min' };
        h += `<p class="note">All 8 LV pacing vectors in turn: capture threshold, pacing impedance, phrenic nerve stimulation (LV pulses at the check output) and the paced QRS width (biventricular). About 30 s.</p>
          <div class="tgrid">${keys.map((k) => `<button type="button" data-tk="${k}"><small>${nm[k]}</small><span>${esc(fmt(c[k], un[k]))} ${un[k]}</span></button>`).join('')}</div>
          <div class="row2"><button class="btn pri" type="button" id="pgStart">Start</button></div>`;
      } else if (T.phase === 'run') {
        const S = T.seq[T.i] || {}, n = T.vv ? T.seq.length : T.vec.filter((v) => !v.nocap).length, k = T.vv ? T.i + 1 : Math.floor(T.i / 2) + 1;
        h += `<div class="cap" style="margin:6px 0 2px">${T.vv ? `Timing ${k} of ${n}: ${esc(T.vv.name)}, ${vvLbl(S.vv)}` : `Vector ${k} of ${n}: <b>${esc(S.v ? S.v.name : '')}</b>, ${S.what === 'pns' ? `LV only at ${S.volts} V (phrenic check)` : `biventricular at ${S.volts} V (QRS)`}`}</div>`;
        h += T.vv ? `${head(false).replace('<th class="v">Thr</th><th class="v">Imp</th><th class="v">PNS</th>', '').replace('Vector', 'LV–RV')}${T.vv.res.map((r) => `<tr><td>${vvLbl(r.vv)}</td><td class="v">${r.qrs === null ? '…' : r.qrs + ' ms'}</td></tr>`).join('')}</tbody></table>` : `${head(false)}${T.vec.map((v) => row(v, false)).join('')}</tbody></table>`;
        h += `<div class="row2"><button class="btn" type="button" id="pgStop">Stop</button></div>`;
      } else {
        if (T.vv) {
          h += `<p class="note">${esc(T.vv.name)} · biventricular: the paced QRS at each LV–RV delay.</p>${head(true).replace('<th class="v">Thr</th><th class="v">Imp</th><th class="v">PNS</th>', '').replace('Vector', 'LV–RV')}${T.vv.res.map((r) => `<tr${T.vv.best === r.vv ? ' class="best"' : ''}><td>${vvLbl(r.vv)}${T.vv.best === r.vv ? ' <span class="ftag">narrowest</span>' : ''}</td><td class="v">${r.qrs === null ? '–' : r.qrs + ' ms'}</td><td class="v">${r.qrs === null ? '' : `<button type="button" class="btn sm" data-vv="${r.vv}">Use</button>`}</td></tr>`).join('')}</tbody></table>
            <div class="row2">${T.vv.solo ? '' : '<button class="btn" type="button" id="pgVecBack">Vectors</button>'}<button class="btn pri" type="button" id="pgDone">Done</button></div>`;
        } else {
          h += `${head(true)}${T.vec.map((v) => row(v, true)).join('')}</tbody></table>
            <p class="note">PNS: phrenic nerve stimulation at ${c.volts} V (its threshold shown). ${T.best ? `Best: <b>${esc(T.best)}</b>, no phrenic stimulation within 2 V of capture, the narrowest QRS for its threshold.` : 'No vector is free of phrenic stimulation with a 2 V margin.'} Use sets the vector and an output of twice its threshold, waiting to be programmed.</p>
            <div class="row2">${T.best || T.vec.some((v) => !v.nocap) ? `<button class="btn" type="button" id="pgVV">V-V timing${T.pick ? ' · ' + esc(T.pick) : T.best ? ' · ' + esc(T.best) : ''}</button>` : ''}<button class="btn pri" type="button" id="pgDone">Done</button></div>`;
        }
      }
      B.innerHTML = h;
      const on = (id, f) => { const b = el.querySelector('#' + id); if (b) b.onclick = f; };
      $('pgBack').onclick = () => { stopTest(); st.sub = null; st.tab = 'Summary'; render(); };
      B.querySelectorAll('[data-tk]').forEach((td) => { td.onclick = () => { const k = td.dataset.tk, nm = { volts: 'Phrenic check at', pw: 'Pulse width', rate: 'Test rate' }[k], un = { volts: 'V', pw: 'ms', rate: '/min' }[k]; drum(nm, un, testOpts('lvauto', k, 'L', c), c[k], null, (v) => { c[k] = v; render(); }); }; });
      on('pgStart', startTest);
      on('pgStop', () => { setTemp(null); if (T.vv && T.vv.solo) { st.test = null; st.sub = null; st.tab = 'Summary'; render(); return; } T.phase = T.vv ? 'done' : 'setup'; if (T.vv) { T.vv = null; T.phase = 'done'; } render(); });
      on('pgDone', () => { st.test = null; st.sub = null; st.tab = 'Summary'; render(); });
      on('pgVecBack', () => { T.vv = null; render(); });
      on('pgVV', () => { const nm = T.pick || T.best || T.vec.find((v) => !v.nocap).name; T.vv = { name: nm }; T.phase = 'run'; startTest(); });
      B.querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => {
        const v = T.vec.find((x) => x.name === b.dataset.use), out = VOLTS.find((x) => x >= 2 * v.thr) || 7.5;
        st.pend.lvPacePolarity = v.name; st.pend.lvVolts = out; T.pick = v.name;
        render();
      }; });
      B.querySelectorAll('[data-vv]').forEach((b) => { b.onclick = () => { st.pend.vvDelay = vvLbl(+b.dataset.vv); render(); }; });
    }
    // capture lost: the programmed output comes back at once; the last 5 s of EGM, to tap the first pulse that did not capture
    function captureLost() {
      const T = st.test; setTemp(null);
      T.phase = 'pick'; T.strip = grab(Math.max(0, tDev - 5000), 5000); T.sel = null;
      const code = T.cfg.ch === 'A' ? 'AP' : 'VP', inStrip = T.strip.m.filter((m) => m.code === code && T.pv.has(m.t));
      T.sel = null; T.cands = inStrip;
      render();
    }
    function finishTest(per) {
      const T = st.test; if (T.phase === 'run') setTemp(T.hold ? { mode: dev().leads.A ? 'ODO' : 'OVO' } : null);   // (still held: pacing stays off until released)
      T.phase = 'done'; T.res = per; st.done[T.kind === 'thr' ? 'thr' + T.cfg.ch : T.kind] = true;
      for (const ch in per) {
        const r = per[ch], o = (st.tests[ch] = st.tests[ch] || {});
        if (r.v !== null) o[T.kind] = { v: r.v, pw: r.pw || 0.4, t: tDev, pol: T.kind === 'thr' ? T.cfg.pol : T.kind === 'sense' ? (ch === 'A' ? T.cfg.apol : T.cfg.vpol) : null };
        else if (r.low) o[T.kind] = { v: r.low, pw: T.cfg.pw, t: tDev, below: true };
      }
      render();
    }
    function stopTest() { if (st.test && st.test.phase === 'run') setTemp(null); st.test = null; }
    // the picked strip: the EGMs and markers, each tested pulse's output beside its marker; the chosen one ringed
    function drawPick() {
      const T = st.test, cvs = $('pgPick'); if (!cvs || !T.strip) return;
      drawStrip(cvs, T.strip, null, { noOnset: true, pv: T.pv, sel: T.sel });
    }
    function testRender(B, d) {
      if (st.test.kind === 'lvauto') return vecRender(B, d);
      const T = st.test, c = T.cfg, name = { thr: 'Threshold test', sense: 'Sensing test', imp: 'Impedance test', hv: 'Shock impedance test' }[T.kind], chs = testChs();
      const wave = (ch) => ch === 'A' ? 'P' : 'R';
      // (round 33, the author: each phase fits a phone screen without scrolling: one header line, the settings as a grid)
      let h = `<div class="thd"><button type="button" class="back" id="pgBack" aria-label="Back to Summary">‹</button><b>${name}${T.kind === 'thr' ? ' · ' + CHN[c.ch] : ''}</b>${T.phase === 'pick' ? '<span>Tap where capture is lost</span>' : ''}</div>`;
      if (T.phase === 'setup') {
        const keys = T.kind === 'thr' ? ['ch', 'mode', 'rate', 'volts', 'pw', 'pol', 'beats'].concat(c.mode === 'DDD' ? ['av'] : []) : ['mode', 'rate'].concat(c.mode === 'DDD' ? ['av'] : [], d.leads.A && c.mode !== 'VVI' ? ['apol'] : [], c.mode !== 'AAI' ? ['vpol'] : []);
        h += `<div class="tgrid">${keys.map((k) => `<button type="button" data-tk="${k}"><small>${NAMES[k]}</small><span>${k === 'ch' ? CHN[c[k]] : esc(fmt(c[k], UNITS[k]))}${UNITS[k] && k !== 'ch' ? ' ' + UNITS[k] : ''}</span></button>`).join('')}</div>
          ${T.kind === 'sense' ? `<div class="row2"><button class="btn hold${T.hold ? ' on' : ''}" type="button" id="pgHold">${T.hold ? 'Pacing suppressed: release to pace' : 'Hold to suppress pacing'}</button></div>` : ''}<div class="row2"><button class="btn pri" type="button" id="pgStart">Start</button></div>`;
      } else if (T.phase === 'run') {
        if (T.kind === 'thr') h += `<div class="big">${T.volts.toFixed(2)}<small> V</small></div><div class="cap">${c.pw.toFixed(1)} ms · ${esc(c.pol)} · ${c.mode} ${c.rate}/min · step 0.25 V every ${c.beats} pulses</div>
          ${T.atMin ? '<p class="note">The lowest output. Capture lost, or kept down to here?</p>' : ''}<div class="row2">${T.atMin ? `<button class="btn" type="button" id="pgKept">Capture kept at ${T.volts.toFixed(2)} V</button>` : ''}<button class="btn warn" type="button" id="pgLost">Capture lost</button></div>`;
        else if (T.kind === 'sense') h += `<div class="big">${chs.map((ch) => `${wave(ch)} ${T.amps[ch].length ? T.amps[ch][T.amps[ch].length - 1].toFixed(1) : '--'}`).join('<small> mV &nbsp; </small>')}<small> mV</small></div><div class="cap">${c.mode} ${c.rate}/min · ${chs.map((ch) => `${Math.min(3, T.amps[ch].length)} of 3 ${wave(ch)} waves`).join(' · ')}</div><div class="row2"><button class="btn" type="button" id="pgStop">Stop</button></div>`;
        else h += `<div class="big">…</div><div class="cap">${T.kind === 'hv' ? 'A painless test pulse through the shock coil' : `Measuring the pacing impedance${chs.length > 1 ? 's' : ''}`}</div>`;
      } else if (T.phase === 'pick') {
        const s = T.cands.find((m) => m.t === T.sel), v = s ? Math.round((T.pv.get(s.t) + c.step) * 100) / 100 : null;
        h += `<canvas class="strip pick" id="pgPick"></canvas>
          <div class="pickres">${s ? `Lost at <b>${T.pv.get(s.t).toFixed(2)} V</b>: threshold <b>${v.toFixed(2)} V @ ${c.pw.toFixed(1)} ms</b>` : (T.cands.length ? 'No pulse chosen yet.' : 'No tested pulses in the last 5 s.')}</div>
          <div class="row2"><button class="btn" type="button" id="pgAgain">Back</button><button class="btn pri" type="button" id="pgUse"${s ? '' : ' disabled'}>Save threshold</button></div>`;
      } else {
        const unit = { thr: 'V', sense: 'mV', imp: 'Ω', hv: 'Ω' }[T.kind], lab = (ch) => ({ thr: 'Capture threshold', sense: wave(ch) + ' wave', imp: 'Pacing impedance', hv: 'Shock impedance' }[T.kind]);
        for (const ch in T.res) {
          const r = T.res[ch];
          h += r.v !== null ? `<div class="res"><span>${CHN[ch]} · ${lab(ch)}</span><br><b>${T.kind === 'imp' || T.kind === 'hv' ? r.v : r.v.toFixed(T.kind === 'sense' ? 1 : 2)} ${unit}</b>${T.kind === 'thr' ? ` <span class="cap">@ ${r.pw.toFixed(1)} ms</span>` : T.kind === 'hv' ? ` <span class="cap">${r.v >= 20 && r.v <= 100 ? 'normal' : 'out of range'} (20–100 Ω)</span>` : ''}</div>`
            : `<div class="res none">${CHN[ch]} · ${T.kind === 'sense' ? wave(ch) + ' wave: ' : ''}${esc(r.why)}</div>`;
        }
        h += `<div class="row2">${T.kind !== 'imp' && T.kind !== 'hv' ? `<button class="btn" type="button" id="pgAgain">${T.kind === 'thr' ? 'Back' : 'Test again'}</button>` : ''}<button class="btn pri" type="button" id="pgDone">Done</button></div>`;
      }
      B.innerHTML = h;
      $('pgBack').onclick = () => { stopTest(); st.sub = null; st.tab = 'Summary'; render(); };
      B.querySelectorAll('[data-tk]').forEach((td) => {
        td.onclick = () => {
          const k = td.dataset.tk, vals = testOpts(T.kind, k, c.ch, c);
          drum(NAMES[k], UNITS[k], vals, c[k], null, (v) => { c[k] = v; if (k === 'step' && v === 0.1) c.volts = Math.min(5, Math.ceil(c.volts * 2 - 1e-9) / 2); if (k === 'ch') { const m = testOpts(T.kind, 'mode', v); if (!m.includes(c.mode)) c.mode = m[0]; const V0 = view((L() && L().set) || dev().cfg); c.pol = v === 'A' ? V0.aPacePolarity : v === 'L' ? V0.lvPacePolarity : V0.vPacePolarity; } render(); }, k === 'ch' ? (v) => CHN[v] : null);
        };
      });
      const on = (id, f) => { const b = el.querySelector('#' + id); if (b) b.onclick = f; };
      on('pgStart', startTest); on('pgStop', () => { stopTest(); st.test = { ...T, phase: 'setup' }; st.test.cfg = c; render(); });
      // (the sensing test: press and hold to stop pacing, ODO or OVO, to see the patient's own rhythm and its waves; release
      // to pace again; the author, 2026-12-18: on the set-up page only, before the test, not while it runs or on its result)
      const hb = $('pgHold');
      if (hb) {
        hb.oncontextmenu = (e) => e.preventDefault();
        // (the author, 2026-12-19: on a phone it acted as a plain button. The button is now changed in place, not redrawn under
        // the finger, and only lifting the finger (or the mouse) releases it: a pointercancel, which a phone can send during a
        // long press, no longer does)
        const look = (on) => { hb.classList.toggle('on', on); hb.textContent = on ? 'Pacing suppressed: release to pace' : 'Hold to suppress pacing'; };
        const EV = ['pointerup', 'touchend', 'touchcancel', 'mouseup', 'blur'];
        const down = (e) => {
          if (e.cancelable) e.preventDefault(); if (T.hold || T.phase !== 'setup') return;
          T.hold = true; setTemp({ mode: dev().leads.A ? 'ODO' : 'OVO' }); look(true);
          const up = () => { EV.forEach((k) => removeEventListener(k, up)); if (!T.hold) return; T.hold = false; if (st.test === T && T.phase === 'setup') setTemp(null); if (st.test === T) { const h = $('pgHold'); if (h === hb) look(false); else render(); } };
          EV.forEach((k) => addEventListener(k, up));
        };
        hb.onpointerdown = down; hb.addEventListener('touchstart', down, { passive: false });
      }
      on('pgKept', () => finishTest({ [c.ch]: { v: null, why: `Capture was kept down to ${T.volts.toFixed(2)} V: the threshold is below that.`, low: T.volts } }));
      on('pgLost', captureLost); on('pgAgain', () => { st.test = { kind: T.kind, phase: 'setup', cfg: c }; render(); });
      on('pgDone', () => { st.test = null; st.sub = null; st.tab = 'Summary'; render(); });
      if (T.phase === 'pick') {
        const cvs = $('pgPick');
        requestAnimationFrame(drawPick);
        cvs.onclick = (e) => {
          const r = cvs.getBoundingClientRect(), x = e.clientX - r.left, n = T.strip.A.length;
          let best = null, bd = 30;
          for (const m of T.cands) { const dx = Math.abs((m.t - T.strip.t0) / n * r.width - x); if (dx < bd) { bd = dx; best = m; } }
          if (best) { T.sel = best.t; render(); }
        };
        on('pgUse', () => { const v = Math.round((T.pv.get(T.sel) + c.step) * 100) / 100; finishTest({ [c.ch]: { v, pw: c.pw } }); });
      }
    }
    // an episode list; an episode's EGM (2 s before its onset to 4 s after) opens in place
    function subRender(B, d) {
      const S = st.sub, names = { vhr: 'High ventricular rate', ahr: 'High atrial rate', ms: 'Mode switch' };
      if (S.k === 'test') return testRender(B, d);
      if (S.k === 'zone') return zoneRender(B, d);
      if (S.k === 'icdeps') return icdEpsRender(B, d);
      const when = (e) => (e.past ? agoTxt(e.ago) : dur(tDev - e.t) + ' ago'), meta = (e) => `${e.past || e.end ? dur(epLen(e)) : 'ongoing'}${e.max ? ' · max ' + Math.round(e.max) + '/min' : ''}`;
      const box = (e) => `<button type="button" class="repck${e.rep ? ' on' : ''}" data-rep="${st.eps.indexOf(e)}" aria-pressed="${!!e.rep}"><i></i>Report</button>`;
      if (S.k === 'eps') {
        // (the author, 2026-12-16: the EGMs of three episodes per type, the longest, the fastest and the most recent; the rest
        // metadata only. One list, newest first, every EGM closed: an episode with an EGM has a small tracing icon and opens
        // its EGM in place when tapped. The tech ticks the EGMs that go in the report.)
        const E = st.eps.filter((e) => e.type === S.type), F = featured(S.type), L0 = E.slice().sort((a, b) => recency(b) - recency(a));
        const nF = F.filter((e) => e.strip).length, icon = '<svg class="trc" viewBox="0 0 24 14" aria-hidden="true"><path d="M1 8h5l2-6 3 11 3-9 2 4h7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
        const row = (e) => {
          const i = st.eps.indexOf(e), has = F.includes(e) && !!e.strip, open = has && S.open === i;
          const tags = F.includes(e) ? (e.feat || []).map((t) => `<span class="ftag">${t}</span>`).join('') + (has && !e.viewed ? '<span class="new">not reviewed</span>' : '') : '';
          return `<tr class="${has ? 'tap' : ''}${open ? ' open' : ''}"${has ? ` data-i="${i}" aria-expanded="${open}"` : ''}><td>${tags ? tags + '<br>' : ''}${when(e)}<br><small>${meta(e)}</small></td><td class="v">${has ? `<span class="egmic${e.viewed ? ' seen' : ''}">${icon}</span>` : F.includes(e) ? '<small>recording</small>' : ''}</td></tr>`
            + (open ? `<tr class="egmrow"><td colspan="2"><canvas class="strip" id="pgStrip"></canvas><div class="eph"><span><small>The onset is at 2 s (the dashed line).</small></span>${box(e)}</div></td></tr>` : '');
        };
        B.innerHTML = `<button type="button" class="back" id="pgBack">‹ Summary</button><div class="sect" style="margin-top:0">${names[S.type]} · ${E.length}</div>
          <table class="eps"><tbody>${L0.map(row).join('')}</tbody></table>
          <p class="note">${nF ? 'Tap an episode with EGM to review, check the box to print' : 'No EGMs stored for these episodes.'}</p>`;
        for (const e of E) e.seen = true;   // (reviewed: the Summary's "new" goes; this visit's list keeps its tags)
        B.querySelectorAll('[data-rep]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); const e = st.eps[+b.dataset.rep]; e.rep = !e.rep; render(); }; });
        B.querySelectorAll('tr.tap[data-i]').forEach((r) => { r.onclick = () => { const i = +r.dataset.i; S.open = S.open === i ? -1 : i; if (S.open === i) st.eps[i].viewed = true; render(); }; });
        const oe = S.open >= 0 && st.eps[S.open]; if (oe && $('pgStrip')) requestAnimationFrame(() => { const c = $('pgStrip'); if (c) drawStrip(c, oe.strip); });
      }
      $('pgBack').onclick = () => { st.sub = null; render(); scrBack(); };
    }
    // an ICD zone's episodes, newest first: the therapies in order (the successful one ticked), the cycle length, the
    // duration and the outcome; tapped, the episode's EGM clips open in place (detection, then each therapy)
    function icdEpsRender(B, d) {
      const S = st.sub, E = icdAll().filter((e) => (S.cat ? icdCat(e) === S.cat : e.zone === S.zone && icdCat(e) === 'rx')).sort((a, b) => b.t0 - a.t0);
      const rxName = (r) => (r.k === 'atp' ? `${r.type}${r.charging ? ' while charging' : ''}` : `${r.j} J shock`);
      const chip = (r) => `<span class="ftag${r.success ? ' ok' : r.aborted ? ' no' : ''}">${r.k === 'atp' ? `${r.type}${r.charging ? ' (charging)' : ' ' + r.seq}` : r.aborted ? `${r.j} J aborted` : r.delivered ? `Shock ${r.j} J` : `Charging ${r.j} J`}${r.success ? ' ✓' : ''}</span>`;
      const res = (e) => { if (!e.result) return 'Ongoing'; if (e.svt && !e.result) return e.td ? 'Ongoing' : 'SVT: therapy withheld, ongoing'; if (e.result === 'withheld') return 'SVT: therapy withheld'; if (e.result === 'monitored') return 'Monitored: therapy withheld'; if (e.result === 'ended') return 'Ended before a therapy'; const ok = e.rx.find((r) => r.success); return ok ? `Terminated by ${rxName(ok)}` : 'Terminated'; };
      const icon = '<svg class="trc" viewBox="0 0 24 14" aria-hidden="true"><path d="M1 8h5l2-6 3 11 3-9 2 4h7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>';
      // (the discriminators' readings at the decision; the ones that said SVT in amber)
      const discTxt = (x) => { if (!x) return ''; const p = (o, t) => (o ? (o.svt ? `<i>${t}</i>` : t) : ''); return [p(x.onset, x.onset && `Onset ${x.onset.pct}%`), p(x.stab, x.stab && `Stability ${x.stab.ms} ms`), p(x.av, x.av && `A ${x.av.a} : V ${x.av.v} /min`), p(x.morph, x.morph && `Morphology ${x.morph.n}/${x.morph.of} match`)].filter(Boolean).join(' · '); };
      const row = (e) => {
        const open = S.open === e.t0, C = e.past ? icdPastClips(e) : (st.clips.get(e.t0) || []).filter(Boolean);
        return `<tr class="tap${open ? ' open' : ''}" data-t0="${e.t0}" aria-expanded="${open}"><td>${e.svt || e.rx.length ? (e.svt ? '<span class="ftag no">SVT</span>' : '') + e.rx.map(chip).join('') + '<br>' : ''}${e.past ? agoTxt(e.ago) : dur(tDev - e.t0) + ' ago'}<br><small>${S.cat ? `${e.zone} zone · ` : ''}${e.cl} ms (${Math.round(60000 / e.cl)}/min) · ${e.dur ? dur(e.dur) : 'ongoing'}</small><b class="epres">${res(e)}${e.timeout ? ' (time-out)' : ''}</b>${e.disc ? `<span class="discl">${discTxt(e.disc)}</span>` : ''}</td><td class="v"><span class="egmic${st.icdSeen.has(e.t0) ? ' seen' : ''}">${icon}</span></td></tr>`
          + (open ? `<tr class="egmrow"><td colspan="2">${C.length ? C.map((c, i) => `<div class="clipl">${esc(c.label)}${c.strip ? '' : '<small>not stored</small>'}</div>${c.strip ? `<canvas class="strip" data-c="${i}"></canvas>` : ''}`).join('') + (C.some((c) => c.strip) ? `<div class="eph"><span><small>${st.icdRep.has(e.t0) ? 'Ticked: these EGMs go in the report.' : 'Tick to print these EGMs in the report.'}</small></span><button type="button" class="repck${st.icdRep.has(e.t0) ? ' on' : ''}" data-irep="${e.t0}" aria-pressed="${st.icdRep.has(e.t0)}"><i></i>Report</button></div>` : '') : '<p class="note">Recording…</p>'}</td></tr>` : '');
      };
      B.innerHTML = `<button type="button" class="back" id="pgBack">‹ Summary</button><div class="sect" style="margin-top:0"><span>${S.cat ? `${(ICDCAT.find(([k]) => k === S.cat) || [0, ''])[1]} · ${E.length}` : `<i class="tz-dot" style="background:${ZHEX[zoneIdx(d, S.zone)]}"></i>${S.zone} · therapy delivered · ${E.length}`}</span></div>
        <table class="eps"><tbody>${E.map(row).join('')}</tbody></table>
        <p class="note">Tap an episode to see its EGMs: the detection and each therapy, with the markers (TD/FD detection, SVT withheld, TP ATP pulses, CE charge end, CD shock). Check the box to print.</p>`;
      B.querySelectorAll('[data-irep]').forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); const t0 = +b.dataset.irep; if (st.icdRep.has(t0)) st.icdRep.delete(t0); else st.icdRep.add(t0); render(); }; });
      B.querySelectorAll('tr.tap[data-t0]').forEach((r) => { r.onclick = () => { const t0 = +r.dataset.t0; S.open = S.open === t0 ? null : t0; if (S.open === t0) st.icdSeen.add(t0); render(); }; });
      $('pgBack').onclick = () => { st.sub = null; render(); scrBack(); };
      if (S.open !== null) { const EO = E.find((e) => e.t0 === S.open), C = EO && EO.past ? icdPastClips(EO) : (st.clips.get(S.open) || []).filter(Boolean); requestAnimationFrame(() => B.querySelectorAll('canvas[data-c]').forEach((c) => { const k = C[+c.dataset.c]; if (k && k.strip) drawStrip(c, k.strip, null, { at: k.at }); })); }
    }
    // a strip: the EGMs with their markers below each (as on the live EGM), then lead II. opt.pv: outputs to write beside
    // the pulses' markers (the threshold test); opt.sel: the pulse ringed; opt.noOnset: no dashed onset line
    function drawStrip(c, s, g0, opt = {}) {
      const r = devicePixelRatio || 1, w = g0 ? g0.w : c.clientWidth, h = g0 ? g0.h : c.clientHeight;
      if (!g0) { c.width = w * r; c.height = h * r; }
      const g = g0 ? g0.g : c.getContext('2d'); if (!g0) g.scale(r, r);
      const ox = g0 ? g0.x : 0, oy = g0 ? g0.y : 0, n = s.A.length;
      const rows = [s.lv ? ['L', 8, g0 ? '#1d7a4c' : '#3fbf7f', 0.24, 'LV EGM'] : ['A', 2.5, '#5aa2ff', 0.24, 'A EGM'], ['Am', 0, '', 0.09], ['V', 8, '#ff6b6b', 0.24, 'RV EGM'], ['Vm', 0, '', 0.09], ['II', 1.6, g0 ? '#222' : '#cfd8df', 0.34, 'II']];
      const band = {}; let y = oy;
      // (a single chamber device: no atrial rows; the others share the height)
      const rws = s.noA && !s.lv ? rows.filter((x) => x[0] !== 'A' && x[0] !== 'Am') : rows, fs = rws.reduce((a, x) => a + x[3], 0);
      for (const [k, mv, col, f, name] of rws) {
        const H = h * f / fs; band[k] = { y, H };
        if (mv) {
          const mid = y + H / 2, kk = (H / 2 - 2) / mv; g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); let up = true;
          for (let px = 0; px < w; px++) {
            let lo = Infinity, hi = -Infinity; for (let q = Math.floor(px / w * n); q < Math.floor((px + 1) / w * n); q++) { const v = s[k][q]; if (v === v) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
            if (lo === Infinity) { up = true; continue; } const cl = (v) => Math.max(y + 1, Math.min(y + H - 1, mid - v * kk));
            if (up) { g.moveTo(ox + px, cl(hi)); up = false; } else g.lineTo(ox + px, cl(hi)); g.lineTo(ox + px, cl(lo));
          }
          g.stroke(); g.fillStyle = '#7d8c99'; g.font = '600 10.5px monospace'; g.fillText(name, ox + 6, y + 12);
        }
        y += H;
      }
      g.font = '600 9.5px monospace'; g.lineWidth = 1; st.ax = -1e9; st.ay = 0;
      for (const m of s.m) {
        if (s.lv && m.code[0] !== 'V' && !/^(MS|SW)/.test(m.code)) continue;
        if (!band[markRow(m, s.lv) + 'm']) continue;
        const B = band[markRow(m, s.lv) + 'm'], x = ox + (m.t - s.t0) / n * w, sw = /^(MS|SW)/.test(m.code), on = opt.sel === m.t;
        const col = on ? '#f0b429' : /R$/.test(m.code) && !sw ? '#7d8c99' : sw || icdAmber(m.code) ? (g0 ? '#c98a00' : '#f0b429') : g0 ? '#333' : m.lab === 'LVP' ? '#7fdcaa' : m.code[0] === 'V' ? '#ff9a9a' : '#8ec0ff';
        g.fillStyle = g.strokeStyle = col; g.beginPath(); g.moveTo(x + 0.5, B.y); g.lineTo(x + 0.5, B.y + 5); g.stroke();
        if (icdAmber(m.code) && band.V) { g.textAlign = 'left'; const tx = m.code + (m.lab ? ' ' + m.lab : ''); st.ay = x + 3 < st.ax ? st.ay + 1 : 0; st.ax = x + 7 + g.measureText(tx).width; g.fillText(tx, x + 3, band.V.y + 11 + st.ay * 11); }   // (close events stacked)   // (an ICD event: named at the top of the RV EGM, clear of the beat's own marker)
        else { g.textAlign = 'center'; g.fillText(m.lab || MARKLAB[m.code] || m.code, x, B.y + B.H - 2); }
        if (m.code === 'CD') { g.save(); g.globalAlpha = 0.55; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 0.5, oy); g.lineTo(x + 0.5, oy + h); g.stroke(); g.restore(); }   // (a shock: a line through every row)
        const v = opt.pv && opt.pv.get(m.t);
        if (v !== undefined) {
          g.textAlign = 'left'; g.fillStyle = on ? '#f0b429' : '#e3eaf0'; const txt = v.toFixed(2); g.fillText(txt, x + 9, B.y + B.H - 2);
          if (on) { const x0 = x - 11, x1 = x + 12 + g.measureText(txt).width; g.strokeStyle = '#f0b429'; g.lineWidth = 1.5; g.strokeRect(x0, B.y + 1, x1 - x0, B.H - 2); g.lineWidth = 1; }
        }
      }
      g.textAlign = 'left'; if (opt.noOnset) return; const xo = opt.at != null ? ox + (opt.at - s.t0) / n * w : ox + w / 3; g.setLineDash([4, 4]); g.strokeStyle = '#f0b429'; g.beginPath(); g.moveTo(xo, oy); g.lineTo(xo, oy + h); g.stroke(); g.setLineDash([]);
    }
    // ----- the report: one page (PNG) shared or saved; the session's changes, the tests, the episodes, the settings -----
    function report() {
      const d = dev(); if (!d) return Promise.resolve();
      const V = view((L() && L().set) || d.cfg), S0 = st.session ? st.session.start : V, u = uses(V.mode), chs = Object.keys(d.leads), Ld = L(), c = Ld ? Ld.counters : { AS: 0, AP: 0, VS: 0, VP: 0 };
      const picked = st.eps.filter((e) => e.rep && e.strip);
      // (the tachy episodes ticked: each with its clips, the detection and each therapy)
      const pickedI = d.cfg.icd ? icdAll().filter((e) => st.icdRep.has(e.t0)).sort((a, b) => b.t0 - a.t0).map((e) => ({ e, C: (e.past ? icdPastClips(e) : (st.clips.get(e.t0) || []).filter(Boolean)).filter((c) => c.strip) })).filter((x) => x.C.length) : [];
      const H2 = 1754 + picked.length * 330 + pickedI.reduce((a, x) => a + 44 + x.C.length * 300, 0) + (picked.length || pickedI.length ? 60 : 0);
      const W = 1240, pad = 64, cv2 = document.createElement('canvas'); cv2.width = W; cv2.height = H2;
      const g = cv2.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H2);
      let y = pad;
      const line = (txt, font = '400 24px sans-serif', col = '#1d2a36', dy = 36) => { g.font = font; g.fillStyle = col; g.fillText(txt, pad, y); y += dy; };
      const kv = (k, v) => { g.font = '400 23px sans-serif'; g.fillStyle = '#56636f'; g.fillText(k, pad, y); g.fillStyle = '#1d2a36'; g.font = '600 23px monospace'; g.fillText(v, pad + 430, y); y += 34; };
      line(`ECG Studio · ${d.cfg.icd ? 'ICD' : 'pacemaker'} follow-up (simulated)`, '700 36px sans-serif', '#1d2a36', 48);
      line(`${d.cfg.icd ? d.name : d.name + ' pacemaker'} · ${new Date().toLocaleString()}`, '400 22px sans-serif', '#56636f', 50);
      line('Device', '700 26px sans-serif', '#c2304f', 38);
      kv('Mode', V.mode + (Ld && Ld.adm ? ` (in ${Ld.adm.sub})` : '')); kv('Rates', `${V.lowerRate}${u.track ? '/' + V.upperTrackRate : ''} /min`); kv('Battery', `${batt().eri ? 'ERI (elective replacement)' : yrsTxt(batt().years, true)}, ${batt().volts.toFixed(2)} V`);
      kv('Pacing', chs.map((ch) => `${SHORT[ch]} ${ch === 'A' ? Math.round(c.AP / Math.max(1, c.AP + c.AS) * 100) : Math.round(c.VP / Math.max(1, c.VP + c.VS) * 100)}%`).join('   '));
      if (d.leads.A) kv('AF burden (mode switch)', `${Ld ? (Ld.burden * 100).toFixed(1) : '0.0'}%`);
      y += 10; line('Leads', '700 26px sans-serif', '#c2304f', 38);
      for (const ch of chs) {
        const m = measured(ch), t = (v, today) => today ? v : v + ` (${lastLbl()})`;
        if (ch !== 'L') kv(`${CHN[ch]}: sensing`, t(`${ch === 'A' ? 'P' : 'R'} ${(m.sense !== null ? m.sense : m.lastSense).toFixed(1)} mV`, m.sense !== null));
        kv(`${CHN[ch]}: impedance`, t(`${Math.round(m.imp !== null ? m.imp : m.lastImp)} Ω`, m.imp !== null));
        kv(`${CHN[ch]}: threshold`, t(`${(m.thr !== null ? m.thr : m.lastThr).toFixed(2)} V @ ${(m.thr !== null ? m.thrPw : 0.4).toFixed(1)} ms`, m.thr !== null));
      }
      if (d.cfg.icd) { const hv = st.tests.V && st.tests.V.hv; kv('Shock impedance', hv ? `${hv.v} Ω` : `${hvLast()} Ω (${lastLbl()})`); }
      y += 10; line('Episodes', '700 26px sans-serif', '#c2304f', 38);
      if (d.cfg.icd) {
        const X = icdStats(d);
        for (const z of icdProg(d).zones.slice().reverse()) { const E = X.E.filter((e) => e.zone === z.id); if (E.length) kv(z.id, `${E.length} (${E.filter(epTreated).length} treated, ${E.filter((e) => e.svt && !epTreated(e)).length} withheld as SVT, ${E.filter((e) => e.result === 'monitored').length} monitored)`); }
        kv('ATP', `${X.atp} given, ${X.atpOk} successful`); kv('Shocks', `${X.sh} given, ${X.shOk} successful; lifetime ${X.life}`); kv('Last charge', `${X.charge.s.toFixed(1)} s (${X.charge.j} J, ${X.charge.lbl})`);
      }
      for (const [k, n] of [['vhr', 'High ventricular rate'], ['ahr', 'High atrial rate'], ['ms', 'Mode switch']]) { const E = st.eps.filter((e) => e.type === k); kv(n, `${E.length}${E.length && k !== 'ms' ? ', longest ' + dur(Math.max(...E.map(epLen))) : ''}`); }
      y += 10; line('Changes this session', '700 26px sans-serif', '#c2304f', 38);
      const ch = Object.keys(V).filter((k) => String(V[k]) !== String(S0[k]) && DEF[k]);
      if (!ch.length) line('None', '400 23px sans-serif', '#56636f', 34);
      for (const k of ch) kv(DEF[k][0], `${fmt(S0[k], DEF[k][1])} → ${fmt(V[k], DEF[k][1])} ${DEF[k][1]}`);
      y += 10; line('Programmed settings', '700 26px sans-serif', '#c2304f', 38);
      const keys = ['mode', 'lowerRate'].concat(u.track ? ['upperTrackRate'] : [], u.rr ? ['upperSensorRate'] : [], u.aPace && d.leads.A ? ['aVolts', 'aPw'] : [], u.vPace ? ['vVolts', 'vPw'] : [], u.aSense && d.leads.A ? ['aSens'] : [], u.vSense ? ['vSens'] : [], u.dual && u.m !== 'VDD' ? ['pav'] : [], u.track ? ['sav'] : [], u.dual && u.aSense ? ['pvarp'] : [], u.vSense ? ['vrp'] : [], V.lvVolts != null ? ['crtPace', 'lvVolts', 'lvPw', 'lvPacePolarity', 'vvDelay'] : []);
      for (const k of keys) { if (y > 1700) break; kv(DEF[k][0], `${fmt(V[k], DEF[k][1])} ${DEF[k][1]}`); }
      if (picked.length || pickedI.length) {
        y = Math.max(y, 1754) + 10; line('Episode EGMs', '700 26px sans-serif', '#c2304f', 38);
        for (const { e, C } of pickedI) {
          line(`${e.zone} · ${e.past ? agoTxt(e.ago) : dur(tDev - e.t0) + ' ago'} · ${e.cl} ms (${Math.round(60000 / e.cl)}/min)${e.dur ? ' · ' + dur(e.dur) : ''}${e.result === 'withheld' ? ' · SVT: therapy withheld' : e.result === 'monitored' ? ' · monitored' : ''}`, '600 22px sans-serif', '#1d2a36', 30);
          for (const c of C) { line(c.label, '400 19px sans-serif', '#56636f', 8); drawStrip(null, c.strip, { g, x: pad, y, w: W - 2 * pad, h: 250 }, { at: c.at }); y += 266; }
          y += 10;
        }
        const nm = { vhr: 'High ventricular rate', ahr: 'High atrial rate', ms: 'Mode switch' };
        for (const e of picked) {
          line(`${nm[e.type]} · ${e.past ? agoTxt(e.ago) : dur(tDev - e.t) + ' ago'} · ${dur(epLen(e))}${e.max ? ' · max ' + Math.round(e.max) + '/min' : ''}`, '600 22px sans-serif', '#1d2a36', 12);
          drawStrip(null, e.strip, { g, x: pad, y, w: W - 2 * pad, h: 260 }); y += 280;
        }
      }
      const name = `ECG Studio ${d.cfg.icd ? 'ICD' : 'pacemaker'} report ${new Date().toISOString().slice(0, 10)}.png`;
      return new Promise((res) => cv2.toBlob(res, 'image/png')).then(async (blob) => {
        if (!blob) return;
        const file = new File([blob], name, { type: 'image/png' });
        try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: d.cfg.icd ? 'ICD report' : 'Pacemaker report' }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }).catch(() => {});
    }
    // ----- the drum picker: spin the wheel (a finger scrolls it; a mouse or pen drags or flicks it) -----
    function modal(html, wire) {
      const Mo = $('pgModal'); Mo.hidden = false; Mo.innerHTML = `<div class="mbox">${html}</div>`;
      Mo.querySelectorAll('[data-x]').forEach((b) => { b.onclick = closeModal; });
      Mo.onclick = (e) => { if (e.target === Mo) closeModal(); };
      if (wire) wire(Mo);
    }
    function closeModal() { $('pgModal').hidden = true; }
    function drum(name, unit, vals, now, programmed, onSet, label) {
      let sel = now; const lab = label || ((v) => esc(fmt(v, unit)));
      modal(`<h3>${name}</h3><p class="now">${programmed !== null && programmed !== undefined ? 'Programmed: ' + esc(fmt(programmed, unit)) + (unit ? ' ' + unit : '') : '&nbsp;'}</p><div class="drum"><div class="band"></div><div class="wheel" id="pgWheel">${vals.map((v) => `<button type="button" data-v="${v}">${lab(v)}${unit && !label ? `<small>${unit}</small>` : ''}</button>`).join('')}</div><div class="fade"></div></div><div class="mrow"><button class="btn" type="button" data-x>Cancel</button><button class="btn pri" type="button" id="pkSet">Set</button></div>`);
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
      $('pkSet').onclick = () => { closeModal(); onSet(sel); };
    }
    function picker(k) {
      const d = dev(), [name, unit] = DEF[k], vals = k === 'mode' ? MODES[d.type] : DEF[k][2];
      const programmed = view((L() && L().set) || d.cfg)[k];
      drum(name, unit, vals, cur(k), programmed, (sel) => { if (String(sel) === String(programmed)) delete st.pend[k]; else st.pend[k] = sel; render(); });
    }
    return { results, endSession, show, hide, feed, sample, render, get open() { return st.open; }, get active() { return !!st.session; }, _st: st, get _marks() { return marks; }, get _t() { return tDev; } };
  };
})();
