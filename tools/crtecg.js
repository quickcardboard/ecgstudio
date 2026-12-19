// CRT 12-leads for the author's review (CRT-P models, step 1): node tools/crtecg.js items.json titles.json [names]
// A CRT candidate's heart (sinus 70, left bundle branch block, first-degree AV block: PR ~260 ms, so the pacing comes
// before the own conduction as in a CRT patient) and each pacing arrangement: the ventricles paced a set
// time after the sinus P reaches the RA appendage (as a device tracking it with a short sensed AV delay), RV and/or LV,
// the LV lead in a coronary-sinus branch (Model.leadSites lv*), an LV–RV offset (vv > 0: LV first). Reports the QRS
// (the ventricles' total activation time), the LV dyssynchrony (mean activation of the LV free wall minus the septum),
// the frontal axis (blind reader) and R/S in I, V1, V6; saves 10 s at 250 Hz for drawing. MP='{...}' overrides model
// parameters (the heart-failure substrate: MP='{"pmjRetro":60}', slower muscle-to-Purkinje entry in the LV).
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/', LH = require(R + 'src/engine.js');
const { read } = require(R + 'tools/reader.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, Object.assign({}, ho.params, process.env.MP ? JSON.parse(process.env.MP) : {})), sites = M.leadSites(), L12 = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const CASES = [
  { id: 'normal', name: 'Sinus 70, normal conduction', lbbb: false, first: false },
  { id: 'lbbb', name: 'Sinus 70, left bundle branch block and first-degree AV block (the CRT candidate)' },
  { id: 'rv', name: 'LBBB, RV apex pacing only (AV 100 ms)', rv: 'rvApex' },
  { id: 'lv', name: 'LBBB, LV pacing only, lateral vein (AV 100 ms)', lv: 'lvLateral' },
  { id: 'bivLat', name: 'LBBB, biventricular: RV apex + LV lateral vein, simultaneous', rv: 'rvApex', lv: 'lvLateral' },
  { id: 'bivLat30', name: 'LBBB, biventricular: RV apex + LV lateral vein, LV first by 30 ms', rv: 'rvApex', lv: 'lvLateral', vv: 30 },
  { id: 'bivPL', name: 'LBBB, biventricular: RV apex + LV posterolateral vein', rv: 'rvApex', lv: 'lvPosterolateral' },
  { id: 'bivAL', name: 'LBBB, biventricular: RV apex + LV anterolateral vein', rv: 'rvApex', lv: 'lvAnterolateral' },
  { id: 'bivAnt', name: 'LBBB, biventricular: RV apex + LV anterior vein', rv: 'rvApex', lv: 'lvAnterior' },
  { id: 'bivInf', name: 'LBBB, biventricular: RV apex + LV middle cardiac vein', rv: 'rvApex', lv: 'lvInferior' },
  { id: 'bivLatAp', name: 'LBBB, biventricular: RV apex + LV lateral vein, apical', rv: 'rvApex', lv: 'lvLateralApical' },
  { id: 'bivLatBa', name: 'LBBB, biventricular: RV apex + LV lateral vein, basal', rv: 'rvApex', lv: 'lvLateralBasal' },
  { id: 'bivSept', name: 'LBBB, biventricular: RV septum + LV lateral vein', rv: 'rvSeptum', lv: 'lvLateral' },
  { id: 'bivLong', name: 'LBBB, biventricular with a long AV delay (230 ms): fusion with the own conduction', rv: 'rvApex', lv: 'lvLateral', av: 230 },
];
const only = process.argv[4] ? process.argv[4].split(',') : null;
const items = [];
for (const k of CASES.filter((c) => !only || only.includes(c.id))) {
  const S = new LH.Sim(M, { seed: 1 }); S.setRate(70); if (k.lbbb !== false) S.setBlock('LBB', 'complete'); if (k.first !== false) S.setBlock('AVN', 'first');
  const rec = []; let on = false; S.onSample((t, v) => { if (on) rec.push(Array.from(v)); });
  const raTip = sites.ra.tip, av = k.av || 100, vv = k.vv || 0; let seenA = -1e9, due = null;
  while (S.t < 13000) {
    if (S.t >= 3000) on = true;
    if (S.tAct[raTip] > seenA + 200) { seenA = S.tAct[raTip]; if (k.rv || k.lv) due = seenA + av; }
    if (due !== null && S.t >= due) {
      const lvT = S.t, rvT = S.t + (k.lv ? vv : 0);
      if (k.lv) S.pace(k.lv, { time: lvT }); if (k.rv) S.pace(k.rv, { time: rvT }); due = null;
    }
    S.step();
  }
  // (LV dyssynchrony: the free wall |phi| > 1.4 against the septum |phi| < 0.5, mean activation of the last beat's LV cells)
  { const vl = S.log.vent[S.log.vent.length - 1]; let fw = 0, nf = 0, se = 0, ns = 0;
    for (let c = 0; c < M.nVox; c++) { if (A.label[c] !== LH.LAB.LV || M.kind[c] !== LH.KIND.VENT || S.tAct[c] < vl.on - 1) continue; const ph = Math.abs(A.phi[c]); if (ph > 1.4) { fw += S.tAct[c]; nf++; } else if (ph < 0.5) { se += S.tAct[c]; ns++; } }
    k._dys = Math.round(fw / nf - se / ns); }
  const b64 = (a) => Buffer.from(new Int16Array(a).buffer).toString('base64');
  const leads = L12.map((n) => { const ki = LH.LEADS.indexOf(n), x = []; for (let i = 0; i < 2500; i++) x.push(Math.max(-32000, Math.min(32000, Math.round(rec[i * 4][ki] * 1000)))); return b64(x); });
  const V = S.log.vent.filter((v) => v.on > 3000), act = Math.round(V.reduce((s, v) => s + v.last - v.on, 0) / V.length);
  const rr = Math.round(60000 / ((V[V.length - 1].on - V[0].on) / (V.length - 1)));
  const vb = V[V.length - 2]; let axis = null; try { axis = read(rec, Math.round(vb.on - 3000), 60000 / rr).m.axis; } catch (e) {}
  // (the QRS window from the activation itself: the pacing spikes upset the reader's onset)
  const q0 = Math.round(vb.on - 3000) + 4, q1 = Math.round(vb.last - 3000) + 8;
  const lead = (n) => { const ki = LH.LEADS.indexOf(n), b = rec[Math.max(0, q0 - 30)][ki]; let mx = 0, mn = 0; for (let t = q0; t <= q1; t++) { const y = rec[t][ki] - b; mx = Math.max(mx, y); mn = Math.min(mn, y); } return `${n} ${mx.toFixed(1)}/${(-mn).toFixed(1)}`; };
  items.push({ title: k.name, hz: 250, leads, id: k.id });
  console.log(`${String(items.length).padStart(2, '0')} ${k.id.padEnd(9)} activation ${act} ms, LV free wall − septum ${k._dys} ms, axis ${axis}°, R/S mV: ${lead('I')}, ${lead('V1')}, ${lead('V6')} | ${k.name}`);

}
fs.writeFileSync(process.argv[2], JSON.stringify(items));
fs.writeFileSync(process.argv[3], JSON.stringify(items.map((it) => [it.title])));
