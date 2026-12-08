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
// FRONT: the ventricular surface cells the lessons' front view (3.2, the lead layer on) shows on a phone with nothing else
// under a ring there: a pick at the ring's centre lands within 5 mm, a fingertip all round lands on muscle (or an artery
// crossing it). Found in the browser (iPhone 13, steps 3.2.2, 3.2.6, 3.2.8). The base is chosen from them (the old one, on
// the left ventricle, was hidden: its ring sat on the right ventricle 59 mm away). The right ventricle's and the left
// ventricle's side-wall spots stay where they were (no spot in sight draws a small aVF beside lead I, and the side wall in
// sight is the septum's edge by the LAD): their rings go on the same ventricle nearest them in sight (src/app.js point()).
const FRONT = new Set([2476,2492,2896,2908,3368,3898,3910,3926,3944,4502,4510,4516,4530,5092,5118,5124,5130,5148,5160,5172,5286,5300,5694,5708,5732,5748,5784,5798,5810,5888,5910,5928,6306,6326,6338,6344,6348,6396,6408,6416,6472,6492,6508,6524,6540,6866,6874,6882,6888,6894,6914,6950,6992,7010,7018,7026,7060,7108,7120,7214,7416,7434,7448,7458,7462,7472,7476,7532,7540,7548,7556,7566,7592,7610,7628,7676,7978,7988,7996,8002,8018,8022,8028,8032,8036,8040,8064,8078,8104,8124,8142,8150,8238,8258,8282,8554,8582,8588,8598,8608,8626,8632,8654,8682,8708,8720,8748,8768,8840,8904,9180,9200,9218,9222,9228,9232,9242,9264,9298,9312,9324,9418,9502,9520,9538,9816,9830,9848,9852,9866,9876,9886,9896,9902,9912,9966,9986,10020,10060,10082,10122,10404,10424,10436,10446,10450,10454,10464,10474,10482,10492,10514,10544,10552,10566,10634,10652,10672,10692,10732,10766,10796,11054,11062,11068,11078,11084,11088,11092,11122,11150,11226,11242,11264,11308,11344,11378,11394,11410,11468,11488,11780,11788,11794,11804,11814,11818,11828,11852,11994,12064,12142,12172,12190,12210,12228,12582,12606,12612,12622,12640,12652,12666,12682,12924,12952,12992,13006,13058,13412,13420,13426,13442,13448,13488,13506,13526,13548,13782,13796,13808,13820,13832,13846,13860,13876,13910,13946,13960,14212,14228,14238,14248,14256,14268,14586,14600,14614,14638,14664,14692,14990,14998,15006,15018,15028,15036,15048,15104,15422,15520,15540,15792,15800,15806,15822,15828,15840,15856,15876,16094,16208,16262,16312,16328,16366,16582,16598,16610,16620,16668,16926,16990,17042,17056,17068,17082,17104,17116,17392,17400,17414,17424,17450,17470,17492,17722,17738,17784,17800,17836,17854,17884,17912,17924,17936,17948,17960,17986,18202,18214,18232,18478,18496,18512,18546,18562,18594,18624,18640,18722,18736,18748,18776,18818,19032,19040,19050,19318,19336,19354,19372,19406,19454,19498,19516,19582,19596,19622,19872,19880,19886,19896,19908,20172,20188,20222,20238,20254,20270,20344,20360,20378,20396,20428,20444,20458,20750,20770,20946,21000,21016,21062,21124,21154,21198,21214,21232,21268,21554,21570,21806,21824,21856,21872,21888,21918,21934,21966,21982,21998,22012,22026,22040,22056,22074,22410,22416,22422,22452,22498,22644,22662,22712,22728,22774,22790,22806,22822,22852,22866,22924,22940,22956,23294,23466,23486,23522,23538,23554,23570,23648,23662,23676,23690,23736,23766,23794,23822,23836,24164,24186,24206,24284,24312,24336,24356,24374,24392,24454,24500,24530,24544,24670,25016,25034,25056,25082,25162,25182,25218,25266,25368,25396,25408,25438,25848,25872,25898,25928,25988,26006,26040,26116,26130,26144,26158,26216,26622,26694,26772,26788,27386,27460,27478,28858,28878,29536,30104,38506,38510,38634,38836,40940,40950,40954,40958,40962,41062,41070,41074,41078,41088,41096,41186,41192,41196,41200,41202,41204,41206,41302,41304,41384,41386,41390,41394]);
const rvCands = []; for (let c = 0; c < A.n; c++) if (M.kind[c] && A.label[c] === 2 && A.epi[c]) rvCands.push(c);
let rv = -1, best = -Infinity;
for (let k = 0; k < rvCands.length; k += Math.ceil(rvCands.length / 120)) {
  const c = rvCands[k], rec = record(c, 450, 1000);
  const I = qrs(rec, 'I', 200), F = qrs(rec, 'aVF', 200);
  const sc = I.max + I.min - 1.5 * Math.max(F.max, -F.min) - Math.abs(F.max + F.min);
  if (sc > best) { best = sc; rv = c; }
}
// the base: the spot in sight whose wave runs most downward (II up, aVR down): the upper right ventricle, below the
// pulmonary valve (the top of the left ventricle is behind it from the front)
function baseSite() {
  let b = -1, bs = -Infinity;
  for (const c of FRONT) { const r = record(c, 450, 1000), II = qrs(r, 'II', 200), R = qrs(r, 'aVR', 200), sc = II.max + II.min - R.max - R.min; if (sc > bs) { bs = sc; b = c; } }
  return b;
}
const sites = {
  rv,
  lvlat: far((c) => A.label[c] === 1 && A.epi[c], [1, 0, -0.3]),
  base: baseSite(),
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
const coupling = (bpm) => Math.round(0.65 * 60000 / bpm);   // (a PAC 65% of the way to the next sinus P: after the T, clearly early)
// Unit 5 sites: the left atrial appendage (the PAC and the left-atrial focus: P inverted in I, upright in II), the low right
// atrium (the right-atrial cell nearest the AV node at least 38 mm from it, as Training's: P inverted in II, III, aVF), the
// three MAT foci (the lessons' three spots, shown in the four-chamber cut: the atrial cells that view shows with nothing else
// under a ring on a phone (tools: a pick at the centre and all round), as far apart on screen as possible: low right atrium,
// left atrium near the septum, lateral left atrium; 84 px apart on an iPhone 13), a ventricular focus (VT)
{
  const at = (lm, lab) => A.nearest(A.landmarks[lm].c, (c) => A.label[c] === lab && M.kind[c] === LH.KIND.ATRIAL && !M.seg[c]);
  const a0 = M.avn[0]; let lo = -1, bd = Infinity;
  for (let q = 0; q < M.nVox; q++) { if (M.kind[q] !== 1 || A.label[q] !== 4) continue; const d = Math.hypot(M.x[q] - M.x[a0], M.y[q] - M.y[a0], M.z[q] - M.z[a0]); if (d >= 38 && d < bd) { bd = d; lo = q; } }
  let vt = -1; for (let c = 0; c < A.n; c++) if (A.label[c] === 1 && A.epi[c] && A.zuvc[c] > 0.35 && A.zuvc[c] < 0.45 && A.phi[c] < -2.2) { vt = c; break; }
  Object.assign(sites, { laa: at('LAA', 3), lowra: lo, mat0: 84, mat1: 2746, mat2: 20460, vt });
  sites.mat = [sites.mat0, sites.mat1, sites.mat2];
}
// a rhythm run, 13 s: sinus (or junctional, sinus arrhythmia), AF (on fibrosed atria, as the simulator runs it), flutter at a set ventricular rate (set once the circuit's
// cycle is measured), an atrial focus or the MAT foci at bpm, PACs from the LA appendage `pac` ms after the sinus P of the
// beats at those times, AVNRT or AVRT started by an atrial extrastimulus (Training's induction), VT at bpm
// (unit 6: PVCs from the left ventricle's lower free wall (the lessons' ringed spot): vpat { every: after every n-th
// conducted beat }, or vat [{ t, n, cyc }]: n PVCs (cyc ms apart) after the first conducted beat past t; each PVC
// max(400 ms, 55% of the RR, the QT + 40) after that beat's QRS, as Training times them; torsades, VF, RBBB)
// (units 7-9: blk [[site, type, opts]]: conduction blocks; esc { junctional, ventricular }: escape rates; ap: the accessory
// pathway; pauseAt { at, ms, escape }: one sinus pause; pre: a block preset of the engine (LH.BLOCK_PRESETS, Training's
// RBBB and LPFB hearts))
// (units 10-11: hyp 'lvh' | 'rvh': the app's hypertrophied heart (its own anatomy, as the simulator rebuilds it); atria
// { ra, la }: atrial enlargement; isch { occl: [site], narrow: [site], sev, h }: occlusions or narrowings at Training's sites
// (MI_SITES), h hours after onset; wellens 'A' | 'B'; elec [key, level])
const PRE = {};
const modelFor = (pre, hyp, inj) => {
  // (unit 12: inj, the LAD's injury current × inj: the tombstone strips; the model's own LAD injury (occlusionInj 1) draws a
  // flat-topped dome at most, its R wave still apart from the ST segment)
  if (inj) return PRE[`inj${inj}`] || (PRE[`inj${inj}`] = new LH.Model(A, { ...ho.params, occlusionInj: { ...LH.DEFAULTS.occlusionInj, LAD: inj } }));
  if (hyp) { if (!PRE[hyp]) { const h = LH.hypertrophyOptions({ [hyp]: true }); PRE[hyp] = new LH.Model(new LH.Anatomy(JSON.parse(fs.readFileSync(path.join(root, 'src/anatomy.json'))), h.anatomy), h.params); } return PRE[hyp]; }
  return pre ? PRE[pre] || (PRE[pre] = new LH.Model(A, { ...ho.params, ...LH.BLOCK_PRESETS[pre] })) : M;
};
const BR = Object.assign({}, M.coronary.branches, M.coronary.sites || {});
const MI = { pLAD: BR.LAD[0], mLAD: BR.LAD[Math.round(BR.LAD.length * 0.22)], pRCA: BR.RCA[0], mRCA: BR.RCA[Math.round(BR.RCA.length * 0.45)], pLCx: BR.LCx[0], dLCx: BR.LCx[Math.round(BR.LCx.length * 0.6)], OM1: BR.OM1[0] };
function rhythm(bpm, { arr, junctional, af, flutter, variable, ect, mat, pac, induce, vt, lbbb, rbbb, vpat, vat, tdp, vf, blk, esc, ap, pauseAt, pre, hyp, atria, isch, wellens, elec, inj, peri, brugada, nsstt } = {}) {
  const S = new LH.Sim(modelFor(pre, hyp, inj), { seed: 1 }), rec = L.map(() => []);
  if (atria) S.setAtrialEnlargement(atria);
  if (isch) { for (const k of isch.occl || []) S.addOcclusion(MI[k]); for (const k of isch.narrow || []) S.addStenosis(MI[k], { sev: isch.sev || 1 }); S.setIschemiaTime(isch.h); }
  if (wellens) { if (typeof wellens === 'string') S.setWellens(wellens); else S.setWellens(wellens.type, MI[wellens.site], wellens.k); }   // (unit 11: T wave inversion below any of Training's sites)
  if (elec) S.setElectrolyte(elec[0], elec[1]);
  if (peri) S.setPericarditis(true);
  if (brugada) S.setBrugada(true);
  if (nsstt) S.setNonspecificSTT(true);
  S.onSample((t, x) => { for (let i = 0; i < 12; i++) rec[i].push(x[i]); });
  if (junctional) { S.setBlock('SAN', 'arrest'); S.setEscapeRates({ junctional, ventricular: 0 }); } else S.setRate(induce || vt || flutter ? 72 : bpm);   // (flutter: a fast sinus setting tightens the AV node, and 2:1 flutter then conducts nothing)
  if (arr) S.setSinusArrhythmia(arr);
  if (lbbb) S.setBlock('LBB', 'complete');
  if (rbbb) S.setBlock('RBB', 'complete');
  if (esc) S.setEscapeRates(esc);
  for (const [site, type, o] of blk || []) S.setBlock(site, type, o || {});
  if (ap) S.setAccessoryPathway('left-lateral');
  if (pauseAt) { S.run(pauseAt.at); S.setBlock('SAN', 'pause', { ms: pauseAt.ms, escape: !!pauseAt.escape }); }
  if (tdp) { S.run(2000); S.startArrhythmia('tdp'); }
  if (vf) { S.run(2000); S.startArrhythmia('vf'); }
  if (af) { S.setAtrialFibrosis(true); S.run(300); S.startArrhythmia('af'); S.setVentricularResponse(bpm); }
  if (flutter) { S.run(300); S.startArrhythmia('flutter'); S.run(3000); S.setVentricularResponse(bpm, variable ? { variable } : {}); }
  if (ect) { S.run(300); S.startArrhythmia('ectopic', { cell: sites[ect] }); S.setRate(bpm); }
  if (mat) { S.run(300); S.startArrhythmia('mat', { cells: sites.mat }); }
  if (vt) { S.run(300); S.startArrhythmia('vt', { cell: sites.vt, cl: 60000 / bpm }); }
  if (induce) {
    const avrt = induce === 'avrt', cell = avrt ? A.nearest(A.landmarks.LAA.c, (c) => A.label[c] === 3) : A.nearest(A.landmarks.SVC.c, (c) => A.label[c] === 4);
    if (avrt) S.setAccessoryPathway('left-lateral'); else S.setDualAVN(true);
    S.run(2600); S.stimulateAt(cell, S.nextSinus() + (avrt ? 270 : 240));
  }
  if (pac) for (const at of pac) { S.run(Math.max(0, at - S.t)); const t = S.nextSinus(); S.run(t - S.t + 5); S.stimulateAt(sites.laa, t + coupling(bpm)); S.run(400); }
  const pvcT = [];
  if (vpat || vat) {
    const todo = vat ? vat.map((x) => ({ ...x })) : null; let count = 0, seen = S.log.vent.length;
    while (S.t < 14000) {
      S.run(10);
      while (seen < S.log.vent.length) {
        const v = S.log.vent[seen++]; if (pvcT.some((t) => Math.abs(v.on - t) < 40)) continue;
        const rr = 60000 / bpm; count++;   // (the set cycle: the RR around a PVC is not the rhythm's)
        const go = (n, cyc) => { const t1 = v.on + Math.max(400, 0.55 * rr, S.qtEnd() + 40); for (let i = 0; i < n; i++) { S.stimulateAt(sites.lvfree, t1 + i * cyc); pvcT.push(t1 + i * cyc); } };
        if (vpat && S.t > 1200 && count % vpat.every === 0) go(1, 0);
        if (todo) {
          for (const y of todo) if (y.done && !y.ok && y.at < v.on) { if (S.log.vent.some((w) => Math.abs(w.on - y.at) < 40 && w.last - w.on >= 120)) y.ok = true; else if (af) { y.done = false; y.t = v.on; } else y.ok = true; }   // (AF: a conducted beat came first and the PVC fell in its refractory period: again later)
          const x = todo.find((y) => !y.done && v.on > y.t); if (x) { x.done = true; x.at = v.on + Math.max(400, 0.55 * 60000 / bpm, S.qtEnd() + 40); go(x.n, x.cyc || 380); }
        }
      }
    }
  }
  S.run(15000 - S.t);
  return { pvcT, rec, vent: S.log.vent.map((v) => ({ ...v })), atr: S.log.atrial.map((a) => ({ ...a })) };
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
  ['II-80', 's80', [80], 'II', 3000], ['I-80', 's80', [80], 'I', 3000], ['V1-80', 's80', [80], 'V1', 3000], ['aVR-80', 's80', [80], 'aVR', 3000], ['aVL-80', 's80', [80], 'aVL', 3000], ['III-80', 's80', [80], 'III', 3000], ['V2-80', 's80', [80], 'V2', 3000], ['V3-80', 's80', [80], 'V3', 3000],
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
// Unit 5: three-second lead II strips for the choice cards, a six-second PAC strip for the test, and the 12-leads; each run
// checked for what the lessons say it shows (rate, regularity, QRS width, the P wave in II and I)
const U5RUN = {
  s85: [85], af100: [100, { af: true }], fl4: [75, { flutter: true }], fl2: [150, { flutter: true }],
  ectra: [85, { ect: 'lowra' }], ectla: [85, { ect: 'laa' }], wap85: [85, { mat: true }], mat120: [120, { mat: true }],
  avnrt: [72, { induce: 'avnrt' }], avrt: [72, { induce: 'avrt' }], vt180: [180, { vt: true }], s120: [120],
  pac80: [80, { pac: [4000, 9000] }], lbbb75: [75, { lbbb: true }],
};
{
  const pAmp = (R, v, lead) => { const a = R.atr.filter((q) => q.on < v.on - 40 && q.on > v.on - 400).pop(); if (!a) return null; const x = R.rec[L.indexOf(lead)], b = x[Math.round(a.on) - 4]; let mx = -9, mn = 9; for (let t = Math.round(a.on); t <= Math.round(a.last); t++) { mx = Math.max(mx, x[t] - b); mn = Math.min(mn, x[t] - b); } return mx > -mn ? mx : mn; };
  const CHECK = {
    s85: (o) => Math.abs(o.hr - 85) < 3 && o.p2.every((v) => v > 0.1),
    af100: (o) => o.hr > 80 && o.hr < 120 && o.cv > 0.12,
    fl4: (o) => Math.abs(o.hr - 73) < 8 && o.cv < 0.05,
    fl2: (o) => o.hr > 135 && o.hr < 160 && o.cv < 0.05,
    ectra: (o) => Math.abs(o.hr - 85) < 3 && o.p2.every((v) => v < -0.1) && o.pF.every((v) => v < -0.1),
    ectla: (o) => Math.abs(o.hr - 85) < 3 && o.p2.every((v) => v > 0.05) && o.p1.every((v) => v < -0.03),
    wap85: (o) => o.hr > 75 && o.hr < 100 && o.cv > 0.08 && o.shapes >= 3,
    mat120: (o) => o.hr > 105 && o.hr < 135 && o.cv > 0.08 && o.shapes >= 3,
    avnrt: (o) => o.hr > 160 && o.hr < 190 && o.cv < 0.03 && o.qrs < 110,
    avrt: (o) => o.hr > 200 && o.cv < 0.03 && o.qrs < 110,
    vt180: (o) => Math.abs(o.hr - 180) < 5 && o.qrs > 140,
    s120: (o) => Math.abs(o.hr - 120) < 3 && o.p2.every((v) => v > 0.1),
    pac80: (o) => o.early === 2 && o.qrs < 110,
    lbbb75: (o) => Math.abs(o.hr - 75) < 3 && o.qrs >= 120 && o.p2.every((v) => v > 0.1),   // (sinus with LBBB: the P still upright in II)
  };
  for (const [key, args] of Object.entries(U5RUN)) {
    const R = run4(key, ...args), from = args[1] && (args[1].flutter || args[1].induce) ? 5000 : 3000, V = R.vent.filter((v) => v.on > from && v.on < 12500), rr = V.slice(1).map((v, i) => v.on - V[i].on);
    const mean = rr.reduce((a, b) => a + b, 0) / rr.length, cv = Math.sqrt(rr.reduce((a, b) => a + (b - mean) ** 2, 0) / rr.length) / mean;
    const p2 = V.map((v) => pAmp(R, v, 'II')).filter((x) => x !== null), p1 = V.map((v) => pAmp(R, v, 'I')).filter((x) => x !== null), pF = V.map((v) => pAmp(R, v, 'aVF')).filter((x) => x !== null);
    const o = { hr: Math.round(60000 / mean), cv: Math.round(cv * 100) / 100, qrs: Math.round(Math.max(...V.map((v) => v.last - v.on))), p2, p1, pF,
      shapes: new Set(V.map((v) => { const a = pAmp(R, v, 'II'), b = pAmp(R, v, 'I'); return a === null ? 'none' : `${Math.round(a * 10)}/${Math.round(b * 20)}`; })).size,
      early: rr.filter((x) => x < 0.8 * 60000 / args[0]).length };
    const ok = CHECK[key](o); if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} u5 ${key.padEnd(7)} HR ${o.hr} RR cv ${o.cv} QRS ${o.qrs} ms; P II ${[...new Set(p2.map((x) => x.toFixed(2)))].slice(0, 4).join(' ')}; P I ${[...new Set(p1.map((x) => x.toFixed(2)))].slice(0, 4).join(' ')}; P shapes ${o.shapes}; early ${o.early}`);
  }
}
const U5 = [
  ['II-af', 'af100', 3000], ['II-fl4', 'fl4', 3000], ['II-s85', 's85', 3000], ['II-ectra', 'ectra', 3000], ['II-avnrt', 'avnrt', 3000],
  ['II-vt', 'vt180', 3000], ['II-pac', 'pac80', 6000, 2600], ['II-mat', 'mat120', 3000],
];
for (const [id, key, ms, after] of U5) {
  const a1 = U5RUN[key][1] || {}, s = strip4(key, U5RUN[key], 'II', ms, after || (a1.flutter || a1.induce ? 5500 : 3500)); out.strips[id] = s;
  console.log(`u5  ${id.padEnd(9)} R at ${s.beats.map((b) => b.r).join(', ')} ms`);
}
// Unit 6: PVC patterns, VT, torsades, VF, sinus with RBBB, AF with PVCs; each run checked for the pattern of wide (w) and
// narrow (n) beats the lessons and the test describe
const U6RUN = {
  pvc80: [80, { vat: [{ t: 4000, n: 1 }] }], vbig80: [80, { vpat: { every: 1 } }], vtrig80: [80, { vpat: { every: 2 } }],
  coup80: [80, { vat: [{ t: 6000, n: 2, cyc: 380 }] }], nsvt80: [80, { vat: [{ t: 6000, n: 4, cyc: 360 }] }],
  rbbb80: [80, { rbbb: true }], afpvc: [100, { af: true, vat: [{ t: 4000, n: 1 }, { t: 7500, n: 1 }] }],
  tdp: [72, { tdp: true }], vf: [72, { vf: true }],
};
{
  for (const [key, args] of Object.entries(U6RUN)) {
    const R = run4(key, ...args), V = R.vent.filter((v) => v.on > 2500 && v.on < 12500).concat(key === 'vf' ? [{ on: 0, last: 0 }, { on: 1, last: 1 }] : []), wide = (v) => v.last - v.on >= 120;
    const pat = V.map((v) => (wide(v) ? 'w' : 'n')).join(''), rr = V.slice(1).map((v, i) => v.on - V[i].on), hr = Math.round(60000 * rr.length / (V[V.length - 1].on - V[0].on));
    const x = R.rec[L.indexOf('II')].slice(3000, 12000), sd = Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length - (x.reduce((a, b) => a + b, 0) / x.length) ** 2);
    const amps = V.map((v) => { let m = 0; for (let t = Math.round(v.on); t < Math.round(v.on) + 120; t++) m = Math.max(m, Math.abs(R.rec[L.indexOf('II')][t])); return m; });
    const ok = {
      pvc80: /^n+wn+$/.test(pat), vbig80: /^n?(wn){4,}w?$/.test(pat), vtrig80: /^n{0,2}(wnn){3,}(w|wn)?$/.test(pat),
      coup80: /^n+wwn+$/.test(pat), nsvt80: /^n+w{3,}n+$/.test(pat), rbbb80: /^w+$/.test(pat) && Math.abs(hr - 80) < 3,
      afpvc: /^n+wn+wn+$/.test(pat), tdp: hr > 130 && /^w+$/.test(pat) && Math.max(...amps) > 2.5 * Math.min(...amps), vf: sd > 0.1,
    }[key];
    if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} u6 ${key.padEnd(7)} ${pat} HR ${hr} QRS ${V.map((v) => Math.round(v.last - v.on)).filter((_, i) => i < 6).join('/')} sd ${sd.toFixed(2)}`);
  }
}
// strips: 3 s for the choice cards, 4 s for the patterns (lesson 6.1), 6 s for the test; VF from its run (no beats)
for (const [id, key, ms, after] of [['II-pvc', 'pvc80', 6000, 2600], ['II-vbig', 'vbig80', 4000, 3000], ['II-vtrig', 'vtrig80', 4000, 3000], ['II-coup', 'coup80', 4000, 4600], ['II-run', 'nsvt80', 4000, 4600],
  ['II-tdp', 'tdp', 3000, 3000], ['II-tdp6', 'tdp', 6000, 3000]]) {
  const s = strip4(key, U6RUN[key], 'II', ms, after); out.strips[id] = s;
  console.log(`u6  ${id.padEnd(9)} R at ${s.beats.map((b) => b.r).join(', ')} ms`);
}
// (VF windows where the waves' size changes most: 0.4 to 1.2 mV peak to peak, 400 ms at a time, seed 1)
for (const [id, ms, from] of [['II-vf', 3000, 10200], ['II-vf6', 6000, 9000]]) out.strips[id] = { lead: 'II', ms: 4, mv: run4('vf', ...U6RUN.vf).rec[L.indexOf('II')].slice(from, from + ms).filter((_, i) => i % 4 === 0).map(r2), beats: [] };
// Units 7-9: pauses, escape rhythms, AV blocks, WPW, bundle branch and fascicular blocks; each run checked for what the
// lessons and the tests say it shows. A sinus pause is timed from 300 ms after a beat, so the gap is not a multiple of the
// P–P interval; SA exit block drops every fifth P–QRS (the gap two P–P intervals); Wenckebach at 72/min (6:5, the PR
// 190 → 440 ms), Mobitz II in the His bundle (4:3); complete block with a junctional escape at 45 or (block in the His
// bundle) a ventricular one at 35; RBBB, LPFB and RBBB with LAFB for the tests on Training's preset hearts (the live
// model's RBBB has a left axis: lesson 9.1 does not show the axis, lesson 9.6 shows RBBB with LAFB on it)
const U7RUN = {
  pause80: [80, { pauseAt: { at: 6300, ms: 2200 } }], pauseEsc80: [80, { pauseAt: { at: 6300, ms: 2000, escape: true } }],
  saexit80: [80, { blk: [['SAN', 'sa-exit', { n: 5 }]] }], junc50: [50, { junctional: 50 }],
  idio35: [35, { blk: [['SAN', 'arrest'], ['HIS', 'complete']], esc: { junctional: 0, ventricular: 35 } }],
  af80: [80, { af: true }], pvc2_80: [80, { vat: [{ t: 4000, n: 1 }, { t: 8500, n: 1 }] }],
  avb1: [80, { blk: [['AVN', 'first']] }], wenck72: [72, { blk: [['AVN', 'wenckebach']] }], mob2: [80, { blk: [['HIS', 'mobitz2', { n: 4 }]] }],
  chbj45: [80, { blk: [['AVN', 'complete']], esc: { junctional: 45 } }], chbv35: [80, { blk: [['HIS', 'complete']], esc: { junctional: 0, ventricular: 35 } }],
  wpw80: [80, { ap: true }],
  lbbb80: [80, { lbbb: true }], rbbbP80: [80, { rbbb: true, pre: 'rbbb' }], lafb80: [80, { blk: [['LAF', 'complete']] }],
  lpfbP80: [80, { blk: [['LPF', 'complete']], pre: 'lpfb' }], bifP80: [80, { rbbb: true, blk: [['LAF', 'complete']], pre: 'rbbb' }],
  afrbbbP: [80, { af: true, rbbb: true, pre: 'rbbb' }], aflbbb80: [80, { af: true, lbbb: true }],
};
{
  // (the axis as a reader takes it: the net deflection, R minus S, in I and aVF)
  const area = (R, v, lead) => { const x = R.rec[L.indexOf(lead)], b = x[Math.round(v.on) - 5]; let mx = -9, mn = 9; for (let t = Math.round(v.on); t <= Math.round(v.last) + 5; t++) { mx = Math.max(mx, x[t] - b); mn = Math.min(mn, x[t] - b); } return mx + mn; };
  const term = (R, v, lead) => { const x = R.rec[L.indexOf(lead)], b = x[Math.round(v.on) - 5]; let m = -9; for (let t = Math.round(v.last) - 50; t <= Math.round(v.last); t++) m = Math.max(m, x[t] - b); return m; };
  const CHECK = {
    pause80: (o) => o.long.length === 1 && o.long[0] > 2.4 && Math.abs(o.long[0] - Math.round(o.long[0])) > 0.2 && o.noP === 0,
    pauseEsc80: (o) => o.long.length >= 1 && o.noP === 1 && o.qrs < 110,
    saexit80: (o) => o.long.length >= 2 && o.long.every((r) => Math.abs(r - 2) < 0.04) && o.noP === 0,
    junc50: (o) => Math.abs(o.hr - 50) < 2 && o.noP === o.n && o.qrs < 110,
    idio35: (o) => Math.abs(o.hr - 35) < 2 && o.noP === o.n && o.qrs >= 120 && o.atrN === 0,
    af80: (o) => o.hr > 65 && o.hr < 95 && o.cv > 0.12,
    pvc2_80: (o) => /^n+wn+wn+$/.test(o.pat),
    avb1: (o) => o.pr.every((x) => x > 220 && x < 300) && Math.max(...o.pr) - Math.min(...o.pr) < 10 && o.drops === 0,
    wenck72: (o) => o.drops >= 2 && o.groups.length >= 1 && o.groups.every((g) => g.length >= 4 && g.every((x, i) => !i || x > g[i - 1] + 20)),
    mob2: (o) => o.drops >= 2 && Math.max(...o.pr) - Math.min(...o.pr) < 10,
    chbj45: (o) => Math.abs(o.hr - 45) < 2 && Math.abs(o.atr - 80) < 2 && o.qrs < 110 && Math.max(...o.prAll) - Math.min(...o.prAll) > 100,
    chbv35: (o) => Math.abs(o.hr - 35) < 2 && Math.abs(o.atr - 80) < 2 && o.qrs >= 120,
    wpw80: (o) => o.pr.every((x) => x < 120) && o.qrs >= 110,
    lbbb80: (o) => o.qrs >= 120 && o.v1 < -0.8 && o.v1t < 0.1,
    rbbbP80: (o) => o.qrs >= 120 && o.v1t > 0.3 && o.ax > -30,
    lafb80: (o) => o.qrs < 120 && o.ax <= -40,
    lpfbP80: (o) => o.qrs < 120 && o.ax >= 90,
    bifP80: (o) => o.qrs >= 120 && o.v1t > 0.3 && o.ax <= -45,
    afrbbbP: (o) => o.cv > 0.12 && o.qrs >= 120 && o.v1t > 0.3,
    aflbbb80: (o) => o.cv > 0.12 && o.qrs >= 120 && o.v1 < -0.8 && o.v1t < 0.1,
  };
  for (const [key, args] of Object.entries(U7RUN)) {
    const R = run4(key, ...args), V = R.vent.filter((v) => v.on > 2500 && v.on < 12500), rr = V.slice(1).map((v, i) => v.on - V[i].on);
    const As = R.atr.filter((a) => a.on > 2300 && a.on < 12500), pp = As.slice(1).map((a, i) => a.on - As[i].on), med = pp.slice().sort((a, b) => a - b)[pp.length >> 1];
    const mean = rr.reduce((a, b) => a + b, 0) / rr.length, cv = Math.sqrt(rr.reduce((a, b) => a + (b - mean) ** 2, 0) / rr.length) / mean;
    const prOf = (v) => { const a = R.atr.filter((q) => q.on < v.on - 30 && q.on > v.on - 500).pop(); return a ? v.on - a.on : null; };
    const prAll = V.map(prOf).filter((x) => x !== null), pr = prAll;
    // dropped P waves: a P with no QRS before the next P; PR groups between drops (Wenckebach)
    const groups = []; let g = [], drops = 0;
    for (const a of As) { const nx = R.atr.find((q) => q.on > a.on + 50), v = V.find((w) => w.on > a.on + 30 && w.on < (nx ? nx.on : a.on + 600) + 30); if (v) g.push(Math.round(v.on - a.on)); else { drops++; if (g.length) groups.push(g); g = []; } }
    if (groups.length) groups.shift();   // (the first group is cut by the strip's start)
    const v0 = V[Math.min(2, V.length - 1)], wide = (v) => v.last - v.on >= 120;
    const o = { n: V.length, hr: Math.round(60000 * rr.length / (V[V.length - 1].on - V[0].on)), atr: pp.length ? Math.round(60000 / med) : 0, atrN: As.length, cv: Math.round(cv * 100) / 100,
      qrs: Math.round(Math.max(...V.filter((v) => !(args[1].vat || []).length || !wide(v)).map((v) => v.last - v.on))), noP: V.filter((v) => prOf(v) === null || prOf(v) > 450).length,
      long: pp.filter((x) => x > 1.5 * med).map((x) => Math.round((x / med) * 100) / 100), pr: pr.map(Math.round), prAll, drops, groups,
      pat: V.map((v) => (wide(v) ? 'w' : 'n')).join(''), ax: Math.round(Math.atan2(area(R, v0, 'aVF'), area(R, v0, 'I')) * 180 / Math.PI),
      v1: (() => { const x = R.rec[L.indexOf('V1')], b = x[Math.round(v0.on) - 5]; let m = 9; for (let t = Math.round(v0.on); t <= Math.round(v0.last); t++) m = Math.min(m, x[t] - b); return m; })(), v1t: term(R, v0, 'V1') };
    const ok = CHECK[key](o); if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} u7 ${key.padEnd(10)} HR ${o.hr} atrial ${o.atr} cv ${o.cv} QRS ${o.qrs} noP ${o.noP}/${o.n} long ${o.long.join(',')} PR ${[...new Set(o.pr)].slice(0, 8).join(' ')} drops ${o.drops} groups ${JSON.stringify(o.groups)} ${o.pat} axis ${o.ax} V1 min ${o.v1.toFixed(2)} end ${o.v1t.toFixed(2)}`);
  }
}
// strips for the lessons' cards: lead II (V1, I, II for unit 9), 3 s; the pauses 6 s, the AV blocks 6 s
for (const [id, key, lead, ms, after] of [
  ['II-pause', 'pause80', 'II', 6000, 4600], ['II-saexit', 'saexit80', 'II', 6000, 3000], ['II-pvc3', 'pvc80', 'II', 3000, 3400],
  ['II-junc', 'junc50', 'II', 3000, 3000], ['II-idio', 'idio35', 'II', 3000, 3000], ['V1-idio', 'idio35', 'V1', 3000, 3000],
  ['II-avb1', 'avb1', 'II', 3000, 3000], ['II-wenck', 'wenck72', 'II', 6000, 3000], ['II-mob2', 'mob2', 'II', 6000, 3000],
  ['II-chb', 'chbj45', 'II', 6000, 3000], ['II-chbv', 'chbv35', 'II', 6000, 3000], ['II-wpw', 'wpw80', 'II', 3000, 3000],
  ['V1-rbbb', 'rbbb80', 'V1', 3000, 3000], ['V1-lbbb', 'lbbb80', 'V1', 3000, 3000], ['V6-lbbb', 'lbbb80', 'V6', 3000, 3000],
  ['I-lafb', 'lafb80', 'I', 3000, 3000], ['II-lafb', 'lafb80', 'II', 3000, 3000], ['I-lpfb', 'lpfbP80', 'I', 3000, 3000], ['II-lpfb', 'lpfbP80', 'II', 3000, 3000],
]) {
  const args = U7RUN[key] || U6RUN[key], s = strip4(key, args, lead, ms, after); out.strips[id] = s;
  console.log(`u7  ${id.padEnd(9)} R at ${s.beats.map((b) => b.r).join(', ')} ms`);
}
// Units 10-11: atrial enlargement, LVH and RVH (on the app's hypertrophied hearts), and ischaemia at Training's sites: the
// hyperacute phase (15 min), narrowings (1 h; ST depression), multivessel narrowing, the injury (1 h), a recent (48 h) and an
// old (30 days) infarct, Wellens A and B, high potassium, and sinus tachycardia at 150 (up-sloping J-point depression, the
// only rate at which the model draws it clearly: in V3–V4). Each checked, on its second beat after 3 s, for what the lessons
// and tests say it shows (mm on paper: 0.1 mV)
const U10RUN = {
  rae80: [80, { atria: { ra: true } }], lae80: [80, { atria: { la: true } }], lvh80: [80, { hyp: 'lvh' }], rvh80: [80, { hyp: 'rvh' }],
  flrvh: [75, { flutter: true, hyp: 'rvh' }], laelvh80: [80, { hyp: 'lvh', atria: { la: true } }],
  hypLAD: [80, { isch: { occl: ['pLAD'], h: 0.25 } }], hypmLAD: [80, { isch: { occl: ['mLAD'], h: 0.25 } }], hypRCA: [80, { isch: { occl: ['mRCA'], h: 0.25 } }],
  hypLCX: [80, { isch: { occl: ['pLCx'], h: 0.25 } }], narLAD: [80, { isch: { narrow: ['mLAD'], sev: 1.35, h: 1 } }], narRCA: [80, { isch: { narrow: ['pRCA'], sev: 1.35, h: 1 } }],
  multi: [80, { isch: { narrow: ['mLAD', 'pLCx', 'pRCA'], sev: 1, h: 1 } }], tach150: [150, {}],   // (sinus tachycardia alone: the compact Ta wave and short PR give the J-point dip and up-sloping ST, lead II)
  ste1: [80, { isch: { occl: ['mLAD'], h: 1 } }],
  rec12: [80, { isch: { occl: ['mLAD'], h: 12 } }], rec48: [80, { isch: { occl: ['mLAD'], h: 48 } }], old720: [80, { isch: { occl: ['mLAD'], h: 720 } }], oldRCA: [80, { isch: { occl: ['mRCA'], h: 720 } }],
  wellA: [80, { wellens: 'A' }], wellB: [80, { wellens: 'B' }], hyperK: [80, { elec: ['hyperK', 1] }],
  // T wave inversion of one wall with a normal QRS complex and ST segment (the course's ischaemic T inversion, the author
  // 2026-12-07: no Q waves, no ST elevation): the reperfused pattern of Wellens below the mid LAD and the mid RCA, its
  // strength set for a textbook depth (the RCA's territory is larger)
  twiLAD: [80, { wellens: { type: 'B', site: 'mLAD', k: 0.7 } }], twiRCA: [80, { wellens: { type: 'B', site: 'mRCA', k: 0.2 } }],
};
{
  // per lead, on one beat: P (max, min, ms), QRS R and S, J point, ST 60 ms after it, the T's largest deflection, against
  // the PR segment; the T's first and last turning (Wellens A: up, then down)
  const beat = (R, k = 1) => {
    const V = R.vent.filter((v) => v.on > 3000), v = V[k], a = R.atr.filter((q) => q.on < v.on && q.on > v.on - 400).pop(), o = { pdur: a ? Math.round(a.last - a.on) : 0, qrs: Math.round(v.last - v.on) };
    for (const n of L) {
      const x = R.rec[L.indexOf(n)], b = x[Math.round(v.on) - 8], e = Math.round(v.last);
      let p = 0, pn = 0, r = 0, sw = 0, t = 0, tmx = -9, tmn = 9, tmxAt = 0, tmnAt = 0, pk = 0;
      if (a) { const pb = x[Math.round(a.on) - 6]; let prev = 0, up = true; for (let q = Math.round(a.on); q <= Math.round(a.last) + 10; q++) { const y = x[q] - pb; p = Math.max(p, y); pn = Math.min(pn, y); if (q > Math.round(a.on)) { if (up && y < prev - 0.004 && prev > 0.04) { pk++; up = false; } else if (!up && y > prev + 0.004) up = true; } prev = y; } }
      for (let q = Math.round(v.on); q <= e; q++) { r = Math.max(r, x[q] - b); sw = Math.min(sw, x[q] - b); }
      const nx = R.vent.find((w) => w.on > v.on + 50), lim = Math.min(e + 420, nx ? nx.on - 60 : 1e9);
      for (let q = e + 60; q < lim; q++) { const y = x[q] - b; if (Math.abs(y) > Math.abs(t)) t = y; if (y > tmx) { tmx = y; tmxAt = q; } if (y < tmn) { tmn = y; tmnAt = q; } }
      o[n] = { p, pn, pk, r, s: sw, j: x[e + 5] - b, st: x[e + 60] - b, t, upDown: tmx > 0.05 && tmn < -0.08 && tmxAt < tmnAt };
    }
    return o;
  };
  const N = beat(run4('s80', 80)), mm = (v) => (v * 10).toFixed(1);
  const axis = (m) => Math.round(Math.atan2(m.aVF.r + m.aVF.s, m.I.r + m.I.s) * 180 / Math.PI), sok = (m) => -m.V1.s + Math.max(m.V5.r, m.V6.r);
  const CHECK = {
    rae80: (m) => m.II.p > 0.25 && m.pdur < 120,
    lae80: (m) => m.pdur >= 120 && m.II.pk >= 2 && m.V1.pn < -0.04,
    lvh80: (m) => sok(m) >= 3.5 && m.V5.t < -0.1 && m.V6.t < -0.1,
    rvh80: (m) => m.V1.r > -m.V1.s && axis(m) > 90,
    flrvh: (m) => m.V1.r > -m.V1.s && axis(m) > 90,
    laelvh80: (m) => m.pdur >= 120 && m.II.pk >= 2 && sok(m) >= 3.5,
    hypLAD: (m) => ['V2', 'V3', 'V4'].every((n) => m[n].t > 1.4 * N[n].t),
    hypmLAD: (m) => ['V2', 'V3', 'V4'].every((n) => m[n].t > 1.4 * N[n].t),
    hypRCA: (m) => ['II', 'III', 'aVF'].every((n) => m[n].t > 1.5 * N[n].t),
    hypLCX: (m) => ['I', 'aVL', 'V5', 'V6'].every((n) => m[n].st >= 0.1),
    narLAD: (m) => ['V4', 'V5'].every((n) => m[n].st <= -0.1) && m.V6.st < -0.05 && m.aVR.st > 0.1 && m.V4.t < 0 && m.V4.st < m.V4.j,
    narRCA: (m) => ['II', 'III', 'aVF', 'V3', 'V4'].every((n) => m[n].st <= -0.1) && m.V4.t > 0.1 && Math.abs(m.V4.st - m.V4.j) < 0.05,
    multi: (m) => L.filter((n) => m[n].st <= -0.1).length >= 6 && m.aVR.st >= 0.15,
    tach150: (m) => m.II.j <= -0.06 && m.II.st >= m.II.j + 0.08 && m.II.st > -0.05,
    ste1: (m) => m.V3.st >= 0.3,
    rec12: (m) => m.V3.j > 0.05,   // (12 h: still raised as the Q wave starts; printed for 12.7.6)
    rec48: (m) => ['V2', 'V3', 'V4'].every((n) => m[n].t <= -0.3),
    old720: (m) => m.V3.r < 0.1 && m.V3.t < -0.3 && Math.abs(m.V3.st) < 0.1,
    oldRCA: (m) => m.III.t < -0.2 && m.aVF.t < -0.2,
    wellA: (m) => m.V2.upDown && m.V3.upDown,
    wellB: (m) => m.V2.t < -0.25 && m.V3.t < -0.25,
    hyperK: (m) => m.V3.t >= 0.9,
    twiLAD: (m) => ['V3', 'V4'].every((n) => m[n].t <= -0.25) && L.every((n) => Math.abs(m[n].st - N[n].st) < 0.06 && Math.abs(m[n].r - N[n].r) < 0.05),
    twiRCA: (m) => ['III', 'aVF'].every((n) => m[n].t <= -0.25) && m.II.t < 0 && L.every((n) => Math.abs(m[n].st - N[n].st) < 0.12 && Math.abs(m[n].r - N[n].r) < 0.05),
  };
  for (const [key, args] of Object.entries(U10RUN)) {
    const m = beat(run4(key, ...args)), ok = CHECK[key](m); if (!ok) bad++;
    const f = (n) => `${n} P${mm(m[n].p)}/${mm(m[n].pn)} R${mm(m[n].r)} S${mm(m[n].s)} J${mm(m[n].j)} ST${mm(m[n].st)} T${mm(m[n].t)}`;
    console.log(`${ok ? 'ok ' : 'BAD'} u10 ${key.padEnd(9)} P ${m.pdur} ms (peaks in II ${m.II.pk}) QRS ${m.qrs} axis ${axis(m)} Sokolow ${mm(sok(m))} | ${['II', 'III', 'aVF', 'aVR', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map(f).join(' | ')}`);
  }
}
for (const [id, key, lead] of [['V3-hyper', 'hypmLAD', 'V3'], ['V2-hyper', 'hypmLAD', 'V2'], ['V4-hyper', 'hypmLAD', 'V4'], ['V3-hyperK', 'hyperK', 'V3'],
  ['II-up', 'tach150', 'II'], ['V4-horiz', 'narRCA', 'V4'], ['V4-down', 'narLAD', 'V4'], ['V3-std', 'narRCA', 'V3'], ['V3-twi', 'twiLAD', 'V3'], ['III-twi', 'twiRCA', 'III'], ['aVF-twi', 'twiRCA', 'aVF'], ['V3-lbbb', 'lbbb80', 'V3'],
  ['V2-wellA', 'wellA', 'V2'], ['V2-wellB', 'wellB', 'V2'], ['V3-ste', 'ste1', 'V3'], ['V3-old', 'old720', 'V3'],
  ['V3-12h', 'rec12', 'V3'], ['V3-48h', 'rec48', 'V3']]) {   // (12.7.6: every stage of the evolution, the author 2026-12-07)
  const args = U10RUN[key] || U7RUN[key], s = strip4(key, args, lead, 3000, 3000); out.strips[id] = s;
  console.log(`u11 ${id.padEnd(9)} R at ${s.beats.map((b) => b.r).join(', ')} ms`);
}
// Unit 12: ST elevation. Sizes measured at the J point (the QRS complex's end, against the PR segment), from the mid LAD at
// 0.2–0.5 h (the injury current growing: 1, 3 and 4 mm in V3) and the mid RCA at 0.25 h (1 mm in III); the shapes in V3:
// concave (0.3 h: rising like a smile into a tall T), straight (0.5 h), convex (4 h: a flat-topped dome) and a tombstone
// (the LAD's injury current doubled, inj 2: the R wave lost in one tall dome; the model's own draws no tombstone);
// reciprocal changes (mid RCA: aVL; the first obtuse marginal: the high lateral wall, III and aVF); the posterior wall
// (the distal circumflex: ST depression in V1–V3; the proximal circumflex: with lateral ST elevation); the right ventricle
// (the proximal RCA: ST elevation in V1, III above II); LBBB with the mid LAD blocked (concordant ST elevation in I and aVL)
const U12RUN = {
  ste02: [80, { isch: { occl: ['mLAD'], h: 0.2 } }], steC: [80, { isch: { occl: ['mLAD'], h: 0.3 } }], ste04: [80, { isch: { occl: ['mLAD'], h: 0.4 } }],
  ste05: [80, { isch: { occl: ['mLAD'], h: 0.5 } }], ste4h: [80, { isch: { occl: ['mLAD'], h: 4 } }],
  tomb: [80, { isch: { occl: ['mLAD'], h: 1 }, inj: 2 }], tombP: [80, { isch: { occl: ['pLAD'], h: 1 }, inj: 2 }],
  rca025: [80, { isch: { occl: ['mRCA'], h: 0.25 } }], rca03: [80, { isch: { occl: ['mRCA'], h: 0.3 } }], rca1: [80, { isch: { occl: ['mRCA'], h: 1 } }],
  prca1: [80, { isch: { occl: ['pRCA'], h: 1 } }], plcx1: [80, { isch: { occl: ['pLCx'], h: 1 } }], om1: [80, { isch: { occl: ['OM1'], h: 1 } }],
  dlcx1: [80, { isch: { occl: ['dLCx'], h: 1 } }], lbste: [80, { isch: { occl: ['mLAD'], h: 1 }, lbbb: true }],
};
{
  // per lead, on the second beat after 3 s: R, the J point (QRS end + 5 ms) and the ST 20 and 60 ms after it, the T's
  // largest deflection, against the baseline before the QRS (mV; 0.1 mV = 1 mm)
  const beat = (R, k = 1) => {
    const V = R.vent.filter((v) => v.on > 3000), v = V[k], o = { qrs: Math.round(v.last - v.on) };
    for (const n of L) {
      const x = R.rec[L.indexOf(n)], b = x[Math.round(v.on) - 15], e = Math.round(v.last);
      let r = 0, t = 0; for (let q = Math.round(v.on); q <= e; q++) r = Math.max(r, x[q] - b);
      for (let q = e + 60; q < e + 420; q++) { const y = x[q] - b; if (Math.abs(y) > Math.abs(t)) t = y; }
      o[n] = { r, j: x[e + 5] - b, s20: x[e + 25] - b, s60: x[e + 65] - b, t };
    }
    return o;
  };
  const J = (m, ns) => ns.map((n) => m[n].j), mm = (v) => (v * 10).toFixed(1);
  const CHECK = {
    ste02: (m) => m.V3.j >= 0.07 && m.V3.j <= 0.15,
    steC: (m) => m.V3.j >= 0.12 && m.V3.s60 > m.V3.j + 0.08 && m.V3.j < 0.3 * m.V3.t,   // (concave: low at J, curving up into the T)
    ste04: (m) => m.V3.j >= 0.25 && m.V3.j <= 0.35,
    ste05: (m) => m.V3.j >= 0.35 && m.V3.j <= 0.5 && m.V2.j >= 0.2 && m.V4.j >= 0.3 && m.V3.j < 0.5 * m.V3.t,
    ste4h: (m) => m.V3.j >= 0.4 && Math.abs(m.V3.s60 - m.V3.j) < 0.05 && m.V3.j > 0.7 * m.V3.t,   // (convex: high and flat from J to the T)
    tomb: (m) => m.V3.j >= 0.9 && m.V2.j >= 0.6 && m.V3.j > 0.8 * m.V3.t && m.V3.j >= m.V3.r - 0.05,   // (the R no taller than the dome)
    tombP: (m) => J(m, ['V2', 'V3', 'V4']).every((v) => v >= 0.5) && J(m, ['I', 'aVL']).every((v) => v >= 0.1) && J(m, ['III', 'aVF']).every((v) => v <= -0.3),
    rca025: (m) => m.III.j >= 0.07 && m.III.j <= 0.15 && m.aVF.j >= 0.07,
    rca03: (m) => J(m, ['II', 'III', 'aVF']).every((v) => v >= 0.1 && v <= 0.2) && m.aVL.s20 <= -0.1,
    rca1: (m) => m.III.j >= 0.5 && m.aVF.j >= 0.3 && m.aVL.j <= -0.3,
    prca1: (m) => m.V1.j >= 0.15 && m.III.j > m.II.j + 0.1 && m.aVL.j <= -0.2 && m.V5.j <= -0.15,
    plcx1: (m) => J(m, ['V1', 'V2', 'V3']).every((v) => v <= -0.5) && m.V6.j >= 0.3 && J(m, ['I', 'aVL']).every((v) => v >= 0.2),
    om1: (m) => J(m, ['I', 'aVL', 'V5', 'V6']).every((v) => v >= 0.3) && m.III.j <= -0.3,
    dlcx1: (m) => J(m, ['V1', 'V2', 'V3']).every((v) => v <= -0.4),
    lbste: (m) => m.qrs >= 120 && m.I.s60 >= 0.1 && m.aVL.j >= 0.1 && m.aVL.s60 >= 0.2 && m.V3.j >= 0.5,   // (concordant: I and aVL, upright QRS complexes, raised by 1–2.5 mm)
  };
  for (const [key, args] of Object.entries(U12RUN)) {
    const m = beat(run4(key, ...args)), ok = CHECK[key](m); if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} u12 ${key.padEnd(7)} QRS ${m.qrs} | ${L.map((n) => `${n} R${mm(m[n].r)} J${mm(m[n].j)} ST${mm(m[n].s60)} T${mm(m[n].t)}`).join(' | ')}`);
  }
}
for (const [id, key, lead] of [['V3-1mm', 'ste02', 'V3'], ['V3-conc', 'steC', 'V3'], ['V3-3mm', 'ste04', 'V3'], ['V3-4mm', 'ste05', 'V3'], ['V2-ste', 'ste05', 'V2'],
  ['V3-convex', 'ste4h', 'V3'], ['V3-tomb', 'tomb', 'V3'], ['V2-tomb', 'tomb', 'V2'], ['III-1mm', 'rca025', 'III'], ['III-ste', 'rca1', 'III'], ['aVL-rec', 'rca1', 'aVL'],
  ['V2-post', 'dlcx1', 'V2'], ['V1-rv', 'prca1', 'V1']]) {
  const s = strip4(key, U12RUN[key], lead, 3000, 3000); out.strips[id] = s;
  console.log(`u12 ${id.padEnd(9)} R at ${s.beats.map((b) => b.r).join(', ')} ms`);
}
// Unit 13: electrolytes and other causes of ST-T changes, at 80/min (non-specific changes also at 110/min, Training's
// sinus tachycardia): high potassium (mild: peaked T; severe: a wide QRS complex and flat P waves), low potassium (lower T
// with a U wave), low and high calcium (long and short QT from the ST segment), long QT (the course's own setting:
// Sim.setElectrolyte('longQT'), the whole T later and broader), pericarditis, the Brugada pattern, non-specific ST-T changes.
// Each checked on its second beat after 3 s (QT: where the T's magnitude over I, II, V1–V6 falls under 10% of its peak)
const U13RUN = {
  hyperK2: [80, { elec: ['hyperK', 2] }], hypoK: [80, { elec: ['hypoK', 1] }], hypoCa: [80, { elec: ['hypoCa', 1] }], hyperCa: [80, { elec: ['hyperCa', 1] }],
  lqt: [80, { elec: ['longQT', 1] }], peri: [80, { peri: true }], brug: [80, { brugada: true }], nsstt: [80, { nsstt: true }], nsstt110: [110, { nsstt: true }],
  // (lesson 14.1, the full read: atrial fibrillation, left anterior fascicular block and T wave inversion in V3–V4, the reperfused
  // mid-LAD pattern of twiLAD)
  full: [80, { af: true, blk: [['LAF', 'complete']], wellens: { type: 'B', site: 'mLAD', k: 0.7 } }],
};
{
  const beat = (R, k = 1) => {
    const V = R.vent.filter((v) => v.on > 3000), v = V[k], nx = V[k + 1], a = R.atr.filter((q) => q.on < v.on && q.on > v.on - 400).pop();
    const IDX = ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((n) => L.indexOf(n)), b0 = Math.round(v.on) - 20, base = IDX.map((i) => R.rec[i][b0]);
    const mag = (t) => Math.sqrt(IDX.reduce((acc, i, j) => acc + (R.rec[i][t] - base[j]) ** 2, 0));
    let tmx = 0, tpk = 0; for (let t = Math.round(v.last) + 60; t < nx.on - 60; t++) if (mag(t) > tmx) { tmx = mag(t); tpk = t; }
    let te = tpk; while (te < nx.on - 40 && mag(te) > 0.1 * tmx) te++;
    const o = { qrs: Math.round(v.last - v.on), rr: Math.round(nx.on - v.on), qt: Math.round(te - v.on), pdur: a ? Math.round(a.last - a.on) : 0 };
    for (const n of L) {
      const x = R.rec[L.indexOf(n)], b = x[Math.round(v.on) - 15], e = Math.round(v.last);
      let r = 0, sq = 0, p = 0, t = 0, u = 0; for (let q = Math.round(v.on); q <= e; q++) { r = Math.max(r, x[q] - b); sq = Math.min(sq, x[q] - b); }
      for (let q = e + 60; q < tpk + 40; q++) { const y = x[q] - b; if (Math.abs(y) > Math.abs(t)) t = y; }
      for (let q = te; q < nx.on - 120; q++) u = Math.max(u, x[q] - b);   // (after the T ends: the U wave)
      if (a) { const pb = x[Math.round(a.on) - 6]; for (let q = Math.round(a.on); q <= Math.round(a.last); q++) p = Math.max(p, x[q] - pb); }
      o[n] = { p, r, s: sq, j: x[e + 5] - b, st: x[e + 60] - b, t, u, pr: a ? x[Math.round(a.last) + 10] - x[Math.round(a.on) - 6] : 0 };
    }
    return o;
  };
  const N = beat(run4('s80', 80)), mm = (v) => (v * 10).toFixed(1);
  const CHECK = {
    hyperK2: (m) => m.qrs >= 120 && m.II.p < 0.5 * N.II.p && m.V3.t >= 0.9,
    hypoK: (m) => m.V3.t < 0.8 * N.V3.t && m.V2.u >= 0.05,
    hypoCa: (m) => m.qt >= N.qt + 70 && Math.abs(m.II.st) < 0.05,
    hyperCa: (m) => m.qt <= N.qt - 40,
    lqt: (m) => m.qt / m.rr >= 0.55 && m.qt >= N.qt + 70,
    peri: (m) => ['I', 'II', 'aVF', 'V3', 'V4', 'V5'].every((n) => m[n].j >= 0.1) && m.aVR.j <= -0.1 && m.II.pr <= -0.05 && m.aVR.pr >= 0.05,
    brug: (m) => m.V1.j >= 0.15 && m.V2.j >= 0.2,
    nsstt: (m) => ['V5', 'V6'].every((n) => Math.abs(m[n].t) < 0.1),
    nsstt110: (m) => ['V5', 'V6'].every((n) => Math.abs(m[n].t) < 0.1),
    full: (m) => m.qrs < 120 && ['V3', 'V4'].every((n) => m[n].t <= -0.2) && m.II.r < -m.II.s && m.aVL.r > -m.aVL.s,   // (rS in II, qR in aVL: the left axis)
  };
  console.log(`u13 normal  QT ${N.qt} RR ${N.rr}`);
  for (const [key, args] of Object.entries(U13RUN)) {
    const m = beat(run4(key, ...args)), ok = CHECK[key](m); if (!ok) bad++;
    console.log(`${ok ? 'ok ' : 'BAD'} u13 ${key.padEnd(8)} QRS ${m.qrs} QT ${m.qt} RR ${m.rr} | ${L.map((n) => `${n} P${mm(m[n].p)} PR${mm(m[n].pr)} J${mm(m[n].j)} ST${mm(m[n].st)} T${mm(m[n].t)} U${mm(m[n].u)}`).join(' | ')}`);
  }
}
for (const [id, key, lead] of [['V3-hyperK2', 'hyperK2', 'V3'], ['II-hyperK2', 'hyperK2', 'II'], ['V2-hypoK', 'hypoK', 'V2'], ['II-hypoCa', 'hypoCa', 'II'], ['II-hyperCa', 'hyperCa', 'II'],
  ['II-lqt', 'lqt', 'II'], ['II-peri', 'peri', 'II'], ['V1-brug', 'brug', 'V1'], ['V5-nsstt', 'nsstt', 'V5']]) {
  const s = strip4(key, U13RUN[key], lead, 3000, 3000); out.strips[id] = s;
  console.log(`u13 ${id.padEnd(10)} R at ${s.beats.map((b) => b.r).join(', ')} ms`);
}
// 12-leads: 10 s; each lead's 2.5 s column (I, II, III | aVR, aVL, aVF | V1–V3 | V4–V6) and lead II for the rhythm strip
const COLS = [['I', 'II', 'III'], ['aVR', 'aVL', 'aVF'], ['V1', 'V2', 'V3'], ['V4', 'V5', 'V6']];
out.twelve = {};
for (const [id, key, args] of [['sinus80', 's80', [80]], ['sinus48', 's48', [48]], ['af72', 'af72', [72, { af: true }]], ['arr', 'sarr', [75, { arr: { amp: 0.25, period: 4000 } }]],
  ...['af100', 'fl4', 'avnrt', 's120', 'ectra', 'mat120', 'pac80', 'lbbb75', 'vt180'].map((k) => [k, k, U5RUN[k]]),
  ...['vbig80', 'vtrig80', 'coup80', 'nsvt80', 'rbbb80', 'afpvc', 'pvc80', 'tdp', 'vf'].map((k) => [k, k, U6RUN[k]]),
  ...Object.keys(U7RUN).map((k) => [k, k, U7RUN[k]]),
  ...['rae80', 'lae80', 'lvh80', 'rvh80', 'flrvh', 'laelvh80', 'hypLAD', 'hypmLAD', 'hypRCA', 'hypLCX', 'narLAD', 'multi', 'wellA', 'wellB', 'oldRCA', 'twiRCA', 'twiLAD', 'old720'].map((k) => [k, k, U10RUN[k]]),
  ...['ste05', 'tombP', 'rca03', 'rca1', 'prca1', 'plcx1', 'om1', 'dlcx1', 'lbste'].map((k) => [k, k, U12RUN[k]]),
  ['hyperK', 'hyperK', U10RUN.hyperK], ...Object.keys(U13RUN).map((k) => [k, k, U13RUN[k]])]) {   // (pvc80, tdp, vf: the unit 6 test's 12-leads, 2026-12-05)
  const R = run4(key, ...args), a1 = (U5RUN[key] && U5RUN[key][1]) || (U10RUN[key] && U10RUN[key][1]) || {}, t0 = a1.flutter || a1.induce || key === 'tdp' || key === 'vf' ? 4500 : U5RUN[key] || U6RUN[key] || U7RUN[key] || U10RUN[key] || U12RUN[key] || U13RUN[key] ? 2500 : 2000, seg = {};   // (torsades and VF start at 2 s)
  COLS.forEach((col, k) => { for (const n of col) seg[n] = R.rec[L.indexOf(n)].slice(t0 + k * 2500, t0 + (k + 1) * 2500).filter((_, i) => i % 4 === 0).map(r2); });
  out.twelve[id] = { ms: 4, cols: COLS, seg, rhythm: R.rec[L.indexOf('II')].slice(t0, t0 + 10000).filter((_, i) => i % 4 === 0).map(r2) };
  console.log(`u4  12-lead ${id}`);
}
out.timing = timing;
if (bad) { console.error(`${bad} strip(s) do not show what the lessons say: not written`); process.exit(1); }
fs.writeFileSync(path.join(root, 'src/learn/strips.json'), JSON.stringify(out));
console.log('src/learn/strips.json', Object.keys(out.strips).length, 'strips; sites', JSON.stringify(sites));
