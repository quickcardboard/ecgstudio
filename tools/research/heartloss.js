// Graded score for a whole set of engine settings (one heart for everything): how far the normal beat, the four blocks,
// and the infarcts of nine sites (ST at 1 h, Q and T at 30 days) lie from textbook, in one number (0 = all inside).
// The same measurements as tools/scorecard.js (the blind reader's) and the lead groups of tools/fullcheck.js, but
// distances instead of pass/fail, so a search can follow them. ~2 s for the beats and blocks, ~4 s for the infarcts.
//   node tools/research/heartloss.js ['{params}']      (nested settings as "occlusionInj.LCx")
const fs = require('fs'), path = require('path'), LH = require('../../src/engine.js');
LH.setDefaultTorso(null); LH.setDefaultTorso2(JSON.parse(fs.readFileSync(process.env.TV2 || path.join(__dirname, '../../src/torso_limb.json'))));
const { read, MI } = require('../reader.js');
const JA = fs.readFileSync(path.join(__dirname, '../../src/anatomy.json')), D = LH.DEFAULTS;
const anat = {};
const anatomy = (hyp) => { const k = JSON.stringify(hyp); return anat[k] || (anat[k] = new LH.Anatomy(JSON.parse(JA), LH.hypertrophyOptions(hyp).anatomy)); };
// flat settings → the engine's: "a.b" sets one member; bandN* the fast Purkinje bands; the P wave keeps its size when the gain moves
function expand(x) {
  const p = {}; const band = {};
  for (const [k, v] of Object.entries(x)) {
    if (/^band[12](Phi|W)$/.test(k)) { band[k] = v; continue; }
    const m = k.split('.'); if (m.length === 2) { p[m[0]] = { ...(p[m[0]] || D[m[0]]), [m[1]]: v }; } else p[k] = v;
  }
  if (Object.keys(band).length) p.purkCrossFastPhi = [[band.band1Phi ?? 0.7, band.band1W ?? 0.3], [band.band2Phi ?? -1.8, band.band2W ?? 0.05]];
  if (p.ecgGain && p.atrialLimbGain === undefined) p.atrialLimbGain = D.atrialLimbGain * D.ecgGain / p.ecgGain;
  return p;
}
const model = (x, hyp = {}) => { const h = LH.hypertrophyOptions(hyp).params, p = { ...h, ...expand(x) };
  for (const k of ['lvSourceGain', 'rvSourceGain', 'rvCvMul']) if (x[k] !== undefined && h[k] !== undefined) p[k] = x[k] * h[k] / (D[k] || 1);
  return new LH.Model(anatomy(hyp), p); };
