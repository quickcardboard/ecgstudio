// Lesson strips (src/learn.js): three-beat strips drawn by the engine on the app's heart, for the lessons' choice cards,
// and the ectopic sites the lessons stimulate live. Each strip is checked for the shape the lesson's text says it has
// (mostly upward, mostly downward, small up-and-down); the script stops if one fails, so the text never teaches a strip
// the model does not draw. Writes src/learn/strips.json. Run after engine changes: node tools/learn_strips.js
const fs = require('fs'), path = require('path');
const LH = require('../src/engine.js');
const root = path.join(__dirname, '..');
LH.setDefaultTorso(null); LH.setDefaultTorso2(JSON.parse(fs.readFileSync(path.join(root, 'src/torso_limb.json'))));
const ho = LH.hypertrophyOptions({});
const A = new LH.Anatomy(JSON.parse(fs.readFileSync(path.join(root, 'src/anatomy.json'))), ho.anatomy);
const M = new LH.Model(A, ho.params);
const L = LH.LEADS, R = M.rot, C = M.center;
// torso frame: x the patient's left, y up, z to the front
const tor = (c) => { const p = [A.pos[3 * c] - C[0], A.pos[3 * c + 1] - C[1], A.pos[3 * c + 2] - C[2]]; return [0, 1, 2].map((i) => R[3 * i] * p[0] + R[3 * i + 1] * p[1] + R[3 * i + 2] * p[2]); };
const far = (f, d) => { let b = -1, bs = -1e9; for (let c = 0; c < A.n; c++) { if (!M.kind[c] || !f(c)) continue; const t = tor(c), s = t[0] * d[0] + t[1] * d[1] + t[2] * d[2]; if (s > bs) { bs = s; b = c; } } return b; };

// a run: sinus rhythm, or a quiet heart (no sinus, no escape) paced from one cell every `cl` ms
function record(site, ms = 3400, cl = 1000, bpm = 72) {
  const S = new LH.Sim(M, { seed: 1 }), rec = L.map(() => []);
  S.onSample((t, x) => { for (let i = 0; i < 12; i++) rec[i].push(x[i]); });
  if (site === null) { S.setRate(bpm); S.run(ms); return rec; }
  S.setBlock('SAN', 'arrest'); S.setEscapeRates({ junctional: 0, ventricular: 0 });
  for (let t = 0; t < ms; t += 50) { if (t >= 200 && (t - 200) % cl === 0) S.stimulate(site); S.run(50); }
  return rec;
}
const qrs = (rec, lead, from, len = 170) => { const a = rec[L.indexOf(lead)].slice(from, from + len); return { max: Math.max(...a), min: Math.min(...a) }; };
const shape = ({ max, min }) => {
  const up = max, dn = -min, big = Math.max(up, dn);
  if (big < 0.45 && Math.min(up, dn) > 0.25 * big) return 'small';
  if (up > 2 * dn) return 'up';
  if (dn > 2 * up) return 'down';
  return 'mixed';
};

