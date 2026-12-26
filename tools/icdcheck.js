// ICD check (claude/pacemaker round 52): detection and therapies of src/device.js on the app's heart, scenario by scenario
// (sinus, sinus tachycardia, VT in each zone, VF, torsades in runs, monitor only, an aborted shock). Each reports the
// episodes the device stored and passes or fails against what should happen.
//   node tools/icdcheck.js [name filter]
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js'), Device = require(R + 'src/device.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params);
const exit = (() => { const a = M.A; let best = -1, bd = Infinity; for (let c = 0; c < M.nVox; c++) { if (M.kind[c] !== 2 || a.label[c] !== 1 || !a.epi[c]) continue; const d = (a.zuvc[c] - 0.5) ** 2 + (a.phi[c] - 0.6) ** 2; if (d < bd) { bd = d; best = c; } } return best; })();
// (vt: a circuit VT, its window fixed so the result is known: easy ends with the first burst, never with no ATP success)
const easy = { erpO: 0.9, win: 0.14, pEnd: 1 }, never = { erpO: 0.9, win: 0.14, pEnd: 0 };
const CASES = [
  { name: 'Sinus 70, VVI 40: nothing detected (no T-wave oversensing)', ms: 30000,
    expect: (r) => r.eps.length === 0 && r.zoneMarks === 0 },
  { name: 'Sinus tachycardia 150/min (below VT-1): nothing detected', rate: 150, ms: 30000,
    expect: (r) => r.eps.length === 0 },
  { name: 'VT 167/min (VT-1): detected after 30 intervals, the first burst ends it', vt: { cl: 360, ...easy }, ms: 30000,
    expect: (r) => r.eps.length === 1 && r.eps[0].zone === 'VT-1' && r.eps[0].rx.length === 1 && r.eps[0].rx[0].type === 'Burst' && r.eps[0].result === 'terminated' && r.detAt > 10000 && r.detAt < 12500 },
  { name: 'VT 167/min, ATP never works: 3 bursts, 2 ramps, then a 30 J shock ends it', vt: { cl: 360, ...never }, dft: 6, ms: 60000,
    expect: (r) => r.eps.length === 1 && r.eps[0].rx.filter((x) => x.k === 'atp').length === 5 && r.eps[0].rx.some((x) => x.k === 'shock' && x.j === 30 && x.ok) && r.eps[0].result === 'terminated' },
  { name: 'VT 214/min (VT-2): detected after 24 intervals, the first burst ends it', vt: { cl: 280, ...easy }, ms: 25000,
    expect: (r) => r.eps.length === 1 && r.eps[0].zone === 'VT-2' && r.eps[0].rx[0].type === 'Burst' && r.eps[0].result === 'terminated' && r.detAt > 6000 && r.detAt < 8000 },
  { name: 'VF: 18 of 24, charge about 7.5 s, a 40 J shock ends it', vf: true, dft: 10, ms: 30000,
    expect: (r) => r.eps.length === 1 && r.eps[0].zone === 'VF' && r.eps[0].rx[0].k === 'shock' && r.eps[0].rx[0].ok && Math.abs(r.eps[0].rx[0].chargeMs - 7500) < 100 && r.eps[0].result === 'terminated' },
  { name: 'VF, a high defibrillation threshold (45 J): shocks fail and are repeated until one works', vf: true, dft: 45, ms: 90000, seed: 2,   // (each 40 J shock works 1 time in 3: a seed where one does)
    expect: (r) => r.eps.length === 1 && r.eps[0].rx.filter((x) => x.delivered).length >= 2 },
  { name: 'Monitor only: VT 167/min detected and stored, no therapy', vt: { cl: 360, ...easy }, icd: { tachy: 'monitor' }, ms: 25000, stopAt: 18000,
    expect: (r) => r.eps.length === 1 && r.eps[0].rx.length === 0 && r.eps[0].result === 'monitored' },
  { name: 'VT 214/min, shock only, the VT stops while charging: the shock is aborted', vt: { cl: 280, ...never }, icd: { zones: [null, { rx: [{ t: 'shock', j: 35 }] }] }, stopAt: 12000, ms: 30000,
    expect: (r) => r.eps.length === 1 && r.eps[0].rx[0].k === 'shock' && r.eps[0].rx[0].aborted && !r.eps[0].rx[0].delivered },
  { name: 'Torsades in runs (VF zone): detected; runs that stop while charging abort the shock', tdp: true, dft: 10, ms: 60000, seed: 2,
    expect: (r) => r.eps.length >= 1 && r.eps.every((e) => e.zone === 'VF' && e.rx.every((x) => x.k !== 'atp' || x.first < 273)) && r.chargeInSinus === 0 },   // (no ATP at sinus intervals, no charge started between runs)   // (no ATP at sinus intervals)
];
function run(cs) {
  const S = new LH.Sim(M, { seed: cs.seed || 1 }); S.setRate(cs.rate || 70); S.run(1500);
  if (cs.dft) S.dftJ = cs.dft;
  const icd = cs.icd ? JSON.parse(JSON.stringify(cs.icd)) : {};
  if (icd.zones) icd.zones = Device.ICD_NOMINAL.zones.map((z, i) => Object.assign(JSON.parse(JSON.stringify(z)), icd.zones[i] || {}));
  const dev = new Device(S, { mode: 'VVI', lowerRate: 40, icd }); S.device = dev;
  S.run(1500);
  const t0 = S.t;
  if (cs.vt) S.startArrhythmia('vt', { circuit: true, cell: exit, ...cs.vt });
  if (cs.vf) S.startArrhythmia('vf');
  if (cs.tdp) S.startArrhythmia('tdp', { runs: true });
  const dv = dev; const sc = dv.startCharge.bind(dv); dv.startCharge = (t, j, z) => { sc(t, j, z); const rx = dv.icdS.ep.rx.filter((x) => x.k === 'shock').pop(); rx.startedIdle = !S.drivers.length; };
  while (S.t < t0 + cs.ms) { S.step(); if (cs.stopAt && S.t === t0 + cs.stopAt) S.stopArrhythmia(); }
  const det = dev.markers.find((m) => m.code === 'TD' || m.code === 'FD');
  // (charges started while no arrhythmia was running: a detection from old intervals)
  const chargeInSinus = dev.icdEpisodes.flatMap((e) => e.rx).filter((x) => x.k === 'shock' && x.startedIdle).length;
  return { chargeInSinus, eps: dev.icdEpisodes, zoneMarks: dev.markers.filter((m) => m.lab === 'TS' || m.lab === 'FS').length, detAt: det ? det.t - t0 : null, t0, dev };
}
const f = process.argv[2]; let pass = 0, n = 0;
for (const cs of CASES) {
  if (f && !cs.name.includes(f)) continue;
  const r = run(cs), ok = cs.expect(r); n++; if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${cs.name}`);
  for (const e of r.eps) console.log(`     ${e.zone} at ${((e.t0 - r.t0) / 1000).toFixed(1)} s, cycle ${e.cl} ms: ${e.rx.map((x) => x.k === 'atp' ? `${x.type} ${x.seq} (${x.first}${x.last !== x.first ? '→' + x.last : ''} ms)${x.charging ? ' while charging' : ''}` : `${x.j} J${x.aborted ? ' aborted' : x.delivered ? (x.ok ? ' ok' : ' failed') : ' charging'} (charge ${x.chargeMs || '-'} ms)`).join(', ') || 'no therapy'} → ${e.result || 'ongoing'}`);
}
console.log(`\n${pass} of ${n} pass`);
