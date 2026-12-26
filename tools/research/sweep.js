// Score a list of candidate settings with the real measures (tools/research/realloss.js), N at a time.
//   node tools/research/sweep.js jobs.json out.jsonl [workers]
// jobs.json: [{ tag, x }, …]  → one line per job, best first at the end.
const { fork } = require('child_process'), fs = require('fs');
if (process.argv[2] === 'worker') {
  const { real } = require('./realloss.js');
  process.on('message', ({ id, x }) => { let r; try { r = real(x); } catch (e) { r = { loss: 500, err: String(e.message).slice(0, 150) }; } process.send({ id, r }); });
} else {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2])), out = process.argv[3], nw = +(process.argv[4] || 4), t0 = Date.now();
  const W = Array.from({ length: nw }, () => fork(__filename, ['worker']));
  let next = 0, done = 0;
  const feed = (w) => { if (next >= jobs.length) { w.kill(); return; } const id = next++; w.send({ id, x: jobs[id].x }); };
  for (const w of W) { w.on('message', ({ id, r }) => {
      fs.appendFileSync(out, JSON.stringify({ tag: jobs[id].tag, loss: r.loss, reads: r.reads, fail: r.fail, partial: r.partial, iErr: r.iErr, axErr: r.axErr, axes: r.axes, graded: r.graded, err: r.err, x: jobs[id].x }) + '\n');
      if (++done % 5 === 0 || done === jobs.length) process.stdout.write(`${done}/${jobs.length} ${((Date.now() - t0) / 60000).toFixed(1)}min\n`);
      feed(w); }); feed(w); }
}
