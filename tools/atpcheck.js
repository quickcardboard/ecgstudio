// ATP on a reentrant VT (ICD module): runs Burst, Ramp and Scan from the RV apex against VTs of different rates and
// excitable gaps, on the app's heart, and reports what each sequence did (ended the VT, entrained it, sped it up).
//   node tools/atpcheck.js ['{"cls":[300,360,420],"erpO":[0.75,0.8,0.85],"seeds":[1,2,3],"coupling":84}']
//   (erpO 0: the window drawn for each episode, as in the app; coupling: the first interval, % of the VT cycle)
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), site = M.leadSites().rvApex;
const arg = JSON.parse(process.argv[2] || '{}'), CLS = arg.cls || [300, 360, 420], ERPO = arg.erpO || [0.75, 0.8, 0.85];
// (a VT exit on the LV free wall, away from the apex: the paced wave has to travel to it)
const exit = (() => { const a = M.A; let best = -1, bd = Infinity; for (let c = 0; c < M.nVox; c++) { if (M.kind[c] !== 2 || a.label[c] !== 1 || !a.epi[c]) continue; const d = (a.zuvc[c] - 0.5) ** 2 + (a.phi[c] - 0.6) ** 2; if (d < bd) { bd = d; best = c; } } return best; })();
// one ATP sequence: pulse intervals (ms) for the scheme at sequence k (0-based)
function seqOf(type, vtCl, k, o) {
  const first = Math.round(vtCl * o.cl / 100), iv = [];
  for (let i = 0; i < o.pulses; i++) iv.push(Math.max(o.min, type === 'Ramp' ? first - i * o.dec : type === 'Scan' ? first - k * o.dec : first));
  return iv;
}
function trial(cl, erpO, type, seed) {
  const S = new LH.Sim(M, { seed }); S.setRate(70); S.run(1500);
  S.startArrhythmia('vt', { circuit: true, cl, erpO: erpO || undefined, cell: exit }); S.run(3000);   // (erpO 0: drawn for the episode, as in the app)
  const o = { pulses: 8, cl: arg.coupling || 84, dec: 10, min: 200 }, out = [];
  for (let k = 0; k < 3; k++) {
    if (!S.drivers.length) break;
    const iv = seqOf(type, cl, k, o); let t = S.t + 37;   // (the first pulse a little after the last sensed beat)
    for (const x of iv) { while (S.t < t) S.step(); S.pace(site, {}); t += x; }
    S.run(1200);
    const L = (S.vtcLog || []).filter((e) => e.t > S.t - 3500).map((e) => e.k);
    const state = !S.drivers.length ? 'ENDED' : S.arrhythmia && S.arrhythmia.type === 'vf' ? 'VF' : S.drivers[0].cl < cl ? `faster (${S.drivers[0].cl} ms)` : 'continues';
    out.push(`${type} seq ${k + 1} [${iv[0]}${iv[iv.length - 1] !== iv[0] ? '→' + iv[iv.length - 1] : ''} ms]: ${state} (${L.filter((x) => x === 'reset').length} resets${L.includes('end') ? ', ended' : ''}${L.includes('accel') ? ', sped up' : ''})`);
    if (state !== 'continues') break;
    S.vtcLog = [];
  }
  return out;
}
// (with seeds: how often each scheme ended the VT, and on which sequence, over that many runs)
const SEEDS = arg.seeds || [7];
for (const cl of CLS) for (const erpO of ERPO) {
  console.log(`\nVT ${cl} ms (${Math.round(60000 / cl)}/min), ${erpO ? `window ${Math.round(0.62 * cl)}–${Math.round(erpO * cl)} ms (gap ${Math.round((1 - erpO) * 100)}%)` : 'window drawn for each episode'}`);
  for (const type of ['Burst', 'Ramp', 'Scan']) {
    if (SEEDS.length === 1) { console.log('  ' + trial(cl, erpO, type, SEEDS[0]).join('\n  ')); continue; }
    const res = SEEDS.map((sd) => trial(cl, erpO, type, sd)), end = res.map((r) => r.findIndex((x) => / ENDED/.test(x)));
    const fast = res.filter((r) => r.some((x) => /faster|VF/.test(x))).length;
    console.log(`  ${type.padEnd(5)} ended ${end.filter((k) => k >= 0).length}/${SEEDS.length} (sequence ${end.filter((k) => k >= 0).map((k) => k + 1).join(', ') || '-'})${fast ? `, sped up ${fast}` : ''}`);
  }
}
