// CRT scenarios (the author, 2026-12-26: "move the atrial lead and test crt scenarios"): a CRT-P at its nominal settings (DDD 60,
// AV delay 100 ms sensed / 130 ms paced, RV apex and LV lateral vein) on the app's heart. For each scenario: the ventricular beats
// that are biventricular (both pulses capture, before the heart's own QRS has begun), how long before or after the pulse the QRS
// begins, the ventricles' activation time and the LV free wall's delay behind the septum (the dyssynchrony), each against what
// should happen.   node tools/crtcheck.js [part/of]      (0/3, 1/3 and 2/3 at once: about a minute; ROOT=<folder>: another version)
const fs = require('fs'), path = require('path'), R = (process.env.ROOT || path.resolve(__dirname, '..')) + '/';
const LH = require(R + 'src/engine.js'), Device = require(R + 'src/device.js'), json = JSON.parse(fs.readFileSync(R + 'src/anatomy.json'));
const hearts = {}, heart = (o) => { const k = JSON.stringify(o); if (!hearts[k]) { const h = LH.hypertrophyOptions(o), A = new LH.Anatomy(json, h.anatomy); hearts[k] = new LH.Model(A, h.params); } return hearts[k]; };
const CRT = { mode: 'DDD', sav: 100, pav: 130, lvLead: 'lvLateral' }, full = (r) => r.biv >= 95;
const lbbb = (S) => S.setBlock('LBB', 'complete');
const CASES = [
  { name: 'Normal conduction, sinus 72', expect: full },
  { name: 'LBBB, sinus 72', set: lbbb, expect: (r) => full(r) && r.dys < 25 },
  { name: 'LBBB, sinus 72, the CRT off (for comparison)', set: lbbb, off: true, expect: (r) => r.biv === 0 && r.dys > 30 },
  { name: 'LBBB and heart failure, sinus 72', set: (S) => { S.setHeartFailure(true); lbbb(S); }, expect: full },
  { name: 'LBBB and first-degree AV block, sinus 72', set: (S) => { lbbb(S); S.setBlock('AVN', 'first'); }, expect: full },
  { name: 'LBBB, sinus 45: atrial and biventricular pacing at 60', set: lbbb, bpm: 45, expect: (r) => full(r) && r.ap >= 95 && Math.abs(r.rate - 60) < 3 },
  { name: 'LBBB, sinus 100', set: lbbb, bpm: 100, expect: full },
  { name: 'LBBB, sinus 125 (just under the upper tracking rate, 130)', set: lbbb, bpm: 125, expect: full },
  { name: 'LBBB, sinus 145 (over the upper tracking rate): biventricular pacing falls', set: lbbb, bpm: 145, expect: (r) => r.biv < 95 },
  { name: 'Complete heart block, sinus 72', set: (S) => S.setBlock('HIS', 'complete'), expect: full },
  { name: 'RBBB, sinus 72', set: (S) => S.setBlock('RBB', 'complete'), expect: full },
  { name: 'LBBB with AF conducted fast: biventricular pacing is lost', set: (S) => { lbbb(S); S.startArrhythmia('af'); }, expect: (r) => r.biv < 50 },
  { name: 'LBBB with AF and complete heart block (AV node ablation)', set: (S) => { S.setBlock('HIS', 'complete'); S.startArrhythmia('af'); }, expect: full },
  { name: 'LBBB with PVC bigeminy: about half of the beats', set: (S) => { lbbb(S); S.setEctopy({ chamber: 'v', every: 1 }); }, expect: (r) => r.biv > 25 && r.biv < 75 },
  { name: 'LBBB, long AV delays (250/280): the own conduction comes first', set: lbbb, dev: { sav: 250, pav: 280 }, expect: (r) => r.biv === 0 && r.dys > 30 },
  { name: 'LBBB, LV output 0.5 V (threshold 1 V): the LV pulse does not capture', set: lbbb, dev: { lvOutput: { volts: 0.5, pw: 0.4 } }, expect: (r) => r.biv === 0 },
  // (with first-degree AV block: otherwise the septum's own beat, 145 ms, joins in before the later RV pulse and hides the offset)
  { name: 'LBBB and first-degree AV block, LV first by 30 ms: the free wall leads', set: (S) => { lbbb(S); S.setBlock('AVN', 'first'); }, dev: { vvDelay: 30 }, expect: (r) => full(r) && r.dys < -10 },
  { name: 'LBBB and first-degree AV block, RV first by 30 ms: the free wall lags', set: (S) => { lbbb(S); S.setBlock('AVN', 'first'); }, dev: { vvDelay: -30 }, expect: (r) => full(r) && r.dys > 10 },
  ...['lvAnterior', 'lvAnterolateral', 'lvPosterolateral', 'lvInferior', 'lvLateralApical', 'lvLateralBasal'].map((v) => ({ name: `LBBB, LV lead in ${v}`, set: lbbb, dev: { lvLead: v }, expect: full })),
  { name: 'LBBB, atrial lead on the lateral wall', set: lbbb, dev: { aLead: 'raLateral' }, info: true },
  { name: 'LBBB, atrial lead on the low septum', set: lbbb, dev: { aLead: 'raLowSeptal' }, info: true },
  { name: 'LVH and LBBB, sinus 72', heart: { lvh: true }, set: lbbb, expect: full },
  { name: 'RVH, sinus 72', heart: { rvh: true }, expect: full },
  { name: 'Enlarged right atrium and LBBB, sinus 72', set: (S) => { S.setAtrialEnlargement({ ra: true }); lbbb(S); }, expect: full },
  { name: 'An ordinary dual-chamber pacemaker (150/180), normal conduction: stays out of the way', dev: { sav: 150, pav: 180, lvLead: null }, expect: (r) => r.vp === 0 },
  { name: 'An ordinary dual-chamber pacemaker (150/180), complete heart block: paces every beat', set: (S) => S.setBlock('HIS', 'complete'), dev: { sav: 150, pav: 180, lvLead: null }, expect: (r) => r.vp === 100 },
];
const [pi, of] = (process.argv[2] || '0/1').split('/').map(Number); let pass = 0, n = 0;
CASES.forEach((k, i) => {
  if (i % of !== pi) return;
  const M = heart(k.heart || {}), A = M.A, S = new LH.Sim(M, { seed: 1 }); S.setRate(k.bpm || 72); if (k.set) k.set(S); S.run(k.name.includes('AF') ? 2500 : 700);
  const cfg = { ...CRT, ...(k.dev || {}) }, D = k.off ? null : new Device(S, cfg); if (D) S.device = D;
  const stims = new Map(), beats = [], lvTip = cfg.lvLead && M.leadSites()[cfg.lvLead].tip, rvTip = M.leadSites()[cfg.vLead || 'rvApex'].tip, t1 = S.t + 3000, end = S.t + 11000;
  while (S.t < end) {
    S.run(20); for (const s of S.stimLog) if (s.paced && s.t > t1) stims.set(s.t + ':' + s.cell, s);
    const v = S.log.vent[S.log.vent.length - 1];   // (each beat measured 220 ms after it begins, or at once if the next is early)
    if (v && v.on > t1 && S.t > v.on + 220 && !beats.some((b) => b.v === v)) {
      let fw = 0, nf = 0, se = 0, ns = 0;
      for (let c = 0; c < M.nVox; c++) { if (A.label[c] !== LH.LAB.LV || M.kind[c] !== LH.KIND.VENT || S.tAct[c] < v.on - 1) continue; const ph = Math.abs(A.phi[c]); if (ph > 1.4) { fw += S.tAct[c]; nf++; } else if (ph < 0.5) { se += S.tAct[c]; ns++; } }
      beats.push({ v, dys: fw / nf - se / ns, tip: S.tAct[rvTip], lv: lvTip ? S.tAct[lvTip] : NaN });
    }
  }
  const P = [...stims.values()], med = (a) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : NaN); let biv = 0; const lead = [];
  for (const b of beats) {
    const near = P.filter((s) => Math.abs(s.t - b.v.on) < 70 && M.kind[s.cell] === LH.KIND.VENT), l = near.find((s) => s.cell === lvTip), r = near.find((s) => s.cell !== lvTip);
    if (r || l) lead.push(b.v.on - Math.min(...near.map((s) => s.t)));
    // (captured: the muscle under the tip fired with its pulse; the log's own flag marks only the last of two pulses in one ms)
    if (r && l && Math.abs(b.tip - r.t) < 3 && Math.abs(b.lv - l.t) < 3 && b.v.on >= Math.min(r.t, l.t) - 1) biv++;
  }
  const mk = D ? D.markers.filter((x) => x.t > t1) : [], c = (q) => mk.filter((x) => x.code === q).length, V = beats.map((b) => b.v);
  const r = { biv: Math.round(100 * biv / beats.length), vp: Math.round(100 * c('VP') / Math.max(1, c('VP') + c('VS'))), ap: Math.round(100 * c('AP') / Math.max(1, c('AP') + c('AS'))), dys: Math.round(med(beats.map((b) => b.dys))), act: Math.round(med(V.map((v) => v.last - v.on))), lead: Math.round(med(lead)), rate: Math.round(60000 * (V.length - 1) / (V[V.length - 1].on - V[0].on)) };
  const ok = k.info || k.expect(r); n++; if (ok) pass++;
  console.log(`${String(i + 1).padStart(2, '0')} ${k.info ? 'info' : ok ? 'PASS' : 'FAIL'} ${k.name}: biventricular ${r.biv}%, ${r.rate}/min, atrium paced ${r.ap}%, V paced ${r.vp}%${lead.length ? `, QRS begins ${r.lead} ms after the pulse` : ''}, activation ${r.act} ms, free wall − septum ${r.dys} ms`);
});
console.log(`part ${pi}/${of}: ${pass} of ${n} pass`);