// ectopic sites: the right ventricle (its wave runs to the left: lead I up, aVR down, aVF small), the left ventricle's
// side wall (to the right: lead I down), the top of the left ventricle (downward: II up, aVR down), the lower left
// ventricle (upward and to the right)
const rvCands = []; for (let c = 0; c < A.n; c++) if (M.kind[c] && A.label[c] === 2 && A.epi[c]) rvCands.push(c);
let rv = -1, best = -Infinity;
for (let k = 0; k < rvCands.length; k += Math.ceil(rvCands.length / 120)) {
  const c = rvCands[k], rec = record(c, 450, 1000);
  const I = qrs(rec, 'I', 200), F = qrs(rec, 'aVF', 200);
  const sc = I.max + I.min - 1.5 * Math.max(F.max, -F.min) - Math.abs(F.max + F.min);
  if (sc > best) { best = sc; rv = c; }
}
const sites = {
  rv,
  lvlat: far((c) => A.label[c] === 1 && A.epi[c], [1, 0, -0.3]),
  base: far((c) => A.label[c] === 1 && A.epi[c], [0, 1, 0.3]),
  lvfree: far((c) => A.label[c] === 1 && A.epi[c], [0.8, -0.3, 0.4]),
};
// a spot of left-ventricular muscle on the four-chamber cut (the lessons' cut view: the plane through the heart's centre
// facing the apex–mitral–tricuspid plane's normal), mid-wall on the side wall, for the cell graph and "tap the muscle"
{
  const lm = A.landmarks, mv = lm.MV.c, tv = lm.TV.c, ap = [0, 0, 0]; let n = 0;
  for (let c = 0; c < A.n; c++) if (A.label[c] === 1 && A.zuvc[c] >= 0 && A.zuvc[c] < 0.04 && A.epi[c]) { for (let d = 0; d < 3; d++) ap[d] += A.pos[3 * c + d]; n++; }
  for (let d = 0; d < 3; d++) ap[d] /= n;
  const a = [0, 1, 2].map((d) => mv[d] - ap[d]), b = [0, 1, 2].map((d) => tv[d] - mv[d]);
  const nr = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nl = Math.hypot(...nr);
  let bestC = -1, bs = Infinity;
  for (let c = 0; c < A.n; c++) {
    if (!M.kind[c] || A.label[c] !== 1 || A.endo[c] || A.epi[c] || Math.abs(A.phi[c]) < 2.4) continue;
    const dist = Math.abs([0, 1, 2].reduce((s, d) => s + (A.pos[3 * c + d] - C[d]) * nr[d], 0) / nl), sc = dist * 3 + Math.abs(A.zuvc[c] - 0.5) * 40;
    if (sc < bs) { bs = sc; bestC = c; }
  }
  sites.spot = bestC;
}
// a site whose wave crosses lead II (small up-and-down there)
{
  const cand = []; for (let c = 0; c < A.n; c++) if (M.kind[c] && (A.label[c] === 1 || A.label[c] === 2) && A.epi[c]) cand.push(c);
  let bc = -1, bsc = -Infinity;
  for (let k = 0; k < cand.length; k += Math.ceil(cand.length / 160)) {
    const q = qrs(record(cand[k], 450), 'II', 200), big = Math.max(q.max, -q.min), sc = Math.min(q.max, -q.min) / big - Math.max(0, big - 0.4) * 3;
    if (shape(q) === 'small' && sc > bsc) { bsc = sc; bc = cand[k]; }
  }
  sites.across2 = bc;
}
const runs = { sinus: record(null) };
for (const [k, c] of Object.entries(sites)) runs[k] = record(c);
// strips: [id, run, lead, the shape the lesson says it has (null: not checked), what it is]
const STRIPS = [
  ['II-normal', 'sinus', 'II', 'up', 'Sinus rhythm, lead II: narrow QRS'],
  ['V1-normal', 'sinus', 'V1', 'down', 'Sinus rhythm, V1'],
  ['V5-normal', 'sinus', 'V5', 'up', 'Sinus rhythm, V5'],
  ['II-wide', 'rv', 'II', 'up', 'Beats started in the right ventricle muscle, lead II: wide QRS'],
  ['I-rv', 'rv', 'I', 'up', 'Wave from the right ventricle (moving left), lead I'],
  ['aVF-rv', 'rv', 'aVF', null, 'Wave from the right ventricle (moving left), aVF'],
  ['aVR-rv', 'rv', 'aVR', 'down', 'Wave from the right ventricle (moving left), aVR'],
  ['I-lvlat', 'lvlat', 'I', 'down', 'Wave from the left ventricle side wall (moving right), lead I'],
  ['aVR-lvlat', 'lvlat', 'aVR', 'up', 'Wave from the left ventricle side wall (moving right), aVR'],
  ['I-lvfree', 'lvfree', 'I', 'small', 'Wave from the lower left ventricle (moving up and right), lead I'],
  ['II-base', 'base', 'II', 'up', 'Wave from the top of the ventricles (moving down and left), lead II'],
  ['aVR-base', 'base', 'aVR', 'down', 'Wave from the top of the ventricles (moving down and left), aVR'],
  ['II-lvfree', 'lvfree', 'II', 'down', 'Wave from the lower left ventricle (moving up), lead II'],
  ['II-across', 'across2', 'II', 'small', 'Wave moving across lead II, lead II'],
];
const out = { note: 'Generated by tools/learn_strips.js: do not edit. 2 ms samples in mV, 3 s each.', sites, strips: {} };
let bad = 0;
for (const [id, run, lead, want, what] of STRIPS) {
  const rec = runs[run], from = run === 'sinus' ? 700 : 150, a = rec[L.indexOf(lead)].slice(from, from + 3000);
  const q = run === 'sinus' ? { max: Math.max(...a), min: Math.min(...a) } : qrs(rec, lead, 200);   // (sinus: the whole strip)
  const got = shape(q), ok = !want || got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${id.padEnd(10)} QRS max ${q.max.toFixed(2)} min ${q.min.toFixed(2)} → ${got}${want ? ` (want ${want})` : ''}`);
  out.strips[id] = { lead, what, ms: 2, mv: a.filter((_, i) => i % 2 === 0).map((v) => Math.round(v * 1000) / 1000) };
}
// the aVF of the right-ventricle wave: small next to lead I's
{ const I = qrs(runs.rv, 'I', 200), F = qrs(runs.rv, 'aVF', 200), big = Math.max(F.max, -F.min);
  const ok = big < 0.4 * I.max && Math.min(F.max, -F.min) > 0.3 * big; if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} aVF-rv small up-and-down beside lead I: aVF ${F.max.toFixed(2)}/${F.min.toFixed(2)}, I ${I.max.toFixed(2)}`); }
