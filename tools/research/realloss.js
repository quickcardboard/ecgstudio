// The real measures as one number, for a search: the blind reader's 40 single-beat scenarios (tools/reader.js, the
// author's first measure), the infarct lead groups and axes (tools/fullcheck.js) and the graded textbook distances
// (heartloss.js, which is what the scorecard measures), with LVH/RVH. ~25 s per candidate in one process.
//   node tools/research/realloss.js ['{flat params}']
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '../..');
const LH = require(path.join(R, 'src/engine.js'));
LH.setDefaultTorso(null); LH.setDefaultTorso2(JSON.parse(fs.readFileSync(path.join(R, 'src/torso_limb.json'))));
const rd = require(path.join(R, 'tools/reader.js')), fc = require(path.join(R, 'tools/fullcheck.js'));
const { evaluate, expand } = require('./heartloss.js');
const JA = JSON.parse(fs.readFileSync(path.join(R, 'src/anatomy.json')));
// the single-beat scenarios only (the rhythm strips cost 10 s each and do not move with these settings)
const BEATS = Object.keys(rd.SCEN).concat(Object.entries(rd.MI).flatMap(([s]) => [s + ' 1 h', s + ' 30 d']));
function real(x, { graded = true } = {}) {
  const p = expand(x), out = { fail: [], partial: [] };
  let rows; try { rows = rd.run(LH, JA, p, BEATS); } catch (e) { return { loss: 500, err: String(e.message).slice(0, 120) }; }
  for (const r of rows) { if (r.grade === 'fail') out.fail.push(r.scen); else if (r.grade === 'partial') out.partial.push(r.scen); }
  let f; try { f = fc.check(p); } catch (e) { return { loss: 500, err: String(e.message).slice(0, 120) }; }
  const g = graded ? evaluate(x, { hyp: true, infarcts: false }) : { blocks: 0, terms: [] };
  // weights: a scenario a cardiologist would read wrong is the most expensive; then the lead groups; the graded
  // distances (the scorecard's own measurements) steer between candidates that read the same
  const loss = 8 * out.fail.length + 3 * out.partial.length + 3 * f.iErr + 1.5 * f.axErr + 0.4 * g.blocks;
  return { loss: +loss.toFixed(2), reads: `${rows.length - out.fail.length - out.partial.length}/${rows.length}`, fail: out.fail, partial: out.partial, iErr: f.iErr, axErr: f.axErr, axes: f.axes, graded: g.blocks, terms: g.terms };
}
module.exports = { real, BEATS };
if (require.main === module) { const t = Date.now(), r = real(JSON.parse(process.argv[2] || '{}'));
  console.log(JSON.stringify({ ...r, terms: undefined }), `(${((Date.now() - t) / 1000).toFixed(1)} s)`);
  if (r.terms) for (const q of r.terms.sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log('  ', q[1], q[0]); }
