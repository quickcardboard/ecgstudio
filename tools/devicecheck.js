// Pacemaker timing check (pacemaker module): textbook cases run through the engine with src/device.js; each reports what
// the timing produced against what it should produce, and saves its 10 s ECG with the device's markers for drawing.
//   node tools/devicecheck.js [items.json]       (items: the reading-batch format, plus markers: [[ms, code]])
const fs = require('fs'), path = require('path'), R = path.resolve(__dirname, '..') + '/';
const LH = require(R + 'src/engine.js'), Device = require(R + 'src/device.js');
const ho = LH.hypertrophyOptions({}); const A = new LH.Anatomy(JSON.parse(fs.readFileSync(R + 'src/anatomy.json')), ho.anatomy);
const M = new LH.Model(A, ho.params), L12 = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

const CASES = [
  { name: 'DDD, sinus 50, complete heart block: AV sequential pacing at 60', sinus: 50, chb: true, dev: { mode: 'DDD' },
    expect: (r) => near(r.vRate, 60, 2) && r.c.AP > 8 && r.c.VP > 8 && r.c.AS === 0 && r.c.AR === 0 },
  { name: 'DDD, sinus 80, complete heart block: tracking (AS–VP 150 ms)', sinus: 80, chb: true, dev: { mode: 'DDD' },
    expect: (r) => near(r.vRate, 80, 2) && r.c.AS > 10 && r.c.AP === 0 && near(r.asvp, 150, 5) && r.c.AR === 0 },
  // (P–P 428 ms: each tracked AV delay stretches 34 ms to hold the upper rate; the second's 184 ms + PVARP 250 exceeds 428, so
  // the third P falls in PVARP: 3:2 pacemaker Wenckebach, ~93/min)
  { name: 'DDD, sinus 140, complete heart block: upper-rate Wenckebach (upper tracking rate 130)', sinus: 140, chb: true, dev: { mode: 'DDD' },
    expect: (r) => r.vRate < 130 && r.c.AR > 0 && r.asvpMax > r.asvpMin + 25 },
  { name: 'DDD, sinus 165, complete heart block: 2:1 block (P–P inside the total atrial refractory period, 400 ms)', sinus: 165, chb: true, dev: { mode: 'DDD' },
    expect: (r) => near(r.vRate, 82, 4) && near(r.c.AR, r.c.AS, 2) },
  { name: 'DDD, sinus 72, normal conduction: sensed and conducted (no pacing)', sinus: 72, dev: { mode: 'DDD' },
    expect: (r) => r.c.AP === 0 && r.c.VP === 0 && r.c.AS > 8 && r.c.VS > 8 && r.c.AR === 0 },
  { name: 'VVI 60, sinus 72, normal conduction: inhibited', sinus: 72, dev: { mode: 'VVI' },
    expect: (r) => r.c.VP === 0 && r.c.VS > 8 },
  { name: 'VVI 60, complete heart block: ventricular pacing at 60', sinus: 72, chb: true, dev: { mode: 'VVI' },
    expect: (r) => near(r.vRate, 60, 2) && r.c.VP > 8 },
  { name: 'AAI 60, sinus 50: atrial pacing at 60, conducted', sinus: 50, dev: { mode: 'AAI' },
    expect: (r) => near(r.vRate, 60, 2) && r.c.AP > 8 && r.c.AR === 0 },
  { name: 'DDDR, sinus 50, complete heart block, full activity: paced at the upper sensor rate (120)', sinus: 50, chb: true, dev: { mode: 'DDDR' }, activity: 1,
    expect: (r) => near(r.vRate, 120, 3) && r.c.AP > 15 },
  { name: 'DDD, atrial fibrillation, complete heart block: mode switch to DDI, ventricular pacing at 60', af: true, chb: true, dev: { mode: 'DDD' },
    expect: (r) => r.switched && near(r.vRate, 60, 3) },   // (the switch comes ~2 s after the device is on: before the strip)
  // (the spikes do not capture: the 32/min escape comes through, each sensed escape resets the VVI timer, and a spike follows it
  // 1 s later)
  // (the far-field R peaks ~105 ms after a ventricular pulse, inside the nominal 150 ms PVAB; at the appendage it is 0.39 mV,
  // below the 0.5 mV sensitivity. Atrial sensitivity 0.25 mV (as for sensing AF) with PVAB 60 ms: sensed in PVARP after every
  // pulse (AR), the device counts two atrial events per cycle and switches mode)
  { name: 'DDD, atrial sensitivity 0.25 mV, PVAB 60 ms, sinus 95, complete heart block: far-field R oversensing, inappropriate mode switch', sinus: 95, chb: true, dev: { mode: 'DDD', aSens: 0.25, pvab: 60 },
    expect: (r) => r.c.AR > 4 && r.anyMS },
  { name: 'DDD, nominal atrial sensitivity 0.5 mV, PVAB 60 ms, sinus 95, complete heart block: far-field R below sensitivity, no oversensing', sinus: 95, chb: true, dev: { mode: 'DDD', pvab: 60 },
    expect: (r) => r.c.AR === 0 && !r.anyMS },
  { name: 'AAI 60, sinus 50, atrial lead on the lateral wall: atrial pacing at 60', sinus: 50, dev: { mode: 'AAI', aLead: 'raLateral' },
    expect: (r) => near(r.vRate, 60, 2) && r.c.AP > 8 && r.c.AR === 0 },
  { name: 'AAI 60, sinus 50, atrial lead low septal: atrial pacing at 60 (P negative inferiorly), no far-field sensing', sinus: 50, dev: { mode: 'AAI', aLead: 'raLowSeptal' },
    expect: (r) => near(r.vRate, 60, 2) && r.c.AP > 8 && r.c.AR === 0 },
  { name: 'VVI 60, output 0.5 V (threshold 0.75 V), complete heart block: loss of capture', sinus: 72, chb: true, dev: { mode: 'VVI', vOutput: { volts: 0.5, pw: 0.4 } },
    expect: (r) => r.c.VP >= 4 && r.captured === 0 && r.c.VS > 0 },
  // (CRT, the author 2026-12-17: a CRT candidate, LBBB with first-degree AV block, tracked with a short sensed AV delay; the
  // LV lead in the lateral vein: both ventricles paced each beat, the LV free wall no longer late against the septum,
  // 43 ms in the LBBB)
  { name: 'CRT: DDD, sensed AV 100 ms, LBBB and first-degree AV block, sinus 70: biventricular pacing (RV apex + LV lateral vein)', sinus: 70, lbbb: true, first: true, dev: { mode: 'DDD', sav: 100, pav: 130, lvLead: 'lvLateral' },
    expect: (r) => r.c.VP > 8 && r.c.VS === 0 && r.lvPaced >= r.c.VP && Math.abs(r.dys) < 15 },
];
// (LV dyssynchrony: the mean activation of the LV free wall, |rotational UVC| > 1.4, minus the septum's, < 0.5, last beat)
function dysync(S) {
  const vl = S.log.vent[S.log.vent.length - 1]; let fw = 0, nf = 0, se = 0, ns = 0;
  for (let c = 0; c < M.nVox; c++) { if (A.label[c] !== LH.LAB.LV || M.kind[c] !== LH.KIND.VENT || S.tAct[c] < vl.on - 1) continue; const ph = Math.abs(A.phi[c]); if (ph > 1.4) { fw += S.tAct[c]; nf++; } else if (ph < 0.5) { se += S.tAct[c]; ns++; } }
  return Math.round(fw / nf - se / ns);
}
const near = (x, y, tol) => Math.abs(x - y) <= tol;

