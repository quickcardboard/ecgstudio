// The Device clinic's stored episode EGMs (step 2, the author 2026-12-16): a real device keeps the EGM of each episode it
// detected since the last visit. Recording one in the phone during a visit would take seconds of simulation, so a few are
// recorded here, on the app's heart with src/device.js at the cases' settings, and shipped as src/clinic_episodes.json.
//   node tools/clinic_episodes.js            (~1 min)
// Each strip: 6 s at 1 kHz (A and RV EGM as shown, lead II, in µV, base64 Int16), the markers [ms, code], the onset at 2 s.
// Kinds: af-av (AF onset, AV conduction intact), af-chb (AF onset in complete heart block: tracking, then mode switch),
// af-chb-nos (the same with mode switch off: the ventricles paced fast, tracking the AF up to the upper rate); for each,
// the AHR onset window ('ahr') and the mode switch window ('ms', not af-chb-nos). Three runs per kind, so the three
// featured episodes of a list (longest, fastest, most recent) each show a different strip. Lead II is kept at 250 Hz
// ('II4', a quarter of the samples; the programmer interpolates).
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), II = LH.LEADS.indexOf('II');
const RUNS = [
  { kind: 'af-av', seed: 3, rate: 64, chb: false },
  { kind: 'af-av', seed: 11, rate: 58, chb: false },
  { kind: 'af-av', seed: 23, rate: 70, chb: false },
  { kind: 'af-chb', seed: 5, rate: 72, chb: true },
  { kind: 'af-chb', seed: 17, rate: 66, chb: true },
  { kind: 'af-chb', seed: 31, rate: 78, chb: true },
  { kind: 'af-chb-nos', seed: 5, rate: 72, chb: true, nos: true },
  { kind: 'af-chb-nos', seed: 17, rate: 66, chb: true, nos: true },
  { kind: 'af-chb-nos', seed: 31, rate: 78, chb: true, nos: true },
];
const DEV = { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, modeSwitch: true };
const b64 = (a) => Buffer.from(new Int16Array(Array.from(a, (x) => Math.max(-32000, Math.min(32000, Math.round(x * 1000))))).buffer).toString('base64');
// ONLY=svt,nsvt-chb: record only these kinds, keeping the others from the existing file
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const out = ONLY ? JSON.parse(fs.readFileSync(R + 'src/clinic_episodes.json')) : {};
if (ONLY) for (const k of ONLY) delete out[k];
for (const run of RUNS.filter((x) => !ONLY || ONLY.includes(x.kind))) {
  const S = new LH.Sim(M, { seed: run.seed }); S.setRate(run.rate);
  if (run.chb) { S.setBlock('AVN', 'complete'); S.setEscapeRates({ junctional: 40, ventricular: 30 }); }
  S.run(400); S.setDevice({ ...DEV, modeSwitch: !run.nos }); S.run(2600);
  const t0 = S.t, n = 16000, rec = { A: new Float32Array(n), V: new Float32Array(n), II: new Float32Array(n) };
  let i = 0;
  S.onSample((t, v) => { if (i < n && t >= t0) { const d = S.device; rec.A[i] = d.egm.A.shown; rec.V[i] = d.egm.V.shown; rec.II[i] = v[II]; i++; } });
  S.run(3000); S.startArrhythmia('af'); S.run(n - 3000 + 50);
  const mk = S.device.markers.filter((m) => m.t >= t0 && m.t < t0 + n).map((m) => ({ t: m.t - t0, code: m.code }));
  // the device's AHR onset as the programmer finds it (5 atrial intervals shorter than 60000/170 ms), and the mode switch
  const as = mk.filter((m) => m.code === 'AS' || m.code === 'AR'); let ahr = null;
  for (let k = 5; k < as.length && ahr === null; k++) if ((as[k].t - as[k - 5].t) / 5 < 60000 / 170) ahr = as[k - 5].t;
  const ms = (mk.find((m) => m.code === 'MS') || {}).t;
  const cut = (on) => {
    const a = Math.max(0, on - 2000), b = Math.min(n, a + 6000);
    return { A: b64(rec.A.slice(a, b)), V: b64(rec.V.slice(a, b)), II4: b64(rec.II.slice(a, b).filter((x, k) => k % 4 === 0)), m: mk.filter((m) => m.t >= a && m.t < b).map((m) => [m.t - a, m.code]), n: b - a };
  };
  if (ahr === null || (ms === undefined && !run.nos)) { console.log(run.kind, run.seed, 'no', ahr === null ? 'AHR' : 'mode switch', '— skipped'); continue; }
  (out[run.kind] = out[run.kind] || []).push(run.nos ? { ahr: cut(ahr) } : { ahr: cut(ahr), ms: cut(ms) });
  console.log(run.kind, 'seed', run.seed, 'AHR at', ahr, 'ms, mode switch at', ms, 'ms;', mk.filter((m) => m.t > (ms || ahr)).slice(0, 12).map((m) => m.code).join(' '));
}
// (the author, 2026-12-17) more kinds, each the window of its own episode type:
// svt: a short atrial tachycardia (about 190/min for ~2.3 s, AV conduction intact): an AHR too short for a mode switch;
// nsvt: a run of ventricular tachycardia (~180/min, ~3.5 s) in sinus rhythm: a true VHR;
// myo: myopotential noise on unipolar RV sensing in complete heart block: a false VHR (noise sensed as fast R waves);
// ffr: far-field R waves sensed on the atrial lead (short PVAB, sensitive atrial channel) at a sinus rate of ~100 in complete
// heart block: each P counted twice, a false AHR and mode switch;
// afx: make-break noise from a broken atrial ring conductor (bipolar atrial sensing) in complete heart block: a false AHR.
// (the author, 2026-12-18) more variety: svt at 180, 195 and 210/min (above the 170/min AHR rate); short AF (afs) and flutter (flt) runs; each also in
// complete heart block (-chb: the device tracks the atria up to the upper rate); nsvt-chb (DDD) and nsvt-vvi (a VVI
// device); af-crt (AF onset in a CRT-P patient: LBBB, a failing LV, conducted fast); myob (muscle noise on a bipolar RV
// lead sensed at a sensitive setting).
const EXTRA = [];
const T3 = [[5, 0], [17, 1], [31, 2]];
const ADD = (kind, o) => { for (const [seed, k] of T3) EXTRA.push({ kind, seed, k, rate: [64, 70, 60][k], ...o }); };
ADD('svt', {}); ADD('svt-chb', { chb: true });
ADD('afs', {}); ADD('afs-chb', { chb: true });
ADD('flt', { n: 14000, dev: { pvab: 100 } }); ADD('flt-chb', { chb: true, n: 14000 });   // (Round 75: PVAB 100 with 2:1 conduction: at 150 every other flutter wave falls inside it and the mode switch drops out. The flutter goes on to the end of the strip, as in an episode of 10 s or more)
ADD('nsvt', {}); ADD('nsvt-chb', { chb: true }); ADD('nsvt-vvi', { chb: true, af: true, dev: { mode: 'VVI' } });   // (Round 75: a patient in permanent AF, so fibrillation in lead II, not P waves)
ADD('myo', { chb: true }); ADD('myob', { chb: true, rate: 70 });
// (the author, 2026-12-19) vtl: a sustained VT that stops by itself after 20–40 s, slower than a VT zone set too high, long
// enough that a correctly programmed zone would have treated it (the VT-below-the-zones cases): vtl with the atria
// dissociated (no VA conduction while it runs), vtl-va with 1:1 retrograde conduction, vtl-crt on a CRT patient
for (const kind of ['vtl', 'vtl-va', 'vtl-crt']) for (const [seed, k] of T3) EXTRA.push({ kind, seed, k, rate: [64, 70, 60][k], vaBlock: kind !== 'vtl-va', crt: kind === 'vtl-crt' });
for (const [seed, k] of T3) EXTRA.push({ kind: 'vtl-chb', seed, k, rate: [64, 70, 60][k], chb: true });   // (Round 108: a pacing dependent ICD patient)
for (const [seed, k] of T3) EXTRA.push({ kind: 'ffr', seed, k, rate: [100, 96, 104][k], chb: true });
ADD('afx', { chb: true });
// (Round 75: afx also needs an AHR strip of its own, a burst too short to switch modes)
for (const [seed, k] of T3) EXTRA.push({ kind: 'afx', seed, k, rate: [64, 70, 60][k], chb: true, short: true });
ADD('af-crt', { crt: true, n: 12000 });
const DET_A = /^(svt|afs|flt|ffr|afx|af-crt)/;
for (const run of EXTRA.filter((x) => !ONLY || ONLY.includes(x.kind))) {
  const S = new LH.Sim(M, { seed: run.seed }); S.setRate(run.rate);
  if (run.chb) { S.setBlock('AVN', 'complete'); S.setEscapeRates({ junctional: 40, ventricular: 30 }); }
  if (run.crt) { S.setHeartFailure(true); S.setBlock('LBB', 'complete'); }
  const extra = run.kind === 'myo' ? { vPolarity: 'unipolar' } : run.kind === 'myob' ? { vSens: 1 } : run.kind === 'ffr' ? { aSens: 0.3, pvab: 60 } : run.crt ? { sav: 100, pav: 130, lvLead: 'lvLateral', lvOutput: { volts: 3, pw: 0.4 } } : {};
  if (run.af) S.startArrhythmia('af');
  S.run(400); S.setDevice({ ...DEV, ...extra, ...(run.dev || {}) }); S.run(2600);
  const t0 = S.t, n = run.n || 9000, rec = { A: new Float32Array(n), V: new Float32Array(n), II: new Float32Array(n) };
  let i = 0;
  S.onSample((t, v) => { if (i < n && t >= t0) { const d = S.device; rec.A[i] = d.egm.A.shown; rec.V[i] = d.egm.V.shown; rec.II[i] = v[II]; i++; } });
  S.run(3000);
  const kd = run.kind.replace(/-(chb|vvi)$/, '');
  if (kd === 'svt') { const ar = (run.chb ? [180, 195, 188] : [180, 195, 210])[run.k]; S.setRate(ar); S.startArrhythmia('ectopic'); S.run(Math.round(6.5 * 60000 / ar)); S.stopArrhythmia(); S.setRate(run.rate); }
  else if (kd === 'afs') { S.startArrhythmia('af'); S.run([3500, 4500, 5500][run.k]); S.stopArrhythmia(); }
  else if (kd === 'flt') { S.startArrhythmia('flutter', { clockwise: run.k === 1 }); }
  else if (kd === 'nsvt' && run.af) { const d = { kind: 'focus', cell: M.leadSites().rvSeptum.tip, next: S.t, cl: () => [300, 330, 350][run.k] }; S.drivers.push(d); S.run([3300, 3900, 4600][run.k]); S.drivers = S.drivers.filter((x) => x !== d); }   // (the AF goes on)
  else if (kd === 'nsvt') { S.startArrhythmia('vt', { cell: M.leadSites().rvSeptum.tip, cl: [300, 330, 350][run.k] }); S.run([3300, 3900, 4600][run.k]); S.stopArrhythmia(); }
  else if (/^vtl/.test(kd)) { if (run.vaBlock) S.setBlock('AVN', 'complete'); S.startArrhythmia('vt', { circuit: true, cell: S.vtExitCell(['lateral', 'infbasal', 'apical'][run.k]), cl: [350, 365, 340][run.k], erpO: 0.9, win: 0.14, pEnd: 0 }); }
  else if (kd === 'af-crt') S.startArrhythmia('af');
  else if (kd === 'afx') S.device.leads.atrium.ringFx = { imp: 3000, every: [4000, 3300, 4700][run.k], len: run.short ? [330, 460, 330][run.k] : [1800, 2300, 1400][run.k] };
  else if (kd === 'myob') S.device.leads.ventricle.myo = { every: 4000, len: 2600, bip: [3.5, 4, 4.5][run.k] };
  else if (kd === 'myo') S.device.leads.ventricle.myo = { every: [4000, 3400, 3700][run.k], len: [2600, 3100, 2800][run.k], mv: [6, 7, 6.5][run.k] };   // (the noise from here on)
  S.run(n - S.t + t0 + 50);
  const mk = S.device.markers.filter((m) => m.t >= t0 && m.t < t0 + n).map((m) => ({ t: m.t - t0, code: m.code, lab: m.lab }));
  const at = DET_A.test(run.kind), ch = at ? ['AS', 'AR'] : ['VS', 'VR'], k0 = at ? 5 : 8, lim = 60000 / (at ? 170 : 160);
  const ev = mk.filter((m) => ch.includes(m.code)); let on = null;
  for (let k = k0; k < ev.length && on === null; k++) if ((ev[k].t - ev[k - k0].t) / k0 < lim) on = ev[k - k0].t;
  // (Round 75: the onset is the first beat of the fast run, not a slower beat before it)
  for (let j = ev.findIndex((m) => m.t === on); on !== null && j < ev.length - 1 && ev[j + 1].t - ev[j].t > lim * 1.15; j++) on = ev[j + 1].t;
  // (nor a pair of beats just before a pause: noise starts and stops)
  if (/^myo/.test(kd)) for (let i = 0, j = ev.findIndex((m) => m.t === on); on !== null && i < 6 && j + i < ev.length - 1; i++) if (ev[j + i + 1].t - ev[j + i].t > 1.5 * lim) on = ev[j + i + 1].t;
  if (on === null || ((kd === 'svt' || run.short) && mk.some((m) => m.code === 'MS'))) { console.log(run.kind, run.seed, on === null ? 'no episode' : 'mode switched', '— skipped'); continue; }
  const win = (on) => { const a = Math.max(0, on - 2000), b = Math.min(n, a + 6000);
    return { A: b64(rec.A.slice(a, b)), V: b64(rec.V.slice(a, b)), II4: b64(rec.II.slice(a, b).filter((x, q) => q % 4 === 0)), m: mk.filter((m) => m.t >= a && m.t < b).map((m) => (m.lab ? [m.t - a, m.code, m.lab] : [m.t - a, m.code])), n: b - a }; };
  const c = win(on), msAt = (mk.find((m) => m.code === 'MS' && (kd !== 'ffr' || m.t >= on + 1000)) || {}).t;   // (ffr: it switches on and off; one with its onset before it)
  if (run.short) { const e = (out.afx || [])[run.k]; if (e) e.ahr = c; }
  else (out[run.kind] = out[run.kind] || []).push(!at ? { vhr: c } : msAt !== undefined && kd !== 'svt' ? { ahr: c, ms: win(msAt) } : { ahr: c });
  console.log(run.kind, 'seed', run.seed, 'episode at', on, msAt !== undefined ? 'MS at ' + msAt : 'no MS', mk.filter((m) => m.t >= on).slice(0, 14).map((m) => m.lab || m.code).join(' '));
}
fs.writeFileSync(R + 'src/clinic_episodes.json', JSON.stringify(out));
console.log('src/clinic_episodes.json', Math.round(fs.statSync(R + 'src/clinic_episodes.json').size / 1024), 'KB');
