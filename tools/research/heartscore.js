// One candidate heart against every single-beat check at once, for a search: the blind reader's 40 single-beat scenarios
// (tools/reader.js), the textbook scorecard's 66 checks (tools/scorecard.js) and the graded distances (heartloss.js), all
// read from the same 40 beats; tools/fullcheck.js (lead groups, axes) only for a heart that loses nothing on those.
//   node tools/research/heartscore.js ['{flat settings}']
// The settings are put into the engine's DEFAULTS, as if adopted, not passed as parameters: passed, they override what the
// LVH and RVH hearts set for themselves (rvSourceGain, rvCvMul), and those hearts then fail for no reason of the candidate's.
process.env.ISCH_MS = '3600';
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '../..');
const { expand, LH, F, HYP, EXP, infarct } = require('./heartloss.js'), D = LH.DEFAULTS;
const rd = require(path.join(R, 'tools/reader.js')), { SC } = require(path.join(R, 'tools/scorecard.js')), fc = require(path.join(R, 'tools/fullcheck.js'));
const JT = fs.readFileSync(path.join(R, 'src/anatomy.json'));
// in the order of what they cost and how often they decide; the atria and the AV node last (they hardly move), with fullcheck
const FIRST = ['normal', 'LAFB', 'LPFB', 'LBBB', 'RBBB'], HYPS = ['LVH', 'RVH'], LAST = ['RAE', 'LAE', 'BAE', 'avb1'], REST = ['WPW', 'pericarditis', 'Brugada'].concat(Object.keys(rd.MI).flatMap((s) => [s + ' 1 h', s + ' 30 d']));
const SHORT = { ms: 3260, back: 1 }, WAVE = 580;   // (the reader runs 3.6 s and reads the last beat but one, which is over by 3.26 s: the same beat, the same reading)
const W = { sc: 2.5, fail: 7, partial: 3, graded: 0.5, inf: 0.5 }, BASE = { sc: 0, partial: 0, iErr: 1 };   // BASE: heart F (heartF.json, 66/66; heart C: sc 2; round 12's heart: sc 4, partial 2)
const anat = {};
function score(x, { cut = Infinity, checkBelow = Infinity, detail = false } = {}) {
  const p = expand(x), keep = {}; for (const k of Object.keys(p)) keep[k] = D[k];
  const out = { sc: 0, scMiss: [], fail: [], partial: [], graded: 0, inf: 0, terms: [] };
  try {
    Object.assign(D, p);
    const models = {}, make = (hyp) => { const k = JSON.stringify(hyp || {}); if (models[k]) return models[k]; const H = LH.hypertrophyOptions(hyp || {}), a = JSON.stringify(H.anatomy), q = { ...H.params };
      for (const g of ['lvSourceGain', 'rvSourceGain']) if (p[g] !== undefined) q[g] = p[g] * (q[g] ?? 1);   // (hypertrophy's gains are relative to the normal heart's)
      return (models[k] = new LH.Model(anat[a] || (anat[a] = new LH.Anatomy(JSON.parse(JT), H.anatomy)), q)); };
    const beats = {}, onBeat = (n, r) => { beats[n] = r;
      if (SC[n]) for (const [label, val, test] of SC[n].checks) { const v = val(r); let ok = false; try { ok = !!test(v, r); } catch (e) { ok = false; } if (!ok) { out.sc++; out.scMiss.push([n + ' ' + label, v]); } } };
    const grade = (rows) => { for (const r of rows) if (r.grade !== 'pass') out[r.grade].push(r.scen); };
    const terms = (n, list, key) => { for (const [t, w, d] of list) { const v = w * (Number.isFinite(d) ? d : 4); if (v > 0) { out[key] += v; out.terms.push([(n + ' ' + t).trim(), +v.toFixed(2)]); } } };
    const total = () => W.sc * out.sc + W.fail * out.fail.length + W.partial * out.partial.length + W.graded * out.graded + W.inf * out.inf;
    for (const [set, stage, rest] of [[FIRST, 1, 20], [HYPS, 2, 15]]) {
      grade(rd.run(LH, null, {}, set, { make, onBeat, wave: detail && WAVE, ...SHORT }));
      for (const n of set) terms(n, F[n] ? F[n](beats[n]) : HYP[n][1](beats[n]), 'graded');
      if (total() > cut) return { ...fin(out), stage, loss: +(total() + rest).toFixed(2) };
    }
    grade(rd.run(LH, null, {}, REST, { make, onBeat, wave: detail && WAVE, ...SHORT }));
    for (const s of Object.keys(EXP)) terms('', infarct(s, beats[s + ' 1 h'], beats[s + ' 30 d']), 'inf');
    out.loss = +total().toFixed(2); out.stage = 3;
    if ((out.sc < BASE.sc || out.loss <= checkBelow) && !out.fail.length && out.partial.length <= BASE.partial && out.sc <= BASE.sc) { grade(rd.run(LH, null, {}, LAST, { make, onBeat })); out.loss = +total().toFixed(2); const f = fc.check({}); out.iErr = f.iErr; out.axErr = f.axErr; out.axes = f.axes; out.stage = 4; out.loss = +(out.loss + 3 * Math.max(0, f.iErr - BASE.iErr)).toFixed(2); }
    if (detail) out.beats = beats;
    return fin(out);
  } catch (e) { return { ...fin(out), loss: 500, err: String(e.message).slice(0, 140) }; } finally { Object.assign(D, keep); }
}
const fin = (o) => { o.graded = +o.graded.toFixed(2); o.inf = +o.inf.toFixed(2); return o; };
module.exports = { score, BASE, W };
if (require.main === module) { const t = Date.now(), r = score(JSON.parse(process.argv[2] || '{}'));
  console.log(JSON.stringify({ loss: r.loss, scorecard: `${66 - r.sc}/66`, fail: r.fail, partial: r.partial, iErr: r.iErr, axErr: r.axErr, axes: r.axes, graded: r.graded, inf: r.inf, stage: r.stage, err: r.err }), `(${((Date.now() - t) / 1000).toFixed(1)} s)`);
  for (const [n, v] of r.scMiss) console.log('   miss', n, JSON.stringify(v)); for (const q of r.terms.sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log('  ', q[1], q[0]); }
