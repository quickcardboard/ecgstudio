// Training's answers in one go: node tools/trainingcheck.js [ECGs of each rhythm, 2]      about 3 min; exit code 1 when something is wrong. SEED=number: the same ECGs again (new ones each day otherwise)
//   1. the ECGs that once had a wrong answer (tools/data/rhythmaudit_saved.json: [rhythm, recipe, its right answer]): made again. Add one for every new mistake found
//   2. new ECGs of every rhythm Training can draw, the findings beside them as Training draws them: rhythm, numbers and explanation (rhythmaudit_check.js), ST, Q and T (keyaudit_check.js)
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), R = path.resolve(__dirname, '..'), N = +process.argv[2] || 2, seed = process.env.SEED || Math.floor(Date.now() / 864e5) * 131;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trainingcheck-')), W = 4, t0 = Date.now(), run = (args, env = {}) => new Promise((ok) => { const p = spawn(process.execPath, args, { cwd: R, env: { ...process.env, ...env } }); let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('close', (code) => ok({ code, out })); });
(async () => {
  const jobs = [], files = { saved: [], fresh: [] }, want = { saved: JSON.parse(fs.readFileSync(path.join(R, 'tools/data/rhythmaudit_saved.json'))).length };
  for (const k of ['saved', 'fresh']) for (let p = 0; p < W * 2; p++) { const f = path.join(dir, `${k}${p}.json`); files[k].push(f); jobs.push([['tools/rhythmaudit_gen.js', f, k === 'saved' ? 1 : N, `${p}/${W * 2}`], k === 'saved' ? { AGAIN: path.join(R, 'tools/data/rhythmaudit_saved.json') } : { SEED: seed }]); }
  let bad = 0; await Promise.all(Array.from({ length: W }, async () => { while (jobs.length) { const r = await run(...jobs.shift()); if (r.code) { bad++; console.log(r.out.slice(-600)); } } }));
  for (const k of ['saved', 'fresh']) {
    const l = files[k].filter((f) => fs.existsSync(f)), made = l.flatMap((f) => JSON.parse(fs.readFileSync(f)).items).length; console.log(`\n######## ${k === 'saved' ? `the saved ECGs (${made} of ${want.saved})` : `new ECGs, SEED=${seed}`}`); if (!made) { bad++; continue; }
    const a = await run(['tools/rhythmaudit_check.js', ...l], { V: 1 }), b = await run(['tools/keyaudit_check.js', ...l]); console.log(a.out.trim()); console.log(b.out.trim()); if (a.code || /== \w+: [1-9]/.test(b.out)) bad++;
  }
  console.log(`\n${bad ? 'LOOK AT THE FLAGS ABOVE' : 'all ok'}  (${Math.round((Date.now() - t0) / 1000)} s)`); fs.rmSync(dir, { recursive: true }); process.exit(bad ? 1 : 0);
})();