// one sinus beat on a quiet heart: when it reaches each part (ms after the sinus node fires; lesson 1.4's pauses), where
// the heart vector points through the QRS (lesson 3.3), and the order of recovery across the wall (lesson 3.4)
const timing = {};
{
  const S = new LH.Sim(M, { seed: 1 }); S.setBlock('SAN', 'arrest'); S.setEscapeRates({ junctional: 0, ventricular: 0 });
  S.run(100); const t0 = S.t; S.stimulate(M.sanCell); const dip = [];
  for (let i = 0; i < 700; i++) { S.step(); dip.push([S.t, S.dipole[0], S.dipole[1], S.dipole[2]]); }
  const cs = M.csSegments, first = (ids) => Math.min(...ids.map((c) => S.tAct[c]).filter((v) => v >= t0)) - t0;
  const atr = []; let vent = Infinity;
  for (let c = 0; c < M.nVox; c++) { if (S.tAct[c] < t0) continue; if (A.label[c] === 3 || A.label[c] === 4) atr.push(S.tAct[c] - t0); else if (A.label[c] <= 2) vent = Math.min(vent, S.tAct[c] - t0); }
  atr.sort((a, b) => a - b);
  Object.assign(timing, { atria50: Math.round(atr[atr.length >> 1]), atriaEnd: Math.round(atr[Math.floor(atr.length * 0.95)]), avn: Math.round(first(cs.AVN)), his: Math.round(first(cs.HIS)), bundles: Math.round(first(cs.LBB)), qrs: Math.round(vent) });
  const at = (d) => { const r = dip.find((x) => x[0] >= t0 + vent + d), m = Math.hypot(r[1], r[2], r[3]); return { left: r[1] / m, up: r[2] / m, front: r[3] / m, mag: m }; };
  let peak = 0, pm = 0;   // the main forces: the largest arrow (the R-wave peak), where lesson 3.3 asks what lead II draws
  for (const r of dip) { const d = r[0] - t0 - vent; if (d < 0 || d > 100) continue; const m = Math.hypot(r[1], r[2], r[3]); if (m > pm) { pm = m; peak = Math.round(d); } }
  const sep = at(10), mid = at(peak), late = at(78);
  const checks = [['septal forces point right', sep.left < -0.3], ['then left and down, larger (seen from the front: the lessons draw the arrow in the frontal plane)', mid.left > 0.25 && mid.up < 0 && mid.mag > 2 * sep.mag], ['last forces point up', late.up > 0.4]];
  let e = [], p = [];
  for (let c = 0; c < M.nVox; c++) { if (A.label[c] !== 1 || S.tAct[c] < t0 || !(A.zuvc[c] > 0.3 && A.zuvc[c] < 0.7) || Math.abs(A.phi[c]) < 2) continue; const r = S.tAct[c] + S.apd[c]; if (A.endo[c]) e.push(r); if (A.epi[c]) p.push(r); }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  checks.push(['the outer wall recovers first', avg(p) < avg(e) - 15]);
  for (const [what, ok] of checks) { console.log(`${ok ? 'ok ' : 'BAD'} ${what}`); if (!ok) bad++; }
  timing.vector = { septal: 10, main: peak, late: 78 };
  console.log('timing', JSON.stringify(timing));
}
out.timing = timing;
if (bad) { console.error(`${bad} strip(s) do not show what the lessons say: not written`); process.exit(1); }
fs.writeFileSync(path.join(root, 'src/learn/strips.json'), JSON.stringify(out));
console.log('src/learn/strips.json', Object.keys(out.strips).length, 'strips; sites', JSON.stringify(sites));
