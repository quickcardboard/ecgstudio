// Judge a candidate heart by the real suites, in parallel, against the live model:
//   node tools/research/validate.js '{flat params}' [tag]
// scorecard (61/66), blind reader (55/57), fullcheck lead groups (iErr 1, axErr 5.67), and the hypertrophy/pericarditis
// and other whole-ECG scenarios the search does not see. Flat keys ("occlusionInj.LCx", band1Phi) as heartloss.js.
const { execFile } = require('child_process'), path = require('path'), { expand } = require('./heartloss.js');
const R = path.join(__dirname, '../..'), x = JSON.parse(process.argv[2] || '{}'), P = JSON.stringify(expand(x));
const run = (f, args, env) => new Promise((res) => execFile('node', [path.join(R, f), ...args], { cwd: R, maxBuffer: 1 << 26, env: { ...process.env, ...env } }, (e, so, se) => res(e ? 'ERR ' + (se || e.message).slice(0, 300) : so)));
(async () => {
  const [sc, rd, fc] = await Promise.all([
    run('tools/scorecard.js', [P], { JSON: '1' }),
    run('tools/reader.js', ['src/engine.js', P], { JSON: '1' }),
    run('tools/fullcheck.js', [P], { ISCH_MS: '3600' }),
  ]);
  const out = { tag: process.argv[3] || '' };
  try { const rows = sc.trim().split('\n').filter((l) => l[0] === '{').map(JSON.parse); out.scorecard = rows.reduce((a, r) => a + r.pass, 0) + '/' + rows.reduce((a, r) => a + r.of, 0);
    out.scMiss = rows.flatMap((r) => r.res.filter((c) => !c.ok).map((c) => `${r.scen} ${c.label} = ${JSON.stringify(c.value)}`)); } catch (e) { out.scorecard = sc.slice(0, 200); }
  try { const rows = JSON.parse(rd); const p = rows.filter((r) => r.grade === 'pass').length, pa = rows.filter((r) => r.grade === 'partial').length;
    out.reader = `${p}/${rows.length} (${pa} partial, ${rows.length - p - pa} wrong)`;
    out.rdMiss = rows.filter((r) => r.grade !== 'pass').map((r) => `${r.grade} ${r.scen}: ${(r.dx || []).join(',')}`); } catch (e) { out.reader = rd.slice(0, 200); }
  try { const r = JSON.parse(fc); out.iErr = r.iErr; out.axErr = r.axErr; out.axes = r.axes; out.gain = r.gain;
    out.ischMiss = Object.entries(r.isch).flatMap(([k, v]) => [...v.steMiss.map((n) => `${k} no ST ${n}`), ...v.steBad.map((n) => `${k} ST in ${n}`), ...v.qMiss.map((n) => `${k} no Q ${n}`), ...v.qBad.map((n) => `${k} Q in ${n}`)]); } catch (e) { out.iErr = fc.slice(0, 200); }
  console.log(JSON.stringify(out, null, 1));
})();
