// The ECG course ("Learn"): lessons played on the simulator's own heart (index.html?learn). The lessons'
// text, steps and questions are in src/learn/lessons.json (edit the text there); the choice strips and the ectopic sites
// in src/learn/strips.json (tools/learn_strips.js). The storyboard's three screen types: half and half (A the heart on top
// and the lesson sheet below; C the same with choices, the heart dimmed; D a graph in the sheet; S paper on top instead
// of the heart: strips or a 12-lead), full model (B the heart large for a tap, one lead along the bottom) and full text
// (E no heart). The heart is driven through window.ECGStudioApp.learn (src/app.js, learnApi).
(function () {
  'use strict';
  if (!/(^|[?&])learn\b/.test(location.search.slice(1))) return;
  const $ = (id) => document.getElementById(id);
  const DATA = JSON.parse($('learn-data').textContent), STR = JSON.parse($('learn-strips').textContent);
  // the final test (unit 14, `test: "final"`): 20 fixed 12-leads from Training's generator, read "as is" with Training's keys
  // (src/learn/final.json: tools/learn_final.js, tools/learn_final_pick.js); every term of Training's vocabulary is offered
  const FIN = JSON.parse($('learn-final').textContent); Object.assign(STR.twelve, FIN.twelve);
  for (const u of DATA.units) if (u.test === 'final') { u.final = true; u.test = FIN.items.map((it) => ({ type: 'read', ask: 'Rhythm and findings?', top: [{ twelve: it.id }], key: it.key, hint: it.hint, explain: it.explain, skills: it.skills })); }
  const KEY = 'ecgstudio.learn';
  // ------------------------------------------------------------------ the purchase (docs/APP.md, "Billing")
  // Lesson 0 and units 1–4 are free; units 5 on (lessons and tests) come with the one purchase that unlocks Training (store
  // product 'training'; the author, 2026-12-08). The same switches as Training (src/training.js): site.json "premium" (the
  // build writes it here), a preview on this device (?key=, src/previewkey.js), in the app what the store says.
  const FREE_UNITS = 4, PREMIUM_LIVE = /*__PREMIUM__*/false;
  const INAPP = !!(window.ECGInApp && window.ECGInApp.active);
  const PREMIUM_KEY = 'ecgstudio.premiumPreview', OWNED_KEY = 'ecgstudio.owned.training', CARD_KEY = 'ecgstudio.learn.card';
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* no storage */ } } };
  { const q = null /* (the old ?premium=1 and ?devices=1 went, the author 2026-12-19: the private ?key=, src/previewkey.js) */; if (q) { ls.set(PREMIUM_KEY, q[1] === '1' ? '1' : null); ls.set(OWNED_KEY, null); } }
  const shop = { app: false, dev: false, ents: {}, prices: {}, store: 'Google Play', account: 'Google account' };
  const preview = () => ls.get(PREMIUM_KEY) === '1';
  const owns = () => !(PREMIUM_LIVE || preview()) || (shop.app ? shop.dev || !!shop.ents.training : preview() && ls.get(OWNED_KEY) === '1');
  const lockedUnit = (u) => !!u && u.id > FREE_UNITS && !owns();
  const webStore = () => !shop.app && !preview();   // (the website: bought in the app)
  const appStore = () => window.ECGInApp.store(), price = () => shop.prices.training || '$9.99';
  const LOCK = '<svg class="lock" viewBox="0 0 24 24" aria-label="locked"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
  document.body.classList.add('learn', 'lay-home');

  // ------------------------------------------------------------------ style
  const CSS = `
body.learn header.top, body.learn #paneEcg, body.learn #divider, body.learn #mTabs, body.learn #controls, body.learn .viewbar, body.learn #mMenu,
body.learn #pane3d > :not(#c3d):not(#labels) { display: none !important; }
body.learn { --lbar: calc(env(safe-area-inset-top, 0px) + 52px); --lh: calc((100% - var(--lbar)) * 0.5); background: var(--bg); }
body.learn #pane3d { position: fixed !important; left: 0; right: 0; top: var(--lbar); bottom: 0; height: auto !important; width: auto !important; flex: none !important; border: 0; border-radius: 0; z-index: 1; }
/* (layout B, a tap on the heart: half and half like A since 2026-12-05, the ask and what it said at the top of the sheet; the
   full-model view did not make the heart larger, the author) */
body.learn.lay-E #pane3d, body.learn.lay-home #pane3d, body.learn.lay-S #pane3d, body.learn.lay-K #pane3d { visibility: hidden; }
body.learn.lay-K { --lh: max(170px, calc(100% - var(--lbar) - var(--lkb, 360px))); }   /* a typed answer: the ECG on top, the answer and keyboard below at their own height */
#learn .l-top { position: fixed; left: 0; right: 0; top: var(--lbar); height: var(--lh); z-index: 1; box-sizing: border-box; padding: 8px 10px; display: none; flex-direction: column; gap: 6px; background: var(--bg); }
body.learn.lay-S #learn .l-top, body.learn.lay-K #learn .l-top { display: flex; }
#learn .l-top canvas { display: block; width: 100%; flex: 1 1 0; min-height: 0; border-radius: 6px; background: #fff; }
#learn .l-top { justify-content: center; }
#learn .l-top canvas.one { flex: 0 1 190px; }
#learn .l-top canvas.zoom { flex: 0 1 300px; }   /* a single strip: a strip's height, centred, not a sheet of empty paper */
/* a 12-lead as in Training: phones swipe between the limb and chest leads (dots below), wide screens show the whole sheet */
#learn .l-12 { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
#learn .l-12v { position: relative; flex: 1 1 auto; min-height: 0; border-radius: 6px; overflow: hidden; background: #fff; touch-action: none; }
#learn .l-12t { position: absolute; inset: 0; width: 200%; display: flex; will-change: transform; }
#learn .l-12t.slide { transition: transform 0.24s cubic-bezier(0.2, 0.7, 0.3, 1); }
#learn .l-12t canvas { width: 50%; height: 100%; flex: none; border-radius: 0; }
#learn .l-12.wide .l-12t { width: 100%; transform: none !important; }
#learn .l-12.wide .l-12t canvas { width: 100%; }
#learn .l-12.wide .l-12t canvas + canvas, #learn .l-12.wide .l-12p { display: none; }
#learn .l-12p { position: relative; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 6px 12px 0; font-size: 11px; color: var(--muted); min-height: 14px; }
#learn .l-12tabs { flex: none; display: flex; gap: 6px; justify-content: center; }
#learn .l-12tabs button { font: 600 13px/1 var(--font-ui); padding: 7px 14px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--raised); color: var(--fg); cursor: pointer; }
#learn .l-12tabs button.on { background: var(--fg); color: var(--bg); border-color: var(--fg); }
#learn .l-12p i { width: 6px; height: 6px; border-radius: 50%; background: #3a4a59; display: inline-block; }
#learn .l-12p i.on { background: var(--fg); }
#learn .l-12p .hint { position: absolute; right: 4px; }
.l-fs { position: fixed; inset: 0; z-index: 60; background: var(--bg); }
.l-fs-in { position: fixed; left: 50%; top: 50%; width: 100vh; width: 100dvh; height: 100vw; transform: translate(-50%, -50%) rotate(90deg); background: #fff; touch-action: none;
  box-sizing: border-box; padding: 0 env(safe-area-inset-bottom, 0px) 0 env(safe-area-inset-top, 0px); }
.l-fs.side .l-fs-in { left: 0; top: 0; width: 100%; height: 100%; transform: none; padding: 0 env(safe-area-inset-right, 0px) 0 env(safe-area-inset-left, 0px); }
.l-fs canvas { width: 100%; height: 100%; display: block; }
.l-fs-x { position: absolute; top: 6px; right: 6px; font: 600 13px/1 var(--font-ui); color: #1d2a36; background: rgba(255,255,255,0.92); border: 1px solid #d3dae1; border-radius: 8px; padding: 7px 10px; cursor: pointer; }
/* typed answers (as in Training): the question and a hint, the answer chips or the suggestions, the field and Submit, the keyboard */
body.learn.lay-K #learn .l-body { padding: 4px 0 0; gap: 6px; overflow-y: auto; }
#learn .l-rq { display: flex; align-items: center; gap: 10px; padding: 0 14px; }
#learn .l-rq p { flex: 1; margin: 0; font: 600 15px/1.3 var(--font-ui); }
#learn .l-rq button { flex: none; font: 600 13px/1 var(--font-ui); padding: 7px 12px; border-radius: 999px; border: 1px solid #f0b429; background: transparent; color: #f0b429; cursor: pointer; }
#learn .l-rq button:disabled { opacity: 0.4; cursor: default; }
#learn .l-modal { position: fixed; inset: 0; z-index: 40; background: rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center; padding: 24px; }
#learn .l-modal-c { max-width: 380px; width: 100%; box-sizing: border-box; padding: 18px 18px 14px; border-radius: 14px; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 10px 40px rgba(0,0,0,0.35); }
#learn .l-modal-c h4 { margin: 0 0 8px; font: 600 12px/1 var(--font-data); text-transform: uppercase; letter-spacing: 0.08em; color: #f0b429; }
#learn .l-modal-c.m-intro h4 { color: var(--accent); }
#learn .l-modal-c p { margin: 0 0 14px; font-size: 15.5px; line-height: 1.4; }
#learn .l-modal-c .l-b { width: 100%; }
#learn .l-aslot { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding: 0 12px; align-items: center; height: 42px; flex: none; }   /* (the answer area line for line as Training's: 42 + 6 + 42 px) */
#learn .l-aslot::-webkit-scrollbar { display: none; }
#learn .l-aslot .prompt { color: var(--muted); font-size: 13px; }
#learn .achip { flex: none; white-space: nowrap; font: 500 13px/1.15 var(--font-ui); padding: 7px 10px; border-radius: 999px; background: var(--raised); border: 1px solid var(--line); color: var(--fg); display: inline-flex; align-items: center; gap: 6px; }
#learn button.achip { cursor: pointer; }
#learn button.achip:disabled { cursor: default; opacity: 1; }
#learn .achip.rhythm { border-color: var(--accent); }
#learn .achip .x { color: var(--muted); font-size: 12px; }
#learn .achip.ok { border-color: #2fb36a; background: rgba(60,196,124,0.14); }
#learn .achip.bad { border-color: #e0303f; background: rgba(255,90,100,0.12); text-decoration: line-through; text-decoration-color: rgba(255,90,100,0.8); }
/* (Training's result chips and legend: partly correct orange, missed dashed, cannot be judged dotted; the tag under the
   strike-through stays plain) */
#learn .achip.part { border-color: #ff9a3d; background: rgba(255,154,61,0.14); }
#learn .achip.miss { border-style: dashed; border-color: #93a3b1; color: var(--muted); background: transparent; }
#learn .achip.info { border-style: dotted; color: var(--muted); background: transparent; }
#learn .l-res .chips .achip { white-space: normal; max-width: 100%; flex: 0 1 auto; }
#learn .achip .atag { font-size: 10.5px; color: var(--muted); text-decoration: none; display: inline-block; }
#learn .l-legend { display: flex; gap: 10px; flex-wrap: wrap; font-size: 11px; color: var(--muted); margin-top: 8px; }
#learn .l-legend span::before { content: ""; display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 4px; vertical-align: -1px; border: 1.5px solid; }
#learn .l-legend .g-ok::before { border-color: #2fb36a; } #learn .l-legend .g-part::before { border-color: #ff9a3d; }
#learn .l-legend .g-miss::before { border-color: #93a3b1; border-style: dashed; } #learn .l-legend .g-bad::before { border-color: #e0303f; }
#learn .l-aslot .sug { white-space: nowrap; padding: 9px 12px; font: 500 14px/1 var(--font-ui); flex: none; border-radius: 8px; border: 1px solid var(--line); background: var(--raised); color: var(--fg); cursor: pointer; }
#learn .l-aslot .sug small { color: var(--muted); font-size: 11.5px; margin-left: 6px; }
#learn .l-frow { display: flex; gap: 8px; margin: 0 12px; flex: none; }
#learn .l-field { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); font-size: 16px; box-sizing: border-box; }
#learn .l-field .typed { white-space: pre; }
#learn .l-field .caret { width: 2px; height: 20px; background: var(--accent); animation: lblink 1s steps(1) infinite; margin-left: -6px; }
#learn .l-field .ph { color: var(--muted); font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@keyframes lblink { 50% { opacity: 0; } }
#learn .l-field.shake { animation: lshake 0.3s; border-color: var(--accent); }
@keyframes lshake { 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } }
#learn .l-frow .l-b { flex: none; padding: 0 16px; height: 42px; min-width: 0; margin: 0; }
#learn .l-kbd { display: flex; flex-direction: column; gap: 7px; padding: 6px 4px calc(env(safe-area-inset-bottom, 0px) + 16px); background: #0f1922; border-top: 1px solid var(--line); }
#learn .l-kbd .row { display: flex; gap: 5px; }
#learn .l-kbd button { flex: 1 1 0; min-width: 0; height: clamp(44px, calc((100vh - 440px) / 4), 56px); padding: 0; border-radius: 6px; background: #24323f; border: 1px solid #2f3f4e; color: var(--fg); font: 500 19px/1 var(--font-ui); text-transform: lowercase; cursor: pointer; touch-action: manipulation; }
#learn .l-kbd button.down { background: #3a4d5f; }   /* (Training's keys: 56 px where the phone is tall enough, the ECG keeping its half) */
#learn .l-kbd .wide { flex: 1.6 1 0; font-size: 14px; text-transform: none; }
#learn .l-kbd .add { color: var(--accent); border-color: rgba(239,91,122,0.6); font-weight: 600; }
#learn .l-kbd .space { flex: 4 1 0; font-size: 14px; color: var(--muted); text-transform: none; }
#learn .l-kbd .fn { flex: 1.5 1 0; font-size: 14px; color: var(--muted); text-transform: none; }
#learn .l-kbd .gap { flex: 7 1 0; }
#learn .l-kbd .khint { color: #f0b429; border-color: rgba(240,180,41,0.55); font-weight: 600; }
#learn .l-res { padding: 4px 14px 10px; }
#learn .l-res h4 { margin: 10px 0 6px; font: 600 11px/1 var(--font-data); text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); }
#learn .l-res .chips { display: flex; flex-wrap: wrap; gap: 6px; }
#learn .l-res .l-text { margin-top: 10px; font-size: 15px; }
@media (min-width: 744px) { #learn .l-kbd, #learn .l-rq, #learn .l-aslot, #learn .l-frow, #learn .l-res { max-width: 720px; margin-left: auto; margin-right: auto; box-sizing: border-box; width: 100%; } #learn .l-frow { padding: 0 14px; } }
body.learn.lay-S #learn .l-choice { padding: 8px 11px; font-size: 14.5px; line-height: 1.3; }
#learn { font: 15px/1.45 var(--font-ui); color: var(--fg); }
#learn .l-bar { position: fixed; left: 0; right: 0; top: 0; height: var(--lbar); box-sizing: border-box; padding: env(safe-area-inset-top, 0px) 10px 0; display: flex; align-items: center; gap: 10px;
  background: var(--surface); border-bottom: 1px solid var(--line); z-index: 5; }
#learn .l-mbar { position: fixed; left: 0; right: 0; top: 0; min-height: var(--lbar); z-index: 5; }
#learn .l-mbar[hidden], #learn .l-bar[hidden] { display: none; }
#learn .l-x { width: 38px; height: 38px; flex: none; border-radius: 19px; border: 1px solid var(--line); background: var(--raised); color: var(--fg); font-size: 20px; line-height: 1; cursor: pointer; }
#learn .l-title { flex: 1; min-width: 0; text-align: center; }
#learn .l-title b { display: block; font: 600 15px/1.2 var(--font-ui); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#learn .l-title span { font: 500 11.5px/1.2 var(--font-data); color: var(--muted); letter-spacing: 0.02em; }
#learn .l-ver { position: absolute; right: 10px; top: calc(env(safe-area-inset-top, 0px) + 2px); font: 500 9px/1 var(--font-data); color: var(--muted); opacity: 0.8; pointer-events: none; }   /* the prototype's version, to tell which one is loaded */
#learn .l-dots { display: flex; gap: 5px; align-items: center; flex: none; }
#learn .l-dots.count { font: 600 13px/1 var(--font-data); color: var(--muted); white-space: nowrap; min-width: 22px; text-align: center; }
#learn .l-prog { position: absolute; left: 0; bottom: -1px; height: 3px; width: 0; background: var(--accent); transition: width 0.25s; pointer-events: none; }   /* the lesson's progress across the whole header (with the screen number, where the dots do not fit) */
#learn .l-sheet { position: fixed; left: 0; right: 0; bottom: 0; top: calc(var(--lbar) + var(--lh)); z-index: 3; background: var(--surface); display: flex; flex-direction: column;
  border-top: 1px solid var(--line); }
body.learn.lay-E #learn .l-sheet, body.learn.lay-home #learn .l-sheet { top: var(--lbar); }
#learn .l-body { flex: 1; min-height: 0; overflow-y: auto; padding: 11px 16px 6px; -webkit-overflow-scrolling: touch; display: flex; flex-direction: column; }
#learn .l-body > * { flex: none; }
#learn .l-media { margin-top: auto; padding-top: 4px; flex: 1 1 auto; display: flex; flex-direction: column; justify-content: flex-end; }   /* strips and graphs at the bottom, filling the space the text leaves */
#learn .l-body > .l-media { flex: 1 1 auto; }
#learn .l-media.l-tw { min-height: 0; padding-top: 0; }
#learn .l-media.l-tw:not(:empty) { min-height: 150px; }   /* never squeezed under the 12-lead (it would cover the question): the sheet scrolls instead */
#learn .l-media .l-12 { min-height: 150px; }
#learn .l-media.l-stack { justify-content: center; }
#learn .l-media.l-stack .l-group { font: 600 13px/1.2 var(--font-display, inherit); margin: 8px 0 0; color: var(--ink, inherit); }
#learn .l-media.l-stack canvas.l-strip, #learn .l-media.l-stack .l-slot { flex: 1 1 48px; min-height: 48px; max-height: 220px; margin: 2px 0 4px; }
#learn .l-media canvas.l-strip, #learn .l-media canvas.l-graph { flex: 1 1 64px; height: auto !important; min-height: 64px; max-height: 300px; margin: 2px 0 4px; }
#learn .l-kind { font: 600 11px/1 var(--font-data); text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); margin-bottom: 6px; }
#learn .l-text { margin: 0 0 8px; font-size: 16px; }
#learn .l-body.tight { padding-top: 8px; }
#learn .l-body.tight .l-kind { margin-bottom: 4px; }
#learn .l-body.tight .l-text, #learn .l-body.tight .l-card-t { font-size: 15px; line-height: 1.38; margin-bottom: 5px; }
#learn .l-body.tight .l-card { font-size: 19px; margin-bottom: 5px; }
#learn .l-body.tight .l-choice { padding: 7px 10px; }
#learn .l-body.tight .l-verdict { margin: 3px 0; }
#learn .l-body.tight .l-media canvas.l-strip, #learn .l-body.tight .l-media canvas.l-graph { min-height: 54px; margin: 1px 0 2px; }
#learn .l-body.tighter .l-text, #learn .l-body.tighter .l-card-t { font-size: 14.5px; line-height: 1.32; }
#learn .l-body.tighter .l-media canvas.l-strip, #learn .l-body.tighter .l-media canvas.l-graph { min-height: 46px; }
#learn .l-text .old { color: var(--muted); }
#learn .l-cap { margin: -4px 0 10px; font: 600 14px/1.3 var(--font-ui); color: var(--fg); }
#learn .l-text span.line { display: block; margin-bottom: 4px; }
#learn .l-note { margin: 0 0 10px; font-size: 13px; color: var(--muted); }
#learn .l-caps { margin: -4px 0 10px; padding: 0; list-style: none; font: 500 14px/1.45 var(--font-ui); color: var(--muted); }
#learn .l-caps li.on { color: var(--fg); font-weight: 600; }
#learn .l-caps.two { display: grid; grid-template-columns: 1fr 1fr; grid-auto-flow: column; column-gap: 14px; }   /* a long list in two columns, to stay in the bottom half */
#learn .l-said { margin: 0 0 8px; font: 600 14px/1.35 var(--font-ui); color: var(--accent); min-height: 1.35em; }
#learn canvas.l-strip, #learn canvas.l-graph { display: block; width: 100%; border-radius: 6px; margin: 4px 0 10px; }
#learn canvas.l-strip { height: 96px; background: #fff; }
#learn canvas.l-graph { height: 150px; background: #0e1820; }
#learn .l-btns { flex: none; display: flex; gap: 10px; padding: 8px 16px calc(env(safe-area-inset-bottom, 0px) + 10px); border-top: 1px solid var(--line); }
#learn .l-btns:empty { display: none; }
#learn button.l-b { font: 600 15px/1 var(--font-ui); padding: 12px 18px; border-radius: 10px; border: 1px solid var(--line); background: var(--raised); color: var(--fg); cursor: pointer; touch-action: manipulation; }
#learn button.l-b.main { margin-left: auto; background: var(--accent); border-color: var(--accent); color: var(--accent-fg); min-width: 120px; }
#learn button.l-b:disabled { opacity: 0.45; cursor: default; }
#learn .l-float { position: fixed; left: 12px; right: 12px; top: calc(var(--lbar) + 10px); z-index: 4; margin: 0 auto; max-width: 520px; box-sizing: border-box; padding: 10px 14px; border-radius: 12px;
  background: rgba(14,22,30,0.88); color: #eef3f7; border: 1px solid rgba(255,255,255,0.14); font: 600 15px/1.35 var(--font-ui); text-align: center; pointer-events: none; }
#learn .l-float small { display: block; font-weight: 500; font-size: 13.5px; margin-top: 4px; color: #ffd166; }
#learn .l-float small.ok { color: #7ee2a8; }
#learn .l-float .l-skip { pointer-events: auto; margin-top: 8px; font: 500 13px/1 var(--font-ui); background: none; border: 1px solid rgba(255,255,255,0.3); color: #dfe7ee; border-radius: 8px; padding: 7px 10px; cursor: pointer; }
#learn .l-body > .l-float { position: static; margin: 0 0 10px; max-width: none; width: auto; padding: 0; border: 0; border-radius: 0; background: none;
  color: var(--fg); font: 600 17px/1.35 var(--font-ui); text-align: left; pointer-events: auto; }
#learn .l-body > .l-float small { font-size: 15px; }
#learn .l-toast { position: fixed; left: 12px; right: 12px; top: calc(var(--lbar) + 10px); z-index: 4; margin: 0 auto; max-width: 420px; padding: 9px 12px; border-radius: 10px;
  background: rgba(14,22,30,0.92); border: 1px solid rgba(255,255,255,0.14); color: #ffd166; font: 500 13.5px/1.35 var(--font-ui); text-align: center; pointer-events: none; }
#learn .l-speed { position: fixed; right: 10px; top: calc(var(--lbar) + var(--lh) - 28px); z-index: 2; font: 600 12px/1 var(--font-data); color: var(--muted);
  background: rgba(11,19,26,0.6); padding: 4px 7px; border-radius: 8px; pointer-events: none; }
body.learn.lay-E #learn .l-speed, body.learn.lay-S #learn .l-speed, body.learn.lay-K #learn .l-speed, body.learn.lay-home #learn .l-speed { display: none; }
#learn .l-dim { position: fixed; left: 0; right: 0; top: var(--lbar); height: var(--lh); background: rgba(8,14,20,0.42); z-index: 2; pointer-events: none; }
#learn .l-rings { position: fixed; inset: 0; pointer-events: none; z-index: 2; }
#learn .l-ring { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; border: 2.5px solid #fff; border-radius: 50%; box-sizing: border-box; box-shadow: 0 0 0 1.5px rgba(0,0,0,0.45), inset 0 0 0 1.5px rgba(0,0,0,0.45); }
#learn .l-ring::after { content: ""; position: absolute; inset: -2px; border-radius: 50%; border: 2px solid #fff; animation: lPulse 1.4s ease-out infinite; }
#learn .l-ring.ok { border-color: #5fd38f; } #learn .l-ring.ok::after { border-color: #5fd38f; }
@keyframes lPulse { from { transform: scale(1); opacity: 0.9; } to { transform: scale(1.5); opacity: 0; } }
#learn .l-choices { display: flex; flex-direction: column; gap: 5px; margin: 2px 0 2px; }
#learn .l-choice { display: block; width: 100%; text-align: left; box-sizing: border-box; padding: 10px 12px; border-radius: 10px; border: 1.5px solid var(--line); background: var(--raised); color: var(--fg);
  font: 500 15px/1.35 var(--font-ui); cursor: pointer; touch-action: manipulation; }
/* full text: a choice that is a strip alone (its letter, then the strip across the row, taller) */
#learn .l-choice.m.only .l-ct { flex: 0 0 auto; }
body.learn.lay-E #learn .l-choice.m canvas { height: 92px; }
#learn .l-choice .l-letter { font: 600 13px/1 var(--font-data); color: var(--muted); margin-right: 6px; }
#learn .l-choice canvas { display: block; width: 100%; height: 78px; margin-top: 8px; border-radius: 5px; background: #fff; }
#learn .l-choice canvas.g { background: #0e1820; height: 70px; }
/* a choice with a strip or graph: one row, the answer on the left, the picture on the right */
#learn .l-choice.m { display: flex; flex-wrap: wrap; align-items: center; column-gap: 8px; padding: 4px 5px 4px 9px; }
#learn .l-choice.m .l-ct { flex: 0 0 31%; font-size: 13.5px; line-height: 1.2; }
#learn .l-choice.m canvas { flex: 1 1 0; min-width: 0; height: 36px; margin: 0; }
#learn .l-choice.m .l-fb { flex: 0 0 100%; }
#learn .l-choice.sel { border-color: var(--accent); }
#learn .l-choice.right { border-color: #2fb36a; background: rgba(47,179,106,0.12); }
#learn .l-choice.wrong { border-color: #e0303f; background: rgba(224,48,63,0.10); }
#learn .l-choice .l-fb { display: block; margin-top: 6px; font-size: 14px; color: var(--muted); }
#learn .l-verdict { font: 600 15px/1.3 var(--font-ui); margin: 6px 0; }
#learn .l-verdict.ok { color: #2fb36a; } #learn .l-verdict.no { color: #e0303f; }
#learn .l-order { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
#learn .l-order button { font: 500 14px/1 var(--font-ui); padding: 10px 12px; border-radius: 18px; border: 1.5px solid var(--line); background: var(--raised); color: var(--fg); cursor: pointer; }
#learn .l-order button:disabled { opacity: 0.35; }
#learn .l-seq { min-height: 40px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px; border: 1.5px dashed var(--line); border-radius: 10px; margin: 6px 0; }
#learn .l-seq span { font: 500 13.5px/1 var(--font-ui); padding: 7px 9px; border-radius: 14px; background: var(--accent); color: var(--accent-fg); }
#learn .l-seq span.no { background: #e0303f; color: #fff; } #learn .l-seq span.ok { background: #2fb36a; color: #fff; }
#learn .l-home h2 { font: 600 24px/1.15 var(--font-display); margin: 4px 0 12px; }
#learn .l-home h2 .ecg { color: #f0b429; } #learn .l-home h2 .heart { color: var(--accent); }
#learn .l-home p.sub { color: var(--muted); margin: 0 0 16px; font-size: 14px; }
#learn .l-unit { margin: 0 0 18px; }
#learn .l-unit h3 { font: 600 13px/1.2 var(--font-data); color: var(--muted); text-transform: uppercase; letter-spacing: 0.06em; margin: 0 0 8px; }
#learn .l-row { display: flex; align-items: center; gap: 12px; width: 100%; box-sizing: border-box; text-align: left; padding: 12px 14px; margin: 0 0 7px; border-radius: 10px; border: 1px solid var(--line);
  background: var(--raised); color: var(--fg); font: 500 15px/1.3 var(--font-ui); cursor: pointer; }
#learn .l-row .n { font: 600 13px/1 var(--font-data); color: var(--muted); width: 30px; flex: none; }
#learn .l-row .t { flex: 1; }
#learn .l-row .s { font: 600 12px/1 var(--font-data); color: var(--muted); }
#learn .l-row .s.done { color: #2fb36a; }
#learn .l-row.test { border-style: dashed; }
/* the lesson list's progress (the author, 2026-12-06): a Continue card at the top (the lesson in progress at its screen, or
   the next lesson), a ring on each unit's heading (lessons and test done), finished units folded to one line */
#learn .l-cont { display: block; width: 100%; box-sizing: border-box; text-align: left; margin: 0 0 22px; padding: 14px 16px 16px; border-radius: 14px; border: 1px solid rgba(239,91,122,0.55); background: linear-gradient(135deg, rgba(239,91,122,0.16), rgba(240,180,41,0.06)); color: var(--fg); cursor: pointer; font: inherit; }
#learn .l-cont .k { font: 600 11.5px/1 var(--font-data); letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); }
#learn .l-cont .tt { display: flex; align-items: center; gap: 10px; margin: 8px 0 4px; font: 600 19px/1.2 var(--font-display); }
#learn .l-cont .tt span { flex: 1; }
#learn .l-cont .go { flex: none; width: 36px; height: 36px; border-radius: 50%; background: var(--accent); color: #12161b; display: grid; place-items: center; font-size: 15px; }
#learn .l-cont .w { font: 500 12.5px/1.2 var(--font-data); color: var(--muted); }
#learn .l-cont .bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,0.08); margin-top: 10px; overflow: hidden; }
#learn .l-cont .bar i { display: block; height: 100%; border-radius: 3px; background: var(--accent); }
#learn .l-unit h3 { display: flex; align-items: center; gap: 10px; }
#learn .l-unit h3 .ut { flex: 1; }
#learn .l-uring { flex: none; display: inline-flex; align-items: center; gap: 6px; font: 600 11.5px/1 var(--font-data); color: var(--muted); letter-spacing: 0; }
#learn .l-uring svg { width: 22px; height: 22px; transform: rotate(-90deg); }
#learn .l-uring circle { fill: none; stroke-width: 3.2; }
#learn .l-uring .bg { stroke: rgba(255,255,255,0.1); } #learn .l-uring .fg { stroke: var(--accent); stroke-linecap: round; }
#learn .l-uring.full .fg { stroke: #2fb36a; } #learn .l-uring.full { color: #2fb36a; }
#learn .l-unit.fold h3 { margin: 0; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); cursor: pointer; }
#learn .l-unit.fold .l-row { display: none; }
#learn .l-unit h3 .chev { flex: none; color: var(--muted); font-size: 12px; }
#learn .l-score { font: 600 40px/1 var(--font-display); margin: 8px 0 4px; }
/* the final test's score by skill (Training's four): a name, a bar, the count */
#learn .l-skills { display: grid; gap: 6px; margin: 8px 0 10px; }
#learn .l-skills .r { display: grid; grid-template-columns: 92px 1fr 48px; align-items: center; gap: 8px; font-size: 14px; }
#learn .l-skills .b { height: 8px; border-radius: 4px; background: rgba(255,255,255,.12); overflow: hidden; }
#learn .l-skills .b i { display: block; height: 100%; background: var(--accent); border-radius: 4px; }
#learn .l-skills .v { text-align: right; opacity: .8; font-variant-numeric: tabular-nums; }
#learn .l-miss { margin: 10px 0; padding: 10px 12px; border-radius: 10px; background: var(--raised); border: 1px solid var(--line); font-size: 14px; }
#learn .l-miss button { margin-top: 8px; font: 600 13px/1 var(--font-ui); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); cursor: pointer; }
#learn .l-card { font: 600 21px/1.2 var(--font-display); margin: 0 0 8px; }
#learn .l-card-h { font: 600 11px/1 var(--font-data); text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin: 6px 0 3px; }
#learn .l-card-t { margin: 0 0 4px; font-size: 15px; }
#learn .lock { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; vertical-align: -2px; }
#learn .l-unlock { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 12px; margin: 18px 0 8px; padding: 14px 16px; border-radius: 14px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); cursor: pointer; }
#learn .l-unlock .lock { width: 20px; height: 20px; color: var(--accent); flex: none; }
#learn .l-unlock span { display: flex; flex-direction: column; gap: 4px; } #learn .l-unlock b { font: 600 16px/1.2 var(--font-display); } #learn .l-unlock small { font-size: 12.5px; color: var(--muted); }
#learn .l-pay h2 { font: 600 22px/1.2 var(--font-display); margin: 6px 0 12px; }
#learn .l-pay ul { margin: 0 0 14px; padding-left: 20px; font-size: 15px; line-height: 1.45; } #learn .l-pay li { margin-bottom: 6px; }
#learn .l-pay .price { font-size: 15px; color: var(--muted); } #learn .l-pay .price b { color: var(--fg); font-size: 20px; }
#learn .l-pay .note { font-size: 13px; color: var(--muted); }
#learn .l-restore { all: unset; cursor: pointer; color: var(--muted); font-size: 14px; text-decoration: underline; padding: 6px 0; }
@media (min-width: 900px) and (orientation: landscape) and (pointer: fine) {
  body.learn { --lh: auto; --lw: 58%; }
  body.learn #pane3d { right: auto; width: var(--lw) !important; height: auto; bottom: 0; }
  body.learn.lay-C { --lw: 36%; }
  body.learn.lay-D { --lw: 50%; }
  #learn .l-sheet, body.learn.lay-B #learn .l-sheet { top: var(--lbar); left: var(--lw); border-top: 0; border-left: 1px solid var(--line); }
  body.learn.lay-E #learn .l-sheet, body.learn.lay-home #learn .l-sheet { left: 0; }
  body.learn.lay-E #learn .l-body, body.learn.lay-home #learn .l-body { width: 100%; max-width: 760px; margin: 0 auto; box-sizing: border-box; }
  #learn .l-dim { height: auto; bottom: 0; width: var(--lw); }
  #learn .l-top { height: auto; bottom: 0; right: auto; width: var(--lw); padding: 14px; }
  #learn .l-toast { right: auto; width: calc(var(--lw) - 24px); max-width: none; }
  #learn .l-speed { top: auto; bottom: 10px; right: calc(100% - var(--lw) + 10px); }
  #learn .l-float { right: auto; width: calc(var(--lw) - 24px); max-width: none; }
  #learn .l-body { padding: 20px 24px 10px; }
  #learn canvas.l-strip { height: 110px; }
  #learn canvas.l-graph { height: 190px; }
}
@media (prefers-reduced-motion: reduce) { #learn .l-ring::after { animation: none; } }
/* unit 11: the time since the artery blocked, along the bottom of the heart; the 12-lead's lead map (pick the leads) */
#learn .l-time { flex: none; margin: 4px 0 8px; box-sizing: border-box; padding: 7px 14px 8px; border-radius: 12px;
  background: rgba(14,22,30,0.86); border: 1px solid rgba(255,255,255,0.14); color: #eef3f7; font: 600 12px/1.2 var(--font-data); touch-action: none; user-select: none; }
#learn .l-time .tr { display: flex; align-items: center; gap: 10px; }
#learn .l-time .z { color: rgba(238,243,247,0.6); font-weight: 500; white-space: nowrap; }
#learn .l-time .tk { flex: 1; position: relative; height: 6px; border-radius: 3px; background: rgba(255,255,255,0.18); margin: 8px 0; }
#learn .l-time .tk.drag { cursor: pointer; }
#learn .l-time .fl { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; background: var(--accent); }
#learn .l-time .tick { position: absolute; top: -3px; width: 2px; height: 12px; margin-left: -1px; background: rgba(255,255,255,0.35); }
#learn .l-time .kn { position: absolute; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 2px var(--accent); }
#learn .l-time .nw { position: absolute; bottom: 14px; transform: translateX(-50%); white-space: nowrap; color: #fff; font-size: 11.5px; }
#learn .l-time .lb { margin-top: 2px; font: 500 13.5px/1.3 var(--font-ui); color: #ffd166; text-align: center; }
#learn .l-time .lb:empty { display: none; }
body.learn.lay-E #learn .l-time, body.learn.lay-S #learn .l-time, body.learn.lay-K #learn .l-time, body.learn.lay-home #learn .l-time { display: none; }
#learn .l-leads { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 4px 0 8px; }
#learn .l-leads button { font: 600 15px/1 var(--font-data); padding: 11px 0; border-radius: 9px; border: 1.5px solid var(--line); background: var(--raised); color: var(--fg); cursor: pointer; touch-action: manipulation; }
#learn .l-leads button.on { border-color: var(--accent); background: rgba(239,91,122,0.16); }
#learn .l-leads button.right { border-color: #2fb36a; background: rgba(47,179,106,0.16); }
#learn .l-leads button.miss { border-color: #2fb36a; border-style: dashed; }
#learn .l-leads button.wrong { border-color: #e0303f; background: rgba(224,48,63,0.12); text-decoration: line-through; }
@media (max-height: 600px) { #learn .l-leads { gap: 4px; margin: 2px 0 4px; } #learn .l-leads button { padding: 8px 0; } }   /* a small phone (iPhone SE): all three rows above the buttons */
#learn .l-region { display: flex; flex-direction: column; gap: 10px; padding: 4px 14px 10px; overflow-y: auto; min-height: 0; flex: 1 1 auto; }
#learn .l-region .title { font: 400 14px/1.35 var(--font-ui); }
#learn .l-region .title b { font-weight: 600; }
#learn .l-region .acts { display: flex; gap: 8px; flex: none; }
#learn .l-region .acts button { flex: 1; padding: 12px; margin: 0; min-width: 0; }
#learn .l-region .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; flex: none; }
#learn .l-region .grid button { text-align: left; padding: 10px; font: 600 14px/1.1 var(--font-ui); display: flex; gap: 6px; align-items: baseline; border: 1.5px solid var(--line); border-radius: 8px; background: var(--raised); color: var(--fg); cursor: pointer; }
#learn .l-region .grid button small { color: var(--muted); font: 400 11.5px/1 var(--font-data); }
#learn .l-region .grid button[aria-pressed="true"] { background: rgba(255,255,255,0.08); }
@media (min-width: 744px) { #learn .l-region { max-width: 720px; margin-left: auto; margin-right: auto; box-sizing: border-box; width: 100%; } }
#learn .l-regs { display: flex; gap: 6px; align-items: center; flex: none; }
#learn .l-regs button { flex: none; font: 600 13px/1 var(--font-ui); padding: 9px 11px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--raised); color: var(--fg); cursor: pointer; }
#learn .l-regs button.on { color: #12161b; }
/* phones and tablets held sideways: the lessons are for a screen held upright (phones: the author, 2026-12-05; tablets
   too, 2026-12-07: a sideways tablet layout may come later); a full-screen 12-lead may be read sideways */
.upright { position: fixed; inset: 0; z-index: 10000; display: none; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
  background: var(--bg); color: var(--fg); font: 600 17px/1.3 var(--font-ui); text-align: center; padding: 24px; }
.upright small { font: 400 14px/1.4 var(--font-ui); color: var(--muted); max-width: 320px; }
@media (orientation: landscape) and (pointer: coarse) { body.learn .upright { display: flex; } body.learn:has(.l-fs) .upright { display: none; } }
`;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement('div'); root.id = 'learn';
  root.innerHTML = `<div class="l-bar"><button type="button" class="l-x" aria-label="Close">×</button><div class="l-title"><b></b><span></span></div><div class="l-dots" role="img"></div><div class="l-ver"></div><i class="l-prog" hidden></i></div>
<div class="l-top"></div><div class="l-dim" hidden></div><div class="l-rings" aria-hidden="true"></div><div class="l-float" hidden></div><div class="l-speed" aria-hidden="true" hidden></div><div class="l-toast" role="status" hidden></div>
<div class="l-sheet"><div class="l-body"></div><div class="l-btns"></div></div>`;
  document.body.appendChild(root);
  const up = document.createElement('div'); up.className = 'upright'; up.innerHTML = '<svg viewBox="0 0 64 64" width="64" height="64" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="22" y="8" width="20" height="36" rx="3.5"/><path d="M29 39h6"/><path d="M10 40a22 22 0 0 0 16 16"/><path d="M26 50v6h-6"/></svg><div>Turn your device upright</div><small>The lessons are made for a phone or tablet held upright. On a computer they also work sideways.</small>'; document.body.appendChild(up);
  const E = { speed: root.querySelector('.l-speed'), toast: root.querySelector('.l-toast'), title: root.querySelector('.l-title b'), sub: root.querySelector('.l-title span'), dots: root.querySelector('.l-dots'), prog: root.querySelector('.l-prog'), x: root.querySelector('.l-x'),
    dim: root.querySelector('.l-dim'), top: root.querySelector('.l-top'), rings: root.querySelector('.l-rings'), float: root.querySelector('.l-float'), body: root.querySelector('.l-body'), btns: root.querySelector('.l-btns') };
  // (the course's version, to tell which one is loaded: preview links only, not the website or the app)
  root.querySelector('.l-ver').textContent = INAPP || /(^|\.)ecgstudio\.app$/.test(location.hostname) ? '' : DATA.version || '';

  // ------------------------------------------------------------------ progress
  const prog = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })();
  prog.done = prog.done || {}; prog.tests = prog.tests || {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prog)); } catch (e) { /* no storage */ } writeCard(); };

  // ------------------------------------------------------------------ helpers
  // ("The answer is …" continues a sentence: a choice's first word in small letters, unless it is a name or an abbreviation)
  const lowerFirst = (t) => { t = String(t); const w = t.split(/[ ,.]/)[0]; return (w === 'A' || /^[A-Z][a-z]+$/.test(w)) && !['Mobitz', 'Purkinje', 'Wolff', 'Brugada', 'Wellens'].includes(w) ? t[0].toLowerCase() + t.slice(1) : t; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (label, fn, main) => { const b = el('button', `l-b${main ? ' main' : ''}`, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const COLOURS = { gold: [0.99, 0.80, 0.30], teal: [0.25, 0.80, 0.85], violet: [0.66, 0.50, 0.95], green: [0.37, 0.83, 0.56], red: [0.95, 0.35, 0.35] };
  const T = STR.timing;
  const AFTER = { atria50: T.atria50, avnHold: Math.round((T.avn + T.his) / 2) + 10, his: T.his + 3, bundles: T.bundles + 6, fascicles: T.bundles + 14, purkinje: T.qrs + 20,
    septal: T.vector.septal, main: T.vector.main, late: T.vector.late };
  const siteCell = (name) => (typeof name === 'string' && name.startsWith('site:') ? STR.sites[name.slice(5)] : name);
  const allLessons = []; for (const u of DATA.units) for (const l of u.lessons) allLessons.push({ unit: u, lesson: l });

  // ------------------------------------------------------------------ paper drawing (choice strips: fixed samples)
  function paper(ctx, w, h, mm) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    const lines = (step, col, lw) => { ctx.beginPath(); ctx.strokeStyle = col; ctx.lineWidth = lw; for (let x = 0; x <= w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h); } for (let y = h; y >= 0; y -= step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5); } ctx.stroke(); };
    if (mm >= 3) lines(mm, '#f7d3da', 1); lines(5 * mm, '#ec8fa3', 1.2);
  }
  function fit(cv) { const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } return { w, h, dpr }; }
  // range: [min, max] mV shared by the strips shown together, so they are drawn at one gain (10 mm/mV where it fits)
  const stripRange = (ids) => { let lo = -0.3, hi = 0.5; for (const id of ids) if (id && id !== 'flat') for (const v of STR.strips[id].mv) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; };
  // a beat's parts on a unit 4 strip (ms from the strip's start), from the waves the engine marked; the beat shaded is the
  // first whole one (its R two big squares in)
  function partSpan(s, name) {
    const bs = s.beats || [], i = Math.max(0, bs.findIndex((b) => b.r >= 350)), b = bs[i], nx = bs[i + 1];
    if (!b) return null;
    const [q0, q1] = b.q, [t0, t1] = b.t, p = b.p || [q0 - 120, q0 - 60];
    return ({ P: p, PR: [p[1], q0], PRi: [p[0], q0], QRS: b.q, Q: [q0, q0 + 20], R: [q0 + 20, b.r + 15], S: [b.r + 15, q1], ST: [q1, t0], T: [t0, t1],
      STT: [q1, t1], QT: [q0, t1], after: [t1, nx && nx.p ? nx.p[0] : t1 + 150] })[name] || null;
  }
  // opts: label (corner), range, shade (a part's name), count (big squares from one R to the next, how many numbered: true all)
  function drawFixedStrip(cv, id, label, range, opts = {}) {
    const { w, h, dpr } = fit(cv); if (!w) return; const ctx = cv.getContext('2d');
    let s = id === 'flat' ? { ms: 2, mv: new Array(1500).fill(0), lead: '' } : STR.strips[id];
    // (unit 12: zoom, one beat across the whole canvas, from before its P wave to after its T wave, its own gain)
    const zb = opts.zoom && s.beats && s.beats.find((b) => b.r >= 350);
    if (zb) {
      const a = Math.max(0, (zb.p ? zb.p[0] : zb.q[0] - 160) - 100), e = Math.min(s.mv.length * s.ms, zb.t[1] + 160), sh = (v) => v - a;
      s = { ms: s.ms, lead: s.lead, mv: s.mv.slice(Math.round(a / s.ms), Math.round(e / s.ms)), beats: [{ ...zb, r: 400, p: zb.p && zb.p.map(sh), q: zb.q.map(sh), t: zb.t.map(sh) }] };
      range = null;
    }
    const [lo, hi] = range || (zb ? [Math.min(-0.3, ...s.mv), Math.max(0.5, ...s.mv)] : stripRange([id]));
    const win = s.mv.length * s.ms, mm = w / (win * 0.025), g = Math.min(10, (h * 0.86) / ((hi - lo) * mm)), y0 = h / 2 + ((hi + lo) / 2) * g * mm;
    paper(ctx, w, h, mm);
    const X = (t) => t * 0.025 * mm;
    const sp = opts.shade && partSpan(s, opts.shade);
    if (sp) {
      ctx.fillStyle = 'rgba(27,111,224,0.18)'; ctx.fillRect(X(sp[0]), 0, X(sp[1]) - X(sp[0]), h);
      ctx.font = `600 ${12 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.fillStyle = '#1b6fe0'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(opts.shadeLabel || opts.shade.replace('PRi', 'PR').replace('STT', 'ST–T').replace('after', ''), X((sp[0] + sp[1]) / 2), h - 16 * dpr); ctx.textAlign = 'left';
    }
    if (opts.count && s.beats) {
      const bs = s.beats, i = bs.findIndex((b) => b.r >= 350), a = bs[i], b = bs[i + 1];
      if (a && b) {
        const n = Math.round((b.r - a.r) / 200), k = opts.count === true ? n : Math.min(n, opts.count);
        ctx.strokeStyle = '#1b6fe0'; ctx.lineWidth = 2 * dpr;
        for (const r of [a.r, b.r]) { ctx.beginPath(); ctx.moveTo(X(r), 0); ctx.lineTo(X(r), h); ctx.stroke(); }
        ctx.font = `700 ${15 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.fillStyle = '#1b6fe0'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        for (let j = 0; j < k; j++) { const c = a.r + 200 * j + 100; if (c < b.r) ctx.fillText(String(j + 1), X(c), 4 * dpr); }
        ctx.textAlign = 'left';
      }
    }
    // (unit 12: mark 'J': the baseline (the PR segment's level) dashed across the strip, and the J point (the QRS complex's end)
    // of the first whole beat dotted and named, with the ST segment's height above the baseline between them)
    const jb = opts.mark === 'J' && s.beats && s.beats.find((b) => b.r >= 350);
    if (jb) {
      const at = (t) => s.mv[Math.round(t / s.ms)], base = at((jb.p ? jb.p[1] : jb.q[0] - 30) + (jb.q[0] - (jb.p ? jb.p[1] : jb.q[0] - 30)) / 2), jt = jb.q[1], yB = y0 - base * g * mm, yJ = y0 - at(jt) * g * mm;
      ctx.save(); ctx.strokeStyle = '#1b6fe0'; ctx.lineWidth = 1.6 * dpr; ctx.setLineDash([6 * dpr, 5 * dpr]); ctx.beginPath(); ctx.moveTo(0, yB); ctx.lineTo(w, yB); ctx.stroke(); ctx.setLineDash([]);
      ctx.lineWidth = 2.4 * dpr; ctx.beginPath(); ctx.moveTo(X(jt), yB); ctx.lineTo(X(jt), yJ); ctx.stroke();
      ctx.fillStyle = '#1b6fe0'; ctx.beginPath(); ctx.arc(X(jt), yJ, 4.5 * dpr, 0, 2 * Math.PI); ctx.fill();
      ctx.font = `700 ${13 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.textBaseline = 'bottom'; ctx.fillText('J', X(jt) + 7 * dpr, yJ - 3 * dpr);
      ctx.textBaseline = 'top'; ctx.font = `600 ${11 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.fillText('baseline', 6 * dpr, yB + 4 * dpr); ctx.restore();
    }
    ctx.beginPath(); ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1.3 * dpr, Math.min(0.28 * mm, 2.4 * dpr)); ctx.lineJoin = 'round';
    s.mv.forEach((v, i) => { const x = i * s.ms * 0.025 * mm, y = y0 - v * g * mm; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
    if (label) { ctx.font = `600 ${11 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.textBaseline = 'top'; const tw = ctx.measureText(label).width; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(3 * dpr, 3 * dpr, tw + 8 * dpr, 16 * dpr); ctx.fillStyle = '#111'; ctx.fillText(label, 7 * dpr, 5 * dpr); }
  }
  // a 12-lead, drawn as Training draws it (25 mm/s, 10 mm/mV, lead labels, a tick at each column change): on a phone two
  // pages (limb leads, chest leads) to swipe between, each with its half of the lead II rhythm strip; on a wide screen the
  // whole 3 × 4 sheet; a double-tap opens the whole sheet full screen (turned sideways on an upright phone)
  const COL12 = 2500, FULL12 = { cols: [['I', 'II', 'III'], ['aVR', 'aVL', 'aVF'], ['V1', 'V2', 'V3'], ['V4', 'V5', 'V6']], t0: 0 };
  const PAGES12 = [{ name: 'Limb leads', cols: FULL12.cols.slice(0, 2), t0: 0 }, { name: 'Chest leads', cols: FULL12.cols.slice(2), t0: 5000 }];
  // a lead's value at t ms (each lead holds only its own 2.5 s column; lead II also the whole 10 s rhythm strip)
  function val12(E12, lead, t, rhythm) {
    if (rhythm) return E12.rhythm[Math.round(t / E12.ms)];
    const k = E12.cols.findIndex((c) => c.includes(lead)); return E12.seg[lead][Math.round((t - k * COL12) / E12.ms)];
  }
  // (unit 11: opts.groups tints each lead's box in its group's colour, Training's; opts.hl tints the leads named)
  const GROUPS = [{ name: 'Septal', leads: ['V1', 'V2'], col: '26,166,200' }, { name: 'Anterior', leads: ['V3', 'V4'], col: '217,154,0' },
    { name: 'Lateral', leads: ['I', 'aVL', 'V5', 'V6'], col: '31,157,85' }, { name: 'Inferior', leads: ['II', 'III', 'aVF'], col: '47,99,240' }];
  function drawTwelve(cv, id, layout, opts = {}) {
    const { w, h, dpr } = fit(cv); if (!w || !h) return; const ctx = cv.getContext('2d'), E12 = STR.twelve[id];
    const nr = layout.cols[0].length, span = layout.cols.length * COL12, pxMs = w / span, rowH = h / (nr + 1), mm = pxMs * 40, gain = 10 * mm;
    const cells = [];
    layout.cols.forEach((col, c) => col.forEach((lead, r) => cells.push({ lead, x0: c * COL12 * pxMs, y0: r * rowH, t0: layout.t0 + c * COL12, t1: layout.t0 + (c + 1) * COL12 })));
    cells.push({ lead: 'II', rhythm: true, x0: 0, y0: nr * rowH, t0: layout.t0, t1: layout.t0 + span });
    paper(ctx, w, h, mm);
    for (const c of cells) {
      if (c.rhythm) { if (opts.hl && opts.hl.includes('rhythm')) { ctx.fillStyle = 'rgba(255,196,0,0.30)'; ctx.fillRect(c.x0 + 1, c.y0 + 1, w - 2, rowH - 2); } continue; }   // (lesson 14.1: 'rhythm', the rhythm strip)
      if (opts.regions) { const r = GROUPS.find((x) => x.leads.includes(c.lead)); if (r) { ctx.fillStyle = `rgba(${r.col},${opts.picked && opts.picked.has(r.name.toLowerCase()) ? 0.22 : 0.07})`; ctx.fillRect(c.x0, c.y0, COL12 * pxMs, rowH); } continue; }
      const g = opts.groups && GROUPS.find((x) => x.leads.includes(c.lead)), hl = opts.hl && opts.hl.includes(c.lead);
      if (g || hl) { ctx.fillStyle = hl ? 'rgba(255,196,0,0.30)' : `rgba(${g.col},0.16)`; ctx.fillRect(c.x0 + 1, c.y0 + 1, COL12 * pxMs - 2, rowH - 2); }
      if (g) { ctx.strokeStyle = `rgba(${g.col},0.85)`; ctx.lineWidth = 2 * dpr; ctx.strokeRect(c.x0 + dpr, c.y0 + dpr, COL12 * pxMs - 2 * dpr, rowH - 2 * dpr); }
    }
    ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(1.2 * dpr / 1.5, 0.28 * mm); ctx.lineJoin = 'round';
    for (const c of cells) {
      const y0 = c.y0 + rowH * 0.58; ctx.beginPath();
      for (let t = c.t0, i = 0; t <= c.t1 - (c.rhythm ? E12.ms : 0); t += E12.ms, i++) {
        const v = val12(E12, c.lead, Math.min(t, c.t1 - E12.ms), c.rhythm); if (v === undefined) continue;
        const x = c.x0 + (t - c.t0) * pxMs, y = y0 - v * gain; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.stroke();
      if (!c.rhythm && c.x0 > 0) { ctx.save(); ctx.lineWidth = Math.max(1, 0.3 * mm); ctx.beginPath(); ctx.moveTo(c.x0, y0 - 4 * mm); ctx.lineTo(c.x0, y0 + 4 * mm); ctx.stroke(); ctx.restore(); }
    }
    ctx.font = `600 ${Math.round(11.5 * dpr)}px "IBM Plex Sans", system-ui, sans-serif`; ctx.textBaseline = 'top';
    for (const c of cells) {
      const x = c.x0 + 4 * dpr, y = c.y0 + 4 * dpr, tw = ctx.measureText(c.lead).width;
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(x - 2 * dpr, y - 2 * dpr, tw + 6 * dpr, 16 * dpr);
      ctx.fillStyle = '#111'; ctx.fillText(c.lead, x + 1 * dpr, y);
      const g = opts.groups && !c.rhythm && GROUPS.find((q) => q.leads.includes(c.lead));
      if (g) { const gw = ctx.measureText(g.name).width; ctx.fillStyle = `rgb(${g.col})`; ctx.fillText(g.name, c.x0 + COL12 * pxMs - gw - 6 * dpr, y); }
    }
    if (opts.regions) for (const c of cells) {   // (Training's outlines: dashed, solid and thicker once picked)
      const r = !c.rhythm && GROUPS.find((x) => x.leads.includes(c.lead)); if (!r) continue;
      const on = opts.picked && opts.picked.has(r.name.toLowerCase()), m = 2 * dpr;
      ctx.save(); ctx.strokeStyle = `rgb(${r.col})`; ctx.lineWidth = (on ? 3 : 1.5) * dpr; if (!on) ctx.setLineDash([5 * dpr, 4 * dpr]);
      ctx.strokeRect(c.x0 + m, c.y0 + m, COL12 * pxMs - 2 * m, rowH - 2 * m); ctx.restore();
    }
  }
  // (room for the whole sheet: desktops, and every tablet (a screen whose short side is 600 px or more), as Training shows it;
  // phones page between the limb and chest leads)
  const wide12 = (box) => box.clientWidth >= 600 || (box.clientWidth >= 480 && Math.min(screen.width, screen.height) >= 600);
  function twelveView(id, into, opts = {}) {
    const box = el('div', 'l-12'), vw = el('div', 'l-12v'), tr = el('div', 'l-12t'), c0 = el('canvas'), c1 = el('canvas'), pg = el('div', 'l-12p');
    tr.append(c0, c1); vw.appendChild(tr); box.append(vw, pg); into.appendChild(box);
    pg.innerHTML = '<i class="on"></i><i></i><span>Limb leads</span><span class="hint">Double-tap: full ECG</span>';
    let page = 0;
    const draw = () => {
      const wide = wide12(box); box.classList.toggle('wide', wide);
      if (wide) drawTwelve(c0, id, FULL12, opts); else { drawTwelve(c0, id, PAGES12[0], opts); drawTwelve(c1, id, PAGES12[1], opts); }
    };
    const setPage = (p, anim = true) => {
      page = Math.max(0, Math.min(1, p)); tr.classList.toggle('slide', anim); tr.style.transform = `translateX(${-50 * page}%)`;
      [...pg.querySelectorAll('i')].forEach((d, i) => d.classList.toggle('on', i === page)); pg.querySelector('span').textContent = PAGES12[page].name;
    };
    let down = null, lastTap = null;
    vw.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: e.timeStamp, drag: false }; try { vw.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ } });
    vw.addEventListener('pointermove', (e) => {
      if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.drag && !wide12(box) && Math.abs(dx) > 8 && Math.abs(dx) > 1.2 * Math.abs(dy)) down.drag = true;
      if (!down.drag) return;
      const W = vw.clientWidth, edge = (page === 0 && dx > 0) || (page === 1 && dx < 0);
      tr.classList.remove('slide'); tr.style.transform = `translateX(${-page * W + (edge ? dx / 3 : dx)}px)`;
    });
    vw.addEventListener('pointerup', (e) => {
      const d = down; down = null; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (d.drag) { const fast = Math.abs(dx) / Math.max(1, e.timeStamp - d.t) > 0.5 && Math.abs(dx) > 30; setPage(Math.abs(dx) > vw.clientWidth / 4 || fast ? page + (dx < 0 ? 1 : -1) : page); lastTap = null; return; }
      if (Math.hypot(dx, dy) > 10) return;
      if (opts.onLead) {   // (the lead under the tap: the page shown, or the whole sheet)
        const wide = wide12(box), lay = wide ? FULL12 : PAGES12[page], cv = wide || !page ? c0 : c1, r = cv.getBoundingClientRect(), nr = lay.cols[0].length;
        const col = Math.floor((e.clientX - r.left) / r.width * lay.cols.length), row = Math.floor((e.clientY - r.top) / r.height * (nr + 1));
        if (col >= 0 && col < lay.cols.length && row >= 0 && row < nr) opts.onLead(lay.cols[col][row]);
        return;
      }
      if (!wide12(box) && lastTap && e.timeStamp - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { lastTap = null; fullTwelve(id, opts); }
      else lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    });
    vw.addEventListener('pointercancel', () => { if (down && down.drag) setPage(page); down = null; });
    // (opts.page 1: open on the chest leads, 12.6.2-12.6.3: V1; also when every highlighted lead is a chest lead, so the change
    // is seen without a swipe: 11.3.6, 2026-12-08)
    const chestOnly = opts.hl && opts.hl.length && opts.hl.every((n) => PAGES12[1].cols.some((c) => c.includes(n)));
    setPage(opts.page !== undefined ? opts.page : chestOnly ? 1 : 0, false);
    view.fixed.push(draw); requestAnimationFrame(draw); return box;
  }
  // the whole 12-lead full screen: ✕ or a double-tap closes it
  function fullTwelve(id, opts = {}) {
    closeFull12();
    const fs = el('div', 'l-fs'), inner = el('div', 'l-fs-in'), cv = el('canvas'), x = el('button', 'l-fs-x', '✕');
    x.type = 'button'; x.setAttribute('aria-label', 'Close the full ECG');
    inner.append(cv, x); fs.appendChild(inner); document.body.appendChild(fs);
    const draw = () => { fs.classList.toggle('side', innerWidth > innerHeight); drawTwelve(cv, id, FULL12, opts); };
    let tap = null;
    inner.addEventListener('pointerup', (e) => { if (e.target === x) return; if (tap && e.timeStamp - tap < 350) closeFull12(); else tap = e.timeStamp; });
    x.addEventListener('click', closeFull12);
    view.full12 = draw; requestAnimationFrame(draw);
  }
  function closeFull12() { document.querySelectorAll('.l-fs').forEach((n) => n.remove()); view.full12 = null; }
  // a muscle cell's voltage s ms after it fires (a teaching shape on the model cell's own duration)
  const REST = -85, EARLY = 14;   // (EARLY: just past the upstroke's peak, where the 2.1 question stops the curve)
  function vm(s, apd, w) {
    if (s < 0) return REST;
    if (s < 2) return REST + (110 * s) / 2;
    if (s < 12) return 25 - (20 * (s - 2)) / 10;
    const p3 = apd - 0.35 * w;
    if (s < p3) return 5 - (15 * (s - 12)) / Math.max(1, p3 - 12);
    const e = apd + 0.35 * w; if (s < e) { const k = (s - p3) / (e - p3); return -10 + (REST + 10) * (1 - Math.cos(Math.PI * k)) / 2; }
    return REST;
  }
  const phaseOf = (s, apd, w) => (s < 0 || s >= apd + 0.35 * w ? 'rest' : s < 12 ? 'up' : s < apd - 0.35 * w ? 'plateau' : 'recovery');
  const PHASE_COL = { rest: '#f2a9bb', up: '#4f7dff', plateau: '#4f7dff', recovery: '#2fcf72' };
  function graphFrame(ctx, w, h, dpr, yLab) {
    ctx.fillStyle = '#0e1820'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 1;
    for (const v of [-80, -40, 0]) { const y = yLab(v); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.font = `${10 * dpr}px "IBM Plex Mono", monospace`; ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.textBaseline = 'middle';
    for (const v of [-80, -40, 0]) ctx.fillText(`${v} mV`, 4 * dpr, yLab(v) - 7 * dpr);
  }
  // the AP graph: live (the ringed cell), or a whole fixed curve
  // unit 13: the action potential with an electrolyte change, drawn over the normal one (dashed): high potassium (resting
  // level higher, a smaller upstroke, a faster, steeper repolarization), low potassium (slow, with a long tail), low and high
  // calcium (a longer or shorter plateau)
  const AP_VAR = {
    normal: { apd: 280, rw: 90, rest: -85, peak: 25 },
    hyperK: { apd: 215, rw: 45, rest: -72, peak: 12, col: '#ffd166', label: 'high potassium' },
    hypoK: { apd: 300, rw: 150, rest: -85, peak: 25, tail: 0.25, col: '#7fd1ff', label: 'low potassium' },
    hypoCa: { apd: 390, rw: 90, rest: -85, peak: 25, col: '#7fd1ff', label: 'low calcium' },
    hyperCa: { apd: 200, rw: 90, rest: -85, peak: 25, col: '#ffd166', label: 'high calcium' },
  };
  function vmVar(s, o) {
    const { apd, rw, rest, peak } = o;
    if (s < 0) return rest;
    if (s < 2) return rest + ((peak - rest) * s) / 2;
    if (s < 12) return peak - ((peak - 5) * (s - 2)) / 10;
    const p3 = apd - 0.35 * rw;
    if (s < p3) return 5 - (15 * (s - 12)) / Math.max(1, p3 - 12);
    const e = apd + 0.35 * rw, f = o.tail || 0;
    if (s < e) { const k = (s - p3) / (e - p3), m = rest + 10 * f * 2; return -10 + (m + 10) * (1 - Math.cos(Math.PI * k)) / 2; }
    if (f) { const k = Math.min(1, (s - e) / 160); return rest + 20 * f * (1 - k) * (1 - k); }
    return rest;
  }
  function drawAPCompare(cv, g) {
    const { w, h, dpr } = fit(cv); if (!w) return; const ctx = cv.getContext('2d');
    const top = 14 * dpr, bot = h - 18 * dpr, Y = (v) => top + (35 - v) / 130 * (bot - top);
    graphFrame(ctx, w, h, dpr, Y);
    const x0 = -60, span = 680, X = (t) => ((t - x0) / span) * w;
    const curve = (o, col, dash, wd) => { ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = wd * dpr; ctx.beginPath(); for (let t = x0; t <= x0 + span; t += 1) { const x = X(t), y = Y(vmVar(t, o)); if (t === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke(); ctx.setLineDash([]); };
    curve(AP_VAR.normal, 'rgba(242,169,187,0.75)', [6 * dpr, 5 * dpr], 2);
    const names = [].concat(g.compare || []);
    names.forEach((k) => curve(AP_VAR[k], AP_VAR[k].col, [], 2.6));
    ctx.font = `600 ${11.5 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.textBaseline = 'alphabetic';
    // (the legend on one line under the resting level, right-aligned: clear of every curve)
    const leg = [['normal', 'rgba(242,169,187,0.9)'], ...names.map((k) => [AP_VAR[k].label, AP_VAR[k].col])];
    let lx = w - 6 * dpr; ctx.textAlign = 'right';
    for (const [t, c] of leg.reverse()) { ctx.fillStyle = c; ctx.fillText(t, lx, h - 4 * dpr); lx -= ctx.measureText(t).width + 14 * dpr; }
    ctx.textAlign = 'left';
  }
  function drawAP(cv, g, live) {
    if (g.compare) { drawAPCompare(cv, g); return; }
    const { w, h, dpr } = fit(cv); if (!w) return; const ctx = cv.getContext('2d');
    const top = 14 * dpr, bot = h - 18 * dpr, Y = (v) => top + (35 - v) / 130 * (bot - top);
    graphFrame(ctx, w, h, dpr, Y);
    let apd = 280, rw = 90, tNow = 1e9, x0, span = 620, tAct = 0;
    if (live) { const c = L.cellState(siteCell(g.cell)); apd = c.apd; rw = c.repW; tNow = c.t; tAct = c.tAct; const fresh = c.tAct > 0 && c.t - c.tAct < 900 && c.tAct >= (run.beatT0 || 0) - 1; x0 = fresh ? c.tAct - 90 : c.t - 90; if (!fresh) tAct = 1e12; }
    else { x0 = -90; if (g.static === 'plateau') tNow = 90; else if (g.static === 'early') tNow = EARLY; }
    const X = (t) => ((t - x0) / span) * w;
    const tEnd = Math.min(tNow, x0 + span);
    // shaded phases
    if (g.shade || g.phases) {
      const sh = [['plateau', 12, apd - 0.35 * rw, 'rgba(79,125,255,0.16)'], ['recovery', apd - 0.35 * rw, apd + 0.35 * rw, 'rgba(47,207,114,0.16)']];
      for (const [k, a, b, col] of sh) if (!g.shade || g.shade.includes(k)) { ctx.fillStyle = col; ctx.fillRect(X(tAct + a), top - 6 * dpr, X(tAct + b) - X(tAct + a), bot - top + 12 * dpr); }
    }
    ctx.lineWidth = 2.4 * dpr; ctx.lineJoin = 'round';
    let prev = null;
    for (let t = x0; t <= tEnd; t += 1) {
      const s = t - tAct, ph = phaseOf(s, apd, rw), x = X(t), y = Y(vm(s, apd, rw));
      if (!prev || prev.ph !== ph) { if (prev) { ctx.lineTo(x, y); ctx.stroke(); } ctx.beginPath(); ctx.strokeStyle = PHASE_COL[ph]; ctx.moveTo(prev ? prev.x : x, prev ? prev.y : y); }
      ctx.lineTo(x, y); prev = { ph, x, y };
    }
    if (prev) ctx.stroke();
    if (live && tNow < x0 + span) { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(X(tNow), top - 6 * dpr, 1.5 * dpr, bot - top + 12 * dpr); }
    ctx.font = `600 ${11.5 * dpr}px "IBM Plex Sans", system-ui, sans-serif`; ctx.textBaseline = 'alphabetic';
    if (g.phases) {
      ctx.fillStyle = '#9fb7ff'; ctx.fillText('depolarization', X(tAct + 4), Y(30));
      ctx.fillText('plateau', X(tAct + 95), Y(12));
      ctx.fillStyle = '#7ee2a8'; ctx.fillText('repolarization', X(tAct + apd - 0.3 * rw), Y(-28));
    }
    if (g.label && (!live || tAct > 1e11)) { ctx.fillStyle = '#f2a9bb'; ctx.fillText(g.label, X(x0 + 140), Y(REST) - 8 * dpr); }
    g.hit = { X, x0, tAct, apd, rw };
  }
  // pacemaker cells: the sinus node (fast drift) and the AV node (slow drift, reset by each beat that reaches it)
  const pm = { hist: [], lastT: null };
  function pmSample() {
    const S = L.sim, M = L.model; if (pm.lastT !== null && S.t < pm.lastT) pm.hist = [];
    if (pm.lastT === S.t) return; pm.lastT = S.t;
    const cl = 60000 / (S.sinusBpm || 72), sa = S.tAct[M.sanCell], av = S.tAct[M.csSegments.AVN[0]];
    const v = (since, period, slope) => { if (since < 0) return -60; if (since < 25) return -45 + 55 * since / 25; if (since < 150) return 10 - 70 * (since - 25) / 125; return Math.min(-40, -60 + slope * (since - 150)); };
    // (the AV node drawn on its own, as if nothing reached it: it drifts up slowly and fires every 1.33 s, 45/min; not a
    // multiple of the sinus node's cycle, 750 ms at 80/min, so the two do not line up: the author, 2026-12-05)
    const AVC = 1330, saV = v(S.t - sa, cl, 20 / Math.max(50, cl - 150)), avV = v(((S.t % AVC) + AVC) % AVC, AVC, 20 / (AVC - 150));
    pm.hist.push([S.t, saV, avV]); while (pm.hist.length && pm.hist[0][0] < S.t - 3200) pm.hist.shift();
  }
  function drawPM(cv, g) {
    const { w, h, dpr } = fit(cv); if (!w) return; const ctx = cv.getContext('2d');
    const top = 14 * dpr, bot = h - 16 * dpr, Y = (v) => top + (20 - v) / 90 * (bot - top);
    graphFrame(ctx, w, h, dpr, Y);
    const H = pm.hist; if (!H.length) return; const tN = H[H.length - 1][0], X = (t) => w - (tN - t) / 3000 * w;
    if (g.threshold) { ctx.setLineDash([5 * dpr, 4 * dpr]); ctx.strokeStyle = 'rgba(255,209,102,0.6)'; ctx.lineWidth = dpr; ctx.beginPath(); ctx.moveTo(0, Y(-40)); ctx.lineTo(w, Y(-40)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,209,102,0.8)'; ctx.font = `${10 * dpr}px "IBM Plex Sans", sans-serif`; ctx.fillText('threshold', w - 62 * dpr, Y(-40) - 5 * dpr); }
    const curves = g.curves || ['SA'];
    [['SA', 1, '#ffffff', 'sinus node'], ['AV', 2, '#ffd166', 'AV node (on its own)']].forEach(([k, i, col, name], n) => {
      if (!curves.includes(k)) return;
      ctx.strokeStyle = col; ctx.lineWidth = 2.2 * dpr; ctx.beginPath(); H.forEach((p, j) => { const x = X(p[0]), y = Y(p[i]); if (j) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
      ctx.fillStyle = col; ctx.font = `600 ${11 * dpr}px "IBM Plex Sans", sans-serif`; ctx.fillText(name, 52 * dpr + n * 90 * dpr, 12 * dpr);
    });
  }
  function drawMiniGraph(cv, kind) {
    const { w, h, dpr } = fit(cv); if (!w) return; const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0e1820'; ctx.fillRect(0, 0, w, h);
    const apd = 260, rw = 80, x0 = -40, span = 560, X = (t) => (t - x0) / span * w, Y = (v) => 8 * dpr + (35 - v) / 130 * (h - 16 * dpr);
    const e = vm(EARLY, apd, rw);
    const f = (t) => t <= EARLY ? vm(t, apd, rw) : kind === 'ap-climb' ? Math.min(33, e + (33 - e) * (t - EARLY) / 90)
      : kind === 'ap-drop' ? (t < EARLY + 18 ? e + (REST - e) * (t - EARLY) / 18 : REST) : vm(t, apd, rw);
    ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#cfe0ff'; ctx.beginPath();
    for (let t = x0; t <= x0 + span; t += 2) { const x = X(t), y = Y(f(t)); if (t === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,209,102,0.85)'; ctx.beginPath(); ctx.arc(X(EARLY), Y(e), 3.5 * dpr, 0, 7); ctx.fill();
  }

  // ------------------------------------------------------------------ the heart, per step
  let L = null;   // window.ECGStudioApp.learn
  const run = { pace: null, lastPace: -1e9, stop: null, beatT0: 0, rings: [], view: null, key: {} };
  const DEF = { view: null, focus: null, labels: false, tint: null, valves: null, fibrous: false, translucent: false, vessels: null, arteries: null, leads: null, speed: 1, paused: false, quiet: false, rate: 80, pace: null, every: 1000, ring: [], beat: null, stop: null, rhythm: null, pac: null, pvc: null, block: null, escape: null, ap: false,
    atria: null, hyp: null, isch: null, wellens: null, timebar: null, cond: null };   // (units 10-11: the atria's size, the hypertrophied heart, ischaemia, Wellens, the time bar)
  function tintSpec(t) {
    if (!t) return null;
    if (Array.isArray(t)) return t.length ? t : null;
    return Object.entries(t).map(([k, c]) => [k, COLOURS[c] || COLOURS.gold]);
  }
  // apply heart settings: `layer` is what this step or part sets (one-shot actions fire only from it)
  function applyHeart(eff, layer, isStep) {
    const ch = (k, v) => { const j = JSON.stringify(v === undefined ? null : v); if (run.key[k] === j) return false; run.key[k] = j; return true; };
    // (unit 10: the hypertrophied heart is a rebuilt heart: the settings go on once it is up, all of them again)
    run.lastEff = eff;
    if ((eff.hyp || null) !== L.hypNow) {
      const tok = run.hypTok = {};
      L.hyp(eff.hyp || null).then(() => { if (run.hypTok !== tok) return; run.key = {}; applyHeart(run.lastEff, {}, true); });
      return;
    }
    // a step that fires its own beat: 'SAN?' carries on the beat already running when its freeze frame is still ahead
    // (Next from the step before), otherwise fires one; a beat always starts from a heart at rest (after Back)
    if (layer.beat && /\?$/.test(layer.beat)) {
      const s = eff.stop, c = s && s.from === 'cell' ? L.cellState(siteCell(s.cell)) : null;
      const end = c ? c.tAct + (s.after === 'end' ? c.apd + 0.35 * c.repW + 40 : s.after) : -1;
      layer = { ...layer, beat: c && c.tAct >= run.beatT0 && c.t < end ? null : layer.beat.slice(0, -1) };
      if (!layer.beat) layer.stop = s;
    }
    if (isStep && layer.beat && !L.atRest()) { L.restart(); for (const k of ['quiet', 'rate', 'rhythm', 'block', 'escape']) delete run.key[k]; }
    // a cut taken away (Back from a bundle or fascicle cut, 9.1-9.6): a fresh heart, so the strip starts again without the
    // blocked beats still on it (the author 2026-12-06)
    if (run.key.block) { const was = Object.keys(JSON.parse(run.key.block) || {}), now = eff.block || {}; if (was.some((k) => !now[k])) { L.restart(); for (const k of ['quiet', 'rate', 'rhythm', 'block', 'escape', 'ap']) delete run.key[k]; } }
    if (eff.view && ch('view', eff.view)) { L.view(eff.view); run.key.focus = null; }
    if (ch('focus', eff.focus)) L.focus(eff.focus ? siteCell(eff.focus) : null, 1.6);
    if (ch('translucent', eff.translucent)) L.translucent(eff.translucent);
    if (ch('vessels', eff.vessels)) L.vessels(eff.vessels);
    if (ch('labels', eff.labels)) L.labels(eff.labels);
    if (ch('tint', eff.tint)) L.tint(tintSpec(eff.tint));
    if (ch('valves', eff.valves)) L.valves(eff.valves);
    if (ch('fibrous', eff.fibrous)) L.fibrous(eff.fibrous);
    if (ch('arteries', eff.arteries)) L.arteries(eff.arteries);
    if (ch('leads', eff.leads)) L.leads(eff.leads);
    if (ch('rate', eff.rate)) L.rate(eff.rate);
    run.rateNow = eff.rate || 72;
    if (ch('quiet', eff.quiet)) L.quiet(eff.quiet);
    // escape rates and conduction blocks (units 7-9): escape { j, v } (bpm, 0: silent); block { site: type or [type, opts] }
    if (ch('escape', eff.escape)) L.escape(eff.escape);
    if (ch('block', eff.block)) L.block(eff.block);
    // a rhythm (unit 5): { type, cell, cells, rate, vr, variable, after: ms of simulation before it starts }; none: sinus
    if (ch('rhythm', eff.rhythm)) {
      run.rhythmAt = null; run.vrAt = null; run.key.rhythmSet = true;
      if (eff.rhythm && eff.rhythm.after) {   // (sinus first, then the rhythm takes over)
        if (run.rhythmOn) { L.rhythm('sinus', { rate: eff.rate }); run.rhythmOn = false; run.rhythmType = null; }
        run.rhythmAt = { r: eff.rhythm, t: L.sim.t + eff.rhythm.after };
      } else if (eff.rhythm) startRhythm(eff.rhythm);
      else if (run.rhythmOn) { L.rhythm('sinus', { rate: eff.rate }); run.rhythmOn = false; run.rhythmType = null; }
    }
    // the accessory pathway (lesson 8.5; after the rhythm, which takes it away on its return to sinus)
    if (run.key.rhythmSet) { delete run.key.ap; run.key.rhythmSet = false; }
    const apOn = !!eff.ap || !!(eff.rhythm && ['avrt', 'antidromic'].includes(eff.rhythm.type));   // (AVRT brings its pathway: not taken away again here)
    if (ch('ap', apOn)) L.ap(apOn);
    // units 10-11: the atria's size { ra, la }; ischaemia { occl, narrow, sev, h } at Training's sites; Wellens (A, B)
    if (ch('atria', eff.atria)) L.atrialSize(eff.atria);
    if (ch('isch', eff.isch)) { L.ischemia(eff.isch); if (tb.el) showTime(L.ischH || 0); }
    if (ch('wellens', eff.wellens)) L.wellens(eff.wellens);
    // unit 13: { elec: { hyperK, hypoK, hypoCa, hyperCa, longQT: level }, peri, brugada, nsstt }
    if (ch('cond', eff.cond)) L.disease(eff.cond);
    if (ch('timebar', eff.timebar)) timeBar(eff.timebar);
    // premature atrial beats (unit 5): { cell, every: one after every n-th sinus beat }
    if (ch('pac', eff.pac)) run.pacs = eff.pac ? { cell: siteCell(eff.pac.cell), every: eff.pac.every || 4, n: 0, last: L.sim.tAct[L.sanCell()] } : null;
    // premature ventricular beats (unit 6): { cell, every: one after every n-th conducted beat (1: bigeminy, 2: trigeminy) }
    if (ch('pvc', eff.pvc)) run.pvcs = eff.pvc ? { cell: siteCell(eff.pvc.cell), every: eff.pvc.every || 4, n: 0, seen: L.sim.log.vent.length } : null;
    L.speed(eff.speed); run.speed = eff.speed; run.fastInd = false;
    run.pace = eff.pace ? { cell: eff.pace === 'SAN' ? L.sanCell() : siteCell(eff.pace), every: eff.every || 1000 } : null;
    if (layer.pace && run.paceKey !== JSON.stringify([layer.pace, layer.every])) { run.paceKey = JSON.stringify([layer.pace, layer.every]); run.lastPace = L.sim.t - (eff.every || 1000) + (isStep ? 250 : 0); }   // (a part's pacing: its first beat at once)
    if (!eff.pace) run.paceKey = null;
    run.rings = eff.ring || [];
    if (layer.beat) { const c = layer.beat === 'SAN' ? L.sanCell() : siteCell(layer.beat); L.stimulate(c); run.beatT0 = L.sim.t; }
    // a freeze frame: armed by the layer that fires the beat or sets the stop (later parts carry on the same beat)
    const runs = !!(layer.beat || layer.stop);
    if (runs || isStep) { run.stop = null; L.stopAt(null); }
    if (runs && eff.stop) {
      const s = eff.stop, after = typeof s.after === 'string' && s.after !== 'end' ? AFTER[s.after] : s.after;
      run.stop = { from: s.from, cell: siteCell(s.cell), after };
      if (s.from === 'san') { L.stopAt(run.beatT0 + after); run.stop = null; }
      else if (s.from === 'qrs') { L.stopAfterQrs(run.beatT0, after); run.stop = null; }   // (found by the simulation at each step: exact however slow the frame)
    }
    if (runs) L.pause(false);
    else if (isStep || 'paused' in layer) L.pause(!!eff.paused);
  }
  function startRhythm(r) {
    // (the same rhythm at another rate: flutter's conduction or the foci's rate changes, the rhythm runs on)
    if (run.rhythmOn && run.rhythmType === r.type && r.type === 'flutter') { L.sim.setVentricularResponse(r.vr || null, r.variable ? { variable: r.variable } : {}); return; }
    if (run.rhythmOn && run.rhythmType === r.type && r.type === 'mat' && r.rate) { L.rate(r.rate); return; }
    run.rhythmType = r.type;
    const o = { ...r, cell: siteCell(r.cell), cells: r.cells && (typeof r.cells === 'string' ? siteCell(r.cells) : r.cells.map(siteCell)) };
    L.rhythm(r.type, o); run.rhythmOn = r.type !== 'sinus';
    // (flutter: its conduction ratio set again once the circuit's cycle is measured)
    run.vrAt = r.type === 'flutter' && r.vr ? { vr: r.vr, variable: r.variable, t: L.sim.t + 3000 } : null;
  }
  function heartFor(step, partIdx) {
    let eff = { ...DEF, ...(step.heart || {}) };
    if (step.parts) for (let i = 0; i <= partIdx && i < step.parts.length; i++) eff = { ...eff, ...(step.parts[i].heart || {}) };
    return eff;
  }
  // the PVCs fired (lesson 6.1: the heart's and the student's taps), so their own QRS is not counted as a conducted beat
  const firePvc = (c) => { const t = L.pvc(c); (run.pvcT = (run.pvcT || []).filter((x) => x > L.sim.t - 5000)).push(t); };
  const isPvc = (v) => (run.pvcT || []).some((t) => Math.abs(v.on - t) < 40);
  const speedWord = (x) => { if (!(x < 1)) return '1×'; const n = Math.round(1 / x); return `${{ 2: '½', 4: '¼', 5: '⅕', 10: '⅒' }[n] || `1/${n}`}×`; };
  // a guard (the author, 2026-12-05): taps that set off fibrillation, flutter or VT by mistake (a stimulus in a beat's
  // vulnerable period) are ended with a shock, and the step's own rhythm starts again. Measured on the app's heart: AF and
  // flutter keep some atrial cell depolarizing all the time (one activation run longer than 0.5 s; a normal P 0.1 s), VF
  // the same in the ventricles; tap-induced VT is a ventricular rate over 160/min. A burst from taps that dies by itself
  // passes (the signs must last 1 s of simulation). Not where the step's own rhythm is the one seen.
  const ATRIAL_RUN = ['af', 'flutter'], VENT_RUN = ['vf', 'tdp'], FAST = ['af', 'flutter', 'avnrt', 'avrt', 'antidromic', 'vt', 'tdp', 'vf', 'mat', 'ectopic'];
  function guard(S) {
    if (P.mode !== 'lesson' || L.paused || L.inducing()) { run.guardT = null; return; }
    const ty = run.rhythmOn ? run.rhythmType : null, from = S.t - 2000;
    const runLen = (lg) => Math.max(0, ...lg.filter((v) => v.last > from).map((v) => v.last - Math.max(v.on, from)));
    const vN = S.log.vent.filter((v) => v.on > from && !isPvc(v)).length;   // (the lesson's and the student's PVCs not counted)
    const bad = (!ATRIAL_RUN.includes(ty) && runLen(S.log.atrial) > 500) || (!VENT_RUN.includes(ty) && runLen(S.log.vent) > 500)
      || (!FAST.includes(ty) && !(run.pacs || run.pvcs || run.pace) && vN * 30 > Math.max(160, 1.6 * (run.rateNow || 80)));
    if (!bad) { run.guardT = null; return; }
    if (run.guardT == null) { run.guardT = S.t; return; }
    if (S.t - run.guardT < 1000) return;
    run.guardT = null;
    const { step } = cur();
    S.shock(); run.rhythmOn = false; run.rhythmType = null; delete run.key.rhythm; delete run.key.rate;
    applyHeart(heartFor(step, P.pi), {});
    toast('That set off an arrhythmia. The heart was shocked back to its rhythm.');
  }
  let noteT = 0;
  function toast(msg) { E.toast.textContent = msg; E.toast.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { E.toast.hidden = true; }, 3500); }
  // ------------------------------------------------------------------ the time bar (unit 11): the time since the artery
  // blocked, along the bottom of the heart. spec: { max: hours at its end, log: a log scale (minutes to a month), stops:
  // [hours] where a drag settles, labels: the words under the bar at each stop, drag: the student drags it }
  const tb = { el: null, spec: null, anim: 0, h: 0 };
  const fmtH = (h) => (h <= 0.001 ? '0' : h < 1 ? `${Math.round(h * 60)} min` : h < 24 ? `${Math.round(h)} h` : h < 400 ? `${Math.round(h / 24)} days` : '1 month');
  const tbFrac = (h) => { const m = tb.spec.max; return Math.max(0, Math.min(1, tb.spec.log ? Math.log1p(h) / Math.log1p(m) : h / m)); };
  const tbHours = (f) => { const m = tb.spec.max; return tb.spec.log ? Math.expm1(f * Math.log1p(m)) : f * m; };
  function timeBar(spec) {
    cancelAnimationFrame(tb.anim); tb.anim = 0;
    if (tb.el) { tb.el.remove(); tb.el = null; }
    tb.spec = spec; if (!spec) return;
    const box = el('div', 'l-time'), row = el('div', 'tr'), track = el('div', `tk${spec.drag ? ' drag' : ''}`), fill = el('i', 'fl'), knob = el('b', 'kn'), now = el('span', 'nw'), lab = el('div', 'lb');
    for (const h of spec.stops || []) { const t = el('i', 'tick'); t.style.left = `${tbFrac(h) * 100}%`; track.appendChild(t); }
    track.append(fill, knob, now); row.append(el('span', 'z', 'onset'), track, el('span', 'z', fmtH(spec.max))); box.append(row, lab);
    tb.el = box; tb.parts = { fill, knob, now, lab }; placeTime();
    if (spec.drag) {
      const at = (e) => { const r = track.getBoundingClientRect(); let h = tbHours((e.clientX - r.left) / r.width); if (spec.stops) h = spec.stops.reduce((b, x) => (Math.abs(tbFrac(x) - tbFrac(h)) < Math.abs(tbFrac(b) - tbFrac(h)) ? x : b), spec.stops[0]); setTime(h); };
      let on = false;
      box.addEventListener('pointerdown', (e) => { on = true; try { box.setPointerCapture(e.pointerId); } catch (err) { /* synthetic */ } at(e); });
      box.addEventListener('pointermove', (e) => { if (on) at(e); });
      const up = () => { on = false; }; box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    }
    showTime(L.ischH || 0);
  }
  // the bar sits in the sheet (the bottom half), under the text and above the strip; each screen's sheet places it again
  function placeTime() { if (!tb.el || !E.body) return; const m = E.body.querySelector(':scope > canvas.l-strip, :scope > .l-media'); if (m) E.body.insertBefore(tb.el, m); else E.body.appendChild(tb.el); }
  function showTime(h) {
    if (!tb.el) return; tb.h = h; const f = tbFrac(h), p = tb.parts;
    p.fill.style.width = `${f * 100}%`; p.knob.style.left = `${f * 100}%`; p.now.style.left = `${f * 100}%`; p.now.textContent = fmtH(h);
    const i = (tb.spec.stops || []).findIndex((x) => Math.abs(x - h) < 1e-6);
    p.lab.textContent = i >= 0 && tb.spec.labels ? tb.spec.labels[i] || '' : '';
  }
  function setTime(h) { if (Math.abs(h - (L.ischH || 0)) > 1e-6) L.ischTime(h); showTime(h); }
  // the bar runs from where it is to `to` hours over `ms` (the ECG follows: the time is set a few times a second)
  function timeRun(to, ms = 4000) {
    if (!tb.el) return; cancelAnimationFrame(tb.anim);
    const h0 = L.ischH || 0, t0 = performance.now(); let last = 0;
    const step = (now) => {
      const f = Math.min(1, (now - t0) / ms), h = h0 + (to - h0) * f;
      if (f >= 1 || now - last > 220) { last = now; setTime(f >= 1 ? to : h); }
      else showTime(h);
      if (f < 1) tb.anim = requestAnimationFrame(step); else tb.anim = 0;
    };
    tb.anim = requestAnimationFrame(step);
  }
  // per frame: pacing, freeze frames found once the beat shows them, rings, live strips and graphs
  function frame() {
    requestAnimationFrame(frame);
    if (!L || !L.sim) return;
    const S = L.sim;
    if (run.pace && !L.paused && S.t - run.lastPace >= run.pace.every) { L.stimulate(run.pace.cell); run.lastPace = S.t; }
    if (run.rhythmAt && S.t >= run.rhythmAt.t) { const r = run.rhythmAt.r; run.rhythmAt = null; startRhythm(r); }
    if (run.vrAt && S.t >= run.vrAt.t) { S.setVentricularResponse(run.vrAt.vr, run.vrAt.variable ? { variable: run.vrAt.variable } : {}); run.vrAt = null; }
    if (run.pvcs) {   // (counting conducted beats: a PVC's own QRS, and the sinus P it blocks, are not counted)
      const lg = S.log.vent, p = run.pvcs;
      if (p.seen > lg.length) p.seen = lg.length;
      while (p.seen < lg.length) { const v = lg[p.seen++]; if (isPvc(v)) continue; if (++p.n % p.every === 0) firePvc(p.cell); }
    }
    if (run.pacs) { const ts = S.tAct[L.sanCell()]; if (ts > run.pacs.last) { run.pacs.last = ts; if (++run.pacs.n % run.pacs.every === 0) L.pac(run.pacs.cell); } }
    if (run.stop) {
      const s = run.stop;
      if (s.from === 'cell') { const c = L.cellState(s.cell); if (c.tAct >= run.beatT0) { L.stopAt(c.tAct + (s.after === 'end' ? c.apd + 0.35 * c.repW + 40 : s.after)); run.stop = null; } }
    }
    // a loop (AVNRT, AVRT) being started runs at 1× until it goes, then at the step's speed: no long wait at 1/5×
    if (L.inducing() && !run.fastInd && run.speed !== 1) { run.fastInd = true; L.speed(1); }
    else if (run.fastInd && !L.inducing()) { run.fastInd = false; L.speed(run.speed); }
    guard(S);
    // the speed, small at the bottom right of the heart while it plays (not a control; the author, 2026-12-05)
    const sp = L.paused || P.mode !== 'lesson' || tb.el ? '' : speedWord(run.fastInd ? 1 : run.speed);   // (not over the time bar)
    if (sp !== (E.speed.dataset.s || '')) { E.speed.dataset.s = sp; E.speed.textContent = sp; E.speed.hidden = !sp; }
    // rings
    const rs = run.rings.map((n) => L.point(siteCell(n))).filter(Boolean);
    while (E.rings.children.length < rs.length) E.rings.appendChild(el('div', 'l-ring'));
    [...E.rings.children].forEach((r, i) => { r.hidden = i >= rs.length; if (rs[i]) { r.style.left = `${rs[i].x}px`; r.style.top = `${rs[i].y}px`; r.classList.toggle('ok', !!run.ringOk); } });
    // live strip and graph
    if (view.strip && view.strip.isConnected) L.drawStrip(view.strip, view.stripLeads, view.stripWin || 2600, view.stripNote, view.stripFit);   // (the paper lesson keeps 10 mm/mV)
    if (view.graph && view.graph.isConnected) {
      const g = view.graphSpec;
      if (g.type === 'ap') drawAP(view.graph, g, !g.static);
      else if (g.type === 'pacemaker') { pmSample(); drawPM(view.graph, g); }
    }
    if (view.paperBox && view.strip && view.strip.isConnected) drawBox(view.strip);
  }
  function drawBox(cv) {
    // (on the paper's own lines: they run from the left edge and up from the bottom edge, src/app.js paperGrid)
    const ctx = cv.getContext('2d'), w = cv.width, h = cv.height, mm = w / ((view.stripWin || 2600) * 0.025), big = 5 * mm;
    const at = (v) => Math.round(v) + 0.5, x = 20 * mm, y = h - Math.floor((h - mm) / big) * big;
    ctx.lineWidth = Math.max(2, 0.45 * mm);
    ctx.strokeStyle = '#1b6fe0'; ctx.strokeRect(at(x), at(y), at(x + big) - at(x), at(y + big) - at(y));
    ctx.strokeStyle = '#e07b1b'; ctx.strokeRect(at(x + 6 * mm), at(y), at(x + 7 * mm) - at(x + 6 * mm), at(y + mm) - at(y));
  }

  // ------------------------------------------------------------------ layouts and the sheet
  const view = {};
  function layout(k) {
    for (const c of ['A', 'B', 'C', 'D', 'E', 'S', 'K', 'home']) document.body.classList.toggle(`lay-${c}`, c === k);
    if (k !== 'K') P.read = null;
    E.dim.hidden = k !== 'C';
    if (k === 'B') E.float.hidden = false; else E.float.hidden = true;
    if (P.stepKey !== `${P.li}.${P.si}` || P.mode !== 'lesson') { document.body.style.removeProperty('--lh'); P.stepLh = null; }
    requestAnimationFrame(() => { if (L) { L.resize(); L.refit(); } });
  }
  const wide = () => matchMedia('(min-width: 900px) and (orientation: landscape) and (pointer: fine)').matches;
  // the heart's height on phones and upright tablets: a question's heart (C) as large as the choices leave room for; a
  // lesson's (A, D) smaller only where its text, strip or graph would not fit (and within a step only ever smaller,
  // so it does not jump as parts add text)
  // the heart always has the top half (phones and upright tablets: the author's rule, 2026-12-04); the sheet's text, strip
  // or graph and buttons the bottom half. P.overflow marks a step whose content does not fit there (it scrolls)
  // (2026-12-08: a sheet whose content does not fit is tightened, a step at a time: smaller text and strips, less space;
  // only then does it scroll)
  function fitHeart() {
    if (!E.body) return;
    const over = () => E.body.scrollHeight > E.body.clientHeight + 1;
    E.body.classList.remove('tight', 'tighter');
    for (const c of ['tight', 'tighter']) { if (!over()) break; E.body.classList.add(c); }
    if (E.body.classList.length > 1) for (const d of view.fixed || []) d();
    P.overflow = over();
  }
  function clearSheet() { root.querySelectorAll('.l-modal').forEach((m) => m.remove()); E.body.innerHTML = ''; E.btns.innerHTML = ''; view.strip = view.graph = null; view.paperBox = false; view.fixed = []; }
  // paper drawn from the fixed strips (unit 4): on top of the screen instead of the heart (layout S), or at the bottom of
  // the sheet; redrawn when the screen changes size
  function fixedCanvas(spec, into, cls) {
    const cv = el('canvas', cls || ''); into.appendChild(cv);
    const draw = () => drawFixedStrip(cv, spec.strip, spec.label !== undefined ? spec.label : STR.strips[spec.strip].lead, spec.range, spec);
    view.fixed.push(draw); requestAnimationFrame(draw); return cv;
  }
  function topPaper(list) {
    E.top.innerHTML = ''; closeFull12(); if (!list) return;
    const range = stripRange(list.filter((x) => x.strip).map((x) => x.strip));
    // (unit 12: several 12-leads, each with a tab name: one at a time, a row of tabs over it to switch, "ECG A", "ECG B")
    const tw = list.filter((x) => x.twelve);
    if (tw.length > 1) {
      const tabs = el('div', 'l-12tabs'), hold = el('div', 'l-12'); E.top.append(tabs, hold);
      const show = (i) => { [...tabs.children].forEach((b, k) => b.classList.toggle('on', k === i)); hold.innerHTML = ''; twelveView(tw[i].twelve, hold, tw[i]); };
      tw.forEach((x, i) => { const b = el('button', '', x.tab || `ECG ${String.fromCharCode(65 + i)}`); b.type = 'button'; b.addEventListener('click', () => show(i)); tabs.appendChild(b); });
      show(0); return;
    }
    for (const x of list) { if (x.twelve) { twelveView(x.twelve, E.top, x); continue; } const cv = fixedCanvas({ range, ...x }, E.top); if (list.length === 1) cv.className = x.zoom ? 'zoom' : 'one'; }
  }
  addEventListener('resize', () => requestAnimationFrame(() => { drawDots(); (view.fixed || []).forEach((f) => f()); if (view.full12) view.full12(); }));
  // the lesson's progress: the screen's number alone ("10") and a red progress bar across the whole header, on every
  // screen (the author, 2026-12-05; the dots before it did not fit lessons of more than five screens)
  function bar(title, sub, kind) {
    const atHome = P.mode === 'home'; homeBar.hidden = !atHome; root.querySelector('.l-bar').hidden = atHome;
    E.title.textContent = title; E.sub.textContent = sub; E.dots.innerHTML = ''; P.dots = null; E.prog.hidden = true;
    if (kind === undefined) return;
    const { lesson } = cur();
    P.dots = { kinds: lesson.steps.map((x) => x.kind), k: P.si };
    drawDots();
  }
  function drawDots() {
    const D = P.dots, b = E.dots; if (!D) return;
    b.classList.add('count'); b.textContent = `${D.k + 1}`; b.setAttribute('aria-label', `Screen ${D.k + 1} of ${D.kinds.length}`);
    E.prog.hidden = false; E.prog.style.width = `${(100 * (D.k + 1)) / D.kinds.length}%`;
  }
  function addStrip(leads, opts = {}, into = E.body) {
    // (unit 12: a stored strip by name, e.g. "V2-80", drawn from its tracing: for a paused heart whose live trace would be flat)
    if (leads.length === 1 && STR.strips[leads[0]]) {
      const cv = el('canvas', 'l-strip'); cv.style.height = '96px'; cv.style.minHeight = '64px'; into.appendChild(cv); view.strip = null;
      requestAnimationFrame(() => drawFixedStrip(cv, leads[0], STR.strips[leads[0]].lead, stripRange([leads[0]]))); return cv;
    }
    const cv = el('canvas', 'l-strip'); cv.setAttribute('aria-label', `Lead ${leads.join(', ')}`);
    cv.style.height = `${(opts.big ? 150 : 96) * Math.max(1, leads.length * 0.75)}px`; cv.style.minHeight = `${leads.length > 1 ? 34 * leads.length : 64}px`;
    view.strip = cv; view.stripLeads = leads; view.stripWin = opts.big ? 2400 : 2600; view.stripFit = !opts.big; into.appendChild(cv); return cv;
  }

  // ------------------------------------------------------------------ the lesson player
  const P = { mode: 'home' };
  function startLesson(id, stepIdx = 0) {
    const i = allLessons.findIndex((x) => x.lesson.id === id); if (i < 0) return home();
    if (lockedUnit(allLessons[i].unit)) return paywall({ lesson: id, si: stepIdx });
    Object.assign(P, { mode: 'lesson', li: i, si: stepIdx, pi: 0, at: `l${id}` });
    run.key = {}; L.fresh(80); Object.assign(run, { rhythmOn: false, rhythmAt: null, vrAt: null, pacs: null, pvcs: null }); run.view = null;
    enterStep();
  }
  function cur() { const x = allLessons[P.li]; return { unit: x.unit, lesson: x.lesson, step: x.lesson.steps[P.si] }; }
  function enterStep(partIdx = 0) {
    const { unit, lesson, step } = cur();
    clearTimeout(P.auto); P.pi = partIdx; P.task = 0; P.answer = null; P.checked = false; P.doneTask = false; run.ringOk = false;
    bar(lesson.title, unit.id ? `Unit ${unit.id} · Lesson ${lesson.id.split('.')[1]}` : 'Lesson 0 · Introduction', step.kind);   // (unit 0: the teaser, Lesson 0)
    prog.last = { id: lesson.id, si: P.si }; save();   // (for the list's Continue card)
    L.onTap(null);
    layout(step.layout === 'B' && (step.tap || step.do) ? 'B' : step.layout);
    if (step.heart && step.heart.dim === false) E.dim.hidden = true;
    // heart: the step's own settings, then its parts up to this one. A beat fired on the way (a freeze-frame step, after Back
    // or from a live heart) starts from a fresh heart, then replays to this part's pause; fired into a beat still running
    // it would not conduct, no pause would come and the heart would play on
    const fires = [step.heart, ...(step.parts || []).slice(0, partIdx + 1).map((x) => x.heart)].some((h) => h && h.beat && !/\?$/.test(h.beat));
    if (fires) { L.restart(); delete run.key.quiet; delete run.key.rate; delete run.key.rhythm; }   // (always: a heart just recovered still beats differently)
    applyHeart(heartFor(step, 0), step.heart || {}, true);
    if (step.parts) for (let i = 0; i <= partIdx && i < step.parts.length; i++) applyHeart(heartFor(step, i), step.parts[i].heart || {});
    if ((step.tap || step.do) && step.layout === 'B') return taskView();
    if (step.question) return questionView();
    sheetView();
  }
  function stepText(step) {
    const parts = step.parts || [], k = P.pi;
    const out = el('div');
    if (step.text) out.appendChild(el('p', 'l-text', step.text));
    if (parts.some((p) => p.text)) {
      const p = el('p', 'l-text');
      if (step.mode === 'replace') p.textContent = (parts[k] && parts[k].text) || '';
      else parts.slice(0, k + 1).forEach((x, i) => { if (!x.text) return; const s = el('span', (i < k ? 'old' : '') + (step.mode === 'lines' ? ' line' : ''), `${x.text} `); p.appendChild(s); });   // ('lines': each part's text on a line of its own)
      out.appendChild(p);
    }
    if (step.captions === 'list') {   // (each part's caption added to a list, the current one bold)
      const ul = el('ul', 'l-caps'); parts.slice(0, k + 1).forEach((x, i) => { if (x.caption) ul.appendChild(el('li', i === k ? 'on' : '', x.caption)); }); if (ul.children.length > 3) { ul.classList.add('two'); ul.style.gridTemplateRows = `repeat(${Math.ceil(ul.children.length / 2)}, auto)`; } out.appendChild(ul);
    } else { const cap = parts[k] && parts[k].caption; if (cap) out.appendChild(el('p', 'l-cap', cap)); }
    if (step.note) out.appendChild(el('p', 'l-note', step.note));
    return out;
  }
  function sheetView() {
    const { step } = cur(); clearSheet();
    E.body.appendChild(el('div', 'l-kind', step.kind));
    E.body.appendChild(stepText(step));
    const part = step.parts && step.parts[P.pi], strip = (part && part.strip) || step.strip;
    // paper: on top (layout S), or on a full-text screen (E) filling the sheet under the text, every strip of the step at one
    // gain with its baseline centred
    const tops = (part && part.top) || step.top, sheetTops = step.layout === 'E' && tops;
    topPaper(sheetTops ? null : tops);
    if (step.card) {
      // an end card: the finding's name in large type, then the ECG criteria that define it ("Name. Criteria.", from unit 5;
      // a card may name several findings, each with its criteria). A name alone (a sentence, units 1-4): text size
      const c = step.card;
      if (c.items || c.criteria) for (const x of c.items || [c]) { E.body.appendChild(el('div', 'l-card', x.name)); E.body.appendChild(el('p', 'l-card-t', x.criteria)); }
      else E.body.appendChild(el(c.why || c.next ? 'div' : 'p', c.why || c.next ? 'l-card' : 'l-text', c.name));
      if (c.why) { E.body.appendChild(el('div', 'l-card-h', 'Why it matters')); E.body.appendChild(el('p', 'l-card-t', c.why)); }
      if (c.next) { E.body.appendChild(el('div', 'l-card-h', 'What to do next')); E.body.appendChild(el('p', 'l-card-t', c.next)); }
    }
    if (step.do) { view.said = el('p', 'l-said', ''); E.body.appendChild(view.said); L.onTap((x, y) => onFreeTap(x, y)); }
    // strips and graphs at the bottom of the sheet
    const media = el('div', 'l-media');
    if (strip) { addStrip(Array.isArray(strip) ? strip : [strip], { big: !!step.paper }, media); view.paperBox = step.paper === 'box'; }
    if (step.graph) { const g = el('canvas', 'l-graph'); view.graph = g; view.graphSpec = step.graph; pm.hist = []; media.appendChild(g); }
    const fx = (part && part.fixed) || step.fixed; if (fx) fixedCanvas(fx, media, 'l-strip');
    if (sheetTops) {
      const all = [step, ...(step.parts || [])].flatMap((x) => x.top || []).map((x) => x.strip).filter(Boolean), [lo, hi] = stripRange(all), r = Math.max(-lo, hi);
      media.classList.add('l-stack');
      // (x.group: a heading over the strips of one group, 9.3.2; the last part's list keeps the room of groups still to come)
      const fin = (step.parts && step.parts[step.parts.length - 1].top) || tops;
      for (let k = 0; k < Math.max(fin.length, step.slots || 0); k++) {
        const g = (fin[k] || {}).group;
        if (g) { const h = el('div', 'l-group', g); if (k >= tops.length) h.style.visibility = 'hidden'; media.appendChild(h); }
        if (k < tops.length) fixedCanvas({ range: [-r, r], ...tops[k] }, media, 'l-strip'); else media.appendChild(el('div', 'l-slot'));
      }   // (strips still to come: their room kept, so each is drawn the same size)
    }
    if (media.children.length) E.body.appendChild(media);
    placeTime();
    navButtons();
    requestAnimationFrame(fitHeart);
    // parts that move on by themselves
    if (part && part.auto) P.auto = setTimeout(() => { if (cur().step === step && P.pi < step.parts.length - 1) nextPart(); }, part.auto);
  }
  function nextPart() { const { step } = cur(); P.pi++; applyHeart(heartFor(step, P.pi), step.parts[P.pi].heart || {}); sheetView(); }
  function navButtons(mainLabel, mainFn, enabled = true) {
    const { step } = cur(); E.btns.innerHTML = '';
    const back = button('Back', back_); back.disabled = P.si === 0 && P.pi === 0; E.btns.appendChild(back);
    const more = step.parts && P.pi < step.parts.length - 1 && !mainFn;
    const label = mainLabel || (more ? 'Next' : step.button || 'Next');
    const b = button(label, mainFn || (() => (more ? (clearTimeout(P.auto), nextPart()) : next())), true); b.disabled = !enabled; E.btns.appendChild(b);
  }
  function back_() {
    clearTimeout(P.auto);
    const { step } = cur();
    if (step.parts && P.pi > 0) { enterStep(P.pi - 1); return; }
    if (P.si > 0) { P.si--; enterStep(0); }   // (the step before, from its start)
  }
  function next() {
    clearTimeout(P.auto);
    const { lesson, unit } = cur();
    if (P.si < lesson.steps.length - 1) { P.si++; enterStep(0); return; }
    prog.done[lesson.id] = true; delete prog.last; save();
    const last = unit.lessons[unit.lessons.length - 1] === lesson;
    if (last && unit.test) return startTest(unit.id);
    const nx = allLessons[P.li + 1]; if (nx) startLesson(nx.lesson.id); else home();
  }

  // a tap on the heart (layout B): find it, or make something happen
  function taskView() {
    const { step } = cur(); clearSheet();
    const t = step.tap, d = step.do;
    const item = t ? t.items[P.task] : d;
    if (item.view) L.view(item.view), run.key.view = JSON.stringify(item.view);
    if (step.kind) E.body.appendChild(el('div', 'l-kind', step.kind));   // (the step's kind over its ask, as on the other screens)
    E.body.appendChild(E.float);
    E.float.innerHTML = ''; E.float.appendChild(document.createTextNode(item.ask));
    if (t) E.float.appendChild(el('small', '', t.items.length > 1 ? `${P.task + 1} of ${t.items.length}` : ''));
    // (a lead along the bottom only when the step uses one; unit 11: a 12-lead, step.twelve { twelve, hl, groups })
    if (step.strip) addStrip([].concat(step.strip));
    view.tmedia = el('div', 'l-media l-tw'); E.body.appendChild(view.tmedia); run.blocked = null; run.tap1 = null;
    if (step.twelve) twelveIn(step.twelve);
    placeTime();
    navButtons('Skip', () => taskDone(true));
    L.onTap((x, y) => onTaskTap(x, y));
  }
  function say(msg, ok) {
    const s = E.float.querySelector('small') || E.float.appendChild(el('small'));
    s.textContent = msg; s.className = ok ? 'ok' : '';
  }
  function onTaskTap(x, y) {
    const { step } = cur(); const t = step.tap, d = step.do;
    const item = t ? t.items[P.task] : d, pick = (t || d).pick;
    const hit = L.pick(x, y, pick);
    if (!hit) { say('Nothing there. Try again.'); return; }
    if (d) {
      if (!d.accept.includes(hit.id)) { say(`That is ${L.names[hit.id] || hit.id}. ${d.hint || 'Tap the ventricle muscle.'}`); return; }
      if (d.action === 'occlude') { occludeTap(d, hit); return; }   // (unit 11)
      if (d.action === 'stimulate' && hit.cell !== undefined) { L.stimulate(hit.cell); run.beatT0 = L.sim.t; }
      if (d.action === 'pac' && hit.cell !== undefined) L.pac(hit.cell);   // (early, but after the T wave: it is conducted)
      if (d.action === 'pvc' && hit.cell !== undefined) firePvc(hit.cell);   // (after the last beat's T wave)
      if (d.action === 'cut') { L.block(d.cut); run.key.block = JSON.stringify(d.cut); }   // (units 8-9: the tap cuts a branch: d.cut, a block map)
      run.ringOk = true;
      // then: a second ask with the same tap, as often as the student likes (lesson 6.1: a PVC after every normal beat); Next ends it
      if (d.then && P.task === 1) { say(d.then.said || d.said || '', true); return; }
      if (d.then) {
        say(d.said || '', true); P.task = 1;
        setTimeout(() => { if (P.mode !== 'lesson' || cur().step !== step || P.task !== 1) return; E.float.firstChild.textContent = d.then.ask; navButtons('Next', () => taskDone()); }, d.wait || 2500);
        return;
      }
      say(d.said || 'A beat starts there…', true); L.onTap(null);
      // d.stay: the student watches what the tap did, then moves on with Next (units 9: the cut branches; the author, 2026-12-06)
      if (d.stay) { navButtons('Next', () => taskDone()); return; }
      setTimeout(() => { if (P.mode === 'lesson' && cur().step === step) taskDone(); }, d.wait || 2500);
      return;
    }
    const ok = item.target.includes(hit.id);
    if (ok) {
      flashRegion(hit, true);
      say(item.right || 'Correct.', true); L.onTap(null);
      setTimeout(() => { if (P.mode !== 'lesson' || cur().step !== step) return; P.task++; if (P.task >= t.items.length) taskDone(); else { L.onTap((a, b) => onTaskTap(a, b)); taskViewItem(); } }, item.right ? 1800 : 1100);
    } else {
      flashRegion(hit, false);
      const named = (item.wrong && item.wrong[hit.id]) || (t.names && t.names[hit.id]) || `That is ${L.names[hit.id] || hit.id}.`;
      say(named);
    }
  }
  // unit 11: an artery blocked with a double tap (the first tap alone says so), at the family's site (d.sites: LAD, LCX, RCA
  // to a site of L.ischemia); the time bar runs (d.run { to, ms }) and the sheet shows that artery's 12-lead (d.show); with
  // d.free the student blocks one artery after another (a tap on the blocked one takes the block away), Next ends it
  function occludeTap(d, hit) {
    const now = performance.now(), prev = run.tap1;
    if (d.free && run.blocked === hit.id) { run.blocked = null; run.tap1 = null; L.ischemia(null); run.key.isch = 'null'; showTime(0); twelveIn(null); say(d.show ? '' : d.removed || 'The block is taken away.', !d.show); return; }
    if (!prev || now - prev.t > 550 || prev.id !== hit.id) { run.tap1 = { t: now, id: hit.id }; say(d.once || 'Tap it twice, quickly, to block it.'); return; }
    run.tap1 = null; run.blocked = hit.id; run.ringOk = true; run.rings = [];
    const spec = { occl: [d.sites[hit.id]], h: 0 }; L.ischemia(spec); run.key.isch = JSON.stringify(spec);
    if (d.tint) { L.tint(tintSpec({ [hit.id]: d.tint })); run.key.tint = null; }
    showTime(0); if (d.run) timeRun(d.run.to, d.run.ms);
    twelveIn(d.show && d.show[hit.id]);
    if (d.show) say(''); else say((d.saidFor && d.saidFor[hit.id]) || d.said || `${L.names[hit.id]} is blocked.`, true);   // (with its 12-lead in the sheet, no line: the author, 2026-12-07)
    if (!d.free) L.onTap(null);
    navButtons('Next', () => taskDone());
  }
  function twelveIn(spec) { const m = view.tmedia; if (!m) return; m.innerHTML = ''; if (spec) twelveView(spec.twelve, m, spec); }
  function onFreeTap(x, y, d = cur().step.do) {
    const hit = L.pick(x, y, d.pick || ['tissue']);
    if (!hit || hit.cell === undefined) { view.said.textContent = 'Tap the heart muscle.'; return; }
    if (d.accept && !d.accept.includes(hit.id)) { view.said.textContent = `That is ${L.names[hit.id] || hit.id}.`; return; }
    L.stimulate(hit.cell); run.beatT0 = L.sim.t; run.rings = []; view.said.textContent = `A beat starts in ${L.names[hit.id] || 'the muscle'}…`;
  }
  function taskViewItem() {
    const { step } = cur(), item = step.tap.items[P.task];
    if (item.view) { L.view(item.view); run.key.view = JSON.stringify(item.view); }
    E.float.innerHTML = ''; E.float.appendChild(document.createTextNode(item.ask)); E.float.appendChild(el('small', '', `${P.task + 1} of ${step.tap.items.length}`));
    L.tint(tintSpec(cur().step.heart && cur().step.heart.tint)); run.key.tint = null;
  }
  let flashT = 0;
  function flashRegion(hit, ok) {
    clearTimeout(flashT);
    if (hit.kind === 'tissue') { L.tint([[hit.id === 'LV' ? 'LV' : hit.id, ok ? COLOURS.green : COLOURS.gold]]); }
    else if (hit.kind === 'valve') L.valves([hit.id]);
    else if (hit.kind === 'artery') L.arteries([hit.id]);
    else if (hit.kind === 'lead') L.leads({ show: 'all', hi: [hit.id], vector: false });
    else if (hit.kind === 'wall') L.tint([[hit.id, ok ? COLOURS.green : COLOURS.gold]]);
    run.key = { ...run.key, tint: null, valves: null, arteries: null, leads: null };
    flashT = setTimeout(() => { const s = P.mode === 'lesson' && cur().step; if (s && s.tap) applyHeart(heartFor(s, 0), {}); else if (P.mode === 'test') testHeartRestore(); }, 1400);
  }
  function taskDone(skipped) {
    L.onTap(null); clearTimeout(flashT);
    const { step } = cur();
    if (skipped && step.tap) { /* (nothing locked behind a right answer) */ }
    if (step.text) { // back to layout A with what happened
      layout(step.after || 'A'); clearSheet();
      if (step.afterHeart) applyHeart({ ...heartFor(step, 0), ...step.afterHeart }, step.afterHeart);
      E.body.appendChild(el('div', 'l-kind', step.kind)); E.body.appendChild(el('p', 'l-text', step.text));
      if (step.strip) addStrip([].concat(step.strip));
      // (afterTap: the heart still takes taps on the screen after, each one a beat where it lands; 5.1.4, the author 2026-12-06)
      if (step.afterTap) { view.said = el('p', 'l-said', ''); E.body.appendChild(view.said); L.onTap((x, y) => onFreeTap(x, y, step.afterTap)); }
      navButtons(); requestAnimationFrame(fitHeart); return;
    }
    next();
  }

  // unit 11: the 12 leads as buttons, in the 12-lead's own places, to pick the leads that show a change
  function leadGrid(into) {
    const g = el('div', 'l-leads'), picked = new Set(), btn = {}, api = { picked, onpick: null };
    for (const n of ['I', 'aVR', 'V1', 'V4', 'II', 'aVL', 'V2', 'V5', 'III', 'aVF', 'V3', 'V6']) {
      const b = el('button', '', n); b.type = 'button'; btn[n] = b;
      b.addEventListener('click', () => { if (g.dataset.locked) return; if (picked.has(n)) picked.delete(n); else picked.add(n); b.classList.toggle('on', picked.has(n)); if (api.onpick) api.onpick(picked); });
      g.appendChild(b);
    }
    into.appendChild(g);
    api.mark = (need, ok) => { g.dataset.locked = '1'; for (const [n, b] of Object.entries(btn)) { b.classList.remove('on'); if (need.includes(n)) b.classList.add(picked.has(n) ? 'right' : 'miss'); else if (picked.has(n)) b.classList.add(ok.includes(n) ? 'right' : 'wrong'); } };
    return api;
  }
  // right: every lead needed, and no lead outside the needed and the also-right ones
  const leadsRight = (picked, need, ok = []) => need.every((n) => picked.has(n)) && [...picked].every((n) => need.includes(n) || ok.includes(n));
  // a question with choices (layout C)
  function questionView() {
    const { step } = cur(), q = step.question; clearSheet();
    E.body.appendChild(el('div', 'l-kind', step.kind));
    if (step.graph && step.graph.static) { const g = el('canvas', 'l-graph'); g.style.height = '110px'; view.graph = g; view.graphSpec = step.graph; E.body.appendChild(g); }
    E.body.appendChild(el('p', 'l-text', q.ask));
    if (q.leads) {   // (pick the leads: the needed ones green, those missed dashed, wrong ones struck through; then the heart's afterHeart)
      topPaper(null);
      const grid = leadGrid(E.body), need = q.leads.need, okL = q.leads.ok || [];
      grid.onpick = (p) => navButtons('Check', checkLeads, p.size > 0);
      navButtons('Check', checkLeads, false);
      requestAnimationFrame(fitHeart);
      return;
      function checkLeads() {
        const ok = leadsRight(grid.picked, need, okL); grid.mark(need, okL);
        E.body.appendChild(el('p', `l-verdict ${ok ? 'ok' : 'no'}`, ok ? (q.right || 'Correct.') : `The leads are ${need.join(', ')}${okL.length ? ` (${okL.join(', ')} also right)` : ''}.`));
        if (step.afterHeart) applyHeart({ ...heartFor(step, 0), ...step.afterHeart }, step.afterHeart);
        navButtons(); fitHeart(); E.body.scrollTop = E.body.scrollHeight;
      }
    }
    // (with paper on top, the choices' strips are drawn there, lettered, and the choices are words)
    const onTop = step.layout === 'S';
    topPaper(onTop ? (step.top || q.choices.map((c, i) => ({ strip: c.strip, label: `${String.fromCharCode(65 + i)}` }))) : null);
    choiceCards(q.choices.map((c) => ({ text: c.text, strip: onTop ? null : c.strip, graph: c.graph, label: c.label })), (i) => { P.answer = i; navButtons('Check', check, true); });
    navButtons('Check', check, false);
    requestAnimationFrame(fitHeart);
    function check() {
      const i = P.answer, c = q.choices[i], right = q.choices.findIndex((x) => x.correct);
      markChoices(i, right, c.correct ? (q.right || null) : (c.feedback || null));
      E.body.appendChild(el('p', `l-verdict ${c.correct ? 'ok' : 'no'}`, c.correct ? 'Correct.' : `The answer is ${q.choices[right].text ? lowerFirst(q.choices[right].text) : `${String.fromCharCode(65 + right)}.`}`));
      navButtons(); fitHeart();
      E.body.scrollTop = E.body.scrollHeight;
    }
  }
  function choiceCards(list, onPick) {
    const box = el('div', 'l-choices'); E.body.appendChild(box);
    const range = stripRange(list.map((c) => c.strip));
    list.forEach((c, i) => {
      const b = el('button', 'l-choice'); b.type = 'button';
      const ct = el('span', 'l-ct'); ct.appendChild(el('span', 'l-letter', `${String.fromCharCode(65 + i)}.`)); ct.appendChild(document.createTextNode(c.text)); b.appendChild(ct);
      if (c.strip || c.graph) b.classList.add('m');
      if (!c.text) b.classList.add('only');
      if (c.strip) { const cv = el('canvas'); b.appendChild(cv); requestAnimationFrame(() => drawFixedStrip(cv, c.strip, c.strip === 'flat' || c.label !== undefined ? c.label || '' : STR.strips[c.strip].lead, range)); }
      if (c.graph) { const cv = el('canvas', 'g'); b.appendChild(cv); requestAnimationFrame(() => drawMiniGraph(cv, c.graph)); }
      b.addEventListener('click', () => { if (box.dataset.locked) return; for (const x of box.children) x.classList.remove('sel'); b.classList.add('sel'); onPick(i); });
      box.appendChild(b);
    });
    view.choices = box;
  }
  function markChoices(i, right, fb) {
    const box = view.choices; box.dataset.locked = '1';
    [...box.children].forEach((b, k) => { b.classList.remove('sel'); if (k === right) b.classList.add('right'); else if (k === i) b.classList.add('wrong'); });
    if (fb) box.children[i].appendChild(el('span', 'l-fb', fb));
  }

  // ------------------------------------------------------------------ typed answers (the tests' 12-leads, from unit 4)
  // As in Training: the rhythm and any findings, in any order, typed with the in-app keyboard and picked from the suggestions; the
  // names and synonyms are Training's (src/training_vocab.txt), limited to the terms taught so far (each unit's `vocab`
  // lists the ones it adds). Right when the rhythm and the findings are exactly the key's (no partial credit); one hint
  // per question; a result screen with the answer and what the ECG shows. The first time, a walk-through of the steps.
  const VOCAB = [], BY_ID = {};
  {
    let kind = null;
    for (const raw of JSON.parse($('learn-vocab').textContent).split('\n')) {
      const line = raw.trim();
      if (/^##\s*rhythms/i.test(line)) { kind = 'rhythm'; continue; }
      if (/^##\s*findings/i.test(line)) { kind = 'finding'; continue; }
      if (!line || line.startsWith('#') || !kind) continue;
      const [id, name, syn = '', flags = ''] = line.split('|').map((x) => x.trim());
      if (id && name) { const t = { id, name, kind, rank: VOCAB.length, syn: syn.split(',').map((x) => x.trim()).filter(Boolean), region: /\bregion\b/.test(flags) }; VOCAB.push(t); BY_ID[id] = t; }
    }
  }
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // (Training's matching, src/training.js: the start of a word of the name or a synonym, initials, an exact synonym first)
  function matchTerm(t, q) {
    const qs = q.replace(/ /g, ''), from = (n) => { const w = n.split(' '); return w.map((_, i) => w.slice(i).join('')); };
    const name = norm(t.name), nw = name.split(' ');
    let tier = null, via = '';
    if (name.replace(/ /g, '') === qs) tier = 0;
    else if (name.replace(/ /g, '').startsWith(qs)) tier = 1;
    else if (nw.includes(qs)) tier = 2;
    else if (from(name).some((x) => x.startsWith(qs))) tier = 3;
    const ini = (x) => { const w = norm(x).split(' ').filter(Boolean); return w.length > 1 ? w.map((y) => y[0]).join('') : ''; };
    if (qs.length >= 2) for (const x of [t.name, ...t.syn]) {
      const i = ini(x); if (!i) continue;
      const it = x === t.name ? 1 : 2;
      if (i === qs && (tier === null || tier > it)) { tier = it; if (x !== t.name) via = x; }
      else if (i.startsWith(qs) && (tier === null || tier > 3)) { tier = 3; if (x !== t.name) via = x; }
    }
    for (const sy of t.syn) {
      const n = norm(sy), ns = n.replace(/ /g, '');
      if (ns === qs) return { tier: 0, via: sy };
      if ((tier === null || tier > 1) && !n.includes(' ') && ns.startsWith(qs)) { tier = 1; via = sy; }
      if (tier === null && from(n).some((x) => x.startsWith(qs))) { tier = 4; via = sy; }
    }
    return tier === null ? null : { tier, via };
  }
  // (unit 11: a finding with a location asks for its lead groups after it is picked, Training's groups; aVR has its own term)
  const REGS = [{ id: 'septal', name: 'Septal', col: '#1aa6c8' }, { id: 'anterior', name: 'Anterior', col: '#d99a00' }, { id: 'lateral', name: 'Lateral', col: '#1f9d55' }, { id: 'inferior', name: 'Inferior', col: '#2f63f0' }];
  const regName = (ids) => ids.map((r) => REGS.find((x) => x.id === r).name.toLowerCase()).join(', ');
  const fId = (f) => (typeof f === 'string' ? f : f.id);
  const unitVocab = (u) => (u.final ? new Set(VOCAB.map((t) => t.id)) : new Set(DATA.units.filter((x) => x.id <= u.id).flatMap((x) => x.vocab || [])));   // (the final test: all of Training's)
  function readQuestion(q, u, go) {
    const voc = unitVocab(u), R = { q, typed: '', picked: q.given ? [q.given] : [], regs: {}, phase: 'answer', voc, hasFind: VOCAB.some((t) => t.kind === 'finding' && voc.has(t.id)), intro: !prog.readIntro };
    layout('K'); P.read = R; R.top = q.top ? q.top.map((x) => ({ ...x })) : null; topPaper(R.top); E.btns.innerHTML = '';
    // (no question line: the instruction sits where the chips go, and Hint takes the keyboard's Clear key, as Training's
    // screen but for that key; the author, 2026-12-06)
    const slot = el('div', 'l-aslot'), frow = el('div', 'l-frow'), field = el('div', 'l-field'), sub = button('Submit', submit, true);
    field.innerHTML = '<span class="typed"></span><span class="caret"></span><span class="ph"></span>'; frow.append(field, sub);
    const kbd = el('div', 'l-kbd'); kbd.setAttribute('aria-label', 'Keyboard');
    const rp = el('div', 'l-region'); rp.hidden = true;   // (Training's lead-group panel, in the keyboard's place)
    E.body.append(slot, frow, kbd, rp);
    // the hint and the first-time walk-through open over the screen and close: the ECG and the keyboard keep their size
    const popup = (title, text, cls, then) => {
      const m = el('div', 'l-modal'), c = el('div', `l-modal-c ${cls}`); c.append(el('h4', '', title), el('p', '', text));
      const close = () => { m.remove(); R.modal = null; if (then) then(); };
      c.appendChild(button('OK', close, true)); m.appendChild(c); m.addEventListener('click', (e) => { if (e.target === m) close(); });
      root.appendChild(m); R.modal = close;
    };
    const hint = () => popup('Hint', q.hint || '', 'm-hint');
    if (R.intro) popup('How to answer', 'Type the first letters of anything you see, one at a time, in any order. Every answer needs a rhythm. Double tap the ECG to expand it.', 'm-intro', () => { prog.readIntro = true; save(); });
    // the keyboard: letters or numbers; Add picks the first suggestion; holding delete repeats
    const keys = (r) => [...r].map((c) => `<button type="button" data-k="${c}">${c}</button>`).join('');
    const drawKbd = (num) => {
      kbd.innerHTML = (num ? `<div class="row">${keys('1234567890')}</div><div class="row">${keys(':/-')}</div>` : `<div class="row">${keys('qwertyuiop')}</div><div class="row">${keys('asdfghjkl')}</div>`)
        + `<div class="row"><button type="button" class="wide add" data-k="add" aria-label="Add the first suggestion">Add</button>${num ? '<span class="gap"></span>' : keys('zxcvbnm')}<button type="button" class="wide" data-k="del" aria-label="Delete">⌫</button></div>`
        + `<div class="row"><button type="button" class="wide fn" data-k="num">${num ? 'abc' : '123'}</button><button type="button" class="space" data-k=" ">space</button><button type="button" class="wide fn khint" data-k="hint">Hint</button></div>`;
      kbd.dataset.num = num ? '1' : '';
    };
    drawKbd(false);
    let rep = null;
    kbd.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('button'); if (!b || R.phase !== 'answer') return;
      e.preventDefault(); b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 120);
      const k = b.dataset.k;
      if (k === 'add') { addFirst(); return; }
      if (k === 'num') { drawKbd(!kbd.dataset.num); return; }
      if (k === 'hint') return;   // (on its click, below: opened on the press, the release landed on the popup's backdrop and closed it)
      if (k === 'del') { del(); clearInterval(rep); const t0 = Date.now(); rep = setInterval(() => { if (Date.now() - t0 > 400) del(); }, 70); return; }
      type(k);
    });
    kbd.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.dataset.k === 'hint' && R.phase === 'answer') hint(); });
    const stop = () => clearInterval(rep);
    kbd.addEventListener('pointerup', stop); kbd.addEventListener('pointercancel', stop); kbd.addEventListener('pointerleave', stop);
    R.key = (e) => {   // (a hardware keyboard too)
      if (R.modal) { if (e.key === 'Enter' || e.key === 'Escape') { R.modal(); return true; } return false; }
      if (e.metaKey || e.ctrlKey || e.altKey) return false;
      if (/^[a-z0-9 :/-]$/i.test(e.key)) type(e.key.toLowerCase());
      else if (e.key === 'Backspace') del();
      else if (e.key === 'Enter') { if (!addFirst()) submit(); }
      else return false;
      return true;
    };
    function type(k) { if (k === ' ' && (!R.typed || R.typed.endsWith(' '))) return; if (R.typed.length < 30) { R.typed += k; update(); } }
    function del() { if (R.typed) { R.typed = R.typed.slice(0, -1); update(); } }
    const rhythmOf = () => R.picked.find((id) => BY_ID[id].kind === 'rhythm');
    const may = (t) => t.kind === 'rhythm' || R.hasFind;   // (a question with findings takes both, in any order; the others a rhythm)
    function suggestions() {
      const qn = norm(R.typed), list = [];
      if (qn.replace(/ /g, '').length < 2) return { list, qn };
      for (const t of VOCAB) { if (!may(t) || !voc.has(t.id) || R.picked.includes(t.id)) continue; const m = matchTerm(t, qn); if (m) list.push({ t, ...m }); }
      list.sort((a, b) => (a.tier - b.tier) || (a.t.rank - b.t.rank));
      return { list, qn };
    }
    function addFirst() { const b = slot.querySelector('button.sug'); if (b) { pick(b.dataset.id); return true; } return false; }
    function pick(id) {
      R.typed = '';
      // (where only the rhythm is asked a new one replaces it; else a second one stays beside the first)
      if (BY_ID[id].kind === 'rhythm') { const rs = R.hasFind ? R.picked.filter((x) => BY_ID[x].kind === 'rhythm') : []; R.picked = [...rs, id, ...R.picked.filter((x) => BY_ID[x].kind !== 'rhythm')]; } else R.picked.push(id);
      if (BY_ID[id].region) { R.regs[id] = []; R.phase = 'region'; R.cur = id; }   // (then its lead groups)
      update();
    }
    const chipName = (id) => (R.regs[id] ? `${BY_ID[id].name}, ${R.regs[id].length ? regName(R.regs[id]) : '?'}` : BY_ID[id].name);
    function update() {
      // the lead groups of the finding just picked, as Training asks: tap the groups on the ECG (tinted, dashed; solid once
      // picked) or the buttons; Done keeps the finding, Cancel drops it
      const top12 = R.top && R.top.find((x) => x.twelve), redraw = () => (view.fixed || []).forEach((f) => f());
      if (R.phase === 'region') {
        const id = R.cur, rs = R.regs[id], tog = (g) => { const i = rs.indexOf(g); if (i >= 0) rs.splice(i, 1); else rs.push(g); update(); };
        frow.hidden = true; kbd.hidden = true; rp.hidden = false; rp.innerHTML = '';
        const t = el('div', 'title'); t.innerHTML = `<b>${BY_ID[id].name}</b>: tap the lead groups on the ECG${wide12(E.top) ? '' : ' (swipe for the chest leads)'}, or pick them here.`;
        const acts = el('div', 'acts'), cancel = button('Cancel', () => { R.picked = R.picked.filter((y) => y !== id); delete R.regs[id]; endRegion(); }), done = button('Done', () => endRegion(), true); done.disabled = !rs.length; acts.append(cancel, done);
        const grid = el('div', 'grid');
        for (const g of GROUPS) { const gid = g.name.toLowerCase(), on = rs.includes(gid), b = el('button', '', `${on ? '✓ ' : ''}${g.name}`); b.type = 'button'; b.setAttribute('aria-pressed', on); b.style.borderColor = on ? `rgb(${g.col})` : ''; b.appendChild(el('small', '', g.leads.join(' '))); b.addEventListener('click', () => tog(gid)); grid.appendChild(b); }
        rp.append(t, acts, grid);
        if (top12) { top12.regions = true; top12.picked = new Set(rs); top12.onLead = (lead) => { const g = GROUPS.find((x) => x.leads.includes(lead)); if (g) tog(g.name.toLowerCase()); }; redraw(); }
        chips(); return;
      }
      function endRegion() { R.phase = 'answer'; R.cur = null; frow.hidden = false; kbd.hidden = false; rp.hidden = true; if (top12) { delete top12.regions; delete top12.picked; delete top12.onLead; redraw(); } update(); }
      const typing = R.typed.length > 0;
      frow.lastElementChild.style.opacity = rhythmOf() ? '' : 0.5;   // (Submit)
      field.querySelector('.typed').textContent = R.typed;
      field.querySelector('.ph').textContent = typing ? '' : !R.hasFind && !rhythmOf() ? 'Type the rhythm' : !R.picked.length ? 'What do you see?' : !rhythmOf() ? 'Add a rhythm to submit' : R.hasFind ? 'Add more, or Submit' : 'Submit, or type to change it';
      slot.innerHTML = '';
      if (typing) {   // (the suggestions take the chips' place while typing)
        const { list, qn } = suggestions();
        if (qn.replace(/ /g, '').length < 2) slot.appendChild(el('span', 'prompt', 'one more letter…'));
        else if (!list.length) slot.appendChild(el('span', 'prompt', `${R.hasFind ? 'Nothing' : 'No rhythm'} ${u.final ? '' : 'from the lessons so far '}starts with “${R.typed}”`));
        for (const { t, via } of list) { const b = el('button', 'sug', t.name); b.type = 'button'; b.dataset.id = t.id; if (via) b.appendChild(el('small', '', via)); b.addEventListener('click', () => pick(t.id)); slot.appendChild(b); }
      } else if (!R.picked.length) slot.appendChild(el('span', 'prompt', R.hasFind ? 'Name the rhythm and each finding you see, in any order.' : 'Name the rhythm.'));
      else chips(true);
      if (!typing && q.given && R.picked.length === 1) slot.appendChild(el('span', 'prompt', 'Add each finding you see.'));   // (the rhythm given: the instruction after it)
      slot.scrollLeft = 0;
      fitK();
    }
    function chips(keep) {
      if (!keep) slot.innerHTML = '';
      for (const id of R.picked) {
        const b = el('button', `achip${BY_ID[id].kind === 'rhythm' ? ' rhythm' : ''}`, chipName(id)); b.type = 'button';
        if (id === q.given) { b.disabled = true; slot.appendChild(b); continue; }   // (a rhythm given by the question: filled in, the student adds the findings)
        b.appendChild(el('span', 'x', '✕'));
        b.addEventListener('click', () => { if (R.phase === 'region') return; R.picked = R.picked.filter((x) => x !== id); delete R.regs[id]; update(); }); slot.appendChild(b);
      }
    }
    function submit() {
      if (R.phase !== 'answer') return;
      if (!rhythmOf()) { field.classList.remove('shake'); void field.offsetWidth; field.classList.add('shake'); if (!R.typed) field.querySelector('.ph').textContent = 'Add a rhythm to submit'; return; }
      if (R.phase === 'region') return;
      const k = q.key, rhs = R.picked.filter((id) => BY_ID[id].kind === 'rhythm'), good = [k.rhythm, ...(k.alt || []), ...(k.same || [])], rh = rhs.find((id) => id === k.rhythm) || rhs.find((id) => good.includes(id)) || rhs[0], fs = R.picked.filter((id) => BY_ID[id].kind !== 'rhythm'), want = (k.findings || []).map(fId);
      // (optional: findings also right alongside the key's, as Training's keys: PVCs beside bigeminy, a couplet beside NSVT)
      // (altFindings: other sets of findings that are also right, unit 9's bifascicular block for RBBB with LAFB)
      // (unit 11: a finding of the key with lead groups, { id, regions, ok, any }: right with every region of `regions` (any
      // one of them with any: diffuse ST depression) and none outside `regions` and `ok`)
      const regOk = (f) => { if (typeof f === 'string' || !R.regs[f.id]) return true; const p = R.regs[f.id], allow = [...(f.regions || []), ...(f.ok || [])]; return (f.any ? p.length > 0 : (f.regions || []).every((r) => p.includes(r))) && p.every((r) => allow.includes(r)); };
      // (the final test's keys are Training's: `same`, a rhythm named instead of the key's, full credit; `neutral` and `notAsked`,
      // findings that neither count nor cost)
      const extra = [...(k.optional || []), ...(k.neutral || []), ...(k.notAsked || []).map((x) => x.id)];
      // (another rhythm named besides: right if it is true of the ECG, sinus rhythm under an AV block; with two to name (key.under) both)
      const more = rhs.filter((id) => id !== rh), true2 = [...(k.also || (['mobitz1', 'mobitz2', 'avb2to1', 'chb'].includes(k.rhythm) && !k.under ? ['sinus', 'sinusBrady', 'sinusTachy'] : [])), ...(k.under ? [k.under] : [])];
      const ok = good.includes(rh) && (!k.under || rhs.includes(k.under)) && more.every((id) => true2.includes(id)) && [want, ...(k.altFindings || [])].some((w) => w.every((id) => fs.includes(id)) && fs.every((id) => w.includes(id) || extra.includes(id)))
        && (k.findings || []).every(regOk);
      P.checked = true; if (ok) P.score++; else P.misses.push(q);
      R.phase = 'result'; showResult(ok, rh, fs, more, true2);
    }
    function showResult(ok, rh, fs, more = [], true2 = []) {
      // as Training's result (the author, 2026-12-08): one row of chips, each marked by what it was; correct (green),
      // partly correct (orange: the right finding, other lead groups), missed (dashed), not present (red, struck
      // through), also true (green: a true finding the key does not ask for), cannot be judged (dotted)
      E.body.innerHTML = '';   // (the sheet keeps its height: the ECG keeps its size)
      const k = q.key, res = el('div', 'l-res'), right = [k.rhythm, ...(k.alt || []), ...(k.same || [])];
      const also = [...(k.optional || []), ...(k.notAsked || []).map((x) => x.id)], neutral = k.neutral || [];
      res.appendChild(el('p', `l-verdict ${ok ? 'ok' : 'no'}`, ok ? 'Correct.' : 'Not quite.'));
      const keyF = (id) => (k.findings || []).find((f) => fId(f) === id), rows = [];
      const regLabel = (f) => (f && typeof f !== 'string' && f.regions && f.regions.length ? (f.any && f.regions.length >= 4 ? `Widespread ${BY_ID[f.id].name}` : `${BY_ID[f.id].name}, ${f.any ? `any of ${regName(f.regions)}` : regName(f.regions)}`) : BY_ID[fId(f)].name);
      if (right.includes(rh)) rows.push({ cls: 'ok', label: BY_ID[rh].name });
      else rows.push({ cls: 'bad', label: BY_ID[rh].name, tag: 'not this rhythm' }, { cls: 'miss', label: BY_ID[k.rhythm].name, tag: 'missed' });
      for (const id of more) rows.push(true2.includes(id) ? { cls: 'ok', label: BY_ID[id].name } : { cls: 'bad', label: BY_ID[id].name, tag: 'not this rhythm' });
      if (k.under && rh !== k.under && !more.includes(k.under)) rows.push({ cls: 'miss', label: BY_ID[k.under].name, tag: 'missed' });
      // the set of findings the answer comes closest to (the key's, or one of its alternatives)
      const sets = [(k.findings || []).map(fId), ...(k.altFindings || [])], want = sets.reduce((b, w) => (w.filter((id) => fs.includes(id)).length > b.filter((id) => fs.includes(id)).length ? w : b), sets[0]);
      for (const id of want) {
        const f = keyF(id) || id;
        if (!fs.includes(id)) { rows.push({ cls: 'miss', label: regLabel(f), tag: 'missed' }); continue; }
        if (typeof f === 'string' || !f.regions || !R.regs[id]) { rows.push({ cls: 'ok', label: chipName(id) }); continue; }
        const p = R.regs[id], allow = [...(f.regions || []), ...(f.ok || [])], good = (f.any ? p.length > 0 : f.regions.every((r) => p.includes(r))) && p.every((r) => allow.includes(r));
        rows.push(good ? { cls: 'ok', label: chipName(id) } : { cls: 'part', label: chipName(id), tag: `leads: ${f.any ? `any of ${regName(f.regions)}` : regName(f.regions)}` });
      }
      for (const id of fs) {
        if (want.includes(id)) continue;
        if (also.includes(id) || sets.some((w) => w.includes(id))) rows.push({ cls: 'ok', label: chipName(id), tag: 'also true' });
        else if (neutral.includes(id)) rows.push({ cls: 'info', label: chipName(id), tag: 'cannot be judged here' });
        else rows.push({ cls: 'bad', label: chipName(id), tag: 'not present' });
      }
      const c = el('div', 'chips');
      for (const r of rows) { const ch = el('span', `achip ${r.cls}`, r.label); if (r.tag) ch.appendChild(el('span', 'atag', ` ${r.tag}`)); c.appendChild(ch); }
      res.appendChild(c);
      const lg = el('div', 'l-legend'); lg.innerHTML = '<span class="g-ok">correct</span><span class="g-part">partly correct</span><span class="g-miss">missed</span><span class="g-bad">not present</span>'; res.appendChild(lg);
      if (q.explain) res.appendChild(el('p', 'l-text', q.explain));
      E.body.appendChild(res);
      E.btns.innerHTML = ''; E.btns.appendChild(button(P.qi < P.unit.test.length - 1 ? 'Next' : 'See score', go, true));
      E.body.scrollTop = 0;
    }
    // the sheet's height: what the answer and the keyboard need, the ECG the rest
    function fitK() { if (R.phase !== 'answer') return; requestAnimationFrame(() => { const need = [...E.body.children].reduce((a, x) => a + (x.hidden ? 0 : x.offsetHeight + 6), -1);   /* (the rows, 6 px apart, the 4 px above them and the sheet's 1 px edge) */ if (need === R.lkb) return; R.lkb = need; document.body.style.setProperty('--lkb', `${need}px`); requestAnimationFrame(() => (view.fixed || []).forEach((f) => f())); }); }
    update();
  }
  addEventListener('keydown', (e) => { if (P.read && P.read.phase === 'answer' && P.read.key && P.read.key(e)) e.preventDefault(); });

  // ------------------------------------------------------------------ unit tests
  function startTest(unitId) {
    const unit = DATA.units.find((u) => u.id === unitId);
    if (lockedUnit(unit)) return paywall({ test: unitId });
    Object.assign(P, { mode: 'test', unit, qi: 0, score: 0, misses: [], at: `t${unitId}` }); timeBar(null);
    run.key = {}; L.fresh(80); Object.assign(run, { rhythmOn: false, rhythmAt: null, vrAt: null, pacs: null, pvcs: null, rings: [], ringOk: false });   // (no lesson ring left over the test's paper)
    testQuestion();
  }
  // (a tap question's own heart settings on top: the accessory pathway, unit 8's test)
  const testHeart = (q) => ({ ...DEF, view: q.view || 'outside', quiet: true, paused: true, leads: q.leads ? { show: q.leads, vector: false } : null, ...(q.type === 'tap' && q.heart ? q.heart : {}) });
  function testHeartRestore() { const q = P.unit.test[P.qi]; run.key.tint = run.key.valves = run.key.arteries = run.key.leads = null; applyHeart(testHeart(q), {}); }
  function testQuestion() {
    const u = P.unit, q = u.test[P.qi]; clearSheet(); L.onTap(null);
    bar(u.final ? 'Final test' : `Unit ${u.id} test`, `Question ${P.qi + 1} of ${u.test.length}`);
    E.dots.innerHTML = '';
    P.answer = null; P.checked = false;
    const done = (ok, rightText) => {
      P.checked = true; if (ok) P.score++; else P.misses.push(q);
      E.body.appendChild(el('p', `l-verdict ${ok ? 'ok' : 'no'}`, ok ? 'Correct.' : `Not quite. ${rightText || ''}`));
      const go = () => { P.qi++; if (P.qi < u.test.length) testQuestion(); else testScore(); };
      // (as on the heart: a right answer goes on by itself after a moment; a wrong one waits, with the answer, for Next)
      E.btns.innerHTML = '';
      if (ok) setTimeout(() => { if (P.mode === 'test' && P.unit === u && P.unit.test[P.qi] === q) go(); }, 1000);
      else E.btns.appendChild(button(P.qi < u.test.length - 1 ? 'Next' : 'See score', go, true));
      E.body.scrollTop = E.body.scrollHeight;
    };
    if (q.type === 'read') return readQuestion(q, u, () => { P.qi++; if (P.qi < u.test.length) testQuestion(); else testScore(); });
    if (q.type === 'tap') {
      // on the heart: a right tap goes straight on to the next question; a wrong one (or "I don't know") rings the answer
      layout('B'); applyHeart(testHeart(q), {});
      E.body.prepend(E.float); E.float.innerHTML = ''; E.float.appendChild(document.createTextNode(q.ask)); E.float.appendChild(el('small'));
      const nextQ = () => { run.rings = []; P.qi++; if (P.qi < u.test.length) testQuestion(); else testScore(); };
      const missed = (msg) => {
        P.checked = true; P.misses.push(q); L.onTap(null);
        run.rings = [q.target[0]]; say(msg); E.btns.innerHTML = '';
        E.btns.appendChild(button(P.qi < u.test.length - 1 ? 'Next' : 'See score', nextQ, true));
      };
      const answer = q.target.map((t) => L.names[t]).filter(Boolean).join(' or ');
      E.btns.appendChild(button("I don't know", () => missed(`The answer (ringed): ${answer}.`)));
      L.onTap((x, y) => {
        const hit = L.pick(x, y, q.pick); if (!hit) { say('Nothing there. Try again.'); return; }
        const ok = q.target.includes(hit.id);
        // (unit 12: q.occlude { LAD, LCX, RCA: site }: a double tap blocks the artery, as in the lessons; the first tap alone says so)
        if (q.occlude) {
          const now = performance.now(), prev = run.tap1;
          if (!prev || now - prev.t > 550 || prev.id !== hit.id) { run.tap1 = { t: now, id: hit.id }; say('Tap it twice, quickly, to block it.'); return; }
          run.tap1 = null; if (q.occlude[hit.id]) { const spec = { occl: [q.occlude[hit.id]], h: 1 }; L.ischemia(spec); run.key.isch = JSON.stringify(spec); }
        }
        flashRegion(hit, ok);
        if (ok) { L.onTap(null); P.checked = true; P.score++; say(q.right || 'Correct.', true); E.btns.innerHTML = ''; setTimeout(() => { if (P.mode === 'test' && P.unit === u && P.unit.test[P.qi] === q) nextQ(); }, q.right ? 1800 : 1000); }
        else missed(`That is ${L.names[hit.id] || hit.id}. The answer (ringed): ${answer}.`);
      });
      return;
    }
    // a question on the live heart (unit 5): the heart on top with its settings (a rhythm), lead II live under the question
    if (q.heart) { layout('A'); topPaper(null); applyHeart({ ...DEF, view: 'cut', ...q.heart }, q.heart, true); requestAnimationFrame(fitHeart); }
    else { if (run.rhythmOn) applyHeart(testHeart(q), {}, true); layout(q.top ? 'S' : 'E'); topPaper(q.top || null); }
    E.body.appendChild(el('p', 'l-text', q.ask));
    if (q.heart && q.strip) addStrip([q.strip]).style.height = '72px';   // (low: the choices fit under it)
    if (q.type === 'choice') {
      choiceCards(q.choices.map((t, i) => ({ text: t, strip: q.strips && q.strips[i], label: q.labels ? q.labels[i] : undefined })), (i) => { P.answer = i; E.btns.innerHTML = ''; E.btns.appendChild(button('Check', check, true)); });
      E.btns.appendChild(Object.assign(button('Check', () => {}, true), { disabled: true }));
      function check() { const ok = P.answer === q.answer; markChoices(P.answer, q.answer, null); done(ok, `The answer is ${lowerFirst(q.choices[q.answer])}.`); }
    } else if (q.type === 'order') {
      const seq = el('div', 'l-seq'), pool = el('div', 'l-order'), picked = [];
      E.body.appendChild(el('p', 'l-note', 'Tap them in order, first to last.')); E.body.appendChild(seq); E.body.appendChild(pool);
      const shuffled = q.items.map((t, i) => [t, (i * 7 + 3) % q.items.length]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      for (const t of shuffled) { const b = el('button', '', t); b.type = 'button'; b.addEventListener('click', () => { if (P.checked) return; picked.push(t); b.disabled = true; seq.appendChild(el('span', '', t)); if (picked.length === q.items.length) { E.btns.innerHTML = ''; E.btns.appendChild(button('Check', check, true)); } }); pool.appendChild(b); }
      E.btns.appendChild(button('Clear', () => { if (P.checked) return; picked.length = 0; seq.innerHTML = ''; for (const b of pool.children) b.disabled = false; E.btns.innerHTML = ''; }));
      function check() { const ok = picked.every((t, i) => t === q.items[i]); [...seq.children].forEach((s, i) => s.classList.add(picked[i] === q.items[i] ? 'ok' : 'no')); done(ok, `The order is ${q.items.join(' → ')}.`); }
    } else if (q.type === 'leads') {   // (unit 11: pick the leads)
      const grid = leadGrid(E.body), okL = q.ok || [];
      grid.onpick = (p) => { E.btns.innerHTML = ''; const b = button('Check', check, true); b.disabled = !p.size; E.btns.appendChild(b); };
      E.btns.appendChild(Object.assign(button('Check', () => {}, true), { disabled: true }));
      function check() { const ok = leadsRight(grid.picked, q.need, okL); grid.mark(q.need, okL); done(ok, `The leads are ${q.need.join(', ')}.`); }
    } else if (q.type === 'graph') {
      const g = el('canvas', 'l-graph'); g.style.height = '190px'; E.body.appendChild(g); const spec = { type: 'ap', static: 'full' };
      requestAnimationFrame(() => drawAP(g, spec, false));
      g.addEventListener('click', (e) => {
        if (P.checked) return; const r = g.getBoundingClientRect(), dpr = g.width / r.width, x = (e.clientX - r.left) * dpr, h = spec.hit;
        const t = h.x0 + (x / g.width) * 620, s = t - h.tAct, ph = phaseOf(s, h.apd, h.rw);
        const ctx = g.getContext('2d'); ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(x, (e.clientY - r.top) * dpr, 6 * dpr, 0, 7); ctx.fill();
        done(ph === 'plateau', 'The plateau is the long, nearly flat top after the upstroke.');
      });
    }
  }
  function testScore() {
    const u = P.unit, n = u.test.length; clearSheet(); topPaper(null); layout('E');
    bar(u.final ? 'Final test' : `Unit ${u.id} test`, 'Score');
    prog.tests[u.id] = Math.max(prog.tests[u.id] || 0, P.score); save();
    E.body.appendChild(el('div', 'l-kind', u.title));
    E.body.appendChild(el('div', 'l-score', `${P.score} / ${n}`));
    if (u.final) {   // (the final test: the score by Training's four skills, then on to Training)
      const sk = el('div', 'l-skills');
      for (const [k, name] of [['rhythm', 'Rhythm'], ['conduction', 'Conduction'], ['ischemia', 'Ischemia'], ['conditions', 'Conditions']]) {
        const qs = u.test.filter((q) => (q.skills || []).includes(k)); if (!qs.length) continue;
        const got = qs.filter((q) => !P.misses.includes(q)).length, r = el('div', 'r'), b = el('i'); b.style.width = `${Math.round(got / qs.length * 100)}%`;
        r.append(el('span', 'n', name), el('span', 'b'), el('span', 'v', `${got} / ${qs.length}`)); r.children[1].appendChild(b); sk.appendChild(r);
      }
      E.body.appendChild(sk);
      E.body.appendChild(el('p', 'l-text', 'Keep practising in Training. Its ECGs are new every time, and they get harder as you improve.'));
    }
    E.body.appendChild(el('p', 'l-note', P.misses.length ? 'To revisit:' : 'All correct.'));
    for (const q of P.misses) {
      const m = el('div', 'l-miss'); m.appendChild(el('div', '', q.type === 'read' ? `12-lead: ${[q.key.rhythm, ...(q.key.findings || []).map(fId)].map((id) => BY_ID[id].name).join(', ')}` : q.ask));
      const l = allLessons.find((x) => x.lesson.id === q.lesson);
      // (the final test: the unit that teaches each missed term)
      if (u.final) for (const id of [q.key.rhythm, ...(q.key.alt || []), ...(q.key.findings || []).map(fId)]) { const tu = DATA.units.find((x) => (x.vocab || []).includes(id)); if (tu && !m.querySelector(`[data-u="${tu.id}"]`)) m.appendChild(Object.assign(button(`Unit ${tu.id} · ${tu.title}`, () => startLesson(tu.lessons[0].id)), { className: '' })).dataset.u = tu.id; }
      if (l) m.appendChild(Object.assign(button(`Lesson ${q.lesson} · ${l.lesson.title}`, () => startLesson(q.lesson)), { className: '' }));
      E.body.appendChild(m);
    }
    E.btns.appendChild(button('Lessons', home));
    const nu = DATA.units.find((x) => x.id === u.id + 1);
    if (nu) E.btns.appendChild(button(`Start unit ${nu.id}`, () => startLesson(nu.lessons[0].id), true));
    if (u.final) E.btns.appendChild(button('Go to Training', goTraining, true));
  }

  // ------------------------------------------------------------------ home: the lesson list
  // Continue: the lesson left part-way, at its screen; else the first lesson not done; else nothing
  function nextUp() {
    const lastL = prog.last && allLessons.find((x) => x.lesson.id === prog.last.id);
    const nextL = lastL ? null : allLessons.find((x) => !prog.done[x.lesson.id]);
    const cl = lastL || nextL; if (!cl) return null;
    const n = cl.lesson.steps.length, si = lastL ? Math.min(prog.last.si, n - 1) : 0, started = !!lastL && si > 0;
    return { cl, n, si, started, k: started ? 'Continue' : allLessons.some((x) => prog.done[x.lesson.id]) ? 'Up next' : 'Start here',
      w: `${cl.unit.id ? `Unit ${cl.unit.id} · Lesson ${cl.lesson.id.split('.')[1]}` : 'Lesson 0'} · ${started ? `screen ${si + 1} of ${n}` : `${n} screens`}` };
  }
  // Training's home shows the course as this card (src/training.js, courseCard): written whenever the progress is saved
  function writeCard() {
    const x = nextUp(), begun = !!prog.last || Object.keys(prog.done).length > 0;
    ls.set(CARD_KEY, JSON.stringify(begun ? (x ? { k: x.k, title: x.cl.lesson.title, w: x.w, pct: Math.round((x.started ? x.si / x.n : 0) * 100), locked: lockedUnit(x.cl.unit) } : { k: 'Course complete', title: 'Learn the ECG from the heart', w: 'Open any lesson again', pct: 100 }) : null));
  }
  function continueCourse() { const x = nextUp(); if (x) startLesson(x.cl.lesson.id, x.started ? x.si : 0); else home(); }
  // leaving the course's list: back to Training, where the course is opened (the author, 2026-12-08)
  function leave() { if (INAPP) window.ECGInApp.go('training'); else location.href = 'app/training.html'; }
  // Training: in the app, its module (the shell switches); on the website, its page
  function goTraining() { if (window.ECGInApp && window.ECGInApp.active) window.ECGInApp.go('training'); else location.href = 'app/training.html'; }
  function home() {
    P.mode = 'home'; clearSheet(); topPaper(null); L && L.onTap(null); run.rings = []; run.pace = null; run.stop = null; timeBar(null);
    layout('home'); bar('Learn', 'ECG course'); writeCard();
    const h = el('div', 'l-home');
    // (the title's two key words in the course's accents: ECG yellow, as the conduction and the hints; heart the accent pink)
    const t = el('h2'); t.append('Learn the ', el('span', 'ecg', 'ECG'), ' from the ', el('span', 'heart', 'heart')); h.appendChild(t);
    const nx = nextUp();
    if (nx) {
      const { cl, n, si, started } = nx;
      const c = el('button', 'l-cont'); c.type = 'button';
      c.appendChild(el('div', 'k', nx.k));
      const tt = el('div', 'tt'); tt.append(el('span', '', cl.lesson.title), el('b', 'go', '▶')); c.appendChild(tt);
      c.appendChild(el('div', 'w', nx.w));
      const bar = el('div', 'bar'), fill = el('i'); fill.style.width = `${Math.round((started ? si / n : 0) * 100)}%`; bar.appendChild(fill); c.appendChild(bar);
      c.addEventListener('click', () => startLesson(cl.lesson.id, started ? si : 0)); h.appendChild(c);
    }
    for (const u of DATA.units) {
      const box = el('div', 'l-unit'), hd = el('h3');
      // (the ring: the unit's lessons and its test done, out of all of them; a finished unit folds to its heading, a tap opens it)
      const total = u.lessons.length + (u.test ? 1 : 0), got = u.lessons.filter((l) => prog.done[l.id]).length + (u.test && prog.tests[u.id] !== undefined ? 1 : 0);
      const ring = el('span', `l-uring${got === total ? ' full' : ''}`), C = 2 * Math.PI * 8.5;
      ring.innerHTML = `<svg viewBox="0 0 22 22"><circle class="bg" cx="11" cy="11" r="8.5"/>${got ? `<circle class="fg" cx="11" cy="11" r="8.5" stroke-dasharray="${(C * got / total).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg>${got === total ? '' : `${got}/${total}`}`;
      hd.append(el('span', 'ut', u.id ? `Unit ${u.id} · ${u.title}` : 'Introduction'), ring); box.appendChild(hd);
      if (got === total && total) {
        box.classList.add('fold'); const chev = el('span', 'chev', '▾'); hd.appendChild(chev);
        hd.addEventListener('click', () => { box.classList.toggle('fold'); chev.textContent = box.classList.contains('fold') ? '▾' : '▴'; });
      }
      for (const l of u.lessons) {
        const r = el('button', 'l-row'); r.type = 'button';
        r.appendChild(el('span', 'n', u.id ? l.id : '0')); r.appendChild(el('span', 't', l.title));
        const sEl = el('span', `s${prog.done[l.id] ? ' done' : ''}`, prog.done[l.id] ? '✓' : ''); if (lockedUnit(u)) sEl.innerHTML = LOCK; r.appendChild(sEl);
        r.dataset.at = `l${l.id}`; r.addEventListener('click', () => startLesson(l.id)); box.appendChild(r);
      }
      if (u.test) {
        const r = el('button', 'l-row test'); r.type = 'button'; r.appendChild(el('span', 'n', '✎')); r.appendChild(el('span', 't', u.final ? 'Final test' : `Unit ${u.id} test`));
        const sT = el('span', 's', prog.tests[u.id] !== undefined ? `${prog.tests[u.id]} / ${u.test.length}` : `${u.test.length} questions`); if (lockedUnit(u)) sT.innerHTML = LOCK; r.appendChild(sT);
        r.dataset.at = `t${u.id}`; r.addEventListener('click', () => startTest(u.id)); box.appendChild(r);
      }
      h.appendChild(box);
    }
    if (!owns()) { const pr = el('button', 'l-unlock'); pr.type = 'button'; pr.innerHTML = `${LOCK}<span><b>Unlock units 5–14</b><small>The full course and unlimited Training · ${price()}</small></span>`; pr.addEventListener('click', () => paywall(null)); h.appendChild(pr); }
    E.body.appendChild(h);
    // back at the lesson or test just left, in the middle of the list (the author, 2026-12-06), not at the top
    const at = P.at && h.querySelector(`[data-at="${P.at}"]`);
    if (at && at.closest('.l-unit.fold')) at.closest('.l-unit').querySelector('h3').click();   // (its unit opened)
    E.body.scrollTop = 0;
    if (at) { const y = at.getBoundingClientRect().top - E.body.getBoundingClientRect().top; E.body.scrollTop = Math.max(0, y - (E.body.clientHeight - at.offsetHeight) / 2); }
    if (L) { run.hypTok = null; L.hyp(null); run.key = {}; L.fresh(80); Object.assign(run, { rhythmOn: false, rhythmAt: null, vrAt: null, pacs: null, pvcs: null }); L.view('outside'); }
  }
  // the course's menu: its own bar (the author, 2026-12-15): logo (Training home) · ECG course · ⋯; the lessons keep theirs
  const homeBar = window.ECGModBar({ name: 'ECG course', home: () => leave(), items: () => [['Training home', () => leave()]] });
  homeBar.classList.add('l-mbar'); homeBar.hidden = true; root.insertBefore(homeBar, root.firstChild);
  E.x.addEventListener('click', () => { clearTimeout(P.auto); if (P.mode === 'home') leave(); else home(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.target.closest('button')) { const b = E.btns.querySelector('.main'); if (b && !b.disabled) b.click(); } });

  // ------------------------------------------------------------------ the unlock page (as Training's, src/training.html)
  function paywall(want) {
    clearTimeout(P.auto); P.mode = 'pay'; P.want = want; clearSheet(); topPaper(null); if (L) L.onTap(null); run.rings = []; timeBar(null);
    layout('home'); bar('Unlock everything', 'Course and Training');
    const h = el('div', 'l-pay');
    h.innerHTML = `<h2>The full course and unlimited Training</h2><ul>
<li><b>The full course</b>: all 14 units, from rhythms and blocks to heart attacks, electrolytes and the final test</li>
<li><b>Train</b>: unlimited fresh ECGs, chosen for your level</li>
<li><b>Practice by skill</b>: rhythm, conduction, ischemia and conditions</li>
<li><b>Reviews</b>: spaced repetition drills in the findings you missed</li>
<li><b>Ratings</b> for every skill, and full statistics with review</li></ul>
<p class="price"><b>${price()}</b> one-time purchase · yours to keep</p>
<p class="note">Free: Lesson 0 and Units 1–4, the simulator, the daily ECG and 2 Train ECGs a day.</p>`;
    if (!webStore()) { const r = el('button', 'l-restore', 'Restore purchase'); r.type = 'button'; r.addEventListener('click', restore); h.appendChild(r); }
    E.body.appendChild(h);
    E.btns.append(button('Not now', () => home()), button(webStore() ? appStore().label : `Unlock everything · ${price()}`, buy, true));
  }
  function unlockedGo() {
    const w = P.want; P.want = null;
    if (w && w.lesson) startLesson(w.lesson, w.si || 0); else if (w && w.test) startTest(w.test); else home();
  }
  function buy() {
    if (shop.app) { const b = E.btns.querySelector('.main'); if (b) { b.disabled = true; b.textContent = `Opening ${shop.store}…`; } window.ECGInApp.post('buy', { product: 'training' }); return; }
    if (webStore()) { const u = appStore().url; if (INAPP) window.ECGInApp.post('open', { url: u }); else window.open(u, '_blank', 'noopener'); return; }
    ls.set(OWNED_KEY, '1'); toast('Preview: everything unlocked on this device'); unlockedGo();
  }
  function restore() {
    if (shop.app) { window.ECGInApp.post('restore'); return; }
    toast(ls.get(OWNED_KEY) === '1' ? 'Purchase restored' : 'No purchase found on this device (preview)');
  }
  if (INAPP) {
    // what the store says (the shell, src/shell.html), the purchase's answers, Android's back button, Training's card
    window.ECGInApp.listen('ents', (d) => {
      Object.assign(shop, { app: !!d.billing, dev: !!d.dev, ents: d.ents || {}, prices: d.prices || {} });
      if (d.store) shop.store = d.store; if (d.account) shop.account = d.account;
      if (P.mode === 'pay' && owns()) { toast('Course and Training unlocked. Thank you!'); unlockedGo(); } else if (P.mode === 'home' && L) home();
      writeCard();
    });
    window.ECGInApp.listen('bought', (d) => {
      if (d.ok || owns()) { toast('Course and Training unlocked. Thank you!'); unlockedGo(); return; }
      if (P.mode === 'pay') paywall(P.want);
      if (d.pending) toast(`Payment pending. Everything unlocks when ${shop.store} confirms it`); else if (!d.cancelled) toast(d.err || 'The purchase did not go through');
    });
    window.ECGInApp.listen('restored', () => { if (owns()) { toast('Purchase restored'); unlockedGo(); } else toast(`No purchase found for this ${shop.account}`); });
    window.ECGInApp.listen('back', () => {
      clearTimeout(P.auto);
      if (root.querySelector('.l-modal')) root.querySelectorAll('.l-modal').forEach((m) => m.remove());
      else if (P.mode === 'home') leave(); else home();
      window.ECGInApp.post('back', { handled: true });
    });
    window.ECGInApp.listen('cmd', (d) => { const go = () => (d.cmd === 'continue' ? continueCourse() : home()); if (L) go(); else P.cmdAtStart = go; });
  }

  // ------------------------------------------------------------------ start, once the simulator is up
  bar('Learn', 'Loading the heart…');
  const wait = setInterval(() => {
    if (!window.ECGStudioApp || !window.ECGStudioApp.learn) return;
    clearInterval(wait); L = window.ECGStudioApp.learn;
    // (where: the step or test question the student is on, for a reload after the browser took the 3D view back, src/app.js)
    const where = () => (P.mode === 'lesson' ? { lesson: cur().lesson.id, si: P.si } : P.mode === 'test' ? { test: P.unit.id, qi: P.qi, score: P.score, misses: P.misses.map((q) => P.unit.test.indexOf(q)) } : {});
    window.ECGLearn = { P, run, start: startLesson, test: startTest, testQ: (i) => { P.qi = i; testQuestion(); }, score: testScore, home, data: DATA, where };   // (for tests)
    const m = /(?:^|[?&])lesson=([\d.]+)/.exec(location.search), tm = /(?:^|[?&])test=(\d+)/.exec(location.search);
    let back = null; try { back = JSON.parse(sessionStorage.getItem('learnResume') || 'null'); sessionStorage.removeItem('learnResume'); } catch (e) { back = null; }
    if (back && back.lesson) startLesson(back.lesson, back.si || 0);
    else if (back && back.test) { startTest(back.test); P.score = back.score || 0; P.misses = (back.misses || []).map((i) => P.unit.test[i]).filter(Boolean); if (back.qi) { P.qi = back.qi; testQuestion(); } }
    else if (m) startLesson(m[1]); else if (tm) startTest(+tm[1]); else if (P.cmdAtStart) P.cmdAtStart(); else if (/(?:^|[?&])go=continue\b/.test(location.search)) continueCourse(); else home();
    P.cmdAtStart = null;
    requestAnimationFrame(frame);
  }, 100);
})();
