// The long search for one better live heart, by prediction (2026-12): a wide CMA-ES on the total score (longsearch.js) stalled,
// because the score jumps wherever a read flips and most neighbours of the live heart flip one (old left main, acute marginal).
// Here the tracing of every beat is learnt as a function of the settings around one heart;
// the reader, the scorecard and the graded distances are then applied to PREDICTED tracings, thousands of hearts a minute,
// and only the best predictions are simulated. The prediction is corrected by every heart simulated.
//   node tools/research/modelsearch.js <state.json> <minutes> [workers]     resumable; hearts that lose nothing: state.wins
// The score a heart is compared by is part its own, part its mean over small random errors in the tracing (JIT draws): a read or
// check that passes by a hair counts as partly lost, so the search moves away from the edges.
const { fork } = require('child_process'), fs = require('fs'), path = require('path');
const { RANGES } = require('./longsearch.js'), { score, W, BASE } = require('./heartscore.js'), { LH, F, HYP, EXP, infarct } = require('./heartloss.js');
const rd = require('../reader.js'), { SC } = require('../scorecard.js'), LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const NAMES = ['normal', 'LAFB', 'LPFB', 'LBBB', 'RBBB', 'LVH', 'RVH', 'WPW', 'pericarditis', 'Brugada'].concat(Object.keys(rd.MI).flatMap((s) => [s + ' 1 h', s + ' 30 d']));
// ---- a heart's 30 beats as one vector: for each, the times and P/PR values the reader found, and the tracing itself (8 leads,
// every 2 ms through the QRS, every 10 ms after it); and back: the reader's own measuring (leads()) on that tracing. The tracing
// changes smoothly with a setting; the reader's measurements of it (which peak is the R, where a Q ends) jump.
const NT = 105 + 37, tAt = (i) => (i < 105 ? 2 * i : 210 + 10 * (i - 105)), W8 = [0, 1, 6, 7, 8, 9, 10, 11], NM = 9, PER = NM + 8 * NT, SIZE = PER * NAMES.length;   // (0–208, 210–570 ms from 10 ms before activation)
const pack = (beats) => { const v = new Float32Array(SIZE); let i = 0; for (const n of NAMES) { const b = beats[n], m = b.m, d = m.on - b.t0; v[i++] = d; v[i++] = d + m.qrs; v[i++] = b.tend - b.t0; v[i++] = m.pr ?? 0; v[i++] = m.pAmp.II; v[i++] = m.prSeg.II; v[i++] = m.prSeg.aVR; v[i++] = (m.prDeep && m.prDeep.II) || 0; v[i++] = (m.prDeep && m.prDeep.aVR) || 0;
  for (const k of W8) for (let t = 0; t < NT; t++) v[i++] = b.wave[tAt(t)][k]; } return v; };
