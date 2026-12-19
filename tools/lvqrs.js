// The CRT vector test's paced QRS (claude/pacemaker round 46): node tools/lvqrs.js [sites]  (~10 min)
// On the heart-failure substrate with left bundle branch block (the CRT patient: Sim.setHeartFailure, LBB complete, first-
// degree AV block so the pacing comes first), sinus 70, the ventricles paced 100 ms after the sinus P reaches the RA
// appendage: for each LV site and cathode pole (D1, M2, M3, P4), biventricular with the RV apex at an LV–RV offset vv
// (+: LV first), and LV only. QRS: the ventricles' total activation time of the last beat (ms). Also RV only and the own
// LBBB. Writes src/lv_qrs.json { own, rv, sites: { site: [ per pole: { vv: qrs, LV: qrs } ] } }.
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/', LH = require(R + 'src/engine.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), sites = M.leadSites();
const LV = process.argv[2] ? process.argv[2].split(',') : ['lvAnterior', 'lvAnterolateral', 'lvLateral', 'lvPosterolateral', 'lvInferior', 'lvLateralApical', 'lvLateralBasal'];
const VV = [80, 40, 20, 0, -20, -40];
function run(lv, pole, rv, vv) {
  const S = new LH.Sim(M, { seed: 1 }); S.setHeartFailure(true); S.setRate(70); S.setBlock('LBB', 'complete'); S.setBlock('AVN', 'first');
  const raTip = sites.ra.tip; let seenA = -1e9, due = null;
  while (S.t < 4300) {
    if (S.tAct[raTip] > seenA + 200) { seenA = S.tAct[raTip]; if (lv || rv) due = seenA + 100; }
    if (due !== null && S.t >= due) {
      const s = lv ? sites[lv] : null, lvSite = s ? { ...s, tip: s.poles[pole] } : null;
      if (lvSite) S.pace(lvSite, { time: S.t + Math.max(0, rv ? -vv : 0) }); if (rv) S.pace(rv, { time: S.t + Math.max(0, lv ? vv : 0) }); due = null;
    }
    S.step();
  }
  const v = S.log.vent.filter((x) => x.on < S.t - 400).pop(); return Math.round(v.last - v.on);   // (the last complete beat)
}
const out = fs.existsSync(R + 'src/lv_qrs.json') ? JSON.parse(fs.readFileSync(R + 'src/lv_qrs.json')) : { sites: {} };
const t0 = Date.now();
out.own = run(null, 0, null, 0); out.rv = run(null, 0, 'rvApex', 0); console.log('own', out.own, 'RV only', out.rv, (Date.now() - t0) / 1000, 's');
for (const k of LV) {
  out.sites[k] = [0, 1, 2, 3].map((p) => { const o = { LV: run(k, p, null, 0) }; for (const vv of VV) o[vv] = run(k, p, 'rvApex', vv); return o; });
  console.log(k, out.sites[k].map((o) => `LV ${o.LV} | ` + VV.map((vv) => `${vv}:${o[vv]}`).join(' ')).join('  //  '), Math.round((Date.now() - t0) / 1000), 's');
  fs.writeFileSync(R + 'src/lv_qrs.json', JSON.stringify(out));
}
