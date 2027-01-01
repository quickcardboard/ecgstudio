// Training's rhythm audit, part 1: ECGs of every rhythm the generator can draw, each with what really happened in the heart (the engine's atrial and
// ventricular beats), for tools/rhythmaudit_check.js. The answer-key self-test (keyaudit_*.js) looks at ST, Q and T only, and leaves the wide rhythms out.
//   node tools/rhythmaudit_gen.js out.json N part/of [rhythm,…]      (SEED=number: others; N of each rhythm; the findings beside it drawn as Training does)
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/', LH = require(R + 'src/engine.js');
const RD = require(R + 'tools/reader.js'), { readRhythm } = require(R + 'tools/rhythmread.js');
const [out, N, part, only] = [process.argv[2], +process.argv[3], (process.argv[4] || '0/1').split('/').map(Number), process.argv[5]];
let last = null, truth = null, reads = []; const Sim = LH.Sim; LH.Sim = class extends Sim { constructor(...a) { super(...a); last = this; } };
const rel = (S) => { const t0 = S.t - 10000, f = (l) => l.filter((x) => x.on >= t0 - 1).map((x) => ({ on: Math.round(x.on - t0), last: Math.round(x.last - t0), n: x.n, end: x.repEnd ? Math.round(x.repEnd - t0) : null })); return { A: f(S.log.atrial), V: f(S.log.vent) }; };
const read = (...a) => { const r = RD.read(...a); reads.push({ opts: a[3] || {}, r }); return r; };
const T = require(R + 'src/training_gen.js'), G = T(LH, { read, readRhythm: (rec) => { truth = rel(last); return readRhythm(rec); } }, JSON.parse(fs.readFileSync(R + 'src/anatomy.json'))); G.setAsIs(true);
const AGAIN = process.env.AGAIN ? JSON.parse(fs.readFileSync(process.env.AGAIN)) : null;   // (the same ECGs again after a change: AGAIN=ids.json, [[rhythm, recipe]…])
const keys = Object.keys(T.RHYTHMS).filter((k) => !only || only.split(',').includes(k)), jobs = []; if (AGAIN) AGAIN.forEach((x) => jobs.push(x)); else for (let n = 0; n < N; n++) for (const k of keys) jobs.push([k, n]);
const items = [], fails = [];
for (let j = part[0]; j < jobs.length; j += part[1]) {
  const [k, n, expect] = jobs[j], rand = LH.rng(+(process.env.SEED || 777001) + j * 7919), adjust = Object.fromEntries(Object.keys(T.RHYTHMS).map((x) => [x, x === k ? 1 : 0]));
  for (let t = 0; t < (AGAIN ? 1 : 8); t++) {
    const rec = AGAIN ? n : T.sample(rand, 900 + ((n * 5) % 16) * 75, null, 4, adjust), t1 = Date.now(); reads = []; truth = null; let b; try { b = G.build(rec); } catch (e) { b = { ok: false, why: 'ERROR ' + e.stack.split('\n').slice(0, 3).join(' ') }; }
    if (!b.ok) { fails.push({ k, rec, why: b.why }); continue; }
    const it = b.item, main = reads.find((x) => x.opts.minOff !== undefined); items.push({ k, expect, id: it.id, title: it.title, recipe: it.recipe, key: it.key, lines: it.lines, hlBy: it.hlBy, m: it.m, read: it.read, link: it.link, leads: it.leads, hz: it.hz, truth, L: main ? main.r.L : null, rm: main ? main.r.m : null, ms: Date.now() - t1 }); break;
  }
  fs.writeFileSync(out, JSON.stringify({ items, fails })); console.log(j, k, items.length ? items[items.length - 1].title : '', items.length ? items[items.length - 1].ms + ' ms' : '');
}