const buf = new Float64Array(600 * 12), X = (t, k) => buf[(t < 0 ? 0 : t > 569 ? 569 : t) * 12 + k];
function unpack(v, tpl, jit) { // tpl: the measured beats of the centre, for what is not predicted; jit: one draw of measurement errors
  const out = {}; let i = 0, q = 0;
  for (const n of NAMES) { const b = tpl[n], e = (s) => (jit ? s * jit[q++] : 0), on = Math.round(v[i] + e(0.6)), off = Math.round(v[i + 1] + e(1.2)), tend = Math.round(v[i + 2] + e(2)), m = { ...b.m, on, qrs: off - on, qt: tend - on, pr: b.m.pr === null ? null : Math.round(v[i + 3]), pAmp: { ...b.m.pAmp, II: v[i + 4] }, prSeg: { ...b.m.prSeg, II: v[i + 5], aVR: v[i + 6] }, prDeep: { ...b.m.prDeep, II: v[i + 7], aVR: v[i + 8] } }; i += NM;
    m.qtc = Math.round(m.qt * (b.m.qtc / b.m.qt));
    for (let c = 0; c < 8; c++) { const k = W8[c], g = 1 + e(0.015), a1 = e(0.012), a2 = e(0.012), st = e(0.008);   // (errors: size, two slow bumps in the QRS, ST level)
      const amp = (t) => { const w = v[i + t] * g; return jit ? w + (tAt(t) < 130 ? a1 * SN[t] + a2 * SN2[t] : 0) + st * (tAt(t) > 60 ? 1 : 0) * (tAt(t) > 110 ? 1 : 0.02 * (tAt(t) - 60)) : w; };
      let p = amp(0); for (let t = 0; t + 1 < NT; t++) { const p1 = amp(t + 1), a = tAt(t), d = t < 104 ? 2 : t === 104 ? 2 : 10; for (let u = 0; u < d; u++) buf[(a + u) * 12 + k] = p + (p1 - p) * u / d; p = p1; } i += NT; }
    for (let t = 0; t < 570; t++) { const o = t * 12, I = buf[o], II = buf[o + 1]; buf[o + 2] = II - I; buf[o + 3] = -(I + II) / 2; buf[o + 4] = I - II / 2; buf[o + 5] = II - I / 2; }
    const L = rd.leads(X, on, off, tend); m.axis = Math.round(Math.atan2((2 / Math.sqrt(3)) * L.aVF.net, L.I.net) * 180 / Math.PI);
    const big = LEADS.reduce((a, l) => (L[l].R > L[a].R ? l : a), 'I'), kb = LEADS.indexOf(big); let up = 0; while (up < 120 && X(on + up, kb) < 0.5 * L[big].R) up++; m.upstroke = up; m.upLead = big;
    out[n] = { m, L, simQRS: b.simQRS, interpret() { return rd.diagnose(m, L); } }; }
  return out;
}
const SN = Array.from({ length: NT }, (_, t) => Math.sin(Math.PI * tAt(t) / 130)), SN2 = Array.from({ length: NT }, (_, t) => Math.sin(2 * Math.PI * tAt(t) / 130));
// ---- the score of a set of measurements: the same sums as heartscore.js (without the atria and the lead groups)
const STUB = { make: () => ({}) };
function judge(beats, why) {
  let sc = 0, fail = 0, partial = 0, g = 0, inf = 0; const miss = [], bad = [];
  for (const n of NAMES) if (SC[n]) for (const [label, val, test] of SC[n].checks) { let ok = false; try { ok = !!test(val(beats[n]), beats[n]); } catch (e) { ok = false; } if (!ok) { sc++; if (why) miss.push(n + ' ' + label); } }
  for (const r of rd.run(LH, null, {}, NAMES, { ...STUB, beats })) if (r.grade !== 'pass') { if (r.grade === 'fail') fail++; else partial++; if (why) bad.push(r.grade + ' ' + r.scen); }
  const add = (list) => { let s = 0; for (const [, w, d] of list) s += w * (Number.isFinite(d) ? d : 4); return s; };
  for (const n of ['normal', 'LAFB', 'LPFB', 'LBBB', 'RBBB']) g += add(F[n](beats[n])); for (const n of ['LVH', 'RVH']) g += add(HYP[n][1](beats[n]));
  for (const s of Object.keys(EXP)) inf += add(infarct(s, beats[s + ' 1 h'], beats[s + ' 30 d']));
  return { loss: W.sc * sc + W.fail * fail + W.partial * partial + W.graded * g + W.inf * inf, sc, fail, partial, miss, bad };
}
const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r) => () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const JIT = 6, DRAWS = (() => { const g = gauss(rng(12345)); return Array.from({ length: JIT }, () => Float64Array.from({ length: NAMES.length * 40 }, () => Math.max(-2, Math.min(2, g())))); })();
const robust = (v, tpl, k = JIT) => { let s = 0; for (let j = 1; j < k; j++) s += judge(unpack(v, tpl, DRAWS[j])).loss; return 0.4 * judge(unpack(v, tpl)).loss + 0.6 * s / (k - 1); };   // (0.4 as measured, 0.6 with errors)
// ---- settings: u in 0..1 across RANGES
const KEYS = Object.keys(RANGES).filter((k) => !process.env.ONLY || process.env.ONLY.split(',').includes(k)), N = KEYS.length, clip = (u) => Math.min(1, Math.max(0, u));
const enc = (k, v) => (v - RANGES[k][0]) / (RANGES[k][1] - RANGES[k][0]), dec = (k, u) => +(RANGES[k][0] + clip(u) * (RANGES[k][1] - RANGES[k][0])).toPrecision(5);
const settings = (u) => Object.fromEntries(KEYS.map((k, i) => [k, dec(k, u[i])]));
// The wiring settings act in jumps (the fascicles' sites and territories snap to the Purkinje mesh: 1% of lafZ's range moves the
// ECG as much as 12%): each is a choice between a few values, all simulated. The rest (speeds, gains, delays) are smooth.
const STEPPED = new Set(['lafPhi', 'lafZ', 'lpfPhi', 'lpfZ', 'lsfPhi', 'lsfZ', 'fascConnectFrac', 'lbbSplitZ', 'lbbSplitPhi', 'lbbSeptalFrac', 'septalTerrHalf', 'lpfApexZ', 'lpfTerrLo', 'lpfTerrHi', 'band1Phi', 'band1W', 'band2Phi', 'band2W', 'purkCrossApexZ', 'apexPurkZ', 'rbbSeptalFrac', 'purkZmaxLV', 'purkZmaxRV', 'purkLinkR']);
const SM = KEYS.map((k, a) => a).filter((a) => !STEPPED.has(KEYS[a])), ST = KEYS.map((k, a) => a).filter((a) => STEPPED.has(KEYS[a]));
// ---- prediction. M: f0 the centre's vector; u its settings; smooth a: J[a]·z + H[a]·z² (z in steps); stepped a: lev[a] values, D[a][c] their change
const addS = (o, M, a, x, sgn = 1) => { if (!x) return; const J = M.J[a], H = M.H[a], x1 = sgn * x, x2 = sgn * Math.min(2.5, Math.abs(x)) ** 2; for (let i = 0; i < SIZE; i++) o[i] += J[i] * x1 + H[i] * x2; };
const addC = (o, M, a, c, sgn = 1) => { if (c < 0) return; const d = M.D[a][c]; for (let i = 0; i < SIZE; i++) o[i] += sgn * d[i]; };
function predict(M, q) { const o = Float32Array.from(M.f0); for (const a of SM) addS(o, M, a, q.z[a]); for (const a of ST) addC(o, M, a, q.c[a]); return o; }   // q: { z: smooth steps, c: stepped choices (−1 = as the centre) }
const uOf = (M, q) => M.u.map((u, a) => clip(STEPPED.has(KEYS[a]) ? (q.c[a] < 0 ? u : M.lev[a][q.c[a]]) : u + q.z[a] * M.step[a]));
function optimise(M, tpl, rad, most, seed, ms) { // rad: how far the smooth settings go together (steps); most: how many wiring settings change
  const rnd = rng(seed), g = gauss(rnd), t0 = Date.now(), ns = SM.length; let n = 0;
  const F2 = (v) => { n++; return robust(v, tpl, 4); };
  let q = { z: new Array(N).fill(0), c: new Array(N).fill(-1) }, base = Float32Array.from(M.f0), f = F2(base), best = { f, q: { z: q.z.slice(), c: q.c.slice() } }; const used = () => q.c.filter((c) => c >= 0).length;
  const mark = () => { if (f < best.f) best = { f, q: { z: q.z.slice(), c: q.c.slice() } }; };
  const lam = 14, mu = 7, w0 = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sw = w0.reduce((a, b) => a + b), w = w0.map((v) => v / sw), mue = 1 / w.reduce((a, v) => a + v * v, 0), cs = (mue + 2) / (ns + mue + 5), chi = Math.sqrt(ns) * (1 - 1 / (4 * ns));
  let sg = 0.3 * rad / Math.sqrt(ns), C = SM.map(() => 1), ps = SM.map(() => 0); const cm = 0.05;
  const bound = (z) => { const y = z.map((v, i) => { const a = SM[i]; return Math.min((1 - M.u[a]) / M.step[a], Math.max(-M.u[a] / M.step[a], Math.max(-2.5, Math.min(2.5, v)))); }), len = Math.hypot(...y); return len > rad ? y.map((v) => v * rad / len) : y; };
  while (Date.now() - t0 < ms) {
    // the wiring, one setting at a time: every value of it, and swaps when the allowance is used up
    const T = f * 0.012 * Math.max(0, 1 - (Date.now() - t0) / (0.7 * ms));   // (a little annealing early on)
    if (most > 0) for (const a of ST.slice().sort(() => rnd() - 0.5).slice(0, 12)) { if (Date.now() - t0 > ms) break; const was = q.c[a]; let drop = -1;
      if (was < 0 && used() >= most) { const on = ST.filter((x) => q.c[x] >= 0); drop = on[Math.floor(rnd() * on.length)]; }
      const v0 = Float32Array.from(base); addC(v0, M, a, was, -1); if (drop >= 0) addC(v0, M, drop, q.c[drop], -1);
      let bf = Infinity, bc = -1, bv = null; for (let c = -1; c < M.D[a].length; c++) { if (c === was) continue; const v = Float32Array.from(v0); addC(v, M, a, c); const e = F2(v); if (e < bf) { bf = e; bc = c; bv = v; } }
      if (bf < f || (T > 0 && rnd() < Math.exp((f - bf) / T))) { q.c[a] = bc; if (drop >= 0) q.c[drop] = -1; base = bv; f = bf; mark(); } }
    // the smooth settings together: a few CMA-ES rounds (diagonal)
    let wire = Float32Array.from(M.f0); for (const a of ST) addC(wire, M, a, q.c[a]); let m = SM.map((a) => q.z[a]);
    for (let r = 0; r < 14 && Date.now() - t0 < ms; r++) { const X = Array.from({ length: lam }, () => bound(m.map((v, i) => v + sg * Math.sqrt(C[i]) * g()))), V = X.map((x) => { const v = Float32Array.from(wire); x.forEach((z, i) => addS(v, M, SM[i], z)); return v; }), e = V.map(F2), ord = e.map((_, i) => i).sort((a, b) => e[a] - e[b]);
      if (e[ord[0]] < f) { f = e[ord[0]]; base = V[ord[0]]; X[ord[0]].forEach((z, i) => { q.z[SM[i]] = z; }); mark(); }
      const m1 = m.map((_, i) => w.reduce((s, v, k) => s + v * X[ord[k]][i], 0)), y = m1.map((v, i) => (v - m[i]) / sg); ps = ps.map((v, i) => (1 - cs) * v + Math.sqrt(cs * (2 - cs) * mue) * y[i] / Math.sqrt(C[i]));
      C = C.map((c, i) => { let s = 0; for (let k = 0; k < mu; k++) s += w[k] * ((X[ord[k]][i] - m[i]) / sg) ** 2; return Math.max(1e-3, (1 - cm) * c + cm * s); }); m = m1; sg = Math.max(0.01, Math.min(rad, sg * Math.exp((cs / (1 + cs)) * (Math.hypot(...ps) / chi - 1)))); }
    // (coordinates are re-summed now and then: single precision)
    base = predict(M, q);
  }
  const v = predict(M, best.q), jj = judge(unpack(v, tpl), true); return { q: best.q, f: +robust(v, tpl).toFixed(2), plain: +jj.loss.toFixed(2), sc: jj.sc, miss: jj.miss, bad: jj.bad, n, rad, most };
}
module.exports = { NAMES, pack, unpack, judge, robust, predict, optimise, settings, enc, dec, uOf, KEYS };
// ---------------------------------------------------------------- workers
if (process.argv[2] === 'mworker') {
  let M = null, tpl = null; const lean = (b) => Object.fromEntries(NAMES.map((n) => [n, { m: b[n].m, L: b[n].L, simQRS: b[n].simQRS, wave: b[n].wave, t0: b[n].t0, tend: b[n].tend }]));
  process.on('message', (q) => {
    if (q.type === 'model') { M = q.M; tpl = q.tpl; return; }
    if (q.type === 'opt') { let r; try { r = optimise(M, tpl, q.rad, q.most, q.seed, q.ms); } catch (e) { r = { err: String(e.stack).slice(0, 300) }; } return process.send({ id: q.id, r }); }
    const r = score(q.x, { detail: true, checkBelow: q.below ?? -1 }); let b = null; if (r.beats && NAMES.every((n) => r.beats[n] && r.beats[n].L)) b = lean(r.beats); delete r.beats; process.send({ id: q.id, r, b });
  });
} else if (require.main === module) {
  const [, , file, mins, nw = 4] = process.argv, t0 = Date.now(), left = () => +mins * 60000 - (Date.now() - t0);
  const old = JSON.parse(fs.readFileSync(path.join(__dirname, 'longsearch-state.json'))), B = JSON.parse(fs.readFileSync(path.join(__dirname, 'heartB.json'))), CC = JSON.parse(fs.readFileSync(path.join(__dirname, 'heartG.json')));   // G: the 10 hours' result (66/66, every scenario read; on the way: heartC.json, heartD.json, heartF.json)
  const st = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : { minutes: 0, n: 0, wins: [], runs: [], cur: null, best: null, log: [] }, spent0 = st.minutes;
  const save = () => { st.minutes = +(spent0 + (Date.now() - t0) / 60000).toFixed(1); fs.writeFileSync(file + '.tmp', JSON.stringify(st)); fs.renameSync(file + '.tmp', file); };
  const say = (s) => { const l = `${(spent0 + (Date.now() - t0) / 60000).toFixed(0)} min  ${s}`; st.log.push(l); console.log(l); };
  const wk = []; let model = null; const spawn = () => { const w = fork(__filename, ['mworker'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced' }); if (model) w.send(model); return w; };
  for (let i = 0; i < +nw; i++) wk.push(spawn());
  const runAll = (jobs) => new Promise((res) => { const out = new Array(jobs.length); let next = 0, done = 0; if (!jobs.length) return res(out);
    const fin = (i, id, r) => { clearTimeout(wk[i].timer); out[id] = r; if (jobs[id].x) st.n++; if (++done === jobs.length) res(out); else feed(i); };
    const feed = (i) => { if (next >= jobs.length) return; const id = next++, w = wk[i]; w.removeAllListeners('message'); w.removeAllListeners('exit'); w.once('message', (m) => { w.removeAllListeners('exit'); fin(i, m.id, m); });
      const lost = (why) => { w.removeAllListeners('message'); w.removeAllListeners('exit'); w.kill('SIGKILL'); wk[i] = spawn(); fin(i, id, { r: { loss: 500, sc: 66, fail: [], partial: [], err: why }, b: null }); };
      w.once('exit', () => lost('worker died')); w.timer = setTimeout(() => lost('too slow'), 300000); w.send({ id, ...jobs[id] }); };
    for (let i = 0; i < wk.length; i++) feed(i); });
  const setModel = (M, tpl) => { model = { type: 'model', M, tpl }; for (const w of wk) w.send(model); };
  const line = (r) => `${66 - r.sc}/66, wrong ${r.fail.length}${r.fail.length ? ' (' + r.fail.join(', ') + ')' : ''}, partial ${r.partial.length}, loss ${r.loss}`;
  const keep = (x, r) => { if (r.stage !== 4 || r.iErr > BASE.iErr || r.fail.length || r.partial.length > BASE.partial || r.sc > BASE.sc || (r.sc === BASE.sc && r.partial.length === BASE.partial && !(r.robust < st.f0 - 0.5))) return;   // (gains a check or a read, or is clearly better than the first centre)
    const w = { x, loss: r.loss, robust: r.robust, sc: 66 - r.sc, miss: r.scMiss.map((m) => m[0] + ' = ' + JSON.stringify(m[1])), partial: r.partial, iErr: r.iErr, axErr: r.axErr, axes: r.axes, graded: r.graded, inf: r.inf, n: st.n };
    st.wins.push(w); st.wins.sort((a, b) => (b.sc - b.partial.length) - (a.sc - a.partial.length) || (a.robust ?? a.loss) - (b.robust ?? b.loss)); st.wins.length = Math.min(60, st.wins.length); say(`*** NOTHING LOST: ${line(r)} iErr ${r.iErr} axErr ${r.axErr} ${JSON.stringify(r.axes)} still missing: ${w.miss.join('; ')}; partial ${w.partial.join(', ')}`); };
  const u0 = KEYS.map((k) => enc(k, CC[k])), dl = (k) => Math.max(0.5, ...Object.values(old.sens[k] || {}).map((e) => Math.min(20, Math.abs(e.loss - old.base.loss))));
  const step = KEYS.map((k) => Math.max(0.03, 0.12 * Math.min(1, 6 / dl(k)))), mix = (f) => u0.map((u, i) => (B[KEYS[i]] === undefined ? u : u + f * (enc(KEYS[i], B[KEYS[i]]) - u))), put = (o) => u0.map((u, i) => (o[KEYS[i]] === undefined ? u : enc(KEYS[i], o[KEYS[i]])));
  const bestWin = () => (st.wins[0] ? put(st.wins[0].x) : (st.best ? put(st.best.x) : u0));
  const limb = (f) => () => put({ ...CC, ecgGain: CC.ecgGain * f, precordialGain: CC.precordialGain / f });   // (smaller limb leads, the chest leads as they are)
  const wired = (f, g, o) => () => put({ ...CC, ecgGain: CC.ecgGain * f, precordialGain: CC.precordialGain / f * g, ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? v : CC[k] + v.add])) });
  // (part 5 started from heart D (CC: heartD.json) with the wiring on the far side of a valley in the score, where LAFB's S in III is full: a narrower first fast band, a wider septal territory. A: just inside; B: well inside)
  const START = [['heart G', () => u0], ['the best that loses nothing', bestWin], ['heart D rewired (A)', wired(0.86, 1.08, { band1W: 0.22, septalTerrHalf: { add: 0.07 } })], ['heart D rewired (B)', wired(0.88, 1.12, { band1W: 0.22, band1Phi: 0.85, septalTerrHalf: { add: 0.1 } })], ['the best that loses nothing', bestWin], ['heart D', () => u0], ['part of the way to heart B (0.4)', () => mix(0.4)], ['the best score', () => put((st.best || { x: {} }).x)]];
  const f32 = (a) => Array.from(a, (v) => +v.toPrecision(5));
  (async () => {
    let C = st.cur && st.cur.u ? st.cur : null, tpl = null, M = null;
    const mf = file + '.model', v8 = require('v8'), saveM = () => { save(); fs.writeFileSync(mf + '.tmp', v8.serialize({ M, tpl, f: C.f })); fs.renameSync(mf + '.tmp', mf); };   // (what was learnt, so that a restart goes on from it)
    let kept = null; if (C && fs.existsSync(mf)) { try { kept = v8.deserialize(fs.readFileSync(mf)); if (kept.f !== C.f || kept.M.J.length !== N) kept = null; } catch (e) { kept = null; } }
    const evalAt = async (us, below = 1e9) => { const out = await runAll(us.map((u) => ({ type: 'score', x: settings(u), below }))); out.forEach((o, i) => { if (o.b) { o.v = pack(o.b); o.r.robust = +robust(o.v, o.b).toFixed(2); o.r.plain2 = judge(unpack(o.v, o.b)).loss; } else o.r.robust = 1e3; keep(settings(us[i]), o.r); if (o.b && (!st.best || o.r.robust < st.best.robust)) st.best = { x: settings(us[i]), robust: o.r.robust, loss: o.r.loss, sc: 66 - o.r.sc, fail: o.r.fail, partial: o.r.partial, miss: o.r.scMiss }; }); return out; };
    const learnSmooth = async () => { const jobs = []; for (const a of SM) for (const d of [-1, 1]) { const u = C.u.slice(); u[a] = clip(u[a] + d * step[a]); if (Math.abs(u[a] - C.u[a]) > 0.3 * step[a]) jobs.push({ a, u, z: (u[a] - C.u[a]) / step[a] }); }
      const r = await evalAt(jobs.map((j) => j.u), -1); if (left() < 0) return false;
      for (const a of SM) { const q = jobs.map((j, i) => ({ ...j, v: r[i].v })).filter((j) => j.a === a && j.v), J = new Float32Array(SIZE), H = new Float32Array(SIZE), f0 = M.f0;
        if (q.length === 2) { const [p, n] = q; for (let i = 0; i < SIZE; i++) { const d1 = (p.v[i] - f0[i]) / p.z, d2 = (n.v[i] - f0[i]) / n.z; H[i] = 0.8 * (d2 - d1) / (n.z - p.z); J[i] = (p.v[i] - n.v[i]) / (p.z - n.z); } } else if (q.length === 1) for (let i = 0; i < SIZE; i++) J[i] = (q[0].v[i] - f0[i]) / q[0].z;
        M.J[a] = J; M.H[a] = H; } return true; };
    const learnWiring = async () => { const jobs = []; for (const a of ST) { let c = 0; for (const d of [-1, 1, -2, 2, 3, -3, 4, -4]) { const v = C.u[a] + d * 0.09; if (v > -0.03 && v < 1.03 && c < 4) { c++; const u = C.u.slice(); u[a] = clip(v); jobs.push({ a, u }); } } }
      const r = await evalAt(jobs.map((j) => j.u), -1); if (left() < 0) return false; for (const a of ST) { M.lev[a] = []; M.D[a] = []; }
      jobs.forEach((j, i) => { if (r[i].v) { const d = r[i].v.map((v, k) => v - M.f0[k]); let s = 0; for (const v of d) s += v * v; if (s / SIZE < 1e-7) return; M.lev[j.a].push(j.u[j.a]); M.D[j.a].push(d); } }); return true; };   // (a value that changes nothing, < 1 µV, is not a choice)
    const stepOnce = async (wiring) => { // the best predicted steps, simulated; the smooth effects corrected by the smooth-only ones
      setModel(M, tpl); const seeds = Array.from({ length: 8 }, (_, i) => ({ type: 'opt', rad: C.rad * [0.5, 1, 1, 1.8][i % 4], most: wiring ? [1, 2, 3, 4][i % 4] : 0, seed: (st.n * 31 + i * 7919) | 0, ms: +(process.env.OPT_MS || 70000) })), o = (await runAll(seeds)).map((q) => q.r).filter((q) => q.q);
      if (!o.length) { say('no prediction'); return null; }
      const half = o.map((p) => ({ z: p.q.z.map((v) => v / 2), c: p.q.c })), qs = o.map((p) => p.q).concat(half), e = await evalAt(qs.map((q) => uOf(M, q))), ord = e.map((_, i) => i).filter((i) => e[i].v).sort((a, b) => e[a].r.robust - e[b].r.robust), b = ord[0];
      if (b === undefined) return { moved: false, wired: false, gain: 0 };
      const pf = qs.map((q) => predict(M, q)), pr = pf.map((v) => robust(v, tpl)), err = (i) => { let s = 0, c = 0; for (let k = 0; k < SIZE; k++) if (k % PER >= NM) { s += (e[i].v[k] - pf[i][k]) ** 2; c += (e[i].v[k] - M.f0[k]) ** 2; } return `${(1000 * Math.sqrt(s / SIZE)).toFixed(0)}/${(1000 * Math.sqrt(c / SIZE)).toFixed(0)}`; };   // (the tracing only: a time off by 1 ms would outweigh it)
      say(`  ${wiring ? 'wiring' : 'smooth'}: predicted→simulated ${ord.slice(0, 5).map((i) => pr[i].toFixed(1) + '→' + e[i].r.robust.toFixed(1)).join('  ')} against ${C.f} (error/size µV ${ord.slice(0, 5).map(err).join(' ')}) | best: ${line(e[b].r)}${b < 8 ? ` rad ${o[b].rad.toFixed(1)}/${o[b].most}` : ' half'} | hearts ${st.n}`);
      for (const i of ord.slice().reverse()) { const q = qs[i], zz = SM.reduce((s, a) => s + q.z[a] ** 2, 0) + ST.reduce((s, a) => s + (q.c[a] >= 0 ? 1 : 0), 0); if (zz < 0.02) continue; const p = predict(M, q), d = e[i].v.map((v, k) => v - p[k]); for (const a of SM) if (q.z[a]) { const k = 0.8 * q.z[a] / zz, J = M.J[a]; for (let j = 0; j < SIZE; j++) J[j] += k * d[j]; } for (const a of ST) if (q.c[a] >= 0) { const D = M.D[a][q.c[a]]; for (let j = 0; j < SIZE; j++) D[j] += 0.8 * d[j] / zz; } }   // (Broyden: what the prediction got wrong is shared out among the settings that moved, furthest first)
      if (!(e[b].r.robust < C.f - 0.1)) return { moved: false, wired: false, gain: 0 };
      const gain = C.f - e[b].r.robust, q = qs[b], u = uOf(M, q);
      for (const a of SM) if (q.z[a]) { const J = M.J[a], H = M.H[a], x = 2 * Math.max(-2.5, Math.min(2.5, q.z[a])); for (let j = 0; j < SIZE; j++) J[j] += H[j] * x; }
      for (const a of ST) if (q.c[a] >= 0) { const c = q.c[a], d = Float32Array.from(M.D[a][c]); M.D[a].forEach((D) => { for (let j = 0; j < SIZE; j++) D[j] -= d[j]; }); M.D[a][c] = d.map((v) => -v); M.lev[a][c] = M.u[a]; }   // (the other values count from the new one; the old one takes its place)
      C.u = u; C.f = e[b].r.robust; tpl = e[b].b; M.f0 = e[b].v; M.u = u; C.moves++; if (b < 8 && o[b].rad > C.rad) C.rad = Math.min(6, C.rad * 1.3); saveM(); return { moved: true, wired: q.c.some((c) => c >= 0), gain };
    };
    while (left() > 240000) {
      if (!C) { const [name, fn] = START[st.runs.length % START.length]; C = st.cur = { name, u: fn().map(clip), rad: 2.5, stall: 0, moves: 0, first: null }; say(`run ${st.runs.length + 1} from ${name}`); }
      // ---- the centre and its neighbours: how each setting moves each measurement
      if (kept) { ({ M, tpl } = kept); kept = null; say(`going on with ${C.name}, centre ${C.f}`); } else {
      const [c0] = await evalAt([C.u]); if (!c0.b) { say('the centre does not beat: next start'); st.runs.push({ name: C.name, err: true }); C = st.cur = null; continue; }
      tpl = c0.b; C.f = c0.r.robust; if (C.first === null) C.first = C.f; if (st.f0 === undefined) st.f0 = +(process.env.F0 || C.f); say(`centre: robust ${C.f} (${line(c0.r)}; check ${c0.r.plain2.toFixed(2)}) | learning ${N} settings`);
      M = { f0: c0.v, u: C.u, step, J: KEYS.map(() => null), H: KEYS.map(() => null), lev: KEYS.map(() => []), D: KEYS.map(() => []) };
      if (!(await learnSmooth()) || !(await learnWiring())) break; saveM(); }
      // ---- steps on the prediction, in turn with and without wiring changes, corrected by every heart simulated, until they stop paying
      let moved = 0, tries = 0;
      while (left() > 240000 && tries < 3) {
        let gain = 0; const a = await stepOnce(true); if (a === null) break; gain += a.gain;
        if (left() > 240000) { const b = await stepOnce(false); if (b) { gain += b.gain; if (b.moved) moved++; } } if (a.moved) moved++;
        if (gain >= 0.6) tries = 0; else { tries++; if (!gain) C.rad = Math.max(0.6, C.rad / 2); } saveM();
      }
      if (!moved && left() > 240000) C.stall++; else C.stall = 0; C.rad = Math.max(1.5, C.rad);
      if (C.stall >= 1 || process.env.ONEPASS) {   // (ONEPASS: each start learns its surroundings once)
        st.runs.push({ name: C.name, first: C.first, robust: C.f, moves: C.moves, x: settings(C.u) }); say(`run ${st.runs.length} over: robust ${C.first} → ${C.f}`); C = st.cur = null; }
      save();
    }
    save(); say(`stopped after ${st.minutes} min, ${st.n} hearts, ${st.wins.length} that lose nothing and gain something`); save(); for (const w of wk) { w.removeAllListeners('exit'); w.kill(); } process.exit(0);
  })();
}
