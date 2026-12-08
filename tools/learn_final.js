// The course's final test (src/learn.js, unit 14): candidate 12-leads from Training's generator ("as is", the answer keys
// as Training reads them), for tools/learn_final_pick.js to choose 20 from. Only what the course teaches: no hypothermia
// and no STEMI read through LBBB (the author, 2026-12-08: not taught, left for the student to discover in Training), no
// artifacts (targets under the generator's artifact level).
//   [ADJ='{"lbbb":8}'] node tools/learn_final.js out.json N seedBase focus|-      (~1 min per item; run several in parallel)
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/', LH = require(R + 'src/engine.js');
const RD = require(R + 'tools/reader.js'), { readRhythm } = require(R + 'tools/rhythmread.js');
const G = require(R + 'src/training_gen.js')(LH, { read: RD.read, readRhythm }, JSON.parse(fs.readFileSync(R + 'src/anatomy.json')));
G.setAsIs(true);
const [out, N, base, focus] = [process.argv[2], +process.argv[3], +process.argv[4], process.argv[5] === '-' ? null : process.argv[5]];
const items = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out)) : [];
for (let i = 0; items.length < N && i < N * 4; i++) {
  const seed = base + i * 104729, target = 900 + ((i * 37) % 7) * 100;
  let it = null;
  try { it = G.make({ focus, seed, target, tries: 6, adjust: { ...JSON.parse(process.env.ADJ || '{}'), hypothermia: 0 } }); } catch (e) { console.log('error', e.message); continue; }   // (ADJ: weights, to fill gaps in the mix)
  if (!it || it.recipe.art) continue;
  const ids = it.key.findings.map((f) => f.id);
  if (ids.includes('hypothermia') || (ids.includes('lbbb') && ids.some((x) => ['ste', 'hyperacute', 'std', 'qwaves', 'twi'].includes(x)))) continue;
  items.push({ id: it.id, title: it.title, key: it.key, lines: it.lines, skills: it.skills, rating: it.rating, hz: it.hz, ms: it.ms, leads: it.leads, highlight: it.highlight, hlBy: it.hlBy, link: it.link });
  fs.writeFileSync(out, JSON.stringify(items));
  console.log(items.length, it.title, JSON.stringify(it.key));
}