function beat(M, set, T = 1750, nth = 1) {
  const S = new LH.Sim(M, { seed: 1 }); if (set) set(S, M); const rec = []; S.onSample((t, v) => rec.push(Array.from(v))); S.run(T);
  const v = S.log.vent; if (v.length <= nth) return null; const vb = v[nth];
  return { r: read(rec, Math.round(vb.on), vb.on - v[nth - 1].on), rec, vb, E: S.beatEnds(vb) };
}
const h = (v, lo, hi, sc) => Math.min(4, Math.max(0, lo - v, v - hi) / sc);
const mm = (x) => x * 10;
const F = { // each term: [name, weight, distance]
  normal: (r) => { const L = r.L, m = r.m; return [
    ['qrs', 1, h(m.qrs, 76, 98, 8)], ['pr', 1, h(m.pr, 122, 195, 10)], ['qtc', 1, h(m.qtc, 360, 445, 15)], ['axis', 1.5, h(m.axis, 32, 70, 10)],
    ['PII', 1, h(mm(m.pAmp.II), 1.2, 2.4, 0.4)], ['RI', 1, h(mm(L.I.R), 3.5, 11, 2)], ['RII', 1, h(mm(L.II.R), 6, 16, 3)], ['RaVL', 1, h(mm(L.aVL.R), 0, 10, 2)],
    ['V1', 1, h(mm(L.V1.R), 0.8, 4.5, 1) + h(mm(L.V1.S), 4, 14, 2)], ['SV23', 1.5, h(mm(L.V2.S), 0, 18.5, 2) + h(mm(L.V3.S), 0, 20.8, 1.5)], ['RV3', 1, h(mm(L.V3.R), 3.6, 11.5, 2)], ['RV4', 1, h(mm(L.V4.R) - mm(L.V3.R), 0.3, 99, 2)],
    ['RV5', 1, h(mm(L.V5.R), 7.5, 21, 2)], ['RV6', 1, h(mm(L.V6.R), 6, 19, 2)], ['qV6', 1, h(L.V6.q.dur, 0, 27, 4) + h(-mm(L.V6.q.amp), 0, 1.8, 1)],
    ['qInf', 1.5, h(L.II.q.dur, 0, 27, 4) + h(L.aVF.q.dur, 0, 27, 4)], ['qLat', 1.5, h(L.I.q.dur, 0, 27, 4) + h(L.aVL.q.dur, 0, 27, 4)],
    ['T', 1.5, ['I', 'II', 'V3', 'V4', 'V5', 'V6'].reduce((s, n) => s + h(mm(L[n].T), n === 'V5' ? 1.7 : 1.1, 9, 1), 0) + h(mm(L.aVL.T), 0.05, 4, 1)]]; },
  LAFB: (r) => { const L = r.L, m = r.m, q = (n, d) => h(L[n].q.dur, 0, d, 4); return [
    ['axis', 2, h(m.axis, -80, -52, 10)], ['qrs', 1, h(m.qrs, 0, 116, 8)], ['qaVL', 1, L.aVL.q.dur > 0 ? 0 : 1], ['rS', 1, ['II', 'III', 'aVF'].reduce((s, n) => s + h(mm(L[n].S - L[n].R), 0.5, 99, 2), 0)],
    ['SIII', 1.5, h(mm(L.III.S), 11.2, 24, 2)], ['RaVL', 1, h(mm(L.aVL.R), 5, 13.5, 3)], ['r13', 1, ['V1', 'V2', 'V3'].reduce((s, n) => s + h(mm(L[n].R), 1.3, 99, 1), 0)],
    ['Q', 1.5, q('I', 27) + q('aVL', 26) + q('V4', 27) + q('V5', 28) + q('V6', 28) + q('V2', 16) + q('V3', 16)]]; },
  LPFB: (r) => { const L = r.L, m = r.m; return [
    ['axis', 2, h(m.axis, 100, 150, 8)], ['qrs', 1, h(m.qrs, 78, 116, 8)], ['rS', 1.5, ['I', 'aVL'].reduce((s, n) => s + h(mm(L[n].S - L[n].R), 1, 99, 2), 0)],
    ['qR', 1, ['III', 'aVF'].reduce((s, n) => s + (L[n].q.dur > 0 ? 0 : 1) + h(mm(L[n].R - L[n].S), 1, 99, 2), 0)], ['q', 1.5, h(L.II.q.dur, 0, 27, 4) + h(L.aVF.q.dur, 0, 27, 4)],
    ['RIII', 2, h(mm(L.III.R), 9, 18.8, 2.5)], ['RII', 1.5, h(mm(L.II.R), 0, 19, 5) + h(mm(L.aVF.R), 0, 19, 5)], ['RV5', 1, h(mm(L.V5.R), 4, 25, 2) + h(mm(L.V6.R), 3, 25, 2)]]; },
  LBBB: (r) => { const L = r.L, m = r.m; return [
    ['qrs', 1.5, h(m.qrs, 126, 175, 8)], ['axis', 1.5, h(m.axis, -28, 60, 12)], ['V1', 1.5, L.V1.qs ? 0 : h(mm(L.V1.neg - L.V1.R), 1, 99, 3)],
    ['noq', 1.5, ['I', 'V6'].reduce((s, n) => s + (L[n].q.dur > 0 ? 0.5 + L[n].q.dur / 30 : 0) + h(mm(L[n].R), 3.8, 99, 0.8), 0) + (L.V5.q.dur > 0 ? 0.4 - 6 * L.V5.q.amp : 0)], ['rpt', 1, h(Math.max(L.V5.rpt, L.V6.rpt), 64, 200, 10)]]; },
  RBBB: (r) => { const L = r.L, m = r.m, q = (n) => h(L[n].q.dur, 0, 27, 4) + (L[n].qs ? 1.5 : 0); return [
    ['qrs', 1.5, h(m.qrs, 122, 165, 8)], ['axis', 2, h(m.axis, -26, 85, 12)], ['V1', 1.5, L.V1.rPrime > 0 ? h(mm(L.V1.rPrime - L.V1.rFirst), 0.5, 99, 1.5) : (L.V1.R > L.V1.S && L.V1.rpt > 50 ? 0 : 2)],
    ['wideS', 1, Math.min(h(L.I.sWide, 44, 999, 10), h(L.V6.sWide, 44, 999, 10))], ['q', 1.5, ['II', 'aVF', 'I', 'aVL'].reduce((s, n) => s + q(n), 0)]]; },
};
// infarcts: tools/fullcheck.js's sites and lead groups, plus the scorecard's infarct ranges
const at = (b, f) => b[Math.round(b.length * f)];
const SITES = { pLAD: (b) => b.LAD[0], mLAD: (b) => at(b.LAD, 0.22), dLAD: (b) => at(b.LAD, 0.45), pLCx: (b) => b.LCx[0], dLCx: (b) => at(b.LCx, 0.6), pRCA: (b) => b.RCA[0], PDA: (b) => b.PDA[0], mRCA: (b) => MI.mRCA.f(b), OM1: (b) => (b.OM1 || b.LCx)[0] };
const INF = ['II', 'III', 'aVF'], EXP = {
  pLAD: [['V1', 'V2', 'V3', 'V4', 'I', 'aVL'], INF, ['V1', 'V2', 'V3', 'V4'], INF], mLAD: [['V2', 'V3', 'V4'], ['I', 'aVL', ...INF], ['V2', 'V3', 'V4'], ['I', 'aVL', ...INF]],
  dLAD: [['V3', 'V4'], ['I', 'aVL', ...INF], ['V2', 'V3', 'V4'], ['I', 'aVL', ...INF]], pLCx: [['I', 'aVL', 'V5', 'V6'], ['V1', 'V2', 'V3', ...INF], ['I', 'aVL', 'V6'], ['V1', 'V2', 'V3', ...INF]],
  dLCx: [['V6', 'III', 'aVF'], ['V1', 'V2', 'V3'], ['V6'], ['V1', 'V2', 'V3']], pRCA: [INF, ['I', 'aVL', 'V4', 'V5', 'V6'], INF, ['I', 'aVL', 'V2', 'V3', 'V4', 'V5', 'V6']],
  PDA: [INF, ['I', 'aVL', 'V1', 'V2', 'V3', 'V4'], INF, ['I', 'aVL', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']], mRCA: [INF, ['I', 'aVL', 'V3', 'V4', 'V5', 'V6'], INF, ['I', 'aVL', 'V2', 'V3', 'V4', 'V5', 'V6']], OM1: [[], ['V2', 'V3', 'V4', ...INF], [], ['V1', 'V2', 'V3', ...INF]] };
const NEXT = { II: ['III', 'aVF'], III: ['II', 'aVF'], aVF: ['II', 'III'], I: ['aVL'], aVL: ['I'], V1: ['V2'], V2: ['V1', 'V3'], V3: ['V2', 'V4'], V4: ['V3', 'V5'], V5: ['V4', 'V6'], V6: ['V5'] };
const stTh = (n) => (n === 'V2' || n === 'V3' ? 0.2 : 0.1);
const qSize = (L, n) => { const q = L[n].q; if (L[n].qs) return 2; if (n === 'V2' || n === 'V3') return q.dur / 20; return Math.min(q.dur / 30, -q.amp / 0.1, 2); };   // ≥ 1: pathological
function infarct(site, a, o) {
  const [sc, sb, qc, qb] = EXP[site], out = [], two = (v, n) => Math.min(v(n), Math.max(...NEXT[n].map(v)));   // (a wrong lead counts with a neighbour)
  const st = (n) => a.L[n].stJ / stTh(n);
  let s = 0; for (const n of sc) s += h(st(n), 1.15, 99, 0.5) * (n === 'V1' ? 0.5 : 1); out.push([site + ' ST', 1, s]);
  s = 0; for (const n of sb) s += h(two(st, n), -99, 0.9, 0.5); out.push([site + ' ST+', 1, s]);
  const q = (n) => (n === 'III' || n === 'V1' ? (o.L[n].qs ? 2 : Math.min(o.L[n].q.dur / 30, -o.L[n].q.amp / 0.1)) : qSize(o.L, n));
  s = 0; for (const n of qc) s += h(q(n), 1.05, 99, 0.35) * (n === 'V1' ? 0.5 : 1); out.push([site + ' Q', 1, s]);
  s = 0; for (const n of qb) s += h(two(q, n), -99, 0.95, 0.35); out.push([site + ' Q+', 1, s]);
  const L = o.L, T = (n) => mm(L[n].T);
  if (site === 'mRCA') out.push(['mRCA QIII', 1, h(-mm(L.III.q.amp), 3, 11.7, 3)], ['mRCA TIII', 1, h(T('III'), -4.8, -0.6, 1.5)], ['mRCA RaVL', 1, h(mm(L.aVL.R), 0, 10.5, 2)], ['mRCA T', 1, h(T('I'), -9, 4.9, 1.5) + h(T('aVL'), -9, 4.9, 1.5)],
    ['mRCA recip', 1, h(-mm(a.L.aVL.stJ), 0.7, 99, 1) + h(mm(a.L.III.stJ - a.L.II.stJ), 0.2, 99, 1)], ['mRCA size', 0.5, h(mm(a.L.III.stJ), 0, 8, 2)]);
  if (site === 'mLAD') out.push(['mLAD T', 1, ['V2', 'V3', 'V4'].reduce((x, n) => x + h(T(n), -12, -1.5, 2), 0)], ['mLAD axis', 1, h(o.m.axis, -30, 88, 12)]);
  if (site === 'pLCx') out.push(['pLCx post', 1, h(-mm(Math.min(a.L.V1.stJ, a.L.V2.stJ, a.L.V3.stJ)), 0.6, 99, 1)], ['pLCx RV2', 1, h(L.V2.R / Math.max(0.05, L.V2.S), 1.02, 99, 0.3)]);
  return out;
}
// hypertrophy, kept out of the main search for speed: the trap of rebuild-1 round 16, where every candidate that fixed
// LPFB swung the RVH axis past 180° and the reader called it LVH
const HYP = {
  LVH: [{ lvh: true }, (r) => { const L = r.L, m = r.m, sok = mm(L.V1.S) + Math.max(mm(L.V5.R), mm(L.V6.R)); return [
    ['sok', 2, h(sok, 36, 78, 4)], ['SV23', 1, h(mm(L.V2.S), 0, 35, 4) + h(mm(L.V3.S), 0, 35, 4)], ['qrs', 1, h(m.qrs, 0, 116, 8)], ['axis', 1.5, h(m.axis, -28, 86, 12)],
    ['strain', 1.5, h(mm(L.V5.T), -99, -1.2, 1) + h(mm(L.V6.T), -99, -1.2, 1)], ['q', 1, h(L.II.q.dur, 0, 27, 4) + h(L.aVF.q.dur, 0, 27, 4) + h(L.V5.q.dur, 0, 28, 4)]]; }],
  RVH: [{ rvh: true }, (r) => { const L = r.L, m = r.m, ax = m.axis < -90 ? m.axis + 360 : m.axis; return [
    ['axis', 2, h(ax, 95, 200, 12)], ['V1', 2, h(mm(L.V1.R), 7, 99, 2) === 0 || L.V1.R > L.V1.S ? 0 : 1.5], ['T', 1, h(mm(L.V1.T), -99, -0.2, 1) + h(mm(L.V2.T), -99, -0.2, 1)],
    ['qrs', 1, h(m.qrs, 0, 116, 8)], ['q', 1.5, h(L.III.q.dur, 0, 38, 4) + h(L.aVF.q.dur, 0, 27, 4)]]; }],
};
const BLK = { normal: null, LAFB: (S) => S.setBlock('LAF', 'complete'), LPFB: (S) => S.setBlock('LPF', 'complete'), LBBB: (S) => S.setBlock('LBB', 'complete'), RBBB: (S) => S.setBlock('RBB', 'complete') };
function evaluate(x, { stop = Infinity, infarcts = true, detail = false, hyp = false } = {}) {
  let M; try { M = model(x); } catch (e) { return { loss: 400, blocks: 400, inf: 0, terms: [] }; }
  const terms = [], add = (s, list) => { for (const [n, w, d] of list) if (d > 0 || detail) terms.push([s + ' ' + n, +(w * (Number.isFinite(d) ? d : 4)).toFixed(3)]); };
  const sum = () => terms.reduce((a, t) => a + t[1], 0), reads = {};
  for (const [n, set] of Object.entries(BLK)) { const b = beat(M, set); if (!b) { terms.push([n + ' lost', 40]); continue; } add(n, F[n](b.r)); if (detail) reads[n] = b.r; }
  if (hyp) for (const [n, [ho, fn]] of Object.entries(HYP)) {
    let Mh; try { Mh = model(x, ho); } catch (e) { terms.push([n + ' lost', 40]); continue; }
    const b = beat(Mh, null); if (!b) { terms.push([n + ' lost', 40]); continue; } add(n, fn(b.r)); if (detail) reads[n] = b.r;
  }
  const blocks = sum(); let inf = null;
  if (infarcts && blocks < stop) {
    const br = M.coronary.branches;
    for (const site of Object.keys(EXP)) {
      const mk = (hr) => beat(M, (S) => { S.addOcclusion(SITES[site](br)); S.setIschemiaTime(hr); }, hr === 1 ? 1750 : 2600, hr === 1 ? 1 : 2), a = mk(1), o = mk(720);
      if (!a || !o) { terms.push([site + ' lost', 20]); continue; } add('', infarct(site, a.r, o.r)); if (detail) reads[site] = [a.r, o.r];
    }
    inf = sum() - blocks;
  }
  const loss = inf === null ? blocks + 60 : blocks + inf;
  return { loss: +loss.toFixed(3), blocks: +blocks.toFixed(3), inf: inf === null ? null : +inf.toFixed(3), terms, reads };
}
module.exports = { evaluate, model, beat, read, expand, LH, D, F, HYP, EXP, infarct };
if (require.main === module) { const t = Date.now(), e = evaluate(JSON.parse(process.argv[2] || '{}')); console.log('loss', e.loss, 'blocks', e.blocks, 'infarcts', e.inf, `(${Date.now() - t} ms)`); for (const t2 of e.terms.sort((a, b) => b[1] - a[1])) if (t2[1] > 0) console.log('  ', t2[1], t2[0]); }
