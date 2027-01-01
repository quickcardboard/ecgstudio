// ECG Studio Training: live question generator.
// Builds a random scenario (a rhythm plus 0–4 abnormalities that stay visible together), runs it on the
// engine, records 10 s of 12-lead ECG, reads it blind (tools/reader.js beat read, tools/rhythmread.js
// rhythm read) and keeps it only when the reading matches the scenario: the answer key is then built
// from the scenario and the reading (true extra findings the reader makes become optional).
// Runs in the training page's worker and in Node (tools/trainlive.js).
//   const G = TrainGen(LH, { read, readRhythm }); G.make({ target, focus, seed }) → item or null
(function (root) {
  'use strict';
  const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  const ELECTRODES = ['RA', 'LA', 'LL', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  // artifact size at level 1, the most an ECG gets, on its electrode (mV): tremor RMS, wander peak, mains peak. Set by
  // the author from galleries of one ECG at rising strength: the last level still readable.
  const ART_MAX = { tremor: 0.12, wander: 1.2, mains: 0.18 };
  const SETTLE = 4000, STRIP = 10000, TWIN_STRIP = 6000, HZ = 250;   // (a twin is only read for its median beat)
  const SKILLS = ['rhythm', 'conduction', 'ischemia', 'conditions'];
  const RL = { septal: ['V1', 'V2'], anterior: ['V3', 'V4'], lateral: ['I', 'aVL', 'V5', 'V6'], inferior: ['II', 'III', 'aVF'] };
  const territory = (t) => (t === 'lowLateral' || t === 'highLateral' ? 'lateral' : RL[t] ? t : null);
  const SINUS = ['sinus', 'sinusBrady', 'sinusTachy'];

  // ---------------------------------------------------------------- rhythms
  // pRhythm: P waves conducted 1:1 (P-wave findings allowed); open: other findings allowed;
  // read: does the blind rhythm reading match; rating: difficulty added to the item rating
  const RHYTHMS = {
    sinus: { w: 8, rate: [62, 95], pRhythm: true, open: true, rating: 0, read: (r) => /^sinus (rhythm|bradycardia|tachycardia)$/.test(r) },
    sinusBrady: { w: 2, rate: [44, 55], pRhythm: true, open: true, rating: 20, read: (r) => /^sinus (rhythm|bradycardia)$/.test(r) },
    // respiratory sinus arrhythmia: a P before every QRS, the RR rising and falling with breathing (≥ 120 ms apart);
    // answered as sinus arrhythmia, with sinus rhythm partly correct
    sinusArr: { w: 1.2, open: true, pRhythm: true, rating: 60, rate: [55, 85], alt: ['sinus'], notWith: ['peri', 'bae'],
      start: (S, rec) => S.setSinusArrhythmia({ amp: rec.sa[0], period: rec.sa[1] }), read: (r) => /sinus/.test(r) },
    // (with first-degree block, WPW or a bundle branch block the P can sit on the previous T: allowed, and SVT is accepted too)
    sinusTachy: { w: 2, rate: [106, 125], pRhythm: true, open: true, rating: 20, notWith: ['peri', 'bae'], read: (r) => /^sinus (rhythm|tachycardia)$/.test(r) },
    // (AF rate bands, targets: slow 15%, controlled 50%, rapid ventricular response 35%; the engine's response meets the
    // setting within a few beats/min up to ~120, and tops out near 155–160: 130 → ~126, 150 → ~142, 170 → ~156)
    af: { w: 5, open: true, rating: 60, rate: [60, 150], rateBands: [[42, 58, 0.15], [60, 105, 0.5], [130, 170, 0.35]], vLink: true, link: 'a=af', struct: 'fib', start: (S, rec) => { S.setAtrialFibrosis(true); S.run(2000); S.startArrhythmia('af'); S.setVentricularResponse(rec.rate); },   // (AF on its substrate, as in the app)
    read: (r) => r === 'atrial fibrillation' },
    // (the author, 2026-11-18: no electrolyte change with flutter (U waves, flat or peaked T waves blur the sawtooth), and the
    // blind rhythm read must see flutter (gateRead), so a strip whose sawtooth reads as sinus or AF is not shown)
    flutter: { w: 2.5, open: true, gateRead: true, strictRead: true, notWith: ['oldmi', 'recent', 'hyper', 'narrow', 'multinarrow', 'nsstt', 'wellensA', 'wellensB', 'hyperK', 'hyperK2', 'hypoK', 'hypoCa', 'hyperCa', 'hypothermia'],   // (flutter waves sit on the ST segment)
      rating: 150, rate: [60, 150], vLink: true, link: 'a=flutter',   // (above ~115/min the response is 2:1: flutter waves hidden in the QRS/T)
      start: (S, rec) => { S.run(2000); S.startArrhythmia('flutter'); S.run(3000); S.setVentricularResponse(rec.rate); }, read: (r) => r === 'atrial flutter' },
    // irregular flutter (variable block): the conduction ratio changes beat by beat (2:1–4:1); answered as flutter, with
    // AF as partly correct (an irregular response hides the regular sawtooth less clearly)
    flutterVar: { w: 0.8, open: true, gateRead: true, strictRead: true, notWith: ['oldmi', 'recent', 'hyper', 'narrow', 'multinarrow', 'nsstt', 'wellensA', 'wellensB', 'hyperK', 'hyperK2', 'hypoK', 'hypoCa', 'hyperCa', 'hypothermia'], rating: 190, rate: [80, 120],
      variable: [[2, 4], [2, 3, 4], [2, 3]], vLink: true, link: 'a=flutter', key: 'flutter', alt: ['af'],
      start: (S, rec) => { S.run(2000); S.startArrhythmia('flutter'); S.run(3000); S.setVentricularResponse(rec.rate, { variable: rec.fv }); }, read: (r) => r === 'atrial flutter' },
    // multifocal atrial tachycardia: four atrial foci taking turns (±25% cycle), so ≥ 3 P shapes with varying PR and RR;
    // the blind rhythm read must see it (gateRead), and the P waves must be visible
    // WAP/MAT: below 100/min a wandering atrial pacemaker, above it multifocal atrial tachycardia (key: 'wap' or 'mat', both
    // accepted at 95–105). Gated on the engine's own record (≥ 3 different foci fired in the strip, P waves visible), not on
    // the blind rhythm read, which can take MAT for AF.
    mat: { w: 1, open: true, pVisible: true, foci: true, rating: 170, rate: [70, 130], link: 'a=mat', start: (S, rec, M, h) => { S.run(2000); S.startArrhythmia('mat', { cells: h.matFoci(M) }); }, read: (r) => /multifocal|wandering/.test(r) },
    avnrt: { w: 1.5, tachy: true, rating: 180, link: 'a=avnrt', alt: ['svt', 'flutter', 'avrt'], induce: 'avnrt', read: (r) => r.startsWith('AVNRT') },
    avrt: { w: 0.8, tachy: true, rating: 220, link: 'a=avrt', alt: ['svt', 'flutter', 'avnrt'], induce: 'avrt', read: (r) => r.startsWith('AVRT') },
    // (Round 66: the blind read must see the Wenckebach pattern; a proximal RCA infarct slowing the node turned one into a
    // steady first-degree block)
    // (2026-11-19, the AV conduction sliders: each AV block is a graded AV node or His–Purkinje disease (avSev: the sites and
    // severity range) at a random sinus rate, the degree emerging as in the simulator; every one gated on the blind rhythm
    // read so the key is what the strip shows. block stays for the P-visibility checks)
    // (Wenckebach lies on a diagonal: the faster the rate the milder the node that gives it; measured on the gate, it passes at
    // about 0.66 at 65/min, 0.58 at 75, 0.50 at 95: avSevAt sets the severity from the rate, ± 0.03)
    mobitz1: { w: 2, open: true, gateRead: true, avPattern: 'mobitz1', rating: 150, rate: [62, 98], avSev: [['AVN', 0.45, 0.72]], avSevAt: (rate) => 0.66 - 0.0053 * (rate - 65), block: ['AVN', 'wenckebach'], read: (r) => /Mobitz I \(/.test(r) },
    mobitz2: { w: 0.5, open: true, gateRead: true, avPattern: 'mobitz2', rating: 180, rate: [60, 95], avSev: [['HIS', 0.35, 0.72]], block: ['HIS', 'mobitz2', { n: 4 }], read: (r) => /Mobitz II /.test(r) },
    avb2to1: { w: 0.6, open: true, gateRead: true, avPattern: '2:1', rating: 200, rate: [60, 85], avSev: [['AVN', 0.76, 0.88], ['HIS', 0.82, 0.9]], block: ['AVN', 'two-to-one'], read: (r) => /2:1 AV block/.test(r) },
    // (the atrial rate must not be a whole or half multiple of the 48/min junctional escape: at 72 or 96 the P waves
    // fall in the same places beat after beat instead of marching through)
    // (complete block at the AV node: a narrow junctional escape at 48/min; in the His bundle: a wide ventricular escape at 32/min)
    // (escRateBy: the escape's rate by the block's site, the textbook ranges (the author, 2026-12-12: it was always 48 or 32):
    // junctional below an AV node block, ventricular below a His block)
    chb: { w: 0.9, open: true, gateRead: true, rating: 120, rate: [60, 100], avSev: [['AVN', 1, 1], ['HIS', 1, 1]], escRateBy: { AVN: [40, 60], HIS: [25, 40] }, rateOk: (x, esc = 48) => ![1, 1.5, 2, 2.5, 3].some((q) => Math.abs(x / esc - q) < 0.04 * q), block: ['AVN', 'complete'], read: (r) => /complete AV block/.test(r) },
    // complete AV block under AF or flutter (the author, 2026-12-30: any underlying rhythm under an escape): no P waves to march through, the clue is a slow, regular
    // QRS under a fibrillating or fluttering baseline. above: the atrial rhythm, the key's second one (key.under): both are asked, each half of the rhythm's share
    afChb: { w: 0.2, above: 'af', rating: 260, avSev: [['AVN', 1, 1], ['HIS', 1, 1]], escRateBy: { AVN: [40, 58], HIS: [28, 40] }, key: 'chb', link: 'a=af', struct: 'fib', start: (S) => { S.setAtrialFibrosis(true); S.run(2000); S.startArrhythmia('af'); }, read: () => true },
    flutterChb: { w: 0.15, above: 'flutter', rating: 280, avSev: [['AVN', 1, 1], ['HIS', 1, 1]], escRateBy: { AVN: [40, 58], HIS: [28, 40] }, key: 'chb', link: 'a=flutter', start: (S) => { S.run(2000); S.startArrhythmia('flutter'); S.run(3000); }, read: () => true },
    // an AV block under a low atrial focus (the author, 2026-12-30): the P waves inverted in II, III and aVF, and some of them not conducted. The severity for the
    // pattern lies on the same diagonal as Mobitz I's in sinus rhythm; atrial tachycardia with 2:1 block, the classic one, is answered as every 2:1 block (Mobitz II), Mobitz I as right
    ectMobitz1: { w: 0.35, above: 'ectopicAtrial', avPattern: 'mobitz1', rating: 230, rate: [65, 92], avSev: [['AVN', 0.45, 0.72]], avSevAt: (rate) => 0.66 - 0.0053 * (rate - 65), block: ['AVN', 'wenckebach'], key: 'mobitz1', link: 'a=ectopic',
      start: (S, rec, M) => { S.run(2000); S.startArrhythmia('ectopic', { cell: atrialFocusCell(M, 'ra') }); S.setRate(rec.rate); }, read: () => true },
    atBlock: { w: 0.35, above: 'atrialTach', avPattern: '2:1', rating: 260, rate: [122, 150], avSev: [['AVN', 0.5, 0.6]], block: ['AVN', 'two-to-one'], key: 'mobitz2', link: 'a=ectopic',
      start: (S, rec, M) => { S.run(2000); S.startArrhythmia('ectopic', { cell: atrialFocusCell(M, 'ra') }); S.setRate(rec.rate); }, read: () => true },
    vt: { w: 1.2, tachy: true, rating: 120, link: 'a=vt', vt: true, read: (r) => r === 'ventricular tachycardia' },
    // torsades de pointes (Round 53): polymorphic VT, the QRS axis twisting (a focus moving around the LV each beat)
    tdp: { w: 0.3, tachy: true, rating: 180, link: 'a=tdp', poly: true, start: (S) => { S.run(2000); S.startArrhythmia('tdp'); }, read: (r) => /ventricular/.test(r) },
    vf: { w: 0.8, tachy: true, rating: 40, link: 'a=vf', vf: true, start: (S) => { S.run(2000); S.startArrhythmia('vf'); }, read: (r) => r === 'ventricular fibrillation' },
    // sinus arrest for the whole strip with an escape rhythm: junctional (narrow, retrograde P hidden after the QRS)
    // or ventricular (block in the His bundle below it: wide); naming the sinus pause is true but not required
    // ectopic atrial rhythm and atrial tachycardia (Round 66): a low right-atrial focus (the simulator's "Ectopic atrial
    // rhythm"), P inverted in II, III and aVF before every QRS; the blind rhythm read must see it
    ectopicAtrial: { w: 0.7, open: true, pRhythm: true, gateRead: true, rating: 130, rate: [62, 95], link: 'a=ectopic', notWith: ['rae', 'lae', 'bae', 'wpw', 'peri'],
      start: (S, rec, M) => { S.run(2000); S.startArrhythmia('ectopic', { cell: atrialFocusCell(M, rec.focus) }); S.setRate(rec.rate); }, read: (r) => /ectopic atrial/.test(r), atrialFoci: ['ra', 'ra', 'la'] },
    atrialTach: { w: 0.6, open: true, pRhythm: true, gateRead: true, rating: 170, rate: [112, 150], link: 'a=ectopic', alt: ['svt'], notWith: ['rae', 'lae', 'bae', 'wpw', 'peri'],
      start: (S, rec, M) => { S.run(2000); S.startArrhythmia('ectopic', { cell: atrialFocusCell(M, rec.focus) }); S.setRate(rec.rate); }, read: (r) => /ectopic atrial|atrial tachycardia/.test(r) },   // (no left-atrial focus: at 112–150/min its P sits on the T)
    junctional: { w: 0.8, open: true, noP: true, notWith: ['lbbb', 'rbbb', 'nsstt'],   // (a wide QRS would pass for a ventricular escape; the retrograde P sits on the ST-T)
      rating: 140, block: ['SAN', 'arrest'], optional: ['sinusArrest'], read: () => true, escRate: [41, 59], escLim: [40, 60] },
    // accelerated junctional rhythm (the author, 2026-11-25: the faster escapes of the simulator's escape sliders): the same
    // junctional focus at 65–100/min, faster than an escape and below a tachycardia; a junctional escape rhythm partly right
    accelJunctional: { w: 0.5, open: true, noP: true, notWith: ['lbbb', 'rbbb', 'nsstt'], rating: 170, block: ['SAN', 'arrest'], optional: ['sinusArrest'], read: () => true,
      escRate: [65, 100], escLim: [60, 105], alt: ['junctional'] },
    // (2026-11-18, the author: the escape rate varies, 40–60 junctional and 20–40 ventricular, and the ventricular escape
    // comes from one of five sites, each with its own QRS shape: escapeCell)
    idioventricular: { w: 0.5, noP: true, wide: true, rating: 160, block: ['SAN', 'arrest'], block2: ['HIS', 'complete'], optional: ['sinusArrest'], read: () => true, escRate: [22, 38], escLim: [20, 40], escFoci: ['rv', 'apex'] },
    // (escape foci: the right ventricle and the apex only, the author 2026-12-08: the fascicular sites (lpf, laf) give a
    // narrow-looking QRS with an rsR′ in V1 and the lateral LV wall an M-shaped V1, both read as RBBB)
    // accelerated idioventricular rhythm (AIVR): the ventricular focus at 50–100/min, from the same sites; an
    // idioventricular rhythm partly right
    aivr: { w: 0.4, noP: true, wide: true, rating: 190, block: ['SAN', 'arrest'], block2: ['HIS', 'complete'], optional: ['sinusArrest'], read: () => true, escRate: [50, 100], escLim: [45, 105],
      escFoci: ['rv', 'apex'], alt: ['idioventricular'] },
    // no escape at all (the author: sinus arrest with the escapes off): asystole, a flat line; P-wave asystole (ventricular
    // standstill): complete block with P waves and no escape
    asystole: { w: 0.15, noQrs: true, vf: true, tachy: true, rating: 60, block: ['SAN', 'arrest'], escOff: true, optional: ['sinusArrest'], read: () => true },
    // pacemakers (Round 74, the author: normal pacing and its failures; src/device.js steps with the engine, Device.STRIPS holds
    // the settings and the lead faults). pace: the strip; low: the lower rate; chb: over a complete His block; fail: the finding,
    // asked when the engine's own pulses show it (paceRead). Answered on their own: no other abnormality is added
    paceA: { w: 0.4, pace: 'atrial', low: [60, 80], rate: [44, 52], rating: 90, key: 'apaced', alt: ['sinus', 'avpaced'], read: () => true },
    paceV: { w: 0.6, pace: 'ventricular', chb: true, low: [60, 80], rate: [70, 95], rating: 60, key: 'vpaced', alt: ['chb', 'avpaced'], read: () => true },
    paceAV: { w: 0.6, pace: 'dual', chb: true, low: [60, 80], rate: [42, 50], rating: 100, key: 'avpaced', alt: ['vpaced', 'apaced'], read: () => true },
    // (P waves sensed, each followed by a ventricular pulse: named for its ventricular pacing; dual chamber pacing is as right)
    paceTrack: { w: 0.5, pace: 'dual', chb: true, low: [50, 50], rate: [62, 92], rating: 130, key: 'vpaced', same: ['avpaced'], alt: ['sinus'], read: () => true },
    paceNoCap: { w: 0.35, pace: 'noCapture', chb: true, low: [60, 80], rate: [70, 95], rating: 230, key: 'vpaced', alt: ['chb'], fail: 'noCapture', read: () => true },
    paceNoCapD: { w: 0.35, pace: 'noCaptureDual', chb: true, low: [50, 50], rate: [66, 90], rating: 250, key: 'vpaced', same: ['avpaced'], alt: ['chb', 'sinus'], fail: 'noCapture', read: () => true },
    paceUnder: { w: 0.6, pace: 'undersensing', low: [60, 60], rate: [66, 82], rating: 300, key: 'sinus', same: ['vpaced'], fail: 'undersensing', read: () => true },
    paceOver: { w: 0.5, pace: 'oversensing', chb: true, low: [65, 80], rate: [70, 95], rating: 330, key: 'vpaced', alt: ['chb'], fail: 'oversensing', read: () => true },
    standstill: { w: 0.25, noQrs: true, vf: true, tachy: true, rating: 120, block: ['HIS', 'complete'], escOff: true, rate: [60, 90], read: () => true, alt: ['asystole', 'chb'] },
  };
  // the focus of the atrial rhythms: the right-atrial cell nearest the AV node at least ECT_MM from it (low in the right
  // atrium, so the P is inverted in II, III and aVF; far enough for a normal PR)
  let ECT_MM = 38;
  const lowAtrialCell = (M) => {
    const a0 = M.avn[0], A = M.A; let c = -1, best = Infinity;
    for (let q = 0; q < M.nVox; q++) {
      if (M.kind[q] !== 1 || A.label[q] !== 4) continue;
      const d = Math.hypot(M.x[q] - M.x[a0], M.y[q] - M.y[a0], M.z[q] - M.z[a0]);
      if (d >= ECT_MM && d < best) { best = d; c = q; }
    }
    return c;
  };
  // the left-atrial focus (Training, 2026-11-18): the LA appendage. In this heart it gives the high left-atrial pattern: P
  // inverted in I and aVL, upright in V1 and in II, III, aVF (measured: I −0.7, aVL −1.3, II +1.4, V1 +0.7 mm; PR ~190 ms)
  const leftAtrialCell = (M) => M.A.nearest(M.A.landmarks.LAA.c, (c) => M.A.label[c] === 3 && M.kind[c] === 1 && !M.seg[c]);
  const atrialFocusCell = (M, f) => (f === 'la' ? leftAtrialCell(M) : lowAtrialCell(M));
  // ventricular escape sites: the left posterior fascicle (the engine's own, 30% along it), the left anterior fascicle
  // (half way), and the muscle of the RV free wall, the LV lateral wall and the LV apex (mid-wall)
  function escapeCell(M, f) {
    const A = M.A, V = (c) => M.kind[c] === 2, best = (ok, cost) => { let c0 = -1, b = Infinity; for (let c = 0; c < M.nVox; c++) if (V(c) && ok(c)) { const x = cost(c); if (x < b) { b = x; c0 = c; } } return c0; };
    const ang = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));
    if (f === 'laf') return M.laf[Math.floor(M.laf.length * 0.5)];
    if (f === 'rv') return best((c) => A.label[c] === 2 && !A.endo[c] && !A.epi[c], (c) => Math.abs(A.zuvc[c] - 0.5) * 100 + ang(A.phi[c], Math.PI));
    if (f === 'lvLat') return best((c) => A.label[c] === 1 && !A.endo[c] && !A.epi[c], (c) => Math.abs(A.zuvc[c] - 0.55) * 100 + ang(A.phi[c], Math.PI) * 10);
    if (f === 'apex') return best((c) => A.label[c] === 1 && !A.endo[c] && !A.epi[c], (c) => A.zuvc[c] * 100 + Math.abs(A.phi[c]) * 0.1);
    return M.ventEscapeCell;
  }
  const RHYTHM_LINE = {
    sinus: 'Regular, a P before every QRS at a normal rate: sinus rhythm.',
    sinusBrady: 'A P before every QRS, rate under 60: sinus bradycardia.',
    sinusTachy: 'A P before every QRS, rate over 100: sinus tachycardia.',
    sinusArr: 'A normal P before every QRS with a constant PR, but the RR lengthens and shortens gradually with breathing (more than 120 ms apart): sinus arrhythmia, a normal finding.',
    ectopicAtrial: 'A P before every QRS but inverted in II, III and aVF (a low atrial focus), rate under 100: ectopic atrial rhythm.',
    atrialTach: 'Regular, rate over 100, an abnormal P (inverted in II, III and aVF) before every QRS: atrial tachycardia.',
    af: 'Irregularly irregular, no P waves: atrial fibrillation.',
    mat: 'Irregular, rate over 100, at least three different P-wave shapes with varying PR: multifocal atrial tachycardia.',
    wap: 'Irregular, rate under 100, at least three different P-wave shapes with varying PR: wandering atrial pacemaker (the slow form of MAT).',
    flutter: 'Sawtooth flutter waves at about 300/min, a fixed share of them conducted: atrial flutter.',
    flutterVar: 'Sawtooth flutter waves at about 300/min with a conduction ratio that changes from beat to beat, so the rhythm is irregular: atrial flutter with variable block. The regular sawtooth tells it from AF.',
    flutter21: 'Regular narrow tachycardia near 150 with flutter waves hidden in the QRS and T: atrial flutter with 2:1 conduction. Without visible flutter waves it cannot be told from other SVTs, so SVT and AVNRT count too.',
    avnrt: 'Regular narrow tachycardia under 200 with no visible P: AVNRT.',
    avrt: 'Regular narrow tachycardia above 200 with no visible P: AVRT, not AVNRT.',
    mobitz1: 'PR lengthens beat by beat until a P is not conducted: Mobitz I.',
    mobitz2: 'Constant PR, then a P suddenly not conducted: Mobitz II.',
    avb2to1: 'Every second P is not conducted: 2:1 AV block. 2:1 conduction cannot tell Mobitz I from II, so it is named as the more dangerous one: Mobitz II.',
    chb: 'P waves march through at their own rate, unrelated to a slow regular escape: complete AV block.',
    vt: 'Regular broad-complex tachycardia without related P waves: ventricular tachycardia.',
    tdp: 'Broad-complex tachycardia whose QRS axis twists around the baseline, the complexes growing and shrinking in spindles: torsades de pointes (polymorphic VT on a long QT).',
    vf: 'Chaotic, irregular deflections with no identifiable QRS complexes: ventricular fibrillation. Defibrillate.',
    junctional: 'No P waves before the QRS (sinus arrest); regular narrow QRS at 40–60/min: junctional escape rhythm.',
    idioventricular: 'No P waves (sinus arrest); regular wide QRS at 20–40/min: ventricular escape (idioventricular) rhythm.',
    accelJunctional: 'No P waves before the QRS; regular narrow QRS at 60–100/min, faster than a junctional escape: accelerated junctional rhythm.',
    aivr: 'No P waves; regular wide QRS at 50–100/min, faster than a ventricular escape and slower than VT: accelerated idioventricular rhythm (AIVR).',
    asystole: 'A flat line: no P waves and no QRS complexes (sinus arrest with no escape rhythm): asystole. Check the leads and the gain, then start CPR.',
    paceA: 'A spike before every P wave, each conducted to a narrow QRS: atrial paced rhythm.',
    paceV: 'A spike before every QRS, which is wide (the right ventricle is paced first); P waves march through at their own rate: ventricular paced rhythm.',
    paceAV: 'Two spikes in every beat, one before the P wave and one before the wide QRS: dual chamber (AV sequential) paced rhythm.',
    paceTrack: 'The patient\'s own P waves, each followed by a spike and a wide QRS at a constant interval: a dual chamber pacemaker sensing the atrium and pacing the ventricle (atrial-sensed, ventricular paced rhythm).',
    paceNoCap: 'Spikes at a regular rate, the captured ones followed by a wide QRS: ventricular paced rhythm.',
    paceNoCapD: 'P waves followed by a spike, the captured ones by a wide QRS: a dual chamber pacemaker sensing the atrium and pacing the ventricle.',
    paceUnder: 'A P before every narrow QRS: sinus rhythm, with ventricular pacemaker spikes that take no notice of it.',
    paceOver: 'Spikes with wide QRS complexes, interrupted by pauses: ventricular paced rhythm.',
    standstill: 'P waves march on, but no QRS follows any of them and no escape rhythm takes over: ventricular standstill (P-wave asystole), complete AV block with no escape. Start CPR and pace.',
  };

  // ---------------------------------------------------------------- abnormalities
  // group: one per group; excl: groups it cannot be combined with (they hide each other);
  // needP: needs a 1:1 P-wave rhythm; dx: the reader's word for it
  // advanced findings (adv: a rating): below it in the finding's skill the finding may appear but is not asked (no miss
  // for leaving it out; credited when named). Wellens, hypothermia's Osborn waves, a STEMI read through LBBB
  // (Sgarbossa), and hypo- and hypercalcemia (interval-only changes)
  const ADV = 1700;
  let HYPER_SHAPE = true;   // (the hyperacute T shape gate, Meyers et al. 2025; tools can turn it off to compare)
  const MI_SITES = {
    pLAD: { f: (b) => b.LAD[0], name: 'proximal LAD', ste: { req: ['anterior'], ok: ['septal', 'lateral'] }, q: { req: ['anterior'], ok: ['septal', 'lateral'] } },
    mLAD: { f: (b) => b.LAD[Math.round(b.LAD.length * 0.22)], name: 'mid LAD', ste: { req: ['anterior'], ok: ['septal', 'lateral'] }, q: { req: ['anterior'], ok: ['septal', 'lateral'] } },
    pRCA: { f: (b) => b.RCA[0], name: 'proximal RCA', ste: { req: ['inferior'], ok: ['septal'] }, q: { req: ['inferior'], ok: ['septal'] } },
    mRCA: { f: (b) => b.RCA[Math.round(b.RCA.length * 0.45)], name: 'mid RCA', ste: { req: ['inferior'], ok: ['lateral'] }, q: { req: ['inferior'], ok: ['lateral'] } },
    pLCx: { f: (b) => b.LCx[0], name: 'proximal circumflex', ste: { req: ['lateral'], ok: [] }, q: { req: ['lateral'], ok: [] } },
    // Round 50 (re-tested after the chest-lead and ischaemia rounds): kinds limits what a site is used for. Not used: the
    // distal LAD (inferior ST elevation only, no anterior change or Q waves), the acute marginal (inferior instead of the
    // right-ventricular pattern), and a distal circumflex STEMI (only V6 rises)
    LM: { fam: 'LAD', f: (b) => b.LM[0], name: 'left main', kinds: ['stemi', 'evolving', 'oldmi', 'recent', 'narrow'], ste: { req: ['lateral'], ok: ['anterior', 'septal'] }, q: { req: ['anterior'], ok: ['lateral', 'septal'] } },
    OM1: { fam: 'LCx', f: (b) => b.OM1[0], name: 'first obtuse marginal', kinds: ['stemi', 'evolving', 'oldmi', 'recent', 'narrow'], ste: { req: ['lateral'], ok: [] }, q: { req: ['lateral'], ok: [] } },
    OM2: { fam: 'LCx', f: (b) => b.OM2[0], name: 'second obtuse marginal', kinds: ['stemi', 'evolving', 'oldmi', 'recent', 'narrow'], ste: { req: ['inferior'], ok: ['lateral'] }, q: { req: ['lateral'], ok: ['inferior'] } },
    dLCx: { fam: 'LCx', f: (b) => b.LCx[Math.round(b.LCx.length * 0.6)], name: 'distal circumflex', kinds: ['oldmi'], ste: { req: ['lateral'], ok: ['inferior'] }, q: { req: ['lateral'], ok: ['inferior'] } },
    // (2026-11-19, the author: finer regions) the first septal perforator (septal STEMI: ST↑ V1–V3 and aVR; old: QS V1–V3)
    // and the first diagonal (high lateral: ST↑ I and aVL from 4 h, mirror ST↓ in III and aVF). Only the stages that pass their
    // criteria: S1 acute (ST↑ V1–V3) and old (Q V2–V3); D1 evolving (4 h, 12 h). S1 at 4 h, recent and narrowing, and D1 old,
    // recent and narrowing fail them (no ST↑ at 4 h; T inversion missing; Q waves under the criteria; ST↓ under 1 mm)
    S1: { fam: 'LAD', f: (b) => b.S1[0], name: 'first septal perforator', kinds: ['stemi', 'oldmi'], ste: { req: ['septal'], ok: ['anterior'] }, q: { req: ['septal'], ok: ['anterior', 'lateral'] } },
    D1: { fam: 'LAD', f: (b) => b.D1[0], name: 'first diagonal', kinds: ['evolving'], ste: { req: ['lateral'], ok: [] }, q: { req: ['lateral'], ok: [] } },
    dRCA: { fam: 'RCA', f: (b) => b.RCA[Math.round(b.RCA.length * 0.8)], name: 'distal RCA', kinds: ['stemi', 'evolving', 'oldmi', 'recent', 'narrow'], ste: { req: ['inferior'], ok: ['lateral'] }, q: { req: ['inferior'], ok: ['lateral'] } },
    PDA: { fam: 'RCA', f: (b) => b.PDA[0], name: 'posterior descending artery', kinds: ['stemi', 'evolving', 'oldmi', 'recent', 'narrow'], ste: { req: ['inferior'], ok: [] }, q: { req: ['inferior'], ok: [] } },
  };
  // the vessels a site is looked up in: the simulator's offered ones plus the site branches (S1, D1: occludable, not drawn)
  const brOf = (M) => Object.assign({}, M.coronary.branches, M.coronary.sites || {});
  const famOf = (site) => MI_SITES[site].fam || site.replace(/^[pmd]/, '');
  const ABN = {
    avb1: { group: 'av', skill: 'conduction', needP: true, rating: 0, dx: '1st-degree AVB', block: ['AVN', 'first'], avSev: [['AVN', 0.22, 0.42]], leads: [], line: 'First-degree AV block: PR > 200 ms.' },
    rae: { group: 'atria', skill: 'conditions', needP: true, rating: 40, dx: 'RAE', atria: { ra: true }, struct: 'rae', leads: ['II', 'V1'], line: 'P taller than 2.5 mm in II: right atrial enlargement.' },
    lae: { group: 'atria', skill: 'conditions', needP: true, rating: 40, dx: 'LAE', atria: { la: true }, struct: 'lae', leads: ['II', 'V1'], line: 'Broad notched P (≥ 120 ms) in II: left atrial enlargement.' },
    bae: { group: 'atria', skill: 'conditions', needP: true, rating: 80, dx: 'biatrial enlargement', atria: { ra: true, la: true }, struct: 'rae,lae', leads: ['II', 'V1'], line: 'Tall and broad notched P: biatrial enlargement.' },
    lafb: { group: 'fasc', skill: 'conduction', rating: 40, dx: 'LAFB', block: ['LAF', 'complete'], leads: ['I', 'aVL', 'II', 'III', 'aVF'], line: 'Axis beyond −45° with qR in aVL and rS in II, III, aVF: left anterior fascicular block.' },
    lpfb: { group: 'fasc', skill: 'conduction', rating: 100, dx: 'LPFB', block: ['LPF', 'complete'], leads: ['I', 'aVL', 'III', 'aVF'], line: 'Right axis with rS in I and qR in III, no RVH: left posterior fascicular block.' },
    lbbb: { group: 'bbb', skill: 'conduction', rating: 0, dx: 'LBBB', block: ['LBB', 'complete'], excl: ['fasc', 'hyp', 'wpw', 'brugada'], leads: ['I', 'V1', 'V6'], caliper: 'qrs', line: 'QRS ≥ 120 ms, broad notched R in I and V6, deep QS in V1: LBBB.' },
    rbbb: { group: 'bbb', skill: 'conduction', rating: 0, dx: 'RBBB', block: ['RBB', 'complete'], excl: ['hyp', 'wpw', 'brugada'], leads: ['V1', 'V2', 'I', 'V6'], caliper: 'qrs', line: 'QRS ≥ 120 ms, rsR′ in V1 and a broad S in I and V6: RBBB.' },
    wpw: { group: 'wpw', skill: 'conduction', needP: true, rating: 40, dx: 'WPW pattern', ap: true, struct: 'ap', excl: ['av', 'fasc', 'bbb', 'hyp', 'peri', 'brugada', 'atria'], leads: ['I', 'II', 'V4', 'V5'], caliper: 'pr', line: 'Short PR, slurred delta wave and broad QRS: WPW pattern.' },
    lvh: { group: 'hyp', skill: 'conditions', rating: 0, dx: 'LVH', hyp: 'lvh', struct: 'lvh', leads: ['V1', 'V5', 'V6', 'aVL'], line: 'S in V1 plus R in V5/V6 ≥ 35 mm: left ventricular hypertrophy.' },
    rvh: { group: 'hyp', skill: 'conditions', rating: 60, dx: 'RVH', hyp: 'rvh', struct: 'rvh', leads: ['V1', 'I'], line: 'Right axis with a dominant R in V1: right ventricular hypertrophy.' },
    stemi: { group: 'isch', skill: 'ischemia', rating: 0, isch: 1, excl: ['peri', 'brugada'], id: 'ste' },   // (Round 50: the injury current is compensated for hypertrophy's source gain, ischHypComp)
    oldmi: { group: 'isch', skill: 'ischemia', rating: 20, isch: 720, excl: ['peri', 'brugada'], id: 'qwaves' },
    // narrowing (partial flow, 1 h): subendocardial ischemia, ST depression (with ST elevation in aVR)
    narrow: { group: 'isch', skill: 'ischemia', rating: 100, isch: 1, stenosis: true, excl: ['peri', 'brugada', 'wpw'], id: 'std' },
    // multivessel narrowing (two or three arteries, 1 h): diffuse subendocardial ischemia, widespread ST depression with ST
    // elevation in aVR (the left main / three-vessel pattern); the sites are one per artery family
    multinarrow: { group: 'isch', skill: 'ischemia', rating: 160, isch: 1, stenosis: true, multi: true, excl: ['peri', 'brugada', 'wpw'], id: 'std' },
    // hyperacute phase (15 min): tall, broad T waves over the territory before the ST rises
    hyper: { group: 'isch', skill: 'ischemia', rating: 140, isch: 0.25, excl: ['peri', 'brugada', 'hyp', 'wpw'], id: 'hyperacute' },   // (Round 50: with the K-ATP plateau slope the T stays single with a fascicular block)
    // an evolving STEMI (4 h, 12 h): ST elevation past its peak with Q waves forming, T waves starting to invert at 12 h
    evolving: { group: 'isch', skill: 'ischemia', rating: 60, isch: 4, stops: [4, 12], excl: ['peri', 'brugada'], id: 'ste' },
    // a recent infarct (2 days): Q waves with T inversion over the territory, ST elevation mostly resolved
    recent: { group: 'isch', skill: 'ischemia', rating: 120, isch: 48, excl: ['peri', 'brugada'], id: 'qwaves' },
    // non-specific ST-T changes: flat T waves in leads where T is normally upright, no territory
    // acute right heart strain, S1Q3T3 (Round 74; the engine's rvs heart): with sinus rhythm (mostly tachycardia: sample) or AF
    rvs: { group: 'hyp', skill: 'conditions', rating: 110, id: 'rvstrain', dx: 'RV strain', hyp: 'rvs', struct: 'rvs', only: ['sinus', 'sinusTachy', 'af'], optional: ['twi', 'qwaves', 'longqt'], excl: ['isch', 'peri', 'brugada', 'repol', 'electro', 'wpw', 'bbb', 'fasc'], leads: ['I', 'III', 'V1', 'V2', 'V3'], line: 'S wave in I, Q wave and inverted T in III (S1Q3T3), T inversion in V1–V3: acute right heart strain.' },
    nsstt: { group: 'repol', skill: 'conditions', rating: 120, id: 'nsstt', nsstt: true, struct: 'nsstt', excl: ['isch', 'peri', 'brugada', 'bbb', 'hyp', 'wpw'], leads: [], line: '' },
    peri: { group: 'peri', skill: 'conditions', rating: 80, id: 'pericarditis', dx: 'pericarditis', peri: true, struct: 'peri', excl: ['isch', 'brugada'], leads: ['I', 'II', 'aVF', 'V5', 'V6', 'aVR'], line: 'Acute pericarditis: Diffuse concave ST elevation.' },
    // ectopy (sinus rhythm only): two PVCs, two PACs, or one ventricular couplet in the strip, timed from the
    // engine's own beats; verified from its timing (the ectopic beat fired, premature, wide or narrow)
    pvc: { group: 'ectopy', skill: 'rhythm', rating: 20, ectopy: 'pvc', id: 'pvc', leads: ['II'], line: 'An early, wide, bizarre QRS with no P wave before it and a full compensatory pause: premature ventricular contractions.' },
    pac: { group: 'ectopy', skill: 'rhythm', rating: 80, ectopy: 'pac', id: 'pac', leads: ['II'], line: 'An early P of another shape, a normal narrow QRS, then a less-than-compensatory pause: premature atrial contractions.' },
    // SA exit block (3:2): whole P–QRS complexes drop out, each pause twice the P–P interval
    saBlock: { group: 'ectopy', skill: 'rhythm', rating: 100, id: 'saBlock', sinusNode: true, block: ['SAN', 'sa-exit', { n: 3 }], leads: ['II'], line: 'SA exit block: Pauses exactly twice the P–P interval.' },
    // atrial couplet: two PACs in a row
    acouplet: { group: 'ectopy', skill: 'rhythm', rating: 70, ectopy: 'acouplet', id: 'acouplet', leads: ['II'], line: 'Two early P waves of another shape in a row, each with a narrow QRS: an atrial couplet.' },
    // a sinus pause (2.6 s, at 3 s into the strip): a finding on sinus rhythm, like ectopy
    // (rec.pauseEscape: the junctional escape fires during the pause (true), or stays silent too: a pure pause)
    sinusPause: { group: 'ectopy', skill: 'rhythm', rating: 60, id: 'sinusPause', pause: true, linkBlock: 'SAN.pause', at: [[3000, (S, rec) => S.setBlock('SAN', 'pause', { ms: 2600, escape: !!rec.pauseEscape })]], leads: ['II'], line: 'Sinus pause: A pause that is not a multiple of the P–P interval.' },
    // repeating ectopy (bigeminy: after every sinus beat; trigeminy: after every second one) and short runs, scheduled beat
    // by beat from the engine's own sinus beats (sinus rhythm only, like the single ectopics)
    vbig: { group: 'ectopy', skill: 'rhythm', rating: 100, ectopy: 'vbig', id: 'vbigeminy', optional: ['pvc'], leads: ['II'], line: 'Every sinus beat is followed by a PVC (normal, PVC, normal, PVC…): ventricular bigeminy.' },
    vtrig: { group: 'ectopy', skill: 'rhythm', rating: 110, ectopy: 'vtrig', id: 'vtrigeminy', optional: ['pvc'], leads: ['II'], line: 'Every third beat is a PVC (two sinus beats, then a PVC): ventricular trigeminy.' },
    abig: { group: 'ectopy', skill: 'rhythm', rating: 140, ectopy: 'abig', id: 'abigeminy', optional: ['pac'], leads: ['II'], line: 'Every sinus beat is followed by an early P of another shape with a narrow QRS: atrial bigeminy (it can look like an irregular rhythm until the paired P waves are seen).' },
    atrig: { group: 'ectopy', skill: 'rhythm', rating: 150, ectopy: 'atrig', id: 'atrigeminy', optional: ['pac'], leads: ['II'], line: 'Every third beat is an early P of another shape with a narrow QRS: atrial trigeminy.' },
    nsvt: { group: 'ectopy', skill: 'rhythm', rating: 120, ectopy: 'nsvt', id: 'nsvt', optional: ['pvc', 'couplet'], leads: ['II'], line: 'A run of three or more broad complexes at over 100/min that stops by itself within 30 s: non-sustained ventricular tachycardia.' },
    arun: { group: 'ectopy', skill: 'rhythm', rating: 140, ectopy: 'arun', id: 'svtrun', optional: ['pac', 'acouplet'], leads: ['II'], line: 'A run of three or more early narrow complexes at over 100/min with abnormal P waves, then sinus rhythm resumes: a short run of SVT (paroxysmal atrial tachycardia).' },
    couplet: { group: 'ectopy', skill: 'rhythm', rating: 60, ectopy: 'couplet', id: 'couplet', leads: ['II'], line: 'Two premature wide complexes in a row: a ventricular couplet (three or more would be non-sustained VT).' },
    // Wellens (Round 52; Sim.setWellens): a reperfused critical proximal LAD lesion, T changes over V2–V3, no Q waves
    wellensA: { group: 'isch', skill: 'ischemia', rating: 180, adv: ADV, id: 'wellens', wellens: 'A', link: 'wellens=A', optional: ['twi'], excl: ['peri', 'brugada', 'repol', 'bbb', 'hyp', 'wpw', 'electro'], leads: ['V2', 'V3'], line: 'Wellens type A: Critical proximal LAD stenosis that reopened.' },
    wellensB: { group: 'isch', skill: 'ischemia', rating: 140, adv: ADV, id: 'wellens', wellens: 'B', link: 'wellens=B', optional: ['twi'], excl: ['peri', 'brugada', 'repol', 'bbb', 'hyp', 'wpw', 'electro'], leads: ['V2', 'V3', 'V4'], line: 'Wellens type B: Critical proximal LAD stenosis that reopened.' },
    // electrolytes and hypothermia (Round 51; Sim.setElectrolyte): one per ECG, not with ST-T disease or a wide QRS
    hyperK: { group: 'electro', skill: 'conditions', rating: 80, id: 'hyperK', elec: ['hyperK', 1], link: 'hyperK=mild', excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp'], leads: ['V2', 'V3', 'V4', 'II'], line: 'Hyperkalemia: Tall, narrow-based, peaked T waves.' },
    hyperK2: { group: 'electro', skill: 'conditions', rating: 160, id: 'hyperK', elec: ['hyperK', 2], link: 'hyperK=severe', optional: ['avb1', 'ivcd'], excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp'], leads: ['II', 'V1', 'V3'], line: 'Severe hyperkalemia: Peaked T waves, flat P waves, a long PR and a wide QRS.' },
    hypoK: { group: 'electro', skill: 'conditions', rating: 120, id: 'hypoK', elec: ['hypoK', 1], struct: 'hypoK', optional: ['nsstt', 'longqt'], excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp'], leads: ['V2', 'V3'], line: 'Hypokalemia: Flat T waves with prominent U waves.' },
    hypoCa: { group: 'electro', skill: 'conditions', rating: 120, adv: ADV, id: 'hypoCa', elec: ['hypoCa', 1], struct: 'hypoCa', optional: ['longqt'], excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp'], leads: ['II', 'V3'], caliper: 'qt', line: 'Long QTc from a long, flat ST segment with a normal T wave: hypocalcemia.' },
    hyperCa: { group: 'electro', skill: 'conditions', rating: 140, adv: ADV, id: 'hyperCa', elec: ['hyperCa', 1], struct: 'hyperCa', excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp'], leads: ['II', 'V3'], caliper: 'qt', line: 'Short QTc: the T wave starts almost at the end of the QRS (short ST segment): hypercalcemia.' },
    hypothermia: { group: 'electro', skill: 'conditions', rating: 140, adv: ADV, id: 'hypothermia', elec: ['hypothermia', 1], struct: 'hypothermia', cold: true, optional: ['longqt', 'avb1'], excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp'], leads: ['II', 'V4', 'V5'], line: 'Hypothermia: J (Osborn) waves, bradycardia and a long QT.' },
    // (claude/zealous-volta-oms8gc round 1; the author, 2026-12-28, reversing 2026-12-26: early repolarization, the digoxin effect and
    // the effusion are asked after all, as advanced findings) long QT: the plateau longer everywhere, a broad late T
    longqt: { group: 'electro', skill: 'conditions', rating: 100, id: 'longqt', dx: 'long QT', elec: ['longQT', 1], struct: 'longqt', only: ['sinus', 'sinusBrady'], excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp', 'ectopy'], leads: ['II', 'V3', 'V5'], caliper: 'qt', line: 'Long QT: QTc ≥ 480 ms, with a broad T wave.' },
    digoxin: { group: 'electro', skill: 'conditions', rating: 160, adv: ADV, id: 'digoxin', elec: ['digoxin', 1], struct: 'digoxin', only: ['sinus', 'sinusBrady', 'af'], optional: ['std', 'nsstt', 'twi'], excl: ['isch', 'peri', 'brugada', 'repol', 'wpw', 'bbb', 'hyp', 'fasc'], leads: ['I', 'II', 'V5', 'V6'], line: 'Digoxin effect: Scooped ST depression with a short QT.' },
    erepol: { group: 'repol', skill: 'conditions', rating: 160, adv: ADV, id: 'earlyRepol', erepol: true, struct: 'erepol', only: ['sinus', 'sinusBrady', 'sinusArr'], excl: ['isch', 'peri', 'brugada', 'electro', 'bbb', 'hyp', 'wpw', 'fasc'], leads: ['V2', 'V3', 'V4', 'V5'], line: 'Early repolarization: A notched J point with concave ST elevation, a normal variant.' },
    effusion: { group: 'peri', skill: 'conditions', rating: 140, adv: ADV, id: 'effusion', effusion: true, struct: 'effusion', only: ['sinus', 'sinusTachy'], optional: ['poorR'], excl: ['isch', 'brugada', 'electro', 'repol', 'bbb', 'hyp', 'wpw', 'fasc', 'ectopy'], leads: ['I', 'II', 'V2', 'V3'], line: 'Pericardial effusion: Low voltage with electrical alternans.' },
    brugada: { group: 'brugada', skill: 'conditions', rating: 80, dx: 'Brugada type 1', brugada: true, struct: 'brugada', excl: ['isch', 'peri'], leads: ['V1', 'V2'], line: 'Brugada pattern: Coved pattern in V1 and V2.' },
  };
  // (testers' round 1: fewer hypertrophy, Brugada and atrial enlargement; more ST depression, T changes,
  // WPW and ectopy)
  const ABN_W = { avb1: 1.2, rae: 0.3, lae: 0.3, bae: 0.15, lafb: 0.9, lpfb: 0.5, lbbb: 1.5, rbbb: 1.5, wpw: 0.6, lvh: 0.7, rvh: 0.3, rvs: 0.7, stemi: 2.5, oldmi: 2, recent: 2.5, evolving: 2, multinarrow: 1.2, hyper: 2, narrow: 3.5, nsstt: 2.5, peri: 0.8, brugada: 0.1, pvc: 2, pac: 1.5, couplet: 0.8, sinusPause: 1.2, acouplet: 0.6, saBlock: 0.8, vbig: 0.8, vtrig: 0.6, abig: 0.5, atrig: 0.4, nsvt: 0.7, arun: 0.6, hyperK: 0.35, hyperK2: 0.15, hypoK: 0.3, hypoCa: 0.2, hyperCa: 0.15, hypothermia: 0.4, wellensA: 0.2, wellensB: 0.25, longqt: 0.5, digoxin: 0.3, erepol: 0.4, effusion: 0.3 };   // (the electrolytes, Wellens and hypothermia: rare, about as often as atrial enlargement)
  const ITEM_BASE = 1200, PER_ABN = 180;
  // (difficulty above the base is stretched ×1.32: the hardest ECGs, four findings on a hard rhythm, reach ~2700
  // instead of ~2340, leaving headroom above the top title; the generator works on the unstretched scale)
  const ITEM_SCALE = 1.1;   // (hardest clean ECG ~2450; artifacts add up to ART_BONUS × 1.25 = 250, so the hardest reach ~2700)
  // artifacts: a reading layer for users rated 1650 and above (target = rating − 168). Chance 35% at 1650 rising to 60%;
  // strength rising with the target up to level 1 (ART_MAX); one kind, a quarter of the time two (from level 0.5)
  const ART_FROM = 1650 - 168, ART_SPAN = 800, ART_BONUS = 200;
  const ART_EL = [['RA', 2], ['LA', 2], ['LL', 2], ['V1', 0.5], ['V2', 0.5], ['V3', 0.5], ['V4', 0.5], ['V5', 0.5], ['V6', 0.5]];
  const artBonus = (art) => (art ? Math.round(ART_BONUS * art.level * (1 + 0.25 * (art.kinds.length - 1))) : 0);
  function sampleArt(rand, target, rhythm) {
    if (target < ART_FROM) return null;   // (every rhythm can carry artifacts, VT, torsades and VF included)
    const x = Math.min(1, (target - ART_FROM) / ART_SPAN);
    if (rand() >= 0.35 + 0.25 * x) return null;
    const level = +Math.max(0.15, Math.min(1, 0.25 + 0.75 * x + (rand() - 0.5) * 0.3)).toFixed(2);
    // (no tremor on the rhythms read by their missing P waves: on a flat junctional baseline it passes for flutter waves; the
    // author, reading batch 7)
    const all = RHYTHMS[rhythm] && (RHYTHMS[rhythm].noP || RHYTHMS[rhythm].pace) ? ['wander', 'mains'] : ['tremor', 'wander', 'mains'], kinds = [all[Math.floor(rand() * all.length)]];
    if (level > 0.5 && rand() < 0.25 && all.length > 2) kinds.push(all.filter((k) => k !== kinds[0])[Math.floor(rand() * 2)]);
    const el = {}; for (const k of ['tremor', 'wander']) if (kinds.includes(k)) el[k] = pickW(rand, ART_EL);
    return { kinds, el, level };
  }

  // Combination rules (the author's clinical calls; see docs/DEVELOPMENT.md training-1):
  // - at most one QRS-changing condition, except RBBB with LAFB or LPFB (bifascicular block)
  // - LBBB: no ischemia, no pericarditis; RBBB: infarcts and narrowing yes, hyperacute T and pericarditis no
  // - pericarditis only with the rhythm, atrial enlargement or first-degree block
  // - WPW: with ischemia, not with atrial enlargement (the P runs into the delta wave) or 1st-degree block
  // - fascicular block and infarct: LAFB not with an inferior infarct, LPFB not with an LAD or circumflex one
  //   (the infarct moves the axis: see siteOk)
  const QRS = ['lbbb', 'rbbb', 'lafb', 'lpfb', 'lvh', 'rvh', 'rvs', 'brugada', 'wpw'];
  // (2026-11-18: RBBB + LAFB was out: the live model's RBBB alone reads about −51° (its late RV forces point up), so it could
  // not be told from RBBB + LAFB (about −63°). Since claude/redesign-1 round 13 the live heart's RBBB is −28°, with LAFB −64°)
  const BIFASC = [['rbbb', 'lpfb'], ['rbbb', 'lafb']];   // (LAFB + Brugada passed the checks but looks too much like pericarditis or an acute MI by eye: out, the author 2026-11-23)
  const HF_SHARE = 0.3;   // (heart failure: no ECG change of its own (0.3 mm at most); it shows as a very wide LBBB, so this share of the LBBBs has it: a.hf)
  const VENT_ECT = ['pvc', 'couplet', 'nsvt'], ATR_ECT = ['pac', 'acouplet', 'arun'], ATRIAL = [...ATR_ECT, 'abig', 'atrig'], AF_FL = ['af', 'flutter', 'flutterVar'], LOW = ['junctional', 'accelJunctional', 'ectopicAtrial'];
  // mix: also atrial and ventricular extra beats on one ECG (Round 96; for quizzes whose keys a teacher can change, not drawn in Training)
  const bothEct = (x, y) => (ATR_ECT.includes(x) && VENT_ECT.includes(y)) || (VENT_ECT.includes(x) && ATR_ECT.includes(y));
  function compatible(rh, list, k, mix = false) {
    const a = ABN[k], R = RHYTHMS[rh], all = [...list, k], has = (x) => all.includes(x);
    if (!R.open) return false;
    if (a.needP && !R.pRhythm) return false;
    if (a.only && !a.only.includes(rh)) return false;
    if (a.group === 'av' && R.block) return false;
    if ((R.notWith || []).includes(k)) return false;
    // (AF with hypokalaemia: the U wave is lost between irregular, often fast beats and in the fibrillatory baseline; the
    // author's report 2026-11-27, AF 136/min with LAFB: "hypokalemia unreadable")
    if (rh === 'af' && (k === 'hypoK')) return false;
    if (a.cold && rh !== 'sinusBrady') return false;   // (hypothermia slows the sinus node)
    // (ectopy and pauses are timed from sinus beats; PVCs, couplets and NSVT also in AF and flutter (the author, 2026-11-23) and in a junctional or a low atrial rhythm (the audit, 2026-12-30),
    // timed from the last QRS)
    if ((a.ectopy || a.pause || a.sinusNode) && !['sinus', 'sinusBrady'].includes(rh) && !(VENT_ECT.includes(k) && (AF_FL.includes(rh) || rh === 'ectopicAtrial' || (k === 'pvc' && LOW.includes(rh))))) return false;
    // (pericarditis: with P waves (PR depression read), or in AF (diffuse concave ST elevation alone))
    if (k === 'peri' && !(R.pRhythm || rh === 'af' || rh === 'junctional' || rh === 'accelJunctional')) return false;
    if (has('wpw') && all.some((x) => ABN[x].pause || ABN[x].sinusNode)) return false;   // (pauses; ectopic beats allowed with WPW: the author, 2026-11-23)
    for (const j of list) {
      const b = ABN[j];
      if (b.group === a.group && !(mix && bothEct(j, k))) return false;
      if ((a.excl || []).includes(b.group) || (b.excl || []).includes(a.group)) return false;
    }
    const q = all.filter((x) => QRS.includes(x));
    if (q.length > 2 || (q.length === 2 && !BIFASC.some(([x, y]) => q.includes(x) && q.includes(y)))) return false;
    const isch = has('stemi') || has('evolving') || has('oldmi') || has('recent') || has('hyper') || has('narrow');
    if (has('lbbb') && ((isch && !has('stemi')) || has('peri') || all.some((x) => ['wellensA', 'wellensB'].includes(x)))) return false;   // (Round 52: LBBB with an acute STEMI, read by the Sgarbossa criteria)
    if (has('rbbb') && (has('hyper') || has('peri'))) return false;   // (RBBB's own ST-T in V1–V3 hides them; Round 50: old/recent infarcts and narrowing allowed)
    if (has('peri') && all.some((x) => x !== 'peri' && !['rae', 'lae', 'bae', 'avb1'].includes(x))) return false;
    if (has('wpw') && all.some((x) => ['rae', 'lae', 'bae', 'avb1', 'peri'].includes(x))) return false;
    return true;
  }
  // (Round 50: LAFB with an old or recent inferior/circumflex infarct stays out: the inferior Q waves replace LAFB's rS, as
  // in real ECGs; LAFB with an acute STEMI anywhere, and LPFB with any infarct, are allowed and gated on their criteria)
  const siteOk = (site, list, k) => (!MI_SITES[site].kinds || MI_SITES[site].kinds.includes(k))
    && !(list.includes('lafb') && /RCA|LCx/.test(famOf(site)) && ['oldmi', 'recent', 'evolving'].includes(k)) && !(list.includes('lpfb') && famOf(site) === 'RCA' && ['oldmi', 'recent', 'evolving'].includes(k))
    && !(list.includes('wpw') && famOf(site) === 'LCx');   // (the left-lateral pathway inserts in circumflex territory: an infarct there removes the pre-excitation)   // (first-degree block with an RCA infarct allowed again, 2026-11-23: the P stays visible at the proximal and mid RCA)
  // what is true of the rhythm besides its name in the key, neither asked nor wrong when a student names it too: the sinus rhythm under an AV block (by the
  // atrial rate), the escape of a complete one, SVT for a named one, the block behind a pacemaker (also for the classroom's typed ECGs)
  function alsoOf(rhythm, { under, atrial = 72, wide, chb, sinus } = {}) {
    const AV = ['mobitz1', 'mobitz2', 'avb2to1', 'chb', 'standstill'], own = atrial < 60 ? 'sinusBrady' : atrial > 100 ? 'sinusTachy' : 'sinus', l = [];
    if ((AV.includes(rhythm) && !under) || sinus) l.push('sinus', own); if (rhythm === 'chb') l.push(wide ? 'idioventricular' : 'junctional'); if (rhythm === 'standstill') l.push('chb');
    if (['avnrt', 'avrt', 'antidromic', 'atrialTach'].includes(rhythm) || under === 'atrialTach') l.push('svt'); if (under === 'atrialTach') l.push('ectopicAtrial'); if (rhythm === 'tdp') l.push('vt'); if (/paced$/.test(rhythm) && chb) l.push('chb'); if (rhythm === 'sinusArr') l.push('sinus', own);
    return [...new Set(l)].filter((x) => x !== rhythm && x !== under);
  }
  function itemRating(rec) {
    return Math.round(ITEM_BASE + ITEM_SCALE * (RHYTHMS[rec.rhythm].rating + rec.abn.reduce((s, a) => s + PER_ABN + ABN[a.k].rating + (a.sev && a.sev < 1 ? 60 : 0) + (a.h === 12 ? 30 : 0), 0))) + artBonus(rec.art);
  }
  // (a weight that is missing or not a number counts as 0.5: one undefined weight made the whole draw pick the
  // last entry every time)
  function pickW(rand, entries) {
    const ws = entries.map(([, w]) => (Number.isFinite(w) && w >= 0 ? w : 0.5)), tot = ws.reduce((s, w) => s + w, 0);
    let x = rand() * tot;
    for (let i = 0; i < entries.length; i++) { if ((x -= ws[i]) <= 0) return entries[i][0]; }
    return entries[entries.length - 1][0];
  }

  // a random scenario near the target rating, preferring one that exercises the focus skill
  // A scenario near the target rating: the rhythm is drawn first, by its weight (so every rhythm keeps its share
  // whatever the user's level: a tachycardia carries no other findings); then the number of abnormalities is
  // set by the target (one per ~300 rating points above the base) and they are drawn by their weights, so the weights set
  // the mix (choosing the best of many random combinations favoured the abnormalities with the largest
  // difficulty bonus: hypertrophy, Brugada, 2:1 block). With a focus skill, one abnormality is from it.
  // adjust: per rhythm/abnormality weight multipliers from the page (recently seen: rarer; often missed: more often)
  function sample(rand, target = 1400, focus = null, nMax = 4, adjust = {}) {
    const wr = (k, w) => w * (adjust[k] === undefined ? 1 : adjust[k]);
    let rhythm = pickW(rand, Object.entries(RHYTHMS).map(([k, r]) => [k, wr(k, r.w)]));
    if (focus && focus !== 'rhythm' && !RHYTHMS[rhythm].open) rhythm = pickW(rand, Object.entries(RHYTHMS).filter(([, r]) => r.open).map(([k, r]) => [k, wr(k, r.w)]));
    let R = RHYTHMS[rhythm];
    // (a plain normal ECG only now and then (~6%): it was the most repeated interpretation; a rhythm that takes
    // findings otherwise gets at least one)
    const art = sampleArt(rand, target, rhythm);
    const raw = ITEM_BASE + (target - artBonus(art) - ITEM_BASE) / ITEM_SCALE;   // (the target on the generator's own scale, less the artifacts' share)
    const n0 = R.open ? Math.min(nMax, Math.round((raw - ITEM_BASE - R.rating) / (PER_ABN + 120) + (rand() - 0.5))) : 0;
    const n = R.open ? Math.max(focus && focus !== 'rhythm' ? 1 : 0, n0 > 0 || rand() < 0.15 * (adjust.normal === undefined ? 1 : adjust.normal) ? n0 : 1) : 0;
    const list = [];
    for (let i = 0; i < n; i++) {
      let opts = Object.keys(ABN).filter((k) => !list.includes(k) && compatible(rhythm, list, k));
      if (i === 0 && focus && focus !== 'rhythm' && opts.some((k) => ABN[k].skill === focus)) opts = opts.filter((k) => ABN[k].skill === focus);
      if (!opts.length) break;
      list.push(pickW(rand, opts.map((k) => [k, wr(k, ABN_W[k])])));
    }
    // (acute right heart strain: four in five of the sinus ones with sinus tachycardia, as in most pulmonary embolisms)
    if (rhythm === 'sinus' && list.includes('rvs') && rand() < 0.8 && list.every((k, i) => compatible('sinusTachy', list.slice(0, i), k))) { rhythm = 'sinusTachy'; R = RHYTHMS[rhythm]; }
    // (a large effusion: often with sinus tachycardia)
    if (rhythm === 'sinus' && list.includes('effusion') && rand() < 0.6 && list.every((k, i) => compatible('sinusTachy', list.slice(0, i), k))) { rhythm = 'sinusTachy'; R = RHYTHMS[rhythm]; }
    // (an infarct takes an artery the other abnormalities allow; if they allow none, it is left out)
    const abn = list.map((k) => {
      const a = { k };
      if (k === 'lbbb' && !list.some((x) => ABN[x].isch) && rand() < HF_SHARE) a.hf = true;
      // (a mid-LAD narrowing stays under 1 mm: not asked)
      if (ABN[k].isch) { const sites = Object.keys(MI_SITES).filter((x) => siteOk(x, list, k) && !(k === 'hyper' && famOf(x) === 'LCx')); if (!sites.length) return null; a.site = pickW(rand, sites.map((x) => [x, adjust[`site:${x}`] === undefined ? 1 : adjust[`site:${x}`]]));
        if (ABN[k].stops) a.h = ABN[k].stops[Math.floor(rand() * ABN[k].stops.length)];
        if (ABN[k].stenosis && !ABN[k].multi) a.sev = pickW(rand, [[0.8, 0.3], [1, 0.4], [1.35, 0.3]]);
        if (ABN[k].multi) { const fam = ['mLAD', 'pLCx', 'pRCA'].sort(() => rand() - 0.5); a.sites = fam.slice(0, rand() < 0.35 ? 3 : 2); a.site = a.sites[0]; } }   // (no hyperacute T at a circumflex site: its T barely grows; nor at the proximal RCA, whose inferior T stays under 5 mm)
      return a;
    }).filter(Boolean);
    let rate = 72;
    const band = R.rateBands ? pickW(rand, R.rateBands.map((b) => [b, b[2]])) : R.rate;
    const avs = R.avSev ? (([site, lo, hi]) => ({ site, s: +(lo + rand() * (hi - lo)).toFixed(2) }))(R.avSev[Math.floor(rand() * R.avSev.length)]) : null;
    const escBy = R.escRateBy && avs ? R.escRateBy[avs.site] : null; let escR = escBy ? Math.round(escBy[0] + rand() * (escBy[1] - escBy[0])) : null;
    // (the flutter waves, about 290/min, must march through the QRS complexes: at a whole ratio the block looks like a fixed 5:1 or 6:1)
    if (rhythm === 'flutterChb') while (Math.abs(290 / escR - Math.round(290 / escR)) < 0.2) escR += escR > (escBy[0] + escBy[1]) / 2 ? -1 : 1;
    const esc = escR || (avs && avs.site === 'HIS' ? 32 : 48);
    if (R.rate) for (let i = 0; i < 50; i++) { rate = Math.round(band[0] + rand() * (band[1] - band[0])); if (!R.rateOk || R.rateOk(rate, esc)) break; }
    if (AF_FL.includes(rhythm) && abn.some((a) => VENT_ECT.includes(a.k)) && rate > 105) rate = Math.round(65 + rand() * 40);   // (a PVC is told by its pause; at fast rates there is none to see)
    if (rhythm === 'af' && list.includes('digoxin') && rate > 100) rate = Math.round(60 + rand() * 40);   // (digoxin slows the ventricles; its ST is lost on a fast rate)
    if (list.includes('longqt') && rate < 52) rate = Math.round(52 + rand() * 7);   // (slower, Bazett's QTc falls under 480 ms)
    if (rate > 105) for (const a of abn) delete a.hf;   // (a QRS of 180 ms on a fast rate would pass for VT)
    const rec = { rhythm, abn, seed: 1 + Math.floor(rand() * 1e6), rate };
    if (avs && R.avSevAt) avs.s = +Math.max(0.3, Math.min(0.9, R.avSevAt(rate) + (rand() - 0.5) * 0.06)).toFixed(2);
    if (avs) rec.avs = avs;
    for (const a of abn) if (ABN[a.k].avSev) { const [site, lo, hi] = ABN[a.k].avSev[0]; a.avs = { site, s: +(lo + rand() * (hi - lo)).toFixed(2) }; }
    if (R.variable) rec.fv = R.variable[Math.floor(rand() * R.variable.length)];
    if (R.atrialFoci) { rec.focus = R.atrialFoci[Math.floor(rand() * R.atrialFoci.length)]; if (abn.some((a) => ABN[a.k].ectopy)) rec.focus = 'ra'; }   // (a left atrial focus shows in I and aVL only, too few beats there beside extra ones)
    if (escR) rec.esc = { rate: escR };
    if (R.escRate) { rec.esc = { rate: Math.round(R.escRate[0] + rand() * (R.escRate[1] - R.escRate[0])) }; if (R.escFoci) rec.esc.focus = R.escFoci[Math.floor(rand() * R.escFoci.length)]; }
    // VT: its exit site (claude/pacemaker round 59, engine VT_EXITS), a named site at random, so VT items show the range of
    // shapes (RBBB- or LBBB-like, any axis) instead of one. (VT items carry no other finding, so no scar exit: an old infarct's
    // Q waves cannot be read during VT; rec.vx 'scar' with rec.vxu in [0, 1) picks a border cell if a recipe asks for it)
    if (R.vt && VT_SITES.length) rec.vx = VT_SITES[Math.floor(rand() * VT_SITES.length)];   // (VT_SITES, not the engine: sample() is outside TrainGen and cannot see LH)
    if (R.pace) rec.low = Math.round(R.low[0] + rand() * (R.low[1] - R.low[0]));   // (the pacemaker's lower rate)
    if (rhythm === 'sinusArr') rec.sa = [+(0.15 + 0.07 * rand()).toFixed(2), Math.round(4000 + 2000 * rand())];
    if (abn.some((a) => a.k === 'sinusPause')) rec.pauseEscape = rand() < 0.5;
    if (art) rec.art = art;
    return rec;
  }

  // ---------------------------------------------------------------- simulation
  const PACE = typeof ECGDevice !== 'undefined' ? ECGDevice : typeof require === 'function' ? require('./device.js') : null;   // (src/device.js)
  let VT_SITES = [];   // the engine's named VT exit sites (VT_EXITS), set when the generator is made
  function TrainGen(LH, readers, JA) {
    // (left out: the sites whose QRS looks narrow on paper, not a fair "broad-complex" question: the reader measures the LV outflow
    // tract 103 ms, the RV apex 91 and the septum 107; the others 123–198. Measure again after a change to the heart: Round 94)
    VT_SITES = Object.keys(LH.VT_EXITS || {}).filter((k) => !['lvot', 'rvapex', 'septal'].includes(k));
    const { read, readRhythm } = readers;
    const models = {};
    const model = (hyp) => {
      const key = hyp || 'none';
      if (!models[key]) {
        const H = LH.hypertrophyOptions(hyp ? { [hyp]: true } : {});
        const A = new LH.Anatomy(JSON.parse(JSON.stringify(JA)), H.anatomy);
        models[key] = new LH.Model(A, H.params);
      }
      return models[key];
    };
    const recModel = (rec) => { const hypA = rec.abn.find((a) => ABN[a.k].hyp); return model(hypA ? ABN[hypA.k].hyp : null); };
    const LAB = LH.LAB;
    // ---------------------------------------------------------------- artifacts (a reading layer, generator only)
    // Added to the finished strip after every check (the checks read the clean ECG); the simulator never sees them.
    // Each artifact is a potential on one electrode (or, for mains interference, on all of them); the 12 leads are
    // formed from the electrodes as the machine forms them, so a right-arm artifact shows in I, II, aVR, aVL, aVF
    // and every V lead (through Wilson's central terminal) but not in III, and one on V3 only in V3.
    // art = { kinds: ['tremor' | 'wander' | 'mains'], el: { tremor, wander }, level 0–1 } (rec.art)
    function artifactLeads(art, seed, n, hz = HZ) {
      const r = LH.rng((seed ^ 0xa27f) >>> 0), E = {}, dt = 1 / hz;
      for (const e of ELECTRODES) E[e] = new Float32Array(n);
      const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
      const lv = art.level;
      if (art.kinds.includes('tremor')) {
        // muscle tremor: bursts of 0.6–2 s (2–4 of them) of a coarse 4–9 Hz shaking whose size and pace wander, with a
        // little low-passed muscle noise on top: slower than mains interference, which is a fine even 50 Hz band
        // duration varies too: a quarter of strips shake throughout (a shivering patient, the size swelling and easing
        // over seconds); the rest have 1–4 bursts of 0.4–3.5 s, each of its own strength
        const x = E[art.el.tremor], A = ART_MAX.tremor * lv;
        let w0 = 0, w1 = 0;
        const env = new Float32Array(n);
        if (r() < 0.25) {
          const f = 0.08 + 0.12 * r(), p = 2 * Math.PI * r();
          for (let i = 0; i < n; i++) env[i] = 0.7 + 0.3 * Math.sin(2 * Math.PI * f * i * dt + p);
        } else {
          const nb = 1 + Math.floor(r() * 4);
          for (let b = 0; b < nb; b++) {
            const len = Math.min(n, (0.4 + 3.1 * r() * r()) * hz), t0 = r() * (n - len), ramp = 0.15 * hz, g = 0.55 + 0.45 * r();
            for (let i = Math.max(0, Math.floor(t0)); i < Math.min(n, t0 + len); i++) { const u = Math.min(1, (i - t0) / ramp, (t0 + len - i) / ramp); env[i] = Math.max(env[i], g * (0.5 - 0.5 * Math.cos(Math.PI * u))); }
          }
        }
        const f0 = 4 + 5 * r(), v = new Float32Array(n); let ph = 2 * Math.PI * r(), am = 1, lp1 = 0, lp2 = 0, ss = 0;
        const k = 1 - Math.exp(-2 * Math.PI * 15 / hz);   // (muscle noise low-passed at ~15 Hz)
        for (let i = 0; i < n; i++) {
          ph += 2 * Math.PI * f0 * (1 + 0.25 * gauss() * 0.3) * dt; am += 0.08 * gauss() - 0.04 * (am - 1);
          lp1 += k * (gauss() - lp1); lp2 += k * (lp1 - lp2);
          v[i] = Math.max(0.2, am) * Math.sin(ph) + 2.2 * lp2; ss += v[i] * v[i];
        }
        const norm = 1 / Math.sqrt(ss / n || 1);
        for (let i = 0; i < n; i++) x[i] += A * env[i] * v[i] * norm;
        void w0; void w1;
      }
      if (art.kinds.includes('wander')) {
        // baseline wander: slow swings (breathing 0.15–0.3 Hz, and a slower drift) on one electrode
        const x = E[art.el.wander], A = ART_MAX.wander * lv, f1 = 0.15 + 0.15 * r(), f2 = 0.05 + 0.07 * r(), p1 = 2 * Math.PI * r(), p2 = 2 * Math.PI * r();
        for (let i = 0; i < n; i++) x[i] += A * (0.65 * Math.sin(2 * Math.PI * f1 * i * dt + p1) + 0.35 * Math.sin(2 * Math.PI * f2 * i * dt + p2));
      }
      if (art.kinds.includes('mains')) {
        // electrical interference: 50 Hz on every electrode, unequal (the amplifier rejects only the common part)
        const ph = 2 * Math.PI * r();
        for (const e of ELECTRODES) { const A = ART_MAX.mains * lv * (0.2 + 0.8 * r()); for (let i = 0; i < n; i++) E[e][i] += A * Math.sin(2 * Math.PI * 50 * i * dt + ph); }
      }
      const { RA, LA, LL } = E, out = LEADS.map(() => new Float32Array(n));
      for (let i = 0; i < n; i++) {
        const ra = RA[i], la = LA[i], ll = LL[i], wct = (ra + la + ll) / 3;
        out[0][i] = la - ra; out[1][i] = ll - ra; out[2][i] = ll - la;
        out[3][i] = ra - (la + ll) / 2; out[4][i] = la - (ra + ll) / 2; out[5][i] = ll - (ra + la) / 2;
        for (let k = 1; k <= 6; k++) out[5 + k][i] = E['V' + k][i] - wct;
      }
      return out;
    }
    // the scenario's structure on a fresh Sim (everything except the rhythm)
    function base(M, rec) {
      const S = new LH.Sim(M, { seed: rec.seed });
      const R = RHYTHMS[rec.rhythm];
      if (R.rate) S.setRate(rec.rate);
      const atria = {};
      for (const a of rec.abn) {
        const d = ABN[a.k];
        if (a.avs) S.setBlock(a.avs.site, 'severity', { s: a.avs.s }); else if (d.block) S.setBlock(d.block[0], d.block[1], d.block[2] || {});
        if (d.atria) Object.assign(atria, d.atria);
        if (d.ap) S.setAccessoryPathway('left-lateral');
        if (d.peri) S.setPericarditis(true);
        if (d.brugada) S.setBrugada(true);
        if (d.elec) S.setElectrolyte(d.elec[0], d.elec[1]);
        if (d.wellens) S.setWellens(d.wellens);
        if (d.nsstt) S.setNonspecificSTT(true);
        if (d.erepol) S.setEarlyRepol(true);
        if (d.effusion) S.setEffusion(true);
        if (a.hf) S.setHeartFailure(true);
      }
      if (atria.ra || atria.la) S.setAtrialEnlargement(atria);
      if (rec.avs) S.setBlock(rec.avs.site, 'severity', { s: rec.avs.s }); else if (R.block) S.setBlock(R.block[0], R.block[1], R.block[2] || {});
      if (R.block2) S.setBlock(R.block2[0], R.block2[1], R.block2[2] || {});
      if (R.pace) {
        if (R.chb) S.setBlock('HIS', 'complete');
        S.setDevice({ ...JSON.parse(JSON.stringify(PACE.STRIPS[R.pace].set)), lowerRate: rec.low });
        S.run(2000 + (rec.seed % 47) * 110);   // (the faults come at set times: a different stretch of them for each seed)
      }
      if (R.escOff) S.setEscapeRates({ junctional: 0, ventricular: 0 });
      if (rec.esc) {   // (the escape pacemaker's rate, and for a ventricular escape its site)
        const pm = S.pacemakers.find((p) => p.name === (R.wide || (rec.avs && rec.avs.site === 'HIS' && R.escRateBy) ? 'ventricular' : 'junctional'));
        if (pm) { if (rec.esc.focus) { const c = escapeCell(M, rec.esc.focus); if (c >= 0) { pm.cell = c; S.tAct[c] = 0; S.refEnd[c] = 0; S.repEnd[c] = 0; } } pm.cl = 60000 / rec.esc.rate; }
      }
      const isch = rec.abn.find((a) => ABN[a.k].isch);
      if (isch) { for (const st of isch.sites || [isch.site]) { const node = MI_SITES[st].f(brOf(M)); if (ABN[isch.k].stenosis) S.addStenosis(node, { sev: isch.sev || 1 }); else S.addOcclusion(node); } S.setIschemiaTime(isch.h || ABN[isch.k].isch); }
      return S;
    }
    function induce(M, rec) {
      const A = M.A, avrt = rec.rhythm === 'avrt';
      const cell = avrt ? A.nearest(A.landmarks.LAA.c, (c) => A.label[c] === LAB.LA) : A.nearest(A.landmarks.SVC.c, (c) => A.label[c] === LAB.RA);
      for (const ci of avrt ? [270, 250, 290, 230, 310] : [280, 260, 240, 220, 200, 180, 160]) {
        const S = base(M, rec);
        if (avrt) S.setAccessoryPathway('left-lateral'); else S.setDualAVN(true);
        S.run(2600); S.stimulateAt(cell, S.nextSinus() + ci); S.run(3000);
        const V = S.log.vent.filter((v) => v.on > S.t - 1200), rr = V.slice(1).map((v, i) => v.on - V[i].on);
        if (rr.length >= 2 && rr.every((x) => x < 450)) return S;
      }
      return null;
    }
    // MAT foci in four distinct parts of the atria, so the P shapes differ visibly: high RA (sinus-like P), low RA
    // (inverted in II, III, aVF), LA appendage (negative in I) and the left inferior pulmonary vein (posterior LA)
    function matFoci(M) {
      const A = M.A, at = (lm, lab) => A.nearest(A.landmarks[lm].c, (c) => A.label[c] === lab && M.kind[c] === LH.KIND.ATRIAL && !M.seg[c]);
      return [at('SVC', LAB.RA), at('IVC', LAB.RA), at('LAA', LAB.LA), at('LIPV', LAB.LA)].filter((c) => c >= 0);
    }
    function vtCell(A) { for (let c = 0; c < A.n; c++) if (A.label[c] === 1 && A.epi[c] && A.zuvc[c] > 0.35 && A.zuvc[c] < 0.45 && A.phi[c] < -2.2) return c; return -1; }
    // the scenario run: 10 s of 12 leads, and the engine's own timing of every atrial and ventricular
    // activation in the strip (start and end; for the ventricles also the end of repolarisation)
    function simulate(rec, strip = STRIP) {
      const M = recModel(rec), R = RHYTHMS[rec.rhythm];
      let S;
      if (R.induce) S = induce(M, rec);
      else { S = base(M, rec); if (R.start) R.start(S, rec, M, { matFoci }); if (R.vt) { S.run(2000); const c = rec.vx === 'scar' ? S.scarExitCell(rec.vxu) : rec.vx ? S.vtExitCell(rec.vx) : -1; S.startArrhythmia('vt', c >= 0 ? { cell: c, circuit: true, exit: rec.vx } : { cell: vtCell(M.A) }); } }   // (VT recipes without vx: the old site)
      if (!S) return null;
      S.run(R.induce || rec.rhythm === 'flutter' || rec.rhythm === 'flutterVar' ? 1500 : SETTLE);   // (flutter and the induced tachycardias have run 3–5 s in their own start-up)
      const rec12 = []; let t0 = null; const atr = new Set(), ven = new Set(), pulses = new Set(), stims = [], fired = new Set();
      S.onSample((t, v) => { if (t0 === null) t0 = t; rec12.push(Array.from(v)); });
      // timed events in the strip: the rhythm's own (a sinus pause) and ectopic beats
      const events = [...(R.at || []), ...rec.abn.flatMap((a) => ABN[a.k].at || [])].map(([t, fn]) => ({ t, fn }));
      const ects = rec.abn.filter((a) => ABN[a.k].ectopy);
      let repeat = null, ectCell = null;
      for (const [nth, ect] of ects.entries()) {   // (a second kind: at its own times, between the first one's)
        const er = LH.rng((rec.seed ^ (0xec70 + 977 * nth)) >>> 0), A = M.A, kind = ABN[ect.k].ectopy, low = LOW.includes(rec.rhythm), rr = 60000 / (R.rate ? rec.rate : (low && rec.esc && rec.esc.rate) || 72), afl = AF_FL.includes(rec.rhythm) || low;
        const pickCell = (f) => { const pool = []; for (let c = 0; c < M.nVox; c++) if (f(c)) pool.push(c); return pool[Math.floor(er() * pool.length)]; };
        const cell = ATRIAL.includes(kind) ? pickCell((c) => M.kind[c] === LH.KIND.ATRIAL && !M.seg[c]) : pickCell((c) => M.kind[c] === LH.KIND.VENT && A.epi[c]);
        if (ectCell === null || !ATRIAL.includes(kind)) ectCell = cell;   // (the ventricular one: its ventricle is named)
        // a PVC ~0.6 RR after the last QRS (after its T wave, before the next sinus beat conducts); a PAC ~0.65 RR
        // after the last P wave; a couplet: a second PVC 380 ms after the first
        const fire = () => {
          const lv = S.log.vent[S.log.vent.length - 1], next = S.nextSinus();
          if (kind === 'pac' || kind === 'acouplet') {
            // (its QRS after the last T wave: the PAC's P no earlier than the T end less about a PR; with a long QT
            // (hypocalcaemia, hypothermia) a fixed 0.65 RR put the conducted QRS on the T: the author, R on T)
            let tp = Math.max(next - 0.35 * rr, lv ? lv.on + S.qtEnd() - 120 : 0); if (tp <= S.t + 5) tp += rr; S.stimulateAt(cell, tp); stims.push({ t: tp, kind: 'pac' });
            if (kind === 'acouplet') { const t2 = tp + Math.max(440, 0.62 * rr, S.qtEnd() + 10); S.stimulateAt(cell, t2); stims.push({ t: t2, kind: 'pac' }); }   // (the second PAC early after the first)
            return;
          }
          // (the PVC well before the next sinus P, so it cannot fuse with the conducted beat (the author: a couplet's first beat
          // looked like fusion); seen too late in this cycle: tried again in the next)
          // (AF and flutter: no sinus P to wait for; the PVC at a fixed coupling after the last QRS, fired only when the cycle is
          // caught early enough, so a conducted beat cannot come first)
          if (afl) { const tq = lv.on + Math.max(400, 0.55 * rr, S.qtEnd() + 40); if (S.t + 5 > tq) return false; S.stimulateAt(cell, tq); stims.push({ t: tq, kind: 'pvc' }); if (kind === 'couplet') { S.stimulateAt(cell, tq + 380); stims.push({ t: tq + 380, kind: 'pvc' }); } return; }
          const tp = Math.max(S.t + 5, lv.on + Math.max(420, 0.6 * rr, S.qtEnd() + 40));   // (after the T wave, also with a long QT)
          const la = S.log.atrial[S.log.atrial.length - 1];
          if (tp > next - 40 || (la && la.on > lv.on)) return false;   // (a sinus P already on its way to the ventricles: fusion)
          { S.stimulateAt(cell, tp); stims.push({ t: tp, kind: 'pvc' }); if (kind === 'couplet') { S.stimulateAt(cell, tp + 380); stims.push({ t: tp + 380, kind: 'pvc' }); } }
        };
        const PATTERN = { vbig: ['v', 1], vtrig: ['v', 2], abig: ['a', 1], atrig: ['a', 2] }[kind];
        if (PATTERN) {
          // after every (bigeminy) or every second (trigeminy) sinus beat: a PVC 0.6 RR after the QRS, a PAC 0.65 RR after the P
          // (a fixed coupling interval, as in real bigeminy: a PVC just after the T wave (Bazett QT + 40–80 ms), a PAC
          // 0.6 RR after the P; constant through the strip; a beat seen too late to keep it is skipped, not fired late)
          const qt = 410 * Math.sqrt(rr / 1000), vCoup = Math.round(qt + 40 + 40 * er()), aCoup = Math.round(Math.max(380, 0.6 * rr));
          const [chamber, every] = PATTERN, st = { handled: -1e9, n: 0 }, isOwn = (t0x) => stims.some((x) => Math.abs(x.t - t0x) < 80 || (x.kind === 'pac' && t0x > x.t && t0x < x.t + 120));
          repeat = () => {
            if (S.t - t0 < 800 || S.t - t0 > strip - 700) return;
            const log = chamber === 'v' ? S.log.vent : S.log.atrial, b = log[log.length - 1];
            if (!b || b.on <= st.handled || isOwn(b.on)) return;
            st.handled = b.on; st.n++;
            if (st.n % every) return;
            // (never on the T: the coupling at least the measured T end (a PVC 40 ms after it; a PAC's QRS, a PR later, after it))
            const tp = b.on + (chamber === 'v' ? Math.max(vCoup, S.qtEnd() + 40) : Math.max(aCoup, S.qtEnd() + 10));
            if (tp < S.t + 2) return;
            S.stimulateAt(cell, tp); stims.push({ t: tp, kind: chamber === 'v' ? 'pvc' : 'pac' });
          };
        } else if (kind === 'nsvt' || kind === 'arun') {
          // one run of 3–6 PVCs (360–400 ms apart) or 4–7 PACs (380–420 ms apart), 3.6 s into the strip
          const n = kind === 'nsvt' ? 3 + Math.floor(er() * 4) : 4 + Math.floor(er() * 4), cyc = kind === 'nsvt' ? 360 + 40 * er() : 380 + 40 * er();
          events.push({ t: ects.length < 2 ? 3600 : nth ? 5600 : 1600, fn: () => {
            const lv = S.log.vent[S.log.vent.length - 1], next = S.nextSinus();
            if (afl) { const tq = lv.on + Math.max(400, 0.55 * rr, S.qtEnd() + 40); if (S.t + 5 > tq) return false; for (let i = 0; i < n; i++) { S.stimulateAt(cell, tq + i * cyc); stims.push({ t: tq + i * cyc, kind: 'pvc' }); } return; }
            const t1 = kind === 'nsvt' ? Math.max(S.t + 5, lv.on + Math.max(420, 0.6 * rr, S.qtEnd() + 40)) : Math.max(S.t + 5, next - 0.35 * rr, lv.on + S.qtEnd() - 120);   // (the run's first beat off the T)
            // (the run's first PVC well before the next sinus P, as for a single PVC: one fired as the sinus beat conducted
            // fused with it, on time, and the run read as a couplet (problem report 2026-11-23); seen too late: the next cycle)
            const la = S.log.atrial[S.log.atrial.length - 1];
            if (kind === 'nsvt' && (t1 > next - 40 || (la && la.on > lv.on))) return false;
            for (let i = 0; i < n; i++) { S.stimulateAt(cell, t1 + i * cyc); stims.push({ t: t1 + i * cyc, kind: kind === 'nsvt' ? 'pvc' : 'pac' }); }
          } });
        } else for (const t of kind === 'couplet' || kind === 'acouplet' ? [ects.length < 2 ? 3800 : nth ? 5600 : 1600] : ects.length < 2 ? [2600, 6600] : ects.some((x) => !['pvc', 'pac'].includes(ABN[x.k].ectopy)) ? (nth ? [5600, 7600] : [1400, 3400]) : nth ? [4200, 7400] : [1400, 5800]) events.push({ t, fn: fire });
      }
      for (let t = 0; t < strip; t += 100) {
        for (const e of events) if (!e.done && e.t >= t && e.t < t + 100) { e.done = true; if (e.fn(S, rec) === false && e.t < strip - 2500) { e.done = false; e.t = t + 100; } }
        if (repeat) { for (let u = 0; u < 5; u++) { if (t0 !== null) repeat(); S.run(20); } } else
        S.run(100);
        if (t % 500 === 400) { S.log.atrial.forEach((x) => atr.add(x)); S.log.vent.forEach((x) => ven.add(x)); if (S.device) S.device.markers.forEach((x) => { if (x.code === 'AP' || x.code === 'VP') pulses.add(x); }); S.fireLog.forEach((x) => { if (x.name === 'focus') fired.add(x); }); }   // (the logs keep 50 entries)
      }
      const inStrip = (x) => x.on - t0 >= 0 && x.on - t0 < strip;
      const rel = (x) => ({ on: x.on - t0, last: x.last - t0, end: x.repEnd ? x.repEnd - t0 : null, n: x.n });
      return { S, M, rec12, t0, A: [...atr].filter(inStrip).sort((a, b) => a.on - b.on).map(rel), V: [...ven].filter(inStrip).sort((a, b) => a.on - b.on).map(rel), ectCell, pulses: [...pulses].filter((x) => x.t - t0 >= 0 && x.t - t0 < strip).sort((a, b) => a.t - b.t).map((x) => ({ t: x.t - t0, ch: x.code === 'AP' ? 'A' : 'V' })), stims: stims.map((x) => ({ ...x, t: x.t - t0 })), foci: [...fired].filter((x) => x.t - t0 >= 0 && x.t - t0 < strip).map((x) => ({ t: x.t - t0, cell: x.cell })) };
    }
    // a 3.6 s sinus beat of the same heart (measurements for the fast tachycardias, whose T runs into the next QRS)
    // the twin's strip: long enough for a median of about four beats at the scenario's rate (3–6 s; irregular rhythms 6 s),
    // not the full 6 s at every rate: the twins were ~40% of the time spent making an ECG
    let TWIN_FAST = true;
    function twinStrip(rec) {
      if (!TWIN_FAST) return TWIN_STRIP;
      const R = RHYTHMS[rec.rhythm];
      if (['af', 'flutterVar', 'mat', 'sinusArr'].includes(rec.rhythm) || rec.abn.some((a) => ABN[a.k].pause || ABN[a.k].sinusNode)) return TWIN_STRIP;
      const rate = rec.esc ? rec.esc.rate : R.rate ? rec.rate : 72;
      return Math.round(Math.min(TWIN_STRIP, Math.max(3000, 4.5 * 60000 / rate)));
    }
    function sinusRead(M) {
      const S = new LH.Sim(M, { seed: 1 }); const r = []; S.onSample((t, v) => r.push(Array.from(v))); S.run(3600);
      const v = S.log.vent, vb = v[v.length - 2]; return read(r, Math.round(vb.on), v[v.length - 2].on - v[v.length - 3].on);
    }
    // the median beat (as clinical programs measure): every complete beat of the strip aligned at its
    // ventricular onset (engine timing), sample by sample the median of each lead
    // the beats an ectopic stimulus produced (a PVC itself; the early beat a PAC conducts)
    function ectopicBeats(sim, kind = null) {
      const out = new Set();
      for (const st of (sim.stims || []).filter((x) => !kind || x.kind === kind)) {
        const v = sim.V.find((x) => (st.kind === 'pac' ? x.on > st.t + 60 && x.on < st.t + 350 : x.on >= st.t - 5 && x.on <= st.t + 60));
        if (v) out.add(v);
      }
      return out;
    }
    // is a beat's QRS the sinus beats' own, as after an early atrial beat, also with a bundle branch block or pre-excitation
    // (Round 96)? The 12 leads over the QRS against the mean of the beats that are not ectopic: how alike (1: the same
    // shape), and how much wider
    function likeSinus(sim, v) {
      const ect = ectopicBeats(sim), n = sim.rec12.length, W = 170, own = sim.V.filter((x) => !ect.has(x) && x.on > 20 && x.on + W < n), at = Math.round(v.on); if (!own.length || at < 20 || at + W >= n) return true;
      const cut = (on) => Array.from({ length: 12 }, (_, k) => { const b = sim.rec12[on - 10][k]; return Array.from({ length: W / 4 }, (_x, i) => sim.rec12[on - 10 + 4 * i][k] - b); }).flat();
      const all = own.map((x) => cut(Math.round(x.on))), mean = all[0].map((_, i) => all.reduce((t, x) => t + x[i], 0) / all.length), x = cut(at);
      const dot = (p, q) => p.reduce((t, y, i) => t + y * q[i], 0), dur = own.map((y) => y.last - y.on).sort((p, q) => p - q)[own.length >> 1];
      return dot(x, mean) / Math.sqrt(dot(x, x) * dot(mean, mean) || 1) > 0.85 && v.last - v.on < dur + 30;
    }
    // electrical alternans: the QRS height (peak to peak) of neighbouring beats, one tall, one short all along the strip; the
    // difference as a share of the mean, in the leads given (0: no steady alternation)
    function alternans(sim, leads = ['II', 'V2', 'V3']) {
      const vs = sim.V.filter((v) => v.on > 20 && v.last + 30 < sim.rec12.length); if (vs.length < 6) return 0;
      return Math.min(...leads.map((n) => {
        const k = LEADS.indexOf(n), h = vs.map((v) => { let lo = Infinity, hi = -Infinity; for (let t = Math.round(v.on) - 10; t < v.last + 25; t++) { const x = sim.rec12[t][k]; if (x < lo) lo = x; if (x > hi) hi = x; } return hi - lo; });
        const d = h.slice(1).map((x, i) => x - h[i]); if (!d.every((x, i) => !i || x * d[i - 1] < 0)) return 0;
        return (d.reduce((s, x) => s + Math.abs(x), 0) / d.length) / (h.reduce((s, x) => s + x, 0) / h.length);
      }));
    }
    // T-wave shape on a median beat (Meyers et al., JACC Adv 2025, hyperacute T waves: magnitude = T area relative to the QRS
    // amplitude; symmetry = peak-to-end against onset-to-peak). Per lead: mag = upright T area (mV·ms, above half... the whole
    // positive lobe from the J point + 20 ms) / QRS peak-to-peak (mV), in ms; sym = falling half-width / rising half-width at
    // half the T's height (a normal T rises slowly and falls fast, below 1; hyperacute nearer 1). Baseline: the PR segment.
    function tShape(med, n) {
      const k = LEADS.indexOf(n), x = (t) => med.rec[t][k], on = Math.round(med.hint), j = Math.round(med.qrsEnd);
      let b0 = 0; for (let t = on - 20; t < on - 10; t++) b0 += x(t) / 10;
      let lo = Infinity, hi = -Infinity; for (let t = on; t <= j; t++) { lo = Math.min(lo, x(t) - b0); hi = Math.max(hi, x(t) - b0); }
      const end = Math.min(med.rec.length - 1, j + 450);
      let pk = -1, pv = 0; for (let t = j + 40; t < end; t++) if (x(t) - b0 > pv) { pv = x(t) - b0; pk = t; }
      if (pk < 0 || pv < 0.05) return { mag: 0, sym: 0, amp: +pv.toFixed(2) };
      let a = pk; while (a > j + 20 && x(a) - b0 > pv / 2) a--;
      let e = pk; while (e < end && x(e) - b0 > pv / 2) e++;
      let area = 0; for (let t = j + 20; t < end; t++) area += Math.max(0, x(t) - b0);
      return { mag: +(area / Math.max(0.1, hi - lo)).toFixed(0), sym: +((e - pk) / Math.max(1, pk - a)).toFixed(2), amp: +pv.toFixed(2) };
    }
    function medianBeat(sim) {
      // (the RR for QTc and the window: the shorter, sinus cycle, not a pause of SA block or around an ectopic beat)
      const ect = ectopicBeats(sim), { rec12 } = sim, V = sim.V.filter((v) => !ect.has(v)), rrs = V.slice(1).map((v, i) => v.on - V[i].on), rr = rrs.length ? rrs.slice().sort((a, b) => a - b)[Math.floor(rrs.length * 0.25)] : 833;
      const pre = Math.round(Math.min(520, Math.max(250, rr - 250))), post = Math.round(Math.min(650, rr - 20));
      let baseGap = 0, use = V.filter((v) => Math.round(v.on) - pre >= 0 && Math.round(v.on) + post < rec12.length);
      // (fast irregular rhythms (AF at 130 or more): the beats that follow a longer cycle, whose baseline is clear of the
      // previous T wave. The reader took the rounded top of a tall T for the baseline and saw Q waves, ST depression and
      // T inversion in a 15-minute LAD occlusion with tall upright T waves; Round 73)
      if (rrs.length >= 8) {
        const mu = rrs.reduce((x, y) => x + y, 0) / rrs.length, cv = Math.sqrt(rrs.reduce((x, y) => x + (y - mu) ** 2, 0) / rrs.length) / mu;
        const gap = new Map(sim.V.map((v, i) => [v, i ? v.on - (sim.V[i - 1].end || sim.V[i - 1].last + 300) : -1])), clear = use.filter((v) => gap.get(v) >= 160);
        if (cv > 0.08 && clear.length < 0.75 * use.length) use = clear.length >= 5 ? clear : use.slice().sort((x, y) => gap.get(y) - gap.get(x)).slice(0, 3);
        if (sim.S.arrhythmia && sim.S.arrhythmia.type === 'af') baseGap = Math.round(Math.min(...use.map((v) => gap.get(v))));
      }
      const ons = use.map((v) => Math.round(v.on));
      if (ons.length < 3) return null;
      const out = [], col = new Float64Array(ons.length);
      for (let i = 0; i < pre + post; i++) {
        const row = new Array(12);
        for (let k = 0; k < 12; k++) { for (let j = 0; j < ons.length; j++) col[j] = rec12[ons[j] - pre + i][k]; const sorted = Array.from(col).sort((a, b) => a - b); row[k] = sorted[sorted.length >> 1]; }
        out.push(row);
      }
      // (the end of ventricular activation, from the engine: the earliest QRS end the reader may take)
      const dur = V.map((v) => v.last - v.on).sort((a, b) => a - b), qrsEnd = pre + dur[dur.length >> 1] + 5;
      return { rec: out, hint: pre, rr, n: ons.length, qrsEnd, baseGap };
    }

    // ---------------------------------------------------------------- what a student would see
    // 1. Rhythm (engine timing): the rate, and whether the P waves can be seen (not inside a QRS or T wave).
    function pVisibility(sim) {
      const { A, V } = sim, overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
      let hidden = 0, n = 0;
      for (const a of A) {
        if (a.on < 200 || a.on > STRIP - 300) continue;
        if ((sim.stims || []).some((x) => Math.abs(a.on - x.t) < 400)) continue;   // (a P next to an ectopic beat: hidden by it, as expected)
        // (a retrograde P from an escape beat (a QRS no P conducted) sits in that QRS, as expected)
        if (V.some((v) => a.on >= v.on - 20 && a.on <= v.on + 200 && !A.some((x) => v.on - x.on > 60 && v.on - x.on < 300))) continue;
        const d = Math.max(40, a.last - a.on + 20); let cover = 0;   // (P wave ≈ atrial activation + 20 ms)
        for (const v of V) cover += overlap(a.on, a.on + d, v.on - 5, (v.end || v.last + 300));
        n++; if (cover / d > 0.5) hidden++;
      }
      return { n, hidden, share: n ? hidden / n : 0 };
    }
    // 2. Morphology: each abnormality on its own, with its published criteria measured on the median beat
    //    (no chained rules: LBBB does not stop LAFB from being looked at), and
    // 3. visibility: the same heart without that abnormality (the "twin") must differ by at least 1 mm
    //    (0.5 mm for P waves) somewhere in the median beat; the leads that differ most are highlighted.
    const NEXT = { II: ['III', 'aVF'], III: ['II', 'aVF'], aVF: ['II', 'III'], I: ['aVL'], aVL: ['I'], V1: ['V2'], V2: ['V1', 'V3'], V3: ['V2', 'V4'], V4: ['V3', 'V5'], V5: ['V4', 'V6'], V6: ['V5'] };
    const GROUPS = { septal: ['V1', 'V2'], anterior: ['V3', 'V4'], lowLateral: ['V5', 'V6'], highLateral: ['I', 'aVL'], inferior: ['II', 'III', 'aVF'] };
    const contiguous = (set) => set.filter((n) => (NEXT[n] || []).some((m) => set.includes(m)));
    // the infarct's wall in words, from the territories its Q waves reach (those the site allows): inferolateral, …
    const wallName = (ex, terr) => {
      const t = terr.filter((x) => ex.req.includes(x) || ex.ok.includes(x)), has = (x) => t.includes(x);
      if (has('inferior') && has('lateral')) return 'inferolateral';
      if (has('anterior') && has('lateral')) return has('septal') ? 'extensive anterior' : 'anterolateral';
      if (has('anterior') && has('septal')) return 'anteroseptal';
      return ex.req.join('/');
    };
    // (the territories where a change shows in at least two of the territory's own leads: one lead at a border, V4 beside
    // V5–V6, does not make the anterior wall)
    const terrStrong = (leads) => Object.keys(RL).filter((t) => RL[t].filter((n) => leads.includes(n)).length >= 2);
    const terrOf = (leads) => [...new Set(Object.entries(GROUPS).filter(([, g]) => g.some((n) => leads.includes(n))).map(([t]) => territory(t)))];
    const steLeads = (L) => contiguous(LEADS.filter((n) => n !== 'aVR' && L[n].stJ >= (n === 'V2' || n === 'V3' ? 0.2 : 0.1)));
    // ST depression (4th UDMI, at the stricter teaching threshold): ≥ 1 mm at J+80 ms, horizontal or
    // downsloping (the ST rises < 0.5 mm from the J point to J+80: upsloping depression is nonspecific), in
    // two contiguous leads (aVR and V1 not counted)
    // (lead groups also accepted for a region-specific finding (the author, 2026-11-18: err on the side of caution, by the
    // textbook rule): any group with a lead in a pair of contiguous leads that meets the finding's criteria, so a group whose
    // second lead falls short, or a pair spanning two groups (V4–V5), costs nothing. ST depression ≥ 0.5 mm (4th UDMI),
    // ST elevation by steLeads (1 mm; 2 mm in V2–V3), T inversion by twiLeads (≥ 1 mm with a prominent R), Q waves by qLeads)
    const groupsOf = (leads) => Object.keys(RL).filter((t) => RL[t].some((n) => leads.includes(n)));
    const dipped = (L) => groupsOf(contiguous(LEADS.filter((n) => n !== 'aVR' && L[n].stJ <= -0.05)));
    const raised = (L) => groupsOf(steLeads(L));
    const inverted = (L) => groupsOf(twiLeads(L));
    const qGroups = (L) => groupsOf(qLeads(L));
    // (measured at the J point, as the 4th UDMI does (the author, 2026-11-24; was J+80); horizontal or downsloping: the ST at
    // J+80 not 0.5 mm or more above it)
    const stdLeads = (L) => contiguous(LEADS.filter((n) => !['aVR', 'V1'].includes(n) && L[n].stJ <= -0.1 && L[n].st80 - L[n].stJ < 0.05));
    // T inversion (4th UDMI): ≥ 1 mm in two contiguous leads with a prominent R wave (R/S > 1); aVR, III and
    // V1 not counted
    // (behind Q/QS waves the R is gone and inverted T still counts)
    // (lead III counts with aVF or II beside it, never alone: a lone inverted T in III is normal)
    const twiLeads = (L) => contiguous(LEADS.filter((n) => !['aVR', 'V1'].includes(n) && L[n].T <= -0.1 && (L[n].R > L[n].S || L[n].qs || L[n].q.dur >= 30)));
    // (4th UDMI: lead III counts with aVF or II beside it (contiguous), never alone)
    // (Round 66, the author: a 30–32 ms, 1.3 mm q in V5 is not a Q wave anyone sees at 25 mm/s. Outside V2–V3 a lead counts
    // with a QS, a Q of at least 40 ms (one small square), or a Q of at least 30 ms that is at least 2 mm deep)
    // (the author, 2026-11-24: also a Q deeper than 25% of the QRS height (R plus the deepest negative deflection), with the
    // same 30 ms floor: this model's normal inferior q is 23–31 ms and 24–60% of its small QRS, so without the floor every
    // normal ECG would show inferior Q waves)
    const qBig = (x) => -x.q.amp > 0.25 * (x.R + x.neg) && x.q.amp <= -0.05;
    const qLeads = (L) => contiguous(LEADS.filter((n) => (n === 'V2' || n === 'V3' ? L[n].q.dur >= 20 || L[n].qs : ['I', 'II', 'III', 'aVL', 'aVF', 'V4', 'V5', 'V6'].includes(n) && ((L[n].q.dur >= 40 && L[n].q.amp <= -0.1) || (L[n].q.dur >= 30 && (L[n].q.amp <= -0.2 || qBig(L[n]))) || L[n].qs))));
    // (Q waves named in a key line or highlighted: only where a reader sees them. Outside V2–V3 a QS, a Q of 40 ms or more, or a
    // 30 ms Q at least half the QRS's largest deflection: a 3 mm q in front of a 9 mm S is not an infarct Q to the eye (the
    // author's problem report 2026-11-30, old proximal circumflex infarct: II and aVF named). The others stay accepted.)
    const qClear = (n, x) => n === 'V2' || n === 'V3' || x.qs || (x.q.amp <= -0.1 && (x.q.dur >= 40 || (x.q.dur >= 30 && -x.q.amp >= 0.5 * Math.max(x.R, x.S))));
    const qNamed = (ls, L) => ls.filter((n) => qClear(n, L[n]));
    // (key lines for ischaemia: the finding, then its cause on this ECG, short (the author, 2026-12-01: "Acute inferior STEMI:
    // proximal RCA, 1 hour after occlusion. Reciprocal changes in I and aVL"); why ST rises or Q waves form is the Learn
    // section's)
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const andList = (ls) => (ls.length > 1 ? `${ls.slice(0, -1).join(', ')} and ${ls[ls.length - 1]}` : ls[0] || '');
    const ago = (h) => (h < 1 ? `${Math.round(h * 60)} minutes` : h < 24 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`);
    const causeOf = (a) => {
      const site = a.site ? MI_SITES[a.site].name : '', h = a.h || ABN[a.k].isch;
      if (a.k === 'narrow') return `${cap(site)} narrowing`;
      if (a.k === 'multinarrow') return `${cap(andList((a.sites || [a.site]).map((x) => MI_SITES[x].name)))} narrowed`;
      if (a.k === 'oldmi') return `Old ${site} infarct`;
      return `${cap(site)}, ${ago(h)} after occlusion`;
    };
    // (the mirror image: ST depression (as seen) in the limb leads facing away: I, aVL for an inferior STEMI; II, III, aVF for an
    // anterior or lateral one. Right ventricle: an inferior STEMI with ST elevation in V1 (III above II points to the RCA, not
    // to the right ventricle))
    const mirrorOf = (L, up) => stdSeen(L).filter((n) => (up.some((x) => ['II', 'III', 'aVF'].includes(x)) ? ['I', 'aVL'] : ['II', 'III', 'aVF']).includes(n) && !up.includes(n));
    const rightSided = (L, up) => up.some((x) => ['II', 'III', 'aVF'].includes(x)) && L.V1.stJ >= 0.1;
    const recipNote = (L, up) => { const m = mirrorOf(L, up); return (m.length >= 2 ? ` Reciprocal changes in ${andList(m)}.` : '') + (rightSided(L, up) ? ' Consider right sided involvement.' : ''); };
    // (the ST depression chips with a STEMI asked (ST depression, reciprocal, posterior MI): the mirror leads, V1–V3 with an
    // inferior or lateral STEMI (consider the posterior wall), the right ventricle, other depressed leads (the author, 2026-12-01))
    const depressionNote = (L, up) => {
      const dn = stdSeen(L).filter((n) => !up.includes(n)), m = mirrorOf(L, up), out = [];
      const post = !up.some((n) => ['V1', 'V2', 'V3'].includes(n)) && up.some((n) => ['II', 'III', 'aVF', 'I', 'aVL', 'V5', 'V6'].includes(n)) ? dn.filter((n) => ['V1', 'V2', 'V3'].includes(n)) : [];
      const rest = dn.filter((n) => !m.includes(n) && !post.includes(n));
      if (m.length >= 2) out.push(`Reciprocal ST depression in ${andList(m)}.`);
      if (post.length >= 2) out.push(`ST depression in ${andList(post)}: consider posterior wall involvement.`);
      if (rightSided(L, up)) out.push('Consider right sided involvement.');
      if (rest.length >= 2) out.push(`ST depression also in ${andList(rest)}.`);
      return out.join(' ');
    };
    // (ST depression seen, to accept it as also true: horizontal or downsloping as asked, or upsloping but still down at J+80
    // (an upsloping 2 mm depression in V3 is still ST depression to the eye: the author's problem report 2026-11-30))
    // (1 mm as shown on the key's own measurements (0.95 rounds to 1.0); upsloping counts while still 0.5 mm down at J+80: the
    // reciprocal inferior depression of a recent anterior infarct, 1.8 mm at J, 0.8 mm at J+80, is named by readers)
    const stdSeen = (L) => contiguous(LEADS.filter((n) => n !== 'aVR' && L[n].stJ <= -0.095 && (L[n].st80 - L[n].stJ < 0.05 || L[n].st80 <= -0.05)));
    // (ischaemic changes a reader would name: an ischaemic finding under its criteria with these on the ECG has them asked as
    // they are (seenIsch), so the key never calls an abnormal ECG normal)
    const ischSeen = (L) => [steLeads(L), stdSeen(L), qNamed(qLeads(L), L), twiLeads(L)].some((ls) => contiguous(ls).length >= 2);
    // criteria (ACC/AHA 2009 conduction, Sokolow-Lyon, 4th UDMI, the reader's P-wave and Brugada
    // rules; tools/reader.js has the sources) → { ok, why, leads }
    function criteria(k, a, m, L) {
      const yes = (ok, why, leads, leads2) => ({ ok: !!ok, why, leads, leads2 });
      const latR = (n) => L[n].posShare >= 0.6 && L[n].q.dur === 0;
      switch (k) {
        case 'avb1': return yes(m.pr !== null && m.pr > 200, `PR ${m.pr}`);
        case 'rae': return yes(m.pAmp && m.pAmp.II >= 0.25, `P in II ${m.pAmp && m.pAmp.II} mV`);
        case 'lae': return yes(m.pdur !== null && m.pdur >= 120 && m.pNotch >= 40, `P ${m.pdur} ms, notch ${m.pNotch} ms`);
        case 'bae': return yes(m.pAmp && m.pAmp.II >= 0.25 && m.pdur >= 120 && m.pNotch >= 40, `P ${m.pAmp && m.pAmp.II} mV, ${m.pdur} ms, notch ${m.pNotch}`);
        case 'lafb': return yes(m.axis <= -45 && m.axis >= -90 && L.aVL.q.dur > 0 && L.aVL.R > L.aVL.S && ['II', 'III', 'aVF'].every((n) => L[n].S > L[n].R), `axis ${m.axis}°`);
        case 'lpfb': return yes(m.axis > 90 && m.axis <= 180 && L.I.S > L.I.R && L.III.q.dur > 0 && L.III.R > L.III.S, `axis ${m.axis}°`);
        // (with heart failure the R's first hump is the taller one, so its peak comes early; the QRS is 170–190 ms with a slurred, notched R)
        case 'lbbb': return yes(m.qrs >= 120 && (latR('V6') || latR('I')) && (Math.max(L.V6.rpt, L.I.rpt) > 60 || (a.hf && m.qrs >= 150)) && (L.V1.qs || L.V1.R < L.V1.neg), `QRS ${m.qrs} ms`);
        case 'rbbb': return yes(m.qrs >= 120 && ((L.V1.rPrime > 0 && L.V1.rPrime > L.V1.rFirst) || (L.V2.rPrime > 0 && L.V2.rPrime > L.V2.rFirst) || (L.V1.R > L.V1.S && L.V1.rpt > 50)) && (L.I.sWide >= 40 || L.V6.sWide >= 40 || L.I.S > L.I.R || L.V6.S > L.V6.R), `QRS ${m.qrs} ms`);
        case 'wpw': return yes(m.pr !== null && m.pr < 120 && m.qrs >= 110 && m.upstroke >= 50, `PR ${m.pr}, QRS ${m.qrs}, upstroke ${m.upstroke}`);
        case 'lvh': { const sok = L.V1.S + Math.max(L.V5.R, L.V6.R); return yes(sok >= 3.5, `Sokolow ${sok.toFixed(2)}`); }   // (Sokolow-Lyon only, as the reader)
        case 'rvh': return yes((m.axis > 90 || m.axis < -90) && (L.V1.R > L.V1.S || L.V1.R >= 0.7), `axis ${m.axis}°, R V1 ${L.V1.R}`);
        // S1Q3T3 (McGinn & White 1935): an S of at least 1.5 mm in I, a Q of at least 1.5 mm in III and an inverted T in III; here
        // also T inversion in two of V1–V3, the commoner sign of right ventricular strain
        case 'rvs': { const inv = ['V1', 'V2', 'V3'].filter((n) => L[n].T <= -0.1); return yes(L.I.S >= 0.15 && L.III.q.amp <= -0.15 && L.III.T <= -0.1 && inv.length >= 2, `S in I ${(L.I.S * 10).toFixed(1)}, Q in III ${(-L.III.q.amp * 10).toFixed(1)}, T in III ${(L.III.T * 10).toFixed(1)} mm, T inversion in ${inv.join(' ') || 'none of V1–V3'}`, ['I', 'III', ...inv]); }
        case 'nsstt': {
          // flat T (within ±0.5 mm) in two contiguous leads where T is normally upright, and neither the
          // ischemic T-inversion nor the ST-depression rule met (else it is not non-specific)
          const UP = ['I', 'II', 'aVF', 'V3', 'V4', 'V5', 'V6'], nb = { I: [], II: ['aVF'], aVF: ['II'], V3: ['V4'], V4: ['V3', 'V5'], V5: ['V4', 'V6'], V6: ['V5'] };
          const flat = UP.filter((n) => Math.abs(L[n].T) <= 0.05), fc = flat.filter((n) => nb[n].some((x) => flat.includes(x)));   // (flat: within ±0.5 mm)
          const twi = twiLeads(L), std = stdLeads(L);
          return yes(fc.length >= 2 && !twi.length && !std.length, `flat T in ${fc.join(' ') || 'none'}${twi.length ? `, T inversion in ${twi.join(' ')}` : ''}${std.length ? `, ST depression in ${std.join(' ')}` : ''}`, fc);
        }
        case 'narrow': {
          // subendocardial ischemia: horizontal or downsloping ST depression ≥ 1 mm (stdLeads), no ST-elevation
          // criteria met
          const std = stdLeads(L);
          // (the author, 2026-11-23: ST depression under 1 mm is a non-specific ST-T abnormality, from 1 mm ST depression: a
          // narrowing whose depression stays under 1 mm (≥ 0.5 mm in two contiguous leads, or flat T) is asked as non-specific)
          if (std.length < 2 && !steLeads(L).length && LEADS.every((n) => ['aVR', 'V1'].includes(n) || L[n].stJ > -0.1)) {   // (no lead at 1 mm or more: a 1 mm depression is read by eye as ST depression)
            const ns = criteria('nsstt', a, m, L), dip = contiguous(LEADS.filter((n) => !['aVR', 'V1'].includes(n) && L[n].stJ <= -0.05));
            if (dip.length >= 2 || ns.ok) return { ...yes(true, `ST depression under 1 mm in ${dip.map((n) => `${n} ${(L[n].stJ * 10).toFixed(1)}`).join(', ') || 'none'}${ns.ok ? `; ${ns.why}` : ''}: non-specific`, dip.length >= 2 ? dip : ns.leads), nonspecific: true };
          }
          return yes(std.length >= 2 && !steLeads(L).length, `ST depression (J point) in ${std.map((n) => `${n} ${(L[n].stJ * 10).toFixed(1)}`).join(', ') || 'none ≥ 1 mm horizontal'}${steLeads(L).length ? `, ST elevation in ${steLeads(L).join(' ')}` : ''}`, std);
        }
        case 'hyper': {
          // textbook: T ≥ 5 mm in a limb lead or ≥ 10 mm in a chest lead, in two contiguous leads of the
          // territory, with no ST elevation criteria met (the rise over the same heart's T, ≥ 1.4×, is checked on the twin)
          const ex = MI_SITES[a.site].ste, terrLeads = ex.req.flatMap((t) => RL[t]);
          // (Round 73: in the chest leads one of them ≥ 10 mm and its neighbours ≥ 8: the model's mid-LAD T, twice this heart's
          // own, is 10.5 mm in V3 and 9 in V4, and was never asked)
          let tall = contiguous(LEADS.filter((n) => terrLeads.includes(n) && L[n].T >= (n.startsWith('V') ? 0.8 : 0.5)));
          if (tall.every((n) => n.startsWith('V')) && !tall.some((n) => L[n].T >= 1.0)) tall = [];
          return yes(tall.length >= 2 && !steLeads(L).length, `T ${tall.map((n) => `${n} ${(L[n].T * 10).toFixed(0)} mm`).join(', ') || 'not tall'}${steLeads(L).length ? ', ST elevation already' : ''}`, tall);
        }
        case 'multinarrow': {
          // diffuse: ST depression in at least four leads over two or more territories, ST up ≥ 1 mm in aVR, no ST elevation elsewhere
          const std = stdLeads(L);
          return yes(std.length >= 4 && terrOf(std).length >= 2 && L.aVR.stJ >= 0.1 && !steLeads(L).length, `ST depression in ${std.join(' ') || 'none'}, aVR ${(L.aVR.stJ * 10).toFixed(1)} mm`, std);
        }
        case 'recent': {
          const q = qLeads(L), terr = terrOf(qNamed(q, L)), ex = MI_SITES[a.site].q, twi = twiLeads(L);
          return yes(ex.req.some((t) => terr.includes(t)) && twi.length >= 2, `Q waves in ${q.join(' ') || 'none'}, T inversion in ${twi.join(' ') || 'none'}`, q, twi);
        }
        case 'stemi': case 'evolving': case 'oldmi': {
          const leads = k !== 'oldmi' ? steLeads(L) : qLeads(L), terr = terrOf(k !== 'oldmi' ? leads : qNamed(leads, L)), ex = MI_SITES[a.site][k !== 'oldmi' ? 'ste' : 'q'];
          return yes(ex.req.some((t) => terr.includes(t)), `${k !== 'oldmi' ? 'ST elevation' : 'Q waves'} in ${leads.join(' ') || 'none'}`, leads);
        }
        case 'peri': {
          const ste = steLeads(L), std = contiguous(LEADS.filter((n) => n !== 'aVR' && L[n].stJ <= -0.05)).filter((n) => n !== 'V1');
          const diffuse = ste.length >= 4 && terrOf(ste).length >= 2 && L.aVR.stJ <= -0.05 && !std.length;
          if (a.noP) {
            // (AF: no PR segment; the ST must be concave upward: at J+40 below the chord from J to J+80)
            const conc = ste.filter((n) => L[n].st40 < (L[n].stJ + L[n].st80) / 2 - 0.005);
            return yes(diffuse && conc.length >= Math.ceil(ste.length / 2), `ST up in ${ste.join(' ')}, concave in ${conc.join(' ')}, aVR ${L.aVR.stJ}`, ste);
          }
          // (PR depression in II or elevation in aVR, in the fixed window before the QRS or at its deepest after the P: with a
          // first-degree block or a broad P the fixed window misses it)
          // (PR depression is supportive, not required: where the PR segment cannot be judged (PR over 200 ms: the atria have
          // repolarised before the QRS; under 40 ms from the end of the P to the QRS: a broad P) the diffuse ST pattern stands
          // alone (the author, 2026-11-24))
          const prJudged = !(m.pr > 200 || (m.pdur && m.pr - m.pdur < 40));
          const prOk = !prJudged || (m.prSeg && (m.prSeg.II <= -0.08 || m.prSeg.aVR >= 0.08 || (m.prDeep && (m.prDeep.II <= -0.08 || m.prDeep.aVR >= 0.08))));
          return yes(diffuse && prOk, `ST up in ${ste.join(' ')}, aVR ${L.aVR.stJ}, PR ${m.prDeep ? `II ${(m.prDeep.II * 10).toFixed(1)}, aVR ${(m.prDeep.aVR * 10).toFixed(1)} mm` : 'not measured'}`, ste);
        }
        // electrolytes (Round 51): the change itself is checked on the twin (visible); here the textbook measure
        case 'hyperK': case 'hyperK2': { const tall = ['V2', 'V3', 'V4', 'II'].filter((n) => L[n].T >= (n === 'II' ? 0.7 : 0.9)); return yes(tall.length, `T ${tall.map((n) => `${n} ${(L[n].T * 10).toFixed(0)} mm`).join(', ') || 'not tall'}${k === 'hyperK2' ? `, QRS ${m.qrs} ms` : ''}`, tall); }
        case 'wellensB': { const inv = ['V2', 'V3', 'V4'].filter((n) => L[n].T <= -0.15); return yes(inv.length >= 2 && !qLeads(L).length && !steLeads(L).length, `T ${['V2', 'V3', 'V4'].map((n) => `${n} ${(L[n].T * 10).toFixed(1)}`).join(', ')} mm${qLeads(L).length ? ', Q waves' : ''}`, inv); }
        case 'wellensA': { const bi = ['V2', 'V3'].filter((n) => L[n].tTerm < -0.03); return yes(bi.length >= 1 && !qLeads(L).length && !steLeads(L).length, `terminal T ${['V2', 'V3'].map((n) => `${n} ${(L[n].tTerm * 10).toFixed(1)}`).join(', ')} mm`, ['V2', 'V3']); }
        case 'hypoK': return yes(true, 'U waves (engine: slow terminal repolarisation)', ['V2', 'V3']);
        case 'hypoCa': return yes(m.qtc !== null && m.qtc >= 460, `QTc ${m.qtc}`);
        case 'hyperCa': return yes(m.qtc !== null && m.qtc <= 370, `QTc ${m.qtc}`);
        case 'longqt': return yes(m.qtc !== null && m.qtc >= 480, `QTc ${m.qtc}`);
        // the scoop: the ST at J+40 at least 0.5 mm down and at or below the J point in two contiguous leads with a tall R; QTc under 400
        case 'digoxin': { const sc = contiguous(['I', 'II', 'aVF', 'V5', 'V6'].filter((n) => L[n].st40 <= -0.05 && L[n].st40 <= L[n].stJ && L[n].R > L[n].S)); return yes(sc.length >= 2 && (a.noP || (m.qtc !== null && m.qtc < 400)), `scooped ST in ${sc.map((n) => `${n} ${(L[n].st40 * 10).toFixed(1)}`).join(', ') || 'no two leads'}, QTc ${m.qtc}`, sc); }
        // (J point up 1 mm in two contiguous leads of V2–V5, the ST falling away from it (concave, not a sustained elevation), V6 ST/T
        // under 0.25 and no PR depression: not pericarditis)
        case 'erepol': { const up = contiguous(['V2', 'V3', 'V4', 'V5'].filter((n) => L[n].stJ >= 0.095 && L[n].st80 < L[n].stJ && L[n].T > 0)), v6 = L.V6.T > 0 ? L.V6.st80 / L.V6.T : 0; return yes(up.length >= 2 && v6 < 0.25 && !(m.prSeg && m.prSeg.II <= -0.08), `J point ${up.map((n) => `${n} ${(L[n].stJ * 10).toFixed(1)}`).join(', ') || 'not up'} mm, V6 ST/T ${v6.toFixed(2)}`, up); }
        case 'effusion': { const big = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].filter((n) => L[n].R + L[n].neg >= 0.5); return yes(!big.length && m.alternans >= 0.1, `limb leads ${big.length ? `over 5 mm: ${big.join(' ')}` : 'all under 5 mm'}, beat-to-beat change ${Math.round(100 * (m.alternans || 0))}%`); }
        case 'hypothermia': return yes(true, 'J (Osborn) waves (engine: epicardial notch)', ['II', 'V4', 'V5']);
        case 'brugada': { const b = ['V1', 'V2'].filter((n) => L[n].stJ >= 0.2 && L[n].stJ > L[n].st40 && L[n].st40 > L[n].st80 && L[n].tTerm < -0.03); return yes(b.length, `coved ST in ${b.join(' ') || 'neither V1 nor V2'}`, b); }
      }
      return yes(false, 'no criteria');
    }
    // Sgarbossa criteria, Smith-modified (Round 52): a STEMI in LBBB. Concordant ST elevation ≥ 1 mm (positive QRS),
    // concordant ST depression ≥ 1 mm in V1–V3 (negative QRS), or discordant ST elevation ≥ 1 mm and ≥ 25% of the S wave
    function sgarbossa(L) {
      const conc = LEADS.filter((n) => L[n].net > 0 && L[n].stJ >= 0.1), dep = ['V1', 'V2', 'V3'].filter((n) => L[n].net < 0 && L[n].stJ <= -0.1);
      const exc = LEADS.filter((n) => n !== 'aVR' && L[n].net < 0 && L[n].stJ >= 0.1 && L[n].stJ >= 0.25 * L[n].neg);
      const why = [conc.length ? `concordant ST elevation in ${conc.join(', ')}` : '', dep.length ? `concordant ST depression in ${dep.join(', ')}` : '', exc.length ? `discordant ST elevation ≥ 25% of the S in ${exc.join(', ')}` : ''].filter(Boolean).join('; ');
      return { ok: !!(conc.length || dep.length || exc.length), why: why || 'no Sgarbossa criterion', leads: [...new Set([...conc, ...dep, ...exc])] };
    }
    // a pacemaker strip read from the engine's own pulses and beats: { ok, why, line (a failure's), caliper }
    function paceRead(R, rec, sim) {
      const P = sim.pulses.filter((x) => x.t > 150 && x.t < STRIP - 250), Vp = P.filter((x) => x.ch === 'V'), Ap = P.filter((x) => x.ch === 'A'), iv = 60000 / rec.low;
      // (a pulse captures when its chamber's activation starts within 60 ms of it)
      const after = (log, x) => log.some((v) => v.on >= x.t - 5 && v.on <= x.t + 60), lost = Vp.filter((x) => !after(sim.V, x)), got = Vp.filter((x) => after(sim.V, x));
      const native = sim.V.filter((v) => v.on > 200 && v.on < STRIP - 250 && !sim.pulses.some((x) => x.ch === 'V' && v.on >= x.t - 5 && v.on <= x.t + 60));
      const since = (x) => { const v = sim.V.filter((q) => q.on < x.t - 5).pop(); return v ? x.t - v.on : Infinity; };
      const span = (a, b, label) => ({ t0: Math.round(a), t1: Math.round(b), label }), main = R.pace === 'atrial' ? Ap : Vp;
      const pair = main.length > 3 ? span(main[1].t, main[2].t, `${Math.round(main[2].t - main[1].t)} ms = ${Math.round(60000 / (main[2].t - main[1].t))}/min`) : null;
      const why = `pacemaker: ${Ap.length} atrial and ${Vp.length} ventricular pulses, ${lost.length} without capture, ${native.length} beats of the heart's own`;
      const n = (k) => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][k] || String(k);
      if (R.fail === 'noCapture') return { ok: lost.length >= 2 && got.length >= 3, why, caliper: null, line: `Failure to capture: ${n(lost.length).replace(/^./, (c) => c.toUpperCase())} spikes on time with no QRS after them. The pacemaker fires, but the ventricle does not respond: a displaced lead, a risen threshold or too low an output.` };
      if (R.fail === 'undersensing') {
        // (a spike sooner after a beat than the lower rate's interval: that beat was not seen)
        const early = Vp.filter((x) => since(x) < 0.8 * iv), v = early[0] && sim.V.filter((q) => q.on < early[0].t - 5).pop();
        return { ok: early.length >= 3 && native.length >= 4, why: `${why}, ${early.length} spikes too early after a beat`, caliper: v ? span(v.on, early[0].t, `spike ${Math.round(early[0].t - v.on)} ms after a beat (due at ${Math.round(iv)})`) : null,
          line: `Undersensing: Spikes keep marching at ${rec.low}/min through the patient's own beats, some of them right after a QRS or on a T wave. The pacemaker does not see the R waves, so it is not held back by them.` };
      }
      if (R.fail === 'oversensing') {
        // (a stretch with no spike and no beat for well over the lower rate's interval)
        const ev = [...Vp.map((x) => x.t), ...sim.V.map((v) => v.on)].sort((a, b) => a - b); let g = [0, 0];
        for (let i = 1; i < ev.length; i++) if (ev[i] - ev[i - 1] > g[1] - g[0]) g = [ev[i - 1], ev[i]];
        const gap = g[1] - g[0];
        return { ok: gap >= 1.45 * iv && got.length >= 4 && !lost.length, why: `${why}, longest pause ${Math.round(gap)} ms`, caliper: span(g[0], g[1], `${Math.round(gap)} ms, no spike (due at ${Math.round(iv)})`),
          line: `Oversensing: A pause of ${(gap / 1000).toFixed(1)} s with no spike, though a beat was due after ${(iv / 1000).toFixed(1)} s. The pacemaker takes noise (a broken lead, muscle) for heartbeats and holds back its pulses.` };
      }
      const all = R.pace === 'atrial' ? Ap.length >= 6 && Ap.every((x) => after(sim.A, x)) && !Vp.length : Vp.length >= 6 && !lost.length && !native.length && (R.pace !== 'dual' || (R.key === 'avpaced' ? Ap.length >= Vp.length - 2 : !Ap.length));
      return { ok: all, why, caliper: pair };
    }
    function twinDiff(med, twin, k) {
      const n = Math.min(med.rec.length - med.hint, twin.rec.length - twin.hint), pre = Math.min(med.hint, twin.hint), per = {};
      for (let j = 0; j < 12; j++) { let mx = 0; for (let i = -pre; i < n; i++) mx = Math.max(mx, Math.abs(med.rec[med.hint + i][j] - twin.rec[twin.hint + i][j])); per[LEADS[j]] = mx; }
      const max = Math.max(...Object.values(per)), thr = ['rae', 'lae', 'bae'].includes(k) ? 0.05 : 0.1;
      const top = LEADS.filter((l) => per[l] >= 0.6 * max).sort((x, y) => per[y] - per[x]).slice(0, 4);
      return { ok: max >= thr, max: +max.toFixed(2), top, per };
    }

    // the rhythm's teaching line (AF: the ventricular rate class; fixed flutter: the conduction ratio)
    function rhythmLine(rec, rhythm, rate, flutter21, usual = rate) {
      if (rec.rhythm === 'avb2to1') return RHYTHM_LINE.avb2to1;
      const over = (RHYTHMS[rec.rhythm] || {}).above; if (over === 'ectopicAtrial') return 'P waves inverted in II, III and aVF (a low atrial focus), with a PR that lengthens until one is not conducted: ectopic atrial rhythm with Mobitz I.';
      if (over === 'atrialTach') return `P waves inverted in II, III and aVF at ${rec.rate}/min, only every second one conducted: atrial tachycardia with 2:1 AV block.`;
      if (over) return `${over === 'af' ? 'No P waves and a fibrillating baseline, but the QRS complexes are regular: atrial fibrillation' : 'Sawtooth flutter waves at about 300/min with no fixed relation to slow, regular QRS complexes: atrial flutter'} with complete AV block, and ${rec.avs.site === 'HIS' ? 'a ventricular' : 'a junctional'} escape rhythm at ${rate}/min.`;
      if (flutter21) return RHYTHM_LINE.flutter21;
      if (rec.rhythm === 'flutterVar') return RHYTHM_LINE.flutterVar;
      if (rec.rhythm === 'flutter' && rate) return `Sawtooth flutter waves at about 300/min, every ${['', '', 'second', 'third', 'fourth', 'fifth', 'sixth'][Math.max(2, Math.min(6, Math.round(290 / usual)))]} one conducted: atrial flutter with ${Math.max(2, Math.min(6, Math.round(290 / usual)))}:1 block.`;
      if (rhythm === 'af' && rate) return rate < 60 ? 'Irregularly irregular, no P waves, ventricular rate under 60: atrial fibrillation with a slow ventricular response.' : rate > 100 ? 'Irregularly irregular, no P waves, ventricular rate over 100: atrial fibrillation with a rapid ventricular response (AF with RVR).' : 'Irregularly irregular, no P waves, ventricular rate 60–100: atrial fibrillation with a controlled ventricular response.';
      if (rec.focus === 'la' && rhythm === 'ectopicAtrial') return 'A P before every QRS, but inverted in I and aVL and upright in V1 (a left atrial focus), rate under 100: ectopic atrial rhythm (left atrial).';
      if (rec.focus === 'la' && rhythm === 'atrialTach') return 'Regular, rate over 100, a P before every QRS but inverted in I and aVL and upright in V1 (a left atrial focus): atrial tachycardia.';
      if (rec.esc && rhythm === 'accelJunctional') return `No P waves before the QRS; regular narrow QRS at ${rate}/min, faster than a junctional escape (40–60) and below 100: accelerated junctional rhythm.`;
      if (rec.esc && rhythm === 'aivr') return `No P waves; regular wide QRS at ${rate}/min, faster than a ventricular escape (20–40) and slower than VT: accelerated idioventricular rhythm (AIVR).`;
      if (rec.esc && rhythm === 'junctional') return `No P waves before the QRS (sinus arrest); regular narrow QRS at ${rate}/min (40–60): junctional escape rhythm.`;
      if (rec.esc && rhythm === 'idioventricular') return `No P waves (sinus arrest); regular wide QRS at ${rate}/min (20–40): ventricular escape (idioventricular) rhythm. The QRS shape shows where it starts${{ lpf: ': here the left posterior fascicle, with a left, superior axis', laf: ': here the left anterior fascicle, with a right axis', rv: ': here the right ventricle, with an LBBB-like shape (QS in V1)', lvLat: ': here the LV lateral wall, with a dominant R in V1 and an extreme axis', apex: ': here the LV apex, with QS waves inferiorly and a superior axis' }[rec.esc.focus] || ''}.`;
      return RHYTHM_LINE[rhythm];
    }

    // ---------------------------------------------------------------- one item
    const b64 = (i16) => { let s = ''; const u = new Uint8Array(i16.buffer); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'); };
    // the AV conduction pattern of a strip from the engine's beats (as the simulator's analysis reads a graded AV block):
    // each P conducted if a QRS follows within 650 ms and before the next P; none conducted: complete; alternate P's
    // blocked: 2:1; two in a row: high grade; a single conducted beat between two blocked P's (a 2:1 stretch) among longer
    // cycles: mixed (Mobitz I or II by the PR of the longer cycles); the PR before a blocked P > 25 ms longer than after it: Mobitz I; else Mobitz II;
    // all conducted: first degree when the PR is over 200 ms
    function avPattern(A, V) {
      const As = A.filter((a) => a.on > 300 && a.on < STRIP - 700);
      const pr = As.map((a, i) => { const nx = As[i + 1] ? As[i + 1].on : a.on + 2000, v = V.find((q) => q.on > a.on + 60 && q.on < Math.min(a.on + 650, nx + 60)); return v ? v.on - a.on : null; });
      if (As.length < 4) return null;
      const drops = pr.map((x, i) => (x === null ? i : -1)).filter((i) => i >= 0);
      if (drops.length === pr.length || drops.length >= pr.length - 1) return 'complete';
      if (!drops.length) return Math.min(...pr) > 200 ? 'first' : 'normal';
      if (drops.length >= 2 && pr.every((x, i) => (x === null) === ((i - drops[0]) % 2 === 0))) return '2:1';
      if (drops.some((i, k) => k > 0 && i - drops[k - 1] === 1)) return 'high';
      // (2:1 stretches between longer cycles (3:2, 2:1, 3:2 …): Mobitz II, Mobitz I half (problem report 2026-11-22); but where the PR is seen to lengthen before the dropped beat in two cycles
      // or more, and in most of them, Mobitz I, Mobitz II half (the author, 2027-01-01). 2:1 throughout stays Mobitz II)
      if (drops.some((i, k) => k > 0 && i - drops[k - 1] === 2)) { const grow = drops.filter((i) => i > 1 && pr[i - 1] !== null && pr[i - 2] !== null).map((i) => pr[i - 1] - pr[i - 2] > 25), seen = grow.filter((x) => x).length; return seen >= 2 && seen > grow.length / 2 ? 'mobitz1 2:1' : 'mixed 2:1'; }
      const steps = drops.filter((i) => pr[i - 1] != null && pr[i + 1] != null).map((i) => pr[i - 1] - pr[i + 1]);
      return steps.length && steps.reduce((x, y) => x + y, 0) / steps.length > 25 ? 'mobitz1' : 'mobitz2';
    }
    // (the simulator's repeating extra beats, ec=; it has one kind at a time)
    const ECT_LINK = { pvc: 'v0', vbig: 'v1', vtrig: 'v2', couplet: 'vc', nsvt: 'vr', pac: 'a0', abig: 'a1', atrig: 'a2', acouplet: 'ac', arun: 'ar' };
    function linkOf(rec) {
      const q = [], R = RHYTHMS[rec.rhythm], blocks = [], struct = [];
      q.push(`r=${R.rate ? rec.rate : 72}`);
      if (R.link) q.push(R.link);
      if (rec.vx) q.push(`vx=${rec.vx}`);   // (VT exit site)
      const sevLink = (v) => `${v.site}.s${Math.round(v.s * 100)}`;   // (the simulator's AV conduction sliders)
      if (rec.avs) blocks.push(sevLink(rec.avs)); else if (R.block) blocks.push(`${R.block[0]}.${R.block[1]}`);
      if (R.block2) blocks.push(`${R.block2[0]}.${R.block2[1]}`);
      if (R.struct) struct.push(R.struct);
      if (R.linkBlock) blocks.push(R.linkBlock);
      if (R.pace) { if (R.chb) blocks.push('HIS.complete'); q.push(`pm=${R.pace}.${rec.low}`); }   // (the pacemaker, Device.STRIPS)
      for (const a of rec.abn) if (ABN[a.k].linkBlock) blocks.push(ABN[a.k].linkBlock);
      if (R.vLink) q.push(`v=${rec.rate}`);
      if (rec.fv) q.push(`fv=${rec.fv.join('-')}`);
      if (rec.sa) q.push(`sar=${rec.sa[0]}-${rec.sa[1]}`);
      if (R.escOff) q.push('je=0&ve=0'); else if (rec.esc) q.push(`${R.block2 || (rec.avs && rec.avs.site === 'HIS') ? 've' : 'je'}=${rec.esc.rate}`);   // (the escape's rate)
      const ect = rec.abn.find((a) => ABN[a.k].ectopy); if (ect) q.push(`ec=${ECT_LINK[ABN[ect.k].ectopy]}`);
      let isch = null;
      for (const a of rec.abn) { const d = ABN[a.k]; if (a.avs) blocks.push(sevLink(a.avs)); else if (d.block) blocks.push(`${d.block[0]}.${d.block[1]}`); if (d.struct) struct.push(d.struct); if (a.hf) struct.push('hf'); if (d.link) q.push(d.link); if (d.isch) isch = a; }
      if (blocks.length) q.push(`b=${blocks.join(',')}`);
      if (struct.length) q.push(`s=${struct.join(',')}`);
      if (isch) { const M = recModel(rec); q.push(`${ABN[isch.k].stenosis ? 'n' : 'o'}=${(isch.sites || [isch.site]).map((x) => MI_SITES[x].f(brOf(M))).join(',')}&c=2&h=${isch.h || ABN[isch.k].isch}${isch.sev && isch.sev !== 1 ? `&ns=${isch.sev}` : ''}`); }
      return q.join('&');
    }
    // ---------------------------------------------------------------- read as is (claude/training-as-is)
    // The answer key is what the ECG shows, not what was put in: an abnormality whose criteria are not met, that barely
    // changes the tracing, or whose ectopic beats did not come out as planned is not asked (credited if named); a finding
    // the blind read sees that was not put in is credited if named (optional); the rhythm comes from the engine's beats (an
    // AV block from the conduction pattern that happened), not from the blind rhythm read. Only a broken simulation is
    // discarded (not induced, too few beats, an escape rate out of range).
    let AS_IS = true;
    const DX_ID = { LAE: 'lae', RAE: 'rae', 'biatrial enlargement': 'bae', LVH: 'lvh', RVH: 'rvh', 'RV strain': 'rvstrain', LBBB: 'lbbb', RBBB: 'rbbb', IVCD: 'ivcd', LAFB: 'lafb', LPFB: 'lpfb',
      '1st-degree AVB': 'avb1', 'long QT': 'longqt', 'T inversion': 'twi', 'Brugada type 1': 'brugada', pericarditis: 'pericarditis', 'WPW pattern': 'wpw', 'poor R progression': 'poorR' };
    const dxId = (dx) => DX_ID[dx] || (/^STEMI posterior/.test(dx) ? 'posteriorMI' : /^STEMI/.test(dx) ? 'ste' : /^old MI/.test(dx) ? 'qwaves' : /^ST depression/.test(dx) ? 'std' : null);
    // the rhythm key for an AV conduction pattern the engine produced (graded AV block)
    const AV_KEY = { complete: 'chb', '2:1': 'mobitz2', mobitz1: 'mobitz1', mobitz2: 'mobitz2', 'mixed 2:1': 'mobitz2', 'mobitz1 2:1': 'mobitz1', high: 'mobitz2' };   // (high grade: complete AV block half, reading batch 2)
    function build(rec, opts = {}) {
      const fail = (why, stage) => ({ ok: false, why, stage });
      const asIs = AS_IS && !opts.strict, loose = asIs && !!opts.loose, dropped = new Map(), asIsNotes = [], asQ = new Set();
      // (as is: an abnormality that did not come out is not asked; null tells the caller to carry on)
      // (loose: several findings on one ECG for quizzes, where the teacher looks at each ECG and can change its key: a rhythm
      // the blind reader takes for another behind them is kept, and what each finding adds is not measured on a twin without it)
      const seenIsch = [];   // (as is: ischaemic findings under their criteria whose changes still show)
      const dropOr = (a, why, stage) => { if (!asIs) return fail(why, stage); dropped.set(a, why); optional.add(ABN[a.k].id || a.k); return null; };
      const sim = simulate(rec);
      if (!sim) return fail('not induced', 'rhythm');
      const { M, rec12, A, V } = sim, R = RHYTHMS[rec.rhythm];
      if (V.length < 4 && !R.vf) return fail('too few beats', 'rhythm');
      // (a ventricular arrhythmia the scenario did not ask for, e.g. VF from a PVC on the T of an ischemic heart (reading batch
      // 1, ECG 05): the strip changes rhythm halfway, which no answer key describes)
      if (sim.S.arrhythmia && ['vf', 'vt', 'tdp'].includes(sim.S.arrhythmia.type) && !['vf', 'vt', 'tdp'].includes(rec.rhythm)) return fail(`${sim.S.arrhythmia.type} started by itself`, 'rhythm');
      // (ventricular beats no longer logged for a long stretch: a re-entry the engine did not register as a ventricular rhythm
      // (reading batch 2, ECG 14: AF, then a regular tachycardia at ~200/min with no beats in the log after 2.2 s))
      if (!R.vf && !R.vt && !['vt', 'vf', 'tdp'].includes(rec.rhythm) && !R.pace && !R.block && !rec.avs && !rec.abn.some((x) => ABN[x.k].pause || ABN[x.k].sinusNode || ABN[x.k].block)) {
        const ons = [0, ...V.map((v) => v.on), STRIP], gaps = ons.slice(1).map((t, i) => t - ons[i]), rr0 = V.slice(1).map((v, i) => v.on - V[i].on).sort((x, y) => x - y), med = rr0[rr0.length >> 1] || 1000;
        const g = Math.max(...gaps);
        if (g > Math.max(2500, 2 * med)) return fail(`no ventricular beats logged for ${Math.round(g)} ms`, 'rhythm');
      }
      // (the rhythm changing partway through the strip: AF that turned into a regular tachycardia at ~200/min (reading batch 2,
      // ECG 14). AF: each half of the strip must stay irregular; a regular rhythm without ectopy, pauses or blocks: each
      // half at about the same rate)
      {
        const half = (k) => { const vv = V.filter((v) => (k ? v.on >= STRIP / 2 : v.on < STRIP / 2)), r2 = vv.slice(1).map((v, i) => v.on - vv[i].on); if (r2.length < 3) return null; const mu = r2.reduce((x, y) => x + y, 0) / r2.length; return { mu, cv: Math.sqrt(r2.reduce((x, y) => x + (y - mu) ** 2, 0) / r2.length) / mu }; };
        const h0 = half(0), h1 = half(1);
        if (h0 && h1) {
          if (rec.rhythm === 'af' && Math.min(h0.cv, h1.cv) < 0.06) return fail(`AF regular in half the strip (RR CV ${h0.cv.toFixed(2)} / ${h1.cv.toFixed(2)})`, 'rhythm');
          const plain = !R.pace && !R.block && !rec.avs && !R.vf && !['af', 'flutterVar', 'mat', 'wap', 'sinusArr', 'tdp', 'vt'].includes(rec.rhythm) && !rec.abn.some((x) => ABN[x.k].ectopy || ABN[x.k].pause || ABN[x.k].sinusNode || ABN[x.k].block);
          if (plain && Math.abs(h0.mu - h1.mu) / Math.min(h0.mu, h1.mu) > 0.3) return fail(`rate changed partway (RR ${Math.round(h0.mu)} → ${Math.round(h1.mu)} ms)`, 'rhythm');
        }
      }
      const rrs = V.slice(1).map((v, i) => v.on - V[i].on), rate = R.vf ? null : Math.round(60000 * rrs.length / rrs.reduce((x, y) => x + y, 0));
      // rhythm: from the engine; P waves must be visible where the rhythm is read from them
      let rhythm = rec.rhythm;
      // (with SA exit block or a pause, the rate class comes from the sinus cycle, not the average with the pauses)
      const sinusRate = rec.abn.some((x) => ABN[x.k].sinusNode || ABN[x.k].pause) ? Math.round(60000 / rrs.slice().sort((x, y) => x - y)[Math.floor(rrs.length * 0.25)]) : rate;
      // (beside extra beats too: a run of VT or atrial bigeminy raises the average, and a sinus bradycardia of 55/min was named sinus rhythm (the audit, 2027-01-01). The cycles between two sinus beats,
      // or the rate set where there are none, as in bigeminy; the name by the average is as right, as a machine counts it)
      const extra = rec.abn.filter((x) => ABN[x.k].ectopy).flatMap((x) => [...ectopicBeats(sim, ATRIAL.includes(ABN[x.k].ectopy) ? 'pac' : 'pvc')]), ownRR = rrs.filter((x, i) => !extra.includes(V[i]) && !extra.includes(V[i + 1])).sort((x, y) => x - y);
      const usualRR = extra.length && ownRR.length > 1 ? ownRR[ownRR.length >> 1] : rrs.slice().sort((x, y) => x - y)[rrs.length >> 1], sinusName = (x) => (x < 60 ? 'sinusBrady' : x > 100 ? 'sinusTachy' : 'sinus');
      let averageName = null;
      if (SINUS.includes(rhythm)) { const own = sinusName(extra.length && sinusRate === rate ? (ownRR.length > 1 ? Math.round(60000 / usualRR) : rec.rate) : sinusRate); if (own !== sinusName(sinusRate)) averageName = sinusName(sinusRate); rhythm = own; }
      const pv = pVisibility(sim);
      const tachyHideP = rhythm === 'sinusTachy' && rec.abn.some((a) => ['avb1', 'wpw', 'lbbb', 'rbbb'].includes(a.k));
      if ((R.pRhythm || R.pVisible) && pv.share > (tachyHideP ? 0.5 : 0.2)) { if (!asIs) return fail(`P hidden in ${pv.hidden}/${pv.n} beats`, 'rhythm'); asIsNotes.push(`P hidden in ${pv.hidden}/${pv.n} beats`); }
      if (R.noP) {
        // (sinus arrest: no atrial activation may precede a QRS by the time of a PR; retrograde P after it is expected)
        const pre = A.filter((a) => V.some((v) => v.on - a.on > 60 && v.on - a.on < 300)).length;
        if (pre) return fail(`${pre} P waves before a QRS in sinus arrest`, 'rhythm');
        const lim = R.escLim || (R.wide ? [20, 40] : [40, 60]);
        if (rate < lim[0] || rate > lim[1]) return fail(`escape rate ${rate}`, 'rhythm');
      }
      if (R.block && !R.noP && pv.share > (rec.rhythm === 'chb' ? 0.65 : 0.5)) { if (!asIs) return fail(`P hidden in ${pv.hidden}/${pv.n} beats`, 'rhythm'); asIsNotes.push(`P hidden in ${pv.hidden}/${pv.n} beats`); }
      if (R.above && !R.avPattern) { const mu = rrs.reduce((x, y) => x + y, 0) / rrs.length; if (Math.sqrt(rrs.reduce((x, y) => x + (y - mu) ** 2, 0) / rrs.length) / mu > 0.05 || Math.abs(rate - rec.esc.rate) > 4) return fail(`escape not regular at ${rec.esc.rate}/min (${rate})`, 'rhythm'); }
      const rr = readRhythm(rec12);   // (blind rhythm read: kept for the record and the audit, not the gate, except where the rhythm asks)
      // (graded AV blocks: gated on the engine's own beats, read as the simulator's analysis reads them, and on visible P
      // waves; the blind reader takes grouped Wenckebach beating for AF when P's sit on the T)
      let avPat = null, avFirst = false, rhythmSame = null, rhythmAlt = null;
      if (rec.avs && R.avPattern) {
        const pat = avPat = avPattern(A, V);
        // (beats dropped only at the strip's end, none conducted after them: whether conduction comes back cannot be seen (the audit, 2027-01-01))
        if (['mobitz1', 'mobitz2', 'high'].includes(pat)) { const Ps = A.filter((a) => a.on > 300 && a.on < STRIP - 700), led = Ps.map((a, i) => V.some((v) => v.on > a.on + 60 && v.on < Math.min(a.on + 650, (Ps[i + 1] ? Ps[i + 1].on : a.on + 2000) + 60))), d = led.indexOf(false); if (d >= 0 && !led.slice(d).includes(true)) return fail('beats dropped only at the end of the strip', 'rhythm'); }
        if (pat !== R.avPattern) {
          if (!asIs || !pat) return fail(`AV pattern ${pat || 'none'}, not ${R.avPattern}`, 'rhythm');
          // (as is: the conduction that happened names the rhythm; first degree or normal: a sinus rhythm, with a long PR)
          asIsNotes.push(`AV pattern ${pat}, not ${R.avPattern}`);
          if (pat === 'mixed 2:1') rhythmAlt = ['mobitz1'];
          if (pat === 'mobitz1 2:1') rhythmAlt = ['mobitz2'];
          if (pat === 'high') rhythmAlt = ['chb'];   // (advanced second degree: several P's blocked in a row; read as complete AV block by many)   // (the author: 2:1 conduction is always Mobitz II; Wenckebach cycles between the 2:1 stretches: Mobitz I half)
          if (R.above) return fail(`AV pattern ${pat}, not ${R.avPattern}`, 'rhythm');   // (its line says the pattern)
          if (AV_KEY[pat]) rhythm = AV_KEY[pat]; else { rhythm = rate < 60 ? 'sinusBrady' : rate > 100 ? 'sinusTachy' : 'sinus'; avFirst = pat === 'first'; }
        }
        if (pv.share > (rec.rhythm === 'chb' ? 0.65 : 0.2)) { if (!asIs) return fail(`P hidden in ${pv.hidden}/${pv.n} beats`, 'rhythm'); asIsNotes.push(`P hidden in ${pv.hidden}/${pv.n} beats`); }
      } else if (R.gateRead && rec.focus !== 'la' && !R.read(rr.rhythm)) { if (!asIs || (R.strictRead && !loose)) return fail(`rhythm read as "${rr.rhythm}"`, 'rhythm'); asIsNotes.push(`blind rhythm read: "${rr.rhythm}"`); }   // (a left-atrial focus: its own P check on the median beat, below)
      if (tachyHideP) rhythmAlt = ['sinus', 'svt'];
      if (averageName) rhythmSame = [averageName];
      if (rec.rhythm === 'sinusArr') {
        const span = Math.max(...rrs) - Math.min(...rrs);
        const own = rate < 60 ? 'sinusBrady' : rate > 100 ? 'sinusTachy' : 'sinus';
        if (span < 120) { if (!asIs) return fail(`sinus arrhythmia too slight (RR span ${Math.round(span)} ms)`, 'rhythm'); asIsNotes.push(`sinus arrhythmia too slight (RR span ${Math.round(span)} ms): ${own}`); rhythm = own; }
        // (the author: sinus arrhythmia is a normal variant, not required; the sinus rhythm of its rate is fully right, the
        // other sinus names partly)
        else { rhythmSame = [own]; rhythmAlt = SINUS.filter((x) => x !== own); }
      }
      let flVar = rec.rhythm === 'flutterVar';
      if (flVar) {
        const mean = rrs.reduce((x, y) => x + y, 0) / rrs.length, sd = Math.sqrt(rrs.reduce((x, y) => x + (y - mean) ** 2, 0) / rrs.length);
        if (sd / mean < 0.15) { if (!asIs) return fail(`flutter response not irregular (RR CV ${(sd / mean).toFixed(2)})`, 'rhythm'); asIsNotes.push('flutter response regular'); rhythm = 'flutter'; flVar = false; }
      }
      if (R.key && !(asIs && rhythm !== rec.rhythm)) rhythm = R.key;
      // (a P-wave rhythm that drops beats though no AV block was asked for, e.g. atrial tachycardia with a first-degree block
      // conducting in groups (reading batch 1, ECG 10): there is no answer for it in the vocabulary)
      if (R.pRhythm && !R.block && !rec.avs && !rec.abn.some((x) => ABN[x.k].ectopy || ABN[x.k].pause || ABN[x.k].sinusNode)) {
        const p = avPattern(A, V);
        if (p && !['normal', 'first'].includes(p)) return fail(`P waves not all conducted (${p}) without an AV block asked for`, 'rhythm');
      }
      if (R.foci) {
        // WAP/MAT from the engine: at least three different atrial foci fired in the strip
        const n = new Set(sim.foci.map((x) => x.cell)).size;
        if (n < 3) return fail(`only ${n} atrial foci fired`, 'rhythm');
        rhythm = rate < 100 ? 'wap' : 'mat';
        // (the author: WAP for MAT and MAT for WAP earn partial credit, as sinus rhythm does for sinus bradycardia; near
        // 100/min either is right)
        if (rate >= 95 && rate <= 105) rhythmSame = [rhythm === 'wap' ? 'mat' : 'wap'];
        else rhythmAlt = [rhythm === 'wap' ? 'mat' : 'wap'];
      }
      // morphology on the median beat
      const med = R.tachy || R.pace ? null : medianBeat(sim);
      if (!R.tachy && !R.pace && !med) return fail('too few beats for a median beat', 'rhythm');
      const r = med ? read(med.rec, med.hint, med.rr, { minOff: med.qrsEnd, maxOff: med.qrsEnd + 20, baseGap: med.baseGap }) : null, b = r ? r.interpret() : { dx: [], f: {} };
      // (left-atrial focus: the P must be visibly inverted in I and aVL (≥ 0.5 mm) and upright in V1)
      if (rec.focus === 'la' && r) {
        const pa = r.m.pAmp || {};
        if (!(pa.I <= -0.05 && pa.aVL <= -0.05 && pa.V1 > 0)) return fail(`left-atrial P not inverted in I and aVL (I ${pa.I}, aVL ${pa.aVL}, V1 ${pa.V1} mV)`, 'rhythm');
      }
      const findings = [], optional = new Set(), hl = new Set(), lines = {}, checks = [], hlBy = {}, neutral = new Set();
      if (avPat) checks.push(`AV conduction (engine): ${avPat}`);
      const wideEsc = R.wide || (rec.avs && rec.avs.site === 'HIS' && rec.avs.s >= 0.97);   // (a ventricular escape: its QRS shape is not a finding)
      let recentSte = false;   // (a recent infarct whose ST elevation still meets the STEMI criteria)
      if (rhythm === 'sinusTachy' && !rec.abn.some((a) => a.k === 'avb1')) neutral.add('avb1');   // (the author: the P on the T looked like a long PR)
      if (rec.abn.some((a) => a.k === 'rbbb') && !rec.abn.some((a) => a.k === 'lafb' || a.k === 'lpfb') && b.f.axis === 'LAD') { neutral.add('lafb'); neutral.add('bifascicular'); }   // (RBBB alone past −30°: naming LAFB is neither right nor wrong)
      if (wideEsc) ['lad', 'rad', 'ead', 'lbbb', 'rbbb', 'ivcd'].forEach((x) => neutral.add(x));
      if (R.above && !R.avPattern) ['ste', 'std', 'twi', 'qwaves', 'nsstt', 'longqt'].forEach((x) => neutral.add(x));   // (the baseline's waves lie on the ST-T)
      if (rec.abn.some((a) => a.k === 'erepol')) neutral.add('ste');   // (the ST is up, but it is no STEMI: naming it is neither right nor wrong)
      if (rec.abn.some((a) => a.k === 'lbbb')) (rec.abn.some((a) => a.hf) ? optional : neutral).add('hf');   // (heart failure behind an LBBB: true when it is there, not to be told from the ECG when it is not)
      if (rec.abn.some((a) => a.k === 'wpw')) ['rbbb', 'lbbb', 'ivcd'].forEach((x) => neutral.add(x));   // (pre-excitation: a left-lateral pathway's tall R in V1 looks like RBBB; reading batch 1, ECG 13)   // (a ventricular escape's own QRS shape and axis: describing it is neither right nor wrong)
      const mark = (id, leads) => { for (const l of leads) { hl.add(l); (hlBy[id] = hlBy[id] || []).includes(l) || hlBy[id].push(l); } };   // (each finding's own leads: the result chips show them)
      // (the cheap checks first, so a scenario that fails them costs no twin runs: the blind read, then every
      // abnormality's criteria; the twins run only once all of these pass)
      // blind read of the median beat: a finding we did not put in must not show (it would be marked
      // "not present" for a student who names it); true consequences become optional
      (R.optional || []).forEach((x) => optional.add(x));   // (naming the sinus arrest behind an escape rhythm is true)
      for (const a of rec.abn) (ABN[a.k].optional || []).forEach((x) => optional.add(x));   // (true consequences named by the abnormality itself)
      if (r && !R.vt && !wideEsc) {   // (a ventricular escape beat is wide and abnormal by nature: its shape is not a finding)
        const ks = rec.abn.map((a) => a.k), words = rec.abn.flatMap((a) => (a.k === 'recent' ? ['old MI', 'T inversion'] : a.k === 'evolving' ? ['STEMI', 'old MI', 'T inversion'] : ABN[a.k].isch ? [ABN[a.k].isch < 24 ? 'STEMI' : 'old MI'] : [ABN[a.k].dx]));
        const rca = rec.abn.some((a) => /RCA/.test(a.site || ''));
        for (const dx of b.dx) {
          if (words.some((w) => dx === w || dx.startsWith(w + ' '))) continue;
          if (!R.pRhythm && ['RAE', 'LAE', 'biatrial enlargement', '1st-degree AVB'].includes(dx)) { if (dx === '1st-degree AVB' && rec.rhythm === 'mobitz1') optional.add('avb1'); continue; }
          if (dx === 'long QT' && ['af', 'flutter', 'flutterVar', 'mat'].includes(rec.rhythm)) continue;
          if (/^flutter/.test(rec.rhythm) && /^(STEMI|old MI|T inversion)/.test(dx)) continue;   // (flutter waves on the ST-T; at 2:1 they deform the T too)
          if (ks.includes('peri') && /^STEMI/.test(dx)) continue;   // (AF pericarditis: without a PR segment the reader cannot tell it from STEMI)   // (flutter waves on the ST segment; flutter carries no ischemia)
          if (dx === 'long QT' && (R.block || R.at || rec.abn.some((x) => ABN[x.k].ectopy || ABN[x.k].pause || ABN[x.k].sinusNode))) continue;   // (QT after a pause is longer: QTc is not read across pauses)
          if (dx === 'poor R progression') { optional.add('poorR'); continue; }
          // (electrolytes, Round 51: severe hyperkalemia widens the QRS everywhere, which the reader's block rules take for a
          // bundle branch block; hypothermia's J (Osborn) waves raise the J point in many leads, read as ST elevation)
          if (ks.includes('hyperK2') && ['LBBB', 'RBBB', 'IVCD', 'LAFB', 'LPFB'].includes(dx)) { optional.add('ivcd'); continue; }
          if (ks.includes('hypothermia') && /^STEMI/.test(dx)) continue;
          if (ks.includes('erepol') && /^STEMI/.test(dx)) continue;   // (its ST elevation: neutral, below)
          if (ks.includes('effusion') && dx.startsWith('old MI')) { neutral.add('qwaves'); continue; }   // (small complexes: a tiny r or q reads as an infarct)
          // (sinus tachycardia: the P rides on the previous T, which makes it look tall (RAE) and, with the P hidden, the PR long)
          if (rhythm === 'sinusTachy' && (dx === 'RAE' || (dx === '1st-degree AVB' && !ks.includes('avb1')))) continue;
          if (rec.rhythm === 'atrialTach' && ['RAE', 'LAE', 'biatrial enlargement'].includes(dx)) continue;   // (atrial tachycardia: the ectopic P on the previous T reads as an enlarged P; audit 2026-11-23)
          if (dx.startsWith('old MI') && ks.includes('wpw')) { optional.add('qwaves'); continue; }   // (WPW pseudo-infarct: negative delta waves look like Q waves)
          if (dx.startsWith('STEMI') && ks.includes('lbbb') && !rec.abn.some((x) => ABN[x.k].isch)) continue;   // (LBBB: discordant ST elevation in V1–V3 is expected)
          if (dx.startsWith('old MI') && ks.includes('lbbb') && rec.abn.some((x) => x.hf)) continue;   // (the deep QS of V1–V3 is the block's)
          if (dx === 'LVH' && ks.includes('lafb')) { optional.add('lvh'); continue; }
          if (dx === 'T inversion' && ks.length) { optional.add('twi'); continue; }
          if (dx === 'long QT' && ks.length) { optional.add('longqt'); continue; }
          if (dx.startsWith('old MI') && ks.includes('lafb') && !ks.includes('oldmi') && !ks.includes('recent')) { optional.add('qwaves'); continue; }   // (LAFB pseudo-infarct)
          if (dx === '1st-degree AVB' && rca) { optional.add('avb1'); continue; }
          // (a posterior STEMI is seen as ST depression in V1–V3: the author's report 2026-11-27, recent pLCx, "septal anterior
          // ST depression is present")
          if (/^STEMI.*posterior/.test(dx)) { optional.add('posteriorMI'); optional.add('std'); }
          if (dx.startsWith('STEMI') && ks.includes('recent')) { optional.add('ste'); recentSte = true; continue; }   // (residual ST elevation at 2 days)
          if (dx.startsWith('old MI') && ks.includes('stemi')) { optional.add('qwaves'); continue; }   // (Q waves form within hours of a STEMI)
          // (an infarct moves the axis and the R waves: lateral and posterior loss gives right axis and a tall R
          // in V1, inferior loss a tall R in aVL; the reader's RVH/LVH voltage rules have no infarct exception, so
          // these reads are not findings of the ECG. Clinically: "tall R in V1: posterior MI or RVH?")
          if (dx === 'RVH' && !ks.includes('rvh') && rec.abn.some((a) => ABN[a.k].isch && ABN[a.k].isch >= 24)) { optional.add('dominantRV1'); optional.add('posteriorMI'); continue; }
          if (dx === 'LVH' && !ks.includes('lvh') && rec.abn.some((a) => ABN[a.k].isch && ABN[a.k].isch >= 24)) continue;
          if (dx === 'RVH' && ks.includes('rbbb') && !ks.includes('rvh') && r.m.qrs >= 120) continue;
          if (dx === 'old MI inferior' && ks.includes('lpfb') && !rec.abn.some((x) => ABN[x.k].isch) && ['II', 'III', 'aVF'].every((n) => !r.L[n].qs && r.L[n].q.dur < 40 && r.L[n].R > r.L[n].S)) continue;   // (LPFB's qR in the inferior leads: a q under 40 ms before a tall R, not an infarct Q)   // (the author: a wide QRS with R′ in V1 is RBBB, not RVH; the reader's voltage rule has no QRS-width exception)
          if (dx.startsWith('STEMI posterior') && ks.includes('stemi')) { optional.add('posteriorMI'); continue; }
          if (dx === 'IVCD' && ks.some((k) => ['lvh', 'rvh', 'lpfb', 'lafb'].includes(k))) { optional.add('ivcd'); continue; }
          // (the blind read's chained rules: a block it called instead of an intended one is not "extra")
          if (['LBBB', 'RBBB', 'IVCD', 'LAFB', 'LPFB'].includes(dx) && ks.some((k) => ['lbbb', 'rbbb', 'lafb', 'lpfb', 'wpw'].includes(k))) continue;
          if (!asIs) return fail(`unexpected "${dx}" in the blind read`, 'extra');
          { const id = dxId(dx); if (id) optional.add(id); asIsNotes.push(`blind read also: ${dx}${id ? '' : ' (not in the vocabulary)'}`); }
        }
        // (a recent infarct (2 days): residual ST elevation over the territory is common, read or not (the author's report
        // 2026-11-27: recent PDA in fast AF, inferior ST elevation seen but not accepted))
        if (rec.abn.some((x) => x.k === 'recent')) optional.add('ste');
        // (an infarct that removes lateral and posterior forces leaves a dominant R in V1 (the author's report 2026-11-27,
        // old LM: "V1 is positive"): accepted as a dominant R in V1; RVH is not)
        if (rec.abn.some((x) => ABN[x.k].isch && ABN[x.k].isch >= 24) && r.L.V1 && r.L.V1.R > r.L.V1.S) optional.add('dominantRV1');
        if (b.f.axis === 'LAD') optional.add('lad');
        if (b.f.axis === 'RAD') optional.add('rad');
        if (r.m.axis !== null && (r.m.axis < -90 || r.m.axis > 180)) optional.add('ead');
        // (the measured axis, whatever the reader's interpretation made of it: right axis credited in WPW at +100°, reading batch 1)
        if (r.m.axis !== null && r.m.axis > 90 && r.m.axis <= 180) optional.add('rad');
        if (r.m.axis !== null && r.m.axis < -30 && r.m.axis >= -90) optional.add('lad');   // (extreme axis, −90° to ±180°: Round 66)
        if (ks.includes('lvh')) optional.add('lvhStrain');
        if (ks.includes('rvh')) optional.add('rvstrain');   // (RVH here has the strain pattern; cor pulmonale is a cause of it)
        if (ks.includes('lvh') || ks.includes('rvh')) optional.add('twi');   // (the strain pattern: lateral or right-precordial T inversion)
        if (ks.includes('rbbb') && ks.includes('lafb')) optional.add('bifascicular');
      }
      // (a pacemaker: its pulses, beat by beat, must show what the strip is named for; the paced QRS and its ST-T are not findings)
      if (R.pace) {
        const pr = paceRead(R, rec, sim);
        checks.push(pr.why);
        if (!pr.ok) return fail(pr.why, 'criteria');
        ['lbbb', 'rbbb', 'ivcd', 'lad', 'rad', 'ead', 'lafb', 'poorR', 'qwaves', 'ste', 'std', 'twi', 'nsstt', 'longqt', 'escape', ...(R.fail === 'undersensing' ? ['pvc'] : [])].forEach((x) => neutral.add(x));
        if (R.same) rhythmSame = R.same;
        if (R.fail) { findings.push({ id: R.fail, skill: 'rhythm' }); mark(R.fail, ['II', 'V1']); lines[R.fail] = pr.line; }
      }
      // (flutter waves at the edges of the QRS: the reader took them in, 128 ms for 86 (the audit, 2027-01-01). Then the engine's)
      const qrsOwn = med ? med.qrsEnd - med.hint - 5 : null, qrsSeen = r && r.m.qrs !== null && /^(flutter|af)/.test(rec.rhythm) && r.m.qrs - qrsOwn > 25 ? Math.round(qrsOwn) : r && r.m.qrs;
      const crits = new Map();
      // (key lines outside ischaemia: the finding, its criterion, then this ECG's measurement in brackets (the author,
      // 2026-12-01: "First degree AV block: PR >200 ms (240 ms)"); ectopic beats: which beats, and a PVC's ventricle)
      const mmOf = (v) => (v * 10).toFixed(1), qtcOf = () => (r && r.m.qtc ? ` (${r.m.qtc} ms)` : '');
      const criteriaLine = (k) => {
        const m = r ? { ...r.m, qrs: qrsSeen } : {}, L = r ? r.L : null, pr = shownPR, has = (v) => v !== null && v !== undefined, ax = has(m.axis) ? String(m.axis).replace('-', '−') : null;
        switch (k) {
          case 'avb1': return has(pr) ? `First-degree AV block: PR > 200 ms (${pr} ms).` : null;
          case 'lafb': return has(ax) ? `Left anterior fascicular block: Axis −45 to −90° (${ax}°).` : null;
          case 'lpfb': return has(ax) ? `Left posterior fascicular block: Axis 90 to 180° (${ax}°).` : null;
          case 'lbbb': return has(m.qrs) ? `Left bundle branch block: QRS ≥ 120 ms (${m.qrs} ms), broad notched R in I and V6, deep QS in V1.${rec.abn.some((a) => a.hf) && m.qrs >= 150 ? ' At 150 ms or more, think of heart failure.' : ''}` : null;
          case 'rbbb': return has(m.qrs) ? `Right bundle branch block: QRS ≥ 120 ms (${m.qrs} ms), rsR′ in V1, broad S in I and V6.` : null;
          case 'wpw': return has(pr) && has(m.qrs) ? `WPW pattern: PR < 120 ms (${pr} ms), delta wave, QRS ≥ 110 ms (${m.qrs} ms).` : null;
          case 'lvh': return L ? `Left ventricular hypertrophy: S V1 + R V5/V6 ≥ 35 mm (${mmOf(L.V1.S + Math.max(L.V5.R, L.V6.R))} mm).` : null;
          case 'rvh': return has(ax) ? `Right ventricular hypertrophy: Axis > 90° (${ax}°) with a dominant R in V1.` : null;
          case 'rvs': return L ? `Acute right heart strain (S1Q3T3): S in I (${mmOf(L.I.S)} mm), Q in III (${mmOf(-L.III.q.amp)} mm) and inverted T in III (${mmOf(-L.III.T)} mm), with T inversion in ${andList(['V1', 'V2', 'V3'].filter((n) => L[n].T <= -0.1))}. Think of pulmonary embolism; the pattern suggests it but does not prove it.` : null;
          case 'rae': return m.pAmp ? `Right atrial enlargement: P ≥ 2.5 mm in II (${mmOf(m.pAmp.II)} mm).` : null;
          case 'lae': return has(m.pdur) ? `Left atrial enlargement: Notched P ≥ 120 ms (${m.pdur} ms).` : null;
          case 'bae': return m.pAmp && has(m.pdur) ? `Biatrial enlargement: P ≥ 2.5 mm and ≥ 120 ms in II (${mmOf(m.pAmp.II)} mm, ${m.pdur} ms).` : null;
          case 'hypoCa': return `Hypocalcemia: Long QTc${qtcOf()} from a long, flat ST segment.`;
          case 'longqt': return `Long QT: QTc ≥ 480 ms${qtcOf()}, with a broad T wave.`;
          case 'digoxin': { const c = [...crits].find(([x]) => x.k === 'digoxin'); return c ? `Digoxin effect: Scooped ST depression in ${andList(c[1].leads)} (${mmOf(Math.max(...c[1].leads.map((n) => -L[n].st40)))} mm)${R.pRhythm ? `, short QTc${qtcOf()}` : ''}.` : null; }
          case 'erepol': { const top = ['V2', 'V3', 'V4', 'V5'].reduce((x, n) => (L[n].stJ > L[x].stJ ? n : x)); return `Early repolarization: Notched J point ≥ 1 mm (${mmOf(L[top].stJ)} mm in ${top}), concave ST elevation falling into a tall T, no PR depression.`; }
          case 'effusion': return 'Pericardial effusion: QRS under 5 mm in every limb lead, its height alternating from beat to beat (electrical alternans).';
          case 'hyperCa': return `Hypercalcemia: Short QTc${qtcOf()}, short ST segment.`;
          default: return null;
        }
      };
      const ectopyLine = (kind, set) => {
        const ev = [...set].sort((x, y) => x.on - y.on), ns = ev.map((v) => V.indexOf(v) + 1).filter((n) => n > 0);
        if (!ns.length) return null;
        const vent = !ATRIAL.includes(kind), from = sim.ectCell >= 0 && M.A.label[sim.ectCell] === LH.LAB.RV ? 'the right ventricle' : 'the left ventricle';
        const beats = ns.length > 1 ? `Beats ${andList(ns)}` : `Beat ${ns[0]}`, run = `Beats ${ns[0]}–${ns[ns.length - 1]}`;
        const rate = ev.length > 1 ? Math.round(60000 * (ev.length - 1) / (ev[ev.length - 1].on - ev[0].on)) : null;
        const same = rec.abn.some((x) => ['lbbb', 'rbbb', 'wpw'].includes(x.k)), qrs = same ? 'the same QRS as the sinus beats' : 'a narrow QRS', wide = `wide complex QRS from ${from}`, early = `early P of another shape with ${qrs}`;
        switch (kind) {
          case 'pvc': return `Premature ventricular contraction${ns.length > 1 ? 's' : ''}: ${beats}, ${wide}.`;
          case 'couplet': return `Ventricular couplet: ${beats}, ${wide}.`;
          case 'vbig': return `Ventricular bigeminy: Every second beat a ${wide} (${beats.toLowerCase()}).`;
          case 'vtrig': return `Ventricular trigeminy: Every third beat a ${wide} (${beats.toLowerCase()}).`;
          case 'nsvt': return `Non-sustained ventricular tachycardia: ${run}, ${wide}${rate ? ` at ${rate}/min` : ''}.`;
          case 'pac': return `Premature atrial contraction${ns.length > 1 ? 's' : ''}: ${beats}, ${early}.`;
          case 'acouplet': return `Atrial couplet: ${beats}, early P waves of another shape with ${qrs}.`;
          case 'abig': return `Atrial bigeminy: Every second beat an ${early} (${beats.toLowerCase()}).`;
          case 'atrig': return `Atrial trigeminy: Every third beat an ${early} (${beats.toLowerCase()}).`;
          case 'arun': return `Short run of SVT: ${run}, ${same ? 'the QRS of the sinus beats' : 'narrow complexes'}${rate ? ` at ${rate}/min` : ''} with abnormal P waves.`;
          default: return null;
        }
      };
      // (sinus tachycardia with a block or pre-excitation: the P sits on the previous T and the reader's PR is unreliable;
      // the PR is taken from the engine, for the criteria and for the PR shown with the ECG and on its caliper)
      let enginePR = null;
      if (tachyHideP) {
        const prs = V.map((v) => { const p = A.filter((x) => x.on < v.on - 30 && x.on > v.on - 400).pop(); return p ? v.on - p.on : null; }).filter((x) => x !== null).sort((x, y) => x - y);
        if (prs.length) enginePR = Math.round(prs[prs.length >> 1]);
      }
      // (a P on the T, or a low atrial P whose first part is flat: the reader took another point for its beginning (400 ms for 145 in an atrial tachycardia; the audit, 2027-01-01). Then the engine's)
      const beatPR = (() => { const l = V.map((v) => { const p = A.filter((x) => x.on < v.on - 50 && x.on > v.on - 480).pop(); return p ? v.on - p.on : null; }).filter((x) => x !== null).sort((x, y) => x - y); return l.length >= 3 ? Math.round(l[l.length >> 1]) : null; })();
      if (enginePR === null && R.pRhythm && beatPR !== null && r && r.m.pr && Math.abs(r.m.pr - beatPR) > 25) enginePR = beatPR;
      const shownPR = enginePR !== null ? enginePR : avFirst && beatPR !== null ? beatPR : r && r.m.pr;
      for (const a of rec.abn) {
        const d = ABN[a.k]; if (d.sinusNode || d.pause || d.ectopy) continue;
        let mm = r.m;
        if (enginePR !== null && (a.k === 'avb1' || a.k === 'wpw')) mm = { ...r.m, pr: enginePR };
        if (a.k === 'effusion') mm = { ...r.m, alternans: alternans(sim) };
        const c = a.k === 'stemi' && rec.abn.some((x) => x.k === 'lbbb') ? sgarbossa(r.L) : criteria(a.k, R.pRhythm ? a : { ...a, noP: true }, mm, r.L);
        if (!c.ok && asIs && a.k === 'recent') {   // (as is: Q waves without the T inversion yet read as an infarct of unknown age: the Q waves are asked)
          const cq = criteria('oldmi', a, mm, r.L);
          if (cq.ok) { crits.set(a, cq); asQ.add(a); asIsNotes.push(`recent ${a.site}: no T inversion yet (${c.why}); Q waves asked`); continue; }
        }
        // (a bundle branch block or pre-excitation left unasked with a wide QRS is still plain on the ECG: not kept)
        if (!c.ok && asIs && ['lbbb', 'rbbb', 'wpw'].includes(a.k) && r.m.qrs >= 120) return fail(`${a.k} criteria not met (${c.why}) with QRS ${r.m.qrs} ms`, 'criteria');
        // (an ischaemic finding under its criteria with ischaemic changes still on the ECG: what is visible is asked below)
        if (!c.ok && asIs && d.group === 'isch' && ischSeen(r.L)) seenIsch.push(a);
        if (!c.ok) { const f = dropOr(a, `${a.k}${a.site ? ' ' + a.site : ''} criteria not met (${c.why})`, 'criteria'); if (f) return f; continue; }
        crits.set(a, c);
      }
      for (const a of rec.abn) {
        const d = ABN[a.k];
        if (dropped.has(a)) { const d0 = ABN[a.k]; optional.add(d0.id || a.k); continue; }   // (as is: not asked, credited if named)
        if (d.sinusNode) {
          // SA exit block (3:2): pauses of twice the sinus cycle, at least two of them
          const cyc = rrs.slice().sort((x, y) => x - y)[Math.floor(rrs.length * 0.25)], longs = rrs.filter((x) => x > 1.7 * cyc && x < 2.3 * cyc);
          checks.push(`SA exit block: ${longs.length} pauses of 2× the sinus cycle (${Math.round(cyc)} ms)`);
          if (longs.length < 2) { const f = dropOr(a, 'SA exit block pauses not seen', 'criteria'); if (f) return f; continue; }
          findings.push({ id: d.id, skill: d.skill }); mark(d.id, ['II']); lines[d.id] = d.line;
          continue;
        }
        if (d.pause) {
          // from the sinus P waves (atrial activations a QRS follows 60–300 ms later), not the RR: a junctional escape
          // beat may fall inside the pause (rec.pauseEscape), and then it must; without it, none may
          const conducts = (x) => V.some((v) => v.on - x.on > 60 && v.on - x.on < 300);
          const sp = A.filter(conducts), pp = sp.slice(1).map((x, i) => x.on - sp[i].on), medPP = pp.slice().sort((x, y) => x - y)[pp.length >> 1], longest = Math.max(...pp);
          const esc = V.filter((v) => v.on > 350 && !A.some((x) => v.on - x.on > 60 && v.on - x.on < 300));   // (a QRS at the strip's start may have its P before it)
          checks.push(`pause: longest P–P ${Math.round(longest)} ms (${(longest / medPP).toFixed(1)}× the usual), ${esc.length} escape beat(s)`);
          if (!(longest >= 1.6 * medPP)) { const f = dropOr(a, `sinus pause not seen (longest P–P ${Math.round(longest)} ms)`, 'criteria'); if (f) return f; continue; }
          if (!!rec.pauseEscape !== esc.length > 0) { const f = dropOr(a, `${esc.length} escape beats in a pause ${rec.pauseEscape ? 'with' : 'without'} escape`, 'criteria'); if (f) return f; continue; }
          findings.push({ id: d.id, skill: d.skill }); mark(d.id, ['II']);
          lines[d.id] = esc.length ? 'Sinus pause with junctional escape: A pause that is not a multiple of the P–P interval, ended by a narrow beat with no P wave.' : d.line;
          if (esc.length) optional.add('escape');
          continue;
        }
        if (d.ectopy) {
          // ectopy, from the engine's timing: every planned ectopic beat fired; PVCs wide (≥ 110 ms) and premature,
          // PACs conducted to the sinus beats' own QRS: a narrow one, or the wide one of a bundle branch block or pre-excitation
          const atrial = ATRIAL.includes(d.ectopy), ect = ectopicBeats(sim, atrial ? 'pac' : 'pvc'), med = rrs.slice().sort((x, y) => x - y)[rrs.length >> 1];
          const broad = rec.abn.some((x) => ['lbbb', 'rbbb', 'wpw'].includes(x.k));   // (the sinus beats' own QRS is wide)
          const pvcs = (sim.stims || []).filter((x) => x.kind === 'pvc'), pacs = (sim.stims || []).filter((x) => x.kind === 'pac');
          const wide = [...ect].filter((v) => v.last - v.on >= 110 && !(broad && likeSinus(sim, v))), early = [...ect].filter((v) => { const i = V.indexOf(v); return i > 0 && v.on - V[i - 1].on < 0.85 * med; });
          let want = 2, ok = atrial ? pacs.length === 2 && ect.size === 2 && wide.length === 0 && early.length === 2 : pvcs.length === 2 && wide.length === 2 && (AF_FL.includes(rec.rhythm) || early.length >= (d.ectopy === 'couplet' ? 2 : 1));
          if (['vbig', 'vtrig', 'abig', 'atrig'].includes(d.ectopy)) {
            // the pattern: every planned ectopic beat showed (wide or narrow as it should), at least three of them, and they
            // make up about a half (bigeminy) or a third (trigeminy) of the beats in the stretch they cover
            const planned = atrial ? pacs.length : pvcs.length, share = ect.size / V.filter((v) => v.on >= Math.min(...[...ect].map((x) => x.on)) - 1500).length;
            const big = d.ectopy.endsWith('big');
            want = planned;
            ok = planned >= 3 && ect.size === planned && (atrial ? wide.length === 0 : wide.length === planned) && Math.abs(share - (big ? 0.5 : 1 / 3)) < 0.12;
          } else if (d.ectopy === 'nsvt' || d.ectopy === 'arun') {
            const planned = atrial ? pacs.length : pvcs.length, ev = [...ect].sort((x, y) => x.on - y.on), fast = ev.slice(1).every((v, i) => v.on - ev[i].on < 600);
            want = planned;
            ok = planned >= 3 && ect.size === planned && fast && (atrial ? wide.length === 0 : wide.length === planned) && (atrial || AF_FL.includes(rec.rhythm) || early.length >= 1 && early.includes(ev[0]));   // (a run that starts on time reads as a couplet after a normal beat)
          }
          checks.push(`${a.k}: ${ect.size} ectopic beats (${wide.length} wide, ${early.length} premature)`);
          // (beats that fired but not as planned (an atrial run conducted wide looks like VT) are on the ECG for a reader to name
          // under another finding: not kept; none fired leaves nothing to name)
          if (!ok && asIs && ect.size > 0) return fail(`${a.k}: ${ect.size} ectopic beats on the ECG, not as planned (${wide.length} wide, ${early.length} premature)`, 'criteria');
          if (!ok) { const f = dropOr(a, `${a.k}: ectopic beats did not show as planned (${ect.size} of ${want})`, 'criteria'); if (f) return f; continue; }
          findings.push({ id: d.id, skill: d.skill }); mark(d.id, ['II', 'V1']); lines[d.id] = ectopyLine(d.ectopy, ect) || d.line;
          if (d.ectopy === 'couplet') optional.add('pvc');
          if (d.ectopy === 'acouplet') optional.add('pac');
          for (const o of d.optional || []) optional.add(o);
          continue;
        }
        const c = crits.get(a);
        checks.push(`${a.k}: ${c.why}`);
        // twin: the same scenario without this abnormality
        const twinRec = { ...rec, abn: rec.abn.filter((x) => x !== a) }, tsim = loose && a.k !== 'hyper' ? null : simulate(twinRec, twinStrip(rec)), tmed = tsim && medianBeat(tsim);
        let tw = null;
        if (tmed) { tw = twinDiff(med, tmed, a.k); if (!tw.ok) { const f = dropOr(a, `${a.k} barely changes the tracing (${tw.max} mV)`, 'twin'); if (f) return f; continue; } }
        // (the author, reading batches 1–3: ST depression of 1.1–1.5 mm read as non-specific ST-T by eye in 3 of 3 cases; under
        // 2 mm at its deepest, non-specific ST-T is an equal answer)
        const mildStd = (leads) => (Math.min(...leads.map((n) => r.L[n].stJ)) > -0.2 ? { alts: ['nsstt'] } : {});
        if (a.k === 'narrow' && c.nonspecific) {
          // (the author's eye check: non-specific ST-T is true here but not required)
          optional.add('nsstt');
          mark('nsstt', c.leads);
          lines.nsstt = `ST depression under 1 mm (or flat T) in ${c.leads.join(', ')}: a non-specific ST-T abnormality. ST depression of 1 mm or more in two contiguous leads would be called ischemic; here it comes from a narrowed ${MI_SITES[a.site].name}.`;
        } else if (a.k === 'narrow') {
          // (ST depression does not localise the artery: the region asked is where the depression is deepest; any
          // other lead group that shows it is accepted too)
          const site = MI_SITES[a.site], terr = terrOf(c.leads), depth = (t) => Math.min(...RL[t].filter((n) => c.leads.includes(n)).map((n) => r.L[n].stJ));
          const main = terr.slice().sort((x, y) => depth(x) - depth(y))[0];
          // (any group showing it is fully right: ST depression does not localise the artery (reading batch 4, ECG 13: V4 and V5
          // equally deep, asked as anterior))
          findings.push({ id: 'std', skill: d.skill, regions: [main], anyRegion: true, okRegions: [...new Set([...terr, ...dipped(r.L)])].filter((t) => t !== main), ...mildStd(c.leads) });
          mark('std', c.leads); if (r.L.aVR.stJ >= 0.05) mark('std', ['aVR']);
          lines.std = `Subendocardial ischemia: ${causeOf(a)}.`;
          ['reciprocal'].forEach((x) => optional.add(x)); if (twiLeads(r.L).length) optional.add('twi');
        } else if (a.k === 'multinarrow') {
          const terr = terrOf(c.leads), names = a.sites.map((x) => MI_SITES[x].name);
          // (the region asked: where the depression is deepest, as for a single narrowing (reading batch 2, ECG 13: II, aVF, V5–V6
          // deepest, asked as anterior from V4))
          const depthM = (t) => Math.min(...RL[t].filter((n) => c.leads.includes(n)).map((n) => r.L[n].stJ)), mainM = terr.slice().sort((x, y) => depthM(x) - depthM(y))[0];
          // (diffuse depression does not localise: any lead group that shows it is fully right (the author, reading batch 3, ECG 07))
          findings.push({ id: 'std', skill: d.skill, regions: [mainM], anyRegion: true, okRegions: [...new Set([...terr, ...dipped(r.L)])].filter((t) => t !== mainM), ...mildStd(c.leads) });
          optional.add('avrste');   // (the author: ST elevation in aVR is true here but not asked)
          mark('std', [...c.leads, 'aVR']);
          lines.std = `Diffuse subendocardial ischemia: ${causeOf(a)}.`;
          ['reciprocal'].forEach((x) => optional.add(x)); if (twiLeads(r.L).length) optional.add('twi');
        } else if (a.k === 'nsstt') {
          findings.push({ id: 'nsstt', skill: d.skill });
          mark('nsstt', c.leads);
          lines.nsstt = `Flat T waves in ${c.leads.join(', ')}, with no ST depression or Q waves: non-specific ST-T changes.`;
        } else if (a.k === 'hyper') {
          // (the T waves must be taller than this heart's own: at least 1.5× the twin's in those leads)
          let taller = [];   // (lead groups with a lead in a contiguous pair whose T grew ≥ 0.5 mm over this heart's own)
          if (tmed) { const tr = read(tmed.rec, tmed.hint, tmed.rr, { minOff: tmed.qrsEnd, maxOff: tmed.qrsEnd + 20, baseGap: tmed.baseGap }).L, risen = c.leads.filter((n) => r.L[n].T >= 1.4 * Math.max(0.05, tr[n].T)); if (risen.length < 2) { const f = dropOr(a, `hyper ${a.site}: T not taller than this heart's own (${c.leads.map((n) => `${n} ${r.L[n].T}/${tr[n].T}`).join(', ')})`, 'criteria'); if (f) return f; if (ischSeen(r.L)) seenIsch.push(a); continue; } c.leads = risen;
            // (Meyers et al. 2025: the T's area against the QRS (magnitude) and its symmetry, in two contiguous leads: magnitude
            // ≥ 60 ms and ≥ 1.5× this heart's own T in the lead, falling half-width ≥ 0.9× the rising one. This model's normal T
            // is already about symmetric (1.1), so the symmetry floor only rules out a narrow, peaked T)
            if (HYPER_SHAPE) {
              const sh = (n) => { const u = tShape(med, n), v = tShape(tmed, n); return { n, u, v, ok: u.mag >= 60 && u.mag >= 1.5 * v.mag && u.sym >= 0.9 }; }, all = LEADS.filter((n) => n !== 'aVR').map(sh);
              const good = contiguous(all.filter((x) => x.ok && risen.includes(x.n)).map((x) => x.n));
              checks.push(`hyperacute T shape (magnitude ms, symmetry; heart's own): ${all.filter((x) => risen.includes(x.n)).map((x) => `${x.n} ${x.u.mag}/${x.u.sym} [${x.v.mag}/${x.v.sym}]`).join(', ')}`);
              if (good.length < 2) { const f = dropOr(a, `hyper ${a.site}: T not broad and symmetric in two contiguous leads (${all.filter((x) => risen.includes(x.n)).map((x) => `${x.n} ${x.u.mag}/${x.u.sym}`).join(', ')})`, 'criteria'); if (f) return f; if (ischSeen(r.L)) seenIsch.push(a); continue; }
              c.leads = good;
            }
            taller = groupsOf(contiguous(LEADS.filter((n) => n !== 'aVR' && r.L[n].T - tr[n].T >= 0.05))); }
          const site = MI_SITES[a.site], ex = site.ste, terr = terrOf(c.leads), req = ex.req.filter((t) => terr.includes(t)).length ? ex.req.filter((t) => terr.includes(t)) : terr.slice(0, 1);
          findings.push({ id: 'hyperacute', skill: d.skill, regions: req, okRegions: [...new Set([...terr, ...ex.req, ...ex.ok, ...taller])].filter((t) => !req.includes(t)) });
          mark('hyperacute', c.leads);
          lines.hyperacute = `Hyperacute ${req.join('/')} T waves: ${causeOf(a)}.`;
          ['twi', 'reciprocal'].forEach((x) => optional.add(x));
        } else if (a.k === 'recent' && !asQ.has(a)) {
          const site = MI_SITES[a.site], ex = site.q, terr = terrOf(c.leads), tt = terrOf(c.leads2), ts = terrStrong(c.leads2);
          findings.push({ id: 'qwaves', skill: d.skill, regions: ex.req, okRegions: [...new Set([...ex.ok, ...terr, ...qGroups(r.L)])].filter((t) => !ex.req.includes(t)),
            ...(steLeads(r.L).length ? { alts: ['ste'] } : { part: ['ste'] }) });   // (ST elevation named for a recent infarct's Q waves: as below)
          // (T inversion asked where it is: a territory of the site's that shows it in two of its leads, else the territory with the most)
          const most = (ts.length ? ts : tt).slice().sort((x, y) => RL[y].filter((n) => c.leads2.includes(n)).length - RL[x].filter((n) => c.leads2.includes(n)).length);
          const tReq = ts.filter((t) => ex.req.includes(t)).length ? ts.filter((t) => ex.req.includes(t)) : most.slice(0, 1);
          // (the author: where the ST is still up by the STEMI criteria, ST elevation is the more important reading: named
          // with the Q waves it counts for the T inversion)
          findings.push({ id: 'twi', skill: d.skill, regions: tReq, okRegions: [...new Set([...tt, ...ex.req, ...ex.ok, ...inverted(r.L), ...(recentSte ? raised(r.L) : [])])].filter((t) => !tReq.includes(t)), ...(recentSte ? { alts: ['ste'] } : {}) });
          const qn = qNamed(c.leads, r.L);
          mark('qwaves', qn); mark('twi', c.leads2);
          lines.qwaves = lines.twi = `Recent ${wallName(ex, terrOf(qn))} infarct: ${causeOf(a)}.`;
          ['ste', 'poorR', 'longqt'].forEach((x) => optional.add(x));
        } else if (a.k === 'stemi' && rec.abn.some((x) => x.k === 'lbbb')) {
          // (STEMI in LBBB: answered as ST elevation, a finding of its own beside the LBBB; seen through the Sgarbossa
          // criteria, so the region asked is the artery's and every territory the criteria flag is accepted)
          const site = MI_SITES[a.site], ex = site.ste, terr = terrOf(c.leads);
          findings.push({ id: 'ste', skill: d.skill, adv: ADV, regions: ex.req, okRegions: [...new Set([...ex.ok, ...terr, ...raised(r.L)])].filter((t) => !ex.req.includes(t)) });
          mark('ste', c.leads);
          lines.ste = `Acute ${ex.req.join('/')} STEMI in LBBB (Sgarbossa criteria): ${causeOf(a)}.`;
          ['std', 'reciprocal', 'hyperacute', 'posteriorMI'].forEach((x) => optional.add(x));
        } else if (d.isch) {
          const site = MI_SITES[a.site], acute = d.isch < 24, ex = acute ? site.ste : site.q, terr = terrOf(c.leads);
          findings.push({ id: d.id, skill: d.skill, regions: ex.req, okRegions: [...new Set([...ex.ok, ...terr, ...(acute ? raised(r.L) : qGroups(r.L))])].filter((t) => !ex.req.includes(t)),
            // (a recent infarct (2 days): ST elevation named in its leads finds the infarct. With the ST still up it counts fully
            // for the Q waves (reading batches 1–2); without, half ("more exactly: Q waves"): the infarct and its place were
            // found, its age (the Q waves) missed (the author, 2026-11-28: losing all the marks was unfair))
            ...(a.k === 'recent' || asQ.has(a) ? (steLeads(r.L).length ? { alts: ['ste'] } : { part: ['ste'] }) : {}) });
          const named = acute ? c.leads : qNamed(c.leads, r.L);
          mark(d.id, named);
          lines[d.id] = a.k === 'evolving' ? `Evolving ${wallName(ex, terrOf(c.leads))} STEMI with Q waves${a.h >= 12 ? ' and early T inversion' : ''}: ${causeOf(a)}.${rightSided(r.L, c.leads) ? ' Consider right sided involvement.' : ''}`
            : acute ? `Acute ${wallName(ex, terrOf(c.leads))} STEMI: ${causeOf(a)}.${recipNote(r.L, c.leads)}` : asQ.has(a) ? `${cap(wallName(ex, terrOf(named)))} Q waves: ${causeOf(a)}.` : `${cap(wallName(ex, terrOf(named)))} Q waves: ${causeOf(a)}.`;
          // (Q waves can form within hours of a STEMI: named with the STEMI, they are true)
          if (acute) ['std', 'reciprocal', 'hyperacute', 'posteriorMI', 'twi', 'qwaves'].forEach((x) => optional.add(x));
        } else {
          findings.push(d.adv ? { id: d.id || a.k, skill: d.skill, adv: d.adv } : { id: d.id || a.k, skill: d.skill });
          // (the textbook leads, where the twin shows the change; else the leads that change most)
          const tl = tw ? d.leads.filter((l) => tw.per[l] >= 0.3 * tw.max) : d.leads;
          mark(d.id || a.k, c.leads || (tl.length ? tl : tw ? tw.top : d.leads));
          lines[d.id || a.k] = criteriaLine(a.k) || d.line;
        }
      }
      // (as is: the planned ischaemia did not meet its own criteria but the ECG still shows ischaemic changes. They are asked as
      // they are, so a student learns the ECG is not normal (the author, 2026-12-01: "we need to teach students to notice these
      // abnormalities"). Under 2 mm is borderline: a non-specific ST-T abnormality is then an equal answer, as for a mild
      // narrowing (mildStd). Not when another ischaemic finding is already asked: then these are also true.)
      // (nor with LBBB or pre-excitation on the ECG: their own ST-T, ST elevation in V1–V3 among it, is not ischaemia; Round 73:
      // AF with LBBB and multivessel narrowing was keyed as anterior ST elevation)
      if (seenIsch.length && !findings.some((f) => f.skill === 'ischemia') && !rec.abn.some((x) => ['lbbb', 'wpw'].includes(x.k))) {
        const L = r.L, a = seenIsch[0], site = a.site ? MI_SITES[a.site].name : null, sk = ABN[a.k].skill;
        const cause = causeOf(a), wall = (ls) => cap(andList(groupsOf(ls)));
        const most = (ls, val) => { const t = groupsOf(ls); return t.slice().sort((x, y) => Math.min(...RL[x].filter((n) => ls.includes(n)).map(val)) - Math.min(...RL[y].filter((n) => ls.includes(n)).map(val)))[0]; };
        const ste = steLeads(L), std = stdSeen(L), qs = contiguous(qNamed(qLeads(L), L)), tw = twiLeads(L);
        if (ste.length >= 2) {
          const main = most(ste, (n) => -L[n].stJ);
          findings.push({ id: 'ste', skill: sk, regions: [main], okRegions: groupsOf(ste).filter((t) => t !== main) });
          mark('ste', ste); lines.ste = `${wall(ste)} ST elevation: ${cause}.`;
        } else if (std.length >= 2) {
          const main = most(std, (n) => L[n].stJ), mild = Math.min(...std.map((n) => L[n].stJ)) > -0.2;
          findings.push({ id: 'std', skill: sk, regions: [main], anyRegion: true, okRegions: [...new Set([...groupsOf(std), ...dipped(L)])].filter((t) => t !== main), ...(mild ? { alts: ['nsstt'] } : {}) });
          mark('std', std); lines.std = `${wall(std)} ST depression: ${cause}.${mild ? ' Under 2 mm: a non-specific ST-T abnormality is also right.' : ''}`;
        }
        if (qs.length >= 2) {
          const main = most(qs, (n) => L[n].q.amp);
          findings.push({ id: 'qwaves', skill: sk, regions: [main], okRegions: groupsOf(qLeads(L)).filter((t) => t !== main) });
          mark('qwaves', qs); lines.qwaves = `${wall(qs)} Q waves: ${cause}.`;
        }
        // (T inversion in the same lead groups as the ST depression asked is one change, ST-T changes: also true, not asked again)
        const stdAsked = findings.find((f) => f.id === 'std'), sameAsStd = stdAsked && groupsOf(tw).every((t) => groupsOf(std).includes(t));
        if (tw.length >= 2 && sameAsStd) { optional.add('twi'); lines.twi = `T wave inversion in ${tw.join(', ')}, with the ST depression: also true on this ECG.`; }
        else if (tw.length >= 2 && !findings.some((f) => f.id === 'ste')) {
          const main = most(tw, (n) => L[n].T), mild = Math.min(...tw.map((n) => L[n].T)) > -0.2;
          findings.push({ id: 'twi', skill: sk, regions: [main], okRegions: groupsOf(tw).filter((t) => t !== main), ...(mild ? { alts: ['nsstt'] } : {}) });
          mark('twi', tw); lines.twi = `${wall(tw)} T wave inversion: ${cause}.${mild ? ' Under 2 mm: a non-specific ST-T abnormality is also right.' : ''}`;
        }
        ['reciprocal', 'nsstt'].forEach((x) => optional.add(x));
      }
      // (a long PR on the conducted beats is a first-degree block as well, asked or not: in a 2:1 block too, where naming it cost points (the audit, 2027-01-01); under 190 ms it is none)
      if (!R.pace && !R.noP && !R.foci && !rec.abn.some((x) => x.k === 'wpw') && beatPR !== null && (R.pRhythm || avPat)) { const shortest = Math.min(...V.map((v) => { const p = A.filter((x) => x.on < v.on - 50 && x.on > v.on - 480).pop(); return p ? v.on - p.on : Infinity; }));
        if ((avPat ? shortest > 200 : Math.max(beatPR, shownPR || 0) > 200) && avPat !== 'complete') { if (!avFirst) optional.add('avb1'); neutral.delete('avb1'); } else if (beatPR < 190 && (shownPR || 0) <= 200) optional.delete('avb1'); }
      // (the QTc shown decides: long behind a wide QRS, it is neither right nor wrong; plainly normal, naming a long QT is not credited)
      if (r && r.m.qtc && !findings.some((f) => f.id === 'longqt') && ((r.m.qtc >= 480 && !optional.has('longqt')) || (r.m.qtc < 450 && optional.has('longqt')))) { optional.delete('longqt'); neutral.add('longqt'); }
      if (AF_FL.includes(rec.rhythm) && !rec.abn.some((x) => x.k === 'wpw')) optional.delete('wpw');   // (flutter waves before the QRS read as a delta wave)
      if (/^flutter/.test(rec.rhythm)) { ['ste', 'std', 'twi', 'qwaves', 'nsstt'].forEach((x) => { if (!optional.has(x) && !findings.some((f) => f.id === x)) neutral.add(x); }); if (qrsSeen < 110) optional.delete('ivcd'); }   // (the waves lie on the ST and T)
      for (const x of findings) optional.delete(x.id);
      { const up = (hlBy.ste || []).filter((n) => n !== 'aVR');
        if (up.length && findings.some((f) => f.id === 'ste') && !rec.abn.some((x) => x.k === 'lbbb')) { const t = depressionNote(r.L, up); if (t) for (const id of ['std', 'reciprocal', 'posteriorMI']) if (!findings.some((f) => f.id === id)) lines[id] = t; } }
      // what the median beat measurably shows beyond the key (ST depression, Q waves, T inversion by the same criteria)
      // is accepted as also true, with a line saying where (Round 61: testers named them and lost points). Not in LBBB,
      // where Q waves and ST-T cannot be read for themselves, nor in ventricular rhythms.
      if (r && !R.vt && !wideEsc && !R.poly && !rec.abn.some((a) => a.k === 'lbbb')) {
        const have = new Set(findings.map((f) => f.id)), ks = rec.abn.map((a) => a.k), rightAxis = ks.includes('rvh') || ks.includes('rvs') || ks.includes('lpfb') || (b.f && b.f.axis === 'RAD');
        const said = { std: (ls) => `ST depression in ${ls.join(', ')}${ks.includes('lvh') ? ', the strain pattern of LVH' : ''}: also true on this ECG.`,
          qwaves: (ls) => (rightAxis && ls.every((n) => ['II', 'III', 'aVF'].includes(n)) ? `Q waves in ${ls.join(', ')}: a qR pattern from the right axis, not an infarct; also true on this ECG.` : `Q waves in ${ls.join(', ')}: also true on this ECG.`),
          twi: (ls) => `T wave inversion in ${ls.join(', ')}: also true on this ECG.` };
        for (const [id, ls] of [['std', stdSeen(r.L)], ['qwaves', qLeads(r.L)], ['twi', twiLeads(r.L)]]) {
          if (ls.length < 2 || have.has(id)) continue;
          const shown = id === 'qwaves' ? qNamed(ls, r.L) : ls;
          optional.add(id); if (!lines[id] && shown.length) lines[id] = said[id](shown);
        }
      }
      
      // torsades: one QRS runs into the next, so the engine logs every second or third beat (100-130/min shown for 260; the audit, 2027-01-01): the rate of its focus, and no interval marked
      const polyRate = R.poly ? Math.round(60000 / sim.S.P.tdpCl) : rate;
      // measurements: rate from the engine; intervals and axis from the median beat
      const sm = R.vf || R.pace ? null : R.tachy ? sinusRead(M).m : r.m;
      const m = R.pace ? { rate, pr: null, qrs: null, qtc: null, axis: null } : R.vf ? { rate: null, pr: null, qrs: null, qtc: null, axis: null } : { rate: R.poly ? polyRate : rate, pr: R.pRhythm || avFirst ? shownPR : null, qrs: R.vt || R.poly ? null : sm === r?.m ? qrsSeen : sm.qrs, qtc: R.noP ? null : R.tachy || R.block || R.at || rec.abn.some((x) => ABN[x.k].pause || ABN[x.k].ectopy || ABN[x.k].sinusNode) || R.above || ['af', 'flutter', 'flutterVar', 'mat'].includes(rec.rhythm) || !r || r.m.qtc < 320 || r.m.qtc > 620 ? null : r.m.qtc, axis: R.vt || wideEsc || R.poly ? null : sm.axis };
      // caliper on the interval that decides it (engine timing)
      const within = (lo, hi) => (R.poly ? [] : V).filter((v) => v.on > lo && v.on < hi);
      let caliper = null;
      const calK = rec.abn.map((a) => ABN[a.k].caliper).find(Boolean);
      if (R.pace) { const c = paceRead(R, rec, sim).caliper; if (c) caliper = { lead: 'rhythm', ...c }; }
      else if (R.tachy) { const [a, c] = within(1500, 4600); if (a && c) caliper = { lead: 'rhythm', t0: Math.round(a.on), t1: Math.round(c.on), label: `RR ${Math.round(c.on - a.on)} ms = ${Math.round(60000 / (c.on - a.on))}/min` }; }
      else if (calK === 'qrs') { const [a] = within(5200, 7200); if (a) caliper = { lead: 'V1', t0: Math.round(a.on), t1: Math.round(a.on + r.m.qrs), label: `QRS ${r.m.qrs} ms` }; }
      else if ((calK === 'pr' || rec.abn.some((a) => a.k === 'avb1')) && shownPR) { const [a] = within(1200, 4600); if (a) caliper = { lead: 'rhythm', t0: Math.round(a.on - shownPR), t1: Math.round(a.on), label: `PR ${shownPR} ms` }; }
      const nS = STRIP / (1000 / HZ), art = rec.art ? artifactLeads(rec.art, rec.seed, nS) : null;
      const leads = LEADS.map((_, k) => { const x = new Int16Array(nS); for (let i = 0; i < x.length; i++) x[i] = Math.max(-32000, Math.min(32000, Math.round((rec12[i * (1000 / HZ)][k] + (art ? art[k][i] : 0)) * 1000))); return b64(x); });
      // (2:1 AV block is answered as Mobitz II: no chip of its own (Round 66, the author))
      if (rhythm === 'avb2to1') rhythm = 'mobitz2';
      // (2:1 flutter, the author: SVT, atrial flutter and AVNRT are all correct; the narrow regular tachycardias accept each other)
      const flutter21 = rec.rhythm === 'flutter' && rate > 120;
      if (flutter21) rhythmAlt = ['svt', 'avnrt'];
      const key = { rhythm, alt: rhythmAlt || R.alt || (SINUS.includes(rhythm) && rhythm !== 'sinus' ? ['sinus'] : []), findings, optional: [...optional].filter((x) => !(R.above && neutral.has(x))) };
      if (R.above) key.under = R.above; if (rec.rhythm === 'atBlock') key.same = ['mobitz1'];
      const ar = A.length > 2 ? 60000 * (A.length - 1) / (A[A.length - 1].on - A[0].on) : 72, also = alsoOf(rhythm, { under: key.under, atrial: ar, wide: !!rec.avs && rec.avs.site === 'HIS', chb: !!R.chb, sinus: rec.rhythm === 'paceTrack' });
      if (also.length) key.also = also; if (rhythm === 'chb' && !R.pace) { const e = rec.avs && rec.avs.site === 'HIS' ? 'idioventricular' : 'junctional'; if (key.under) key.same = [e]; else if (!key.alt.includes(e)) key.alt = [...key.alt, e]; }   // (over AF or flutter the regular escape says the block as well: either is the whole answer (the author, 2026-12-30))
      if (rhythmSame) key.same = [...(key.same || []), ...rhythmSame];   // (named instead of the key's rhythm: full credit)
      if (neutral.size) key.neutral = [...neutral];
      // (as is: what was simulated but did not come out, for the result screen: { id, site, reason, detail })
      const WHAT = { hyper: (x) => `an occlusion of the ${x} 15 minutes old (hyperacute T waves)`, stemi: (x) => `an acute ${x} occlusion (STEMI)`, evolving: (x) => `an evolving ${x} STEMI`,
        recent: (x) => `a recent ${x} infarct (2 days old)`, oldmi: (x) => `an old ${x} infarct`, narrow: (x) => `a ${x} narrowing (ST depression)`, multinarrow: (x) => `narrowing of several arteries (ST depression)` };
      if (dropped.size) key.notAsked = [...dropped].map(([a, why]) => ({ id: ABN[a.k].id || a.k, site: a.site ? MI_SITES[a.site].name : null, what: WHAT[a.k] && a.site ? WHAT[a.k](MI_SITES[a.site].name) : null,
        reason: /barely changes/.test(why) ? 'small' : /ectopic beats|pause|SA exit/.test(why) ? 'beats' : 'criteria', detail: (why.match(/\(([^()]*(\([^()]*\)[^()]*)*)\)\s*$/) || [])[1] || '' }));   // (named: no credit, no penalty: it cannot be judged on this ECG)
      // (as is: a first-degree block the graded AV node produced instead of the block asked for is a finding)
      if (avFirst && !findings.some((f) => f.id === 'avb1')) { findings.push({ id: 'avb1', skill: 'conduction' }); lines.avb1 = criteriaLine('avb1') || ABN.avb1.line; optional.delete('avb1'); }
      // (the rating and skills from what is asked: an abnormality that did not come out does not count)
      const kept = { ...rec, abn: rec.abn.filter((a) => !dropped.has(a)) };
      for (const [a, why] of dropped) checks.push(`not asked (${a.k}): ${why}`);
      for (const n of asIsNotes) checks.push(`as is: ${n}`);
      const skills = { rhythm: true }; for (const a of kept.abn) skills[ABN[a.k].skill] = true; if (avFirst) skills.conduction = true;
      const title = [rhythm, ...kept.abn.map((a) => (ABN[a.k].isch ? `${a.k} (${(a.sites || [a.site]).join(', ')})` : a.k))].join(' + ');
      // difficulty: rhythm and abnormalities, harder when some P waves are hidden
      const rating = itemRating(kept) + (pv.share > 0.2 ? 60 : 0);
      return {
        ok: true,
        item: { id: `${rec.rhythm}-${rec.seed}`, title, recipe: rec, hz: HZ, ms: STRIP, leads, m, read: { rhythm: rr.rhythm, dx: b.dx, checks, hiddenP: pv }, key, highlight: hl.size ? LEADS.filter((l) => hl.has(l)) : ['II'], hlBy, caliper,
          lines: { rhythm: !R.above && (avPat === '2:1' || avPat === 'mixed 2:1') ? RHYTHM_LINE.avb2to1 : (rhythmLine(rhythm !== rec.rhythm && !R.above && !SINUS.includes(rhythm) && !(rec.rhythm === 'flutterVar' && flVar) ? { ...rec, rhythm } : rec, rhythm, rate, flutter21, 60000 / usualRR) || RHYTHM_LINE[rec.rhythm]), ...lines }, link: linkOf(rec), rating, skills: Object.keys(skills), n: kept.abn.length },
      };
    }
    // make: sample scenarios near the target until one passes the gate (or give up)
    // screen (from the page, optional): { avoid: [combination signatures], gain: { grid: [r0, step, n], by: { skill: [gain at each
    // rating] } } }: a recipe that repeats a recent combination, or that a fully right answer would raise the rating by
    // less than 1 for, is passed over before it is simulated (the page used to drop such ECGs only after building them)
    const SIN_FAM = ['sinus', 'sinusBrady', 'sinusTachy'];
    const sigOf = (rec) => [SIN_FAM.includes(rec.rhythm) ? 'sinus' : rec.rhythm, ...rec.abn.map((a) => a.k).sort()].join('+');
    function screened(rec, screen) {
      if (!screen) return false;
      if (screen.avoid && screen.avoid.includes(sigOf(rec))) return true;
      if (screen.gain) {
        const { grid: [r0, step, n], by } = screen.gain, x = Math.max(0, Math.min(n - 1, (itemRating(rec) - r0) / step)), i = Math.min(n - 2, Math.floor(x)), f = x - i;
        const skills = new Set(['rhythm', ...rec.abn.map((a) => ABN[a.k].skill)]);
        let g = 0; for (const k of skills) if (by[k]) g += by[k][i] * (1 - f) + by[k][i + 1] * f;
        if (Math.round(g) < 1) return true;
      }
      return false;
    }
    function make({ target = 1400, focus = null, seed = Date.now(), tries = 10, log = null, adjust = {}, screen = null } = {}) {
      const rand = LH.rng(seed >>> 0);
      for (let i = 0, skipped = 0; i < tries; i++) {
        const rec = sample(rand, target, focus, 4, adjust);
        if (skipped < 400 && screened(rec, screen)) { skipped++; i--; continue; }   // (free: no simulation; a bounded number of times)
        const res = build(rec);
        if (log) log(rec, res);
        if (res.ok) return res.item;
      }
      return null;
    }
    return { make, build, sample, simulate, model, itemRating, artifactLeads, ART_MAX, setEctMm: (x) => { ECT_MM = x; }, setHyperShape: (x) => { HYPER_SHAPE = !!x; }, setTwinFast: (x) => { TWIN_FAST = !!x; }, setAsIs: (x) => { AS_IS = !!x; } };
  }
  TrainGen.alsoOf = alsoOf; TrainGen.RHYTHMS = RHYTHMS; TrainGen.ABN = ABN; TrainGen.SKILLS = SKILLS; TrainGen.itemRating = itemRating; TrainGen.sample = sample;
  if (typeof module !== 'undefined' && module.exports) module.exports = TrainGen; else root.TrainGen = TrainGen;
})(typeof self !== 'undefined' ? self : this);
