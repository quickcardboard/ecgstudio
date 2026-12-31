// The Device clinic (index.html?clinic; the app's "clinic" module, opened from Training's home): simulated patients with a
// pacemaker, interrogated with the programmer (src/programmer.js) and graded. A visit: the clinic's home (rating, past
// visits) → New patient (a short card: age, device, implant date, indication, why they came) → Interrogate (the simulator's
// heart, locked, with the programmer open) → End session in the programmer → findings and next steps (multiple choice,
// drawn for the case) → End visit → the score and the reasons. Each visit is a fresh variation of a case (its numbers drawn
// at random). The author, 2026-12-15: technical steps first, little history; paid, with the programmer (not yet gated).
//
// Grading is on what the learner did and left behind, not on button order: the tests done, the thresholds measured
// against the true ones, a safety margin on every chamber paced (output ≥ 2× threshold at the programmed pulse width), the
// case's own goal (the mode for the rhythm, the RV pacing it leaves), the findings and next steps chosen, and any changes
// left unprogrammed.
(function () {
  'use strict';
  if (!/(^|[?&])clinic\b/.test(location.search.slice(1))) return;
  // (the website has no Device clinic: only in the app, the branch previews, a local file, or with the author's preview, ?key=;
  // src/app.js opens the programmer under the same rule)
  { const q = null /* (the old ?premium=1 and ?devices=1 went, the author 2026-12-19: the private ?key=, src/previewkey.js) */, web = !(window.ECGInApp && window.ECGInApp.active) && !/(^|\.)githack\.com$/.test(location.hostname) && location.protocol !== 'file:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    let pv = false; try { pv = (q ? q[1] === '1' : localStorage.getItem('ecgstudio.devicesPreview') === '1'); } catch (e) { /* no storage */ }
    if (web && !pv) return; }
  const $ = (id) => document.getElementById(id);
  const INAPP = !!(window.ECGInApp && window.ECGInApp.active);
  const KEY = 'ecgstudio.clinic';
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* no storage */ } } };
  const store = (() => { try { return JSON.parse(ls.get(KEY)) || { visits: [] }; } catch (e) { return { visits: [] }; } })();
  const save = () => ls.set(KEY, JSON.stringify(store));
  // ------------------------------------------------------------------ the purchase (the author, 2026-12-19; docs/APP.md, "Billing")
  // A store product of its own, 'devices' (students rarely need both; ECG techs moving to devices do not need Training or
  // the course). Free: one Brady clinic visit a day. The Tachy clinic and further Brady visits come with the purchase. The
  // same switches as Training: site.json "premium" (the build writes it here); in the app what the store says (a debug
  // build owns everything); elsewhere a preview on this browser, ?key= (src/previewkey.js; ?key=0 off), with a stand-in purchase
  // that unlocks it, for the author's testing and demonstrations. The developer console and ?case= links are not counted.
  const PREMIUM_LIVE = /*__PREMIUM__*/false, PREVIEW_KEY = 'ecgstudio.devicesPreview', OWNED_KEY = 'ecgstudio.owned.devices', FREE_BRADY = 1;
  const lset = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* no storage */ } };
  { const q = null /* (the old ?premium=1 and ?devices=1 went, the author 2026-12-19: the private ?key=, src/previewkey.js) */; if (q) { lset(PREVIEW_KEY, q[1] === '1' ? '1' : null); lset(OWNED_KEY, null); } }
  const shop = { app: false, dev: false, ents: {}, prices: {}, store: 'Google Play', account: 'Google account' };
  const preview = () => ls.get(PREVIEW_KEY) === '1';
  const owns = () => !(PREMIUM_LIVE || preview()) || (shop.app ? shop.dev || !!shop.ents.devices : preview() && ls.get(OWNED_KEY) === '1');
  const appStore = () => window.ECGInApp.store(), PRICE = '$9.99', price = () => shop.prices.devices || PRICE;
  const webStore = () => !shop.app && !preview();   // (the website and its /app copy without the preview: bought in the app)
  const dayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const freeLeft = () => (owns() ? Infinity : Math.max(0, FREE_BRADY - (store.free && store.free.d === dayKey() ? store.free.n : 0)));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const step = (r, lo, hi, s) => Math.round((lo + Math.floor(r() * (Math.round((hi - lo) / s) + 1)) * s) * 100) / 100;
  const shuffle = (r, a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthsAgo = (n) => { const d = new Date(); d.setMonth(d.getMonth() - n); return `${MONTH[d.getMonth()]} ${d.getFullYear()}`; };

  // ------------------------------------------------------------------ the answers offered at the end of a visit
  const FINDINGS = {
    normal: 'Normal device and lead function',
    depend: 'Pacing dependent (no escape rhythm above 30/min)',
    rvThr: 'Raised RV capture threshold',
    raThr: 'Raised atrial capture threshold',
    rvPace: 'Unnecessary RV pacing (intact AV conduction)',
    highOut: 'Outputs higher than needed',
    aUnder: 'Atrial undersensing',
    vOver: 'Ventricular oversensing',
    ahre: 'Atrial high-rate episodes',
    eri: 'Battery at elective replacement (ERI)',
    battDrop: 'Battery draining faster than expected',
    fracture: 'RV lead conductor fracture',
    chrono: 'Chronotropic incompetence',
    lowRate: 'Lower rate higher than needed',
    msOff: 'Mode switch turned off',
    permAF: 'Permanent atrial fibrillation',
    atTrack: 'Atrial tachycardia tracked to the upper rate',
    pmt: 'Pacemaker-mediated tachycardia',
    myo: 'Myopotential oversensing',
    aDislodge: 'Atrial lead dislodged into the ventricle',
    haematoma: 'Pocket haematoma',
    pocketInf: 'Device pocket infection',
    vUnder: 'Ventricular undersensing',
    aFracture: 'Atrial lead conductor fracture',
    perf: 'RV lead through the septum into the LV',
    vDislodge: 'RV lead dislodged',
    swap: 'Atrial and RV leads swapped at the header',
    svt: 'Short runs of atrial tachycardia',
    nsvt: 'Non-sustained ventricular tachycardia',
    vtSelf: 'Ventricular tachycardia episodes that stopped by themselves, untreated',
    ffr: 'Far-field R-wave oversensing (false mode switches)',
    pns: 'Phrenic nerve stimulation',
    lvLoc: 'Loss of LV capture',
    bivLow: 'Biventricular pacing below 98%',
    longAv: 'AV delays too long for CRT',
    utrLow: 'Upper tracking rate too low',
    pvcs: 'Frequent PVCs',
    modeOld: 'Mode left over from an earlier problem',
    pms: 'Pacemaker syndrome',
    battLow: 'Battery nearing replacement',
    inapp: 'Inappropriate shock (the rhythm was not ventricular)',
    discOff: 'SVT discriminators turned off',
    vtSlow: 'VT zone set below the patient\'s own fast rates',
    afFast: 'Atrial fibrillation with a fast ventricular response',
    sinusTachy: 'Sinus tachycardia on exertion',
    rxOk: 'Appropriate therapy for ventricular tachycardia',
    vtMon: 'Ventricular tachycardia in a monitor-only zone',
    atpFail: 'ATP did not end the VT (shocked instead)',
    rxHeld: 'Therapy correctly withheld (the rhythm was supraventricular)',
    vtHigh: 'VT zone set above the patient\'s own VT (no therapy given)',
    vtDiss: 'Ventricles faster than the atria (ventricular tachycardia)',
    twos: 'T-wave oversensing (each beat counted twice)',
    smallR: 'Small R waves',
    ffrVt: 'Far-field R waves on the atrial channel made VT look like SVT (therapy withheld or late)',
  };
  const STEPS = {
    fu12: 'Routine follow-up in 12 months',
    fu6: 'Recheck in 6 months',
    fu3: 'Recheck in 3 months',
    remote: 'Remote monitoring between visits',
    cxr: 'Chest X-ray for lead position',
    echo: 'Repeat echocardiogram',
    anticoag: 'Discuss anticoagulation with the cardiologist',
    replace: 'Book a generator replacement',
    revise: 'Refer for lead revision',
    holter: 'Holter monitor',
    woundRv: 'Review the wound in 1–2 weeks',
    referInf: 'Refer urgently to the implanting centre',
    reconnect: 'Refer to reconnect the leads at the header',
    referVT: 'Tell the cardiologist about the VT (LV function, ICD)',
    upgrade: 'Refer for an upgrade to a dual chamber pacemaker',
    referCard: 'Refer to the cardiologist (rhythm, medication or ablation)',
    rateMeds: 'Discuss rate-control medication with the cardiologist',
    referIcd: 'Refer urgently for a new defibrillator lead',
    reassure: 'Explain the shocks to the patient and reassure',
  };

  // ------------------------------------------------------------------ the cases (level 1). make(r): one variation.
  // heart: { rate, blocks, esc: { j, v } (escape rates, 0: none) }; set: the device as programmed (with leadProps: the true
  // leads, history: the values at the last visit); findings/steps: { ok: [ids], neutral: [ids] }; goal(final): the case's
  // own programming check; truth: what was going on, for the reasons
  const AV_SYNC = ['DDD', 'DDDR', 'VDD'];
  // programmed outputs at 0.4 ms (the author: atrial 1.5–3.5 V, RV 2.0–3.5 V, as left at implant). Outside the high-output
  // case they sit 2–4× the threshold (a normal margin, nothing to change); above 4× is more than needed and costs battery.
  const OUT = { A: [1.5, 3.5], V: [2, 3.5] }, HIGH = 4;
  const outFor = (r, ch, thr) => step(r, Math.max(OUT[ch][0], Math.ceil(2 * thr / 0.25) * 0.25), Math.max(Math.max(OUT[ch][0], Math.ceil(2 * thr / 0.25) * 0.25), Math.min(OUT[ch][1], Math.floor(HIGH * thr / 0.25) * 0.25)), 0.25);
  // the battery: years left and voltage now, the voltage at the last visit (a normal, small fall)
  function battery(r, months) {
    const volts = Math.round((3.12 - 0.012 * months / 12 - 0.02 * r()) * 100) / 100;
    return { set: { years: Math.max(4, Math.round((12.5 - months / 12 + (r() - 0.5)) * 2) / 2), volts }, last: Math.round((volts + step(r, 0, 0.02, 0.01)) * 100) / 100 };
  }
  // the device's memory since the last visit (step 2, the author 2026-12-16): pacing counters, rate histograms (paced and
  // sensed), AF burden and the stored episodes, as the device would have counted them. o: { days, lower, sinus: [lo, hi]
  // (the patient's own atrial rates), aPaced, vPaced (fractions outside AF), af: { n, chb, long } (episodes) }
  // (the usual normal leads and outputs of a patient, for the newer cases)
  function std(r, months) {
    const thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25);
    return { bat: battery(r, months), thrA, thrV, out: { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA: step(r, 420, 640, 10), impV: step(r, 480, 800, 10) };
  }
  // (Round 75: an episode's listed rate and duration are those of the strip it opens. CLIPS: each recording of a kind whose
  // run is steady or ends inside its strip, as [duration in ms (0: longer than the strip, the case sets it), rate/min],
  // measured from src/clinic_episodes.json (tools/clinic_strips.js checks them). fitClips gives the most recent episode, the longest
  // and the fastest a different recording each; the others repeat them.)
  const CLIPS = {
    'myob': [[2550, 292], [2550, 450], [2520, 415]],
    'ffr': [[1550, 200], [990, 192], [1480, 212]],
    'svt': [[2000, 180], [1540, 195], [1430, 210]],
    'nsvt-chb': [[2700, 200], [3630, 182], [3850, 172]],
    'vtl': [[0, 171], [0, 165], [0, 177]],
    'vtl-va': [[0, 171], [0, 165], [0, 177]],
    'vtl-crt': [[0, 171], [0, 164], [0, 177]],
    'vtl-chb': [[0, 171], [0, 165], [0, 177]],
    'myo': [[2730, 265], [3980, 262], [2320, 299]],
    'svt-chb': [[2000, 180], [1540, 195], [1600, 188]],
    'nsvt': [[2700, 200], [3630, 182], [3850, 172]],
    'nsvt-vvi': [[3000, 200], [3630, 182], [3850, 171]],
  };
  function fitClips(r, eps, kind) {
    const C = CLIPS[kind], E = eps.filter((e) => e.clip && e.clip.kind === kind).sort((a, b) => a.ago - b.ago); if (!C || !E.length) return;
    const ids = C.map((c, i) => i), fast = ids.reduce((a, b) => (C[b][1] > C[a][1] ? b : a)), rest = ids.filter((i) => i !== fast), long = rest.reduce((a, b) => (C[b][0] > C[a][0] ? b : a)), mid = rest.find((i) => i !== long);
    const own = !C[long][0], L = own ? E.reduce((a, b) => (b.len > a.len ? b : a)) : null, order = own ? [L, ...E.filter((e) => e !== L)] : E;   // (own: the case's durations, the longest one first)
    const seq = own ? [long, mid === undefined ? fast : mid, fast] : [mid === undefined ? long : mid, long, fast];
    order.forEach((e, k) => { const i = k < 3 ? seq[k] : pick(r, rest); e.clip.i = i; if (C[i][0]) e.len = C[i][0]; e.max = C[i][1]; });
  }
  const HBIN = (x) => Math.max(0, Math.min(17, Math.floor((x - 30) / 10)));
  function diagFor(r, o) {
    const z = () => new Array(18).fill(0), H = { A: { p: z(), s: z() }, V: { p: z(), s: z() } }, lr = o.lower || 60, DAY = 86400000;
    // AF episodes first (their total time is the burden): one long, the rest short; an atrial rate of 300–420/min
    const eps = [];
    if (o.af) {
      const base = step(r, 0, 3, 1), kind = o.af.kind || (o.af.chb ? 'af-chb' : 'af-av');
      for (let i = 0; i < o.af.n; i++) {
        const len = i === 0 ? step(r, o.af.long[0], o.af.long[1], 60) * 1000 : step(r, 20, 1800, 10) * 1000, ago = step(r, 1, Math.max(2, o.days - 1), 1), max = step(r, 300, 420, 5);
        // (one event, one episode, the author 2026-12-17: an AF run long enough to switch modes is a mode-switch episode,
        // a shorter one (or with mode switch off) an AHR episode; they do not overlap)
        eps.push({ type: len >= 8000 && !o.af.noMs ? 'ms' : 'ahr', af: true, ago, len, max, clip: { kind, base } });
      }
    }
    // short atrial tachycardia runs (AHR, too short to switch modes; o.svt: { n }) and high ventricular rate episodes
    // (o.vhr: { n, kind: 'nsvt' a run of VT, 'vtl' a sustained VT of 20–45 s that stops by itself (vtl-va: with 1:1 retrograde
    // conduction, vtl-crt: on a CRT), 'myo' muscle noise sensed as fast R waves })
    if (o.svt) { const base = step(r, 0, 3, 1); for (let i = 0; i < o.svt.n; i++) eps.push({ type: 'ahr', ago: step(r, 1, Math.max(2, o.days - 1), 1), clip: { kind: 'svt', base } }); fitClips(r, eps, 'svt'); }
    if (o.vhr) { const base = step(r, 0, 3, 1), vtl = /^vtl/.test(o.vhr.kind); for (let i = 0; i < o.vhr.n; i++) eps.push({ type: 'vhr', ago: step(r, 1, Math.max(2, o.days - 1), 1), len: vtl ? step(r, 20, 45, 1) * 1000 : 0, clip: { kind: o.vhr.kind, base } }); fitClips(r, eps, o.vhr.kind); }
    // (o.noiseA: { n }: make-break noise from a broken atrial conductor sensed as a fast atrial rate, false AHR episodes)
    // (the author, 2026-12-17: the noise also switches modes: about half are false mode switch episodes, lasting until the
    // noise stops)
    if (o.noiseA) { const base = step(r, 0, 3, 1); for (let i = 0; i < o.noiseA.n; i++) { const ms = r() < 0.5; eps.push({ type: ms ? 'ms' : 'ahr', ago: step(r, 1, Math.max(2, o.days - 1), 1), len: ms ? step(r, 6, 60, 1) * 1000 : 1000, max: step(r, 540, 600, 10), clip: ms ? { kind: 'afx', base } : { kind: 'afx', base, i: 1 + i % 2 } }); } }
    // (o.ffr: { n }: far-field R waves counted as P waves on exertion: false mode switch episodes, at twice the sinus rate)
    if (o.ffr) { const base = step(r, 0, 3, 1); for (let i = 0; i < o.ffr.n; i++) eps.push({ type: 'ms', ago: step(r, 1, Math.max(2, o.days - 1), 1), clip: { kind: 'ffr', base } }); fitClips(r, eps, 'ffr'); }
    // (the ICD episodes the device stored, claude/pacemaker round 61: o.icdEps = { kind, n, base }, a recording of
    // tools/clinic_icd.js (src/clinic_icd.json) per episode; the programmer shows them with their EGMs)
    const icdEps = [];
    if (o.icdEps) for (let i = 0; i < o.icdEps.n; i++) icdEps.push({ ago: step(r, 1, Math.max(2, o.days - 1), 1), kind: o.icdEps.kind, i: (o.icdEps.base || 0) + i });
    // (o.icdEps.must: recordings one of which must be shown, e.g. the only ones with a shock delivered, when the patient
    // reports a shock: the author 2026-12-19)
    if (o.icdEps && o.icdEps.must && !icdEps.some((e) => o.icdEps.must.includes(e.i % 3))) icdEps[icdEps.length - 1].i = o.icdEps.must[0];
    icdEps.sort((a, b) => b.ago - a.ago);
    eps.sort((a, b) => b.ago - a.ago);
    const afMs = eps.filter((e) => e.af).reduce((a, e) => a + e.len, 0), burden = o.af && o.af.perm ? 1 : Math.min(0.5, afMs / (o.days * DAY));
    const add = (h, x, w) => { h[HBIN(x)] += w; };
    const tAP = o.aPaced * (1 - burden), tS = (1 - o.aPaced) * (1 - burden), [lo, hi] = o.sinus, k = [];
    for (let x = lo; x <= hi; x += 2) k.push([x, Math.exp(-Math.pow((x - (lo + (hi - lo) * 0.35)) / ((hi - lo) * 0.35), 2))]);
    const kn = k.reduce((a, b) => a + b[1], 0);
    // events = time × rate; the ventricles follow (tracked, conducted or paced at the lower rate)
    add(H.A.p, lr, tAP * lr); const vAt = (x, w) => { add(H.V.p, x, w * o.vPaced); add(H.V.s, x, w * (1 - o.vPaced)); };
    vAt(lr, tAP * lr);
    // (the author, 2026-12-16: nothing below the lower rate, which would mean the pacemaker failed: an own rate below it is
    // paced at the lower rate)
    for (const [x, w] of k) { const e = tS * w / kn; if (x < lr) { add(H.A.p, lr, e * lr); vAt(lr, e * lr); } else { add(H.A.s, x, e * x); vAt(x, e * x); } }
    // (AF: in complete heart block the ventricles paced at the lower rate after the mode switch, or at the upper rate
    // tracking it with mode switch off (o.af.track); with AV conduction, conducted at 80–140)
    if (burden) { add(H.A.s, 400, burden * 400); if (o.af.track) add(H.V.p, o.af.track, burden * o.af.track); else if (o.af.chb) add(H.V.p, lr, burden * lr); else for (let x = 80; x <= 140; x += 10) add(H.V.s, x, burden * x / 7); }
    // (an atrial tachycardia below the AHR rate: sensed, tracked to the upper rate, o.at = { rate, frac, upper })
    if (o.at) { for (const ch of ['A', 'V']) for (const q of ['p', 's']) H[ch][q] = H[ch][q].map((v) => v * (1 - o.at.frac)); add(H.A.s, o.at.rate, o.at.frac * o.at.rate); add(H.V.p, o.at.upper, o.at.frac * o.at.upper); }
    for (const ch of ['A', 'V']) { const n = H[ch].p.concat(H[ch].s).reduce((a, b) => a + b, 0); for (const q of ['p', 's']) H[ch][q] = H[ch][q].map((v) => Math.round(v / n * 1000) / 10); }
    const pc = (ch) => Math.round(H[ch].p.reduce((a, b) => a + b, 0) * 10) / 10;
    return { days: o.days, pct: { A: pc('A'), V: pc('V') }, hist: H, burden: Math.round(burden * 1000) / 10, eps, icdEps };
  }
  // (pacing dependence, the author 2026-12-18: about 40% of the brady clinic's patients, as in a real clinic: no escape rhythm
  // faster than 30/min. Only a patient in complete AV block can be dependent; they are about half of the brady clinic's
  // patients, so 40% of them are: see dependence(), about 20% of all brady patients)
  const DEP_P = 0.4;   // (about 20% of brady patients pacing dependent: the author, 2026-12-19; 0.8 gave about 40%)
  // (variety, the author 2026-12-18: the reasons for a pacemaker in an AV block case; conducts: some P waves still conduct,
  // so the patient is never pacing dependent)
  function avInd(r) {
    return pick(r, [
      { indication: 'Complete heart block', blocks: { AVN: 'complete' } },
      { indication: 'Complete heart block', blocks: { AVN: 'complete' } },
      { indication: 'Complete heart block after aortic valve replacement (TAVI)', blocks: { AVN: 'complete' } },
      { indication: 'Second-degree AV block, Mobitz II, with dizzy spells', blocks: { HIS: 'mobitz2' }, conducts: true },
      { indication: '2:1 AV block with breathlessness', blocks: { AVN: 'two-to-one' }, conducts: true },
      { indication: 'Syncope with bifascicular block (intermittent complete heart block)', blocks: { AVN: 'complete', RBB: 'complete' } },
    ]);
  }
  // (variety: one patient in four with a faster own sinus rate, 90–104/min: a threshold test must pace faster than that)
  const sinusRate = (r, lo = 64, hi = 82) => (r() < 0.25 ? step(r, 90, 104, 2) : step(r, lo, hi, 2));
  const CASES = [
    {
      id: 'routine', level: 1, name: 'Routine follow-up',
      make(r) {
        const ind = avInd(r), dep = !ind.conducts && r() < DEP_P, j = dep ? 0 : step(r, 36, 48, 2), months = step(r, 14, 84, 1), bat = battery(r, months);
        const thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 820, 10);
        return {
          patient: { indication: ind.indication, months, reason: 'Routine yearly check. Feels well.' },
          heart: { rate: sinusRate(r), blocks: ind.blocks, esc: { j, v: dep ? 0 : 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [56, 120], aPaced: step(r, 0.02, 0.12, 0.01), vPaced: 0.998 }) } },
          depSet: true, findings: { ok: ['normal'].concat(dep ? ['depend'] : []) }, steps: { ok: ['fu12'], neutral: ['remote'] },
          truth: `${ind.conducts ? `${ind.indication.replace(/ with .*/, '')}: some P waves still conduct, so the patient is not pacing dependent` : `${ind.indication.replace(/ \(.*/, '')}, ${dep ? 'with no escape rhythm: pacing dependent' : `with a junctional escape at ${j}/min`}`}. Leads normal (thresholds A ${thrA.toFixed(2)} V, RV ${thrV.toFixed(2)} V at 0.4 ms). Nothing needed changing.`,
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'rvThr', level: 1, name: 'Rising RV threshold',
      make(r) {
        const bat = battery(r, 2), thrA = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: step(r, 2, 3.5, 0.25) }, last = step(r, 0.5, 1, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 500, 800, 10);
        // the RV threshold: above half the programmed output (under a 2× margin) but still capturing
        const thrV = step(r, Math.max(1.25, Math.floor(out.v / 2 / 0.25) * 0.25 + 0.25), Math.min(2.25, out.v - 0.25), 0.25);
        return {
          patient: { indication: 'Complete heart block', months: 2, reason: 'First check, 2 months after implant. Feels well.' },
          heart: { rate: step(r, 64, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 48, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { label: 'at implant', batt: bat.last, thr: { A: thrA, V: last }, imp: { A: impA + 40, V: impV + 60 },
              diag: diagFor(r, { days: step(r, 56, 66, 1), sinus: [56, 118], aPaced: step(r, 0.02, 0.1, 0.01), vPaced: 0.998 }) } },
          findings: { ok: ['rvThr'] }, steps: { ok: ['fu3'], neutral: ['cxr', 'remote'] },
          truth: `The RV threshold rose from ${last.toFixed(2)} V at implant to ${thrV.toFixed(2)} V at 0.4 ms, so the programmed ${out.v} V left less than a 2× safety margin. Raise the RV output (or the pulse width) to at least twice the threshold, and recheck soon: a rise in the first weeks can be lead maturation or a micro-dislodgement.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const m = margin(f, 'V'); return m >= 2 ? { ok: true, why: `RV output now ${m.toFixed(1)}× the threshold.` } : { ok: false, why: `RV output only ${m.toFixed(1)}× the threshold: it should be at least 2×.` };
          },
        };
      },
    },
    {
      id: 'rvPace', level: 1, name: 'Avoidable RV pacing',
      make(r) {
        const first = r() < 0.4, months = step(r, 14, 60, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const ef0 = step(r, 55, 62, 1), ef = ef0 - step(r, 8, 12, 1);
        return {
          noIncidental: true,
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: `Routine check. Mild breathlessness; an echo last month showed LVEF ${ef}% (${ef0}% before implant).` },
          heart: { rate: step(r, 40, 52, 2), blocks: first ? { AVN: 'first' } : {}, esc: null },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, pav: 180, sav: 150, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + 20, V: impV + 20 },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [42, 96], aPaced: step(r, 0.72, 0.88, 0.01), vPaced: step(r, 0.86, 0.96, 0.01) }) } },
          findings: { ok: ['rvPace'] }, steps: { ok: ['fu12'], neutral: ['remote', 'echo'] },
          truth: `Sinus bradycardia with intact AV conduction${first ? ' (first-degree AV block, but conducting)' : ''}. DDD with AV delays of 180/150 ms paced the RV on almost every beat, ahead of the patient's own conduction; long-term RV pacing can lower the ejection fraction. A mode that favours conduction (AAI-DDD) or AV delays long enough for the own QRS removes it.`,
          goal: (f, res) => {
            const s = res.since, n = s ? s.VS + s.VP : 0;
            if (n >= 6) { const vp = s.VP / n; return vp < 0.2 ? { ok: true, why: `RV pacing ${Math.round(vp * 100)}% after your change.` } : { ok: false, why: `RV pacing still ${Math.round(vp * 100)}% after your last change.` }; }
            const m = baseMode(f.mode);
            if (m === 'AAI-DDD') return { ok: true, why: 'AAI-DDD lets the own conduction through and switches to DDD if it fails.' };
            if (m === 'AAI') return { ok: true, why: 'AAI stops RV pacing; AAI-DDD would also protect against AV block.' };
            return { ok: false, why: 'The device was left pacing the RV ahead of the patient\'s own conduction.' };
          },
        };
      },
    },
    {
      id: 'highOut', level: 1, name: 'Outputs higher than needed',
      make(r) {
        const bat = battery(r, 2), thrA = step(r, 0.5, 0.75, 0.25), thrV = step(r, 0.5, 0.75, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 500, 800, 10);
        const out = { a: thrA > 0.5 ? 3.5 : step(r, 3, 3.5, 0.25), v: 3.5 }, j = step(r, 38, 48, 2);
        return {
          patient: { indication: 'Complete heart block', months: 2, reason: 'First check, 2 months after implant. Feels well.' },
          heart: { rate: step(r, 64, 80, 2), blocks: { AVN: 'complete' }, esc: { j, v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { label: 'at implant', batt: bat.last, thr: { A: thrA + 0.25, V: thrV + 0.25 }, imp: { A: impA + 80, V: impV + 90 },
              diag: diagFor(r, { days: step(r, 56, 66, 1), sinus: [56, 118], aPaced: step(r, 0.02, 0.1, 0.01), vPaced: 0.998 }) } },
          findings: { ok: ['highOut'] }, steps: { ok: ['fu12'], neutral: ['remote'] },
          truth: `The leads have matured (thresholds A ${thrA.toFixed(2)} V, RV ${thrV.toFixed(2)} V at 0.4 ms) but the outputs were still the implant values (A ${out.a} V, RV ${out.v} V), ${(out.a / thrA).toFixed(1)}× and ${(out.v / thrV).toFixed(1)}× the thresholds. At the first check the outputs come down to about 2–3× the threshold: the same safety, a longer battery life.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const ms = ['A', 'V'].map((ch) => margin(f, ch)), hi = ms.some((m) => m > HIGH), lo = ms.some((m) => m < 2);
            const t = `A ${ms[0].toFixed(1)}×, RV ${ms[1].toFixed(1)}× the threshold`;
            return lo ? { ok: false, why: `Outputs now ${t}: below a 2× margin.` } : hi ? { ok: false, why: `Outputs left at ${t}: more than needed, the battery runs down sooner.` } : { ok: true, why: `Outputs now ${t}.` };
          },
        };
      },
    },
    {
      id: 'ahre', level: 1, name: 'Atrial high-rate episodes',
      make(r) {
        const months = step(r, 14, 72, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const diag = diagFor(r, { days: step(r, 340, 390, 1), sinus: [56, 116], aPaced: step(r, 0.04, 0.15, 0.01), vPaced: 0.998, af: { n: step(r, 4, 9, 1), chb: true, long: [3 * 3600, 16 * 3600] } });
        const ahr = diag.eps.filter((e) => e.af), longest = Math.max(...ahr.map((e) => e.len));
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Routine yearly check. Some palpitations in the last few months.' },
          heart: { rate: step(r, 62, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 48, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['ahre'] }, steps: { ok: ['anticoag'], neutral: ['fu12', 'fu3', 'remote', 'holter'] },
          truth: `Device-detected atrial fibrillation: ${ahr.length} AF episodes since the last visit (high atrial rate, and mode switch for the longer ones), the longest ${Math.round(longest / 3600000 * 10) / 10} h, AF burden ${diag.burden}%. The stored EGMs show AF (fast irregular atrial signals), and mode switch kept the ventricles from tracking it. Episodes lasting hours carry a stroke risk: tell the cardiologist so anticoagulation can be weighed (CHA₂DS₂-VASc). Nothing needed reprogramming.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            return f.modeSwitch === false ? { ok: false, harm: true, why: 'Mode switch was turned off: in AF the device would pace the ventricles fast, tracking the atria.' } : { ok: true, why: 'Mode switch left on: in AF the device stops tracking the atria.' };
          },
        };
      },
    },
    {
      id: 'eri', level: 1, name: 'Battery at replacement',
      make(r) {
        const months = step(r, 102, 132, 1), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const volts = step(r, 2.58, 2.63, 0.01), last = Math.round((volts + step(r, 0.1, 0.16, 0.01)) * 100) / 100, dep = r() < DEP_P;
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Routine check. Feels well.' },
          heart: { rate: step(r, 62, 78, 2), blocks: { AVN: 'complete' }, esc: { j: dep ? 0 : step(r, 38, 46, 2), v: dep ? 0 : 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: { years: 0.25, volts, eri: true },
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 170, 200, 1), sinus: [56, 112], aPaced: step(r, 0.05, 0.2, 0.01), vPaced: 0.998 }) } },
          depSet: true, findings: { ok: ['eri'].concat(dep ? ['depend'] : []) }, steps: { ok: ['replace'], neutral: ['remote', 'fu3'] },
          truth: `The battery has reached its elective replacement indicator: ${volts.toFixed(2)} V, down from ${last.toFixed(2)} V at the last visit, about 3 months left${dep ? '; the patient is pacing dependent, so the replacement is booked soon' : ''}. Book a generator replacement; the leads are fine and stay.`,
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'battDrop', level: 1, name: 'Battery draining fast',
      make(r) {
        const months = step(r, 30, 60, 1), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const volts = step(r, 2.78, 2.84, 0.01), last = Math.round((volts + step(r, 0.12, 0.18, 0.01)) * 100) / 100, out = { a: outFor(r, 'A', thrA), v: 5 };
        const oldThr = step(r, 2, 2.75, 0.25);
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Routine yearly check. Feels well.' },
          heart: { rate: step(r, 62, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 48, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 1 }, battery: { years: 2.5, volts },
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: last, thr: { A: thrA, V: thrV + 0.25 }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [56, 116], aPaced: step(r, 0.03, 0.12, 0.01), vPaced: 0.998 }) } },
          findings: { ok: ['battDrop', 'highOut'] }, steps: { ok: ['fu3'], neutral: ['remote'] },
          truth: `The battery fell from ${last.toFixed(2)} to ${volts.toFixed(2)} V in a year, faster than expected: the RV output was still 5.0 V at 1.0 ms, set when the RV threshold was ${oldThr.toFixed(2)} V, though it has since settled to ${thrV.toFixed(2)} V. Bring the RV output down to 2–3× the threshold (a 0.4 ms pulse is the most efficient) and recheck the battery in 3 months.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const m = margin(f, 'V');
            return m < 2 ? { ok: false, why: `RV output now ${m.toFixed(1)}× the threshold: below a 2× margin.` } : m > HIGH ? { ok: false, why: `RV output left at ${m.toFixed(1)}× the threshold (${f.vOutput.volts} V at ${f.vOutput.pw} ms): it keeps draining the battery.` } : { ok: true, why: `RV output now ${m.toFixed(1)}× the threshold (${f.vOutput.volts} V at ${f.vOutput.pw} ms).` };
          },
        };
      },
    },
    // ---- round 33 (the author, 2026-12-16: cases that each need one setting changed). Intact AV conduction conducts a paced
    // beat back to the atria about 270 ms later on this heart: PVARP 300 keeps that retrograde P from being tracked (a
    // pacemaker-mediated tachycardia) when an atrial pulse fails to capture
    {
      id: 'lowRate', level: 1, name: 'Lower rate set too high',
      make(r) {
        const months = step(r, 18, 60, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const lr = pick(r, [75, 80]), own = step(r, 52, 60, 2);
        return {
          noIncidental: true,
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: `Routine check. The lower rate was raised to ${lr}/min last year for tiredness, later found to be anaemia (now treated). Now feels the heart beating steadily fast at night and cannot sleep.` },
          heart: { rate: own, blocks: {}, esc: null },
          set: { mode: 'DDD', lowerRate: lr, upperTrackRate: 130, pav: 250, sav: 220, pvarp: 300, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), lower: lr, sinus: [lr, 118], aPaced: step(r, 0.9, 0.97, 0.01), vPaced: step(r, 0.02, 0.06, 0.01) }) } },
          findings: { ok: ['lowRate'] }, steps: { ok: ['fu12'], neutral: ['remote'] },
          truth: `Sinus node dysfunction with the patient's own rate about ${own}/min at rest and intact AV conduction. The lower rate of ${lr}/min, set for a problem that turned out not to be the heart, paced the atria almost all the time, day and night (the atrial histogram is one tall paced bar at ${lr}/min). Back to 50–60/min: the pacemaker only steps in when the own rate drops.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (m === 'VVI' || m === 'VOO') return { ok: false, why: `${f.mode} gives up the atrial pacing this patient's sinus node needs, and AV synchrony.` };
            return f.lowerRate <= 65 && f.lowerRate >= 50 ? { ok: true, why: `Lower rate now ${f.lowerRate}/min.` } : f.lowerRate < 50 ? { ok: false, why: `Lower rate ${f.lowerRate}/min: too low for a patient paced for symptomatic bradycardia.` } : { ok: false, why: `Lower rate left at ${f.lowerRate}/min: still pacing over the patient's own rhythm.` };
          },
        };
      },
    },
    {
      id: 'raThr', level: 1, name: 'Rising atrial threshold',
      make(r) {
        const months = step(r, 6, 30, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const aOut = step(r, 1.5, 2.25, 0.25), thrA = Math.round((aOut + step(r, 0.25, 0.75, 0.25)) * 100) / 100, last = step(r, 0.75, 1.25, 0.25), out = { v: outFor(r, 'V', thrV) };
        return {
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: 'Tired for the last two months, short of breath on hills.' },
          heart: { rate: step(r, 40, 48, 2), blocks: {}, esc: null },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, pav: 250, sav: 220, pvarp: 300, aOutput: { volts: aOut, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: last, V: thrV }, imp: { A: impA + step(r, -40, 0, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 150, 200, 1), sinus: [40, 96], aPaced: step(r, 0.82, 0.92, 0.01), vPaced: step(r, 0.55, 0.8, 0.01) }) } },
          findings: { ok: ['raThr'] }, steps: { ok: ['fu3'], neutral: ['cxr', 'remote', 'revise'] },
          // (with an ICD, whose patient's own sinus rate is above the lower rate: nothing to feel, found on the test; Round 75)
          inIcd: { reason: '', say: '', truth: `The atrial threshold rose from ${last.toFixed(2)} V at the last visit to ${thrA.toFixed(2)} V at 0.4 ms, above the programmed ${aOut} V: an atrial pulse would not capture. This patient's own sinus rhythm is above the lower rate most of the time, so there is nothing to feel and only the threshold test shows it. Raise the atrial output (or the pulse width) to at least twice the threshold, and recheck in 3 months; a lead that keeps rising needs revision.` },
          truth: `The atrial threshold rose from ${last.toFixed(2)} V at the last visit to ${thrA.toFixed(2)} V at 0.4 ms, above the programmed ${aOut} V: the atrial pulses no longer captured (a spike with no P wave), so the ventricles were paced without the atria's kick, and RV pacing rose. Raise the atrial output (or the pulse width) to at least twice the threshold, and recheck in 3 months; a lead that keeps rising needs revision.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (!/^(DDD|AAI-DDD|DDI|AAI)$/.test(m)) return { ok: false, why: `${f.mode} does not pace the atria.` };
            const g = margin(f, 'A'); return g >= 2 ? { ok: true, why: `Atrial output now ${g.toFixed(1)}× the threshold.` } : g >= 1 ? { ok: false, why: `Atrial output only ${g.toFixed(1)}× the threshold: it should be at least 2×.` } : { ok: false, harm: true, why: `Atrial output still below the threshold (${f.aOutput.volts} V at ${f.aOutput.pw} ms): no atrial capture.` };
          },
        };
      },
    },
    {
      id: 'aUnder', level: 1, name: 'Small P waves',
      make(r) {
        const months = step(r, 14, 72, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        // (the P wave as the device measures it on this heart, about 2.1 mV at a gain of 1: src/device.js sample())
        const p = step(r, 0.5, 1.2, 0.05), aSens = pick(r, [0.75, 1.0, 1.5, 2.0].filter((x) => x > p * 1.1 && x <= Math.max(1, 2 * p)));   // (the author, 2026-12-17: more varied)
        return {
          benign: ['nsvt-chb'],   // (the P waves are missed: no atrial episodes)
          patient: { indication: 'Complete heart block', months, reason: 'Routine check. Feels a thumping in the neck at times.' },
          heart: { rate: step(r, 66, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 48, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aSens, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA, gain: p / 2.11 }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) }, amp: { A: p, A0: step(r, 1.4, 2.2, 0.1) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [60, 110], aPaced: step(r, 0.55, 0.8, 0.01), vPaced: 0.998 }) } },
          findings: { ok: ['aUnder'] }, steps: { ok: ['fu12'], neutral: ['fu3', 'remote'] },
          pAmp: p,
          truth: `The P waves are small (about ${p.toFixed(1)} mV) and the atrial sensitivity was ${aSens} mV, so most were not sensed: the device paced the atria at the lower rate over the patient's own faster rhythm, and the ventricles followed the pacemaker, not the sinus node (AV synchrony lost, felt as a thump in the neck when atria and ventricles contract together). Set the atrial sensitivity to half the P wave or below (here ${p / 2 >= 0.3 ? '0.3' : '0.25'} mV or more sensitive).`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            if (!/^(DDD|VDD|AAI-DDD|DDI)$/.test(baseMode(f.mode))) return g;
            return f.aSens <= p / 2 + 0.01 ? { ok: true, why: `Atrial sensitivity ${f.aSens} mV: a P wave of about ${p.toFixed(1)} mV is sensed with a 2× margin.` } : f.aSens < p ? { ok: false, why: `Atrial sensitivity ${f.aSens} mV senses a ${p.toFixed(1)} mV P wave, but with less than a 2× margin.` } : { ok: false, why: `Atrial sensitivity left at ${f.aSens} mV: the ${p.toFixed(1)} mV P waves are still not sensed.` };
          },
        };
      },
    },
    {
      id: 'msOff', level: 1, name: 'Fast pacing in AF',
      make(r) {
        const months = step(r, 14, 60, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const diag = diagFor(r, { days: step(r, 170, 380, 1), sinus: [56, 112], aPaced: step(r, 0.04, 0.15, 0.01), vPaced: 0.998, af: { n: step(r, 3, 7, 1), chb: true, long: [1800, 4 * 3600], noMs: true, kind: 'af-chb-nos', track: 130 } });
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Episodes of a racing, regular heartbeat lasting up to a few hours, with breathlessness.' },
          heart: { rate: step(r, 62, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 48, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: false, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['ahre', 'msOff'] }, steps: { ok: ['anticoag'], neutral: ['fu12', 'fu3', 'remote', 'holter'] },
          truth: `Paroxysmal AF with mode switch turned off: in each episode the device tracked the fibrillating atria and paced the ventricles at the upper rate (130/min), the "racing, regular" heartbeat. The stored EGMs show AF in the atrium and VP at the upper rate. Turn mode switch on (the device then paces at the lower rate in AF, without tracking), and tell the cardiologist about the AF for anticoagulation.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const m = baseMode(f.mode);
            if ((m === 'DDD' || m === 'VDD' || m === 'AAI-DDD') && !f.modeSwitch) return { ok: false, why: 'Mode switch left off: the next AF episode is paced at the upper rate again.' };
            return { ok: true, why: m === 'DDI' ? 'DDI never tracks the atria; DDD with mode switch would also keep AV synchrony in sinus rhythm.' : 'Mode switch on: in AF the device stops tracking the atria.' };
          },
        };
      },
    },
    {
      id: 'permAF', level: 1, name: 'Permanent AF',
      make(r) {
        const months = step(r, 36, 96, 1), bat = battery(r, months), thrA = step(r, 0.5, 1.25, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const yrs = step(r, 1, 3, 1);
        return {
          patient: { indication: 'Complete heart block', months, reason: `Permanent atrial fibrillation for ${yrs} year${yrs > 1 ? 's' : ''}, on anticoagulation. Tired; breathless on stairs and walking uphill.` },
          heart: { rhythm: 'af', blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [56, 100], aPaced: 0, vPaced: 0.998, af: { n: 0, chb: true, perm: true } }) } },
          skip: ['thrA'],
          findings: { ok: ['permAF'], neutral: ['chrono', 'ahre'] }, steps: { ok: ['fu12'], neutral: ['remote', 'echo'] },
          truth: `Permanent AF in complete heart block: the device has been in mode switch all the time (AF burden 100%), pacing the ventricles at 60/min whatever the patient does, so the rate never rises with exercise (tired, breathless on stairs). The atria will not be tracked again: program a non-tracking mode with rate response (VVIR, or DDIR) so the rate rises with activity.`,
          goal: (f) => {
            const m = baseMode(f.mode), rr = /R$|R-/.test(f.mode);
            if (/^(AAI|AOO|AAI-DDD)$/.test(m)) return { ok: false, harm: true, why: `${f.mode} does not pace the ventricles reliably in AF with complete heart block.` };
            if (!rr) return { ok: false, why: `${f.mode} without rate response keeps the rate at ${f.lowerRate}/min on exertion.` };
            return /^(VVI|DDI)$/.test(m) ? { ok: true, why: `${f.mode}: no tracking of the AF, and the rate rises with activity.` } : { ok: true, why: `${f.mode} with mode switch: it works, but VVIR or DDIR is simpler when AF is permanent.` };
          },
        };
      },
    },
    {
      id: 'msRate', level: 1, name: 'Tracked atrial tachycardia',
      make(r) {
        const months = step(r, 14, 60, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const at = step(r, 145, 160, 5), days = step(r, 60, 120, 1);
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Palpitations on and off for a few weeks, a fast pulse now. No episodes were flagged on the remote check.' },
          heart: { rate: at, rhythm: 'ectopic', blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, modeSwitchRate: 170, ahrRate: 170, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days, sinus: [56, 112], aPaced: step(r, 0.03, 0.1, 0.01), vPaced: 0.998, at: { rate: at, frac: step(r, 0.15, 0.3, 0.01), upper: 130 } }) } },
          findings: { ok: ['atTrack'], neutral: ['ahre'] }, steps: { ok: ['fu3'], neutral: ['holter', 'remote', 'anticoag'] },
          atRate: at, skip: ['thrA'],
          truth: `An atrial tachycardia at about ${at}/min, below the mode switch rate (170/min): the device tracked it, pacing the ventricles at the upper rate (130/min) with pacemaker Wenckebach. The AHR detection at 170/min missed it too, so nothing was flagged. Lower the mode switch rate (and the AHR rate) below the tachycardia, about ${at - 15}/min or less, so the device stops tracking it; recheck in 3 months and tell the cardiologist.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const m = baseMode(f.mode);
            if (m === 'DDI') return { ok: true, why: 'DDI does not track the tachycardia; DDD with a lower mode switch rate also keeps AV synchrony in sinus rhythm.' };
            if (!f.modeSwitch) return { ok: false, why: 'Mode switch off: the tachycardia is tracked to the upper rate.' };
            return f.modeSwitchRate <= at - 10 ? { ok: true, why: `Mode switch rate ${f.modeSwitchRate}/min, below the tachycardia (${at}/min).` } : { ok: false, why: `Mode switch rate left at ${f.modeSwitchRate}/min: the ${at}/min tachycardia is still tracked.` };
          },
        };
      },
    },
    // ---- round 35 (the author, 2026-12-16): PMT, lead problems, polarity
    {
      id: 'pmt', level: 1, name: 'Pacemaker-mediated tachycardia',
      make(r) {
        const months = step(r, 6, 40, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const pvarp = pick(r, [200, 225]);
        return {
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: 'Sudden runs of a fast, regular heartbeat that stop on their own. Has some extra beats (ectopics).' },
          // (a premature ventricular beat every 15–25 s: conducted back to the atria about 230–260 ms later, it starts the loop)
          heart: { rate: step(r, 48, 56, 2), blocks: {}, esc: null, pvcEvery: [15000, 25000] },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, pav: 250, sav: 220, pvarp, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 150, 380, 1), sinus: [48, 100], aPaced: step(r, 0.6, 0.85, 0.01), vPaced: step(r, 0.05, 0.12, 0.01), at: { rate: 125, frac: step(r, 0.02, 0.05, 0.01), upper: 125 } }) } },
          findings: { ok: ['pmt'] }, steps: { ok: ['fu12'], neutral: ['remote', 'holter'] },
          truth: `Pacemaker-mediated tachycardia. The AV node conducts backwards: a premature ventricular beat (or a paced one) sends a P wave back up to the atria about 230–260 ms later. With the PVARP at ${pvarp} ms that retrograde P was sensed, tracked, the ventricle paced, and the cycle repeated at about 125/min (an endless-loop tachycardia: AS then VP, over and over, with the AS falling a fixed time after each VP). Lengthen the PVARP beyond the retrograde time (about 300 ms) so the retrograde P falls inside it and is ignored.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (m === 'VVI' || m === 'VOO') return { ok: false, why: `${f.mode} gives up atrial pacing and AV synchrony in a patient paced for a slow sinus node.` };
            if (m === 'DDI' || m === 'AAI') return { ok: true, why: `${f.mode} does not track the atria, so no loop; a longer PVARP in DDD keeps tracking for exercise.` };
            return f.pvarp >= 280 && f.pvarp <= 400 ? { ok: true, why: `PVARP ${f.pvarp} ms: the retrograde P (about 230–260 ms after the ventricle) falls inside it.` } : f.pvarp > 400 ? { ok: false, why: `PVARP ${f.pvarp} ms stops the loop but limits tracking (2:1 block at a low rate).` } : { ok: false, why: `PVARP left at ${f.pvarp} ms: the retrograde P is still sensed and tracked.` };
          },
        };
      },
    },
    {
      id: 'rvFx', level: 1, name: 'RV lead fracture',
      make(r) {
        const months = step(r, 30, 96, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 760, 10);
        const fx = step(r, 2400, 3800, 100);
        return {
          patient: { indication: 'Complete heart block', months, ages: [45, 68], reason: 'Dizzy spells and a near-faint last week. Started weightlifting at the gym.' },
          noDep: true,   // (its story needs an escape rhythm: a dependent patient faints from the fault itself, before anything can be done)
          heart: { rate: step(r, 64, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV, ringFx: { imp: fx, every: step(r, 3000, 4500, 100) } } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [56, 112], aPaced: step(r, 0.03, 0.12, 0.01), vPaced: 0.97 }) } },
          findings: { ok: ['fracture'] }, steps: { ok: ['revise'], neutral: ['cxr', 'fu3', 'remote'] },
          truth: `The RV lead's ring conductor is broken: the bipolar pacing impedance jumped to about ${fx} Ω (it was ${impV} Ω), bipolar pulses were lost on and off, and make-break noise on the bipolar sensing channel was oversensed, holding back pacing (pauses until the escape rhythm). Tip to can (unipolar) still works: program the RV pacing and sensing unipolar as a bridge, and refer for lead revision.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const pp = f.vPacePolarity || f.vPolarity, sp = f.vPolarity;
            if (pp === 'unipolar' && sp === 'unipolar') return { ok: true, why: 'RV pacing and sensing unipolar: they no longer use the broken ring conductor.' };
            if (pp !== 'unipolar') return { ok: false, harm: true, why: 'RV pacing left bipolar, through the broken conductor: capture is lost on and off.' };
            return { ok: false, why: 'RV sensing left bipolar: the fracture noise is still oversensed, holding back pacing.' };
          },
        };
      },
    },
    {
      id: 'myo', level: 1, name: 'Oversensing with arm use',
      make(r) {
        const months = step(r, 14, 72, 1), bat = battery(r, months), thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Dizzy when carrying shopping or hanging out washing. The RV sensing was changed to unipolar at another clinic last year.' },
          heart: { rate: step(r, 64, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, vPolarity: 'unipolar', vPacePolarity: 'bipolar', aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV, myo: { every: step(r, 6000, 9000, 500), len: step(r, 700, 1000, 100) } } },
            history: { batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [56, 116], aPaced: step(r, 0.03, 0.12, 0.01), vPaced: 0.98, vhr: { n: step(r, 4, 12, 1), kind: 'myo' } }) } },
          findings: { ok: ['myo'] }, steps: { ok: ['fu12'], neutral: ['remote', 'fu3'] },
          truth: 'Myopotential oversensing: with unipolar sensing (tip to can) the RV channel also picks up the pectoral muscle under the pacemaker. Each time the arm was used, bursts of muscle noise were sensed as R waves and held back ventricular pacing (pauses until the escape rhythm). The stored high ventricular rate episodes are this noise, not a tachycardia: their EGMs show fine, irregular high-frequency signals on the RV channel with the paced or escape QRS marching through unchanged. The lead itself is fine: program the RV sensing back to bipolar (tip to ring, which does not see the muscle).',
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            return f.vPolarity !== 'unipolar' ? { ok: true, why: 'RV sensing bipolar: the muscle noise is no longer sensed.' } : f.vSens >= 5.6 ? { ok: false, why: `RV sensing left unipolar at ${f.vSens} mV: less noise sensed, but bipolar sensing is the fix.` } : { ok: false, why: 'RV sensing left unipolar: the muscle noise is still sensed.' };
          },
        };
      },
    },
    {
      id: 'aDislodge', level: 1, name: 'Atrial lead dislodged',
      make(r) {
        const thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 500, 800, 10), bat = battery(r, 2);
        const out = { a: step(r, 2.5, 3.5, 0.25), v: step(r, 2.5, 3.5, 0.25) };
        return {
          noIncidental: true,
          patient: { indication: 'Complete heart block', months: 2, reason: 'First check, 2 months after implant. Tired since the operation; a pulsing in the neck.' },
          heart: { rate: step(r, 66, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 46, 2), v: 30 } },
          // (the atrial lead's tip now lies on the RV septum: it senses R waves and paces the ventricles)
          leads: { A: 'rvSeptum' }, pmSyn: true,
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: Math.max(0.5, thrV + step(r, 0, 0.25, 0.25)), impedance: impA - step(r, 40, 90, 10) }, ventricle: { threshold: thrV, impedance: impV } },
            history: { label: 'at implant', batt: bat.last, thr: { A: thrA, V: thrV + 0.25 }, imp: { A: impA + 60, V: impV + 80 }, amp: { A: step(r, 8, 11, 0.5), A0: step(r, 1.8, 3, 0.1) },
              diag: diagFor(r, { days: step(r, 56, 66, 1), sinus: [56, 90], aPaced: step(r, 0.85, 0.97, 0.01), vPaced: 0.2 }) } },
          findings: { ok: ['aDislodge'] }, steps: { ok: ['cxr', 'revise'], neutral: ['remote'] },
          truth: 'The atrial lead has fallen back into the right ventricle (a dislodgement in the first weeks). Its "P waves" are R waves (8–11 mV), it no longer sees the sinus P waves, and its pulses capture the ventricles, so the heart is paced from the atrial lead without any AV synchrony (a pulsing in the neck: the atria contract against closed valves). Confirm on a chest X-ray and refer for repositioning; until then program VVI, so the misplaced lead is not used.',
          goal: (f) => {
            const m = baseMode(f.mode);
            if (m === 'VVI') return { ok: true, why: `${f.mode} uses only the RV lead until the atrial lead is repositioned.` };
            return { ok: false, why: `${f.mode} still uses the dislodged atrial lead (it senses and paces the ventricles).` };
          },
        };
      },
    },
    // (the author, 2026-12-17: the wound check at the first visits after implant; the device itself is normal)
    {
      id: 'haematoma', level: 1, name: 'Pocket haematoma',
      make(r) {
        const s = plainSpec(r, { months: 1, days: [18, 26], reason: 'Seen early, 3 weeks after implant, for a swelling over the device. Takes apixaban for a previous stroke.' });
        return {
          ...s,
          wound: 'A soft, bruised swelling over the device, about the size of a plum. Not hot or red; mildly tender. The scar is closed and dry.',
          say: 'The lump came up a few days after the operation. It is sore when I lie on that side, but it is not getting bigger.',
          findings: { ok: ['haematoma'], neutral: ['normal'] }, steps: { ok: ['woundRv'], neutral: ['anticoag', 'fu3', 'remote'] },
          truth: 'A pocket haematoma: bleeding into the pocket after implant, more likely on anticoagulants. Soft, not hot, the wound closed: most settle on their own. Check the wound again in 1–2 weeks and do not needle it (that risks infecting the device). It needs the implanting team if it is tense, growing, or the wound leaks or opens. The device and leads were normal: nothing to reprogram.',
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'pocketInf', level: 1, name: 'Pocket infection',
      make(r) {
        const s = plainSpec(r, { months: 2, days: [56, 66], reason: 'First check, 2 months after implant. The wound has been sore for a week; felt feverish two nights ago.' });
        return {
          ...s,
          wound: 'Red, warm and swollen over the device and tender to touch, with a small opening at the end of the scar leaking cloudy fluid.',
          say: 'The wound has been sore and hot for about a week, and there is some fluid on the dressing in the mornings.',
          findings: { ok: ['pocketInf'], neutral: ['normal'] }, steps: { ok: ['referInf'], neutral: ['remote'] },
          truth: 'A device pocket infection. It does not clear with antibiotics alone: the whole system (generator and leads) usually has to be removed and a new one implanted later. Refer urgently to the implanting centre the same day (blood cultures before any antibiotics); do not aspirate the pocket. The device and leads still worked normally: nothing to reprogram.',
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    // ---- round 45 (the author, 2026-12-17: more scenarios)
    {
      id: 'vUnder', level: 1, name: 'Ventricular undersensing',
      make(r) {
        const months = step(r, 18, 84, 1), q = std(r, months);
        // (the R wave as the device measures it, about 12 mV at the RV apex at a gain of 1: a small one after years of scar)
        const R = step(r, 1.6, 2.4, 0.1), vSens = pick(r, [2.8, 3.5, 4.0].filter((x) => x > R * 1.15));
        return {
          noIncidental: true,
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: 'Routine check. Feels well; the remote report showed a lot of RV pacing.' },
          heart: { rate: step(r, 48, 56, 2), blocks: {}, esc: null, pvcEvery: [8000, 14000] },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, pav: 250, sav: 220, pvarp: 300, vSens, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV, gain: R / 12 } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, amp: { V: R, V0: step(r, 8, 12, 0.5) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [48, 100], aPaced: step(r, 0.7, 0.85, 0.01), vPaced: step(r, 0.88, 0.97, 0.01) }) } },
          findings: { ok: ['vUnder'], neutral: ['rvPace'] }, steps: { ok: ['fu12'], neutral: ['fu3', 'remote'] },
          truth: `The R waves are small (about ${R.toFixed(1)} mV) and the RV sensitivity was ${vSens} mV, so the patient's own conducted QRS (and the ectopic beats) were not sensed: the device paced the RV at the end of every AV delay, on top of or just after the own QRS (counted as RV pacing, though most pulses fell in the refractory ventricle; a pulse after an ectopic beat can land on its T wave). Set the RV sensitivity to half the R wave or below (here ${R / 2 >= 0.9 ? '0.9' : '0.6'} mV or more sensitive).`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (/^(VOO|DOO)$/.test(m)) return { ok: false, harm: true, why: `${f.mode} paces without sensing: pulses can fall on the T wave.` };
            if (/^(AAI|AOO)$/.test(m)) return { ok: false, why: `${f.mode} stops RV pacing but leaves no backup for AV block; the RV sensitivity is the fix.` };
            return f.vSens <= R / 2 + 0.01 ? { ok: true, why: `RV sensitivity ${f.vSens} mV: an R wave of about ${R.toFixed(1)} mV is sensed with a 2× margin.` } : f.vSens < R ? { ok: false, why: `RV sensitivity ${f.vSens} mV senses a ${R.toFixed(1)} mV R wave, but with less than a 2× margin.` } : { ok: false, why: `RV sensitivity left at ${f.vSens} mV: the ${R.toFixed(1)} mV R waves are still not sensed.` };
          },
        };
      },
    },
    {
      id: 'aFx', level: 1, name: 'Atrial lead fracture',
      make(r) {
        const months = step(r, 30, 96, 1), q = std(r, months), fx = step(r, 2400, 3800, 100), n = step(r, 8, 30, 1);
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Irregular, fluttery heartbeat for a few weeks, worse when reaching up or coughing. Remote alerts for atrial high-rate episodes.' },
          heart: { rate: step(r, 64, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA, ringFx: { imp: fx, every: step(r, 3000, 4500, 100) } }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 170, 380, 1), sinus: [56, 112], aPaced: step(r, 0.04, 0.15, 0.01), vPaced: 0.998, noiseA: { n } }) } },
          findings: { ok: ['aFracture'], neutral: ['ahre'] }, steps: { ok: ['revise'], neutral: ['cxr', 'fu3', 'remote'] },
          truth: `The atrial lead's ring conductor is broken: the bipolar atrial pacing impedance jumped to about ${fx} Ω (it was ${q.impA} Ω) and about half the bipolar atrial pulses were lost. Make-break noise on the bipolar atrial channel was sensed as a very fast atrial rate: the ${n} stored "atrial high-rate" episodes are this noise (short bursts of sharp, irregular spikes on the atrial EGM, no P waves behind them), not AF. Some noise was tracked to the ventricles and some switched modes (the irregular heartbeat, with AV synchrony lost during each false mode switch). Tip to can (unipolar) still works: program atrial pacing and sensing unipolar as a bridge, and refer for lead revision. No anticoagulation for these episodes. Turning mode switch off is not the answer: the noise would then be tracked to the upper rate.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const pp = f.aPacePolarity || f.aPolarity, sp = f.aPolarity;
            const ms = baseMode(f.mode) === 'DDD' && f.modeSwitch === false;
            if (ms && sp !== 'unipolar') return { ok: false, harm: true, why: 'Mode switch turned off with the atrial sensing still bipolar: the fracture noise is now tracked to the upper rate.' };
            if (pp === 'unipolar' && sp === 'unipolar') return ms ? { ok: false, why: 'Atrial pacing and sensing unipolar (right), but mode switch was turned off: real AF would now be tracked.' } : { ok: true, why: 'Atrial pacing and sensing unipolar: they no longer use the broken ring conductor, so no more false mode switches.' };
            if (pp !== 'unipolar') return { ok: false, why: 'Atrial pacing left bipolar, through the broken conductor: atrial capture is lost on and off.' };
            return { ok: false, why: 'Atrial sensing left bipolar: the fracture noise is still sensed (and tracked).' };
          },
        };
      },
    },
    {
      id: 'perf', level: 1, name: 'RV lead through the septum',
      make(r) {
        const q = std(r, 2), thrV = step(r, 0.75, 1.5, 0.25), impV = step(r, 480, 700, 10);
        return {
          noIncidental: true,
          patient: { indication: 'Complete heart block', months: 2, reason: 'First check, 6 weeks after implant. Last week, ten minutes of blurred vision in one eye, now gone.' },
          heart: { rate: step(r, 64, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 46, 2), v: 30 } },
          // (the RV lead screwed through the interventricular septum: its tip paces the LV endocardium, Model.leadSites lvSeptum)
          leads: { V: 'lvSeptum' },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: step(r, 2.5, 3.5, 0.25), pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { label: 'at implant', batt: q.bat.last, thr: { A: q.thrA, V: step(r, 0.5, 0.75, 0.25) }, imp: { A: q.impA + 40, V: impV + step(r, 60, 140, 10) },
              diag: diagFor(r, { days: step(r, 40, 46, 1), sinus: [56, 118], aPaced: step(r, 0.02, 0.12, 0.01), vPaced: 0.998 }) } },
          findings: { ok: ['perf'] }, steps: { ok: ['echo', 'revise'], neutral: ['cxr', 'anticoag'] },
          truth: 'The RV lead has gone through the interventricular septum: its tip paces the left ventricle from inside. The clue is the paced QRS: from the RV it is negative in V1 (a left bundle branch block pattern); here it is positive in V1 (a right bundle branch block pattern), so the ventricles are activated from the left. A lead in the LV can form clots that travel to the brain (the episode of blurred vision may have been one). Confirm on an echocardiogram (and CT), start anticoagulation as the cardiologist advises, and refer for lead revision. The pacing itself works: nothing to reprogram.',
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'vDislodge', level: 1, name: 'RV lead dislodged',
      make(r) {
        const q = std(r, 1), impV = step(r, 480, 700, 10);
        return {
          noIncidental: true,
          patient: { indication: 'Complete heart block', months: 1, reason: 'Seen early, 3 weeks after implant: dizzy spells and tired again, as before the pacemaker.' },
          noDep: true,   // (its story needs an escape rhythm: a dependent patient faints from the fault itself, before anything can be done)
          heart: { rate: step(r, 64, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          // (the RV lead's tip has fallen back into the right atrium, near the tricuspid valve: it paces and senses the atrium)
          leads: { V: 'raLowSeptal' }, pmSyn: true, slowSens: true,
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: step(r, 2.5, 3.5, 0.25), pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: step(r, 1, 2, 0.25), impedance: impV - step(r, 100, 180, 10) } },
            history: { label: 'at implant', batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + 40, V: impV + 60 }, amp: { V: step(r, 1.6, 2.6, 0.1), V0: step(r, 9, 13, 0.5) },
              diag: diagFor(r, { days: step(r, 18, 24, 1), sinus: [56, 110], aPaced: step(r, 0.02, 0.12, 0.01), vPaced: 0.97 }) } },
          findings: { ok: ['vDislodge'] }, steps: { ok: ['cxr', 'revise'], neutral: ['remote'] },
          truth: 'The RV lead has dislodged back into the right atrium (a dislodgement in the first weeks). Its pulses capture the atrium, not the ventricles (a spike, then a P wave and no QRS), so the heart runs on its slow escape rhythm again (dizzy, tired), and the RV channel now sees P waves where it should see R waves. No setting fixes it: a raised output still captures only the atrium. Confirm on a chest X-ray and refer for urgent lead revision (the patient may need a temporary pacing wire meanwhile).',
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'swap', level: 1, name: 'Leads swapped at the header',
      make(r) {
        const q = std(r, 0), oldM = step(r, 96, 132, 1);
        return {
          noIncidental: true,
          patient: { indication: 'Complete heart block', months: 1, reason: `The generator was replaced 2 weeks ago at another hospital (battery at ERI, pacemaker implanted ${Math.round(oldM / 12)} years ago); the leads were kept. Tired and dizzy since.` },
          heart: { rate: step(r, 64, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          // (the RV lead in the atrial port and the atrial lead in the ventricular port)
          leads: { A: 'rvApex', V: 'ra' }, pmSyn: true,
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrV, impedance: q.impV }, ventricle: { threshold: q.thrA, impedance: q.impA } },
            history: { label: 'before replacement', batt: Math.round((2.6 + step(r, 0, 0.04, 0.01)) * 100) / 100, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -20, 20, 10), V: q.impV + step(r, -20, 20, 10) }, amp: { A: step(r, 9, 13, 0.5), A0: step(r, 1.8, 3, 0.1), V: step(r, 1.8, 3, 0.1), V0: step(r, 9, 13, 0.5) },
              diag: diagFor(r, { days: step(r, 12, 16, 1), sinus: [56, 110], aPaced: step(r, 0.3, 0.6, 0.01), vPaced: step(r, 0.4, 0.7, 0.01) }) } },
          findings: { ok: ['swap'] }, steps: { ok: ['reconnect'], neutral: ['cxr', 'remote'] },
          truth: 'The two leads were plugged into the wrong ports when the generator was replaced: the RV lead is in the atrial port and the atrial lead in the ventricular port. The "atrial" channel sees large R waves and its pulses capture the ventricles; the "ventricular" channel sees small P waves and its pulses capture the atria, so the timing is reversed and the ventricles are often left to the escape rhythm. The impedances and amplitudes are each the other lead\'s. Until the leads are reconnected, AAI paces the ventricles safely through the atrial port (it then acts as VVI); refer to have the pins swapped at the header.',
          goal: (f) => {
            const m = baseMode(f.mode);
            if (m === 'AAI') return { ok: true, why: `${f.mode} paces and senses through the atrial port, where the RV lead is: in effect VVI until the leads are reconnected.` };
            if (/^(VVI|VOO|VDD)$/.test(m)) return { ok: false, harm: true, why: `${f.mode} paces only through the ventricular port, where the atrial lead is: the ventricles are not paced.` };
            if (m === 'AOO') return { ok: false, why: 'AOO paces the ventricles through the atrial port but without sensing: AAI is safer.' };
            return { ok: false, why: `${f.mode} still uses both ports the wrong way round.` };
          },
        };
      },
    },
    {
      id: 'chrono', level: 1, name: 'Chronotropic incompetence',
      make(r) {
        const months = step(r, 12, 60, 1), q = std(r, months);
        return {
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: 'Fine at rest, but breathless and heavy-legged walking up a slope or climbing stairs. Gave up the daily walk.' },
          heart: { rate: step(r, 44, 52, 2), blocks: {}, esc: null },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, upperSensorRate: 120, pav: 250, sav: 220, pvarp: 300, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [44, 78], aPaced: step(r, 0.86, 0.95, 0.01), vPaced: step(r, 0.03, 0.08, 0.01) }) } },
          findings: { ok: ['chrono'] }, steps: { ok: ['fu12'], neutral: ['remote', 'holter'] },
          truth: 'Chronotropic incompetence: the sinus node does not speed up with exercise. The device paced the atria at the lower rate almost all the time (the atrial histogram is one tall paced bar at 60/min, little above it), and on the walk the rate barely rose. Without rate response the pacemaker cannot help: turn rate response on (DDDR, or AAIR-DDDR to keep the own AV conduction), so the activity sensor raises the paced rate on exertion.',
          goal: (f) => {
            const m = baseMode(f.mode), rr = /R$|R-/.test(f.mode);
            if (m === 'VVI' || m === 'VOO') return { ok: false, why: `${f.mode} gives up atrial pacing and AV synchrony in a patient paced for a slow sinus node.` };
            if (!rr) return { ok: false, why: `${f.mode} without rate response: the rate stays at ${f.lowerRate}/min on exertion.` };
            return (f.upperSensorRate || 120) >= 100 ? { ok: true, why: `${f.mode}: the paced rate now rises with activity (up to ${f.upperSensorRate || 120}/min).` } : { ok: false, why: `Rate response on, but the max sensor rate of ${f.upperSensorRate}/min barely lets the rate rise.` };
          },
        };
      },
    },
    {
      id: 'svt', level: 1, name: 'Short atrial runs',
      make(r) {
        const months = step(r, 12, 72, 1), q = std(r, months), n = step(r, 6, 24, 1);
        const diag = diagFor(r, { days: step(r, 340, 390, 1), sinus: [50, 110], aPaced: step(r, 0.5, 0.8, 0.01), vPaced: step(r, 0.03, 0.1, 0.01), svt: { n } });
        const longest = Math.round(Math.max(...diag.eps.map((e) => e.len)) / 1000);
        return {
          patient: { indication: 'Sick sinus syndrome (tachy-brady)', months, reason: 'Routine check. Brief flutters in the chest now and then, a few seconds each.' },
          heart: { rate: step(r, 48, 56, 2), blocks: {}, esc: null },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, pav: 250, sav: 220, pvarp: 300, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['svt'], neutral: ['ahre'] }, steps: { ok: ['fu12'], neutral: ['remote', 'holter'] },
          truth: `${n} short runs of atrial tachycardia since the last visit, the longest ${longest} s: the stored EGMs show a fast, regular atrial rhythm (about 180–210/min, each atrial signal followed by a conducted R wave), starting and stopping abruptly, too short to switch modes. This is the "tachy" part of tachy-brady syndrome, not AF: no AF burden, no anticoagulation for these. Tell the patient's doctor (a rate-slowing drug if they are troublesome); nothing to reprogram.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (m === 'VVI' || m === 'VOO') return { ok: false, why: `${f.mode} gives up atrial pacing and AV synchrony in a patient paced for a slow sinus node.` };
            if ((m === 'DDD' || m === 'VDD') && !f.modeSwitch) return { ok: false, why: 'Mode switch turned off: a longer run would be tracked to the upper rate.' };
            return { ok: true, why: 'Nothing needed changing.' };
          },
        };
      },
    },
    {
      id: 'ffr', level: 1, name: 'False mode switches',
      make(r) {
        const months = step(r, 12, 60, 1), q = std(r, months), pvab = pick(r, [60, 70, 80]), aSens = pick(r, [0.25, 0.3]), n = step(r, 15, 60, 1);
        return {
          patient: { indication: 'Complete heart block', months, reason: 'Breathless and tired when walking briskly, as if the pacemaker "drops out". The settings were adjusted at another clinic last year. Remote reports: many mode switches.' },
          heart: { rate: step(r, 70, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, aSens, pvab, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            // (gain 1: the P wave about 2.1 mV and the far-field R as measured on this heart, sensed at 0.25–0.3 mV after a PVAB under 120 ms)
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA, gain: 1 }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 170, 380, 1), sinus: [60, 118], aPaced: step(r, 0.03, 0.1, 0.01), vPaced: 0.998, ffr: { n } }) } },
          findings: { ok: ['ffr'], neutral: ['ahre'] }, steps: { ok: ['fu12'], neutral: ['remote', 'fu3'] },
          truth: `Far-field R-wave oversensing. The atrial lead also picks up a small signal from each paced QRS; with the post-ventricular atrial blanking (PVAB) at only ${pvab} ms and the atrial sensitivity at ${aSens} mV it is sensed (AR right after every VP). At rest that does no harm, but once the sinus rate passes about 85–90/min, each P is counted twice, the atrial rate looks like 170–210/min, and the device switches modes: it stops tracking the sinus node just when the patient exercises (breathless, "drops out"). The ${n} stored mode switch episodes are this (the EGMs show AS, VP, AR, evenly, not AF). Lengthen the PVAB to 120–150 ms (or make the atrial channel less sensitive, 0.5 mV). Turning mode switch off would hide it but leave real AF to be tracked.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            if (/^(DDD|VDD)$/.test(baseMode(f.mode)) && f.modeSwitch === false) return { ok: false, why: 'Mode switch turned off: no more false switches, but real AF would now be tracked to the upper rate. The PVAB is the fix.' };
            if (/^DDI$/.test(baseMode(f.mode))) return { ok: false, why: 'DDI never tracks the sinus node: the rate no longer rises on exertion.' };
            const fixed = (f.pvab || 150) >= 120 || f.aSens >= 0.5;
            if (!fixed) return { ok: false, why: `PVAB ${f.pvab} ms and atrial sensitivity ${f.aSens} mV: the far-field R is still sensed.` };
            if (f.aSens > 1.0) return { ok: false, why: `Atrial sensitivity ${f.aSens} mV: the far-field R is gone, but the 2.1 mV P waves have less than a 2× margin.` };
            if ((f.pvab || 150) > 200) return { ok: false, why: `PVAB ${f.pvab} ms: the far-field R is gone, but so are real atrial beats that fall in it; AF is undercounted and mode switch can fail. 120–200 ms is enough.` };
            return { ok: true, why: (f.pvab || 150) >= 120 ? `PVAB ${f.pvab} ms: the far-field R falls inside it.` : `Atrial sensitivity ${f.aSens} mV: above the far-field R, with a 2× margin for the P wave.` };
          },
        };
      },
    },
    {
      id: 'nsvt', level: 1, name: 'Non-sustained VT',
      make(r) {
        const months = step(r, 12, 84, 1), q = std(r, months), n = step(r, 2, 7, 1);
        const diag = diagFor(r, { days: step(r, 170, 390, 1), sinus: [50, 110], aPaced: step(r, 0.5, 0.8, 0.01), vPaced: step(r, 0.03, 0.1, 0.01), vhr: { n, kind: 'nsvt' } });
        const longest = Math.round(Math.max(...diag.eps.map((e) => e.len)) / 1000);
        return {
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months, reason: 'Routine check. A heart attack 4 years ago. One spell of a pounding heartbeat with light-headedness last month.' },
          heart: { rate: step(r, 48, 56, 2), blocks: {}, esc: null },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, pav: 250, sav: 220, pvarp: 300, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['nsvt'] }, steps: { ok: ['referVT'], neutral: ['echo', 'holter', 'remote', 'fu3'] },
          truth: `${n} high ventricular rate episodes, the longest ${longest} s: the stored EGMs show non-sustained ventricular tachycardia (fast, regular, broad ventricular signals at about 170–200/min, with a new shape; the atrial signals either carry on at their own rate, dissociated, or follow every ventricular beat 1:1 by retrograde conduction, a real atrial activation marked AR because it falls in the PVARP). In a patient with an old heart attack this needs the cardiologist: LV function (echocardiogram) and whether an ICD is indicated. A pacemaker cannot treat VT; nothing to reprogram.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (m === 'VVI' || m === 'VOO') return { ok: false, why: `${f.mode} gives up atrial pacing and AV synchrony in a patient paced for a slow sinus node.` };
            return { ok: true, why: 'Nothing needed changing.' };
          },
        };
      },
    },
    // ---- round 46 (the author, 2026-12-17): CRT-P. A heart-failure patient (dilated LV, Sim.setHeartFailure) with left
    // bundle branch block and their own AV conduction; DDD with short AV delays so the biventricular pulse comes first; a
    // quadripolar LV lead. leadProps.lv: threshold (V at 0.4 ms, the D1 cathode's tissue), pns (the phrenic nerve's threshold
    // at each pole, null none), poleK (a pole's own threshold factor)
    {
      id: 'crt', level: 1, name: 'CRT check',
      make(r) {
        const months = step(r, 6, 60, 1), c = crtSpec(r, months, { site: pick(r, ['lvLateral', 'lvPosterolateral', 'lvLateralBasal']) });
        return {
          ...c.spec,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: 'Routine check. Less breathless since the CRT; walks to the shops again.' },
          findings: { ok: ['normal'] }, steps: { ok: ['fu12'], neutral: ['remote', 'echo'] },
          truth: `A CRT-P working well: biventricular pacing ${c.biv}% of the time (it should stay above 98%), the LV lead capturing on ${c.vecName} with a ${c.thrL.toFixed(2)} V threshold and no phrenic stimulation at the programmed output. The paced QRS is narrower than the patient's own LBBB. Nothing needed changing.`,
          goal: (f) => goalCrt(f),
        };
      },
    },
    {
      id: 'crtPns', level: 1, name: 'Phrenic nerve stimulation',
      make(r) {
        const months = 1, c = crtSpec(r, months, { site: pick(r, ['lvLateralApical', 'lvLateral']), out: step(r, 3.5, 4, 0.25), thr: step(r, 1, 1.5, 0.25), vec: pick(r, ['D1-M2', 'D1-P4']) });
        // (the phrenic nerve over the distal poles: D1 below the programmed output, M2 just above it, M3 and P4 far)
        const p0 = step(r, 2.5, Math.min(3.25, c.out - 0.25), 0.25), pns = [p0, Math.round((c.out + step(r, 0.25, 0.75, 0.25)) * 100) / 100, null, null];
        c.spec.set.leadProps.lv.pns = pns;
        return {
          ...c.spec,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: 'Seen early, 4 weeks after a CRT-P implant: hiccups that never stop, day and night, worse lying down.' },
          findings: { ok: ['pns'] }, steps: { ok: ['fu3'], neutral: ['cxr', 'remote'] },
          truth: `Phrenic nerve stimulation: the LV lead's distal pole (D1) lies close to the left phrenic nerve, which is stimulated from ${p0.toFixed(2)} V, below the programmed ${c.out} V: the diaphragm twitches with every LV pulse (constant hiccups). Lowering the output on D1 is not enough (the margin to capture is too small). Run the LV vector test and pick a vector whose cathode is away from the nerve (M3 or P4: no phrenic stimulation, a threshold of about ${(c.thr * 1.3).toFixed(1)} V on M3–P4), at about twice its threshold. If no vector worked, the lead would need repositioning.`,
          goal: (f) => {
            const g = goalCrt(f); if (!g.ok) return g;
            const pn = pnsOf(f);
            if (pn !== null && f.lvOutput.volts >= pn) return { ok: false, why: `${String(f.lvPacePolarity).replace('-', '–')} at ${f.lvOutput.volts} V still stimulates the phrenic nerve (from ${pn.toFixed(2)} V).` };
            if (pn !== null && pn - f.lvOutput.volts < 1) return { ok: false, why: `${String(f.lvPacePolarity).replace('-', '–')} at ${f.lvOutput.volts} V: only ${(pn - f.lvOutput.volts).toFixed(2)} V below the phrenic threshold, it returns when the threshold drifts or the patient lies down.` };
            return { ok: true, why: `${String(f.lvPacePolarity).replace('-', '–')} at ${f.lvOutput.volts} V: LV capture without phrenic stimulation.` };
          },
        };
      },
    },
    {
      id: 'crtLoc', level: 1, name: 'Loss of LV capture',
      make(r) {
        const months = step(r, 4, 30, 1), c = crtSpec(r, months, { site: pick(r, ['lvPosterolateral', 'lvLateralBasal', 'lvInferior']), out: 2.5, thr: step(r, 0.75, 1.25, 0.25), vec: 'D1-M2' });
        // (the tissue under the two distal poles has scarred (or the tip moved a little): D1 and M2 need 2.5–3× more)
        const kD = step(r, 3, 3.6, 0.1), poleK = [kD, Math.round((kD - step(r, 0.2, 0.5, 0.1)) * 10) / 10, 1, 1];
        c.spec.set.leadProps.lv.poleK = poleK; c.spec.set.history.thr.L = c.thr;
        const now = c.thr * kD;
        return {
          ...c.spec,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: 'Breathless again over the last month, ankles swelling. The remote report said biventricular pacing 98%.' },
          findings: { ok: ['lvLoc'] }, steps: { ok: ['fu3'], neutral: ['cxr', 'echo', 'remote'] },
          truth: `Loss of LV capture. The LV threshold on ${c.vecName} rose from ${c.thr.toFixed(2)} V to about ${now.toFixed(2)} V (scarring at the distal poles, or a small movement of the lead), above the programmed 2.5 V: the device still counts "biventricular" pulses (98%), but only the RV is captured, so the paced QRS is the wide RV-paced one (about 190 ms, the LBBB pattern) and the resynchronisation is lost. The counter cannot tell; the 12-lead and the threshold test can. The LV vector test finds the proximal vectors (M3–P4, M3–RV, P4–RV) capturing at about ${(c.thr * 1.2).toFixed(1)}–${(c.thr * 1.5).toFixed(1)} V: program one at twice its threshold, and recheck soon (a lead that keeps rising needs repositioning).`,
          goal: (f) => {
            const g = goalCrt(f); if (!g.ok) return g;
            const m = margin(f, 'L'), v = String(f.lvPacePolarity).replace('-', '–');
            return m >= 2 ? { ok: true, why: `${v} at ${f.lvOutput.volts} V: ${m.toFixed(1)}× the LV threshold.` } : m >= 1 ? { ok: false, why: `${v} at ${f.lvOutput.volts} V: only ${m.toFixed(1)}× the LV threshold.` } : { ok: false, harm: true, why: `${v} at ${f.lvOutput.volts} V: below the LV threshold, still no LV capture.` };
          },
        };
      },
    },

    // ---- round 47 (the author, 2026-12-18): CRT with low biventricular pacing, modes, VVI pacemakers, the battery
    {
      id: 'crtAv', level: 1, name: 'Low BiV pacing: long AV delays',
      make(r) {
        const months = step(r, 8, 48, 1), c = crtSpec(r, months, {}), sav = step(r, 170, 200, 10), pav = sav + 40, biv = step(r, 15, 45, 1);
        Object.assign(c.spec.set, { sav, pav }); c.spec.set.history.diag.pct.V = biv;
        return {
          noIncidental: true,
          ...c.spec,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: 'More breathless over the last few months. The AV delays were lengthened at another clinic to cut down "unnecessary pacing".' },
          findings: { ok: ['bivLow', 'longAv'] }, steps: { ok: ['fu3'], neutral: ['remote', 'echo'] },
          truth: `Biventricular pacing only ${biv}%: the AV delays had been lengthened to ${sav}/${pav} ms (sensed/paced), as one would to avoid RV pacing in an ordinary pacemaker. In CRT it lets the patient's own conduction (the LBBB) reach the ventricles first, so most beats are sensed, not resynchronised. Shorten the AV delays (sensed about 100, paced about 130 ms) so every beat is biventricular.`,
          goal: (f) => {
            const g = goalCrt(f); if (!g.ok) return g;
            return (f.sav || 150) <= 130 && (f.pav || 180) <= 170 ? { ok: true, why: `AV delays ${f.sav}/${f.pav} ms: the biventricular pulse comes before the own conduction.` } : { ok: false, why: `AV delays ${f.sav}/${f.pav} ms: still long enough for the own (LBBB) conduction to come first on some beats.` };
          },
        };
      },
    },
    {
      id: 'crtUtr', level: 1, name: 'Low BiV pacing on exertion',
      make(r) {
        const months = step(r, 8, 48, 1), utr = pick(r, [100, 105, 110]), c = crtSpec(r, months, { rate: step(r, 80, 88, 2) }), biv = step(r, 84, 93, 1);
        c.spec.set.upperTrackRate = utr; c.spec.set.history.diag.pct.V = biv;
        return {
          ...c.spec, slowSens: false, walkSay: (set) => (set.upperTrackRate < 125 ? 'I had to stop: as soon as I walk faster I get very short of breath.' : null),
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: 'Fine at rest, but breathless as soon as walking briskly or on stairs. Has been doing more since the CRT.' },
          findings: { ok: ['bivLow', 'utrLow'] }, steps: { ok: ['fu3'], neutral: ['remote', 'echo'] },
          truth: `Biventricular pacing ${biv}%, lost on exertion: the upper tracking rate was ${utr}/min. On the walk the sinus rate rose above it, so the device could not track every P wave in time (upper-rate behaviour) and the patient's own LBBB conduction took over: no resynchronisation exactly when it is needed. Raise the upper tracking rate (about 130/min, or above the sinus rate on exertion).`,
          goal: (f) => {
            const g = goalCrt(f); if (!g.ok) return g;
            return f.upperTrackRate >= 125 ? { ok: true, why: `Upper tracking rate ${f.upperTrackRate}/min: above the sinus rate on exertion.` } : { ok: false, why: `Upper tracking rate ${f.upperTrackRate}/min: the sinus rate on the walk still goes above it.` };
          },
        };
      },
    },
    {
      id: 'crtPvc', level: 1, name: 'Low BiV pacing: PVCs',
      make(r) {
        const months = step(r, 8, 48, 1), c = crtSpec(r, months, {}), biv = step(r, 82, 91, 1);
        c.spec.heart.pvcEvery = [2200, 4500]; c.spec.set.history.diag.pct.V = biv;
        return {
          ...c.spec,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: 'Not as well as after the CRT was put in. Feels skipped beats most of the day.' },
          findings: { ok: ['bivLow', 'pvcs'] }, steps: { ok: ['referCard', 'holter'], neutral: ['echo', 'fu3', 'remote'] },
          truth: `Biventricular pacing ${biv}%: frequent premature ventricular beats (PVCs) come before the device can pace, and each one is a beat without resynchronisation. Programming cannot fix it (the settings are right); a Holter counts the PVC burden and the cardiologist treats them (medication, or ablation) to bring biventricular pacing back above 98%.`,
          goal: (f) => goalCrt(f),
        };
      },
    },
    {
      id: 'crtAf', level: 1, name: 'Low BiV pacing: AF',
      make(r) {
        const months = step(r, 8, 48, 1), c = crtSpec(r, months, {}), biv = step(r, 25, 50, 1), wk = step(r, 6, 14, 1);
        c.spec.heart = { ...c.spec.heart, rhythm: 'af' }; c.spec.set.modeSwitch = true;
        const H = c.spec.set.history; H.diag = diagFor(r, { days: step(r, 150, 300, 1), sinus: [58, 100], aPaced: 0.05, vPaced: 0.98, af: { n: 3, chb: false, kind: 'af-crt', long: [wk * 7 * 86400 - 86400, wk * 7 * 86400] } }); H.diag.pct.V = biv;
        return {
          ...c.spec, skip: ['thrA'], pmSyn: false,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block`, months, reason: `Breathless and tired again for about ${wk} weeks, an irregular pulse.` },
          findings: { ok: ['bivLow', 'ahre'] }, steps: { ok: ['referCard', 'anticoag'], neutral: ['echo', 'fu3', 'remote', 'holter'] },
          truth: `Atrial fibrillation for about ${wk} weeks, conducted fast and irregularly through the AV node: the device mode-switched, but most beats are the patient's own (LBBB) conduction, so biventricular pacing fell to ${biv}%. Leave mode switch on (tracking AF would pace at the upper rate). The cardiologist needs to know: anticoagulation, and rate or rhythm control (cardioversion, or AV node ablation) to get biventricular pacing back above 98%.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (f.crtPace === 'RV') return { ok: false, why: 'RV-only pacing gives up the resynchronisation.' };
            if ((m === 'DDD' || m === 'VDD') && f.modeSwitch === false) return { ok: false, harm: true, why: `${f.mode} with mode switch off: the AF is tracked to the upper rate.` };
            return /^(DDD|DDI|VDD|VVI)$/.test(m) ? { ok: true, why: `${f.mode}${m === 'DDD' || m === 'VDD' ? ' with mode switch' : ''}: the AF is not tracked.` } : { ok: false, why: `${f.mode} does not pace both ventricles.` };
          },
        };
      },
    },
    {
      id: 'ddiBack', level: 1, name: 'Back in sinus rhythm',
      make(r) {
        const q = std(r, 0), months = step(r, 30, 90, 1), bat = battery(r, months), yrs = step(r, 1, 2, 1);
        return {
          noIncidental: true,
          pmSyn: true,
          patient: { indication: 'Complete heart block; paroxysmal atrial fibrillation', months, reason: `Tired, a pulsing in the neck at times. Switched to DDI ${yrs === 1 ? 'a year' : 'two years'} ago at another clinic during frequent AF; in sinus rhythm since an ablation.` },
          heart: { rate: sinusRate(r, 70, 84), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 46, 2), v: 30 } },
          set: { mode: 'DDI', lowerRate: 60, upperTrackRate: 130, modeSwitch: false, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 300, 380, 1), sinus: [62, 112], aPaced: step(r, 0.02, 0.08, 0.01), vPaced: 0.998 }) } },
          findings: { ok: ['modeOld'] }, steps: { ok: ['fu12'], neutral: ['remote', 'anticoag'] },
          truth: `DDI was programmed during frequent AF so the device would not track it. The AF has gone (no atrial high-rate episodes since the last visit), but DDI still does not track the sinus P waves: in complete heart block the ventricles are paced at the lower rate, out of step with the atria (the pulsing in the neck), and the rate never rises with exercise. Program DDD with mode switch on: the sinus rhythm is tracked again, and any AF that returns is handled by the mode switch.`,
          goal: (f) => {
            const m = baseMode(f.mode);
            if (!AV_SYNC.includes(m)) return { ok: false, why: `${f.mode} still does not track the sinus P waves: no AV synchrony.` };
            return f.modeSwitch === false ? { ok: false, why: `${f.mode} with mode switch off: if the AF comes back it will be tracked to the upper rate.` } : { ok: true, why: `${f.mode} with mode switch: tracking the sinus rhythm, protected if AF returns.` };
          },
        };
      },
    },
    {
      id: 'sssMvp', level: 1, name: 'Sick sinus: AAI-DDD',
      make(r) {
        const q = std(r, 0), months = step(r, 14, 72, 1), bat = battery(r, months);
        return {
          benign: ['nsvt'],   // (the atrial strips were recorded in DDD)
          patient: { indication: pick(r, ['Sick sinus syndrome (symptomatic sinus bradycardia)', 'Sick sinus syndrome (sinus pauses with dizzy spells)']), months, reason: 'Routine yearly check. Feels well.' },
          heart: { rate: step(r, 44, 52, 2) },
          set: { mode: 'AAI-DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [44, 96], aPaced: step(r, 0.7, 0.9, 0.01), vPaced: step(r, 0.002, 0.02, 0.001) }) } },
          findings: { ok: ['normal'] }, steps: { ok: ['fu12'], neutral: ['remote'] },
          truth: 'Sick sinus syndrome with normal AV conduction, in AAI-DDD: the atria are paced at the lower rate and the patient\'s own conduction reaches the ventricles (AP–VS), so the RV is almost never paced; the device would switch to DDD if AV block appeared. Leads and battery normal. Nothing needed changing.',
          goal: (f) => { const m = baseMode(f.mode); return m === 'VVI' || m === 'VOO' ? { ok: false, why: `${f.mode} gives up atrial pacing and AV synchrony in a patient paced for a slow sinus node.` } : m === 'DDD' || m === 'DDI' ? { ok: true, why: `${f.mode} works, but paces the RV on many beats a patient with normal conduction does not need: AAI-DDD avoids it.` } : { ok: true, why: 'Nothing needed changing.' }; },
        };
      },
    },
    {
      id: 'vviAf', level: 1, name: 'VVI in permanent AF',
      make(r) {
        const months = step(r, 14, 84, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 820, 10), j = step(r, 34, 42, 2), rr = r() < 0.5;
        return {
          type: 'single', leads: { V: 'rvApex' }, pmSyn: false,
          patient: { indication: 'Permanent atrial fibrillation with slow ventricular rates (pauses, dizzy spells)', months, reason: 'Routine yearly check. Feels well; on anticoagulation.' },
          heart: { rhythm: 'af', blocks: { AVN: 'complete' }, esc: { j, v: 30 } },
          set: { mode: rr ? 'VVIR' : 'VVI', lowerRate: rr ? 60 : 70, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) },
              diag: diagFor(r, { days: step(r, 340, 390, 1), sinus: [40, 90], lower: rr ? 60 : 70, aPaced: 0, vPaced: step(r, 0.8, 0.95, 0.01) }) } },
          findings: { ok: ['normal'], neutral: ['permAF'] }, steps: { ok: ['fu12'], neutral: ['remote', 'anticoag'] },
          truth: `Permanent atrial fibrillation with a slow, mostly blocked ventricular response (escape about ${j}/min): a single chamber pacemaker in ${rr ? 'VVIR (the rate rises with activity)' : 'VVI'} is the usual choice, since the atria cannot be paced or tracked. Lead and battery normal. Nothing needed changing.`,
          goal: (f) => { const m = baseMode(f.mode); return m === 'VVI' ? { ok: true, why: 'Nothing needed changing.' } : { ok: false, why: `${f.mode}: a single RV lead needs VVI(R).` }; },
        };
      },
    },
    {
      id: 'vviPms', level: 1, name: 'VVI pacemaker syndrome',
      make(r) {
        const months = step(r, 6, 36, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 820, 10), rate = step(r, 54, 62, 2);
        return {
          noIncidental: true,
          type: 'single', leads: { V: 'rvApex' }, pmSyn: true, slowSens: false,
          patient: { indication: 'Sick sinus syndrome (sinus pauses up to 5 s with a faint)', months, reason: 'Since the pacemaker: tired, a pounding in the neck, light-headed when standing. Worse than before, apart from the faints, which stopped.' },
          heart: { rate, esc: { j: 40, v: 30 } },
          set: { mode: 'VVI', lowerRate: 70, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { label: 'at implant', batt: bat.last, thr: { V: thrV }, imp: { V: impV + 50 },
              diag: diagFor(r, { days: step(r, 150, 300, 1), sinus: [50, 96], lower: 70, aPaced: 0, vPaced: step(r, 0.88, 0.96, 0.01) }) } },
          findings: { ok: ['pms'] }, steps: { ok: ['upgrade'], neutral: ['fu3', 'remote', 'holter'] },
          truth: `Pacemaker syndrome. The sinus node works most of the time (${rate}/min) but the VVI lower rate is 70/min, so the RV is paced on nearly every beat, out of step with the atria: the atria contract against closed valves (the pounding in the neck) and the blood pressure falls. Lower the rate to about 50/min so the patient's own sinus rhythm leads and the pacemaker only steps in for the pauses, and refer for an upgrade to a dual chamber pacemaker.`,
          goal: (f) => { const m = baseMode(f.mode); if (m !== 'VVI') return { ok: false, why: `${f.mode}: a single RV lead needs VVI.` }; return f.lowerRate < 40 ? { ok: false, why: `VVI ${f.lowerRate}/min: so low that the pauses the pacemaker was implanted for come back; about 50/min lets the sinus rhythm lead.` } : f.lowerRate <= 50 ? { ok: true, why: `VVI ${f.lowerRate}/min: the own sinus rhythm leads, pacing only in the pauses.` } : { ok: false, why: `VVI ${f.lowerRate}/min: still above the sinus rate (${rate}/min) much of the time, so the pacing stays out of step with the atria.` }; },
        };
      },
    },
    {
      id: 'battYear', level: 1, name: 'Battery: about a year left',
      make(r) {
        const p = plainSpec(r, { months: step(r, 96, 120, 1), reason: 'Routine check. Feels well.', days: [170, 200] }), volts = step(r, 2.69, 2.72, 0.01);
        p.set.battery = { years: 1, volts }; p.set.history.batt = Math.round((volts + step(r, 0.04, 0.07, 0.01)) * 100) / 100; delete p.set.history.label;
        return {
          ...p, findings: { ok: ['battLow'] }, steps: { ok: ['fu6'], neutral: ['remote'] },
          truth: `The battery has about a year left (${volts.toFixed(2)} V): not yet at replacement, but too close for a yearly check. See the patient again in 6 months (and follow the remote reports), then book the replacement when it reaches ERI. Leads normal.`,
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'batt6', level: 1, name: 'Battery: about 6 months left',
      make(r) {
        const p = plainSpec(r, { months: step(r, 100, 126, 1), reason: 'Routine check. Feels well.', days: [170, 200] }), volts = step(r, 2.64, 2.67, 0.01);
        p.set.battery = { years: 0.5, volts }; p.set.history.batt = Math.round((volts + step(r, 0.05, 0.08, 0.01)) * 100) / 100; delete p.set.history.label;
        return {
          ...p, findings: { ok: ['battLow'] }, steps: { ok: ['fu3'], neutral: ['remote', 'replace'] },
          truth: `The battery has about 6 months left (${volts.toFixed(2)} V), near the replacement indicator. Recheck in 3 months (with remote monitoring in between) so the replacement is booked as soon as it reaches ERI. Leads normal.`,
          goal: (f) => goalAvBlock(f),
        };
      },
    },

    // ---- round 48 (the author, 2026-12-18)
    {
      id: 'myoBip', level: 1, name: 'Muscle noise, bipolar lead',
      make(r) {
        const q = std(r, 0), months = step(r, 14, 72, 1), bat = battery(r, months), k = Math.floor(r() * 3), bip = [3.5, 4, 4.5][k], vs = pick(r, [0.9, 1.2]), Ramp = step(r, 9, 13, 0.5);
        const need = [2.8, 3.5, 3.5][k];   // (measured: the noise is no longer sensed from this value; tools/clinic_episodes.js myob)
        return {
          patient: { indication: 'Complete heart block', months, reason: `Dizzy spells when using the arms: vacuuming, carrying bags. The RV sensitivity was set to ${vs} mV at the last visit, after a report of small R waves.` },
          heart: { rate: step(r, 64, 78, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 40, 46, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, vSens: vs, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV, gain: Ramp / 12, myo: { every: step(r, 6000, 9000, 500), len: step(r, 700, 1000, 100), bip } } },
            history: { batt: bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, amp: { V: Ramp },
              diag: diagFor(r, { days: step(r, 150, 300, 1), sinus: [56, 112], aPaced: step(r, 0.03, 0.12, 0.01), vPaced: 0.98, vhr: { n: step(r, 4, 10, 1), kind: 'myob' } }) } },
          findings: { ok: ['myo'] }, steps: { ok: ['fu3'], neutral: ['remote', 'fu12'] },
          truth: `Myopotential oversensing on a bipolar lead. Bipolar sensing picks up much less of the pectoral muscle than unipolar, but at ${vs} mV the RV channel was sensitive enough to count the muscle noise (up to about ${(bip * 0.6).toFixed(1)} mV) as R waves, holding back pacing during arm use (pauses until the escape rhythm, the dizzy spells). The R wave is ${Ramp} mV. Make the RV sensitivity less sensitive (a higher value, about ${need} mV or more) while keeping it below half the R wave, and test it with the arm exercise: the noise should no longer be sensed.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            if (f.vPolarity === 'unipolar') return { ok: false, why: 'RV sensing changed to unipolar: that picks up far more muscle noise.' };
            if (f.vSens < need) return { ok: false, why: `RV sensitivity ${f.vSens} mV: the arm exercise still brings muscle noise above it (it needs about ${need} mV).` };
            if (f.vSens > Ramp / 2) return { ok: false, why: `RV sensitivity ${f.vSens} mV: more than half the ${Ramp} mV R wave, too little margin to sense the patient's own beats.` };
            return { ok: true, why: `RV sensitivity ${f.vSens} mV: above the muscle noise, with a 2× margin to the ${Ramp} mV R wave.` };
          },
        };
      },
    },
    {
      id: 'vviNsvt', level: 1, name: 'VVI: non-sustained VT',
      make(r) {
        const months = step(r, 14, 84, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 820, 10), n = step(r, 2, 6, 1);
        const diag = diagFor(r, { days: step(r, 170, 390, 1), sinus: [40, 90], lower: 60, aPaced: 0, vPaced: step(r, 0.6, 0.9, 0.01), vhr: { n, kind: 'nsvt-vvi' } });
        const longest = Math.round(Math.max(...diag.eps.map((e) => e.len)) / 1000);
        return {
          type: 'single', leads: { V: 'rvApex' }, pmSyn: false,
          patient: { indication: 'Permanent atrial fibrillation with slow ventricular rates', months, reason: 'Routine check. A heart attack 5 years ago. Once or twice a racing heartbeat for a few seconds, a little light-headed.' },
          heart: { rhythm: 'af', blocks: { AVN: 'complete' }, esc: { j: step(r, 36, 44, 2), v: 30 } },
          set: { mode: 'VVIR', lowerRate: 60, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['nsvt'], neutral: ['permAF'] }, steps: { ok: ['referVT'], neutral: ['echo', 'holter', 'remote', 'fu3', 'anticoag'] },
          truth: `${n} high ventricular rate episodes, the longest ${longest} s: the stored EGMs show non-sustained ventricular tachycardia (fast, regular, broad RV signals at about 170–200/min, starting on their own, not after a pacing problem). The pacemaker cannot treat VT. After a heart attack, NSVT needs the cardiologist: LV function (echo) and whether an ICD is needed. The pacing itself is fine; nothing to change.`,
          goal: (f) => { const m = baseMode(f.mode); return m === 'VVI' ? { ok: true, why: 'Nothing needed changing.' } : { ok: false, why: `${f.mode}: a single RV lead needs VVI(R).` }; },
        };
      },
    },
    // ---------------- ICD: inappropriate shocks (claude/pacemaker round 61, the author: batch 2) ----------------
    // A single chamber ICD that treated something that was not ventricular tachycardia. The learner reads the stored
    // episodes and their EGMs, finds why the device was fooled, and programs the fix; the episodes themselves were
    // recorded from the real device (tools/clinic_icd.js).
    // (icdSet: an ICD's programming for a case: the nominal settings with the case's mistake in them)
    {
      id: 'icdAf', level: 1, tachy: true, name: 'ICD: shocked for atrial fibrillation',
      make(r) {
        const months = step(r, 12, 60, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 800, 10), n = step(r, 1, 3, 1);
        const diag = diagFor(r, { days: step(r, 60, 200, 1), sinus: [55, 130], lower: 40, aPaced: 0, vPaced: step(r, 0.01, 0.05, 0.01), icdEps: { kind: 'af-shock', n, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Dilated cardiomyopathy, ejection fraction 28%: ICD for primary prevention', months, reason: `A shock out of hospital${n > 1 ? ', and others before it' : ''}. Awake each time, with a racing, irregular heartbeat beforehand. Frightened of the next one.` },
          heart: { rhythm: 'af', esc: { j: 40, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            icd: { disc: { onset: { on: false, v: 75 }, stab: { on: false, v: 40 }, av: { on: true }, morph: { on: false, v: 70 }, timeout: { on: false, v: 3 } } },
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['inapp', 'discOff', 'afFast'], neutral: ['normal'] }, steps: { ok: ['rateMeds'], neutral: ['referCard', 'fu3', 'remote', 'reassure', 'anticoag'] },
          truth: `${n} episode${n > 1 ? 's, each' : ''} in the VT zones, treated with ATP and then shocks: the stored EGMs show an irregular, fast ventricular rhythm whose beats look exactly like the patient's own (the same RV signal), and it goes on, irregular, after every therapy — atrial fibrillation conducting fast, not ventricular tachycardia. The SVT discriminators were all turned off, so the device judged on rate alone. The leads and the shock coil are normal. The fix is to turn the discriminators back on (morphology above all) and to treat the AF itself: rate control, and anticoagulation with the cardiologist.`,
          goal: (f) => {
            const d = (f.icd && f.icd.disc) || {};
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy off leaves this patient without protection from the ventricular tachycardia the ICD was implanted for.' };
            const mo = d.morph && d.morph.on, sb = d.stab && d.stab.on;   // (the play-through, 2026-12-19: stability is the classic AF discriminator too)
            if (!mo && !sb) return { ok: false, why: 'Morphology and stability discrimination are still off: the next fast AF will be treated in the same way.' };
            return { ok: true, why: mo && sb ? 'Morphology and stability on: fast AF (irregular, beats like the patient\'s own) is no longer treated.' : mo ? 'Morphology discrimination on: a fast rhythm whose beats look like the patient\'s own is no longer treated.' : 'Stability on: the irregular ventricular rate of AF is no longer treated (morphology would add a second check).' };
          },
        };
      },
    },
    {
      id: 'icdSinus', level: 1, tachy: true, name: 'ICD: shocked for sinus tachycardia',
      make(r) {
        const months = step(r, 10, 48, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 800, 10), n = step(r, 1, 2, 1);
        const base = step(r, 0, 2, 1), zone1 = [140, 145, 140][base % 3];
        const diag = diagFor(r, { days: step(r, 60, 240, 1), sinus: [58, 150], lower: 40, aPaced: 0, vPaced: 0.01, icdEps: { kind: 'st-shock', n, base } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Hypertrophic cardiomyopathy with a family history of sudden death: ICD for primary prevention', months, ages: [32, 60], reason: 'Shocked while running up the stairs, fully awake. Has stopped exercising since.' },
          heart: { rate: step(r, 70, 84, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            icd: { zones: [{ from: zone1 }, {}, {}], disc: { onset: { on: false, v: 75 }, stab: { on: false, v: 40 }, av: { on: true }, morph: { on: false, v: 70 }, timeout: { on: false, v: 3 } } },
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['inapp', 'vtSlow', 'sinusTachy'], neutral: ['discOff', 'normal'] }, steps: { ok: ['reassure'], neutral: ['fu3', 'remote', 'referCard', 'holter'] },
          truth: `The slowest VT zone was set at ${zone1}/min, inside the rates this patient reaches walking upstairs. The stored EGMs show a regular rhythm with a P wave before every beat in lead II and beats shaped exactly like the patient's own, which carries straight on after the ATP and the shocks and then slows down gradually: sinus tachycardia, treated with ATP and then shocks. The rate histogram shows the same rates reached often. The leads are normal. The fix is to move the first VT zone above the patient's own fast rates (about 170–180/min) and to turn the discriminators on.`,
          goal: (f) => {
            const z = (f.icd && f.icd.zones) || [], z1 = z[0] && z[0].from;
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy off leaves this patient unprotected.' };
            const d = (f.icd && f.icd.disc) || {}, dsc = [d.onset && d.onset.on && 'onset', d.morph && d.morph.on && 'morphology'].filter(Boolean);
            if ((!z1 || z1 < 170) && dsc.length) return { ok: true, why: `${dsc.join(' and ')} discrimination on: the gradual, own-shaped sinus tachycardia is now withheld. Raising the first VT zone above 170/min would keep it out of the zone altogether.` };
            if (!z1 || z1 < 170) return { ok: false, why: `The first VT zone is still ${z1 || zone1}/min: the patient's own sinus tachycardia reaches that on exertion and will be treated again.` };
            return { ok: true, why: `The first VT zone at ${z1}/min is above the patient's own fast rates.` };
          },
        };
      },
    },
    {
      id: 'icdFx', level: 1, tachy: true, name: 'ICD: shocked by lead noise',
      make(r) {
        const months = step(r, 24, 72, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), n = step(r, 2, 4, 1);
        const impV = step(r, 1800, 3200, 50), last = step(r, 520, 700, 10);   // a fractured conductor: the pacing impedance has jumped
        const diag = diagFor(r, { days: step(r, 30, 120, 1), sinus: [55, 105], lower: 40, aPaced: 0, vPaced: 0.02, icdEps: { kind: 'fx-shock', n, base: step(r, 0, 2, 1), must: [1] } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Ventricular fibrillation arrest, ICD for secondary prevention', months, reason: 'Shocks in one evening, sitting still and feeling well, with a whining noise from the device in between. Terrified.' },
          heart: { rate: step(r, 64, 80, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV, ringFx: { imp: impV, every: step(r, 24000, 40000, 1000), len: step(r, 800, 1200, 100) } } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: last }, diag } },
          findings: { ok: ['inapp', 'fracture'], neutral: [] }, steps: { ok: ['referIcd'], neutral: ['cxr', 'remote', 'reassure'] },
          truth: `${n} episodes in the VF zone, some shocked and some where the charge was aborted, all with the patient at rest. The stored EGMs show bursts of spiky, make-break noise on the RV channel with intervals far shorter than any heart can beat (under 150 ms), and the patient's own beats still marching through underneath: the lead is sensing its own fracture, not a rhythm. The pacing impedance has risen from ${last} Ω to about ${impV} Ω, which confirms it. Nothing is wrong with the heart. The lead must be replaced; until then, turning tachy therapy off stops more shocks (the patient should not be left alone and unmonitored).`,
          goal: (f) => {
            if (!f.icd || !txOff(f)) return { ok: false, why: 'Therapy is still on in at least one zone: the broken lead will shock the patient again before it is replaced.' };
            return { ok: true, why: `Every zone ${f.icd.tachy === 'monitor' || f.icd.zones.some((z) => z.mode === 'monitor') ? 'set to monitor only or off' : 'off'} until the lead is replaced: no more shocks from the noise.` };
          },
        };
      },
    },
    {
      id: 'icdMyo', level: 1, tachy: true, name: 'ICD: shocked by muscle noise',
      make(r) {
        const months = step(r, 8, 40, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 760, 10), n = step(r, 1, 2, 1);
        const diag = diagFor(r, { days: step(r, 40, 180, 1), sinus: [55, 110], lower: 40, aPaced: 0, vPaced: 0.02, icdEps: { kind: 'myo-shock', n, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Ischaemic cardiomyopathy, ejection fraction 25%: ICD for primary prevention', months, ages: [44, 64], reason: 'A shock while lifting boxes at work, wide awake. It happened once before while doing press-ups.' },
          heart: { rate: step(r, 62, 78, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, vPolarity: 'unipolar', battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV, myo: { mv: step(r, 6, 8, 1), every: step(r, 30000, 45000, 1000), len: step(r, 4500, 5500, 500) } } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['inapp', 'myo'], neutral: ['normal'] }, steps: { ok: ['reassure'], neutral: ['fu3', 'remote', 'referCard'] },
          truth: `${n} episode${n > 1 ? 's' : ''} in the VF zone with a shock, ${n > 1 ? 'both ' : ''}while the patient was using the arms. The stored EGMs show continuous low, ragged noise on the RV channel, with the patient's own beats visible through it — pectoral myopotentials, picked up because RV sensing is programmed unipolar (the lead itself is normal: impedance ${impV} Ω, threshold ${thrV.toFixed(2)} V). Asking the patient to press the palms together reproduces it on the live EGM. The fix is bipolar RV sensing, then provoke again to confirm the noise is gone.`,
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy off leaves a patient who needs the ICD unprotected: the noise, not the device, was the problem.' };
            return String(f.vPolarity).toLowerCase() === 'bipolar'
              ? { ok: true, why: 'RV sensing bipolar: the pectoral muscle is no longer in the sensing circuit.' }
              : { ok: false, why: 'RV sensing is still unipolar: the next time the patient uses the arms, the noise will be counted as VF again.' };
          },
        };
      },
    },
    // ---------------- ICD: sensing problems (claude/pacemaker round 68, the author 2026-12-19) ----------------
    {
      id: 'icdTwos', level: 1, tachy: true, name: 'ICD: shocked for T-wave oversensing',
      make(r) {
        const months = step(r, 30, 96, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 760, 10);
        // (the R wave as the device measures it: about 12 mV at a gain of 1, here 1.1–1.2 mV; the T wave grows on exertion from
        // 100/min and is counted at the nominal 0.3 mV RV sensitivity, not at 0.6: src/device.js tWave, tools/clinic_icd.js tw-shock)
        const gain = step(r, 0.09, 0.1, 0.005), R = Math.round(gain * 12 * 10) / 10;
        const diag = diagFor(r, { days: step(r, 30, 150, 1), sinus: [55, 136], lower: 40, aPaced: 0, vPaced: 0.01, icdEps: { kind: 'tw-shock', n: 1, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Hypertrophic cardiomyopathy: ICD after a cardiac arrest', months, ages: [38, 68], reason: 'A shock on the exercise bike at cardiac rehabilitation, wide awake and feeling well just before it.' },
          heart: { rate: step(r, 60, 74, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vSens: 0.3, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV, gain, twave: { mv: step(r, 4.5, 4.7, 0.1), w: 12, from: 100 } } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, amp: { V: R, V0: step(r, 9, 12, 0.5) }, diag } },
          findings: { ok: ['inapp', 'twos'], neutral: ['smallR', 'vOver', 'sinusTachy'] }, steps: { ok: ['fu3'], neutral: ['revise', 'remote', 'reassure', 'referCard'] },
          truth: `One episode in the VF zone with a shock, on the exercise bike (sinus about 130/min). The stored EGM shows two sensed events for every heartbeat: the R wave, now small (about ${R} mV), and some 200 ms later a tall, sharp T wave, both marked as sensed, so the device counted about 260/min and treated in the VF zone. Lead II shows sinus tachycardia throughout, unchanged by the shock: T-wave oversensing, an inappropriate shock. At the nominal RV sensitivity of 0.3 mV the auto-adjusting threshold has fallen low enough by the time of the T wave to sense it; the small R wave makes this likelier. The fix is a less sensitive RV setting of 0.6 mV: the T wave (about 0.5 mV) is no longer sensed and the R wave still is, with a margin. Not 0.9 mV or more: with an R wave this small, VF could then be missed. Recheck in 3 months; if the R wave falls further, a new lead.`,
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy off leaves a patient who has had a cardiac arrest unprotected: the sensing, not the ICD, was the problem.' };
            const z = (f.icd && f.icd.zones) || [], vf = z.find((x) => x && x.id === 'VF');
            if (vf && (vf.mode === 'off' || vf.from > 250)) return { ok: false, harm: true, why: 'The VF zone was turned off or raised: fast VF would go untreated.' };
            const v = +f.vSens;
            if (v < 0.6) return { ok: false, why: `RV sensitivity ${v} mV: the T wave (about 0.5 mV) is still sensed, and the next hard exercise will be counted double again.` };
            if (v >= 0.9) return { ok: false, harm: true, why: `RV sensitivity ${v} mV against an R wave of about ${R} mV: too little margin, and VF, with its smaller signals, may be missed.` };
            return { ok: true, why: `RV sensitivity ${v} mV: the T wave is no longer sensed and the ${R} mV R wave still is.` };
          },
        };
      },
    },
    {
      id: 'icdFfrVt', level: 1, tachy: true, name: 'Dual chamber ICD: VT treated late (far-field R)',
      make(r) {
        const months = step(r, 12, 60, 1), q = std(r, months), n = step(r, 2, 3, 1), aSens = 0.25;
        const diag = diagFor(r, { days: step(r, 40, 160, 1), sinus: [55, 134], lower: 40, aPaced: step(r, 0.02, 0.08, 0.01), vPaced: step(r, 0.01, 0.03, 0.01), icdEps: { kind: 'dvt-ffr', n, base: step(r, 0, 2, 1), must: [2] } });
        return {
          type: 'icdDual', leads: { A: 'ra', V: 'rvApex' }, noIncidental: true,
          patient: { indication: 'Ischaemic cardiomyopathy, ejection fraction 30%: ICD after sustained VT', months, reason: 'Long spells of a fast, pounding heartbeat on the stairs, close to fainting, with no shock; one stopped by itself after half a minute. At the last visit the settings were changed for missed P waves.' },
          heart: { rate: sinusRate(r, 62, 78), esc: { j: 42, v: 30 } },
          set: { mode: 'DDD', lowerRate: 40, upperTrackRate: 130, aSens, pvab: 20, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            // (the atrial gain stays 1: the P wave about 2.1 mV and the far-field R about 0.4 mV, as recorded)
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA, gain: 1 }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, amp: { A: 2.1 }, diag } },
          findings: { ok: ['ffrVt'], neutral: ['vtDiss', 'ffr'] }, steps: { ok: ['fu3'], neutral: ['remote', 'referCard', 'referVT'] },
          truth: `${n} episodes of ventricular tachycardia at about 170–180/min, started on exertion (sinus about 130/min). Each was first classed as SVT and therapy was withheld: then treated late, or not at all when the VT stopped by itself. The atrial channel counted the far-field R wave after every ventricular beat (an atrial mark some 20–50 ms after each one), because the atrial sensitivity is ${aSens} mV and the post-ventricular atrial blanking only 20 ms. The atrial count, the VT rate plus the sinus rate, came out faster than the ventricular one, and A>V said "supraventricular". The same marks follow every beat on the live EGM. The fix is the PVAB back to its nominal 150 ms (at least 60 ms), or the atrial sensitivity to 0.75–1.0 mV (the P wave, about 2 mV, still sensed with a margin). A>V stays on: it is what should have called these VT.`,
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy turned off in a patient with sustained VT.' };
            const d = (f.icd && f.icd.disc) || {};
            if (d.av && d.av.on === false) return { ok: false, why: 'A>V turned off: the atrial channel still counts the far-field R waves, and the one discriminator that tells VT from SVT with an atrial lead is gone.' };
            const pv = +f.pvab, as = +f.aSens;
            if (as > 1.0) return { ok: false, why: `Atrial sensitivity ${as} mV: the P waves (about 2 mV) are no longer sensed with a safe margin.` };
            if (pv > 150) return { ok: false, why: `PVAB ${pv} ms: the far-field R wave is gone, but so are true atrial beats that fall in it; in AF or flutter the atrial rate is undercounted and A>V can call SVT VT. 60–150 ms is enough.` };
            if (pv >= 60) return { ok: true, why: `PVAB ${pv} ms: the far-field R wave falls inside the atrial blanking and is no longer counted.` };
            if (as >= 0.75) return { ok: true, why: `Atrial sensitivity ${as} mV: the far-field R wave (about 0.4–0.5 mV) is no longer sensed, the P wave still is.` };
            return { ok: false, why: `PVAB ${pv} ms and atrial sensitivity ${as} mV: the far-field R wave is still counted after every ventricular beat${as >= 0.5 ? ' (in VT it reaches about 0.5 mV)' : ''}.` };
          },
        };
      },
    },
    // ---------------- ICD: appropriate therapy (claude/pacemaker round 62, the author: batch 1) ----------------
    // The device did its job. The learner must read the episodes, see that the therapy was right, and leave the
    // programming alone (the commonest mistake is to change something because a shock happened).
    {
      id: 'icdVt', level: 1, tachy: true, name: 'ICD: VT ended by ATP',
      make(r) {
        const months = step(r, 12, 60, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 800, 10), n = step(r, 1, 3, 1);
        const diag = diagFor(r, { days: step(r, 150, 380, 1), sinus: [55, 110], lower: 40, aPaced: 0, vPaced: step(r, 0.01, 0.04, 0.01), icdEps: { kind: 'vt-atp', n, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Old anterior myocardial infarction, ejection fraction 30%: ICD for primary prevention', months, reason: `Routine check. ${n > 1 ? 'A few moments' : 'One moment'} of a fast heartbeat that stopped by itself; no shock felt.` },
          heart: { rate: step(r, 62, 78, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['rxOk', 'normal'], neutral: [] }, steps: { ok: ['fu12'], neutral: ['remote', 'echo', 'referCard', 'reassure'] },
          truth: `${n} episode${n > 1 ? 's' : ''} of monomorphic ventricular tachycardia at about 165–175/min, each detected in the VT-1 zone and ended by the first burst of ATP: no shock, and the patient felt only a few seconds of palpitation. The EGMs show a regular, broad ventricular rhythm quite unlike the patient's own beats. The leads, the shock impedance and the battery are all normal. This is the device working as intended: nothing to reprogram. Mention the VT to the cardiologist (medication, ischaemia) but do not change the zones because therapy was given.`,
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy turned off in a patient whose VT the device has been treating successfully.' };
            const z = (f.icd && f.icd.zones) || [], z1 = z[0] && z[0].from;
            if (z1 && z1 > 165) return { ok: false, why: `The first VT zone was raised to ${z1}/min: the VT at about 165–175/min could go undetected.` };
            const atp = z[0] && z[0].rx && z[0].rx.some((x) => x.t === 'atp');
            if (atp === false) return { ok: false, why: 'ATP was removed from the VT-1 zone although it ended every episode painlessly.' };
            return { ok: true, why: 'Nothing needed changing: ATP is ending the VT without a shock.' };
          },
        };
      },
    },
    {
      id: 'icdVf', level: 1, tachy: true, name: 'ICD: VF shocked',
      make(r) {
        const months = step(r, 10, 54, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 800, 10);
        const diag = diagFor(r, { days: step(r, 20, 90, 1), sinus: [55, 108], lower: 40, aPaced: 0, vPaced: 0.02, icdEps: { kind: 'vf-shock', n: 1, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Ischaemic cardiomyopathy, ejection fraction 24%: ICD for primary prevention', months, reason: 'Collapsed at home and came round within seconds; the family saw the shock. Brought in the same day.' },
          heart: { rate: step(r, 66, 84, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['rxOk', 'normal'], neutral: [] }, steps: { ok: ['referCard'], neutral: ['remote', 'echo', 'fu3', 'reassure'] },
          truth: 'One episode of ventricular fibrillation: chaotic ventricular signals with no organised beats, detected in the VF zone and ended by a single 40 J shock after a normal charge of about 7.5 seconds. The collapse and the recovery fit exactly. The lead, the shock impedance and the battery are normal, and the capacitors charged in the expected time. The device saved the patient: nothing to reprogram. What this patient needs now is the cardiologist, for the cause (ischaemia, electrolytes, medication) and for driving advice.',
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy turned off in a patient the device has just resuscitated.' };
            const z = (f.icd && f.icd.zones) || [], vf = z[2] && z[2].from;
            if (vf && vf > 230) return { ok: false, why: `The VF zone was raised to ${vf}/min: slower fibrillation would be missed.` };
            return { ok: true, why: 'Nothing needed changing: the VF was detected and shocked exactly as programmed.' };
          },
        };
      },
    },
    {
      id: 'icdAtp', level: 1, tachy: true, name: 'ICD: ATP failed, the shock worked',
      make(r) {
        const months = step(r, 14, 66, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 800, 10);
        const diag = diagFor(r, { days: step(r, 30, 150, 1), sinus: [55, 110], lower: 40, aPaced: 0, vPaced: 0.02, icdEps: { kind: 'vt-shock', n: 1, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Old inferior myocardial infarction with a scar-related VT: ICD for secondary prevention', months, reason: 'A racing heart for about a minute, then a shock like a kick in the chest. Awake throughout.' },
          heart: { rate: step(r, 62, 80, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['rxOk', 'atpFail'], neutral: ['normal'] }, steps: { ok: ['referCard'], neutral: ['remote', 'echo', 'fu3', 'reassure'] },
          truth: 'One episode of monomorphic ventricular tachycardia, correctly detected: every ATP sequence was delivered and the VT carried on through all of them (the EGMs show the same tachycardia before and after each burst), and the shock ended it. The therapy was right and in the right order; the patient felt the shock because ATP failed, not because anything was misprogrammed. The leads and the shock impedance are normal. Reprogramming more ATP sequences only delays the shock in a VT that has already proved resistant; the useful next step is the cardiologist (antiarrhythmic medication or VT ablation).',
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy off in a patient with a VT that needed a shock to stop.' };
            const z = (f.icd && f.icd.zones) || [], z1 = z[0] && z[0].from;
            if (z1 && z1 > 165) return { ok: false, why: `The first VT zone was raised to ${z1}/min: this patient's VT (about 170–180/min) could go undetected.` };
            return { ok: true, why: 'Nothing needed reprogramming: ATP was tried first and the shock ended a VT it could not break.' };
          },
        };
      },
    },
    {
      id: 'icdMon', level: 1, tachy: true, name: 'ICD: VT in a monitor-only zone',
      make(r) {
        const months = step(r, 16, 70, 1), bat = battery(r, months), thrV = step(r, 0.5, 1, 0.25), outV = outFor(r, 'V', thrV), impV = step(r, 480, 800, 10), n = step(r, 2, 4, 1);
        const diag = diagFor(r, { days: step(r, 120, 380, 1), sinus: [55, 112], lower: 40, aPaced: 0, vPaced: 0.02, icdEps: { kind: 'vt-mon', n, base: step(r, 0, 2, 1) } });
        return {
          type: 'icd', leads: { V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Dilated cardiomyopathy, ejection fraction 30%: ICD for primary prevention', months, reason: `Routine check. ${n} spells of a fast, steady heartbeat lasting under a minute, each with light-headedness; no shock.` },
          heart: { rate: step(r, 60, 76, 2), esc: { j: 42, v: 30 } },
          set: { mode: 'VVI', lowerRate: 40, vOutput: { volts: outV, pw: 0.4 }, battery: bat.set,
            icd: { zones: [{ from: 140, mode: 'monitor' }, {}, {}] },
            leadProps: { ventricle: { threshold: thrV, impedance: impV } },
            history: { batt: bat.last, thr: { V: thrV }, imp: { V: impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['vtMon'], neutral: ['normal'] }, steps: { ok: ['referCard'], neutral: ['remote', 'echo', 'fu3', 'holter'] },
          truth: `${n} episodes of monomorphic ventricular tachycardia at about 145–155/min, each stored but untreated: the VT-1 zone is programmed to monitor only, so the device watched and recorded them. They stopped by themselves, which is why the patient felt light-headed and nothing more. Monitoring a slow VT zone is a reasonable choice when the episodes are short and well tolerated, but these are symptomatic and recurring: turn therapy on in that zone with ATP first (painless, and it ends most slow VT), and tell the cardiologist. The leads, the shock impedance and the battery are normal.`,
          goal: (f) => {
            const z = (f.icd && f.icd.zones) || [], z1 = z[0];
            if (vfOff(f)) return { ok: false, harm: true, why: 'Tachy therapy off: the device would no longer treat even ventricular fibrillation.' };
            if (!z1 || z1.mode !== 'on') return { ok: false, why: 'The VT-1 zone is still monitor only: the patient keeps having symptomatic VT the device watches and does not treat.' };
            const atp = z1.rx && z1.rx.some((x) => x.t === 'atp');
            return atp ? { ok: true, why: 'VT-1 therapy on with ATP first: a slow, well tolerated VT is ended without a shock.' } : { ok: false, why: 'VT-1 therapy is on but with no ATP: a slow VT that ATP would end painlessly is shocked instead.' };
          },
        };
      },
    },
    // ---------------- Dual chamber ICD and CRT-D (claude/pacemaker round 62, the author: batch 3) ----------------
    // With an atrial lead the device can answer the question a single chamber ICD can only guess at: are the ventricles
    // going faster than the atria? Two cases where it judged right, and two where the VT zones were programmed above the
    // patient's own VT, so nothing was detected and nothing treated.
    {
      id: 'icdDualVt', level: 1, tachy: true, name: 'Dual chamber ICD: VT ended by ATP',
      make(r) {
        const months = step(r, 12, 60, 1), q = std(r, months), n = step(r, 1, 3, 1);
        const diag = diagFor(r, { days: step(r, 120, 360, 1), sinus: [55, 112], lower: 40, aPaced: step(r, 0.02, 0.12, 0.01), vPaced: step(r, 0.01, 0.04, 0.01), icdEps: { kind: 'dvt-atp', n, base: step(r, 0, 2, 1) } });
        return {
          type: 'icdDual', leads: { A: 'ra', V: 'rvApex' }, noIncidental: true,
          patient: { indication: 'Old anterior myocardial infarction, ejection fraction 29%: ICD for primary prevention', months, reason: `Routine check. ${n > 1 ? 'A few spells' : 'One spell'} of a fast, steady heartbeat lasting under a minute; no shock felt.` },
          heart: { rate: sinusRate(r, 60, 78), esc: { j: 42, v: 30 } },
          set: { mode: 'DDD', lowerRate: 40, upperTrackRate: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['rxOk', 'vtDiss'], neutral: ['normal'] }, steps: { ok: ['fu12'], neutral: ['remote', 'echo', 'referCard', 'reassure'] },
          truth: `${n} episode${n > 1 ? 's' : ''} of monomorphic ventricular tachycardia at about 170–180/min, each detected in the VT-1 zone and ended by the first burst of ATP. The dual chamber EGMs settle it: the ventricular channel is faster than the atrial one and the two march independently (more V than A, no fixed relation) — ventricular tachycardia, not a fast supraventricular rhythm. The atrial lead, the RV lead, the shock impedance and the battery are all normal. The device did exactly what it was implanted for: change nothing. Tell the cardiologist about the VT (medication, ischaemia, ablation), but do not raise the zones because the patient had an episode.`,
          goal: (f) => {
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy turned off in a patient whose VT the device has been ending painlessly.' };
            const z = (f.icd && f.icd.zones) || [], z1 = z[0] && z[0].from;
            if (z1 && z1 > 165) return { ok: false, why: `The first VT zone was raised to ${z1}/min: this patient's VT at about 170–180/min could go undetected.` };
            const d = (f.icd && f.icd.disc) || {};
            if (d.av && d.av.on === false) return { ok: false, why: 'The A>V discriminator was turned off: the one measurement that proved this was ventricular.' };
            const atp = z[0] && z[0].rx && z[0].rx.some((x) => x.t === 'atp');
            if (atp === false) return { ok: false, why: 'ATP was removed from the VT-1 zone although it ended every episode without a shock.' };
            return { ok: true, why: 'Nothing needed changing: ATP is ending the VT without a shock.' };
          },
        };
      },
    },
    {
      id: 'icdDualAf', level: 1, tachy: true, name: 'Dual chamber ICD: fast AF, no shock',
      make(r) {
        const months = step(r, 10, 54, 1), q = std(r, months), n = step(r, 1, 3, 1);
        const diag = diagFor(r, { days: step(r, 60, 220, 1), sinus: [55, 120], lower: 40, aPaced: 0.02, vPaced: step(r, 0.01, 0.04, 0.01), icdEps: { kind: 'daf-ok', n, base: step(r, 0, 2, 1) },
          af: { n: step(r, 8, 15, 1), chb: false, long: [2 * 86400, 6 * 86400] } });   // (the author, 2026-12-19: the AF on and off for weeks, as AHR and mode switch episodes and a burden)
        return {
          type: 'icdDual', leads: { A: 'ra', V: 'rvApex' }, skip: ['thrA'], noIncidental: true,
          patient: { indication: 'Dilated cardiomyopathy, ejection fraction 27%: ICD for primary prevention', months, reason: `A racing, irregular heartbeat on and off for weeks, sometimes for an hour. No shock${n > 1 ? ', which the patient finds hard to believe' : ''}.` },
          heart: { rhythm: 'af', esc: { j: 40, v: 30 } },
          set: { mode: 'DDD', lowerRate: 40, upperTrackRate: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['rxHeld', 'afFast'], neutral: ['normal', 'ahre'] }, steps: { ok: ['rateMeds'], neutral: ['anticoag', 'referCard', 'fu3', 'remote', 'reassure'] },
          truth: `${n} episode${n > 1 ? 's' : ''} reached the VT zones and ${n > 1 ? 'were' : 'was'} correctly left untreated. The EGMs show an irregular ventricular rhythm whose beats look exactly like the patient's own, and an atrial channel faster still and disorganised: atrial fibrillation conducting fast. The discriminators said supraventricular (A faster than V, and beats matching the patient's own; the irregular intervals often add stability), so the device withheld therapy — this is the right answer, and the reason the patient felt no shock. The device, the leads and the battery are normal. What needs treating is the AF itself: rate control, and anticoagulation with the cardiologist. Do not turn the discriminators off because an episode was "missed": nothing was missed.`,
          goal: (f) => {
            const d = (f.icd && f.icd.disc) || {};
            if (vfOff(f)) return { ok: false, harm: true, why: 'Therapy off leaves this patient without the protection the ICD was implanted for.' };
            if (d.morph && d.morph.on === false) return { ok: false, harm: true, why: 'Morphology discrimination turned off: the next fast AF would be shocked.' };
            if (d.av && d.av.on === false) return { ok: false, harm: true, why: 'The A>V discriminator turned off: the measurement that showed the atria were leading.' };
            return { ok: true, why: 'Discriminators left on: the device goes on withholding therapy for fast AF.' };
          },
        };
      },
    },
    {
      id: 'icdDualZone', level: 1, tachy: true, name: 'Dual chamber ICD: VT below the zones',
      make(r, dep) {
        const months = step(r, 14, 66, 1), q = std(r, months), n = step(r, 3, 6, 1), zone1 = step(r, 200, 215, 5), va = r() < 0.5 && !dep;   // (dep: complete AV block, no conduction back to the atria either)
        const diag = diagFor(r, { days: step(r, 100, 300, 1), sinus: [55, 110], lower: 40, aPaced: 0.03, vPaced: step(r, 0.01, 0.05, 0.01), vhr: { n, kind: va ? 'vtl-va' : 'vtl' } });
        const fastest = Math.max(...diag.eps.filter((e) => e.type === 'vhr').map((e) => e.max)), slowest = Math.min(...diag.eps.filter((e) => e.type === 'vhr').map((e) => e.max)), longest = Math.max(...diag.eps.filter((e) => e.type === 'vhr').map((e) => e.len)) / 1000;
        return {
          type: 'icdDual', leads: { A: 'ra', V: 'rvApex' }, noIncidental: true,
          patient: { indication: 'Old inferior myocardial infarction, ejection fraction 32%: ICD for secondary prevention after a VT arrest', months, reason: `Spells of a fast, pounding heartbeat with light-headedness, ${n} in the last few months, each lasting up to half a minute before stopping by itself. The patient asks why the defibrillator has never done anything.` },
          heart: { rate: sinusRate(r, 58, 74), esc: { j: 42, v: 30 } },
          set: { mode: 'DDD', lowerRate: 40, upperTrackRate: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 }, battery: q.bat.set,
            icd: { zones: [{ from: zone1 }, { from: zone1 + 15 }, { from: Math.max(230, zone1 + 25) }] },
            leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV } },
            history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10) }, diag } },
          findings: { ok: ['vtHigh', 'vtSelf'], neutral: ['nsvt', 'normal'] }, steps: { ok: ['referCard'], neutral: ['echo', 'remote', 'fu3', 'holter'] },
          truth: `No treated episodes at all — but ${n} high ventricular rate (VHR) episodes, at about ${slowest}–${fastest}/min and the longest ${longest} s. ${va ? 'Their EGMs show a sudden run of fast, regular ventricular beats with a new shape (the far-field and lead II change from the sinus beats), and an atrial activation after every one of them: 1:1 retrograde (VA) conduction, so the atrial channel runs at the same rate and A versus V cannot decide; the sudden onset, the stable cycle and the changed morphology say ventricular tachycardia.' : 'Their EGMs show fast, regular ventricular beats with a new shape, faster than the atrial channel, which carries on at the sinus rate, independent of them (AV dissociation): ventricular tachycardia.'} Each lasted well over the 10 s or so a VT zone needs to detect it. The reason the device did nothing is in the programming: the slowest VT zone starts at ${zone1}/min, well above this patient's VT, so the episodes were only counted, never detected as tachycardia. The leads, the shock impedance and the battery are all normal. The fix is to bring the first VT zone down to about 150–155/min, at least 10/min below the slowest VT, with ATP first (ATP usually ends a VT like this without a shock), and to tell the cardiologist. A patient implanted after a VT arrest must not have zones programmed above the VT they are still having.`,
          goal: (f) => {
            const z = (f.icd && f.icd.zones) || [], z1 = z[0], from = z1 && z1.from;
            if (vfOff(f)) return { ok: false, harm: true, why: 'Tachy therapy off: this patient would not even be treated for ventricular fibrillation.' };
            if (!from || from > 180) return { ok: false, why: `The first VT zone is still ${from || zone1}/min: the patient's VT at about ${fastest}/min goes on being counted and never treated.` };
            if (from > 160) return { ok: false, why: `VT-1 at ${from}/min: some of this patient's VT is as slow as ${slowest}/min and would still be missed, or only just detected. Set it at least 10/min below the slowest VT (150–155/min).` };
            if (from < 140) return { ok: false, why: `VT-1 at ${from}/min treats the VT, but also reaches the patient's own sinus rate on exertion: about 10–20/min below the VT (150–155/min) is enough.` };
            if (z1.mode && z1.mode !== 'on') return { ok: false, why: 'The first VT zone is low enough now but set to monitor only: the episodes are still not treated.' };
            const atp = z1.rx && z1.rx.some((x) => x.t === 'atp');
            return atp === false
              ? { ok: false, why: `VT-1 at ${from}/min but with no ATP: a VT that ATP would probably end painlessly would be shocked.` }
              : { ok: true, why: `VT-1 at ${from}/min with ATP first: this patient's VT is now detected and ended without a shock.` };
          },
        };
      },
    },
    {
      id: 'crtdZone', level: 1, tachy: true, name: 'CRT-D: VT below the zones',
      make(r) {
        const months = step(r, 12, 54, 1), c = crtSpec(r, months, {}), n = step(r, 3, 6, 1), zone1 = step(r, 200, 215, 5);
        c.spec.type = 'crtd';
        c.spec.set.icd = { zones: [{ from: zone1 }, { from: zone1 + 15 }, { from: Math.max(230, zone1 + 25) }] };
        const H = c.spec.set.history;
        H.diag = diagFor(r, { days: step(r, 100, 300, 1), sinus: [58, 104], lower: 60, aPaced: step(r, 0.05, 0.2, 0.01), vPaced: c.biv / 100, vhr: { n, kind: 'vtl-crt' } });
        const fastest = Math.max(...H.diag.eps.filter((e) => e.type === 'vhr').map((e) => e.max)), slowest = Math.min(...H.diag.eps.filter((e) => e.type === 'vhr').map((e) => e.max)), longest = Math.max(...H.diag.eps.filter((e) => e.type === 'vhr').map((e) => e.len)) / 1000;
        return {
          ...c.spec, noIncidental: true,
          patient: { indication: `Heart failure (LVEF ${c.ef}%) with left bundle branch block: CRT-D`, months, reason: `Routine check, and ${n} spells of a fast, pounding heartbeat with light-headedness since the last visit, each up to half a minute. No shock, no therapy felt.` },
          findings: { ok: ['vtHigh', 'vtSelf'], neutral: ['nsvt', 'normal'] }, steps: { ok: ['referCard'], neutral: ['echo', 'remote', 'fu3', 'holter'] },
          truth: `The resynchronisation side is working: biventricular pacing ${c.biv}%, the LV lead capturing on ${c.vecName} at ${c.thrL.toFixed(2)} V with no phrenic stimulation. The defibrillator side is not. There are no treated episodes, but ${n} high ventricular rate (VHR) episodes, at about ${slowest}–${fastest}/min and the longest ${longest} s, each lasting well over the 10 s or so a VT zone needs, whose EGMs show fast, regular ventricular beats faster than the atrial channel, which carries on at the sinus rate (AV dissociation) — ventricular tachycardia, which also stops the biventricular pacing while it runs. The slowest VT zone starts at ${zone1}/min, above the patient's VT, so the device counted the episodes and never detected them. Bring the first VT zone down to about 150–155/min, at least 10/min below the slowest VT, with ATP first, keep the resynchronisation settings as they are, and tell the cardiologist (medication, ischaemia, ablation).`,
          goal: (f) => {
            const g = goalCrt(f); if (!g.ok) return g;
            const z = (f.icd && f.icd.zones) || [], z1 = z[0], from = z1 && z1.from;
            if (vfOff(f)) return { ok: false, harm: true, why: 'Tachy therapy off in a defibrillator patient with documented ventricular tachycardia.' };
            if (!from || from > 180) return { ok: false, why: `The first VT zone is still ${from || zone1}/min: the VT at about ${fastest}/min goes on being counted and never treated.` };
            if (from > 160) return { ok: false, why: `VT-1 at ${from}/min: some of this patient's VT is as slow as ${slowest}/min and would still be missed, or only just detected. Set it at least 10/min below the slowest VT (150–155/min).` };
            if (from < 140) return { ok: false, why: `VT-1 at ${from}/min treats the VT, but also reaches the patient's own sinus rate on exertion: about 10–20/min below the VT (150–155/min) is enough.` };
            if (z1.mode && z1.mode !== 'on') return { ok: false, why: 'The first VT zone is low enough now but set to monitor only: the episodes are still not treated.' };
            const atp = z1.rx && z1.rx.some((x) => x.t === 'atp');
            return atp === false
              ? { ok: false, why: `VT-1 at ${from}/min but with no ATP: this slow VT would be shocked when ATP would end it painlessly.` }
              : { ok: true, why: `VT-1 at ${from}/min with ATP first, biventricular pacing unchanged.` };
          },
        };
      },
    },
  ];
  // (a CRT-P patient: o.site (the LV lead's vein), o.out (LV output), o.thr (LV threshold at D1), o.vec (the programmed vector))
  function crtSpec(r, months, o) {
    const q = std(r, months), ef = step(r, 20, 34, 1), thrL = o.thr || step(r, 0.75, 1.5, 0.25), vec = o.vec || pick(r, ['D1-M2', 'D1-P4', 'M2-P4', 'M3-P4']);
    const X = vecOf(vec), tv = thrL * X[1], out = o.out || Math.max(2.5, Math.ceil(2 * tv / 0.25) * 0.25), impL = step(r, 600, 950, 10), biv = Math.round(step(r, 0.965, 0.992, 0.001) * 1000) / 10;
    return {
      ef, thr: thrL, thrL: tv, out, biv, vecName: vec.replace('-', '–'),
      spec: {
        type: 'crtp', leads: { L: o.site || pick(r, ['lvLateral', 'lvPosterolateral', 'lvLateralBasal']) },
        heart: { rate: o.rate || sinusRate(r, 62, 78), blocks: { LBB: 'complete' }, esc: null, hf: true },
        set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, sav: 100, pav: 130, aOutput: { volts: q.out.a, pw: 0.4 }, vOutput: { volts: q.out.v, pw: 0.4 },
          lvOutput: { volts: out, pw: 0.4 }, lvPacePolarity: vec, crtPace: 'BiV', vvDelay: 0, battery: q.bat.set,
          leadProps: { atrium: { threshold: q.thrA, impedance: q.impA }, ventricle: { threshold: q.thrV, impedance: q.impV }, lv: { threshold: thrL, impedance: impL, pns: [null, null, null, null] } },
          history: { batt: q.bat.last, thr: { A: q.thrA, V: q.thrV, L: tv }, imp: { A: q.impA + step(r, -30, 30, 10), V: q.impV + step(r, -30, 30, 10), L: impL + X[2] + step(r, -30, 30, 10) },
            diag: diagFor(r, { days: step(r, 150, 380, 1), sinus: [58, 110], aPaced: step(r, 0.05, 0.2, 0.01), vPaced: biv / 100 }) } },
      },
    };
  }
  // (an ICD's therapy, set zone by zone since the author's 2026-12-19 change (no master switch; an older setting's tachy
  // still counts): vfOff, the VF zone not treating (harm in a patient who needs the ICD); txOff, no zone treating)
  const zoneOn = (f, z) => f.icd.tachy === 'on' && z.mode === 'on';
  const vfOff = (f) => !!f.icd && !zoneOn(f, f.icd.zones[f.icd.zones.length - 1]);
  const txOff = (f) => !!f.icd && !f.icd.zones.some((z) => zoneOn(f, z));
  // (a CRT patient: the ventricles paced on every beat, both of them, ahead of the own conduction)
  function goalCrt(f) {
    const m = baseMode(f.mode);
    if (!/^(DDD|DDI|VDD)$/.test(m)) return { ok: false, harm: /^(AAI|AOO)$/.test(m), why: `${f.mode} does not keep biventricular pacing in time with the atria.` };
    if (f.crtPace === 'RV') return { ok: false, why: 'RV-only pacing gives up the resynchronisation (an LBBB-like, wide QRS).' };
    if ((f.sav || 150) > 150) return { ok: false, why: `Sensed AV delay ${f.sav} ms: the own (LBBB) conduction comes first, biventricular pacing is lost.` };
    return { ok: true, why: `${f.mode}, ${f.crtPace === 'LV' ? 'LV-only' : 'biventricular'} pacing ahead of the own conduction.` };
  }
  // (a patient with complete heart block and a normal device, for the wound cases)
  function plainSpec(r, o) {
    const ind = avInd(r), j = step(r, 36, 48, 2), bat = battery(r, o.months);   // (pacing dependence: dependence(), for every case)
    const thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), out = { a: outFor(r, 'A', thrA), v: outFor(r, 'V', thrV) }, impA = step(r, 420, 640, 10), impV = step(r, 480, 820, 10);
    return {
      patient: { indication: ind.indication, months: o.months, reason: o.reason },
      heart: { rate: sinusRate(r), blocks: ind.blocks, esc: { j, v: 30 } },
      set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: out.a, pw: 0.4 }, vOutput: { volts: out.v, pw: 0.4 }, battery: bat.set,
        leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
        history: { label: 'at implant', batt: bat.last, thr: { A: thrA, V: thrV }, imp: { A: impA + 40, V: impV + 60 },
          diag: diagFor(r, { days: step(r, o.days[0], o.days[1], 1), sinus: [56, 118], aPaced: step(r, 0.02, 0.12, 0.01), vPaced: 0.998 }) } },
    };
  }
  // ---- combinations (the author, 2026-12-16): two simpler problems in one patient. Each combinable case names what it owns
  // (settings, a lead, the battery, the device's memory, the heart); the second case's owned parts go onto the first's
  // patient. Only pairs that make clinical sense and own different parts.
  // (round 49, the author 2026-12-18: more combinations.) Each combinable case also says which patients it fits (fam: 'chb'
  // dual chamber in AV block, 'sss' dual chamber with the patient's own conduction, '*' any patient: the battery and the
  // wound, whose own goal is only "keep pacing" and is left to the other case; 'own': only with a '*' case, its goal or
  // heart does not mix) and when (phase 'early': the first weeks after implant; 'late': years in, or a history that says
  // so). Parts: set (settings), lead (a lead's properties), leads (a lead's position), batt, wound, diag (the counters and
  // histograms since the last visit), eps (its stored episodes, added to the other's), heart (the whole heart), pvc
  // (premature beats), rate (the own sinus rate), flags (patient traits), asense (how the atrium is sensed: an atrial
  // tachycardia that must be tracked does not go with an atrial sensing problem).
  const OWN = {
    ahre: { fam: 'chb', set: ['modeSwitch'], diag: true },
    msOff: { fam: 'chb', set: ['modeSwitch'], diag: true },
    msRate: { fam: 'chb', set: ['modeSwitch', 'modeSwitchRate', 'ahrRate'], diag: true, heart: true, asense: true },
    aUnder: { fam: 'chb', set: ['aSens'], lead: ['A'], asense: true, no: ['ahre', 'msOff', 'myo', 'myoBip'] },   // (the author, 2026-12-19: a lead that misses the P waves would miss the AF too; and the muscle noise strips show them sensed)
    rvFx: { fam: 'chb', phase: 'late', lead: ['V'], fx: true },
    myo: { fam: 'chb', phase: 'late', set: ['vPolarity', 'vPacePolarity'], lead: ['V'], eps: true },
    myoBip: { fam: 'chb', phase: 'late', set: ['vSens'], lead: ['V'], eps: true },
    aFx: { fam: 'chb', phase: 'late', set: ['modeSwitch'], lead: ['A'], eps: true, asense: true, fx: true },
    ffr: { fam: 'chb', phase: 'late', set: ['modeSwitch', 'aSens', 'pvab'], lead: ['A'], eps: true, asense: true },
    battDrop: { fam: 'chb', phase: 'late', batt: true, set: ['vOutput'], lead: ['V'] },
    ddiBack: { fam: 'chb', phase: 'late', set: ['mode', 'modeSwitch'], flags: ['pmSyn'], no: ['myo', 'myoBip'] },   // (Round 75: `no` also where the stored strips could not come from the device as programmed: DDI does not track, etc.)
    rvThr: { fam: 'chb', phase: 'early', set: ['vOutput'], lead: ['V'] },
    highOut: { fam: 'chb', phase: 'early', set: ['aOutput', 'vOutput'], lead: ['A', 'V'] },
    perf: { fam: 'chb', phase: 'early', set: ['vOutput'], lead: ['V'], leads: ['V'] },
    vDislodge: { fam: 'chb', phase: 'early', set: ['vOutput'], lead: ['V'], leads: ['V'], flags: ['pmSyn', 'slowSens'] },
    rvPace: { fam: 'sss', set: ['pav', 'sav'], diag: true, no: ['svt', 'nsvt'] },
    lowRate: { fam: 'sss', phase: 'late', set: ['lowerRate'], diag: true, rate: true, no: ['svt', 'nsvt'] },
    raThr: { fam: 'sss', set: ['aOutput'], lead: ['A'] },
    pmt: { fam: 'sss', set: ['pvarp'], pvc: true, diag: true },
    vUnder: { fam: 'sss', set: ['vSens'], lead: ['V'], pvc: true, diag: true, no: ['svt', 'nsvt'] },
    chrono: { fam: 'sss', set: ['upperSensorRate'], diag: true },
    svt: { fam: 'sss', eps: true },
    nsvt: { fam: 'sss', eps: true },
    aDislodge: { fam: 'own', phase: 'early' }, swap: { fam: 'own', phase: 'early' }, crtPns: { fam: 'own', phase: 'early' },
    permAF: { fam: 'own', phase: 'late' }, crtAv: { fam: 'own', phase: 'late' },
    crtLoc: { fam: 'own' }, crtUtr: { fam: 'own' }, crtPvc: { fam: 'own' }, crtAf: { fam: 'own' }, vviPms: { fam: 'own' }, vviNsvt: { fam: 'own' },
    eri: { fam: '*', phase: 'late', batt: true, goal: false },
    battYear: { fam: '*', phase: 'late', batt: true, goal: false },
    batt6: { fam: '*', phase: 'late', batt: true, goal: false },
    haematoma: { fam: '*', phase: 'early', wound: true, goal: false },
    pocketInf: { fam: '*', phase: 'early', wound: true, goal: false },
  };
  const partsOf = (o) => [...(o.set || []).map((x) => 's:' + x), ...(o.lead || []).map((x) => 'l:' + x), ...['batt', 'wound', 'diag', 'heart', 'pvc', 'rate', 'asense'].filter((k) => o[k])]
    .concat(o.heart ? ['pvc', 'rate'] : []);
  // (which of two goes first: the patient is built from it, the other's parts go on top)
  const baseRank = (o) => (o.fam !== '*' ? 8 : 0) + (o.phase === 'early' ? 4 : 0) + (o.heart ? 2 : 0) + (o.diag ? 1 : 0);
  function pairOk(ia, ib) {
    const a = OWN[ia], b = OWN[ib];
    if (a.fam === '*' && b.fam === '*') return false;
    if (a.fx && b.fx) return false;
    if ((a.no || []).includes(ib) || (b.no || []).includes(ia)) return false;   // (the author, 2026-12-19: two lead fractures in one patient look contrived)
    if (a.fam !== '*' && b.fam !== '*' && (a.fam !== b.fam || a.fam === 'own')) return false;
    if ((a.phase === 'early' && b.phase === 'late') || (a.phase === 'late' && b.phase === 'early')) return false;
    // (an early problem sets the visit in the first weeks: the other may not bring a year of counters, nor be early-only itself on a later patient)
    if (b.phase === 'early' && a.phase !== 'early') return false;
    if (a.phase === 'early' && b.diag) return false;
    const pa = partsOf(a), pb = partsOf(b); return !pa.some((x) => pb.includes(x));
  }
  const PAIRS = (() => {
    const ids = CASES.map((c) => c.id).filter((id) => OWN[id]), out = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      let [x, y] = [ids[i], ids[j]]; if (baseRank(OWN[y]) > baseRank(OWN[x])) [x, y] = [y, x];
      if (pairOk(x, y)) out.push([x, y]);
    }
    return out;
  })();
  // ICD patients (the author, 2026-12-19): one pacemaker problem with an ICD scenario, never two ICD scenarios. The ones that
  // fit any ICD: the battery; with an atrial lead (dual chamber ICD, CRT-D): a rising atrial threshold (not with AF,
  // where it cannot be judged; small P waves left out in Round 75: the stored EGMs of these patients show them sensed)
  const ICD_PAIRS = (() => {
    const bat = ['eri', 'battYear', 'batt6'], out = [];
    for (const c of CASES.filter((x) => x.tachy)) {
      const more = ['icdDualVt', 'icdDualZone'].includes(c.id) ? ['raThr'] : c.id === 'crtdZone' ? ['raThr'] : [];
      for (const b of bat.concat(more)) out.push([c.id, b]);
    }
    return out;
  })();
  const FU = ['fu12', 'fu6', 'fu3'];   // (the follow-up: the sooner one wins)
  function combo(ida, idb) {
    const ca = CASES.find((x) => x.id === ida), cb = CASES.find((x) => x.id === idb); if (!ca || !cb) return null;
    return {
      id: `${ida}+${idb}`, level: 2, name: `${ca.name} + ${cb.name}`, ...(ca.tachy ? { tachy: true } : {}),
      make(r, dep) {
        const a = ca.make(r, dep), b = cb.make(r); if (ca.tachy && b.inIcd) { b.patient.reason = b.inIcd.reason; b.say = b.inIcd.say; b.truth = b.inIcd.truth; }
        const oa = OWN[ida] || {}, o = OWN[idb] || {}, m = JSON.parse(JSON.stringify({ ...a, goal: null, walkSay: null }));
        if (a.walkSay) m.walkSay = a.walkSay;
        const LK = { A: 'atrium', V: 'ventricle', L: 'lv' }, ha = m.set.history, hb = b.set.history;
        for (const k of o.set || []) { if (b.set[k] === undefined) delete m.set[k]; else m.set[k] = JSON.parse(JSON.stringify(b.set[k])); }
        for (const ch of o.lead || []) {
          m.set.leadProps[LK[ch]] = b.set.leadProps[LK[ch]];
          ha.thr[ch] = hb.thr[ch]; ha.imp[ch] = hb.imp[ch];
          if (hb.amp) for (const k of [ch, ch + '0']) if (hb.amp[k] !== undefined) ha.amp = { ...(ha.amp || {}), [k]: hb.amp[k] };
        }
        for (const ch of o.leads || []) m.leads = { ...(m.leads || {}), [ch]: b.leads[ch] };
        if (o.batt) { m.set.battery = b.set.battery; ha.batt = hb.batt; }
        if (o.wound) { m.wound = b.wound; }
        if (o.heart) { m.heart = b.heart; for (const k of ['pmSyn', 'slowSens', 'depSet', 'noDep']) if (b[k] !== undefined) m[k] = b[k]; }
        if (o.pvc && b.heart.pvcEvery) m.heart.pvcEvery = b.heart.pvcEvery;
        if (o.rate && b.heart.rate) m.heart.rate = b.heart.rate;
        for (const k of o.flags || []) if (b[k] !== undefined) m[k] = b[k];
        // (the counters: one side's whole memory; the stored episodes of a side that owns them are added, spread over the same days)
        {
          const fit = (eps, from, to) => eps.map((e) => ({ ...e, ago: Math.max(1, Math.min(to.days - 1, Math.round(e.ago * to.days / from.days))) }));
          let D = ha.diag;
          if (o.diag) { D = JSON.parse(JSON.stringify(hb.diag)); if (oa.eps && ha.diag) D.eps.push(...fit(ha.diag.eps, ha.diag, D)); }
          else if (o.eps && hb.diag) { D = JSON.parse(JSON.stringify(ha.diag)); D.eps.push(...fit(hb.diag.eps, hb.diag, D)); }
          if (D) { D.eps.sort((x, y) => y.ago - x.ago); ha.diag = D; }
        }
        for (const k of ['pAmp', 'atRate']) if (b[k] !== undefined) m[k] = b[k];
        m.skip = [...new Set([...(a.skip || []), ...(b.skip || [])])];
        // (a battery or wound case made its own patient: its "pacing dependent" belongs to that heart, not this one)
        const bf = o.heart ? b.findings : { ...b.findings, ok: b.findings.ok.filter((x) => x !== 'depend') };
        const join = (ka, kb) => { const ok = [...new Set([...ka.ok, ...kb.ok])].filter((x) => x !== 'normal'), neu = [...new Set([...(ka.neutral || []), ...(kb.neutral || [])])].filter((x) => !ok.includes(x)); return { ok, neutral: neu }; };
        m.findings = join(a.findings, bf); m.steps = join(a.steps, b.steps);
        { const fu = FU.filter((x) => m.steps.ok.includes(x)); if (fu.length > 1) { const keep = fu[fu.length - 1]; m.steps.ok = m.steps.ok.filter((x) => !FU.includes(x) || x === keep); m.steps.neutral.push(...fu.filter((x) => x !== keep)); } }
        if (m.steps.ok.includes('replace') || m.steps.ok.includes('revise')) { m.steps.ok = m.steps.ok.filter((x) => !FU.includes(x)); m.steps.neutral.push(...FU); }
        const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
        const calm = (t) => t.replace(/\s*(Routine (yearly )?check\.|Feels well\.)/g, '').replace(/^Feels well; (.)/, (x, c) => c.toUpperCase()).trim();
        // (an early pair: the first case's visit sets the time since implant; the second's own timing is dropped)
        const early = oa.phase === 'early' || o.phase === 'early';
        const untime = (t) => (early ? t.replace(/First check, \d+ (months|weeks) after implant\.\s*/, '').replace(/Seen early, \d+ weeks after (a CRT-P )?implant, for (a [^.]*)\./, 'Also $2.').replace(/Seen early, \d+ weeks after (a CRT-P )?implant: (.)/, (x, y, c) => c.toUpperCase()) : t);
        const why = [calm(a.patient.reason), cap(calm(untime(b.patient.reason)))].filter(Boolean);
        m.patient = { ...a.patient, months: early ? a.patient.months : Math.max(a.patient.months, b.patient.months), reason: why.length ? why.join(' ') : 'Routine check. Feels well.' };
        if (b.noIncidental) m.noIncidental = true; if (b.benign) m.benign = b.benign;
        if (a.say || b.say) m.say = [a.say || SAY[ida], b.say !== undefined ? b.say : SAY[idb]].filter(Boolean).join(' ');
        // (and its "leads normal, nothing to reprogram" is about that patient: the other problem says otherwise)
        let bt = o.heart ? b.truth : String(b.truth).replace(/; the patient is pacing dependent[^.]*/, '');
        if (o.fam === '*') bt = bt.replace(/ The device and leads (were|still worked) normal[^.]*\./, '').replace(/ Leads normal\./, '').replace(/; the leads are fine and stay/, '');
        m.truth = `Two problems. 1) ${a.truth} 2) ${bt}`;
        m.goal = (f, res) => {
          const g1 = a.goal(f, res); if (o.goal === false) return g1;
          const g2 = b.goal(f, res);
          return { ok: g1.ok && g2.ok, harm: g1.harm || g2.harm, why: `${g1.ok ? '✓' : '✗'} ${g1.why} ${g2.ok ? '✓' : '✗'} ${g2.why}` };
        };
        return m;
      },
    };
  }
  const baseMode = (m) => String(m || '').replace(/R$/, '').replace(/R-/, '-');
  const PACES = { AOO: 'A', AAI: 'A', VOO: 'V', VVI: 'V', VDD: 'V', DOO: 'AV', DDI: 'AV', DDD: 'AV', 'AAI-DDD': 'AV' };
  // the threshold at a pulse width (strength–duration, as the device: src/device.js captures)
  const thrAt = (lead, pw) => lead.threshold * (1 + lead.chronaxie / pw) / (1 + lead.chronaxie / 0.4);
  let V = null;   // the visit: { c, spec, seed, opts, res, grade }
  const LK = (ch) => ch === 'A' ? 'atrium' : ch === 'L' ? 'lv' : 'ventricle';
  function leadOf(ch) { const L = V.res && V.res.leads; return L && L[LK(ch)] ? L[LK(ch)] : { ...{ chronaxie: 0.3, threshold: 1 }, ...(V.spec.set.leadProps[LK(ch)] || {}) }; }
  // (the LV: the threshold at a pacing vector, with its factor and the case's pole factor, as src/device.js tissue())
  const VX = () => (window.ECGDevice && window.ECGDevice.LV_VECTORS) || { 'D1-M2': [0, 1, 0] };
  const vecOf = (name) => VX()[String(name || 'D1-M2').replace('–', '-')] || VX()['D1-M2'];
  function thrOf(ch, pw, vec) {
    const L = leadOf(ch), t = thrAt(L, pw); if (ch !== 'L') return t;
    const X = vecOf(vec); return t * X[1] * (L.poleK ? L.poleK[X[0]] || 1 : 1);
  }
  const outOf = (f, ch) => ch === 'A' ? f.aOutput : ch === 'L' ? f.lvOutput : f.vOutput;
  function margin(f, ch) { const o = outOf(f, ch); return o.volts / thrOf(ch, o.pw, f.lvPacePolarity); }
  // (the phrenic nerve threshold at the programmed vector, at its pulse width; null: none)
  function pnsOf(f) { const L = leadOf('L'), X = vecOf(f.lvPacePolarity), p = L.pns ? L.pns[X[0]] : null; return p == null ? null : thrAt({ ...L, threshold: p }, f.lvOutput.pw); }
  function goalAvBlock(f) {
    const m = baseMode(f.mode);
    if (AV_SYNC.includes(m)) return { ok: true, why: `${f.mode} keeps the ventricles paced in time with the atria.` };
    if (m === 'AAI' || m === 'AOO') return { ok: false, harm: true, why: `${f.mode} does not pace the ventricles: in complete heart block that leaves only the escape rhythm.` };
    if (m === 'AAI-DDD') return { ok: true, why: 'AAI-DDD switches to DDD at once in complete heart block.' };
    return { ok: false, why: `${f.mode} paces the ventricles without tracking the atria: AV synchrony is lost.` };
  }

  // ------------------------------------------------------------------ grading
  // (the author, 2026-12-16: an output that could safely come down a step, keeping a 2× margin and the implant minimum, makes
  // "Outputs higher than needed" a fair finding, not a wrong one; judged on the outputs as found at the start of the visit)
  function canLower() {
    const s = V.spec.set;
    return (['dual', 'icdDual'].includes(V.spec.type) ? ['A', 'V'] : ['V']).some((ch) => {
      const o = ch === 'A' ? s.aOutput : s.vOutput, need = Math.max(OUT[ch][0], 2 * thrAt(leadOf(ch), o.pw));
      return o.volts - 0.25 >= need - 1e-6;
    });
  }
  function grade() {
    const res = V.res, f = res.set, crt = V.spec.type === 'crtp' || V.spec.type === 'crtd', dual = V.spec.type === 'dual' || V.spec.type === 'icdDual' || crt, items = [];
    const add = (name, pts, max, ok, why) => items.push({ name, pts: Math.round(pts * 10) / 10, max, ok, why });
    // the tests (25)
    const tests = crt ? [['sense', 'Sensing test', 5], ['imp', 'Impedance test', 5], ['thrA', 'Atrial threshold test', 5], ['thrV', 'RV threshold test', 5], ['thrL', 'LV threshold (or vector) test', 5]] : dual ? [['sense', 'Sensing test', 6], ['imp', 'Impedance test', 5], ['thrA', 'Atrial threshold test', 7], ['thrV', 'RV threshold test', 7]] : [['sense', 'Sensing test', 8], ['imp', 'Impedance test', 7], ['thrV', 'RV threshold test', 10]];
    // (an atrium in AF or a tachycardia cannot be paced to test its threshold: spec.skip = ['thrA'] takes it out of the score)
    const skip = V.spec.skip || [];
    for (const [k, n, p] of tests.filter(([k]) => !skip.includes(k))) add(n, res.done[k] ? p : 0, p, !!res.done[k], res.done[k] ? 'Done.' : 'Not done: every routine check measures it.');
    // thresholds measured (10): within one step above the true one, at the pulse width tested
    const CN = { A: 'Atrial', V: 'RV', L: 'LV' };
    const chs = (crt ? ['A', 'V', 'L'] : dual ? ['A', 'V'] : ['V']).filter((ch) => !skip.includes('thr' + ch));
    for (const ch of chs) {
      const T = res.tests[ch] && res.tests[ch].thr, p = 10 / chs.length, name = `${CN[ch]} threshold measured`;
      if (!T) { add(name, 0, p, false, 'Not measured.'); continue; }
      const tr = thrOf(ch, T.pw, T.pol), ok = T.below ? tr <= T.v + 1e-6 : T.v >= tr - 0.01 && T.v <= tr + 0.51;
      add(name, ok ? p : 0, p, ok, `You found ${T.below ? 'below ' : ''}${T.v.toFixed(2)} V; the true threshold is ${tr.toFixed(2)} V at ${T.pw.toFixed(1)} ms.${ok ? '' : T.v < tr ? ' Too low: the first pulse that did not capture was missed.' : ''}`);
    }
    // safety margin (20) on each chamber the final mode paces; loss of capture costs 10 more
    const paced = (PACES[baseMode(f.mode)] || 'V').split('').filter((ch) => (dual || ch === 'V') && !skip.includes('thr' + ch));
    // (a CRT-P: the LV too, unless it paces the RV only; the RV not when it paces the LV only)
    if (crt && paced.includes('V')) { if (f.crtPace !== 'RV') paced.push('L'); if (f.crtPace === 'LV') paced.splice(paced.indexOf('V'), 1); }
    let harm = 0;
    for (const ch of paced) {
      const o = outOf(f, ch), tr = thrOf(ch, o.pw, f.lvPacePolarity), m = o.volts / tr, p = 20 / paced.length;
      const nm = `${CN[ch]} output safety margin`;
      if (m < 1) { harm += 10; add(nm, 0, p, false, `${o.volts} V at ${o.pw} ms is below the threshold (${tr.toFixed(2)} V): no capture. Dangerous.`); }
      else add(nm, m >= 2 ? p : 0, p, m >= 2, `${o.volts} V at ${o.pw} ms is ${m.toFixed(1)}× the threshold${m >= 2 ? '' : ': at least 2× is needed'}${m > 4 ? ' (more than needed: it shortens the battery)' : ''}.`);
    }
    // (a CRT-P: the LV output must stay below the phrenic nerve's threshold at the programmed vector)
    if (crt && paced.includes('L')) { const pn = pnsOf(f); if (pn !== null && f.lvOutput.volts >= pn) { harm += 5; add('Phrenic nerve', 0, 5, false, `${f.lvOutput.volts} V on ${String(f.lvPacePolarity).replace('-', '–')} stimulates the phrenic nerve (from ${pn.toFixed(2)} V): hiccups with every beat.`); } else add('Phrenic nerve', 5, 5, true, pn === null ? 'No phrenic stimulation at the programmed vector.' : `The LV output stays below the phrenic threshold (${pn.toFixed(2)} V).`); }
    // the case's own goal (15)
    const g = V.spec.goal(f, res); if (g.harm) harm += 10;
    add(V.case.name, g.ok ? 15 : 0, 15, g.ok, g.why);
    // findings and next steps (15 each)
    for (const [k, name, sel, key] of [['findings', 'Findings', V.picks.findings, V.spec.findings], ['steps', 'Next steps', V.picks.steps, V.spec.steps]]) {
      const ok = key.ok, neu = (key.neutral || []).concat(k === 'findings' && canLower() ? ['highOut'] : []), POOL = k === 'findings' ? FINDINGS : STEPS;
      const hits = ok.filter((x) => sel.includes(x)), wrong = sel.filter((x) => !ok.includes(x) && !neu.includes(x)), miss = ok.filter((x) => !sel.includes(x));
      const pts = Math.max(0, (hits.length - wrong.length) / ok.length) * 15;
      add(name, pts, 15, !wrong.length && !miss.length, [hits.length ? `Right: ${hits.map((x) => POOL[x]).join('; ')}.` : '', miss.length ? `Missed: ${miss.map((x) => POOL[x]).join('; ')}.` : '', wrong.length ? `Not right here: ${wrong.map((x) => POOL[x]).join('; ')}.` : ''].filter(Boolean).join(' '));
    }
    // the stored episodes (the author, 2026-12-16): each EGM shown (longest, fastest, most recent of each type) opened, and at
    // least one of each type ticked for the report (10, when the device has stored episodes)
    const E = (res.eps || []).filter((x) => x.feat.some((f) => f.has));
    if (E.length) {
      const all = E.flatMap((x) => x.feat.filter((f) => f.has)), seen = all.filter((f) => f.viewed).length, NM = { vhr: 'high ventricular rate', ahr: 'high atrial rate', ms: 'mode switch' };
      add('Episode EGMs reviewed', 6 * seen / all.length, 6, seen === all.length, `${seen} of the ${all.length} stored EGMs opened.${seen < all.length ? ' Open each one: the device’s label (AF, a fast rate) has to be confirmed on the EGM.' : ''}`);
      const miss = E.filter((x) => !x.feat.some((f) => f.rep));
      add('Episode EGMs in the report', 4 * (E.length - miss.length) / E.length, 4, !miss.length, miss.length ? `No EGM ticked for the report: ${miss.map((x) => NM[x.type]).join(', ')}.` : 'An EGM of each episode type is in the report.');
    }
    // the wound (the author, 2026-12-17): always examined at the first visits after implant (5)
    if (V.spec.patient.months <= 3 || V.spec.wound) { const w = !!(V.acts && V.acts.wound); add('Wound check', w ? 5 : 0, 5, w, w ? 'Done.' : 'Not done: the wound is always examined at the first check after implant.'); }
    // the patient's symptoms during the visit (a pause or a slow rate the learner caused or left)
    const M = V.mon;
    if (M && M.worst) {
      const pen = [0, 5, 15, 40][M.worst], ev = M.worstEv || {};
      items.push({ name: 'Patient symptoms', pts: -pen, max: 0, ok: false, why: `${STATUS[M.worst]}${M.worst >= 2 ? (ev.slow ? ' with a heart rate under 40/min' : ` after ${(M.gap / 1000).toFixed(0)} s without a heartbeat`) : ''}${ev.during ? `, during the ${ev.during}` : ''}.${M.worst >= 2 && /threshold/.test(ev.during || '') ? ' When capture is lost in a patient with no escape rhythm, stop the test at once.' : ''}` });
    }
    if (M && M.unpaced) {
      const e = V.spec.heart.esc || {};
      items.push({ name: 'Threshold test mode', pts: -10, max: 0, ok: false, why: `The atrial threshold test ran in ${M.unpaced}: in complete heart block that stops ventricular pacing, leaving ${e.j ? `only the junctional escape at about ${e.j}/min` : e.v ? `only a ventricular escape at about ${e.v}/min` : 'no escape rhythm at all'}. Test the atrium in DDD (a short AV delay), so the ventricles stay paced.` });
    }
    if (res.discarded) items.push({ name: 'Changes left unprogrammed', pts: -5, max: 0, ok: false, why: `${res.discarded} change${res.discarded > 1 ? 's were' : ' was'} set up but never programmed.` });
    if (harm) items.push({ name: 'Patient safety', pts: -Math.min(harm, 30), max: 0, ok: false, why: 'Points taken off for leaving the patient at risk (above).' });
    // (out of 100: the items' points scaled to their maximum, then the deductions)
    const mx = items.reduce((a, b) => a + b.max, 0), got = items.filter((x) => x.max > 0).reduce((a, b) => a + b.pts, 0), ded = items.filter((x) => !(x.max > 0)).reduce((a, b) => a + b.pts, 0);
    const total = Math.max(0, Math.min(100, Math.round(got / Math.max(1, mx) * 100 + ded)));
    return { items, total };
  }

  // ------------------------------------------------------------------ style
  const CSS = `
#clinic{position:fixed;inset:0;z-index:80;background:#0b131a;color:#e3eaf0;color-scheme:dark;overflow:auto;font:15px/1.45 var(--font-ui,system-ui,sans-serif);
  --c-surface:#121d27;--c-raised:#1b2834;--c-line:#24323f;--c-muted:#93a3b1;--c-accent:#ef5b7a;--c-ok:#3fbf7f;--c-warn:#f0b429}
#clinic[hidden]{display:none}
#clinic .cw{max-width:720px;margin:0 auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 16px calc(env(safe-area-inset-bottom,0px) + 28px);box-sizing:border-box}
#clinic .ch{display:flex;align-items:center;gap:10px;min-height:44px;margin-bottom:10px}
#clinic .ch h2{margin:0;font:600 21px/1.2 var(--font-display,inherit);flex:1}
#clinic button{font:inherit;color:inherit;cursor:pointer}
#clinic .back{background:none;border:0;padding:6px 2px;color:var(--c-muted);font-weight:600}
#clinic .card{background:var(--c-surface);border:1px solid var(--c-line);border-radius:14px;padding:16px;margin:12px 0}
#clinic .stats{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#clinic .stats div{background:var(--c-surface);border:1px solid var(--c-line);border-radius:12px;padding:12px 14px}
#clinic .stats b{display:block;font:600 26px/1.1 var(--font-data,monospace)}
#clinic .stats span{color:var(--c-muted);font-size:13px}
#clinic .big{display:block;width:100%;height:56px;border-radius:14px;border:0;background:var(--c-accent);color:#160a0d;font-weight:700;font-size:17px;margin:14px 0}
#clinic .sec{border:1px solid var(--c-line);background:var(--c-raised)}
#clinic .big.sec{color:inherit;margin-top:0}
#clinic .big.clin{display:flex;align-items:center;gap:12px;height:auto;min-height:72px;padding:12px 16px;text-align:left;margin:10px 0}
#clinic .big.clin span{flex:1;font-size:18px}
#clinic .big.clin small{display:block;font-weight:500;font-size:13px;opacity:.75;margin-top:2px}
#clinic .big.clin em{font-style:normal;text-align:right;font-size:22px;line-height:1.1}
#clinic .big.clin em small{font-size:11px}
#clinic .big.clin{position:relative}
#clinic .big.clin i.cl{position:absolute;right:14px;top:-9px;font-style:normal;font-size:11px;font-weight:700;padding:2px 8px;border-radius:9px;background:var(--c-raised);color:var(--c-muted);border:1px solid var(--c-line)}
#clinic .pay{display:flex;flex-direction:column;align-items:stretch;gap:8px}
#clinic .pay .big{margin:0}
#clinic .payhero{display:flex;justify-content:center;padding:0}
#clinic .payhero .logo{width:64px;height:64px}
#clinic .paylinks{display:flex;justify-content:center;gap:18px}
#clinic h3.paytitle{margin:4px 0 2px;font:600 24px/1.2 var(--font-display,inherit);text-align:center;text-transform:none;letter-spacing:0;color:#e3eaf0}
#clinic .paywhy{margin:0;text-align:center;color:var(--c-warn)}
#clinic .paylist{list-style:none;padding:0;margin:2px 0;display:flex;flex-direction:column;gap:6px}
#clinic .paylist li{background:var(--c-surface);border:1px solid var(--c-line);border-radius:10px;padding:8px 13px;font-size:15px;line-height:1.35}
#clinic .payprice{text-align:center;margin:2px 0 0;color:var(--c-muted)}
#clinic .payprice b{color:#e3eaf0;font:600 22px/1 var(--font-data,monospace);margin-right:4px}
#clinic .linkish{background:none;border:0;color:var(--c-muted);text-decoration:underline;padding:6px 8px;font-size:13px}
#clinic .paynote{text-align:center;font-size:12.5px;color:var(--c-muted);margin:0}
#clinicToast{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 24px);transform:translate(-50%,20px);opacity:0;z-index:200;background:#1b2834;color:#e3eaf0;border:1px solid #24323f;border-radius:12px;padding:10px 16px;font:14px system-ui,sans-serif;transition:.2s;pointer-events:none}
#clinicToast.on{opacity:1;transform:translate(-50%,0)}
#clinic .devl{display:flex;flex-direction:column;border:1px solid var(--c-line);border-radius:12px;overflow:hidden;background:var(--c-surface)}
#clinic .devc{display:flex;align-items:center;gap:10px;text-align:left;padding:11px 14px;border:0;border-top:1px solid var(--c-line);background:none;min-height:48px}
#clinic .devc:first-child{border-top:0}
#clinic .devc span{flex:1}
#clinic .devc small{display:block;color:var(--c-muted);font-family:var(--font-data,monospace);font-size:12px}
#clinic .devc b{color:var(--c-muted)}
#clinic .devk summary{cursor:pointer}
#clinic .devk p{margin:10px 0}
#clinic .devk dd{word-break:break-word}
#clinic h3{font:600 13px/1 var(--font-ui,inherit);color:var(--c-muted);margin:22px 2px 8px;text-transform:uppercase;letter-spacing:.06em}
#clinic .list{border:1px solid var(--c-line);border-radius:12px;overflow:hidden;background:var(--c-surface)}
#clinic .list div{display:flex;gap:10px;padding:11px 14px;border-top:1px solid var(--c-line)}
#clinic .list div:first-child{border-top:0}
#clinic .list span{flex:1}
#clinic .list small{color:var(--c-muted)}
#clinic .muted{color:var(--c-muted)}
#clinic .pt{display:grid;grid-template-columns:auto 1fr;gap:7px 16px;margin:0}
#clinic .pt dt{color:var(--c-muted)}
#clinic .pt dd{margin:0}
#clinic .opts{display:flex;flex-direction:column;gap:8px}
#clinic .opts button{display:flex;align-items:center;gap:12px;text-align:left;padding:12px 14px;border-radius:12px;border:1px solid var(--c-line);background:var(--c-surface)}
#clinic .opts button i{flex:none;width:20px;height:20px;border-radius:6px;border:2px solid var(--c-muted);box-sizing:border-box;display:grid;place-items:center;font-style:normal;font-size:13px;font-weight:800;color:#160a0d}
#clinic .opts button[aria-pressed="true"]{border-color:var(--c-accent);background:rgba(239,91,122,.1)}
#clinic .opts button[aria-pressed="true"] i{background:var(--c-accent);border-color:var(--c-accent)}
#clinic .opts button[aria-pressed="true"] i::after{content:"✓"}
#clinic .score{text-align:center;margin:8px 0 4px}
#clinic .score b{font:600 56px/1 var(--font-data,monospace)}
#clinic .score span{color:var(--c-muted)}
#clinic .list .it{display:grid;grid-template-columns:22px 1fr auto;gap:4px 10px;padding:11px 14px;border-top:1px solid var(--c-line)}
#clinic .list .it:first-child{border-top:0}
#clinic .list .it .ic{font-weight:800}
#clinic .list .it .ic.y{color:var(--c-ok)} #clinic .list .it .ic.n{color:var(--c-accent)}
#clinic .list .it span{flex:none}
#clinic .list .it .p{font-family:var(--font-data,monospace);color:var(--c-muted)}
#clinic .list .it .w{grid-column:2 / 4;color:var(--c-muted);font-size:13.5px}
#clinic .row{display:flex;gap:10px;margin-top:16px}
#clinic .row button{flex:1;height:48px;border-radius:12px;border:1px solid var(--c-line);background:var(--c-raised);font-weight:600}
#clinic .row button.pri{background:var(--c-accent);border-color:var(--c-accent);color:#160a0d}
#clinicBar{--bg:#0b131a;--surface:#1b2834;--raised:#24323f;--fg:#e3eaf0;--line:#24323f;flex:none}
body.m #clinicBar{padding-top:0;min-height:52px}
#clinicBar .mb-dev{display:none}
body.clinic-visit #clinicBar .mb-name{flex:none} body.clinic-visit #clinicBar .mb-dev{display:block;flex:1;min-width:0;padding-left:10px;border-left:1px solid color-mix(in srgb,currentColor 30%,transparent)}
#clinicBar .mb-dev b,#clinicBar .mb-dev small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis} #clinicBar .mb-dev b{font:600 14px/1.25 var(--font-ui)} #clinicBar .mb-dev small{font-size:12px;line-height:1.25;opacity:.85}
#clinic{top:var(--cbar,52px)}
body.clinic-visit .pg:not(.inpane){top:var(--cbar,52px)}
body.clinic header.top,
body.clinic-visit header.top, body.clinic-visit .simctl, body.clinic-visit #controls, body.clinic-visit #mTabs, body.clinic-visit #mMenu, body.clinic-visit .genPop, body.clinic-visit .mreset{display:none !important}
.pg .mbox .ptc{margin:0 16px 6px}
.pg .mbox .ptc h3{margin:0}
.pg .mbox .ptc dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:8px 0 0}
.pg .mbox .ptc dt{color:var(--muted)}
.pg .mbox .ptc dd{margin:0;padding:0}
.pg .mbox .ptc dt{margin:0;padding:0}
.pg .mbox .pst{display:inline-flex;align-items:center;gap:7px}
.pg .mbox .pst i,.pg .mbox .plog li::before{content:"";width:10px;height:10px;border-radius:5px;background:#3fbf7f;flex:none}
.pg .mbox [data-lv="1"] i,.pg .mbox .plog li[data-lv="1"]::before{background:#f0b429}
.pg .mbox [data-lv="2"] i,.pg .mbox .plog li[data-lv="2"]::before{background:#f08a29}
.pg .mbox [data-lv="3"] i,.pg .mbox .plog li[data-lv="3"]::before{background:#ef4444}
.pg .mbox .plog{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
.pg .mbox .plog li{display:flex;align-items:center;gap:8px}
.pg .mbox .plog li span{font-family:var(--font-data,monospace);color:var(--muted);min-width:38px}
.pg .mbox .pmut{color:var(--muted);margin:6px 0 0}
.pg .mbox .plog li[data-lv="a"]::before{background:#6aa9ff}
.pg .mbox .plog li{align-items:flex-start}
.pg .mbox .plog li::before{margin-top:5px}
.pg .mbox .plog q{display:block;color:var(--fg,#e3eaf0);font-style:italic;margin-top:2px}
.pg .mbox .pact{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0 0}
.pg .mbox .pact .btn{min-height:44px;padding:8px 10px;font-size:14px;text-align:center}
.pg .mbox .pact .btn:last-child:nth-child(odd){grid-column:1 / 3}
.pg .mbox .ptc{max-height:70vh;overflow:auto}
.pg .mbox .pdev{margin:12px 0 0;border:1px dashed var(--line);border-radius:10px;padding:8px 10px;font-size:13.5px}
.pg .mbox .pdev summary{cursor:pointer;color:var(--muted)}
.pg .mbox .dhg{display:grid;gap:4px;margin:8px 0 4px}.pg .mbox .dhg small{color:var(--muted);font-size:12px;margin-top:4px}
.pg .mbox .dhg div{display:flex;flex-wrap:wrap;gap:6px}
.pg .mbox .dhg button,.pg .mbox .dhs button{min-height:36px;padding:0 11px;border-radius:9px;border:1px solid var(--line);background:var(--raised);font-size:13px}
.pg .mbox .dhg button.on{background:var(--accent);border-color:var(--accent);color:#160a0d;font-weight:600}
.pg .mbox .dhs{display:flex;align-items:center;gap:8px;margin-top:8px}.pg .mbox .dhs span{flex:1;color:var(--muted);font-size:13px}
.pg .mbox .dhs button{width:40px;padding:0;font-size:18px}.pg .mbox .dhs b{min-width:64px;text-align:center;font-family:var(--mono,monospace);font-size:13.5px}
.pg .mbox .dhn{color:var(--muted);font-size:12px;margin:8px 0 2px}

`;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement('div'); root.id = 'clinic'; root.setAttribute('role', 'main'); document.body.appendChild(root);
  // the clinic's own bar on every screen (the author, 2026-12-15): logo (Training home) · Device clinic · ⋯
  const inVisit = () => screen === 'visit' || screen === 'conclude';
  const sure = () => !inVisit() || confirm('Leave this patient? The visit will not be scored.');
  const bar = window.ECGModBar({
    name: 'Device clinic',
    home: () => { if (sure()) { endVisit(); if (screen !== 'home') home(); leave(); } },
    items: () => [
      ...(inVisit() ? [['Leave this patient', () => { if (sure()) { endVisit(); home(); } }]] : screen !== 'home' ? [['Clinic home', home]] : []),
      ...(DEV.on && !inVisit() && screen !== 'dev' ? [['Developer console', devScreen]] : []),
      ['Training home', () => { if (sure()) { endVisit(); if (screen !== 'home') home(); leave(); } }],
      ['Report a problem', report],
    ],
  });
  bar.id = 'clinicBar';
  const appEl = $('app'); appEl.insertBefore(bar, appEl.firstChild);
  document.body.classList.add('clinic');
  const sizeBar = () => document.documentElement.style.setProperty('--cbar', Math.round(bar.getBoundingClientRect().bottom) + 'px');
  addEventListener('resize', () => requestAnimationFrame(sizeBar)); requestAnimationFrame(sizeBar);
  // Report a problem (the author's testing, and learners later): the same Google Form as Training's reports (site.json
  // reportForm), filled in with what is needed to see the problem again: the case and its seed (a link that replays the same
  // patient), the device as programmed, the test running, the patient's status log and the last 10 s of markers.
  function report() {
    const P = A && A.clinic.programmer, pst = P && P._st, d = pst && pst.last, now = P ? P._t : 0;
    const ver = (document.querySelector('meta[name="version"]') || {}).content || '';
    const site = INAPP ? window.ECGInApp.site : location.href.split(/[?#]/)[0];
    const cfgTxt = (o) => o ? JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)) : '';
    const T = pst && pst.test, mk = P ? P._marks.filter((m) => m.t >= now - 10000).map((m) => `${m.code}${Math.round(m.t - now)}`).join(' ') : '';
    const lines = ['ECG Studio Device clinic: problem report', '',
      `Screen: ${screen}`,
      V ? `Patient: ${V.case.name} (${V.case.id}), seed ${V.seed}, ${V.spec.patient.age}-year-old ${V.spec.patient.sex}` : 'Patient: none',
      V ? `Replay: ${site}?clinic&case=${encodeURIComponent(V.case.id)}&seed=${V.seed}` : '',
      V && V.mon ? `Status: ${STATUS[V.mon.level]}; log: ${V.mon.log.map((e) => `${Math.round(e.t / 1000)}s ${e.text}`).join('; ') || 'none'}` : '',
      T ? `Test: ${T.kind} ${T.phase} ${cfgTxt(T.cfg)}${T.volts !== undefined ? ` at ${T.volts} V` : ''}` : 'Test: none',
      pst && pst.progLog && pst.progLog.length ? `Programmed this visit: ${cfgTxt(pst.progLog)}` : '',
      `Markers, last 10 s (ms before now): ${mk || 'none'}`,
      pst && pst.pend && Object.keys(pst.pend).length ? `Changed, not yet programmed: ${cfgTxt(pst.pend)}` : '',
      d && d.set ? `Device now: ${cfgTxt({ ...d.set, history: undefined })}` : '',
      `Version ${ver}; ${navigator.userAgent}`].filter(Boolean);
    const form = ((document.querySelector('meta[name="report-form"]') || {}).content || '').trim();
    let body = lines.join('\n');
    if (/^https:\/\//.test(form)) {
      if (encodeURIComponent(body).length > 6000) body = lines.filter((l) => !/^Device now: /.test(l)).join('\n');
      if (encodeURIComponent(body).length > 6000) body = body.slice(0, 1800);
      const url = form + encodeURIComponent(body);
      if (INAPP) window.ECGInApp.post('open', { url }); else window.open(url, '_blank', 'noopener');
    } else if (navigator.clipboard) navigator.clipboard.writeText(body).then(() => alert('Report copied: paste it into a message to the author'), () => {});
  }
  function endVisit() { const P = A && A.clinic.programmer; if (P && P.open) P.hide(); if (V && V.busy && A) { A.sim.setDeviceActivity(0); A.sim.setDeviceProvoke(null); V.busy = null; } if (V && V.pvcTimer) { clearInterval(V.pvcTimer); V.pvcTimer = null; } }

  let A = null, screen = 'home';   // (A: window.ECGStudioApp once the simulator is up)
  const show = (html) => { root.hidden = false; root.innerHTML = `<div class="cw">${html}</div>`; root.scrollTop = 0; document.body.classList.remove('clinic-visit'); };
  const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
  function leave() { if (INAPP) window.ECGInApp.go('training'); else location.href = 'app/training.html?prog'; }
  // (two clinics, the author 2026-12-18: Brady (pacemakers: single, dual chamber, CRT-P) and Tachy (ICDs: single, dual
  // chamber, CRT-D), each with its own patients and its own rating. A visit from before the split is a brady one.)
  const CLINICS = { brady: { name: 'Brady clinic', sub: 'Pacemakers: single, dual chamber, CRT-P' }, tachy: { name: 'Tachy clinic', sub: 'Defibrillators: ICD, dual chamber ICD, CRT-D' } };
  const kindOf = (c) => (c.tachy ? 'tachy' : 'brady');
  const visitsOf = (k) => store.visits.filter((v) => (v.clinic || 'brady') === k);
  const rating = (k) => { const v = visitsOf(k).slice(-10); return v.length ? Math.round(v.reduce((a, b) => a + b.score, 0) / v.length) : null; };
  let clinicKind = 'brady';

  function home() {
    screen = 'home'; V = null;
    if (A && A.clinic) A.clinic.device(null);
    const last = store.visits.slice(-8).reverse();
    const card = (k) => { const r = rating(k), n = visitsOf(k).length; return `<button type="button" class="big clin" id="c_${k}"${A ? '' : ' disabled'}><span>${A ? CLINICS[k].name : 'Loading the heart…'}<small>${CLINICS[k].sub}</small></span><em>${r === null ? '–' : r}<small>${n ? `rating · ${n} seen` : 'no visits yet'}</small></em>${owns() ? '' : `<i class="cl">${k === 'tachy' ? 'Rhythm Devices' : freeLeft() > 0 ? 'Free visit today' : 'Next free visit tomorrow'}</i>`}</button>`; };
    show(`${card('brady')}${card('tachy')}<p class="muted">Rating: your last 10 visits in that clinic, out of 100.</p>${owns() ? '' : `<button type="button" class="big sec" id="cUnlock">Unlock Rhythm Devices · ${esc(price())}</button>`}${DEV.on ? `<button type="button" class="big sec" id="cDev"${A ? '' : ' disabled'}>Developer console</button>` : ''}
      <h3>Recent visits</h3>
      ${last.length ? `<div class="list">${last.map((v) => `<div><span>${esc(v.title)}<br><small>${CLINICS[v.clinic || 'brady'].name} · ${new Date(v.t).toLocaleDateString()}</small></span><b>${v.score}</b></div>`).join('')}</div>` : '<p class="muted">No visits yet.</p>'}`);
    on('c_brady', () => startClinic('brady')); on('c_tachy', () => startClinic('tachy')); on('cDev', devScreen);
    if (!owns()) on('cUnlock', () => paywall());
  }
  // (a visit from a clinic's button or Next patient: the free daily Brady visit is counted when it starts)
  function startClinic(k) {
    clinicKind = k;
    if (!owns() && (k === 'tachy' || freeLeft() <= 0)) { paywall(k); return; }
    if (!owns()) { store.free = { d: dayKey(), n: (store.free && store.free.d === dayKey() ? store.free.n : 0) + 1 }; save(); }
    newPatient();
  }
  function paywall(k) {
    screen = 'pay'; V = null; if (A && A.clinic) A.clinic.device(null);
    const web = webStore(), logo = (document.querySelector('.brand .logo') || {}).outerHTML || '';
    const why = k === 'tachy' ? 'The Tachy clinic comes with Rhythm Devices.' : k === 'brady' ? 'Today\'s free visit is done. Next one tomorrow.' : k === 'prog' ? 'The programmer comes with Rhythm Devices.' : '';
    show(`<div class="ch"><button type="button" class="back" id="cBack">‹ Back</button><h2>Rhythm Devices Module</h2></div>
      <div class="pay">
        <div class="payhero">${logo}</div>
        ${why ? `<p class="paywhy">${esc(why)}</p>` : ''}
        <ul class="paylist">
          <li><b>Real clinic visits</b>, start to finish</li>
          <li><b>Brady clinic</b>: pacemakers, CRT-P</li>
          <li><b>Tachy clinic</b>: ICD, CRT-D</li>
          <li><b>The programmer</b> in the simulator</li>
          <li><b>Graded</b>, with a rating per clinic</li>
        </ul>
        <p class="payprice"><b>${esc(price())}</b> one-time purchase</p>
        <button type="button" class="big paybuy" id="cBuy">${web ? esc(appStore().label) : `Unlock Rhythm Devices · ${esc(price())}`}</button>
        <div class="paylinks">${web ? '' : '<button type="button" class="linkish" id="cRestore">Restore purchase</button>'}<button type="button" class="linkish" id="cLater">Not now</button></div>
        <p class="paynote">Free: one Brady clinic visit a day.</p>
      </div>`);
    on('cBack', payBack); on('cLater', payBack); on('cBuy', buyDevices); on('cRestore', restoreDevices);
  }
  // (back from the purchase page: to the simulator when it came from there, else the clinic's home)
  let payFrom = null;
  function payBack() { if (payFrom === 'prog') { payFrom = null; if (INAPP) window.ECGInApp.go('simulator'); else location.href = location.href.split(/[?#]/)[0] + '?prog'; } else home(); }
  function unlockedNow(msg) { if (msg) toastC(msg); if (screen === 'pay') { if (payFrom === 'prog') setTimeout(payBack, msg ? 1200 : 0); else home(); } }
  function buyDevices() {
    if (shop.app) { const b = $('cBuy'); if (b) { b.disabled = true; b.textContent = `Opening ${shop.store}…`; } window.ECGInApp.post('buy', { product: 'devices' }); return; }
    if (webStore()) { const u = appStore().url; if (INAPP) window.ECGInApp.post('open', { url: u }); else window.open(u, '_blank', 'noopener'); return; }
    lset(OWNED_KEY, '1'); unlockedNow('Preview: Rhythm Devices unlocked on this browser');
  }
  function restoreDevices() {
    if (shop.app) { const b = $('cRestore'); if (b) b.disabled = true; window.ECGInApp.post('restore'); return; }
    toastC(ls.get(OWNED_KEY) === '1' ? 'Purchase restored' : 'No purchase found on this browser (preview)');
  }
  function toastC(t) {
    let el = document.getElementById('clinicToast'); if (!el) { el = document.createElement('div'); el.id = 'clinicToast'; document.body.appendChild(el); }
    el.textContent = t; el.className = 'on'; clearTimeout(toastC.h); toastC.h = setTimeout(() => { el.className = ''; }, 2600);
  }

  // ------------------------------------------------------------------ the developer console (the author, 2026-12-17)
  // Every case and combination, to test one scenario at a time with fresh random values; an answer key on the patient
  // card; the visit is not kept in the rating. Shown in a debug build of the app (the shell's dev-unlock marker: 'ents'
  // with dev) or with &dev in the link.
  // (also on the branch previews (raw.githack), a local file (file://; not localhost: the app itself runs there); never on ecgstudio.app without &dev)
  const DEV = { on: /[?&]dev(=|&|$)/.test(location.search) || /(^|\.)githack\.com$|^$/.test(location.hostname) };
  function devScreen() {
    screen = 'dev'; V = null; if (A && A.clinic) A.clinic.device(null);
    const row = (id, name, sub) => `<button type="button" class="devc" data-case="${id}"><span>${esc(name)}<small>${esc(sub)}</small></span><b>›</b></button>`;
    show(`<div class="ch"><button type="button" class="back" id="cBack">‹ Clinic</button><h2>Developer console</h2></div>
      <p class="muted">Each case with new random values. The answer key is on the patient card; these visits are not counted.</p>
      ${['brady', 'tachy'].map((k) => `<h3>${CLINICS[k].name}: cases</h3><div class="devl">${CASES.filter((c) => kindOf(c) === k).map((c) => row(c.id, c.name, c.id)).join('')}</div>`).join('')}
      ${[['chb', 'Combinations: AV block'], ['sss', 'Combinations: sinus node disease'], ['own', 'Combinations: CRT, VVI, AF, early lead problems'], ['icd', 'Combinations: ICD with one pacemaker problem']].map(([fam, h]) => `<h3>${h}</h3><div class="devl">${(fam === 'icd' ? ICD_PAIRS : PAIRS.filter(([a]) => OWN[a].fam === fam)).map(([a, b]) => { const ca = CASES.find((x) => x.id === a), cb = CASES.find((x) => x.id === b); return row(`${a}+${b}`, `${ca.name} + ${cb.name}`, `${a}+${b}`); }).join('')}</div>`).join('')}`);
    on('cBack', home);
    root.querySelectorAll('[data-case]').forEach((b) => { b.onclick = () => newPatient(b.dataset.case); });
  }
  function devKey() {
    const s = V.spec, LP = s.set.leadProps, H = s.set.history || {}, f = (x, d = 2) => (x == null ? '–' : (+x).toFixed(d));
    const amp = H.amp || {};
    return `<details class="card devk" open><summary><b>Answer key</b> <span class="muted">${esc(V.case.id)} · seed ${V.seed}</span></summary>
      <p>${esc(s.truth)}</p>
      <dl class="pt"><dt>Findings</dt><dd>${s.findings.ok.map((x) => esc(FINDINGS[x])).join('; ')}${(s.findings.neutral || []).length ? `<br><small class="muted">also fine: ${s.findings.neutral.map((x) => esc(FINDINGS[x])).join('; ')}</small>` : ''}</dd>
      <dt>Next steps</dt><dd>${s.steps.ok.map((x) => esc(STEPS[x])).join('; ')}${(s.steps.neutral || []).length ? `<br><small class="muted">also fine: ${s.steps.neutral.map((x) => esc(STEPS[x])).join('; ')}</small>` : ''}</dd>
      <dt>Thresholds</dt><dd>A ${f(LP.atrium && LP.atrium.threshold)} V, RV ${f(LP.ventricle && LP.ventricle.threshold)} V at 0.4 ms</dd>
      <dt>Outputs</dt><dd>A ${f(s.set.aOutput && s.set.aOutput.volts)} V, RV ${f(s.set.vOutput.volts)} V${s.set.lvOutput ? `, LV ${f(s.set.lvOutput.volts)} V on ${esc(s.set.lvPacePolarity)} (LV threshold at D1 ${f(LP.lv.threshold)} V)` : ''}</dd>
      <dt>Impedance</dt><dd>A ${f(LP.atrium && LP.atrium.impedance, 0)} Ω, RV ${f(LP.ventricle && LP.ventricle.impedance, 0)} Ω</dd>
      <dt>P / R</dt><dd>${amp.A ? f(amp.A, 1) + ' mV' : 'as the heart gives'} / ${amp.V ? f(amp.V, 1) + ' mV' : 'as the heart gives'}</dd>
      <dt>Traits</dt><dd>${[s.pmSyn ? 'pacemaker syndrome when AV synchrony is lost' : '', s.slowSens ? 'sensitive to slow rates (under 50/min)' : ''].filter(Boolean).join('; ') || 'none'}</dd>
      <dt>Heart</dt><dd>${esc(JSON.stringify(s.heart))}</dd>
      <dt>Programmed</dt><dd>${esc(s.set.mode)} ${s.set.lowerRate}/${s.set.upperTrackRate}${s.set.aSens ? `, A sens ${s.set.aSens}` : ''}${s.set.vSens ? `, RV sens ${s.set.vSens}` : ''}${s.set.vPolarity ? `, RV ${s.set.vPolarity}` : ''}${s.set.pvarp ? `, PVARP ${s.set.pvarp}` : ''}${s.set.sav ? `, AV ${s.set.sav}/${s.set.pav} ms` : ''}${s.set.battery ? `, battery ${s.set.battery.eri ? 'ERI' : s.set.battery.years + ' y'}` : ''}</dd></dl></details>`;
  }
  if (INAPP) window.ECGInApp.listen('ents', (d) => {
    const had = owns();
    shop.app = !!d.billing; shop.dev = !!d.dev; shop.ents = d.ents || {}; shop.prices = d.prices || {}; if (d.store) { shop.store = d.store; shop.account = d.account; }
    if (d && d.dev && !DEV.on) DEV.on = true;
    if (!had && owns()) unlockedNow(screen === 'pay' ? 'Rhythm Devices unlocked. Thank you!' : ''); else if (screen === 'home' || screen === 'pay') (screen === 'pay' ? paywall() : home());
  });
  if (INAPP) window.ECGInApp.listen('bought', (d) => {
    if (d.product !== 'devices') return;
    const b = $('cBuy'); if (b) { b.disabled = false; b.textContent = `Unlock Rhythm Devices · ${price()}`; }
    if (d.ok) unlockedNow('Rhythm Devices unlocked. Thank you!');
    else if (d.pending) toastC(`Payment pending. Rhythm Devices unlocks when ${shop.store} confirms it`);
    else if (!d.cancelled) toastC('The purchase did not go through. Please try again.');
  });
  if (INAPP) window.ECGInApp.listen('restored', () => { const b = $('cRestore'); if (b) b.disabled = false; if (screen === 'pay') { if (owns()) unlockedNow('Purchase restored'); else toastC(`No purchase found for this ${shop.account}`); } });
  // ---- incidental episodes (the author, 2026-12-18): about half the patients have a few short, true high-rate episodes
  // stored (atrial tachycardia, a short run of AF or flutter, a few beats of VT) that need no action: the tech confirms them
  // on the EGM and moves on. Only on a case with no episodes of its own and no arrhythmia during the visit. The recording
  // matches the patient: AV conduction intact, complete heart block (-chb: paced, tracked), a VVI device (-vvi), CRT (af-crt).
  const BENIGN = {
    av: ['svt', 'afs', 'flt', 'nsvt'], chb: ['svt-chb', 'afs-chb', 'flt-chb', 'nsvt-chb'], vvi: ['nsvt-vvi'], crt: ['af-crt'],
  };
  function incidental(spec, seed, cid) {
    const H = spec.set.history, D = H && H.diag; if (!D || D.eps.length || spec.heart.rhythm || spec.noIncidental) return;
    const r = rng(seed ^ 0x2b2b); r(); if (r() >= 0.5) return;
    const b = spec.heart.blocks || {}, chb = b.AVN === 'complete' || b.HIS === 'complete' || b.HIS === 'mobitz2' || b.AVN === 'two-to-one';
    const ctx = spec.type === 'single' || spec.type === 'icd' ? 'vvi' : spec.type === 'crtp' || spec.type === 'crtd' ? 'crt' : chb ? 'chb' : 'av';
    const m = baseMode(spec.set.mode || 'DDD'), msOn = (m === 'DDD' || m === 'VDD' || m === 'AAI-DDD') && spec.set.modeSwitch !== false;
    const kinds = [...new Set([pick(r, spec.benign || BENIGN[ctx]), ...(r() < 0.35 ? [pick(r, spec.benign || BENIGN[ctx])] : [])])], said = [];
    for (const kind of kinds) {
      const k = kind.replace(/-(chb|vvi)$/, ''), n = step(r, 1, 4, 1), base = step(r, 0, 3, 1);
      for (let i = 0; i < n; i++) {
        const ago = step(r, 1, Math.max(2, D.days - 1), 1);
        if (k === 'nsvt') D.eps.push({ type: 'vhr', ago, clip: { kind, base } });
        else if (k === 'svt') D.eps.push({ type: 'ahr', ago, clip: { kind, base } });
        else D.eps.push({ type: 'ms', ago, len: step(r, 10, 90, 1) * 1000, max: k === 'flt' ? step(r, 276, 300, 4) : step(r, 300, 420, 5), clip: { kind: kind.replace('afs', kind === 'afs' ? 'af-av' : 'af'), base } });
      }
      fitClips(r, D.eps, kind);
      const nm = { nsvt: 'non-sustained VT (a few seconds)', svt: 'short runs of atrial tachycardia', afs: 'short runs of AF', flt: 'short runs of atrial flutter', 'af-crt': 'short runs of AF' }[k];
      said.push(`${n} ${nm}`);
      const F = spec.findings, S = spec.steps; F.neutral = F.neutral || []; S.neutral = S.neutral || [];
      F.neutral.push(k === 'nsvt' ? 'nsvt' : k === 'svt' ? 'svt' : 'ahre'); S.neutral.push('holter', ...(k === 'nsvt' ? ['referVT'] : k === 'svt' ? [] : ['anticoag']));
    }
    D.eps.sort((a, b2) => b2.ago - a.ago);
    spec.truth += ` Incidental stored episodes: ${said.join('; ')}. True arrhythmias, brief and infrequent: confirmed on the EGMs, they need no change (mention them in the report).`;
  }
  // (pacing dependence for the brady clinic, the author 2026-12-18: "about 40%, which is what I'm experiencing in clinic").
  // A pacemaker patient in complete AV block (sinus or AF) is made dependent with DEP_P: no junctional escape and at most a
  // slow ventricular one, under 30/min (half have none at all). The finding and the case's own words follow. Cases that
  // decide it themselves (depSet: routine, ERI) and cases that must keep their escape (noDep) are left alone. Its own random
  // numbers, so the rest of a seed's patient is unchanged.
  function dependence(spec, seed) {
    if (!['single', 'dual', 'crtp'].includes(spec.type) || spec.depSet || spec.noDep) return;
    const h = spec.heart, e = h.esc;
    if (!h.blocks || h.blocks.AVN !== 'complete' || !e || (!e.j && !e.v)) return;
    const r = rng(seed ^ 0x2d2d); r();
    if (r() >= DEP_P) return;
    h.esc = { j: 0, v: r() < 0.5 ? 0 : step(r, 20, 28, 4) };
    spec.findings = { ...spec.findings, ok: [...new Set([...spec.findings.ok, 'depend'])], neutral: (spec.findings.neutral || []).filter((x) => x !== 'depend') };
    // (the truth: the sentences that relied on an escape rhythm, then the dependence itself)
    let t = String(spec.truth)
      .replace(/\(pauses until the escape rhythm(, the dizzy spells)?\)/g, (x, d) => `(pauses with no escape rhythm to fill them${d ? ': the dizzy spells' : ''})`)
      .replace(/the heart runs on its slow escape rhythm again \(dizzy, tired\)/, 'the ventricles are left with almost no rhythm of their own (near-faints: this patient is pacing dependent, so this is urgent)')
      .replace(/the ventricles are often left to the escape rhythm/, 'the ventricles are often left without a beat')
      .replace(/with a slow, mostly blocked ventricular response \(escape about \d+\/min\)/, 'with every beat blocked at the AV node and no escape rhythm faster than 30/min')
      .replace(/\(escape about \d+\/min\)/, '(no escape rhythm faster than 30/min)');
    if (!/pacing dependent/.test(t)) t += ` The patient is pacing dependent: no escape rhythm faster than 30/min${h.esc.v ? ` (a ventricular escape at about ${h.esc.v}/min)` : ''}, so pacing must never stop — care with threshold tests and with anything that inhibits pacing.`;
    spec.truth = t;
  }
  // ---- pacing dependence in the Tachy clinic (Round 108, the author 2026-12-31: "use the same dependency ratio for tachy
  // patients. Allow for no escape rhythms on dependent patients"). About 20% of its patients: ICD_DEP_P of those in a case
  // that can be one (9 of 14: not the fast AF and sinus tachycardia cases, which need the patient's own conduction, nor T-wave
  // oversensing and the far-field R case, whose stories are about their own beats on exertion). A single chamber ICD:
  // permanent AF in complete AV block, VVIR 60; a dual chamber one or a CRT-D: sinus rhythm in complete AV block, tracked.
  // The escape as in the Brady clinic: none in half of them, a ventricular one at 20–28/min in the others. Their stored
  // episodes are recorded with paced beats (kinds '-dep', 'vtl-chb').
  const ICD_DEP = ['icdVt', 'icdVf', 'icdAtp', 'icdMon', 'icdMyo', 'icdFx', 'icdDualVt', 'icdDualZone', 'crtdZone'], ICD_DEP_P = 0.31;
  // (?clinic&dep=1 or 0: every such patient dependent, or none, for previews and checks)
  function icdDependent(c, seed, q) {
    if (!ICD_DEP.includes(c.id.split('+')[0])) return false;
    if (/^[01]$/.test(q.get('dep') || '')) return q.get('dep') === '1';
    const r = rng(seed ^ 0x2d2d); r(); return r() < ICD_DEP_P;
  }
  function icdDependence(spec, id, seed) {
    const r = rng(seed ^ 0x2d2d); r(); r();   // (going on from the draw that chose the patient: a seed of its own came out linked to it, and no dependent patient was without an escape)
    const h = spec.heart, S = spec.set, D = S.history.diag, single = spec.type === 'icd', LV = S.leadProps.ventricle, p = spec.patient;
    const say = (o, k, a, b) => { o[k] = String(o[k]).replace(a, () => b); };
    h.blocks = { ...(h.blocks || {}), AVN: 'complete' }; h.esc = { j: 0, v: r() < 0.5 ? 0 : step(r, 20, 28, 4) };
    if (single) h.rhythm = 'af';
    S.lowerRate = 60; if (single) S.mode = 'VVIR';
    p.indication += single ? (r() < 0.5 ? '; permanent atrial fibrillation, AV node ablated' : '; permanent atrial fibrillation with complete heart block') : '; complete heart block';
    // the device's memory: paced on nearly every beat, and the episodes with paced beats around them
    for (const e of D.icdEps) e.kind += '-dep';
    for (const e of D.eps) if (/^vtl(-va)?$/.test(e.clip.kind)) e.clip.kind = 'vtl-chb';
    if (spec.type !== 'crtd') { const d = diagFor(r, { days: D.days, sinus: single ? [40, 90] : [56, 112], lower: 60, aPaced: single ? 0 : step(r, 0.03, 0.12, 0.01), vPaced: step(r, 0.98, 0.995, 0.005) }); D.hist = d.hist; D.pct = d.pct; }
    if (id === 'icdVt') say(spec, 'truth', "quite unlike the patient's own beats", 'quite unlike the paced beats after it');
    if (id === 'icdMyo') {
      LV.myo.len = step(r, 1800, 2400, 200);   // (during the visit: a pause that is felt, not a faint)
      p.reason = p.reason.replace('A shock while lifting boxes at work, wide awake. It happened once before while doing press-ups.', 'Passed out while lifting boxes at work and came round with a shock. Nearly fainted once before while doing press-ups.');
      say(spec, 'truth', ", with the patient's own beats visible through it — pectoral", ', and lead II no ventricular beat until the noise stops or the shock comes, because noise sensed as R waves also holds back the pacing: that is why the patient fainted. These are pectoral');
    }
    if (id === 'icdFx') {
      LV.ringFx.lose = 0.12;   // (during the visit; about half in the stored episodes, the evening it broke)
      p.reason = p.reason.replace('Shocks in one evening, sitting still and feeling well, with a whining noise from the device in between.', 'Fainted several times in one evening, sitting still, with shocks and a whining noise from the device in between.');
      say(spec, 'truth', ", and the patient's own beats still marching through underneath: the lead is sensing its own fracture, not a rhythm.", ', and lead II long pauses with no ventricular beat: the lead is sensing its own fracture, not a rhythm. The noise also holds back the pacing, and some pulses are lost at the break, so this patient faints.');
      say(spec, 'truth', 'Nothing is wrong with the heart. ', '');
      say(spec, 'truth', '(the patient should not be left alone and unmonitored)', '(this patient must be admitted, on a monitor and with temporary pacing ready, and the lead replaced at once)');
    }
    spec.findings.ok = [...new Set([...spec.findings.ok, 'depend'])]; spec.findings.neutral = (spec.findings.neutral || []).filter((x) => x !== 'depend');
    if (single) { spec.findings.neutral.push('permAF'); spec.steps.neutral = [...(spec.steps.neutral || []), 'anticoag']; }
    spec.truth += ` The patient is pacing dependent: ${single ? 'permanent atrial fibrillation' : 'sinus rhythm'} in complete heart block with no escape rhythm${h.esc.v ? ` faster than 30/min (a ventricular escape at about ${h.esc.v}/min)` : ' at all'}, so pacing must never stop — care with threshold tests and with anything that inhibits pacing.`;
    const goal = spec.goal;
    spec.goal = (f, res) => {
      const g = goal(f, res), m = baseMode(f.mode);
      if (!(PACES[m] || '').includes('V')) return { ok: false, harm: true, why: `${f.mode} does not pace the ventricles, and this patient has no rhythm of their own to fall back on.` };
      if (f.lowerRate < 50) return { ok: false, why: `Lower rate ${f.lowerRate}/min: this patient is paced on every beat, so that is the rate they would live at.` };
      if (spec.type === 'icdDual') { const a = goalAvBlock(f); if (!a.ok) return a; }
      return g;
    };
  }
  function newPatient(force) {
    // (?clinic&case=rvThr: one case, for previews and checks; &seed=N: the same patient again, as in a problem report)
    const pickId = typeof force === 'string' ? force : null;   // (the developer console's choice: always new random values)
    const q = new URLSearchParams(location.search), seed = ((!pickId && +q.get('seed')) || (Date.now() ^ Math.floor(Math.random() * 1e9))) >>> 0, r = rng(seed);
    // (variety, the author 2026-12-16: not one of the last two cases seen)
    const recent = visitsOf(clinicKind).slice(-2).map((v) => v.id), mine = CASES.filter((x) => x.level === 1 && kindOf(x) === clinicKind), pool = mine.filter((x) => !recent.includes(x.id));
    // (one patient in four is a combination of two simpler problems, once three visits are done; ?case=eri+ahre picks one)
    const qc = (pickId || q.get('case') || '').trim(), cp = /[+ ]/.test(qc) ? combo(...qc.split(/[+ ]+/)) : null;   // (a '+' in a link arrives as a space)
    const pairs = (clinicKind === 'brady' ? PAIRS : ICD_PAIRS).filter((p) => !recent.includes(p.join('+')));
    // (a battery or wound problem goes with almost anything: those pairs at half weight, so they do not crowd out the rest)
    const wpick = (a) => { const w = a.map((p) => (OWN[p[1]].fam === '*' ? 0.5 : 1)); let x = r() * w.reduce((s, v) => s + v, 0); for (let i = 0; i < a.length; i++) { x -= w[i]; if (x < 0) return a[i]; } return a[a.length - 1]; };
    const any = visitsOf(clinicKind).length >= 3 && r() < 0.25 && pairs.length ? combo(...wpick(pairs)) : pick(r, pool.length ? pool : mine);
    const c = cp || CASES.find((x) => x.id === qc) || any, dep = icdDependent(c, seed, q), spec = c.make(r, dep);
    if (c !== any) clinicKind = kindOf(c);   // (a named case: its own clinic)
    spec.type = spec.type || 'dual';
    incidental(spec, seed, c.id);
    dependence(spec, seed); if (dep) icdDependence(spec, c.id.split('+')[0], seed);
    if (spec.set.history) spec.set.history.months = spec.patient.months;   // (the trends' time axis: implant to today)
    // (the author, 2026-12-17: the sensed P and R vary from patient to patient, down to the usual lower limits: P 1.5–4 mV,
    // R 5–15 mV; a case that sets its own lead gain keeps it. The engine's heart gives about P 2.1 mV, R 12 mV at the RV apex
    // and 13.5 mV at the septum. Its own random numbers, so the rest of a seed's patient is unchanged)
    { const r2 = rng(seed ^ 0x3c3c); r2(); r2(); const LP = spec.set.leadProps, sites = spec.leads || {}, amp = {};
      if (LP.atrium && LP.atrium.gain === undefined && !sites.A && !spec.heart.rhythm) {   // (not with AF or an atrial tachycardia: their small waves must stay sensed as the case planned)
        amp.A = step(r2, 1.5, 4, 0.1); LP.atrium.gain = amp.A / 2.11; }
      if (LP.ventricle && LP.ventricle.gain === undefined && !sites.V) { amp.V = step(r2, 5, 15, 0.5); LP.ventricle.gain = amp.V / 12; }
      const H = spec.set.history; if (H) H.amp = { ...amp, ...(H.amp || {}) }; }
    const sex = r() < 0.5 ? 'woman' : 'man', ages = spec.patient.ages || [58, 88], age = step(r, ages[0], ages[1], 1);   // (ages: a story that needs a younger patient, Round 75)
    // (the author, 2026-12-17: some patients feel AV dissociation (pacemaker syndrome) and some do not tolerate slow rates;
    // a case can set either. Their own random numbers, so the rest of a seed's patient is unchanged)
    { const r3 = rng(seed ^ 0x7171); r3();
      if (spec.pmSyn === undefined) spec.pmSyn = spec.heart.rhythm !== 'af' && r3() < 0.35;
      if (spec.slowSens === undefined) spec.slowSens = spec.type === 'crtp' || spec.type === 'crtd' || r3() < (age >= 80 ? 0.45 : 0.25); }
    spec.patient = { ...spec.patient, age, sex, device: spec.type === 'crtp' ? 'CRT pacemaker (CRT-P)' : spec.type === 'crtd' ? 'CRT defibrillator (CRT-D)' : spec.type === 'icd' ? 'Single chamber ICD (RV defibrillation lead)' : spec.type === 'icdDual' ? 'Dual chamber ICD (atrial and RV defibrillation leads)' : spec.type === 'single' ? 'Single chamber pacemaker (RV lead)' : 'Dual chamber pacemaker', implanted: monthsAgo(spec.patient.months) };
    // the answers offered: the right ones, the case's neutral ones, and a few others, mixed
    const offer = (key, POOL) => shuffle(r, [...new Set([...key.ok, ...(key.neutral || []), ...shuffle(r, Object.keys(POOL).filter((x) => !key.ok.includes(x) && !(key.neutral || []).includes(x))).slice(0, 3)])]);
    V = { case: c, spec, seed, dev: !!pickId, opts: { findings: offer(spec.findings, FINDINGS), steps: offer(spec.steps, STEPS) }, picks: { findings: [], steps: [] }, res: null };
    screen = 'patient';
    show(`<div class="ch">${V.dev ? '<button type="button" class="back" id="cBack">‹ Console</button>' : ''}<h2>New patient</h2></div>
      <div class="card">${patientDl()}</div>
      <button type="button" class="big" id="cGo">Interrogate</button>${V.dev ? devKey() : ''}`);
    on('cGo', interrogate); on('cBack', devScreen);
  }
  function patientDl() {
    const p = V.spec.patient;
    return `<dl class="pt"><dt>Patient</dt><dd>${p.age}-year-old ${p.sex}</dd><dt>Device</dt><dd>${esc(p.device)}, implanted ${p.implanted}</dd><dt>Indication</dt><dd>${esc(p.indication)}</dd><dt>Today</dt><dd>${esc(p.reason)}</dd>${says() ? `<dt>Says</dt><dd><q>${esc(says())}</q></dd>` : ''}</dl>`;
  }
  // (the patient's own words, on the card: "Ask about symptoms" went, the author 2026-12-18)
  function says() { return V.spec.say || V.case.id.split('+').map((id) => SAY[id]).filter(Boolean).join(' '); }

  // ------------------------------------------------------------------ the patient's status during the visit
  // From the heart itself: the time since the last ventricular activation (any beat: own, escape or captured) and the
  // ventricular rate over the last 10 s. Seated, an asystolic pause of 3 s is felt, 6 s greys out, 10 s or more is syncope;
  // a rate under 40/min for 10 s makes them lightheaded (the author, 2026-12-16: was under 35/min for 15 s). After an episode they recover for a while (longer after fainting).
  const STATUS = ['Feels well', 'Lightheaded', 'About to faint', 'Fainted'];
  const PAUSE = [0, 3000, 6000, 10000];
  function monitor() {
    const S = A && A.sim; if (!V || screen !== 'visit' || !S || !V.mon) return;
    const M = V.mon, t = S.t; if (t < M.t0) { M.t0 = t; return; }
    const vs = (S.log && S.log.vent) || [], last = vs.length ? Math.max(vs[vs.length - 1].on, M.t0) : M.t0, gap = t - last;
    let lv = 0; for (let i = 3; i > 0; i--) if (gap >= PAUSE[i]) { lv = i; break; }
    // (under 40/min over the last 10 s, outside an episode or while recovering from one: counted from the heartbeat's return)
    const since = M.recovering ? M.backAt : M.level ? (M.slowEp ? -Infinity : Infinity) : (M.calmAt || M.t0);   // (a slow-rate episode lasts while the rate stays slow)
    // (a patient sensitive to slow rates, spec.slowSens (the author, 2026-12-17: some do not tolerate a lower rate of 30,
    // even with an escape rhythm at 40–46): lightheaded under 50/min after 6 s, about to faint under 40/min)
    const sens = V.spec.slowSens, win = sens ? 6000 : 10000;
    if (!lv && t - since > win) {
      const w = vs.filter((v) => v.on > t - win), iv = w.length < 2 ? Infinity : (w[w.length - 1].on - w[0].on) / (w.length - 1);
      if (iv > (sens ? 1200 : 1500)) lv = sens && iv > 1500 ? 2 : 1;
    }
    // A new pause or a slow rate while recovering starts a new episode (the author, 2026-12-17: stopping the pacing again
    // while coming round left them 'Coming round'); the recovery after it is at least as long as the one it interrupted.
    if (lv && M.recovering) { M.peak = Math.max(M.peak || 0, M.level); M.level = 0; M.recovering = false; M.recUntil = 0; }
    actTick(t, vs); symptoms(t, vs);
    if (lv) { M.gap = Math.max(M.gap || 0, gap); if (!M.epStart) M.epStart = t; }
    const P = A.clinic.programmer, T0 = P && P._st && P._st.test, test = T0 && T0.phase === 'run' ? { kind: T0.kind, ch: T0.cfg && T0.cfg.ch } : null;
    const during = test ? ({ thr: 'threshold', sense: 'sensing', imp: 'impedance', lvauto: 'LV vector' }[test.kind] || '') + ' test' : '';
    if (test && test.kind === 'thr' && /^A(AI|OO)$/.test(T0.cfg.mode) && V.spec.heart.blocks && V.spec.heart.blocks.AVN === 'complete' && !M.unpaced) M.unpaced = T0.cfg.mode;
    if (lv > M.level) {
      M.level = lv; M.worst = Math.max(M.worst, lv); M.slowEp = gap < PAUSE[1];
      M.log.push({ t: t - M.t0, lv, text: `${STATUS[lv]}${gap >= 2000 ? ` (no heartbeat for ${(gap / 1000).toFixed(0)} s)` : ' (slow heart rate)'}${during ? `, during the ${test.ch === 'A' ? 'atrial ' : test.ch === 'V' ? 'RV ' : ''}${during}` : ''}` });
      if (lv > (M.worstEv ? M.worstEv.lv : 0)) M.worstEv = { lv, slow: gap < PAUSE[1], during: during && `${test.ch === 'A' ? 'atrial ' : test.ch === 'V' ? 'RV ' : ''}${during}` };
      M.recUntil = 0;
    } else if (!lv && M.level) {
      const pk = Math.max(M.level, M.peak || 0);
      if (!M.recUntil) { M.recUntil = t + (pk === 3 ? 45000 : pk === 2 ? 25000 : 12000); M.backAt = t; M.log.push({ t: t - M.t0, lv: 1, text: pk === 3 ? 'Coming round: heartbeat back' : M.slowEp && M.level === 1 ? 'Heart rate back up, recovering' : 'Heartbeat back, recovering' }); M.recovering = true; }
      else if (t >= M.recUntil) { M.level = 0; M.peak = 0; M.calmAt = t; M.recovering = false; M.recUntil = 0; M.epStart = 0; M.log.push({ t: t - M.t0, lv: 0, text: 'Feels well again' }); }
    }
  }
  setInterval(monitor, 200);
  // ---- the patient's other symptoms (the author, 2026-12-17), beside the pauses and slow rates: each shows as the status
  // while it lasts (when nothing worse is going on) and goes into the visit's log when it starts.
  //  - Phrenic nerve stimulation: LV pulses at or above the phrenic threshold (src/device.js counts them, counters.PNS): the
  //    diaphragm twitches with each beat, hiccups.
  //  - Pacemaker syndrome (spec.pmSyn, some patients with their own atrial rhythm): after 10 s of the ventricles beating
  //    out of step with the atria (VVI pacing over sinus rhythm, a lead in the wrong chamber): lightheaded, pounding in
  //    the neck; it settles 5 s after AV synchrony returns. Worse with retrograde conduction (the atria just after the QRS).
  //  - On the walk: short of breath when the rate has not risen above 85/min after 15 s (chronotropic incompetence, no
  //    rate response, false mode switches, a fixed rate); fine otherwise.
  const SYM = {
    pns: ['Hiccups', 'Hiccups: the diaphragm twitching with each LV pulse (phrenic nerve stimulation)', 'My stomach keeps jumping, like hiccups, with every heartbeat.'],
    pms: ['Pounding in the neck', 'Lightheaded with a pounding in the neck: the atria beating out of step with the ventricles (pacemaker syndrome)', 'I feel woozy, and there is a pounding in my neck and a fullness in my head.'],
    sob: ['Short of breath', 'Short of breath on the walk: the heart rate is not rising', 'I need to slow down, I am out of breath.'],
  };
  function symptoms(t, vs) {
    const M = V.mon, P = A.clinic.programmer, Ld = P && P._st && P._st.last, on = {};
    // phrenic stimulation: an LV pulse counted in the last 2.5 s
    const pn = Ld && Ld.counters ? Ld.counters.PNS || 0 : 0;
    if (M.pnsN === undefined || pn < M.pnsN) M.pnsN = pn;
    if (pn > M.pnsN) { M.pnsAt = t; M.pnsN = pn; }
    if (M.pnsAt && t - M.pnsAt < 2500) on.pns = true;
    // AV dissociation: most ventricular beats of the last 8 s without an atrial activation 60–300 ms before them
    if (V.spec.pmSyn && V.spec.heart.rhythm !== 'af') {
      const as = (A.sim.log && A.sim.log.atrial) || [], w = vs.filter((v) => v.on > t - 8000);
      const sync = w.filter((v) => as.some((a) => a.on >= v.on - 300 && a.on <= v.on - 60)).length;
      const dis = w.length >= 4 && sync / w.length < 0.5;
      if (dis) { if (!M.disFrom) M.disFrom = t; M.syncFrom = 0; } else { if (!M.syncFrom) M.syncFrom = t; if (t - M.syncFrom > 5000) M.disFrom = 0; }
      if (M.disFrom && t - M.disFrom > 10000) on.pms = true;
    }
    const B = V.busy; if (B && B.k === 'walk' && t - (B.until - 40000) > 15000 && B.peak && B.peak < 85) on.sob = true;
    // (logged when it starts, once in 30 s: a symptom coming and going beat to beat is one entry)
    M.symAt = M.symAt || {};
    for (const k in SYM) if (on[k] && !(M.sym || {})[k] && !(t - (M.symAt[k] || -1e9) < 30000)) { M.symAt[k] = t; M.log.push({ t: t - M.t0, lv: 'a', text: SYM[k][1], say: SYM[k][2] }); }
    for (const k in on) M.symAt[k] = t;
    M.sym = on;
  }
  // ------------------------------------------------------------------ the patient's actions (the author, 2026-12-17)
  // Ask about symptoms, arm exercise (pressing the palms together: myopotentials), a deep breath and cough (a broken
  // conductor flexes), a walk in the corridor (the sinus rate rises unless the sinus node is diseased; the rate-responsive
  // sensor is active) and the wound check (the first visits after implant). Each reply goes into the visit's log.
  const SAY = {
    routine: 'I feel well. No dizziness, no palpitations.',
    rvThr: 'Fine, thank you. The wound healed quickly.',
    rvPace: 'A bit more breathless on the stairs this year than last.',
    highOut: 'I feel well, thank you.',
    ahre: 'Now and then my heart flutters for a few minutes, mostly in the evenings.',
    eri: 'I feel well.', battDrop: 'I feel well.',
    lowRate: 'Less tired since the anaemia was treated, but I lie awake feeling my heart beat. My watch shows the same rate day and night.',
    raThr: 'I get tired going up hills, more than a few months ago.',
    aUnder: 'Sometimes I feel a thump in my neck.',
    msOff: 'My heart races at times, fast and regular, and I get breathless.',
    permAF: 'I get breathless on the stairs. My heart never seems to speed up.',
    msRate: 'My heart has been racing on and off for weeks. It is fast now.',
    pmt: 'Every so often my heart suddenly races, then it stops on its own a few minutes later.',
    rvFx: 'I nearly fainted at the gym last week, lifting weights.',
    myo: 'When I carry the shopping or hang out the washing I go dizzy.',
    aDislodge: 'I have been tired since the operation, and something pulses in my neck.',
    vUnder: 'I feel fine. Now and then a skipped beat.',
    aFx: 'My heartbeat goes irregular and fluttery, more when I reach up to a shelf or cough.',
    perf: 'I feel fine. Last week my sight went blurred in one eye for about ten minutes, then cleared.',
    vDislodge: 'I am dizzy again, like before the pacemaker, and so tired.',
    swap: 'Since the new box went in I feel worse: tired, and dizzy when I stand up.',
    chrono: 'At rest I am fine, but walking uphill my legs go heavy and I run out of breath.',
    svt: 'Now and then a flutter in my chest for a few seconds, then it stops.',
    ffr: 'When I walk fast I suddenly get breathless, as if the pacemaker stops helping. At rest I am fine.',
    crt: 'Much better since the new pacemaker. I can walk to the shops again.',
    crtPns: 'I have had hiccups since the operation. They never stop, and they are worse when I lie down.',
    crtLoc: 'I was better after the operation, but this last month the breathlessness is back and my ankles are swelling.',
    nsvt: 'Once last month my heart pounded fast for a few seconds and I felt light-headed.',
    crtAv: 'I was so much better after the operation, but for a few months now I get breathless again with the housework.',
    crtUtr: 'Sitting down I am fine. But walking briskly or on the stairs I run out of breath, worse than I expected.',
    crtPvc: 'My heart keeps skipping and thumping, most of the day. And I am more tired again.',
    crtAf: 'My pulse is all over the place and I am breathless with everything for weeks now.',
    ddiBack: 'I feel a pulsing in my neck at times, and I tire easily. The palpitations I had before have gone since the ablation.',
    vviPms: 'Since the pacemaker I feel worse: a pounding in my neck, tired, light-headed when I stand up. At least I have not fainted again.',
  };
  const WOUND = {
    healed: 'A well-healed scar. The device sits comfortably under the skin: no redness, swelling or tenderness.',
    healing: 'Healing well: the scar is closed and dry, with no redness, swelling or tenderness.',
  };
  const ACTS = [['arm', 'Arm exercise'], ['cough', 'Deep breath and cough'], ['walk', 'Walk in the corridor'], ['wound', 'Check the wound']];
  const nowSet = () => { const P = A && A.clinic.programmer, d = P && P._st && P._st.last; return (d && d.set) || V.spec.set; };
  function actLog(text, say) { const M = V.mon; M.log.push({ t: A.sim.t - M.t0, lv: 'a', text, say }); }
  function act(k) {
    if (!V || screen !== 'visit' || !V.mon || V.busy) return;
    const s = V.spec;
    V.acts = V.acts || {}; V.acts[k] = true;
    if (k === 'wound') actLog('Checked the wound', s.wound || (s.patient.months <= 3 ? WOUND.healing : WOUND.healed));
    else if (k === 'arm' || k === 'cough') {
      const ms = k === 'arm' ? 6000 : 5000; A.sim.setDeviceProvoke(k, ms);
      actLog(k === 'arm' ? 'Arm exercise: pressing the palms together for 6 s' : 'Deep breaths and a cough');
      // (the reply follows what the heart did, the author 2026-12-19: noise on the lead matters only when it stops the
      // pacing the patient needs; with their own rhythm underneath, nothing is felt. Measured at the end, actTick)
      const vs0 = (A.sim.log && A.sim.log.vent) || [];
      const iv = vs0.slice(-7).map((v, i, a) => (i ? v.on - a[i - 1].on : 0)).slice(1).sort((a, b) => a - b), usual = iv.length ? iv[iv.length >> 1] : 1000;
      V.busy = { k, until: A.sim.t + ms, t0: A.sim.t, last: vs0.length ? vs0[vs0.length - 1].on : A.sim.t, usual };
    } else if (k === 'walk') {
      const base = s.heart.rate || 72, slow = /^Sick sinus/.test(s.patient.indication);   // (a diseased sinus node barely speeds up)
      if (!s.heart.rhythm) A.sim.setRate(Math.min(118, base + (slow ? 6 : 38)));
      A.sim.setDeviceActivity(1);
      actLog('Walking in the corridor (about 40 s)');
      V.busy = { k, until: A.sim.t + 40000, base, peak: 0 };
    }
    // (the author, 2026-12-18: an action given, the patient card closes so the EGM shows; the patient bar says what the
    // patient is doing, then their answer. The wound check stays open: its finding is read on the card)
    V.said = null;
    if (k !== 'wound') { const mo = document.querySelector('.pg #pgModal'); if (mo && mo.querySelector('.ptc')) mo.hidden = true; }
    refreshPat();
  }
  // (each monitor tick: the walk's peak rate, and the end of an action)
  function actTick(t, vs) {
    const B = V.busy; if (!B) return;
    if (B.k === 'walk') { const w = vs.filter((v) => v.on > t - 5000); if (w.length >= 3) B.peak = Math.max(B.peak, Math.round(60000 * (w.length - 1) / (w[w.length - 1].on - w[0].on))); }
    if (t < B.until) return;
    if (B.k === 'walk') {
      if (!V.spec.heart.rhythm) A.sim.setRate(B.base); A.sim.setDeviceActivity(0);
      const say = (V.spec.walkSay && V.spec.walkSay(nowSet())) || (B.peak < 85 ? 'I had to slow down: out of breath, and my legs felt heavy.' : 'That was fine, no trouble.');
      actLog(`Back from the walk: the pulse reached about ${B.peak}/min`, say); V.said = { txt: say, until: t + 8000 };
    } else {
      // the longest time without a ventricular beat during the action (and the 1.5 s after it, to catch a pause that ends late)
      let last = B.last, gap = 0; for (const v of vs) if (v.on > B.t0) { gap = Math.max(gap, v.on - last); last = v.on; }
      if (!B.off) { B.off = true; A.sim.setDeviceProvoke(null); }
      if (t < B.until + 1500 && t - last < 3000) return;   // (wait a moment for the beat after the noise)
      gap = Math.max(gap, t - last);
      const M = V.mon, felt = M.log.some((e) => typeof e.lv === 'number' && e.lv >= 1 && /^(Lightheaded|About|Fainted)/.test(e.text) && e.t + M.t0 >= B.t0);
      const reply = gap >= 3000 ? (B.k === 'arm' ? 'That made me feel dizzy, like when I carry the shopping.' : 'My heart seemed to stop for a moment then, and I went dizzy.')
        : felt ? 'I went a bit light-headed then.' : gap >= Math.max(1500, 1.6 * B.usual) ? 'I think my heart skipped a beat then.' : 'Nothing unusual.';
      actLog('Done', reply); V.said = { txt: reply, until: t + 8000 };
    }
    V.busy = null; refreshPat();
  }
  // (the patient sheet, when open, follows the visit: status, log and the actions)
  function refreshPat() { const el = document.querySelector('.pg .mbox .ptc'); if (!el || !window.ECGClinic) return; const h = window.ECGClinic.patientHtml(); if (!h || h === el._h) return; const y = el.scrollTop, op = [...el.querySelectorAll('details.pdev')].map((d) => d.open); el.outerHTML = h; const n = document.querySelector('.pg .mbox .ptc'); if (n) { n._h = h; n.scrollTop = y; n.querySelectorAll('details.pdev').forEach((d, i) => { if (op[i]) d.open = true; }); } }
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-pact]'); if (b) act(b.dataset.pact); });
  // ---- the developer console's heart controls (the author, 2026-12-17): the underlying rhythm changed live during a
  // developer visit, to test a scenario's device behaviour (pacing, tracking, mode switch, escape rhythms) on demand
  const DH = {
    rhythm: [['sinus', 'Sinus'], ['af', 'AF'], ['flutter', 'Flutter'], ['ectopic', 'Atrial tach']],
    av: [['', 'Normal'], ['first', '1st degree'], ['wenckebach', 'Wenckebach'], ['mobitz2', 'Mobitz II'], ['complete', 'Complete']],
    bb: [['', 'None'], ['LBB', 'LBBB'], ['RBB', 'RBBB']],
  };
  function devHeart() {
    if (V.dh) return V.dh;
    const h = V.spec.heart, b = h.blocks || {}, av = b.AVN === 'complete' || b.HIS === 'complete' ? 'complete' : b.HIS && (b.HIS === 'mobitz2' || b.HIS[0] === 'mobitz2') ? 'mobitz2' : b.AVN === 'wenckebach' ? 'wenckebach' : b.AVN === 'first' ? 'first' : '';
    return (V.dh = { rhythm: h.rhythm || 'sinus', rate: h.rate || 72, av, bb: b.LBB ? 'LBB' : b.RBB ? 'RBB' : '', j: h.esc && h.esc.j != null ? h.esc.j : 48, v: h.esc && h.esc.v != null ? h.esc.v : 32, hf: !!h.hf });
  }
  function devHeartApply(rhythmToo) {
    const d = devHeart(), L = A.learn, base = { ...(V.spec.heart.blocks || {}) };
    for (const k of ['AVN', 'HIS', 'LBB', 'RBB']) delete base[k];
    if (d.av === 'mobitz2') base.HIS = ['mobitz2', { n: 2 }]; else if (d.av) base.AVN = d.av;
    if (d.bb) base[d.bb] = 'complete';
    if (rhythmToo) L.rhythm(d.rhythm, { rate: d.rhythm === 'sinus' || d.rhythm === 'ectopic' ? d.rate : undefined });
    else if (d.rhythm === 'sinus' || d.rhythm === 'ectopic') L.rate(d.rate);
    L.block(Object.keys(base).length ? base : null); L.escape({ j: d.j, v: d.v }); A.sim.setHeartFailure(d.hf);
    refreshPat();
  }
  function devHeartHtml() {
    const d = devHeart(), chip = (k, v, n) => `<button type="button" class="${String(d[k]) === String(v) ? 'on' : ''}" data-dh="${k}" data-v="${v}">${n}</button>`;
    const step = (k, n, unit) => `<div class="dhs"><span>${n}</span><button type="button" data-dh="${k}" data-v="-5" aria-label="${n} down">−</button><b>${d[k] ? d[k] + unit : 'none'}</b><button type="button" data-dh="${k}" data-v="+5" aria-label="${n} up">+</button></div>`;
    return `<details class="pdev"><summary>Underlying rhythm (developer)</summary>
      <div class="dhg"><small>Rhythm</small><div>${DH.rhythm.map(([v, n]) => chip('rhythm', v, n)).join('')}</div>
      <small>AV conduction</small><div>${DH.av.map(([v, n]) => chip('av', v, n)).join('')}</div>
      <small>Bundle branch</small><div>${DH.bb.map(([v, n]) => chip('bb', v, n)).join('')}${chip('hf', !d.hf, d.hf ? 'Heart failure ✓' : 'Heart failure')}</div></div>
      ${d.rhythm === 'sinus' || d.rhythm === 'ectopic' ? step('rate', d.rhythm === 'sinus' ? 'Sinus rate' : 'Atrial rate', '/min') : ''}${step('j', 'Junctional escape', '/min')}${step('v', 'Ventricular escape', '/min')}
      <p class="dhn">Changes the heart now; the case's answer key stays the same.</p></details>`;
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-dh]'); if (!b || !V || !V.dev || screen !== 'visit') return;
    const d = devHeart(), k = b.dataset.dh, v = b.dataset.v;
    if (k === 'rate' || k === 'j' || k === 'v') { const lim = k === 'rate' ? [30, 180] : k === 'j' ? [0, 70] : [0, 45]; d[k] = Math.max(lim[0], Math.min(lim[1], Math.round((d[k] + (+v)) / 5) * 5)); devHeartApply(false); }
    else if (k === 'hf') { d.hf = v === 'true'; devHeartApply(false); }
    else { const r = k === 'rhythm' && d.rhythm !== v; d[k] = v; devHeartApply(r); }
  });
  setInterval(() => { if (V && screen === 'visit' && document.querySelector('.pg .mbox .ptc')) refreshPat(); }, 1000);
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function statusNow() {
    if (!V || screen !== 'visit' || !V.mon) return null;
    const M = V.mon, p = V.spec.patient;
    const sk = !M.level && M.sym ? ['pms', 'pns', 'sob'].find((k) => M.sym[k]) : null;
    // (an action under way: what the patient is doing; just done: their answer, for 8 s)
    const B = V.busy, doing = B ? (B.k === 'walk' ? `Walking · ${Math.max(0, Math.ceil((B.until - A.sim.t) / 1000))} s` : B.k === 'arm' ? 'Arm exercise' : 'Breath and cough') : null;
    const said = !B && V.said && A.sim.t < V.said.until ? `“${V.said.txt}”` : null;
    if (sk) return { line: `${p.age}-year-old ${p.sex}`, label: (doing && sk !== 'sob' ? doing + ' · ' : '') + SYM[sk][0], level: 1 };
    return { line: `${p.age}-year-old ${p.sex}`, label: M.recovering && M.level ? (Math.max(M.level, M.peak || 0) === 3 ? 'Coming round' : 'Recovering') : !M.level && doing ? doing : !M.level && said ? said : STATUS[M.level], level: M.recovering && M.level ? 1 : M.level };
  }

  function interrogate() {
    const L = A.learn, s = V.spec;
    // (a rhythm first: AF rebuilds the atria (fibrosis), so the blocks and escape rates go on after it)
    L.fresh(s.heart.rate || 72); if (s.heart.rhythm) L.rhythm(s.heart.rhythm, {}); L.block(s.heart.blocks || null); L.escape(s.heart.esc || null);
    A.sim.setHeartFailure(!!s.heart.hf);   // (the CRT patients: a dilated, failing LV)
    A.clinic.device({ type: s.type, set: s.set, ...(s.leads ? { leads: s.leads } : {}) });   // (s.leads: a case's lead sites, e.g. a dislodged atrial lead)
    // (a case's premature ventricular beats, pvcEvery: [min, max] ms apart, from the RV apex)
    if (s.heart.pvcEvery) { const rr = rng(V.seed ^ 0x5a5a), [lo, hi] = s.heart.pvcEvery; let next = A.sim.t + 4000; const me = V; V.pvcTimer = setInterval(() => { if (V !== me || screen === 'home') { clearInterval(me.pvcTimer); return; } if (screen !== 'visit') return; if (A.sim.t >= next) { L.pvc(L.model.leadSites().rvApex.tip); next = A.sim.t + lo + rr() * (hi - lo); } }, 250); }
    A.sim.setDeviceActivity(0); A.sim.setDeviceProvoke(null); V.acts = {}; V.busy = null;
    V.mon = { t0: A.sim.t + 1500, level: 0, worst: 0, log: [], gap: 0 };   // (from 1.5 s in: the new heart's first beat)
    screen = 'visit'; root.hidden = true; document.body.classList.add('clinic-visit');
    setTimeout(() => { const P = A.clinic.programmer; if (P) P.show(); }, 300);
  }
  function leaveVisit() { if (sure()) { endVisit(); home(); } }

  // End session in the programmer: the visit's results, then the findings and next steps
  function ended(res) {
    if (!V || screen !== 'visit') return;
    V.res = res; screen = 'conclude'; if (V.pvcTimer) { clearInterval(V.pvcTimer); V.pvcTimer = null; }
    if (V.busy) { A.sim.setDeviceActivity(0); A.sim.setDeviceProvoke(null); V.busy = null; }
    const opt = (k, POOL) => `<div class="opts" data-k="${k}">${V.opts[k].map((x) => `<button type="button" aria-pressed="false" data-v="${x}"><i></i><span>${esc(POOL[x])}</span></button>`).join('')}</div>`;
    show(`<div class="ch"><h2>End of the visit</h2></div>
      <p class="muted">Choose all that apply.</p>
      <h3>Findings</h3>${opt('findings', FINDINGS)}
      <h3>Next steps</h3>${opt('steps', STEPS)}
      <button type="button" class="big" id="cEnd">End visit</button>`);
    root.querySelectorAll('.opts button').forEach((b) => {
      b.onclick = () => {
        const k = b.parentNode.dataset.k, v = b.dataset.v, a = V.picks[k], i = a.indexOf(v);
        if (i < 0) a.push(v); else a.splice(i, 1);
        b.setAttribute('aria-pressed', String(i < 0));
      };
    });
    on('cEnd', result);
  }

  function result() {
    const g = V.grade = grade();
    if (!V.dev) store.visits.push({ t: Date.now(), clinic: clinicKind, id: V.case.id, title: `${V.case.name} · ${V.spec.patient.age}-year-old ${V.spec.patient.sex}`, score: g.total, level: V.case.level });
    if (store.visits.length > 200) store.visits.splice(0, store.visits.length - 200);
    save(); screen = 'result';
    if (A && A.clinic) A.clinic.device(null);
    show(`<div class="ch"><h2>${esc(V.case.name)}</h2></div>
      <div class="score"><b>${g.total}</b><span> / 100</span></div>
      <div class="card"><b>What was going on</b><p style="margin:6px 0 0">${esc(V.spec.truth)}</p></div>
      <div class="list">${g.items.map((it) => `<div class="it"><span class="ic ${it.ok ? 'y' : 'n'}">${it.ok ? '✓' : '✗'}</span><b>${esc(it.name)}</b><span class="p">${it.max ? `${it.pts}/${it.max}` : it.pts}</span><span class="w">${esc(it.why)}</span></div>`).join('')}</div>
      ${V.dev ? `<div class="row"><button type="button" id="cHome">Console</button><button type="button" class="pri" id="cNext">Same case, new values</button></div>` : '<div class="row"><button type="button" id="cHome">Back to clinic</button><button type="button" class="pri" id="cNext">Next patient</button></div>'}`);
    if (V.dev) { const id = V.case.id; on('cHome', devScreen); on('cNext', () => newPatient(id)); } else { on('cHome', home); on('cNext', () => startClinic(clinicKind)); }
  }

  window.ECGClinic = {
    patientHtml: () => {
      const n = statusNow(); if (!n) return null;
      const log = V.mon.log;
      return `<div class="ptc"><h3>Patient</h3><dl>${patientDl().replace(/^<dl class="pt">|<\/dl>$/g, '')}<dt>Now</dt><dd><b class="pst" data-lv="${n.level}"><i></i>${esc(n.label)}</b></dd></dl>
        <div class="pact">${ACTS.map(([k, n]) => `<button type="button" class="btn" data-pact="${k}"${V.busy ? ' disabled' : ''}>${V.busy && V.busy.k === k ? (k === 'walk' ? `Walking… ${Math.max(0, Math.ceil((V.busy.until - A.sim.t) / 1000))} s` : 'In progress…') : n}</button>`).join('')}</div>
        ${V.dev ? devHeartHtml() : ''}
        ${V.dev ? `<details class="pdev"><summary>Answer key (developer)</summary><p>${esc(V.spec.truth)}</p><p><b>Findings:</b> ${V.spec.findings.ok.map((x) => esc(FINDINGS[x])).join('; ')}<br><b>Next steps:</b> ${V.spec.steps.ok.map((x) => esc(STEPS[x])).join('; ')}</p></details>` : ''}
        <h3 style="margin-top:14px">During this visit</h3>${log.length ? `<ul class="plog">${log.slice().reverse().map((e) => `<li data-lv="${e.lv}"><span>${mmss(e.t)}</span><div>${esc(e.text)}${e.say ? `<q>${esc(e.say)}</q>` : ''}</div></li>`).join('')}</ul>` : '<p class="pmut">Nothing yet.</p>'}</div>`;
    },
    status: statusNow,
    act,
    ended,
    get visit() { return V; }, grade: () => grade(), CASES, store,
    // (checks: a new patient from one clinic, as its button would give: tools and browser tests)
    next: (k) => { clinicKind = k || clinicKind; newPatient(); return V; },
    open: (id) => { endVisit(); newPatient(id); return V; },   // (checks: one named case or pair, a new seed each time)
    pairs: () => ({ brady: PAIRS.map((p) => p.join('+')), tachy: ICD_PAIRS.map((p) => p.join('+')) }),
  };

  if (INAPP) {
    window.ECGInApp.listen('back', () => {
      if (screen === 'home') leave();
      else if (screen === 'dev' || screen === 'pay') home();
      else if ((screen === 'patient' || screen === 'result') && V && V.dev) devScreen();
      else if (screen === 'patient' || screen === 'result') home();
      else if (screen === 'visit') { if (!document.querySelector('.pg .modal:not([hidden])')) leaveVisit(); else document.querySelector('.pg .modal [data-x]') && document.querySelector('.pg .modal [data-x]').click(); }
      window.ECGInApp.post('back', { handled: true });
    });
    window.ECGInApp.listen('cmd', (d) => { if (d && d.cmd === 'pay') { if (screen !== 'visit' && screen !== 'conclude') { payFrom = 'prog'; paywall('prog'); } return; } if (screen !== 'visit' && screen !== 'conclude') home(); });
  }
  if (location.hash === '#pay') { payFrom = 'prog'; paywall('prog'); } else home();   // (from the simulator's locked programmer on the website's preview)
  const wait = setInterval(() => {
    if (!window.ECGStudioApp || !window.ECGStudioApp.clinic || !window.ECGStudioApp.sim || !window.ECGStudioApp.clinic.programmer) return;
    clearInterval(wait); A = window.ECGStudioApp;
    if (screen === 'home') home();
  }, 200);
})();
