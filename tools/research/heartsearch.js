// Search for one better heart for everything (tools/research/heartloss.js): CMA-ES over the settings in RANGES, each within
// a physiological range, evaluated in parallel processes. Every improvement is appended to <out>.jsonl.
//   node tools/research/heartsearch.js <out> <workers> <minutes> <sigma> <seed> [start.json] [gate]
// gate: the infarcts are only computed when the beats and blocks score under it (else a fixed 20 is added)
const { fork } = require('child_process'), fs = require('fs');
const RANGES = {   // [low, high, live]
  cvVentLong: [0.45, 0.7, 0.6], cvVentTrans: [0.2, 0.4, 0.26], cvVentSheet: [0.2, 0.5, 0.4], cvPurkinje: [1.4, 3.5, 2.1], purkCrossSlow: [1, 14, 6],
  lafPhi: [1.1, 2.5, 1.8], lafZ: [0.3, 0.85, 0.7], lpfPhi: [-2.5, -1.1, -1.8], lpfZ: [0.12, 0.65, 0.25], lsfPhi: [-0.8, 1.3, 0.3], lsfZ: [0.12, 0.65, 0.35], lsfTieDelay: [1, 6, 3],
  fascConnectFrac: [0.15, 0.75, 0.35], septalTerrHalf: [0.1, 1.1, 0.45], lpfApexZ: [0, 0.5, 0.35], lpfTerrLo: [-3, -1.1, -1.54], lpfTerrHi: [-0.1, 1.3, 0.56],
  band1Phi: [0, 1.4, 0.7], band1W: [0, 0.6, 0.3], band2Phi: [-2.8, -1, -1.8], band2W: [0, 0.6, 0.05], rbbSeptalFrac: [0, 0.7, 0.3], rbbSeptalDelay: [0, 40, 25],
  pmjAntero: [1, 6, 2], pmjRetro: [8, 40, 20], pmjRetroRV: [8, 60, 35], purkZmaxLV: [0.65, 0.97, 0.94], purkZmaxRV: [0.55, 0.96, 0.93], purkLinkR: [2.4, 4.5, 3.2], rvCvMul: [0.65, 1.1, 0.8],
  brody: [0, 2.5, 1], rvSourceGain: [0.6, 1.2, 1], ecgGain: [0.007, 0.018, 0.0123], precordialGain: [0.6, 1.8, 1], precordialDipoleW: [0.2, 0.75, 0.4], precordialDipoleGain: [1.4, 3, 2.2], dowerChest: [0, 1, 0.8],
  apdVentEndoExtra: [20, 80, 40], apdVentApexExtra: [-40, 20, -15], electrotonicK: [0.5, 1.5, 1], 'occlusionInj.LCx': [0.8, 2.4, 2], 'occlusionInj.RCA': [0.4, 1.1, 0.65], 'occlusionLate.RCA': [0, 0.4, 0.1],
};
// KEYS=a,b,c: search only these settings (the sweep showed most of the rest are dead or break a read)
const K = process.env.KEYS ? process.env.KEYS.split(',') : Object.keys(RANGES), N = K.length;
const enc = (p) => K.map((k) => { const [a, b, l] = RANGES[k]; return ((p[k] ?? l) - a) / (b - a); });
const mir = (u) => { u = Math.abs(u) % 2; return u > 1 ? 2 - u : u; };   // (reflected at the ranges' ends)
const dec = (u) => Object.fromEntries(K.map((k, i) => { const [a, b] = RANGES[k]; return [k, +(a + mir(u[i]) * (b - a)).toPrecision(5)]; }));
if (process.send && process.argv[2] === 'worker') {
  const { evaluate } = require('./heartloss.js');
  const HYP = !!process.env.HYP;   // (HYP=1: LVH and RVH in the score too, for the polish runs)
  // REAL=1: the real measures instead (tools/research/realloss.js) — the blind reader, the lead groups and the axes.
  // The graded score alone is a proxy, and a long search finds its holes: a 40-setting run reached a quarter of the
  // live model's graded loss while the reader fell from 55/57 to 47 (2026-12-25).
  const REAL = process.env.REAL ? require('./realloss.js').real : null;
  process.on('message', ({ id, x, gate }) => {
    if (REAL) { const r = REAL(x); return process.send({ id, loss: r.loss, blocks: r.graded, inf: r.reads, fail: r.fail, err: r.err }); }
    const e = evaluate(x, { stop: gate, hyp: HYP }); process.send({ id, loss: e.inf === null ? e.blocks + 20 : e.loss, blocks: e.blocks, inf: e.inf }); });
} else if (require.main === module) {
  const [, , out, nw, mins, sig0, seed, start, gate0] = process.argv, t0 = Date.now(), gate = +(gate0 || 22);
  let s = +seed || 1; const rnd = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gs = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const W = Array.from({ length: +nw }, () => fork(__filename, ['worker']));
  const runAll = (xs) => new Promise((res) => { const r = new Array(xs.length); let next = 0, done = 0; const feed = (w) => { if (next < xs.length) { const id = next++; w.send({ id, x: xs[id], gate }); } };
    for (const w of W) { w.removeAllListeners('message'); w.on('message', (m) => { r[m.id] = m; if (++done === xs.length) res(r); else feed(w); }); feed(w); } });
  (async () => {
    const lam = 4 + Math.floor(3 * Math.log(N)) + 1, mu = lam >> 1, w0 = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sw = w0.reduce((a, b) => a + b), w = w0.map((v) => v / sw), mue = 1 / w.reduce((a, b) => a + b * b, 0);
    const cs = (mue + 2) / (N + mue + 5), ds = 1 + 2 * Math.max(0, Math.sqrt((mue - 1) / (N + 1)) - 1) + cs, cc = (4 + mue / N) / (N + 4 + 2 * mue / N), c1s = (N + 2) / 3, c1 = Math.min(0.5, c1s * 2 / ((N + 1.3) ** 2 + mue)), cmu = Math.min(1 - c1, c1s * 2 * (mue - 2 + 1 / mue) / ((N + 2) ** 2 + mue)), chi = Math.sqrt(N) * (1 - 1 / (4 * N) + 1 / (21 * N * N));   // (separable CMA-ES: a diagonal covariance learns faster at ~40 settings)
    // start: a settings file, or a search's .jsonl (its best line), or '-' for the live model
    const st0 = start && start !== '-' ? (() => { const t = fs.readFileSync(start, 'utf8').trim(); if (!t.startsWith('{')) return {};
      const ls = t.split('\n').map((l) => JSON.parse(l)); return ls[0].x !== undefined ? ls.reduce((a, b2) => (b2.loss < a.loss ? b2 : a)).x : ls[0]; })() : {};
    let m = enc(st0), sg = +sig0, C = new Array(N).fill(1), ps = new Array(N).fill(0), pc = new Array(N).fill(0), best = Infinity, n = 0;
    for (let g = 0; Date.now() - t0 < +mins * 60000; g++) {
      const Z = Array.from({ length: lam }, () => Array.from({ length: N }, gs)), Y = Z.map((z) => z.map((v, i) => v * Math.sqrt(C[i]))), X = Y.map((y) => y.map((v, i) => m[i] + sg * v));
      const r = await runAll(X.map(dec)); n += lam; const ord = r.map((e, i) => i).sort((a, b) => r[a].loss - r[b].loss), b = r[ord[0]];
      if (b.loss < best) { best = b.loss; fs.appendFileSync(out + '.jsonl', JSON.stringify({ g, n, min: +((Date.now() - t0) / 60000).toFixed(1), loss: b.loss, blocks: b.blocks, inf: b.inf, fail: b.fail, x: dec(X[ord[0]]) }) + '\n'); }
      const yw = new Array(N).fill(0); for (let k = 0; k < mu; k++) for (let i = 0; i < N; i++) yw[i] += w[k] * Y[ord[k]][i];
      for (let i = 0; i < N; i++) { m[i] += sg * yw[i]; ps[i] = (1 - cs) * ps[i] + Math.sqrt(cs * (2 - cs) * mue) * yw[i] / Math.sqrt(C[i]); }
      const pl = Math.sqrt(ps.reduce((a, v) => a + v * v, 0)), hs = pl / Math.sqrt(1 - (1 - cs) ** (2 * (g + 1))) < (1.4 + 2 / (N + 1)) * chi ? 1 : 0;
      for (let i = 0; i < N; i++) { pc[i] = (1 - cc) * pc[i] + hs * Math.sqrt(cc * (2 - cc) * mue) * yw[i]; let u = 0; for (let k = 0; k < mu; k++) u += w[k] * Y[ord[k]][i] ** 2; C[i] = Math.max(1e-6, (1 - c1 - cmu) * C[i] + c1 * pc[i] ** 2 + cmu * u); }
      sg = Math.min(0.5, sg * Math.exp((cs / ds) * (pl / chi - 1)));
      fs.appendFileSync(out + '.log', `g${g} n${n} ${((Date.now() - t0) / 60000).toFixed(1)}min best ${best} gen ${b.loss} (${b.blocks}+${b.inf}) med ${r[ord[lam >> 1]].loss} sigma ${sg.toFixed(3)}\n`);
    }
    for (const q of W) q.kill();
  })();
}
module.exports = { RANGES, dec, enc };
