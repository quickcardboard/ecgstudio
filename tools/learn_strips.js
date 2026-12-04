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

// Unit 4: sinus strips at set rates (lead II and the chest leads) with each beat's waves marked, for the paper on top of
// the screen and the shaded strips; and four 12-leads for the unit test. An R wave sits on a big-square line, so the
// big squares between beats can be counted. Samples every 4 ms, in mV to 0.01.
const r2 = (v) => Math.round(v * 100) / 100;
function rhythm(bpm, { arr, junctional, af } = {}) {
  const S = new LH.Sim(M, { seed: 1 }), rec = L.map(() => []);
  S.onSample((t, x) => { for (let i = 0; i < 12; i++) rec[i].push(x[i]); });
  if (junctional) { S.setBlock('SAN', 'arrest'); S.setEscapeRates({ junctional, ventricular: 0 }); } else S.setRate(bpm);
  if (arr) S.setSinusArrhythmia(arr);
  if (af) { S.run(300); S.startArrhythmia('af'); S.setVentricularResponse(bpm); }
  S.run(13000);
  return { rec, vent: S.log.vent.map((v) => ({ ...v })), atr: S.log.atrial.map((a) => ({ ...a })) };
}
const RUNS4 = {};
const run4 = (key, ...a) => RUNS4[key] || (RUNS4[key] = rhythm(...a));
// a strip of `lead` from run `key`, `ms` long, starting two big squares before the first R wave after `after` ms
function strip4(key, args, lead, ms, after = 1500) {
  const R = run4(key, ...args), li = L.indexOf(lead), x = R.rec[L.indexOf('II')];
  const rpk = (v) => { let b = Math.round(v.on), bv = -1e9; for (let t = Math.round(v.on); t <= Math.round(v.last) + 10; t++) if (x[t] > bv) { bv = x[t]; b = t; } return b; };
  const first = R.vent.find((v) => v.on > after), t0 = rpk(first) - 400, t1 = t0 + ms;
  const beats = [];
  for (const v of R.vent) {
    if (v.on < t0 - 300 || v.on > t1) continue;
    const a = R.atr.filter((q) => q.on < v.on && q.on > v.on - 400).pop();
    // the T wave from the trace, as the reader finds it (not the model's repolarisation time, which falls near the T peak):
    // the magnitude over I, II and V1–V6 against the baseline before the P (or the QRS); its peak after the QRS is the T
    // peak; the T ends where it falls under 10% of that peak, and starts (the ST segment ends) where it first passes 25%
    const q1 = v.last, b0 = Math.max(0, Math.round(a ? a.on : v.on - 60) - 15), IDX = ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((n) => L.indexOf(n));
    const base = IDX.map((k) => { let m = 0; for (let t = b0; t < b0 + 10; t++) m += R.rec[k][t] / 10; return m; });
    const mag = (t) => Math.sqrt(IDX.reduce((acc, k, j) => acc + (R.rec[k][Math.round(t)] - base[j]) ** 2, 0));
    const nxt = R.vent.find((w) => w.on > v.on + 50), nxp = R.atr.find((w) => w.on > q1 + 100), lim = Math.min(q1 + 500, nxt ? nxt.on - 40 : 1e9, nxp ? nxp.on : 1e9);   // (before the next P: at fast rates it rides on the T)
    let tpk = q1 + 60, tmx = 0; for (let t = Math.round(q1 + 60); t < lim; t++) if (mag(t) > tmx) { tmx = mag(t); tpk = t; }
    let te = tpk; while (te < Math.min(tpk + 300, lim) && mag(te) > 0.1 * tmx) te++;
    let ton = tpk; while (ton > q1 + 30 && mag(ton - 1) > 0.25 * tmx) ton--;
    const o = (t) => Math.round(t - t0);
    beats.push({ p: a ? [o(a.on), o(a.last)] : null, q: [o(v.on), o(q1)], r: o(rpk(v)), t: [o(ton), o(te)], tp: o(tpk) });
  }
  const mv = R.rec[li].slice(t0, t1).filter((_, i) => i % 4 === 0).map(r2);
  return { lead, ms: 4, mv, beats };
}
const U4 = [
  ['II-80', 's80', [80], 'II', 3000], ['I-80', 's80', [80], 'I', 3000], ['V1-80', 's80', [80], 'V1', 3000], ['V2-80', 's80', [80], 'V2', 3000], ['V3-80', 's80', [80], 'V3', 3000],
  ['V4-80', 's80', [80], 'V4', 3000], ['V5-80', 's80', [80], 'V5', 3000], ['V6-80', 's80', [80], 'V6', 3000],
  ['II-100', 's100', [100], 'II', 3000],
  ['II-75q', 's75', [75], 'II', 4400], ['II-100q', 's100', [100], 'II', 4400], ['II-120q', 's120', [120], 'II', 4400],
  ['II-90q', 's90', [90], 'II', 4000], ['II-110q', 's110', [110], 'II', 4000], ['II-af100q', 'af100', [100, { af: true }], 'II', 4000],
  ['II-45', 's45', [45], 'II', 6000], ['II-125', 's125', [125], 'II', 6000], ['II-arr', 'sarr', [75, { arr: { amp: 0.25, period: 4000 } }], 'II', 6000],
  ['II-75t', 's75', [75], 'II', 4000], ['II-150t', 's150', [150], 'II', 4000],
];
for (const [id, key, args, lead, ms] of U4) {
  const s = strip4(key, args, lead, ms), rr = s.beats.map((b) => b.r);
  out.strips[id] = s;
  console.log(`u4  ${id.padEnd(9)} R at ${rr.join(', ')} ms; P ${s.beats.filter((b) => b.p).length}/${s.beats.length}`);
}
// 12-leads: 10 s; each lead's 2.5 s column (I, II, III | aVR, aVL, aVF | V1–V3 | V4–V6) and lead II for the rhythm strip
const COLS = [['I', 'II', 'III'], ['aVR', 'aVL', 'aVF'], ['V1', 'V2', 'V3'], ['V4', 'V5', 'V6']];
out.twelve = {};
for (const [id, key, args] of [['sinus80', 's80', [80]], ['sinus48', 's48', [48]], ['af72', 'af72', [72, { af: true }]], ['arr', 'sarr', [75, { arr: { amp: 0.25, period: 4000 } }]]]) {
  const R = run4(key, ...args), t0 = 2000, seg = {};
  COLS.forEach((col, k) => { for (const n of col) seg[n] = R.rec[L.indexOf(n)].slice(t0 + k * 2500, t0 + (k + 1) * 2500).filter((_, i) => i % 4 === 0).map(r2); });
  out.twelve[id] = { ms: 4, cols: COLS, seg, rhythm: R.rec[L.indexOf('II')].slice(t0, t0 + 10000).filter((_, i) => i % 4 === 0).map(r2) };
  console.log(`u4  12-lead ${id}`);
}
out.timing = timing;
if (bad) { console.error(`${bad} strip(s) do not show what the lessons say: not written`); process.exit(1); }
fs.writeFileSync(path.join(root, 'src/learn/strips.json'), JSON.stringify(out));
console.log('src/learn/strips.json', Object.keys(out.strips).length, 'strips; sites', JSON.stringify(sites));
