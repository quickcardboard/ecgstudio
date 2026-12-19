// VT exit sites (claude/pacemaker round 59): the 12-lead QRS of a VT started from each site on the app's heart: width,
// frontal axis, V1 (RBBB-like: positive; LBBB-like: negative), the precordial transition and the inferior leads.
//   node tools/vtsites.js grid            a grid over the LV (height × angle) and the RV
//   node tools/vtsites.js '[[lab,z,phi,layer],…]' [out.json]
//   lab 1 LV, 2 RV; z 0 apex … 1 base; phi: the angle around the ventricle (UVC); layer 'endo' | 'epi' | 'mid'
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params);
function cellAt(lab, z, phi, layer) {
  let best = -1, bd = Infinity;
  for (let c = 0; c < M.nVox; c++) {
    if (M.kind[c] !== 2 || A.label[c] !== lab) continue;
    if (layer === 'endo' && !A.endo[c]) continue; if (layer === 'epi' && !A.epi[c]) continue; if (layer === 'mid' && (A.endo[c] || A.epi[c])) continue;
    const dp = Math.atan2(Math.sin(A.phi[c] - phi), Math.cos(A.phi[c] - phi)), d = (A.zuvc[c] - z) ** 2 + 0.25 * dp * dp;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
const L = LH.LEADS, k = (n) => L.indexOf(n);
function measure(cell, keep) {
  const S = new LH.Sim(M, { seed: 1 }); S.setRate(70); S.run(800);
  const rec = []; S.onSample((t, v) => rec.push(Array.from(v)));
  const t0 = S.t; S.startArrhythmia('vt', { cell, cl: 400, circuit: true }); S.run(2600);
  const V = S.log.vent.filter((v) => v.on > t0 + 1100 && v.last); const vb = V[V.length - 2] || V[0];
  const i0 = Math.floor(vb.on - t0), i1 = Math.ceil(vb.last - t0) + 2, base = rec[Math.max(0, i0 - 3)];
  const y = (n) => rec.slice(i0, i1).map((r) => r[k(n)] - base[k(n)]);
  const area = (n) => y(n).reduce((a, b) => a + b, 0), mx = (n) => Math.max(...y(n)), mn = (n) => Math.min(...y(n));
  const ax = Math.round(Math.atan2(area('aVF'), area('I')) * 180 / Math.PI);
  const prec = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'], tr = prec.findIndex((n) => mx(n) > -mn(n));
  const out = { cell, qrs: Math.round(vb.last - vb.on), axis: ax, V1: area('V1') > 0 ? 'R (RBBB-like)' : 'S (LBBB-like)', trans: tr < 0 ? 'none' : prec[tr],
    inf: area('II') + area('III') + area('aVF') > 0 ? 'up' : 'down', I: area('I') > 0 ? 'up' : 'down', aVR: area('aVR') > 0 ? 'up' : 'down',
    rs: prec.map((n) => `${mx(n).toFixed(1)}/${(-mn(n)).toFixed(1)}`).join(' ') };
  if (keep) out.strip = { leads: L, y: rec.slice(i0 - 400, i1 + 600).map((r) => r.map((v, j) => +(v - base[j]).toFixed(3))) };
  return out;
}
let sites;
if (process.argv[2] === 'grid') {
  sites = [];
  for (const z of [0.2, 0.5, 0.8]) for (let p = -3; p <= 3; p += 1) sites.push([1, z, p, 'endo']);
  for (const z of [0.3, 0.7, 0.95]) for (const p of [-2, 0, 2]) sites.push([2, z, p, 'endo']);
} else sites = JSON.parse(process.argv[2]);
const outs = [];
for (const s of sites) {
  const c = cellAt(...s); const r = measure(c, !!process.argv[3]); outs.push({ site: s, ...r });
  console.log(`${s[0] === 1 ? 'LV' : 'RV'} z ${s[1]} phi ${s[2]} ${s[3]}: QRS ${r.qrs} ms, axis ${r.axis}°, V1 ${r.V1}, transition ${r.trans}, inferior ${r.inf}, I ${r.I}, aVR ${r.aVR}  [V1–V6 R/S ${r.rs}]`);
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(outs));
