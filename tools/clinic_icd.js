// The Device clinic's stored ICD episodes (claude/pacemaker round 61): a real ICD keeps, for every tachycardia it detected
// since the last visit, the episode (zone, cycle length, the therapies it gave, how it ended) and the EGMs around the
// detection and each therapy. They are recorded here, by running the real ICD (src/device.js) on the app's heart, and
// shipped as src/clinic_icd.json; the clinic's cases name a kind and the programmer shows what the device stored.
//   node tools/clinic_icd.js [kinds]        (~1 min a run)
// Each window: 6 s at 1 kHz (the atrial and RV EGMs as the programmer shows them, and lead II, in µV, base64 Int16) with
// the device's markers, the event (detection, a therapy) at 2 s or, for a shock, 3 s in. Lead II is kept at 250 Hz ('II4',
// a quarter of the samples; the programmer interpolates it back).
// The kinds are the clinic's inappropriate-shock cases (batch 2, the author 2026-12-18): each is a rhythm that is not VT,
// treated by a device programmed in a way that lets it through.
//   af-shock    atrial fibrillation with a fast ventricular response, morphology off: ATP, then a shock
//   st-shock    sinus tachycardia on exertion with VT-1 set too slow: treated
//   fx-shock    an RV lead conductor fracture: make-break noise counted as a very fast rhythm, a shock out of the blue
//   tw-shock    T-wave oversensing at rest (a small R wave): every beat counted twice, a shock at a normal heart rate
//   myo-shock   myopotentials on the RV lead (pressing the arms): noise counted as VF, a shock
// and the appropriate ones they are told apart from:
//   vt-atp      monomorphic VT ended by the first burst
//   vt-shock    monomorphic VT that ATP does not end: the sequences run out and a shock ends it
//   vt-mon      VT in a zone programmed to monitor only: stored, no therapy, it stops by itself
//   vf-shock    VF, charge, one shock
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js'), Device = require(R + 'src/device.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), II = LH.LEADS.indexOf('II');
const exitCell = (key) => { const S0 = new LH.Sim(M, { seed: 1 }); return S0.vtExitCell(key); };
// off: the discriminators a case has turned off; a zone override replaces that zone's keys
const RUNS = [
  // (seed 9 until Round 75: its first shock started a real ventricular flutter, 412/min)
  { kind: 'af-shock', seed: 45, rate: 72, af: 193, ramp: { afterShock: 5000, to: 100, over: 40000 }, off: ['morph', 'onset', 'stab'], ms: 180000 },
  { kind: 'af-shock', seed: 12, rate: 66, af: 190, ramp: { afterShock: 5000, to: 100, over: 40000 }, off: ['morph', 'onset', 'stab'], ms: 180000 },
  { kind: 'af-shock', seed: 21, rate: 74, af: 192, ramp: { afterShock: 5000, to: 100, over: 40000 }, off: ['morph', 'onset', 'stab'], ms: 180000 },
  { kind: 'st-shock', seed: 5, rate: 150, zone0: { from: 140 }, off: ['morph', 'onset', 'stab'], ramp: { at: 70000, to: 100, over: 35000 }, ms: 125000 },
  { kind: 'st-shock', seed: 13, rate: 158, zone0: { from: 145 }, off: ['morph', 'onset', 'stab'], ramp: { at: 70000, to: 100, over: 35000 }, ms: 125000 },
  { kind: 'st-shock', seed: 27, rate: 146, zone0: { from: 140 }, off: ['morph', 'onset', 'stab'], ramp: { at: 70000, to: 100, over: 35000 }, ms: 125000 },
  { kind: 'fx-shock', seed: 7, rate: 72, ringFx: { mv: 9, every: 2600, len: 900 }, quietAt: 25000, ms: 60000 },
  { kind: 'fx-shock', seed: 15, rate: 66, ringFx: { mv: 8, every: 2400, len: 1100 }, quietAt: 25000, ms: 60000 },
  { kind: 'fx-shock', seed: 29, rate: 78, ringFx: { mv: 10, every: 2800, len: 800 }, quietAt: 25000, ms: 60000 },
  { kind: 'myo-shock', seed: 11, rate: 70, myoOn: { mv: 7, at: 3500, len: 12000 }, uni: true, ms: 40000 },
  { kind: 'myo-shock', seed: 19, rate: 64, myoOn: { mv: 6, at: 3500, len: 12500 }, uni: true, ms: 40000 },
  { kind: 'myo-shock', seed: 33, rate: 76, myoOn: { mv: 8, at: 3500, len: 11800 }, uni: true, ms: 40000 },
  { kind: 'vt-atp', seed: 3, rate: 70, vt: { cl: 360, erpO: 0.9, win: 0.14, pEnd: 1 }, ms: 40000 },
  { kind: 'vt-atp', seed: 13, rate: 66, vt: { cl: 345, erpO: 0.9, win: 0.14, pEnd: 1 }, exit: 'infbasal', ms: 40000 },
  { kind: 'vt-atp', seed: 25, rate: 74, vt: { cl: 350, erpO: 0.9, win: 0.14, pEnd: 1 }, exit: 'apical', ms: 40000 },
  { kind: 'vt-shock', seed: 7, rate: 70, vt: { cl: 350, erpO: 0.9, win: 0.14, pEnd: 0 }, dft: 8, ms: 70000 },
  { kind: 'vt-shock', seed: 19, rate: 66, vt: { cl: 330, erpO: 0.9, win: 0.14, pEnd: 0 }, exit: 'infbasal', dft: 10, ms: 70000 },
  { kind: 'vt-shock', seed: 43, rate: 74, vt: { cl: 355, erpO: 0.9, win: 0.14, pEnd: 0 }, exit: 'lateral', dft: 8, ms: 80000 },
  { kind: 'vt-mon', seed: 9, rate: 70, vt: { cl: 400, erpO: 0.9, win: 0.14, pEnd: 0 }, zone0: { from: 140, mode: 'monitor' }, stopAt: 32000, ms: 50000 },
  { kind: 'vt-mon', seed: 23, rate: 64, vt: { cl: 412, erpO: 0.9, win: 0.14, pEnd: 0 }, exit: 'apical', zone0: { from: 140, mode: 'monitor' }, stopAt: 28000, ms: 50000 },
  { kind: 'vt-mon', seed: 41, rate: 76, vt: { cl: 395, erpO: 0.9, win: 0.14, pEnd: 0 }, exit: 'rvapex', zone0: { from: 140, mode: 'monitor' }, stopAt: 34000, ms: 50000 },
  // (a dual chamber ICD: the atrial lead shows where the rhythm comes from. dvt-atp: VT with the atria dissociated and
  // slower (complete heart block, so no retrograde conduction), treated; daf-ok: fast AF, the atria faster, withheld)
  { kind: 'dvt-atp', seed: 7, rate: 72, dual: true, vaBlock: true, pvab: 80, vt: { cl: 340, erpO: 0.9, win: 0.14, pEnd: 1 }, ms: 40000 },
  { kind: 'dvt-atp', seed: 15, rate: 66, dual: true, vaBlock: true, pvab: 80, vt: { cl: 330, erpO: 0.9, win: 0.14, pEnd: 1 }, exit: 'infbasal', ms: 40000 },
  { kind: 'dvt-atp', seed: 27, rate: 78, dual: true, vaBlock: true, pvab: 80, vt: { cl: 350, erpO: 0.9, win: 0.14, pEnd: 1 }, exit: 'apical', ms: 40000 },
  { kind: 'daf-ok', seed: 11, rate: 70, dual: true, af: 185, slowAt: 45000, ms: 70000 },
  { kind: 'daf-ok', seed: 21, rate: 66, dual: true, af: 190, slowAt: 45000, ms: 70000 },
  { kind: 'daf-ok', seed: 35, rate: 74, dual: true, af: 188, slowAt: 45000, ms: 70000 },
  // (tw-shock, claude/pacemaker round 68: a small R wave (about 1.1 mV) and a tall peaked T on the RV EGM, the RV sensitivity at
  // 0.3 mV: the T is sensed after every beat; on exertion (sinus 130–136) the doubled count reaches the VF zone and a shock is
  // given in sinus rhythm, which goes on through it and slows as the patient stops)
  { kind: 'tw-shock', seed: 6, rate: 132, tw: { gain: 0.095, mv: 4.6, w: 12, from: 100 }, ramp: { afterShock: 3000, to: 74, over: 25000 }, ms: 60000 },
  { kind: 'tw-shock', seed: 18, rate: 136, tw: { gain: 0.1, mv: 4.7, w: 12, from: 100 }, ramp: { afterShock: 3000, to: 78, over: 25000 }, ms: 60000 },
  { kind: 'tw-shock', seed: 30, rate: 130, tw: { gain: 0.09, mv: 4.5, w: 12, from: 100 }, ramp: { afterShock: 3000, to: 72, over: 25000 }, ms: 60000 },
  // (dvt-ffr, claude/pacemaker round 68: a dual chamber ICD with the atrial sensitivity at 0.25 mV and a very short PVAB (20 ms): the
  // far-field R wave is counted on the atrial channel after every ventricular beat, so in a real VT (atria dissociated) the
  // atrial count is the VT rate plus the sinus rate: A>V calls it SVT and therapy is withheld; the VT stops by itself)
  { kind: 'dvt-ffr', seed: 8, rate: 130, dual: true, vaBlock: true, pvab: 20, aSens: 0.25, vt: { cl: 345, erpO: 0.9, win: 0.14, pEnd: 0 }, stopAt: 38000, ms: 55000 },
  { kind: 'dvt-ffr', seed: 20, rate: 134, dual: true, vaBlock: true, pvab: 20, aSens: 0.25, vt: { cl: 335, erpO: 0.9, win: 0.14, pEnd: 0 }, exit: 'infbasal', stopAt: 32000, ms: 50000 },
  { kind: 'dvt-ffr', seed: 32, rate: 128, dual: true, vaBlock: true, pvab: 20, aSens: 0.25, vt: { cl: 355, erpO: 0.9, win: 0.14, pEnd: 0 }, exit: 'apical', stopAt: 42000, ms: 60000 },
  { kind: 'vf-shock', seed: 5, rate: 70, vf: true, dft: 10, ms: 35000 },
  { kind: 'vf-shock', seed: 17, rate: 64, vf: true, dft: 15, ms: 35000 },
  { kind: 'vf-shock', seed: 23, rate: 76, vf: true, dft: 12, ms: 35000 },
];
// (Round 108, the author 2026-12-31: pacing dependent patients in the Tachy clinic too.) The same episodes in a patient in
// complete AV block with no escape rhythm: '-dep'. A single chamber ICD (VVI 60): permanent AF, which goes on under the
// tachycardia and after every therapy; a dual chamber one (DDD 60): sinus rhythm, tracked. Noise on the RV lead holds back
// the pacing, so the ventricles stand still while it lasts.
for (const k of ['vt-atp', 'vt-shock', 'vt-mon', 'vf-shock', 'fx-shock', 'myo-shock', 'dvt-atp'])   // (not dvt-ffr: its story, treated late or not at all, comes out otherwise when the sinus beats are paced)
  for (const run of RUNS.filter((x) => x.kind === k)) RUNS.push({ ...run, kind: k + '-dep', dep: true, vaBlock: false, afUnder: !run.dual });
