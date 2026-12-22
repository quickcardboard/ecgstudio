// Scar-related VT (claude/pacemaker round 59): on the app's heart, occlude an artery, let the infarct heal (or not), then
// give a ventricular extrastimulus on the T wave and report what starts: VT from the scar's border (its exit cell, QRS
// width, axis, V1 and the precordial transition) or, in acute ischaemia, VF.
//   node tools/scarvt.js [sites] [hours] [out.json]      sites: mLAD,dRCA,pLCx,… (default mLAD,dRCA,pLCx); hours default 720
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), B = M.coronary.allBranches;
const NODE = { pLAD: () => B.LAD[0], mLAD: () => B.LAD[Math.round(B.LAD.length * 0.22)], dLAD: () => B.LAD[Math.round(B.LAD.length * 0.6)],
  pRCA: () => B.RCA[0], dRCA: () => B.RCA[Math.round(B.RCA.length * 0.8)], pLCx: () => B.LCx[0], OM1: () => B.OM1[0] };
const sites = (process.argv[2] || 'mLAD,dRCA,pLCx').split(','), hours = +(process.argv[3] || 720), L = LH.LEADS, k = (n) => L.indexOf(n);
const outs = [];
for (const site of sites) for (const u of [0.2, 0.7]) {
  const S = new LH.Sim(M, { seed: 5 }); S.setRate(70); S.addOcclusion(NODE[site]()); S.setIschemiaTime(hours); S.run(2500);
  const rec = []; S.onSample((t, v) => rec.push(Array.from(v))); const t0 = S.t;
  S.rand = ((r0) => { let first = true; return () => (first ? (first = false, u) : r0()); })(S.rand);   // (the border cell picked by u)
  // the extrastimulus: an RV apical cell, 75% into the last beat's repolarisation
  let stim = -1; for (let c = 0; c < M.nVox; c++) if (A.label[c] === 2 && A.zuvc[c] < 0.3 && A.endo[c] && !S.blocked[c]) { stim = c; break; }
  // (the next beat, then 70% into its repolarisation and later in 20 ms steps until the stimulus captures: an S2 scan)
  let r = null;
  for (let tries = 0; tries < 8 && !(r && r.captured !== false && S.stimLog.length && !(S.t < S.refEnd[stim])); tries++) {
    const n0 = S.log.vent.length; while (S.log.vent.length === n0) S.run(5);
    const v2 = S.log.vent[S.log.vent.length - 1]; while (S.t < v2.on + 0.7 * (v2.repEnd - v2.on) + 20 * tries) S.run(2);
    if (S.t >= S.refEnd[stim] && !S.blocked[stim]) { r = S.stimulate(stim); break; }
  }
  if (!r) { console.log(site, 'no capture'); continue; }
  S.run(3500);
  const arr = S.arrhythmia; let out = { site, hours, u, stim: r.ronT ? (r.scarVt ? 'on T: scar VT' : 'on T: R-on-T') : 'not on T', arr: arr ? arr.type : 'none', exit: arr && arr.exit, cell: arr && arr.cell };
  if (arr && arr.type === 'vt') {
    const V = S.log.vent.filter((v) => v.on > S.t - 1500 && v.last); const b = V[V.length - 2];
    const i0 = Math.floor(b.on - t0), i1 = Math.ceil(b.last - t0) + 2, base = rec[Math.max(0, i0 - 3)];
    const y = (n) => rec.slice(i0, i1).map((q) => q[k(n)] - base[k(n)]), area = (n) => y(n).reduce((a, c) => a + c, 0);
    const mx = (n) => Math.max(...y(n)), mn = (n) => Math.min(...y(n)), prec = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], tr = prec.findIndex((n) => mx(n) > -mn(n));
    const c = arr.cell;
    Object.assign(out, { rate: Math.round(60000 / (V[V.length - 1].on - V[V.length - 2].on)), qrs: Math.round(b.last - b.on), axis: Math.round(Math.atan2(area('aVF'), area('I')) * 180 / Math.PI),
      V1: area('V1') > 0 ? 'RBBB-like' : 'LBBB-like', trans: tr < 0 ? 'none' : prec[tr], where: `${A.label[c] === 1 ? 'LV' : 'RV'} z ${A.zuvc[c].toFixed(2)} phi ${A.phi[c].toFixed(2)}${A.endo[c] ? ' endo' : ''}` });
    if (process.argv[4]) out.strip = { leads: L, y: rec.slice(i0 - 400, i0 + 500).map((q) => q.map((v, j) => +(v - base[j]).toFixed(3))) };
  }
  outs.push(out);
  const { strip, ...o } = out; console.log(JSON.stringify(o));
}
if (process.argv[4]) fs.writeFileSync(process.argv[4], JSON.stringify(outs));
