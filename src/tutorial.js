// The interactive tutorial (docs/archive/TUTORIAL_PLAN.md). Learn by doing: each step dims the page except its target, which
// gets a pulsing ring and a one-line card; the step moves on when its result shows (a PVC, an occlusion, a block, the
// full ECG), however the user got there. Next appears after a few seconds if the user is stuck, and does the step for
// them; Skip is always there.
// Runs in the app (src/inapp.js; also ecgstudio.app/app/) on phones held upright: on the first open of the simulator,
// and from Help → Full tutorial. On the website with a mouse (the desktop layout) it is offered on the first visit too, with
// mouse wording, a Devices step and its own ending (the library and the app); no Training there. At the end, or on Skip, the
// simulator is back at the Reset state. Training has its own, at the first tap on ECG training (and from Training's Help):
// it answers one fixed ECG (not rated), then shows Training home.
// First open: a short version (start('quick'): turn the heart, block the LAD, then two challenges without a ring). The first
// tap on each section (Rhythm, Blocks, Ischemia, Conditions, Devices; the speed; on phones the cut heart and View) opens its own short lesson
// (start('tip:blocks')). Help → Full tutorial runs the full one. Training likewise: short at first, full from its Help.
// (The website on a computer: the speed's only, the author 2026-12-28.)
// Help's "Show me" buttons run one part alone (TOPICS: start('views'), ..., or a section's lesson).
(function () {
  'use strict';
  const INAPP = !!(window.ECGInApp && window.ECGInApp.active);
  const KEY = 'ecgstudio.tour';                       // (set once the tutorial has been offered)
  const NEXT_MS = 6000;
  const TKEY = 'ecgstudio.tour.training';             // (set once Training's own tutorial has been offered)
  const TIPS = 'ecgstudio.tips';                      // (the sections whose first-use lesson has been shown, comma separated)
  const $ = (id) => document.getElementById(id);
  const seen = (k = KEY) => { try { return !!localStorage.getItem(k); } catch (e) { return true; } };
  const markSeen = (k = KEY) => { try { localStorage.setItem(k, '1'); } catch (e) { /* no storage */ } };

  // ------------------------------------------------------------------ all the text (edit here)
  const TEXT = {
    welcomeTitle: 'Welcome to ECG Studio',
    welcome: 'Your 3D heart simulator and ECG playground',
    rotate: 'Drag the heart to turn it. Two fingers zoom, pan and twist.',
    openView: 'To straighten the heart, tap View.',
    straight: 'Tap 4‑chamber. The heart turns back to where it started.',
    cut: 'Tap the cut heart to look inside.',
    external: 'This is the inside, with the conduction system. Tap the whole heart to close it again.',
    openBlocks: 'The conduction system is inside the heart. Tap Blocks: it cuts the heart open for you.',
    reset: 'To start over, tap Reset.',
    resetExternal: 'Back to a normal heartbeat. The heart is still cut open: reset keeps your view. Tap the whole heart to close it.',
    resetDone: 'Back to a normal heart.',
    swipe: 'Swipe the ECG sideways to see other leads.',
    pac: 'The early beat on the ECG is a PAC because the atrium was tapped.',
    pvc: 'The early, wide beat on the ECG is a PVC because the ventricle was tapped.',
    tapMuscle: 'Tap the myocardium here to trigger an ectopic beat.',
    tapMuscleNoRing: 'Tap the heart muscle to trigger an ectopic beat.',
    stemi: 'Its territory turns purple, and the ST rises in V1–V4: an acute anterior STEMI. In the Ischemia tab, you can progress the time since onset.',
    narrowed: 'A single tap narrows it. Double tap quickly to block it.',
    tapLad: 'Double tap the ringed LAD to occlude it.',
    tapLadNoRing: 'Turn the heart to its front, then double tap the LAD to occlude it.',
    lbbb: 'The left ventricle now activates late, from the right.',
    tapLbb: 'Now tap the ringed left bundle branch to block it.',
    fullEcgOpen: 'All 12 leads are shown. Double tap again to go back.',
    fullEcg: 'Double tap the ECG to see all 12 leads.',
    endTitle: 'That’s the tour',
    end: 'Replay it any time: Learn → Tutorial. To practice reading ECGs, open Training with the cap icon at the top. Have fun and explore!',
    otherArtery: (name) => `That was the ${name}. Double tap the ringed LAD.`,
    otherBlock: (name) => `That blocked the ${name}. Tap the ringed left bundle branch.`,
    endSim: 'Replay it any time: Learn → Tutorial.',   // (the website on a touch screen, from Help)
    // the website with a mouse (the desktop tour): the same steps, clicks instead of taps, and a pacemaker step
    welcomeWeb: 'A 3D heart that computes its own 12-lead ECG. A one-minute tour?',
    rotateWeb: 'Drag the heart to turn it. Scroll to zoom.',
    straightWeb: 'Click 4‑chamber. The heart turns back to where it started.',
    cutWeb: 'Click the cut heart to look inside.',
    externalWeb: 'This is the inside, with the conduction system. Click the whole heart to close it again.',
    resetWeb: 'To start over, click Reset.',
    resetExternalWeb: 'Back to a normal heartbeat. The heart is still cut open: reset keeps your view. Click the whole heart to close it.',
    tapMuscleWeb: 'Click the heart muscle here to trigger an ectopic beat.',
    tapMuscleNoRingWeb: 'Click the heart muscle to trigger an ectopic beat.',
    stemiWeb: 'Its territory turns purple, and the ST rises in V1–V4: an acute anterior STEMI. The artery is now listed above the heart: click it there to move the time since onset.',
    narrowedWeb: 'A single click narrows it. Double-click quickly to block it.',
    tapLadWeb: 'Double-click the ringed LAD to occlude it.',
    tapLadNoRingWeb: 'Turn the heart to its front, then double-click the LAD to occlude it.',
    tapLbbWeb: 'The heart is cut open to show the conduction system. Click the ringed left bundle branch to block it.',
    otherArteryWeb: (name) => `That was the ${name}. Double-click the ringed LAD.`,
    otherBlockWeb: (name) => `That blocked the ${name}. Click the ringed left bundle branch.`,
    pacWeb: 'The early beat on the ECG is a PAC because the atrium was clicked.',
    pvcWeb: 'The early, wide beat on the ECG is a PVC because the ventricle was clicked.',
    devTab: 'This heart now has complete heart block: the P waves no longer reach the ventricles. Type DDD and press Enter to implant a dual chamber pacemaker.',
    devCard: 'Click Dual chamber.',
    devPaced: 'Leads in the right atrium and right ventricle: the pacemaker senses each P wave and paces the ventricle, a spike before each wide QRS. Drag a lead tip on the heart to move it.',
    fullEcgWeb: 'Double-click the ECG to see it full screen.',
    fullEcgOpenWeb: 'Double-click again to go back.',
    endWeb: 'Replay it any time: Help → Full tutorial. The ECG library explains each pattern; the app adds Training, the ECG course and the pacemaker programmer.',
    // tablets show the whole 12-lead sheet: these replace the sentences about swiping and expanding there
    fullEcgTablet: 'Double tap the ECG to see it full screen.',
  };

  // the short first tour and the sections' first-use lessons (…Web: with a mouse)
  Object.assign(TEXT, {
    quickWelcome: 'A 3D heart that makes its own ECG. Let’s cause a heart attack and see it.',
    stemiShort: 'Its territory turns purple, and the ST rises in V1–V4: an acute anterior STEMI.',
    inferior: 'Your turn. Cause an inferior heart attack: ST elevation in II, III and aVF.',
    inferiorHint: 'The right coronary artery (RCA) supplies the inferior wall. Double tap it.',
    inferiorHintWeb: 'The right coronary artery (RCA) supplies the inferior wall. Double-click it, or type RCA occlusion in the smart input bar.',
    inferiorNo: (name) => `That was the ${name}. Try another artery.`,
    inferiorDone: 'You did it. The ST rises in II, III and aVF: an inferior STEMI.',
    normal: 'Last one: get the heart back to normal.',
    unblock: 'Now open the artery again: tap the yellow marker.',
    unblockWeb: 'Now open the artery again: click the yellow marker.',
    unblocked: 'The artery is open, and the ECG returns to normal.',
    normalHint: 'Tap the yellow marker to open the artery. Or tap Reset, which resets everything.',
    normalHintWeb: 'Click the yellow marker to open the artery. Or click Reset, which resets everything.',
    normalHintAway: 'Tap Reset. It resets everything.',
    normalHintAwayWeb: 'Click Reset. It resets everything.',
    quickTitle: 'You’ve got it',
    quickEnd: 'Now explore. Each tab shows you how it works the first time you open it. The full tutorial is in Learn.',
    quickEndTraining: ' Next time, the app opens on Training: the course, ECGs to read, and a button back to this heart.',
    quickEndWeb: 'Now explore: type in the smart input bar, click the heart, or switch to Controls for every option in lists. The full tutorial is in Help.',
    bar: 'This is the smart input bar. Type what you want on the heart and press Enter. Try AF 140. The up and down arrows move through the suggestions.',
    barDone: 'It is on the heart, and the ECG follows.',
    strip: 'What is on this heart is listed here. Click an item to change it.',
    toControls: 'Prefer to pick from lists? Controls swaps the smart input bar for tabs, with every rhythm, block, condition and device.',
    toType: 'The tabs are here in its place. Click Type to bring the smart input bar back.',
    stripOpen: 'Move its slider or choose another setting here.',
    stripOff: 'Click the ✕ to take it off the heart.',
    stripGone: 'It is off the heart, and the ECG follows.',
    tipVt: 'Tap the heart muscle three times, quickly, to start VT.',
    tipVtWeb: 'Click the heart muscle three times, quickly, to start VT.',
    tipShock: (t, name) => (t === 'vt' ? 'This is VT: fast, wide beats. Tap Shock to stop it.' : t === 'vf' ? 'A fourth tap starts VF. Tap Shock to stop it.' : `This is ${name}. Tap Shock to stop it.`),
    tipShockWeb: (t, name) => (t === 'vt' ? 'This is VT: fast, wide beats. Click Shock to stop it.' : t === 'vf' ? 'A fourth click starts VF. Click Shock to stop it.' : `This is ${name}. Click Shock to stop it.`),
    shockDone: 'Back to a normal rhythm.',
    tipRhythms: 'All the rhythms are in this list. Set the heart rate below it.',
    tipBlocks: 'Blocks cuts the heart open to show the conduction system. Tap the ringed left bundle branch to block it.',
    tipBlocksWeb: 'Blocks cuts the heart open to show the conduction system. Click the ringed left bundle branch to block it.',
    tipClose: 'The heart stays cut open. Tap the whole heart to close it.', tipCloseWeb: 'The heart stays cut open. Click the whole heart to close it.',
    tipIschemia: 'Tap an artery once to narrow it, or twice quickly to block it. Try the ringed LAD.',
    tipIschemiaWeb: 'Click an artery once to narrow it, or double-click to block it. Try the ringed LAD.',
    tipTime: 'Drag the time, from onset to one month, and watch the ECG change. Tap the marker on the artery to remove it.',
    tipTimeWeb: 'Drag the time, from onset to one month, and watch the ECG change. Click the marker on the artery to remove it.',
    tipShut: 'To close the panel, tap ✕, or its tab again.',
    tipShutDevices: 'To close the panel, tap ✕, or the pacemaker button again.',
    tipShutTab: 'To close the panel, tap its tab again.', tipShutTabWeb: 'To close the panel, click its tab again.', tipShutType: 'Done with the tabs? Click Type to bring the smart input bar back.',
    speedSlow: 'Too fast to follow? Tap the speed until it says 1/5×.', speedSlowWeb: 'Too fast to follow? Drag the speed down to 1/5×.',
    speedWatch: 'Watch the beat spread. Blue muscle is activating, green is recovering.',
    speedBack: 'Keep tapping: after 1/20× it returns to 1×, normal speed.', speedBackWeb: 'Drag it back to 1×, normal speed.',
    tipHome: 'Lost? 4‑chamber turns the heart back to where it started.',
    tipCond: 'Tap Add condition.', tipCondWeb: 'Click Add condition.',
    tipCondList: 'Pick one, and the ECG changes with it. You can combine several.',
    tipDev: 'Tap Dual chamber to implant a pacemaker.',
    tipDevAv: 'It paces only when the heart needs it. Block the AV node to see it work.',
    tipDevAvBtn: 'Block the AV node',
    tipDevPaced: 'The pacemaker takes over: a spike before each wide QRS. Drag a lead tip on the heart to move it.',
    tipDevCrt: 'CRT paces both ventricles together, beat after beat. Drag a lead tip on the heart to move it.',
    tipProg: 'Tap the device to open its programmer (Rhythm Devices Module).',
  });
  // Training's own tutorial (…Tablet: the whole 12-lead sheet, no swiping or expanding)
  const TTEXT = {
    welcomeTitle: 'Welcome to Training',
    welcome: 'Read an ECG, type what you see, and get a score. Let’s do one together. It is not rated.',
    preparing: 'Training makes a new ECG each time, at your level. Preparing one now…',
    swipe: 'These are the limb leads. Swipe the ECG to see the chest leads.',
    full: 'Double tap the ECG to see all 12 leads.',
    fullOpen: 'Turn your phone sideways to read it. Double tap again to go back.',
    look: 'Look over the whole ECG before you answer.',
    meas: 'The rate, PR, QRS, QTc and axis are measured for you.',
    typeRhythm: 'Name the rhythm, even when it is normal. This is sinus rhythm: type S, I.',
    tapSinus: 'Tap Sinus rhythm.',
    typeSte: 'Now type everything else you see, in any order. Here the ST is raised in the chest leads: type S, T.',
    tapSte: 'Tap ST elevation.',
    where: 'Where is it? Tap Anterior, here or on the ECG.',
    regionDone: 'Then tap Done.',
    chips: 'This is your answer. Tap an item to remove it. On other ECGs, keep adding until you have named everything you see. Some have two rhythms: name both.',
    submit: 'Tap Submit.',
    score: 'Your score. The rhythm counts for 40%, the findings for the rest. Naming something that is not there costs points.',
    tapRow: 'Tap a finding to see its leads and an explanation.',
    rowOpen: 'Its leads are marked, with the explanation below.',
    model: 'Model opens the simulator on this same heart, to see what caused the ECG.',
    course: 'This is Training home, where the app opens. New to ECGs? The course teaches them step by step.',
    train: 'Train gives you ECGs at your level and rates you. The Daily ECG is the same for everyone. Tap the card for your rating, reviews and practice by skill.',
    sim: 'This opens the 3D heart. The icons at the top switch between it and Training too.',
    clinic: 'The Device clinic: check patients with pacemakers and ICDs.',
    welcomeShort: 'Let’s read one ECG together. It is not rated.',
    typeSteShort: 'Now type everything else you see, in any order. Here the ST is raised in the chest leads: type S, T.',
    endTitle: 'You’re ready',
    end: 'Replay it any time: ••• → Help → Full tutorial.',
    endShort: 'Your turn: tap Train or Daily ECG and read one on your own. The full tutorial is in ••• → Help.',
  };

  // ------------------------------------------------------------------ overlay: dim with a ringed hole, and a card
  const CSS = `
#tour { position: fixed; inset: 0; z-index: 40; pointer-events: none; font: 15px/1.4 var(--font-ui, system-ui, sans-serif); }
#tour .t-dim { position: absolute; inset: 0; background: rgba(5,10,15,0.6); pointer-events: auto; }
#tour .t-ring { position: absolute; box-sizing: border-box; border: 2px solid var(--accent, #ef5b7a); border-radius: 50%; }
/* the dimming around the ring: one layer the size of the screen with a hole in it (a box-shadow of 200vmax made a layer of
   27 phone screens, redrawn over the beating heart) */
#tour .t-shade { position: absolute; inset: 0; pointer-events: none; background-repeat: no-repeat; }
#tour .t-ring.rect { border-radius: 12px; }
#tour .t-ring.bare { border-color: transparent; }
#tour .t-ring.bare::after { display: none; }
#tour .t-card.compact { padding: 8px 12px 10px; font-size: 14px; }
#tour .t-card.compact .t-head { margin-bottom: 2px; }
#tour .t-hbtns { display: flex; gap: 6px; margin-left: auto; }
#tour .t-hbtns button { padding: 6px 11px; font-size: 13px; }
#tour .t-ring::after { content: ""; position: absolute; inset: -2px; border-radius: inherit; border: 2px solid var(--accent, #ef5b7a); animation: tPulse 1.4s ease-out infinite; }
@keyframes tPulse { from { transform: scale(1); opacity: 0.9; } to { transform: scale(1.35); opacity: 0; } }
#tour .t-ring.rect::after { inset: -8px; animation-name: tPulseR; }
@keyframes tPulseR { from { opacity: 0.8; } to { opacity: 0; } }
/* the heart turning: no ring over it until it is still */
#tour.turning .t-ring:not(.rect), #tour.turning .t-shade { visibility: hidden; }
#tour .t-card { position: absolute; left: 12px; right: 12px; margin: 0 auto; max-width: 460px; box-sizing: border-box; pointer-events: auto;
  background: var(--surface, #121d27); color: var(--fg, #e3eaf0); border: 1px solid #33434f; border-radius: 12px; padding: 12px 14px 12px;
  box-shadow: 0 10px 30px rgba(0,0,0,0.5); }
#tour .t-card.center { top: 50%; transform: translateY(-50%); }
#tour .t-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
#tour .t-n { font: 500 12px/1 var(--font-data, var(--font-ui, monospace)); color: var(--muted, #93a3b1); letter-spacing: 0.04em; }
#tour h2 { margin: 2px 0 6px; font: 600 22px/1.2 var(--font-display, var(--font-ui, sans-serif)); }
#tour p { margin: 0; }
#tour .t-btns { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
#tour .t-btns:empty { display: none; }
#tour button { font: 500 14px/1 var(--font-ui, sans-serif); color: inherit; background: var(--raised, #1b2834); border: 1px solid #33434f; border-radius: 8px;
  padding: 9px 14px; cursor: pointer; touch-action: manipulation; }
#tour button.primary { background: var(--accent, #ef5b7a); border-color: var(--accent, #ef5b7a); color: var(--accent-fg, #160a0d); font-weight: 600; }
#tour button.t-skip { background: none; border: 0; padding: 6px 2px 6px 10px; color: var(--muted, #93a3b1); }
#tour .t-next { animation: tIn 0.25s ease-out; }
@keyframes tIn { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { #tour .t-ring::after, #tour .t-next { animation: none; } }
`;
  let root = null, els = null;
  function mount() {
    if (root) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement('div'); root.id = 'tour';
    root.innerHTML = '<div class="t-dim" hidden></div><div class="t-shade" hidden></div><div class="t-ring" hidden></div><div class="t-card" role="dialog" aria-live="polite"><div class="t-head"><span class="t-n"></span><span class="t-hbtns"></span><button type="button" class="t-skip">Skip</button></div><h2 hidden></h2><p></p><div class="t-btns"></div></div>';
    document.body.appendChild(root);
    els = { dim: root.querySelector('.t-dim'), shade: root.querySelector('.t-shade'), ring: root.querySelector('.t-ring'), card: root.querySelector('.t-card'), n: root.querySelector('.t-n'),
      skip: root.querySelector('.t-skip'), hbtns: root.querySelector('.t-hbtns'), title: root.querySelector('h2'), text: root.querySelector('p'), btns: root.querySelector('.t-btns') };
    els.skip.addEventListener('click', () => run && run.skip());
  }
  function unmount() { if (root) { root.remove(); root = null; els = null; } }

  const SHADE = 'rgba(5,10,15,0.5)';
  // (the hole: a circle, or the four bands around a rectangle; set only when it changes)
  function shade(pos, size, image) {
    const e = els.shade, key = image || pos + '|' + size; if (e.dataset.key === key) return; e.dataset.key = key;
    e.style.backgroundImage = image || Array(4).fill(`linear-gradient(${SHADE},${SHADE})`).join(); e.style.backgroundPosition = pos ? pos.join() : ''; e.style.backgroundSize = size ? size.join() : '';
  }
  // a target: { x, y, r } (a point, ringed as a circle) or { rect } (ringed with rounded corners)
  function place(view) {
    const t = view.target, ring = els.ring, H = innerHeight;
    els.dim.hidden = !view.modal;
    ring.hidden = !t;
    ring.classList.toggle('bare', !!(t && t.bare));
    els.shade.hidden = !t || !!t.noDim;   // (noDim: the rest stays bright and usable, e.g. the ECG to swipe)   // (a hole only: the shell rings its own tab)
    let ty = null;
    if (t && t.rect) {
      // (kept on the screen: a full-width panel at the bottom, as Training's keyboard and result, has its ring inside the edges)
      const p = t.pad === undefined ? 4 : t.pad, r = t.rect, m = 2;
      const L = Math.max(m, r.left - p), T = Math.max(m, r.top - p), Rt = Math.min(innerWidth - m, r.left + r.width + p), B = Math.min(H - m, r.top + r.height + p);
      Object.assign(ring.style, { left: `${L}px`, top: `${T}px`, width: `${Math.max(0, Rt - L)}px`, height: `${Math.max(0, B - T)}px` });
      ring.classList.add('rect'); ty = r.top + r.height / 2;
      if (!els.shade.hidden) shade(['0 0', `0 ${B}px`, `0 ${T}px`, `${Rt}px ${T}px`], [`100% ${T}px`, `100% ${Math.max(0, H - B)}px`, `${L}px ${B - T}px`, `${Math.max(0, innerWidth - Rt)}px ${B - T}px`]);
    } else if (t) {
      const r = t.r || 26;
      Object.assign(ring.style, { left: `${t.x - r}px`, top: `${t.y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
      ring.classList.remove('rect'); ty = t.y;
      if (!els.shade.hidden) shade(null, null, `radial-gradient(circle at ${t.x.toFixed(1)}px ${t.y.toFixed(1)}px, transparent ${r - 1}px, ${SHADE} ${r}px)`);
    }
    // the card on the side away from the target (top: below the app's header bar); on a wide screen (a tablet held
    // sideways: the heart and the ECG, or the ECG and the panel, side by side) in the half away from the target
    const c = els.card, wide = innerWidth >= 900 && innerWidth > innerHeight, tx = t ? (t.rect ? t.rect.left + t.rect.width / 2 : t.x) : null;
    // (never along the bottom edge, the author 2026-12-24: at the top, or just under what it speaks of: under the heart's
    // pane for a target on the heart, which stays in view. 'head': over Training's header, clear of the ECG below it)
    const pane = $('pane3d') && $('pane3d').getBoundingClientRect(), under = view.under || (t && pane && ty > pane.top && ty < pane.bottom ? pane : t && t.rect);
    const low = under ? under.top + under.height + 12 : t ? ty + (t.r || 26) + 12 : 0;
    let where = view.modal || ty === null ? (view.where || 'center') : view.where || (view.under || under === pane || ty <= H * 0.45 ? 'below' : 'top');
    if (wide && tx !== null && where !== 'center') where = 'top';
    if (where === 'below' && low + c.offsetHeight > H * 0.86) where = 'top';
    c.classList.toggle('center', where === 'center');
    c.style.top = where === 'below' ? `${low}px` : where === 'center' ? '' : `calc(var(--sa-t, env(safe-area-inset-top, 0px)) + ${where === 'head' ? 4 : 58}px)`;
    const side = wide && tx !== null && where !== 'center' ? (tx < innerWidth / 2 ? 'right' : 'left') : '';
    c.style.left = side === 'right' ? '52%' : ''; c.style.right = side === 'left' ? '52%' : '';
  }
  function show(view) {
    mount();
    els.n.textContent = view.n || '';
    els.title.hidden = !view.title; els.title.textContent = view.title || '';
    const key = JSON.stringify([view.title, view.text, !!view.compact, (view.buttons || []).map((b) => b.label)]);
    els.card.classList.toggle('compact', !!view.compact);
    if (els.card.dataset.key !== key) {
      els.card.dataset.key = key;
      els.text.textContent = view.text || '';
      els.btns.innerHTML = ''; els.hbtns.innerHTML = '';
      const box = view.compact ? els.hbtns : els.btns;   // (a compact card: its buttons on the header line)
      for (const b of view.buttons || []) {
        const e = document.createElement('button'); e.type = 'button'; e.textContent = b.label;
        if (b.primary) e.className = 'primary'; if (b.next) e.classList.add('t-next');
        e.addEventListener('click', b.fn); box.appendChild(e);
      }
    }
    els.skip.hidden = !!view.noSkip;
    place(view);
  }

  // ------------------------------------------------------------------ the runner: steps polled a few times a second
  // A step: { n, enter(), view() → { target, text, buttons, next() }, leave() }. view() may call go() to move on.
  let run = null;
  function runner(steps, finish) {
    const r = { i: -1, t0: 0, timer: 0, steps };
    r.go = (i) => {
      const cur = r.steps[r.i]; if (cur && cur.leave) cur.leave();
      r.i = i; r.t0 = performance.now();
      if (i >= r.steps.length) { r.stop(); finish(true); return; }
      const s = r.steps[i]; if (s.enter) s.enter();
      r.tick();
    };
    r.next = () => r.go(r.i + 1);
    // (the simulator: is the heart turning, moving or being cut? ver: counts the views it came to rest in)
    r.ver = 0; r.turning = false; let key = null;
    const still = () => {
      const app = window.ECGStudioApp; if (!app || !app.tour.viewKey) return;
      const k = app.tour.viewKey(), moved = !!key && k.some((v, i) => Math.abs(v - key[i]) > 1.5);
      if (moved || !key) { r.ver++; key = k; }
      r.turning = moved;
    };
    r.tick = () => {
      if (run !== r) return;
      still();
      const s = r.steps[r.i]; if (!s) return;
      const v = s.view();
      if (run !== r || r.steps[r.i] !== s) return;   // (the step moved on)
      v.n = v.n || s.n;
      v.buttons = v.buttons || [];
      if (v.text !== r.text) { r.text = v.text; r.t0 = performance.now(); }   // (each new instruction gets its own few seconds)
      if (v.next && performance.now() - r.t0 > NEXT_MS) v.buttons = v.buttons.concat([{ label: 'Next', next: true, fn: v.next }]);
      show(v);
      if (root) root.classList.toggle('turning', r.turning);
    };
    r.stop = () => { clearInterval(r.timer); if (run === r) run = null; unmount(); };
    r.skip = () => { r.stop(); finish(false); };
    run = r; r.timer = setInterval(r.tick, 200);
    return r;
  }

  // ------------------------------------------------------------------ simulator
  const TOPICS = { views: ['straighten', 'cut'], rhythm: ['rhythm'], heart: ['ectopic', 'artery', 'unblock', 'block'], reset: ['reset'], speed: ['speed'], ecg: ['ecg'], bar: ['bar', 'strip', 'switch'] };   // (Help's "Show me")
  function simTour(topic) {
    const app = window.ECGStudioApp, T = app.tour, sim = () => app.sim, web = webDesktop();
    const W = (k) => (web && TEXT[k + 'Web'] !== undefined ? TEXT[k + 'Web'] : TEXT[k]);   // (the mouse wording on the website)
    const heart = () => $('pane3d').getBoundingClientRect(), ecg = () => $('paneEcg').getBoundingClientRect();
    // (moves on by itself, once, after a moment to see the result)
    const later = (step, ms) => { if (!step.moving) { step.moving = true; setTimeout(() => { step.moving = false; if (run && run.steps[run.i] === step) run.next(); }, ms); } };
    const ring = (sel, noDim) => { const r = T.rectOf(sel); return r && { rect: r, pad: 3, noDim }; };   // (noDim: the heart stays bright, to watch it change)
    // a spot on the heart is looked for once the view is still, and again only after the view has changed (a search costs many
    // rays: while the heart turns the ring is hidden instead, run.turning)
    const dirSpot = (fn) => { let ver = -1, spot = null; return () => { if (!run.turning && ver !== run.ver) { ver = run.ver; spot = fn(); } return spot; }; };
    // (phones: the two hearts and View on the heart; the desktop: the bar under it)
    const OPEN = T.phone ? '#mCut' : '#cutFull', SHUT = T.phone ? '#mExt' : '#cutExt', FRONT = `${T.phone ? '#mCams' : '#presets'} [data-cam="front"]`;
    const steps = [
      { id: 'welcome', view: () => (web
        ? { modal: true, title: TEXT.welcomeTitle, text: TEXT.welcomeWeb, noSkip: true,
          buttons: [{ label: 'Not now', fn: () => run.skip() }, { label: 'Take the tour', primary: true, fn: () => run.next() }] }
        : { modal: true, title: TEXT.welcomeTitle, text: topic === 'quick' ? TEXT.quickWelcome : TEXT.welcome,
          buttons: [{ label: 'Start', primary: true, fn: () => run.next() }] }) },
      (() => {
        let d0 = null;
        return { id: 'rotate', enter() { d0 = T.camDir(); },
          view() {
            if (T.camDir().dot(d0) < Math.cos(0.45)) { setTimeout(() => run && run.steps[run.i] === this && run.next(), 400); }
            const h = heart();
            return { target: { x: h.left + h.width / 2, y: h.top + h.height / 2, r: Math.min(h.width, h.height) * 0.36 }, text: W('rotate'), next: () => run.next() };
          } };
      })(),
      // lost after turning it: 4-chamber, the angle it opens at (behind View on phones) puts the heart straight
      (() => {
        let done = false;
        const step = { id: 'straighten', enter() { done = step.moving = false; T.closeAll(); },
          view() {
            const b = ring(FRONT, true);
            if (done) { later(step, 900); return { target: b, text: W('straight') }; }
            if (!b) return { target: ring(T.phone ? '#mView' : '#btnViews', true), text: T.phone ? TEXT.openView : TEXT.openView.replace('tap', 'click'), next: () => T.openCams() };
            return { target: b, text: W('straight'), next: () => T.home() };
          } };
        T.on('cam', (c) => { if (run && run.steps[run.i] === step && c === 'front') done = true; });
        return step;
      })(),
      // into the heart and out again
      (() => {
        let inside = false;
        const step = { id: 'cut', enter() { inside = step.moving = false; T.closeAll(); if (T.cut) T.setCut(0); },
          view() {
            const open = ring(OPEN, true), shut = ring(SHUT, true);
            if (T.cut >= 50) inside = true;
            if (!inside) return { target: open, text: W('cut'), next: () => T.setCut(100) };
            if (T.cut === 0) later(step, 900);
            return { target: shut, text: W('external'), next: () => T.setCut(0) };
          } };
        return step;
      })(),
      (() => {
        let beat = null; const spot = dirSpot(() => T.muscleSpot());
        const on = (d) => { if (run && run.steps[run.i] === step) beat = d.kind; };
        T.on('ectopic', on);
        const step = { id: 'ectopic', enter() { beat = null; T.closeAll(); if (T.cut) T.outside(); },
          view() {
            if (beat) return { target: { rect: ecg() }, text: beat === 'atrial' ? W('pac') : W('pvc'),
              buttons: [{ label: 'Next', primary: true, fn: () => run.next() }] };
            const s = spot();
            return { target: s && { x: s.x, y: s.y, r: 24 }, text: s ? W('tapMuscle') : W('tapMuscleNoRing'), next: () => { if (s) T.stimulate(s); else run.next(); } };
          } };
        // (a tap in the refractory period starts nothing: tried again as soon as the muscle has recovered)
        T.on('refractory', (d) => { const on = () => run && run.steps[run.i] === step && !beat; if (on()) setTimeout(() => { if (on()) T.again(d); }, 250); });
        return step;
      })(),
      (() => {
        let shown = false, slip = ''; const spot = dirSpot(() => T.arterySpot());
        return { id: 'artery', enter() { shown = false; slip = ''; T.closeAll(); if (T.ladView) T.ladView(); else T.outside(); T.group(0); },
          view() {
            // (a branch beside the LAD hit instead: undone, and named)
            const wrong = sim().insults.find((v) => v.branch !== 'LAD');
            if (wrong) { slip = T.branchName(wrong.branch); T.clearIschemia(); }
            const ins = sim().insults, occ = ins.some((v) => v.kind === 'occlusion'), narrow = ins.some((v) => v.stenosis);
            if (occ) {
              if (!shown) { shown = true; T.group(2); }
              return { target: { rect: ecg() }, text: topic === 'quick' ? TEXT.stemiShort : W('stemi'),
                buttons: [{ label: 'Next', primary: true, fn: () => run.next() }] };
            }
            const s = spot(), lad = app.model.coronary.branches.LAD;
            return { target: s && { x: s.x, y: s.y, r: 24 },
              text: slip && !narrow ? W('otherArtery')(slip) : narrow ? W('narrowed') : s ? W('tapLad') : W('tapLadNoRing'),
              next: () => T.occlude(s ? s.node : lad[Math.round(lad.length * 0.3)]) };
          } };
      })(),
      // the blockage removed by the user (a tap on its marker)
      (() => {
        const step = { id: 'unblock', enter() { step.moving = false; T.closeAll(); },
          view() {
            if (!sim().insults.length) { later(step, 2200); return { target: { rect: ecg(), noDim: true }, text: TEXT.unblocked }; }
            const m = T.markerSpot(); if (!m && !run.turning) T.ladView();
            return { target: m && { x: m.x, y: m.y, r: 24 }, where: m ? undefined : 'top', text: W('unblock'), next: () => T.clearIschemia() };
          } };
        return step;
      })(),
      (() => {
        let shown = false, faced = false; const spot = dirSpot(() => T.conductionSpot('LBB'));
        return { id: 'block', enter() { shown = faced = false; T.clearIschemia(); T.closeAll(); if (T.phone) T.outside(); else T.cut4(); T.group(0); },
          view() {
            const b = sim().blocks;
            if (b.LBB) {
              if (!shown) { shown = true; T.closeAll(); T.group(3); }
              return { target: { rect: ecg() }, text: TEXT.lbbb,
                buttons: [{ label: 'Next', primary: true, fn: () => run.next() }] };
            }
            // (phones: the user opens Blocks, which cuts the heart open; the view then faces the left bundle branch)
            if (T.phone && T.cut < 100) return { target: ring('#mTabs [data-tab="blocks"]'), text: TEXT.openBlocks, next: () => { T.openSheet('blocks'); T.cut4(); } };
            if (T.phone && !faced) { faced = true; T.cut4(); }
            const other = Object.keys(b)[0], s = spot();
            return { target: s && { x: s.x, y: s.y, r: 22 },
              text: other ? W('otherBlock')(T.siteName(other).toLowerCase()) : W('tapLbb'),
              next: () => T.block('LBB') };
          } };
      })(),
      // starting over: Reset (phones: ↺ beside pause). It keeps the view, so a cut heart is closed by hand
      (() => {
        let done = false;
        const step = { id: 'reset', enter() { done = step.moving = false; T.closeAll(); },
          view() {
            const btn = ring(T.phone ? '#mReset' : '#btnReset');
            if (!done) return { target: btn, text: W('reset'), next: () => { T.reset(); done = true; } };
            if (T.cut === 0) { later(step, 1200); return { target: ring(SHUT, true) || btn, text: TEXT.resetDone }; }
            return { target: ring(SHUT, true), text: W('resetExternal'), next: () => T.setCut(0) };
          } };
        T.on('reset', () => { if (run && run.steps[run.i] === step) done = true; });
        return step;
      })(),
      // (the website with a mouse: the text bar, and the strip of what is on the heart: src/app.js, the quick bar)
      // (they are moved to the start of the tour below)
      ...(T.quick ? [(() => {
        let done = false;
        const step = { id: 'bar', enter() { done = step.moving = false; T.closeAll(); T.type(); if (T.cut) T.outside(); },
          view() {
            if (done) { later(step, 2500); return { target: ring('#qChips .qchip', true), text: TEXT.barDone }; }   // (the card clear of the bar and the strip)
            return { target: ring('#qBox', true), text: TEXT.bar, next: () => T.quickAdd('AF 140') };
          } };
        T.on('quick', () => { if (run && run.steps[run.i] === step) done = true; });
        return step;
      })(), (() => {   // (an item of the strip: its settings, then its ✕)
        let phase = 0, key = null;
        const chips = () => [...document.querySelectorAll('#qChips .qchip')], own = () => chips().filter((c) => c.querySelector('.x'));
        const on = () => own().some((c) => c.dataset.key === key), at = (x) => `#qChips .qchip[data-key="${key}"]${x}`;
        const step = { id: 'strip', enter() { phase = 0; key = null; step.moving = false; T.type(); },
          view() {
            const c = own()[0]; if (!key && c) key = c.dataset.key;
            if (key && phase < 3 && !on()) phase = 3;   // (taken off already)
            if (phase === 0 && T.quickOpen) phase = 1;
            if (phase === 0) return { target: ring(key ? at('') : '#qChips .qchip', true), text: TEXT.strip, next: () => T.openQuick(key || 'R') };
            if (phase === 1) return { target: ring('#qPop', true), text: TEXT.stripOpen, buttons: [{ label: 'Next', primary: true, fn: () => { T.openQuick(null); if (key) phase = 2; else run.next(); } }] };
            if (phase === 2) return { target: ring(at(' .x'), true), text: TEXT.stripOff, next: () => document.querySelector(at(' .x')).click() };
            later(step, 2000); return { target: ring('#qChips .qchip', true), text: TEXT.stripGone };
          },
          leave() { T.openQuick(null); if ((!topic || topic === 'quick') && own().length) T.reset(); } };   // (the tour goes on from a normal heart)
        return step;
      })(), (() => {   // (the bar's switch, there and back)
        const step = { id: 'switch', enter() { this.was = step.moving = false; T.type(); }, view() {
          if (!T.typing) { this.was = true; return { target: ring('#btnType', true), text: TEXT.toType, next: () => T.type() }; }
          if (this.was) { later(step, 700); return { target: ring('#qBox', true), text: TEXT.toType }; }
          return { target: ring('#btnCtl', true), text: TEXT.toControls, next: () => T.openTab('rhythm') };
        }, leave() { T.type(); } };
        return step;
      })()] : []),
      // (the website with a mouse: implant a pacemaker, typed in the bar)
      // (complete heart block first, so the pacemaker has something to do: at the Reset state's sinus rhythm it would be inhibited)
      ...(web ? [{ id: 'device', enter() { T.closeAll(); T.type(); T.reset(); T.outside(); T.block('AVN'); },
        view() {
          if (T.device) return { target: { rect: ecg() }, text: TEXT.devPaced, buttons: [{ label: 'Next', primary: true, fn: () => run.next() }] };
          if (T.quick) return { target: ring('#qBox', true), text: TEXT.devTab, next: () => T.addDevice('dual') };
          if (!T.devicesOpen()) { const r = T.devicesTab(); return { target: r && { rect: r, pad: 3 }, text: TEXT.devTab, next: () => T.openDevices() }; }
          const r = T.devCard('dual');
          return { target: r && { rect: r, pad: 3 }, text: TEXT.devCard, next: () => T.addDevice('dual') };
        } }] : []),
      (() => {
        let opened = false, swiped = false, g0 = 0;
        return { id: 'ecg', enter() { opened = swiped = false; T.closeAll(); T.group(0); g0 = T.leadGroup; },
          view() {
            // (phones show one lead group at a time; tablets and the desktop the whole sheet)
            if (T.leadGroup !== g0) swiped = true;
            if (T.phone && !document.body.classList.contains('t') && !swiped && !opened && !T.fsEcg) return { target: { rect: ecg() }, text: TEXT.swipe, next: () => T.group(g0 + 1) };
            if (T.fsEcg) { opened = true; return { where: 'top', text: web ? TEXT.fullEcgOpenWeb : TEXT.fullEcgOpen, next: () => T.setFsEcg(false) }; }
            if (opened) { run.next(); return {}; }
            return { target: { rect: ecg() }, text: web ? TEXT.fullEcgWeb : document.body.classList.contains('t') || T.desktop ? TEXT.fullEcgTablet : TEXT.fullEcg, next: () => T.setFsEcg(true) };
          } };
      })(),
    ];
    // ---- the smart input bar right after turning the heart: it is the first thing on the page (the author, 2026-12-26)
    if (T.quick) { const own = steps.filter((x) => TOPICS.bar.includes(x.id)); for (const x of own) steps.splice(steps.indexOf(x), 1); steps.splice(steps.findIndex((x) => x.id === 'straighten') + 1, 0, ...own); }
    // ---- the gestures of the Rhythm section: three quick taps start VT, Shock stops it (also in the full tutorial)
    const GOT = (label = 'Got it') => [{ label, primary: true, fn: () => run.next() }];
    const muscle = dirSpot(() => T.muscleSpot());
    const vt = { id: 'rhythm', enter() { if (!/^tip/.test(topic || '')) T.closeAll(); if (T.cut && !/^tip/.test(topic || '')) T.outside(); T.group(0); },
      view() {
        if (T.arrhythmia) { run.next(); return {}; }
        const s = muscle();
        return { target: s && { x: s.x, y: s.y, r: 24 }, where: s ? undefined : 'top', text: W('tipVt'), next: () => T.startVT() };
      } };
    const shock = { id: 'rhythm', enter() { shock.moving = false; T.closeAll(); if (!T.phone && !T.quick) T.openTab('rhythm'); }, leave() { if (T.quick) T.openQuick(null); },   // (the ECG clear of the sheet)
      view() {
        const t = T.arrhythmia; if (t) shock.t = t;
        if (!t) later(shock, 1500);
        const pop = T.quick && !ring('#btnShock'); if (pop && t && !T.quickOpen) T.openQuick('R');   // (its settings in the strip hold Shock)
        return { target: ring(T.phone ? '#mShock' : pop ? '#qPop [data-do=btnShock]' : '#btnShock', true) || { rect: ecg(), noDim: true }, text: t ? W('tipShock')(t, T.arrName(t).toLowerCase()) : TEXT.shockDone, next: t ? () => T.shock() : undefined };
      } };
    steps.splice(steps.findIndex((x) => x.id === 'artery'), 0, vt, shock);
    // ---- the speed: slower, what it shows, and back to 1x
    const SPEED = T.phone ? '#mSpeed' : '.tsrow';
    const speeds = [{ id: 'speed', enter() { T.closeAll(); if (!topic && T.cut) T.outside(); }, view() {
      if (T.speed <= 0.2) { run.next(); return {}; }
      return { target: ring(SPEED, true), text: W('speedSlow'), next: () => T.setSpeed(0.2) };
    } }, { id: 'speed', view: () => ({ where: 'below', under: heart(), text: TEXT.speedWatch, buttons: GOT('Next') }) },
    (() => { const back = { id: 'speed', enter() { back.moving = false; }, view() {
      if (T.speed === 1) later(back, 700);
      return { target: ring(SPEED, true), text: W('speedBack'), next: () => T.setSpeed(1) };
    } }; return back; })()];
    steps.splice(steps.findIndex((x) => x.id === 'cut') + 1, 0, ...speeds);
    // the first panel ever opened: how to close it (closed by the user, not by the tutorial)
    const shut = { id: 'shut', enter() { tipSeen('close'); },
      view() {
        const on = document.querySelector('#tabs [aria-selected="true"]');
        if (T.phone ? !T.sheet : !on) { run.next(); return {}; }
        return T.phone ? { target: ring('#sclose', true), text: T.sheet === 'devices' ? TEXT.tipShutDevices : TEXT.tipShut, next: () => T.closeAll() }
          : T.quick ? { target: ring('#btnType', true), text: TEXT.tipShutType, next: () => T.type() }
          : { target: ring('#tabs [aria-selected="true"]', true), text: W('tipShutTab'), next: () => on.click() };
      } };
    // ---- the short first tour: two challenges, no ring until Hint (or after 20 s)
    if (topic === 'quick') {
      const by = (id) => steps.find((x) => x.id === id);
      const hinted = (o) => Object.assign(o, { hint: false, t0: 0, start() { o.hint = false; o.t0 = performance.now(); }, on() { if (performance.now() - o.t0 > 20000) o.hint = true; return o.hint; } });
      const HINT = (o) => [{ label: 'Hint', fn: () => { o.hint = true; } }], free = () => ({ where: 'below', under: heart() });
      const rca = dirSpot(() => T.arterySpot('RCA', 'mid RCA') || T.arterySpot('RCA', 'proximal RCA'));
      let shown = false, slip = '';
      const inf = hinted({ id: 'inferior', enter() { shown = false; slip = ''; inf.start(); T.closeAll(); T.clearIschemia(); T.outside(); T.group(0); },
        view() {
          const ok = (v) => ['RCA', 'PDA', 'PLV'].includes(v.branch), ins = sim().insults, wrong = ins.find((v) => !ok(v));
          if (wrong) { slip = T.branchName(wrong.branch); T.clearIschemia(); return { ...free(), text: TEXT.inferiorNo(slip), buttons: HINT(inf) }; }
          if (ins.some((v) => v.kind === 'occlusion')) {
            if (!shown) { shown = true; T.group(0); }
            return { target: { rect: ecg() }, text: TEXT.inferiorDone, buttons: GOT('Next') };
          }
          if (ins.length) return { ...free(), text: W('narrowed'), buttons: HINT(inf) };
          if (!inf.on()) return { ...free(), text: slip ? TEXT.inferiorNo(slip) : TEXT.inferior, buttons: HINT(inf) };
          const s = rca();
          return { ...(s ? { target: { x: s.x, y: s.y, r: 24 } } : free()), text: W('inferiorHint'), next: () => { const l = app.model.coronary.branches.RCA; T.occlude(s ? s.node : l[Math.round(l.length * 0.4)]); } };
        } });
      const norm = hinted({ id: 'normal', enter() { norm.start(); norm.moving = false; T.closeAll(); },
        view() {
          if (!sim().insults.length) { later(norm, 1500); return { ...free(), text: TEXT.resetDone }; }
          if (!norm.on()) return { ...free(), text: TEXT.normal, buttons: HINT(norm) };
          const m = T.markerSpot();
          return m ? { target: { x: m.x, y: m.y, r: 24 }, text: W('normalHint'), next: () => T.clearIschemia() }
            : { target: ring(T.phone ? '#mReset' : '#btnReset'), text: W('normalHintAway'), next: () => T.reset() };
        } });
      const own = [by('welcome'), by('rotate'), ...(T.quick ? [by('bar'), by('strip')] : []), by('artery'), by('unblock'), inf, norm];
      own.forEach((x, i) => { x.n = `${i + 1} / ${own.length}`; });
      own.push({ view: () => ({ modal: true, title: TEXT.quickTitle, text: web ? TEXT.quickEndWeb : TEXT.quickEnd + (INAPP ? TEXT.quickEndTraining : ''), noSkip: true, buttons: GOT('Done') }) });
      return own;
    }
    // ---- a section's first-use lesson: the section is open, the heart as the user left it; what they add stays
    if (/^tip:/.test(topic || '')) {
      const t = topic.slice(4), gone = () => T.phone && (t === 'view' ? !T.cams : T.sheet !== t);   // (its sheet closed: the lesson ends)
      const st = (s) => { const v = s.view; return Object.assign(s, { view() { if (gone()) { run.skip(); return {}; } return v(); } }); };
      const list = {
        rhythm: () => [st(vt), shock, st({ enter() { T.openTab('rhythm'); }, view: () => ({ target: ring('#rhythmBtn', true), text: TEXT.tipRhythms, buttons: GOT() }) })],
        blocks: () => {
          const lbb = dirSpot(() => T.conductionSpot('LBB')); let faced = false, seenEcg = false;
          const close = { enter() { close.moving = false; T.closeAll(); tipSeen('cut'); }, view() {
            if (T.cut === 0) later(close, 900);
            return { target: ring(SHUT, true), text: W('tipClose'), next: () => T.setCut(0) };
          } };
          return [{ enter() { if (T.cut < 100) T.setCut(100); }, view() {
            if (sim().blocks.LBB) { if (!seenEcg) { seenEcg = true; T.closeAll(); T.group(3); } return { target: { rect: ecg() }, text: TEXT.lbbb, buttons: GOT('Next') }; }
            if (gone()) { run.skip(); return {}; }
            let s = lbb(); if (!s && !faced && !run.turning) { faced = true; T.cut4(); s = lbb(); }
            return { target: s && { x: s.x, y: s.y, r: 24 }, where: s ? undefined : 'top', text: W('tipBlocks'), next: () => T.block('LBB') };
          } }, close];
        },
        speed: () => speeds,
        // (phones: the first tap on the cut heart, and on View)
        cut: () => { const c = { enter() { c.moving = false; if (T.cut < 50) T.setCut(100); }, view() {
          if (T.cut === 0) later(c, 900);
          return { target: ring(SHUT, true), text: W('external'), next: () => T.setCut(0) };
        } }; return [c]; },
        view: () => [st({ view: () => ({ target: ring(FRONT, true) || ring('#btnViews', true), text: TEXT.tipHome, buttons: GOT() }) })],
        ischemia: () => {
          const lad = dirSpot(() => T.arterySpot()); let faced = false;
          return [st({ enter() { if (T.cut) T.setCut(0); }, view() {
            if (sim().insults.length) { run.next(); return {}; }
            let s = lad(); if (!s && !faced && !run.turning) { faced = true; T.ladView(); s = lad(); }
            return { target: s && { x: s.x, y: s.y, r: 24 }, where: s ? undefined : 'top', text: W('tipIschemia'), next: () => { if (s) T.occlude(s.node); else run.next(); } };
          } }), { enter() { T.closeAll(); if (sim().insults.some((v) => v.branch === 'LAD')) T.group(2); }, view: () => ({ target: ring(T.phone ? '#mScrub' : '#ischTime', true), where: 'top', text: W('tipTime'), buttons: GOT() }) }];
        },
        conditions: () => [st({ view() {
          const b = ring('#btnAddCond', true);
          return b ? { target: b, text: W('tipCond'), next: () => $('btnAddCond').click() } : { target: ring('#condSearch', true) || ring('#condList .crow', true), text: TEXT.tipCondList, buttons: GOT() };
        } })],
        devices: () => {
          const pace = { enter() { T.closeAll(); T.group(0); }, view: () => ({ target: { rect: ecg(), noDim: true }, text: /crt/.test((T.device || {}).type) ? TEXT.tipDevCrt : TEXT.tipDevPaced, buttons: GOT(INAPP ? 'Next' : 'Got it') }) };
          return [st({ view() {
            if (!T.device) return { target: ring('#devCards [data-dev="dual"]', true), text: TEXT.tipDev.replace(/^Tap/, web ? 'Click' : 'Tap'), next: () => T.addDevice('dual') };
            if (/crt/.test(T.device.type) || sim().blocks.AVN) { run.next(); return {}; }
            return { target: ring(`#devCards [data-dev="${T.device.type}"]`, true), text: TEXT.tipDevAv, buttons: [{ label: TEXT.tipDevAvBtn, primary: true, fn: () => { T.block('AVN'); run.next(); } }] };
          } }), pace].concat(INAPP ? [{ view() { const g = ring('#genIcon', true); if (!g) { run.next(); return {}; } return { target: g, text: TEXT.tipProg, buttons: GOT() }; } }] : []);
        },
      }[t]();
      // (phones: while its panel is still open, before the lesson goes on without it; else last)
      if (!['cut', 'view', 'speed'].includes(t) && !(tips() || []).includes('close')) list.splice(T.phone && (t === 'ischemia' || t === 'devices') ? 1 : list.length, 0, shut);
      list.forEach((x, i) => { x.n = list.length > 1 ? `${i + 1} / ${list.length}` : ''; });
      return list;
    }
    if (topic) { const own = steps.filter((x) => TOPICS[topic].includes(x.id)); own.forEach((x, i) => { x.n = own.length > 1 ? `${i + 1} / ${own.length}` : ''; }); return own; }
    const nth = steps.filter((x) => x.id !== 'speed' || x === speeds[0]);   // (the speed's three cards count as one step)
    let at = 0; for (const x of steps) { if (nth.includes(x)) at++; x.n = `${at} / ${nth.length}`; }
    steps.push({ view: () => ({ modal: true, title: TEXT.endTitle, text: INAPP ? TEXT.end : web ? TEXT.endWeb : TEXT.endSim, noSkip: true,
      buttons: (web ? [{ label: 'ECG library', fn: () => { run.next(); window.open('ecg/', '_blank', 'noopener'); } }] : []).concat([{ label: 'Done', primary: true, fn: () => run.next() }]) }) });
    return steps;
  }
  const tips = () => { try { return (localStorage.getItem(TIPS) || '').split(',').filter(Boolean); } catch (e) { return null; } };
  function tipSeen(t) { const a = tips(); if (a && !a.includes(t)) try { localStorage.setItem(TIPS, a.concat(t).join(',')); } catch (e) { /* no storage */ } }
  // the first tap on a section opens its lesson (not in a lesson of the course or the clinic, nor during a tutorial)
  function initTips() {
    if (!$('pane3d') || /(^|[?&])(learn|clinic)\b/.test(location.search.slice(1))) return;
    window.ECGStudioApp.tour.on('tab', (t) => {
      if (t !== 'speed' && webDesktop()) return;   // (the website on a computer: no lesson over a tab, the author 2026-12-28; Help's Show me has them)
      const a = tips(); if (run || !a || a.includes(t) || !['rhythm', 'blocks', 'cut', 'view', 'speed', 'ischemia', 'conditions', 'devices'].includes(t)) return;
      const T = window.ECGStudioApp.tour;
      setTimeout(() => { if (!run && (t === 'speed' ? T.speed < 1 : t === 'cut' ? T.cut > 0 : t === 'view' ? T.cams : T.phone ? T.sheet === t : document.querySelector(`#tabs [data-tab="${t}"]`).getAttribute('aria-selected') === 'true')) startSim(`tip:${t}`); }, 400);
    });
  }
  function startSim(topic) {
    const app = window.ECGStudioApp; if (!app || run) return;
    const T = app.tour;
    if (/^tip:/.test(topic || '')) {
      const t = topic.slice(4); tipSeen(t); if (t === 'view') T.openCams(); else if (t !== 'cut' && t !== 'speed') T.openTab(t);
      runner(simTour(topic), () => {}).go(0);
      return;
    }
    if (typeof topic === 'string' && TOPICS[topic]) {   // one part alone: the heart as it is (the parts that change it start and end at Reset)
      const clean = topic === 'heart' || topic === 'rhythm';
      T.closeAll(); if (clean) { T.saveView(); T.reset(); }
      runner(simTour(topic), () => { T.closeAll(); if (clean) { T.reset(); T.restoreView(); } }).go(0);
      return;
    }
    markSeen();
    T.saveView(); T.closeAll(); T.reset(); T.setSpeed(1);
    if (topic !== 'quick') for (const t of ['rhythm', 'cut', 'view', 'speed', 'blocks']) tipSeen(t);   // (the full one covers them)
    const r = runner(simTour(topic), () => {
      T.closeAll(); T.reset(); T.setSpeed(1); T.restoreView();
    });
    r.go(0);
  }
  // (another module opened: the tutorial ends)
  if (INAPP) window.ECGInApp.listen('hide', () => { if (run) run.skip(); });

  // ------------------------------------------------------------------ Training (answer one ECG)
  // (full: from Training's Help; else the short one of the first opening, the steps marked short)
  function trainTour(full) {
    const TR = window.ECGTraining, st = TR.st, kind = (p) => TR.BY_ID[p.id].kind;
    const vis = (el) => !!el && el.offsetParent !== null && el.getBoundingClientRect().width > 0;
    const R = (el, pad = 3, more) => (vis(el) ? Object.assign({ rect: el.getBoundingClientRect(), pad }, more) : null);
    const q = (s) => document.querySelector(s);
    const tab = () => document.body.classList.contains('tabp') || document.body.classList.contains('tabl');
    const on = () => st.mode === 'tutorial', bright = { noDim: true };
    const NEXT = () => [{ label: 'Next', primary: true, fn: () => run.next() }];
    // the answer steps: each shows while its part of the answer is missing. Left for another mode: the tutorial ends;
    // the result closed early (Done): on to Training home
    const step = (s) => { const view = s.view; return Object.assign(s, { view() {
      if (!on()) { if (st.mode) run.skip(); else { const h = run.steps.findIndex((x) => x.home); run.go(h < 0 ? run.steps.length - 1 : h); } return {}; }
      return view();
    } }); };
    const rhythm = () => st.picked.some((p) => kind(p) === 'rhythm'), finding = () => st.picked.some((p) => kind(p) === 'finding');
    // the answer box and the keyboard, as one
    const entry = () => { const a = R($('fieldRow')), b = R($('kbd'), 2); if (!a || !b) return b || a; const l = Math.min(a.rect.left, b.rect.left), t = Math.min(a.rect.top, b.rect.top);
      return { rect: { left: l, top: t, width: Math.max(a.rect.right, b.rect.right) - l, height: Math.max(a.rect.bottom, b.rect.bottom) - t }, pad: 2 }; };
    const type = (id, tapText, typeText) => {
      const b = q(`#suggest button[data-id="${id}"]`);
      return vis(b) ? { target: R(b), text: tapText, next: () => TR.pick(id) } : { target: entry(), text: typeText, next: () => TR.pick(id) };
    };
    const home = (sel, text) => ({ home: true, view() {
      const el = q(sel);
      if (st.mode || !vis($('home')) || vis($('etrain')) || vis($('paywall'))) { run.skip(); return {}; }   // (a card opened)
      if (!vis(el)) { run.next(); return {}; }
      return { target: R(el), text, buttons: NEXT() };
    } });
    let fsSeen = false;
    const steps = [
      { short: true, view: () => ({ modal: true, title: TTEXT.welcomeTitle, text: full ? TTEXT.welcome : TTEXT.welcomeShort, buttons: [{ label: 'Start', primary: true, fn: () => { TR.startMode('tutorial'); run.next(); } }] }) },
      step({ view() {   // look: the chest leads (tablets: the sheet shows them all)
        if (!st.item) return { text: TTEXT.preparing };
        if (tab()) return { target: R($('ecgView'), 0), text: TTEXT.look, buttons: NEXT() };
        if (st.page === 1) { run.next(); return {}; }
        return { target: R($('ecgView'), 0), text: TTEXT.swipe, next: () => TR.setPage(1) };
      } }),
      step({ skip: tab, enter() { fsSeen = false; }, view() {
        if (st.fs) { fsSeen = true; return { where: 'top', text: TTEXT.fullOpen, next: () => TR.setFs(false) }; }
        if (fsSeen) { run.next(); return {}; }
        return { target: R($('ecgView'), 0), text: TTEXT.full, next: () => TR.setFs(true) };
      } }),
      step({ view: () => ({ target: R($('meas'), 0), under: $('ecgView').getBoundingClientRect(), text: TTEXT.meas, buttons: NEXT() }) }),
      step({ short: true, view() {
        if (!st.item) return { text: TTEXT.preparing };
        if (rhythm() || finding() || st.phase === 'region') { run.next(); return {}; }   // (the ST elevation first: the rhythm is asked for before Submit)
        return type('sinus', TTEXT.tapSinus, TTEXT.typeRhythm);
      } }),
      step({ short: true, enter() { TR.setPage(1); }, view() {
        if (finding() || st.phase === 'region') { run.next(); return {}; }
        return type('ste', TTEXT.tapSte, full ? TTEXT.typeSte : TTEXT.typeSteShort);
      } }),
      step({ short: true, view() {
        if (st.phase !== 'region') { run.next(); return {}; }
        // (a one-line card over the header, and no dim: the ECG and the list stay clear to swipe and tap)
        if (!st.region.regions.includes('anterior')) return { target: R(q('#regionGrid button[data-r="anterior"]'), 3, bright), where: 'head', compact: true, text: TTEXT.where, next: () => TR.toggleRegion('anterior') };
        return { target: R($('regionDone'), 3, bright), where: 'head', compact: true, text: TTEXT.regionDone, next: () => TR.endRegion(true) };
      } }),
      step({ view: () => (st.phase === 'result' ? (run.next(), {}) : { target: R($('picked'), 0), text: TTEXT.chips, buttons: NEXT() }) }),
      step({ short: true, view() {
        if (st.phase === 'result') { run.next(); return {}; }
        if (!rhythm()) return type('sinus', TTEXT.tapSinus, TTEXT.typeRhythm);   // (the rhythm removed)
        return { target: R($('submit')), text: TTEXT.submit, next: () => TR.submit() };
      } }),
      step({ view: () => ({ target: R(q('#result .scorebar'), 4), text: TTEXT.score, buttons: NEXT() }) }),
      step({ short: true, view() {
        if (st.selRow && !st.selRow.rhythm) return { target: R($('rline'), 4, bright), where: 'head', compact: true, text: TTEXT.rowOpen, buttons: full ? NEXT() : [{ label: 'Next', primary: true, fn: () => { TR.goHome(); run.next(); } }] };
        const i = st.score.rows.findIndex((r) => r.id === 'ste'), b = q(`#rchips [data-i="${i}"]`);
        return { target: R(b), text: TTEXT.tapRow, next: () => b && b.click() };
      } }),
      step({ view: () => ({ target: R($('why')), text: TTEXT.model, buttons: [{ label: 'Next', primary: true, fn: () => { TR.goHome(); run.next(); } }] }) }),
      home('#btnCourse', TTEXT.course),
      home('#btnETrain', TTEXT.train),
      home('#btnSim', TTEXT.sim),
      home('#btnClinic', TTEXT.clinic),
    ].filter((s) => (full || s.short) && !(s.skip && s.skip()));
    steps.forEach((x, i) => { x.n = `${i + 1} / ${steps.length}`; });
    steps.push({ view: () => ({ modal: true, title: TTEXT.endTitle, text: full ? TTEXT.end : TTEXT.endShort, noSkip: true, buttons: [{ label: 'Done', primary: true, fn: () => run.next() }] }) });
    return steps;
  }
  function startTraining(full) {
    const TR = window.ECGTraining; if (!TR) return;
    if (run) run.stop();
    markSeen(TKEY);
    for (const el of document.querySelectorAll('#menu, #help, .page:not(#home)')) el.hidden = true;
    TR.setFs(false); TR.goHome(); TR.prepTour();   // (its ECG is prepared behind the welcome card)
    runner(trainTour(full === 'full'), () => { TR.setFs(false); if (TR.st.mode === 'tutorial') TR.goHome(); }).go(0);
  }

  // ------------------------------------------------------------------ start
  // first open: the simulator in the app, on a phone held upright, not opened on a scenario link
  // (phones and tablets held upright: the phone layout; tablets held sideways: the desktop layout on a touch screen)
  const upright = () => (document.body.classList.contains('m') && !document.body.classList.contains('ml'))
    || (!document.body.classList.contains('m') && matchMedia('(pointer: coarse)').matches && innerWidth >= 900);
  // the website with a mouse, in the desktop layout (a tablet held sideways has it too, with a finger: not offered there)
  function webDesktop() { const app = window.ECGStudioApp; return !INAPP && !!app && app.tour.desktop && matchMedia('(pointer: fine)').matches; }
  let visible = true, shown = false;   // (shown: the shell has opened this module, not only loaded it)
  if (INAPP) { window.ECGInApp.listen('hide', () => { visible = shown = false; }); window.ECGInApp.listen('show', () => { visible = shown = true; }); }
  // (the website: first visits to the plain simulator only; a scenario link, a lesson or the clinic opens without it)
  const pending = () => (INAPP || !location.search.slice(1)) && !seen() && !location.hash.slice(1) && !!$('pane3d') && !/(^|[?&])learn\b/.test(location.search.slice(1));   // (not in the app's course frame)
  window.ECGTour = { pending, start: startSim, startTraining, get running() { return !!run; } };
  if ($('pane3d')) { const w = setInterval(() => { if (window.ECGStudioApp && window.ECGStudioApp.tour) { clearInterval(w); initTips(); } }, 300); }
  if (pending()) {
    const t0 = Date.now(), wait = setInterval(() => {
      if (Date.now() - t0 > 120000) { clearInterval(wait); return; }
      if (!window.ECGStudioApp || !visible || !(upright() || webDesktop())) return;   // (the website offers it on phones and tablets too)
      clearInterval(wait); setTimeout(() => startSim('quick'), 600);
    }, 300);
  }
  // Training in the app: at the first tap on ECG training, Train or Daily ECG, for someone who has not answered an ECG yet
  // (not on its own: Training home is where the app opens, and a card over it hid the choices)
  if (INAPP && !$('pane3d')) document.addEventListener('click', (e) => {
    const TR = window.ECGTraining; if (!TR || run || seen(TKEY) || !e.target.closest('#btnETrain')) return;
    if (TR.st.hist.length) { markSeen(TKEY); return; }
    if (!(innerWidth >= 900 && innerHeight >= 560) && innerHeight < innerWidth) return;
    e.stopPropagation(); e.preventDefault(); startTraining();
  }, true);
})();