const b64 = (a) => Buffer.from(new Int16Array(Array.from(a, (x) => Math.max(-32000, Math.min(32000, Math.round(x * 1000))))).buffer).toString('base64');
const ONLY = process.argv[2] ? process.argv[2].split(',') : null;
const out = ONLY && fs.existsSync(R + 'src/clinic_icd.json') ? JSON.parse(fs.readFileSync(R + 'src/clinic_icd.json')) : {};
if (ONLY) for (const k of ONLY) delete out[k];
for (const run of RUNS.filter((x) => !ONLY || ONLY.includes(x.kind))) {
  const S = new LH.Sim(M, { seed: run.seed }); S.setRate(run.rate);
  if (run.chb) { S.setBlock('AVN', 'complete'); S.setEscapeRates({ junctional: 40, ventricular: 30 }); }
  if (run.dep) { S.setBlock('AVN', 'complete'); S.setEscapeRates({ junctional: 0, ventricular: 0 }); if (run.afUnder) S.startArrhythmia('af'); }
  S.run(run.dep ? 300 : 1500);
  if (run.dft) S.dftJ = run.dft;
  const icd = { disc: JSON.parse(JSON.stringify(Device.ICD_NOMINAL.disc)) };   // (the device merges icd shallowly: send the whole disc)
  for (const k of run.off || []) icd.disc[k].on = false;
  if (run.icdSet) Object.assign(icd, run.icdSet);
  if (run.zone0) icd.zones = Device.ICD_NOMINAL.zones.map((z, i) => Object.assign(JSON.parse(JSON.stringify(z)), i === 0 ? run.zone0 : {}));
  const leadProps = { ventricle: { ...(run.ringFx ? { ringFx: run.ringFx } : {}), ...(run.myo ? { myo: run.myo } : {}), ...(run.tw ? { gain: run.tw.gain, twave: { mv: run.tw.mv, w: run.tw.w, from: run.tw.from } } : {}) } };
  const dev = new Device(S, run.dual ? { mode: 'DDD', lowerRate: run.dep ? 60 : 40, upperTrackRate: 140, icd, leadProps, ...(run.pvab ? { pvab: run.pvab } : {}), ...(run.aSens ? { aSens: run.aSens } : {}) } : { mode: 'VVI', lowerRate: run.dep ? 60 : 40, icd, ...(run.uni ? { vPolarity: 'unipolar' } : {}), leadProps });
  // (every marker: the device keeps only its last 400, and a long run of fast AF would lose the first window's)
  const allM = [], mark0 = dev.mark.bind(dev); dev.mark = (t, code, lab) => { allM.push(lab ? { t, code, lab } : { t, code }); return mark0(t, code, lab); };
  S.device = dev; S.run(run.dep ? 3700 : 2500);
  const t0 = S.t, n = run.ms, rec = { A: new Float32Array(n), V: new Float32Array(n), II: new Float32Array(n) };
  let i = 0;
  S.onSample((t, v) => { if (i < n && t >= t0) { rec.A[i] = dev.egm.A.shown; rec.V[i] = dev.egm.V.shown; rec.II[i] = v[II]; i++; } });
  S.run(3000);
  if (run.af) { S.startArrhythmia('af'); S.setVentricularResponse(run.af); }
  if (run.vaBlock) S.setBlock('AVN', 'complete');
  const under = run.afUnder ? S.drivers.slice() : [];   // (the AF of a dependent patient, kept under the VT or VF)
  if (run.vt) S.startArrhythmia('vt', { circuit: true, cell: exitCell(run.exit || 'lateral'), ...run.vt });
  if (run.vf) S.startArrhythmia('vf');
  if (run.vt || run.vf) S.drivers.push(...under);
  // (quietAt: the noise stops (the arm is put down, the conductor settles), so the device closes the episode: a stored
  // episode is one that has ended)
  while (S.t < t0 + n) {
    S.step();
    const el = Math.round(S.t - t0);
    if (run.slowAt && el === run.slowAt) { if (run.af) S.setVentricularResponse(95); else S.setRate(95); }
    if (run.quietAt && el === run.quietAt) { dev.leads.ventricle.ringFx = null; dev.leads.ventricle.myo = null; }
    if (run.stopAt && el === run.stopAt) { S.stopArrhythmia(); if (run.afUnder) S.startArrhythmia('af'); }   // (a VT that stops by itself: a monitored episode)
    // (afUnder: once the VT or VF has ended, by ATP or a shock, the AF is all that is left)
    if (run.afUnder && (!S.arrhythmia || (S.arrhythmia.type !== 'af' && S.drivers.every((d) => under.includes(d))))) S.startArrhythmia('af');
    // (ramp: after the therapies, the rate drifts down out of the zone over ramp.over ms, the author 2026-12-19: an abrupt
    // fall right after a shock reads as a shock that worked, which it cannot be in AF or sinus tachycardia)
    // (af: a shock does not end this AF, the author 2026-12-19: the AF goes on at once, and the rate starts to drift down
    // ramp.afterShock ms after the first shock)
    if (run.af || (run.ramp && run.ramp.afterShock)) {
      const ep0 = dev.icdEpisodes[0], nd = ep0 ? ep0.rx.filter((x) => x.delivered).length : 0;
      if (nd > (run._nd || 0)) { run._nd = nd; if (run.af) { if (!S.arrhythmia || S.arrhythmia.type !== 'af') S.startArrhythmia('af'); S.setVentricularResponse(run._vr || run.af); } if (run.ramp && run.ramp.afterShock && run.ramp.at === undefined) run.ramp.at = el + run.ramp.afterShock; }
    }
    if (run.ramp && el >= run.ramp.at && el <= run.ramp.at + run.ramp.over && el % 1000 === 0) {
      const from = run.af || run.rate, x = Math.round(from + (run.ramp.to - from) * (el - run.ramp.at) / run.ramp.over);
      if (run.af) { S.setVentricularResponse(x); run._vr = x; } else S.setRate(x);
    }
    // (myoOn: one continuous burst of muscle noise, lifting or straining)
    if (run.myoOn && el === run.myoOn.at) dev.leads.ventricle.myo = { mv: run.myoOn.mv, every: 1000, len: 1000 };
    if (run.myoOn && el === run.myoOn.at + run.myoOn.len) dev.leads.ventricle.myo = null;
    // (vaBlock: no retrograde conduction while the VT runs; AV conduction back once the VT has ended)
    if (run.vaBlock && el > 6000 && !run._back) { const v = S.log.vent || [], n = v.length; if (n > 2 && v[n - 1].on - v[n - 2].on > 600) { S.setBlock('AVN', null); run._back = true; } }
  }
  const ep = dev.icdEpisodes[0];
  if (ep) ep.dual = true === run.dual || undefined;
  if (!ep) { console.log(run.kind, run.seed, '— nothing detected, skipped'); continue; }
  const mk = allM.filter((m) => m.t >= t0 && m.t < t0 + n).map((m) => (m.lab ? [Math.round(m.t - t0), m.code, m.lab] : [Math.round(m.t - t0), m.code]));
  const cut = (at, label, lead) => {
    const a = Math.max(0, Math.min(n - 6000, Math.round(at - t0) - lead)), b = a + 6000;
    return { label, at: lead, A: b64(rec.A.slice(a, b)), V: b64(rec.V.slice(a, b)), II4: b64(rec.II.slice(a, b).filter((x, k) => k % 4 === 0)), m: mk.filter((m) => m[0] >= a && m[0] < b).map((m) => [m[0] - a, m[1], m[2]].filter((x) => x !== undefined)) };
  };
  const wins = [cut(ep.t0, ep.svt ? 'SVT: therapy withheld' : (ep.zone === 'VF' ? 'VF' : 'VT') + ' detected', 4000)];
  for (const r of ep.rx) {
    if (r.k === 'atp') wins.push(cut(r.t, `${r.type}${r.charging ? ' while charging' : ` · sequence ${r.seq}`}`, 1500));
    else if (r.delivered) wins.push(cut(r.at, `Shock ${r.j} J`, 3000));
    else if (r.aborted) wins.push(cut(r.t + r.chargeMs, 'Charge aborted', 3000));
  }
  // (the page carries these strips: at most four windows an episode, the detection, the first ATP sequence and the last
  // two therapies (the shock, and an aborted charge beside it); a long run of ATP sequences would add megabytes)
  if (wins.length > 4) {
    const keep = [0], atp = wins.findIndex((x, i) => i > 0 && !/^Shock|^Charge/.test(x.label));
    if (atp > 0) keep.push(atp);
    // (every delivered shock first, the last ones if more than fit, then the last windows)
    const sh = wins.map((x, i) => (/^Shock/.test(x.label) ? i : -1)).filter((i) => i > 0);
    for (const i of sh.slice(-2)) if (!keep.includes(i)) keep.push(i);
    for (let i = wins.length - 1; i > 0 && keep.length < 4; i--) if (!keep.includes(i)) keep.push(i);
    const k4 = keep.sort((a, b) => a - b).slice(0, 4).map((i) => wins[i]);
    wins.length = 0; wins.push(...k4);
  }
  // the episode as the device stored it, with its times relative to its own start (the clinic gives it a date)
  const E = JSON.parse(JSON.stringify(ep)), shift = (x) => (typeof x === 'number' ? Math.round(x - ep.t0) : x);
  E.dur = Math.round((ep.end || S.t) - ep.t0); E.td = shift(E.td); E.end = shift(E.end);
  for (const r of E.rx) { r.t = shift(r.t); if (r.at !== undefined) r.at = shift(r.at); }
  E.t0 = 0;
  (out[run.kind] = out[run.kind] || []).push({ ep: E, wins });
  console.log(`${run.kind} seed ${run.seed}: ${E.zone} cl ${E.cl} ms, ${E.rx.map((r) => (r.k === 'atp' ? r.type : `${r.j} J${r.delivered ? '' : ' aborted'}`)).join(', ') || 'no therapy'} → ${E.result}, ${wins.length} EGM windows`);
}
fs.writeFileSync(R + 'src/clinic_icd.json', JSON.stringify(out));
console.log('kinds:', Object.keys(out).map((k) => `${k} ${out[k].length}`).join(', '));
