// ICD discriminator check (claude/pacemaker round 56): what onset, stability and morphology read for each rhythm on the
// app's heart, and whether the device withholds or treats. SVTs (sinus tachycardia rising gradually, AF with a fast
// response, atrial flutter 2:1) should be withheld; VTs treated.
//   node tools/disccheck.js [name filter]
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js'), Device = require(R + 'src/device.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params);
const exit = (() => { const a = M.A; let best = -1, bd = Infinity; for (let c = 0; c < M.nVox; c++) { if (M.kind[c] !== 2 || a.label[c] !== 1 || !a.epi[c]) continue; const d = (a.zuvc[c] - 0.5) ** 2 + (a.phi[c] - 0.6) ** 2; if (d < bd) { bd = d; best = c; } } return best; })();
const easy = { erpO: 0.9, win: 0.14, pEnd: 1 };
const svt = (r) => r.eps.length >= 1 && r.eps.every((e) => e.svt && e.rx.length === 0);
const treated = (r) => r.eps.length >= 1 && r.eps.every((e) => !e.svt) && r.eps.some((e) => e.rx.length > 0);
const CASES = [
  { name: 'Sinus tachycardia rising gradually to 180/min: withheld (onset)', ramp: [100, 180], ms: 40000, expect: svt },
  { name: 'Atrial tachycardia, sudden onset at 180/min: withheld (morphology)', at: 180, ms: 30000, expect: svt },
  { name: 'AF set to 180/min: withheld when detected', af: 180, ms: 40000, expect: svt },
  { name: 'Atrial flutter 2:1, 145/min (VT-1 from 140): withheld (morphology)', flutter: 170, vt1: 140, ms: 30000, expect: svt },
  { name: 'Atrial flutter 2:1, 145/min (VT-1 from 140), morphology off: treated as VT (inappropriate ATP)', flutter: 170, vt1: 140, disc: { morph: { on: false, v: 70 } }, ms: 30000,
    expect: (r) => r.eps.length >= 1 && r.eps[0].rx.length >= 1 },
  { name: 'VT 167/min: treated (sudden, stable, morphology differs)', vt: { cl: 360, ...easy }, ms: 30000, expect: (r) => r.eps.length === 1 && !r.eps[0].svt && r.eps[0].result === 'terminated' },
  { name: 'VT 188/min: treated', vt: { cl: 320, ...easy }, ms: 30000, expect: (r) => r.eps.length === 1 && !r.eps[0].svt && r.eps[0].result === 'terminated' },
  { name: 'AF set to 180/min, time-out 1 min: withheld, then treated', af: 180, disc: { timeout: { on: true, v: 1 } }, ms: 120000,
    expect: (r) => r.eps.length >= 1 && r.eps[0].svt && r.eps[0].timeout && r.eps[0].rx.length >= 1 },
  // (a dual chamber ICD, claude/pacemaker round 62: the atrial lead decides where the rhythm comes from)
  { name: 'Dual chamber, AF at 180/min: A faster than V, withheld', dual: true, af: 180, ms: 60000, expect: svt },
  { name: 'Dual chamber, VT 188/min: V faster than A, treated', dual: true, vt: { cl: 320 }, ms: 30000, expect: treated },
  { name: 'Dual chamber, VT 188/min with morphology off: still treated (A>V)', dual: true, vt: { cl: 320 }, disc: { morph: { on: false, v: 70 } }, ms: 30000, expect: treated },
];
function run(cs) {
  const S = new LH.Sim(M, { seed: cs.seed || 1 }); S.setRate(cs.ramp ? cs.ramp[0] : 70); S.run(1500);
  const icd = {}; if (cs.vt1) { icd.zones = JSON.parse(JSON.stringify(Device.ICD_NOMINAL.zones)); icd.zones[0].from = cs.vt1; }
  if (cs.disc) { icd.disc = JSON.parse(JSON.stringify(Device.ICD_NOMINAL.disc)); Object.assign(icd.disc, cs.disc); }
  // (a dual chamber ICD, cs.dual: an atrial lead, so the A>V discriminator can speak)
  const dev = new Device(S, cs.dual ? { mode: 'DDD', lowerRate: 40, upperTrackRate: 140, icd } : { mode: 'VVI', lowerRate: 40, icd }); S.device = dev;
  S.run(6000);   // (the sinus template)
  const t0 = S.t;
  if (cs.vt) S.startArrhythmia('vt', { circuit: true, cell: exit, ...cs.vt });
  if (cs.at) { S.startArrhythmia('ectopic'); S.setRate(cs.at); }
  if (cs.af) { S.startArrhythmia('af'); S.setVentricularResponse(cs.af); }
  if (cs.flutter) { S.startArrhythmia('flutter'); S.setVentricularResponse(cs.flutter); }
  while (S.t < t0 + cs.ms) {
    S.step();
    if (cs.ramp && (S.t - t0) % 1000 === 0) S.setRate(Math.min(cs.ramp[1], cs.ramp[0] + (cs.ramp[1] - cs.ramp[0]) * (S.t - t0) / 20000));
  }
  const iv = dev.icdS.iv.slice(-12); console.log("     last intervals", iv.join(" "));
  return { eps: dev.icdEpisodes, t0, tplN: dev.icdS.tplN, morph: dev.icdS.morph.slice() };
}
const f = process.argv[2]; let pass = 0, n = 0;
const dTxt = (d) => !d ? 'no verdict' : [d.av ? `A ${d.av.a} V ${d.av.v}${d.av.svt ? ' (A>V)' : d.av.vt ? ' (V>A)' : ' (1:1)'}` : '', d.onset ? `onset ${d.onset.pct}%${d.onset.svt ? ' (gradual)' : ''}` : '', d.stab ? `stability ${d.stab.ms} ms${d.stab.svt ? ' (unstable)' : ''}` : '', d.morph ? `morphology ${d.morph.n}/${d.morph.of} match, mean ${d.morph.pct}%${d.morph.svt ? ' (SVT)' : ''}` : ''].filter(Boolean).join(', ');
for (const cs of CASES) {
  if (f && !cs.name.includes(f)) continue;
  const r = run(cs), ok = cs.expect(r); n++; if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${cs.name}`);
  for (const e of r.eps) console.log(`     ${e.zone} at ${((e.t0 - r.t0) / 1000).toFixed(1)} s, cycle ${e.cl} ms${e.svt ? ', withheld' : ''}${e.timeout ? ', time-out' : ''}: ${dTxt(e.disc)}; ${e.rx.map((x) => x.k === 'atp' ? x.type : x.j + ' J').join(', ') || 'no therapy'} → ${e.result || 'ongoing'}`);
  console.log(`     template beats ${r.tplN}; last matches ${r.morph.join(' ')}`);
}
console.log(`\n${pass} of ${n} pass`);
