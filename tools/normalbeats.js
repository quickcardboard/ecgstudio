// Records the normal beat for "Compare with normal" (src/normalbeat.js) → src/normal_beats.json. Run again after any engine
// change that alters the normal ECG (tools/normalcheck.js says when the recording is out of date):
//   node tools/normalbeats.js
// The app's healthy heart (hypertrophyOptions({})), without the 0.05 Hz high-pass (the page adds the baseline of the ECG it is laid
// over). Apart, so they can be placed on their own:
//   v: the ventricles alone (the His bundle paced, the AV node blocked) at steady cycle lengths from 240 to 2100 ms; from the QRS onset
//   p: the atria alone (sinus rhythm, the AV node blocked) at 14 sinus rates; from the P onset
//   pr: P onset to QRS onset at those rates; san: the sinus node's firing to the P onset
// 8 leads (I, II, V1–V6; the others follow from I and II), every 2 ms, in µV, as Int16 in base64.
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', 'src'), LH = require(path.join(src, 'engine.js'));
const ho = LH.hypertrophyOptions({}), A = new LH.Anatomy(JSON.parse(fs.readFileSync(path.join(src, 'anatomy.json'))), ho.anatomy);
const M = new LH.Model(A, { ...ho.params, ecgHighpass: 0 });
const DT = 2, LEADS = [0, 1, 6, 7, 8, 9, 10, 11];
const quiet = (S) => { for (const p of S.pacemakers) p.cl = 0; };
const last = (a) => a[a.length - 1];
function cut(rec, on, ms) {
  const out = new Int16Array(LEADS.length * Math.ceil(ms / DT)), n = out.length / LEADS.length, at = (t, k) => { const i = Math.floor(t), f = t - i; return (rec[i] || rec[rec.length - 1])[k] * (1 - f) + (rec[i + 1] || rec[rec.length - 1])[k] * f; };
  LEADS.forEach((k, q) => { for (let i = 0; i < n; i++) out[q * n + i] = Math.round(1000 * at(on + i * DT, k)); });
  return Buffer.from(out.buffer).toString('base64');
}
const r1 = (x) => Math.round(x * 10) / 10;
const out = { dt: DT, v: [], p: [] };
for (const rr of [240, 270, 300, 340, 390, 450, 520, 600, 700, 833, 1000, 1250, 1600, 2100]) {
  const S = new LH.Sim(M, { seed: 1 }), rec = []; quiet(S); S.setBlock('AVN', 'complete'); quiet(S);
  S.onSample((t, L) => { rec[t] = Float32Array.from(L); });
  // (short cycles are reached step by step, as in an EP lab: straight from rest the second beat finds the ventricles refractory)
  const at = [50]; for (let c = Math.max(rr, 600); ; c = Math.max(rr, c - 25)) { at.push(at[at.length - 1] + c); if (c === rr) break; }
  for (let q = 0; q < 6; q++) at.push(at[at.length - 1] + rr);
  const N = at.length; let i = 0;
  while (S.t < at[N - 1] + 700) { if (i < N && S.t >= at[i]) { S.schedule(M.his[0], S.t); i++; } S.step(); }
  if (S.log.vent.length !== N) { console.log(`cycle ${rr} ms: ${S.log.vent.length} of ${N} beats conducted, left out`); continue; }
  const b = last(S.log.vent), rep = b.repEnd - b.on, prev = S.log.vent[N - 2], ms = Math.ceil((rep + 120) / DT) * DT;
  out.v.push({ di: r1(b.on - prev.repEnd), rep: r1(rep), n: ms / DT, d: cut(rec, b.on, ms) });
  console.log(`cycle ${rr}: QRS to the end of repolarization ${rep.toFixed(0)} ms, rest before it ${(b.on - prev.repEnd).toFixed(0)} ms`);
}
for (const bpm of [30, 40, 50, 60, 72, 90, 110, 130, 140, 150, 160, 170, 180, 190]) {
  const cl = 60000 / bpm, run = (block) => { const S = new LH.Sim(M, { seed: 1 }), rec = []; S.setRate(bpm); if (block) { S.setBlock('AVN', 'complete'); for (const p of S.pacemakers) if (p.name !== 'sinus') p.cl = 0; } S.onSample((t, L) => { rec[t] = Float32Array.from(L); }); S.run(Math.ceil(Math.max(7 * cl, 7000)));   // (long enough for the first beats' settling to be over)
    return { S, rec }; };
  const a = run(true), f = run(false), P = a.S.log.atrial, ap = P[P.length - 2], fa = f.S.log.atrial, x = fa[fa.length - 2], v = f.S.log.vent.find((b) => b.on > x.on), fire = a.S.fireLog.filter((q) => q.name === 'sinus' && q.t <= ap.on).pop();
  out.p.push({ bpm, pr: r1(v.on - x.on), san: r1(ap.on - fire.t), n: 210, d: cut(a.rec, ap.on, Math.min(420, cl - 5)) });
  const p = last(out.p); p.n = Buffer.from(p.d, 'base64').length / 2 / LEADS.length;
  console.log(`${bpm}/min: PR ${p.pr} ms, sinus node to P ${p.san} ms, P length ${(ap.last - ap.on).toFixed(0)} ms`);
}
fs.writeFileSync(path.join(src, 'normal_beats.json'), JSON.stringify(out));
console.log(`src/normal_beats.json: ${(fs.statSync(path.join(src, 'normal_beats.json')).size / 1024).toFixed(0)} KB`);
