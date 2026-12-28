// Checks "Compare with normal" (src/normalbeat.js) against the engine: on a healthy heart the normal trace must lie on the ECG. Run it
// after an engine change: a healthy row marked <<< (typically over 0.25 mm; 0.8 with f waves) means the recording is out of date: node tools/normalbeats.js.
//   node tools/normalcheck.js [part/of]   e.g. 0/3, 1/3, 2/3 side by side (about 40 s each); IMG=dir writes the traces as JSON
// Per scenario: normal beats laid / QRS complexes in the last 10 s, the QRS onset difference (ms), and the difference from the ECG in mm:
// typical (root mean square) and largest, over the whole trace, and over the QRS-T alone (AF: the f waves are the rhythm's)
const fs = require('fs'), path = require('path'), src = path.join(__dirname, '..', 'src');
const LH = require(path.join(src, 'engine.js')), NB = require(path.join(src, 'normalbeat.js'));
const ho = LH.hypertrophyOptions({}), A = new LH.Anatomy(JSON.parse(fs.readFileSync(path.join(src, 'anatomy.json'))), ho.anatomy), M = new LH.Model(A, ho.params);
const beats = JSON.parse(fs.readFileSync(path.join(src, 'normal_beats.json')));
const T = [];   // [name, setup(S), healthy: 'all' | 'qrst' | null, change at 8 s]
for (const r of [40, 55, 72, 90, 110, 130, 150, 170]) T.push([`healthy, sinus ${r}`, (S) => S.setRate(r), 'all']);
T.push(['healthy, rate 72 to 120', () => {}, 'all', (S) => S.setRate(120)]);
T.push(['healthy, sinus arrhythmia', (S) => S.setSinusArrhythmia({ amp: 0.18, period: 4000 }), 'all']);
T.push(['healthy, PACs', (S) => S.setEctopy({ chamber: 'a', every: 3 }), 'qrst']);
T.push(['healthy, AF', (S) => S.startArrhythmia('af'), 'qrst']);
T.push(['healthy, flutter', (S) => S.startArrhythmia('flutter'), 'qrst']);
T.push(['healthy, atrial tachycardia 150', (S) => { S.setRate(150); S.startArrhythmia('ectopic'); }, 'qrst']);
T.push(['LBBB', (S) => S.setBlock('LBB', 'complete')]);
T.push(['RBBB with AF', (S) => { S.setBlock('RBB', 'complete'); S.startArrhythmia('af'); }]);
T.push(['first-degree AV block', (S) => S.setBlock('AVN', 'first')]);
T.push(['Mobitz I', (S) => S.setBlock('AVN', 'wenckebach')]);
T.push(['complete AV block', (S) => S.setBlock('AVN', 'complete')]);
T.push(['sinus arrest, escape', (S) => S.setBlock('SAN', 'arrest')]);
T.push(['SA exit block', (S) => S.setBlock('SAN', 'sa-exit', { n: 4 })]);
T.push(['recurring sinus pauses', (S) => S.setBlock('SAN', 'pauses')]);
T.push(['PVCs, bigeminy', (S) => S.setEctopy({ chamber: 'v', every: 1 })]);
T.push(['multifocal atrial rhythm', (S) => S.startArrhythmia('mat')]);
T.push(['VT', () => {}, null, (S) => S.startArrhythmia('vt', { cell: S.vtExitCell({ lab: LH.LAB.LV, z: 0.4, phi: 1 }) })]);
T.push(['VF', () => {}, null, (S) => S.startArrhythmia('vf')]);
T.push(['LAD occlusion, 1 h', () => {}, null, (S) => { S.addOcclusion(M.coronary.branches.LAD[2]); S.setIschemiaTime(1); }]);
const [part, of] = (process.argv[2] || '0/1').split('/').map(Number), PAGE = 10000;
T.forEach(([name, set, healthy, later], q) => {
  if (q % of !== part) return;
  const S = new LH.Sim(M, { seed: 1 }), nb = new NB(beats), k = 2 * Math.PI * M.P.ecgHighpass / 1000, ecg = Array.from({ length: 12 }, () => new Float32Array(20000)), out = Array.from({ length: 12 }, () => new Float32Array(20000).fill(NaN));
  S.setRate(72); S.setEscapeArming(true); set(S); S.onSample((t, L) => { nb.sample(t, L, k); for (let i = 0; i < 12; i++) ecg[i][t] = L[i]; });
  const END = 18000, vent = []; let drawn = 0;
  while (S.t < END) {
    for (let i = 0; i < 16; i++) S.step();
    if (later && S.t >= 8000 && !S._later) { S._later = 1; later(S); }
    const f = Math.min(nb.events(S), drawn); nb.render(f, S.t, out, (t) => t); drawn = S.t;   // (as the page does, frame by frame)
    for (const v of S.log.vent) if (!vent.includes(v)) vent.push(v);
  }
  const a = END - PAGE, V = vent.filter((v) => v.on > a && v.on < END - 500), B = nb.beats.filter((b) => b.v > a && b.v < END - 500);
  const off = V.map((v) => B.reduce((m, b) => (Math.abs(b.v - v.on) < Math.abs(m) ? b.v - v.on : m), 1e9)).filter((x) => Math.abs(x) < 400);
  let s = 0, n = 0, mx = 0, w = '', sb = 0;
  for (let i = 0; i < 12; i++) for (let t = a; t < END - 20; t++) {
    if (healthy === 'qrst' && !V.some((v) => t > v.on && t < v.repEnd + 30)) continue;
    const d = 10 * (out[i][t] - ecg[i][t]); if (d !== d) continue;
    s += d * d; n++; if (Math.abs(d) > Math.abs(mx)) { mx = d; w = `${LH.LEADS[i]} at ${t}`; }
  }
  console.log(`${name.padEnd(32)} ${String(B.length).padStart(3)} / ${String(V.length).padEnd(3)} QRS ${off.length ? `${Math.min(...off).toFixed(0)} to ${Math.max(...off).toFixed(0)} ms` : '–'}`.padEnd(66) + (n ? `typical ${Math.sqrt(s / n).toFixed(2)} mm, largest ${mx.toFixed(1)} mm (${w})` : 'nothing laid') + (healthy ? (Math.sqrt(s / n) > (healthy === 'all' ? 0.25 : 0.8) ? '  <<<' : '') : ''));
  if (process.env.IMG) fs.writeFileSync(path.join(process.env.IMG, `${q}.json`), JSON.stringify({ name, ecg: ecg.map((b) => Array.from(b.subarray(a, END), (x) => +x.toFixed(3))), out: out.map((b) => Array.from(b.subarray(a, END), (x) => (x === x ? +x.toFixed(3) : null))) }));
});
