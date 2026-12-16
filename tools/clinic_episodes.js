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
const out = {};
for (const run of RUNS) {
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
fs.writeFileSync(R + 'src/clinic_episodes.json', JSON.stringify(out));
console.log('src/clinic_episodes.json', Math.round(fs.statSync(R + 'src/clinic_episodes.json').size / 1024), 'KB');
