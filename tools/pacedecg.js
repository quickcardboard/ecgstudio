// Paced ECGs for the author's review (pacemaker module, phase 1): node tools/pacedecg.js items.json titles.json, then draw
// them as the reading batches are drawn. A simple test loop does the timing here (no device module yet): sensing is a new
// activation at a lead tip; VVI, AAI and DDD at a lower rate of 60, paced AV 180 ms, sensed AV 150 ms, 2.0 V (the author's nominal values).
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/', LH = require(R + 'src/engine.js');
const { read } = require(R + 'tools/reader.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), sites = M.leadSites(), L12 = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const cases = [
  { name: 'VVI 60, RV apex, bipolar (complete heart block)', sinus: 72, chb: true, v: 'rvApex', mode: 'VVI' },
  { name: 'VVI 60, RV septum, bipolar (complete heart block)', sinus: 72, chb: true, v: 'rvSeptum', mode: 'VVI' },
  { name: 'VVI 60, RV apex, unipolar (complete heart block)', sinus: 72, chb: true, v: 'rvApex', mode: 'VVI', uni: true },
  { name: 'AAI 60, RA appendage, bipolar (sinus 50)', sinus: 50, a: 'ra', mode: 'AAI' },
  { name: 'DDD 60, AV paced: RA appendage then RV apex, AV delay 180 ms (complete heart block, sinus 50)', sinus: 50, chb: true, a: 'ra', v: 'rvApex', mode: 'DDD', pav: 180, sav: 150 },
  { name: 'DDD tracking sinus 80: RV apex 150 ms after each sensed P (complete heart block)', sinus: 80, chb: true, a: 'ra', v: 'rvApex', mode: 'DDD', pav: 180, sav: 150 },
];
const items = [], cl = 1000;
for (const k of cases) {
  const S = new LH.Sim(M, { seed: 1 }); S.setRate(k.sinus); if (k.chb) S.setBlock('HIS', 'complete');
  const rec = []; let recording = false; S.onSample((t, v) => { if (recording) rec.push(Array.from(v)); });
  const aTip = k.a ? sites[k.a].tip : null, vTip = k.v ? sites[k.v].tip : null;
  let lastA = -1e9, lastV = -1e9, vDue = null, seenA = -1e9, seenV = -1e9;
  const total = 13000;
  while (S.t < total) {
    if (S.t >= 3000 && !recording) recording = true;
    const t = S.t;
    // sensing: a new activation at a tip (not from our own pulse) is a sensed event
    if (aTip !== null && S.tAct[aTip] > seenA) { seenA = S.tAct[aTip]; if (seenA - lastA > 60) { lastA = seenA; if (k.mode === 'DDD' && vDue === null) vDue = seenA + k.sav; } }
    if (vTip !== null && S.tAct[vTip] > seenV) { seenV = S.tAct[vTip]; if (seenV - lastV > 60) { lastV = seenV; vDue = null; } }
    if (k.mode === 'VVI' && t - lastV >= cl) { S.pace(k.v, { unipolar: !!k.uni }); lastV = t; }
    if (k.mode === 'AAI' && t - lastA >= cl) { S.pace(k.a, { unipolar: !!k.uni }); lastA = t; }
    if (k.mode === 'DDD') {
      if (t - lastA >= cl - k.pav && t - lastV >= cl - k.pav && vDue === null) { S.pace(k.a); lastA = t; vDue = t + k.pav; }
      if (vDue !== null && t >= vDue) { S.pace(k.v); lastV = t; vDue = null; }
    }
    S.step();
  }
  const b64 = (a) => Buffer.from(new Int16Array(a).buffer).toString('base64');
  const leads = L12.map((n) => { const ki = LH.LEADS.indexOf(n), x = []; for (let i = 0; i < 2500; i++) x.push(Math.max(-32000, Math.min(32000, Math.round(rec[i * 4][ki] * 1000)))); return b64(x); });
  const V = S.log.vent.filter((v) => v.on > 3000), qrs = Math.round(V.reduce((s, v) => s + v.last - v.on, 0) / V.length);
  const rr = Math.round(60000 / ((V[V.length - 1].on - V[0].on) / (V.length - 1)));
  let axis = null; try { const vb = V[V.length - 2]; const r = read(rec, Math.round(vb.on - 3000), 60000 / rr); axis = r.m.axis; } catch (e) {}
  items.push({ title: k.name, hz: 250, leads });
  console.log(`${String(items.length).padStart(2, '0')} ${k.name} | ventricular ${rr}/min, QRS ${qrs} ms, axis ${axis}°`);
}
fs.writeFileSync(process.argv[2], JSON.stringify(items));
fs.writeFileSync(process.argv[3], JSON.stringify(items.map((it) => [it.title])));
