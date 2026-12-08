// The course's final test (unit 14): the 20 12-leads chosen from tools/learn_final.js's candidates, written to
// src/learn/final.json for the player (src/learn.js): each 12-lead in the course's format (4 ms, each lead's 2.5 s column,
// lead II for the 10 s rhythm strip) and its question (Training's answer key in the course's form, the explanation from
// Training's lines, the hint written for it, the skills for the score).
//   node tools/learn_final_pick.js list cand1.json cand2.json ...      (the candidates, numbered file:index)
//   node tools/learn_final_pick.js write spec.json                     (spec: [{ file, i, hint, explain }], in the test's order)
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
const COLS = [['I', 'II', 'III'], ['aVR', 'aVL', 'aVF'], ['V1', 'V2', 'V3'], ['V4', 'V5', 'V6']];
const decode = (b) => { const buf = Buffer.from(b, 'base64'), a = new Int16Array(buf.length / 2); for (let i = 0; i < a.length; i++) a[i] = buf.readInt16LE(2 * i); return a; };
const r2 = (v) => Math.round(v / 10) / 100;   // (mV, to 0.01)

// Training's key in the course's form: a finding's lead groups { regions, ok, any }; a finding Training also credits under
// another name (alts: T wave inversion or non-specific changes) as another set of findings (altFindings)
function courseKey(k) {
  const findings = k.findings.map((f) => (f.regions && f.regions.length ? { id: f.id, regions: f.regions, ok: f.okRegions || [], ...(f.anyRegion ? { any: true } : {}) } : { id: f.id }));
  const ids = k.findings.map((f) => f.id), altFindings = [];
  k.findings.forEach((f, i) => { for (const a of f.alts || []) altFindings.push(ids.map((x, j) => (j === i ? a : x))); });
  const out = { rhythm: k.rhythm, findings };
  for (const x of ['alt', 'same', 'optional', 'neutral']) if (k[x] && k[x].length) out[x] = k[x];
  if (k.notAsked && k.notAsked.length) out.notAsked = k.notAsked.map((n) => ({ id: n.id }));
  if (altFindings.length) out.altFindings = altFindings;
  return out;
}
function twelve(it) {
  const step = 1000 / it.hz, per = 2500 / step, data = it.leads.map(decode), seg = {};
  if (step !== 4) throw new Error(`${it.id}: ${it.hz} Hz`);
  COLS.forEach((col, k) => { for (const n of col) seg[n] = [...data[LEADS.indexOf(n)].slice(k * per, (k + 1) * per)].map(r2); });
  return { ms: 4, cols: COLS, seg, rhythm: [...data[LEADS.indexOf('II')].slice(0, 4 * per)].map(r2) };
}
const explain = (it) => [it.lines.rhythm, ...it.key.findings.map((f) => it.lines[f.id])].filter(Boolean).join(' ');

const [cmd, ...args] = process.argv.slice(2);
if (cmd === 'list') {
  for (const f of args) JSON.parse(fs.readFileSync(f)).forEach((it, i) => console.log(`${path.basename(f)}:${i}  ${it.skills.join('/').padEnd(28)} ${it.title}  ${JSON.stringify(courseKey(it.key))}`));
} else if (cmd === 'write') {
  const spec = JSON.parse(fs.readFileSync(args[0])), dir = path.dirname(path.resolve(args[0])), cache = {}, out = { twelve: {}, items: [] };
  spec.forEach((s, n) => {
    const it = (cache[s.file] = cache[s.file] || JSON.parse(fs.readFileSync(path.resolve(dir, s.file))))[s.i], id = `final${n + 1}`;
    out.twelve[id] = twelve(it);
    out.items.push({ id, title: it.title, key: courseKey(it.key), hint: s.hint, explain: s.explain || explain(it), skills: it.skills, link: it.link });   // (spec.explain: written in the course's words)
  });
  fs.writeFileSync(R + 'src/learn/final.json', JSON.stringify(out));
  console.log('src/learn/final.json', out.items.length, 'items', (fs.statSync(R + 'src/learn/final.json').size / 1e6).toFixed(2), 'MB');
} else console.log('usage: list cand.json ... | write spec.json');
