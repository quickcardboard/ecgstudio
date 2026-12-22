// The Device clinic's stored episodes against their strips (Round 75): prints, for each recording whose run is steady or
// ends inside its strip, the run's duration and its fastest rate (the mean of 8 intervals, 5 for atrial runs, as the programmer detects them),
// and checks the CLIPS table of src/clinic.js (the rates and durations the programmer lists) against them: rate ±3%, duration
// ±0.6 s (0 in the table: longer than the strip). Usage: node tools/clinic_strips.js
const path = require('path'), R = path.resolve(__dirname, '..'), E = require(R + '/src/clinic_episodes.json');
const measure = (kind, i) => {
  const v = /^(nsvt|vtl|myo)/.test(kind), c = v ? E[kind][i].vhr : kind === 'ffr' ? E[kind][i].ms : E[kind][i].ahr, lim = /^myo/.test(kind) ? 700 : 430;
  const m = c.m.filter((x) => (v ? /^V[SR]$/ : /^A[SR]$/).test(x[1])).map((x) => x[0]), n = v ? 8 : 5;
  if (kind === 'ffr') { const on = c.m.find((x) => x[1] === 'MS' && x[0] >= 1990)[0], off = c.m.find((x) => x[1] === 'MS-end' && x[0] > on), k = m.filter((t) => t <= on).slice(-9); return { len: (off ? off[0] : c.n) - on, rate: 60000 * (k.length - 1) / (k[k.length - 1] - k[0]) }; }
  const a = m.findIndex((t) => t >= 1990); let b = a; while (b + 1 < m.length && m[b + 1] - m[b] < lim) b++;
  let best = 0; const w = Math.min(n, b - a); for (let j = a; j + w <= b; j++) best = Math.max(best, 60000 * w / (m[j + w] - m[j]));
  return { len: m[b] - m[a], rate: best };
};
module.exports = { measure };
if (require.main === module) {
  const T = {};
  for (const k of Object.keys(E)) if (/^(nsvt|vtl|myo|svt|ffr)/.test(k)) T[k] = E[k].map((e, i) => { const x = measure(k, i); return [Math.round(x.len / 10) * 10, Math.round(x.rate)]; });
  console.log(Object.entries(T).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n'));
  const src = require('fs').readFileSync(R + '/src/clinic.js', 'utf8'), t = (src.match(/const CLIPS = (\{[\s\S]*?\n  \});/) || [])[1];
  if (!t) { console.log('no CLIPS table in src/clinic.js'); process.exit(1); }
  const C = new Function('return ' + t)(); let bad = 0;
  for (const k in C) C[k].forEach(([len, rate], i) => { const x = T[k][i]; if (Math.abs(rate - x[1]) > 0.03 * x[1] || (len && Math.abs(len - x[0]) > 600)) { bad++; console.log(`✗ ${k}[${i}]: listed ${len} ms ${rate}/min, the strip ${x[0]} ms ${x[1]}/min`); } });
  for (const k in T) if (!C[k]) { bad++; console.log('✗ no entry for', k); }
  console.log(bad ? `${bad} wrong` : 'every listed rate and duration matches its strip'); process.exit(bad ? 1 : 0);
}
