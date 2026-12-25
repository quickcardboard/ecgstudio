// The long search for one better live heart (2026-12): every single-beat check at once (heartscore.js), one heart for
// everything, no block presets. Two phases, both resumable; the state is saved after every round.
//   node tools/research/longsearch.js <state.json> <minutes> [workers]
//   1. sensitivity: each setting moved both ways alone; the ones that change nothing are dropped, the rest get a step size
//   2. CMA-ES (full covariance) from several starts in turn. A heart is rejected early once its partial score is worse than
//      the last round's middle one. Hearts that lose no read, no check and no lead group go to state.wins.
// The heart's position in the chest is not searched (the limb-lead torso field is solved for it), nor are pure lead
// corrections (limbRotation, torsoIIGain): they would move an axis on paper without a better heart.
const { fork } = require('child_process'), fs = require('fs');
const RANGES = {   // [low, high], each within a physiological range
  cvVentLong: [0.45, 0.7], cvVentTrans: [0.2, 0.4], cvVentSheet: [0.25, 0.55], cvPurkinje: [1.4, 3.5], purkCrossSlow: [1, 14], rvCvMul: [0.65, 1.1],
  lafPhi: [1.1, 2.5], lafZ: [0.3, 0.85], lpfPhi: [-2.5, -1.1], lpfZ: [0.12, 0.65], lsfPhi: [-0.8, 1.3], lsfZ: [0.12, 0.65], lsfTieDelay: [1, 8], fascConnectFrac: [0.15, 0.75],
  lbbSplitZ: [0.65, 0.92], lbbSplitPhi: [-0.5, 0.5], lbbSeptalFrac: [0, 0.4], septalTerrHalf: [0.1, 1.1], lpfApexZ: [0, 0.5], lpfTerrLo: [-3, -1.1], lpfTerrHi: [-0.1, 1.3],
  band1Phi: [0, 1.4], band1W: [0, 0.6], band2Phi: [-2.8, -1], band2W: [0, 0.6], purkCrossApexZ: [0, 0.4], apexPurkMul: [0.6, 2], apexPurkZ: [0.1, 0.5],
  rbbSeptalFrac: [0, 0.7], rbbSeptalDelay: [0, 40], pmjAntero: [1, 6], pmjRetro: [8, 40], pmjRetroRV: [8, 60], purkZmaxLV: [0.7, 0.97], purkZmaxRV: [0.7, 0.96], purkLinkR: [2.4, 4.5],
  sigmaRatio: [4, 14], brody: [0, 2.5], brodyFade: [0.1, 0.6], rvSourceGain: [0.6, 1.3], ecgGain: [0.008, 0.017],
  precordialGain: [0.7, 1.5], precordialDipoleW: [0.2, 0.7], precordialDipoleGain: [1.5, 3], leadDistExp: [1, 2], dowerChest: [0, 1], v12Y: [14, 30],
  apdVentEndoExtra: [20, 80], apdVentApexExtra: [-40, 20], electrotonicK: [0.5, 1.5], chestTorsoTGain: [1, 1.9],
  'occlusionInj.LAD': [0.7, 1.3], 'occlusionInj.LCx': [0.8, 2.6], 'occlusionInj.RCA': [0.4, 1.1], occlusionInjRV: [0.4, 1.2], 'occlusionLate.LAD': [0.5, 1.3], 'occlusionLate.LCx': [0.4, 1.3], 'occlusionLate.RCA': [0, 0.4],
  ischBorderMm: [5, 14], 'occlusionBorderMm.LAD': [9, 24], 'occlusionMarginMm.RCA': [0, 5], ischHaloMm: [5, 16], ischHaloLate: [0.2, 0.8], ischApdLate: [0.6, 1.1], ischAmpDrop: [0.35, 0.75], ischCvSlow: [0, 0.5], ischFrontMax: [0.85, 1.1],
  cavityWindow: [0.4, 1.2], scarWindow: [0.4, 1], 'occlusionScarWindow.RCA': [0, 1], 'occlusionScarWindow.LCx': [0.4, 1],
};
if (require.main !== module) module.exports = { RANGES };
else if (process.argv[2] === 'worker') {
  const { score } = require('./heartscore.js');
  process.on('message', ({ id, x, cut, below }) => process.send({ id, r: score(x, { cut: cut ?? Infinity, checkBelow: below ?? Infinity }) }));
} else {
  const { LH } = require('./heartloss.js'), D = LH.DEFAULTS;
  const [, , file, mins, nw = 4] = process.argv, t0 = Date.now(), left = () => +mins * 60000 - (Date.now() - t0);
  const live = (k) => { const b = { band1Phi: 0.7, band1W: 0.3, band2Phi: -1.8, band2W: 0.05 }[k]; if (b !== undefined) return b; const [a, m] = k.split('.'); return m ? D[a][m] : D[k]; };
  const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : { n: 0, minutes: 0, live: Object.fromEntries(Object.keys(RANGES).map((k) => [k, live(k)])), sens: {}, wins: [], runs: [], best: null, log: [] };
  let seed = (Date.now() ^ 0x5bd1e995) | 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gs = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const spent0 = st.minutes, save = () => { st.minutes = +(spent0 + (Date.now() - t0) / 60000).toFixed(1); fs.writeFileSync(file + '.tmp', JSON.stringify(st)); fs.renameSync(file + '.tmp', file); };
  const say = (s) => { const l = `${(spent0 + (Date.now() - t0) / 60000).toFixed(0)} min  ${s}`; st.log.push(l); console.log(l); };
  // ---- workers: a heart that hangs for 4 minutes loses its worker and scores as failed
  const W = []; const spawn = () => { const w = fork(__filename, ['worker'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] }); w.busy = null; return w; };
  for (let i = 0; i < +nw; i++) W.push(spawn());
  const runAll = (jobs) => new Promise((res) => {
    const out = new Array(jobs.length); let next = 0, done = 0;
    const finish = (i, id, r) => { clearTimeout(W[i].timer); out[id] = r; st.n++; if (++done === jobs.length) res(out); else feed(i); };
    const feed = (i) => { if (next >= jobs.length) return; const id = next++, w = W[i];
      w.removeAllListeners('message'); w.removeAllListeners('exit'); w.once('message', (m) => { w.removeAllListeners('exit'); finish(i, m.id, m.r); });
      const lost = (why) => { w.removeAllListeners('message'); w.removeAllListeners('exit'); w.kill('SIGKILL'); W[i] = spawn(); finish(i, id, { loss: 500, err: why, sc: 66, fail: [], partial: [] }); };
      w.once('exit', () => lost('worker died')); w.timer = setTimeout(() => lost('too slow'), 240000); w.send({ id, ...jobs[id] }); };
    for (let i = 0; i < W.length; i++) feed(i);
  });
  // ---- wins: nothing lost against the live heart, and something gained
  const line = (r) => `loss ${r.loss} scorecard ${66 - r.sc}/66 wrong ${r.fail.length} partial ${r.partial.length}`;
  const keep = (x, r) => { if (r.stage !== 4 || r.iErr > 1 || r.fail.length || r.partial.length > 2 || r.sc > 4) return;
    const w = { x, loss: r.loss, sc: 66 - r.sc, miss: r.scMiss.map((m) => m[0] + ' = ' + JSON.stringify(m[1])), partial: r.partial, iErr: r.iErr, axErr: r.axErr, axes: r.axes, graded: r.graded, inf: r.inf, n: st.n };
    st.wins.push(w); st.wins.sort((a, b) => b.sc - a.sc || a.loss - b.loss); st.wins.length = Math.min(st.wins.length, 40);
    if (st.wins[0] === w) say(`*** nothing lost: scorecard ${w.sc}/66 loss ${w.loss} iErr ${w.iErr} axErr ${w.axErr} ${JSON.stringify(w.axes)}`); };
  const bestWin = () => (st.wins.length ? Math.min(...st.wins.map((w) => w.loss)) : st.base.loss);
  const enc = (k, v) => (v - RANGES[k][0]) / (RANGES[k][1] - RANGES[k][0]), mir = (u) => { u = Math.abs(u) % 2; return u > 1 ? 2 - u : u; };
  const dec = (k, u) => +(RANGES[k][0] + mir(u) * (RANGES[k][1] - RANGES[k][0])).toPrecision(5);
  // ---- symmetric eigen-decomposition (Jacobi)
  const eig = (A0) => { const n = A0.length, A = A0.map((r) => r.slice()), V = A.map((_, i) => A.map((__, j) => +(i === j)));
    for (let s = 0; s < 60; s++) { let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p][q] ** 2; if (off < 1e-18) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { if (Math.abs(A[p][q]) < 1e-15) continue; const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), z = t * c;
        for (let k = 0; k < n; k++) { const a = A[k][p], b = A[k][q]; A[k][p] = c * a - z * b; A[k][q] = z * a + c * b; } for (let k = 0; k < n; k++) { const a = A[p][k], b = A[q][k]; A[p][k] = c * a - z * b; A[q][k] = z * a + c * b; }
        for (let k = 0; k < n; k++) { const a = V[k][p], b = V[k][q]; V[k][p] = c * a - z * b; V[k][q] = z * a + c * b; } } }
    return { d: A.map((r, i) => Math.sqrt(Math.max(1e-12, r[i]))), V }; };
  (async () => {
    if (!st.base) { const [r] = await runAll([{ x: {} }]); st.base = { loss: r.loss, sc: r.sc, graded: r.graded, inf: r.inf }; say(`the live heart: ${line(r)}`); save(); }
    // ---- phase 1
    const todo = Object.keys(RANGES).flatMap((k) => [-1, 1].map((s) => ({ k, s, u: enc(k, st.live[k]) + s * 0.12 }))).filter((q) => q.u >= -0.02 && q.u <= 1.02 && !(st.sens[q.k] || {})[q.s]);
    for (let i = 0; i < todo.length && left() > 0; i += 16) { const q = todo.slice(i, i + 16), r = await runAll(q.map((j) => ({ x: { [j.k]: dec(j.k, Math.min(1, Math.max(0, j.u))) }, below: st.base.loss })));
      q.forEach((j, a) => { const e = r[a]; (st.sens[j.k] = st.sens[j.k] || {})[j.s] = { v: dec(j.k, Math.min(1, Math.max(0, j.u))), loss: e.loss, sc: e.sc, fail: e.fail, partial: e.partial, graded: e.graded, inf: e.inf, miss: (e.scMiss || []).map((m) => m[0]), terms: e.terms, err: e.err }; keep({ [j.k]: dec(j.k, Math.min(1, Math.max(0, j.u))) }, e); }); save(); say(`sensitivity ${Math.min(i + 16, todo.length)}/${todo.length}`); }
    const dl = (k) => Object.values(st.sens[k] || {}).map((e) => Math.abs(e.loss - st.base.loss)), KEYS = Object.keys(RANGES).filter((k) => dl(k).some((d) => d > 0.05)), N = KEYS.length;
    if (!N || left() <= 0) return end();
    const step = KEYS.map((k) => 0.12 * Math.min(1.3, Math.max(0.25, 4 / Math.max(1, ...dl(k)))));   // (a step that moves the loss by about 4 alone)
    if (!st.keys) { st.keys = KEYS; say(`${N} settings matter; no effect: ${Object.keys(RANGES).filter((k) => !KEYS.includes(k)).join(', ') || 'none'}`); }
    // ---- phase 2
    const lam = 4 + Math.floor(3 * Math.log(N)) + 8, mu = lam >> 1, w0 = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sw = w0.reduce((a, b) => a + b), w = w0.map((v) => v / sw), mue = 1 / w.reduce((a, v) => a + v * v, 0);
    const cs = (mue + 2) / (N + mue + 5), ds = 1 + 2 * Math.max(0, Math.sqrt((mue - 1) / (N + 1)) - 1) + cs, cc = (4 + mue / N) / (N + 4 + 2 * mue / N), c1 = 2 / ((N + 1.3) ** 2 + mue), cm = Math.min(1 - c1, 2 * (mue - 2 + 1 / mue) / ((N + 2) ** 2 + mue)), chi = Math.sqrt(N) * (1 - 1 / (4 * N) + 1 / (21 * N * N));
    // the starts, in turn: the live heart, small and large steps; the best heart that loses nothing; the best of any run;
    // part of the way to the discarded heart that closes all four block misses (its settings: tools/research/heartB.json)
    const B = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'heartB.json')));
    const from = (x) => KEYS.map((k) => enc(k, x[k] ?? st.live[k])), mix = (f) => Object.fromEntries(KEYS.map((k) => [k, st.live[k] + f * ((B[k] ?? st.live[k]) - st.live[k])]));
    const START = [() => ['live', from({}), 0.5], () => ['toward B 0.4', from(mix(0.4)), 0.6], () => ['live + split 0.2', from({ lbbSplitPhi: 0.2 }), 0.5], () => ['best that loses nothing', from((st.wins[0] || { x: {} }).x), 0.35], () => ['toward B 0.75', from(mix(0.75)), 0.6], () => ['best of any', from((st.best || { x: {} }).x), 0.4], () => ['live, wide', from({}), 1.1]];
    while (left() > 90000) {
      if (!st.cma) { const [name, m, sg] = START[st.runs.length % START.length](); st.cma = { name, m, sg, C: KEYS.map((_, i) => KEYS.map((__, j) => +(i === j))), ps: new Array(N).fill(0), pc: new Array(N).fill(0), g: 0, best: Infinity, since: 0, cut: st.base.loss + 25 }; say(`run ${st.runs.length + 1} from: ${name}`); }
      const c = st.cma, { d, V } = eig(c.C);
      const Z = Array.from({ length: lam }, () => Array.from({ length: N }, gs)), Y = Z.map((z) => V.map((row) => row.reduce((a, v, j) => a + v * d[j] * z[j], 0)));
      const U = Y.map((y) => y.map((v, i) => c.m[i] + c.sg * step[i] * v)), X = U.map((u) => Object.fromEntries(KEYS.map((k, i) => [k, dec(k, u[i])])));
      const r = await runAll(X.map((x) => ({ x, cut: c.cut, below: bestWin() }))), ord = r.map((_, i) => i).sort((a, b) => r[a].loss - r[b].loss), b = r[ord[0]];
      X.forEach((x, i) => keep(x, r[i]));
      if (b.loss < c.best - 0.05) { c.best = b.loss; c.bestX = X[ord[0]]; c.bestR = line(b); c.since = 0; } else c.since++;
      if (!st.best || b.loss < st.best.loss) st.best = { loss: b.loss, x: X[ord[0]], sc: 66 - b.sc, fail: b.fail, partial: b.partial, graded: b.graded, inf: b.inf, miss: (b.scMiss || []).map((m) => m[0] + ' = ' + JSON.stringify(m[1])), run: st.runs.length + 1 };
      const yw = KEYS.map((_, i) => w.reduce((a, v, k) => a + v * Y[ord[k]][i], 0)), zw = KEYS.map((_, i) => w.reduce((a, v, k) => a + v * Z[ord[k]][i], 0));
      c.m = c.m.map((v, i) => v + c.sg * step[i] * yw[i]); const Vz = V.map((row) => row.reduce((a, v, j) => a + v * zw[j], 0));
      c.ps = c.ps.map((v, i) => (1 - cs) * v + Math.sqrt(cs * (2 - cs) * mue) * Vz[i]); const pl = Math.sqrt(c.ps.reduce((a, v) => a + v * v, 0)), hs = pl / Math.sqrt(1 - (1 - cs) ** (2 * (c.g + 1))) < (1.4 + 2 / (N + 1)) * chi ? 1 : 0;
      c.pc = c.pc.map((v, i) => (1 - cc) * v + hs * Math.sqrt(cc * (2 - cc) * mue) * yw[i]);
      for (let i = 0; i < N; i++) for (let j = 0; j <= i; j++) { let u = 0; for (let k = 0; k < mu; k++) u += w[k] * Y[ord[k]][i] * Y[ord[k]][j]; c.C[i][j] = c.C[j][i] = (1 - c1 - cm + (1 - hs) * c1 * cc * (2 - cc)) * c.C[i][j] + c1 * c.pc[i] * c.pc[j] + cm * u; }
      c.sg = Math.min(2.5, c.sg * Math.exp((cs / ds) * (pl / chi - 1))); c.g++;
      const mid = r[ord[mu]].loss; c.cut = Math.max(st.base.loss, Math.min(mid, c.cut * 1.1 + 3));
      say(`run ${st.runs.length + 1} round ${c.g}: ${line(b)} | middle ${mid} | step ${c.sg.toFixed(2)} | run best ${c.best} | hearts ${st.n}`);
      if (c.since >= 22 || c.g >= 90 || c.sg < 0.03) { st.runs.push({ name: c.name, rounds: c.g, best: c.best, line: c.bestR, x: c.bestX }); say(`run ${st.runs.length} over: ${c.bestR}`); st.cma = null; }
      save();
    }
    end();
  })();
  const end = () => { save(); say(`stopped after ${st.minutes} min in all, ${st.n} hearts, ${st.wins.length} that lose nothing (best ${st.wins[0] ? st.wins[0].sc + '/66' : '-'})`); save(); for (const w of W) { w.removeAllListeners('exit'); w.kill(); } process.exit(0); };
}
