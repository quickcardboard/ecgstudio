// ATP on a reentrant VT (ICD module): runs Burst, Ramp and Scan from the RV apex against circuit VTs on the app's heart
// (each episode draws its own window, as in the app) and reports how often each ends the VT on the first sequence and
// within three, and how often it speeds the VT up.
//   node tools/atpcheck.js ['{"cls":[360,280],"n":24,"seed0":1,"coupling":84,"verbose":false}']
//   (erpO, win, pEnd: fixed values for every episode instead of drawn ones)
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), site = M.leadSites().rvApex;
const arg = JSON.parse(process.argv[2] || '{}'), CLS = arg.cls || [360, 280], N = arg.n || 24, SEED0 = arg.seed0 || 1;
// (a VT exit on the LV free wall, away from the apex: the paced wave has to travel to it)
const exit = (() => { const a = M.A; let best = -1, bd = Infinity; for (let c = 0; c < M.nVox; c++) { if (M.kind[c] !== 2 || a.label[c] !== 1 || !a.epi[c]) continue; const d = (a.zuvc[c] - 0.5) ** 2 + (a.phi[c] - 0.6) ** 2; if (d < bd) { bd = d; best = c; } } return best; })();
// one ATP sequence: pulse intervals (ms) for the scheme at sequence k (0-based)
function seqOf(type, vtCl, k, o) {
  const first = Math.round(vtCl * o.cl / 100), iv = [];
  for (let i = 0; i < o.pulses; i++) iv.push(Math.max(o.min, type === 'Ramp' ? first - i * o.dec : type === 'Scan' ? first - k * o.dec : first));
  return iv;
}
function trial(cl, type, seed) {
  const S = new LH.Sim(M, { seed }); S.setRate(70); S.run(1500);
  S.startArrhythmia('vt', { circuit: true, cl, cell: exit, erpO: arg.erpO, win: arg.win, pEnd: arg.pEnd }); S.run(3000);
  const o = { pulses: 8, cl: arg.coupling || 84, dec: 10, min: 200 }, out = [];
  for (let k = 0; k < 3; k++) {
    // (the first pulse at the coupling interval after the VT beat reaches the RV lead, as a device times it)
    const t0 = S.tAct[site.tip]; while (S.tAct[site.tip] === t0) S.step();
    const iv = seqOf(type, cl, k, o); let t = S.tAct[site.tip] + iv[0];
    for (const x of iv) { while (S.t < t) S.step(); S.pace(site, {}); t += x; }
    S.run(1500);
    const d = S.drivers[0], state = !S.drivers.length ? 'ended' : S.arrhythmia && S.arrhythmia.type === 'vf' ? 'VF' : d.cl < cl ? 'faster' : 'continues';
    out.push(state); if (state !== 'continues') break;
  }
  return out;
}
const pct = (a, n) => `${a}/${n} (${Math.round(100 * a / n)}%)`;
for (const cl of CLS) {
  console.log(`\nVT ${cl} ms (${Math.round(60000 / cl)}/min), ${N} episodes, first pulse at ${arg.coupling || 84}%`);
  for (const type of ['Burst', 'Ramp', 'Scan']) {
    const res = []; for (let i = 0; i < N; i++) res.push(trial(cl, type, SEED0 + i));
    if (arg.verbose) console.log('  ' + res.map((r) => r.join('>')).join(' | '));
    const first = res.filter((r) => r[0] === 'ended').length, any = res.filter((r) => r.includes('ended')).length, fast = res.filter((r) => r.some((x) => x === 'faster' || x === 'VF')).length;
    console.log(`  ${type.padEnd(5)} first sequence ${pct(first, N)}, within 3 ${pct(any, N)}, sped up ${pct(fast, N)}`);
  }
}