const items = []; let pass = 0;
for (const k of CASES) {
  const S = new LH.Sim(M, { seed: 1 }); S.setRate(k.sinus || 72);
  if (k.chb) S.setBlock('HIS', 'complete');
  if (k.lbbb) S.setBlock('LBB', 'complete'); if (k.first) S.setBlock('AVN', 'first');
  if (k.af) S.startArrhythmia('af');
  S.run(500);
  const dev = new Device(S, k.dev); S.device = dev; if (k.activity) dev.setActivity(k.activity);
  const rec = [], egA = [], egV = []; let on = false; S.onSample((t, v) => { if (on) rec.push(Array.from(v)); if (on) { egA.push(dev.egm.A.shown); egV.push(dev.egm.V.shown); } });
  S.run(4500); on = true; const t0 = S.t; const m0 = dev.markers.length, c0 = { ...dev.counters }; const stim0 = S.stimLog.length;
  S.run(10000);
  const mk = dev.markers.filter((x) => x.t >= t0 && x.t < t0 + 10000), c = {};
  for (const code of ['AS', 'AP', 'AR', 'VS', 'VP', 'VR', 'MS']) c[code] = mk.filter((x) => x.code === code).length;
  const V = S.log.vent.filter((v) => v.on >= t0), vRate = V.length > 1 ? Math.round(60000 / ((V[V.length - 1].on - V[0].on) / (V.length - 1))) : 0;
  const asvps = []; for (let i = 0; i < mk.length - 1; i++) if (mk[i].code === 'AS' && mk[i + 1].code === 'VP') asvps.push(mk[i + 1].t - mk[i].t);
  const paced = S.stimLog.filter((x) => x.paced && x.t >= t0 && x.kind === 'ventricle');
  const r = { vRate, c, asvp: asvps.length ? Math.round(asvps.reduce((a, b) => a + b, 0) / asvps.length) : null, asvpMin: Math.min(...asvps), asvpMax: Math.max(...asvps),
    captured: S.stimLog.filter((x) => x.t >= t0 && x.paced && x.captured).length, lvPaced: k.dev.lvLead ? S.stimLog.filter((x) => x.t >= t0 && x.cell === M.leadSites()[k.dev.lvLead].tip).length : 0, dys: dysync(S), anyMS: dev.markers.some((x) => x.code === 'MS'), switched: dev.markers.some((x) => x.code === 'MS') && dev.switched };
  const ok = k.expect(r); if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${k.name}\n     ventricular ${vRate}/min${r.switched ? ' | mode switched to ' + dev.mode() : ''} | markers ${Object.entries(c).filter(([, n]) => n).map(([a, n]) => `${a} ${n}`).join(', ')}${asvps.length ? ` | AS–VP ${Math.round(r.asvpMin)}–${Math.round(r.asvpMax)} ms` : ''}`);
  const b64 = (a) => Buffer.from(new Int16Array(a).buffer).toString('base64');
  const leads = L12.map((n) => { const ki = LH.LEADS.indexOf(n), x = []; for (let i = 0; i < 2500; i++) x.push(Math.max(-32000, Math.min(32000, Math.round(rec[i * 4][ki] * 1000)))); return b64(x); });
  // (the EGMs as shown, 1 kHz, µV: the channels the mode uses)
  const bm = Device.MODES[dev.baseMode()], used = bm.pace + bm.sense, eg = (a) => b64(a.slice(0, 10000).map((x) => Math.max(-32000, Math.min(32000, Math.round(x * 1000)))));
  items.push({ title: k.name, hz: 250, leads, markers: mk.map((x) => [x.t - t0, x.code]), egm: { hz: 1000, A: used.includes('A') ? eg(egA) : null, V: used.includes('V') ? eg(egV) : null } });
}
console.log(`\n${pass} of ${CASES.length} pass`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(items));
