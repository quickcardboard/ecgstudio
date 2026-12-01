// Answer-key self-test, part 1: generate Training items with the live generator ("as is") and keep, per item, the key and
// the per-lead measurements of the median beat the generator read it from.
//   node tools/keyaudit_gen.js out.json N seedBase focus|-     (focus: a skill, e.g. ischemia; - for any; ~1 min per item)
// Run several in parallel with different seed bases, then tools/keyaudit_check.js on the files.
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/', LH = require(R + 'src/engine.js');
const RD = require(R + 'tools/reader.js'), { readRhythm } = require(R + 'tools/rhythmread.js');
let reads = []; const read = (...a) => { const r = RD.read(...a); reads.push({ opts: a[3] || {}, r }); return r; };
const G = require(R + 'src/training_gen.js')(LH, { read, readRhythm }, JSON.parse(fs.readFileSync(R + 'src/anatomy.json')));
G.setAsIs(true);
const [out, N, base, focus] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5] === '-' ? null : process.argv[5]];
const items = [];
for (let i = 0; items.length < N && i < N * 4; i++) {
  const seed = base + i * 104729, target = 900 + ((i * 37) % 15) * 100;
  reads = [];
  let it = null, kept = null;
  try { it = G.make({ focus, seed, target, tries: 6, log: (rec, res) => { if (res.ok) kept = reads; reads = []; } }); } catch (e) { console.log('error', e.message); continue; }
  // (the log callback runs after each build: the reads of the build that succeeded are kept; the main read is the first
  // with a QRS-end floor)
  if (!it) continue;
  const main = (kept || []).find((x) => x.opts.minOff !== undefined);
  const L = main ? main.r.L : null;
  items.push({ id: it.id, title: it.title, recipe: it.recipe, key: it.key, lines: it.lines, hlBy: it.hlBy, m: it.m, read: it.read, L });
  fs.writeFileSync(out, JSON.stringify(items));
  console.log(items.length, it.title);
}
