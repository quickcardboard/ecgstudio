// The desktop's text bar (claude/redesign-1 round 3): turns what is typed ("AF 140, LBBB, inferior MI 4 h, DDDR") into
// settings, and offers suggestions. No page code here: src/app.js (the quick bar) applies the items. Browser
// (window.ECGQuickParse) and Node (tools/quickcheck.js).
// Items: { k: 'rhythm', v } { k: 'rate', v } { k: 'block', site, type } { k: 'level', site, v } { k: 'esc', j, v }
//        { k: 'mi', site, narrow } { k: 'time', h } { k: 'cond', id, v } { k: 'dev', type, mode, lower } { k: 'act', v }
//        { k: 'ect', v: 'v0' PVCs, 'v1' bigeminy, 'v2' trigeminy, 'vc' couplets, 'vr' runs; 'a0'… PACs }
//        { k: 'fvar' } flutter with variable block  { k: 'devfx', v: 'noCapture' | 'undersensing' | 'oversensing' }
(function (root) {
  'use strict';
  const R = (v) => ({ k: 'rhythm', v }), B = (site, type) => ({ k: 'block', site, type }), L = (site, v) => ({ k: 'level', site, v }), C = (id, v = true) => ({ k: 'cond', id, v }), D = (type, mode) => ({ k: 'dev', type, mode }), X = (v) => ({ k: 'ect', v }), FX = (v) => ({ k: 'devfx', v }), RT = (v) => ({ k: 'rate', v, soft: true });
  // the coronary arteries by segment: what is on the heart, not what the ECG shows ("RCA occlusion", never "inferior MI";
  // the author, 2026-12-25). [name, node key for src/app.js, other names]; the plain artery is its proximal segment
  const ART = [['Left main', 'LM', 'lm', 'lmca', 'left main coronary artery'],
    ...[['LAD', 'left anterior descending', 'left anterior descending artery'], ['LCx', 'circumflex', 'left circumflex', 'circ', 'cx'], ['RCA', 'right coronary', 'right coronary artery']].flatMap(([a, ...o]) => [['Proximal', 'p'], ['Mid', 'm'], ['Distal', 'd']].map(([w, l]) =>
      [`${w} ${a}`, l + a, ...[a, ...o].flatMap((x) => [`${w} ${x}`, `${l}${x}`, ...(l === 'p' ? [x, `prox ${x}`, ...(a === 'LAD' && x === a ? ['widowmaker', 'widow maker'] : [])] : [])])])),
    ['First diagonal', 'D1', 'd1', 'diagonal', 'diag'], ['First septal perforator', 'S1', 's1', 'septal perforator'], ['First obtuse marginal', 'OM1', 'om1', 'om', 'obtuse marginal'], ['Second obtuse marginal', 'OM2', 'om2'],
    ['Acute marginal (RV branch)', 'AM', 'acute marginal', 'rv branch', 'am', 'rvmb', 'rv marginal', 'acute marginal branch'], ['Posterior descending', 'PDA', 'pda', 'posterior descending artery', 'rpda']];
  const arteries = (narrow) => ART.map(([n, key, ...o]) => [narrow ? 'Narrowed artery' : 'Occluded artery', `${n} ${narrow ? 'narrowing' : 'occlusion'}`,
    [n, ...o].flatMap((x) => (narrow ? [`${x} narrowing`, `${x} stenosis`, `narrowed ${x}`] : [x, `${x} occlusion`, `${x} block`, `occluded ${x}`, `blocked ${x}`])), [{ k: 'mi', site: key, narrow }]]);
  // [group, name, other words for it (comma separated or a list), items]; the order is the order suggestions come in
  const LIST = [
    ['Rhythm', 'Sinus rhythm', 'normal sinus, sinus, nsr, sr, normal sinus rhythm, normal rhythm', [R('sinus')]],
    ['Rhythm', 'Sinus tachycardia', 'sinus tach, stach, s tach, tachycardia', [R('sinus'), RT(120)]],
    ['Rhythm', 'Sinus bradycardia', 'sinus brady, sbrady, bradycardia, brady, sb', [R('sinus'), RT(45)]],
    ['Rhythm', 'Atrial fibrillation', 'af, afib, a fib, atrial fib', [R('af')]],
    ['Rhythm', 'Rapid atrial fibrillation', 'af with rapid ventricular response, rvr, afib with rapid ventricular response, atrial fibrillation with rapid ventricular response, af with rapid response, af with rvr, afib with rvr, af rvr, afib rvr, rapid af, rapid afib, fast af, fast afib', [R('af'), RT(150)]],
    ['Rhythm', 'Slow atrial fibrillation', 'slow af, svr, slow afib, af with slow ventricular response, afib with slow ventricular response, atrial fibrillation with slow ventricular response, af with slow response', [R('af'), RT(50)]],
    ['Rhythm', 'Atrial flutter', 'flutter, afl, aflutter, a flutter, aflut', [R('flutter')]],
    ['Rhythm', 'Atrial flutter with variable block', 'flutter with variable block, variable block, irregular flutter, flutter with variable conduction, variable av conduction, flutter variable', [R('flutter'), { k: 'fvar' }]],
    ['Rhythm', 'Ectopic atrial rhythm', 'ear, low atrial rhythm, ectopic atrial, lar', [R('ectopic')]],
    ['Rhythm', 'Atrial tachycardia', 'focal atrial tachycardia, ectopic atrial tachycardia, atrial tach, fat, eat', [R('at'), RT(150)]],
    ['Rhythm', 'Sinus arrhythmia', 'respiratory sinus arrhythmia, rsa, sinus arrythmia, respiratory variation, sinus irregularity', [R('sinus'), C('sinarr')]],
    ['Rhythm', 'Multifocal atrial tachycardia', 'mat, multifocal', [R('mat'), RT(125)]],
    ['Rhythm', 'Wandering atrial pacemaker', 'wap, wandering pacemaker', [R('mat'), RT(80)]],
    ['Rhythm', 'AVNRT', 'svt, psvt, supraventricular tachycardia, av nodal reentrant tachycardia, av nodal reentry, nodal reentry', [R('avnrt')]],
    ['Rhythm', 'Orthodromic AVRT', 'avrt, orthodromic, ort', [R('avrt')]],
    ['Rhythm', 'Antidromic AVRT', 'antidromic', [R('antidromic')]],
    ['Rhythm', 'Ventricular tachycardia', 'vt, vtach, v tach, monomorphic vt, mmvt, smvt, sustained vt', [R('vt')]],
    ['Rhythm', 'Torsades de pointes', 'torsade de pointes, torsades de pointe, tdp, torsades, torsade, polymorphic vt, pmvt', [R('tdp')]],
    ['Rhythm', 'Ventricular fibrillation', 'vf, vfib, v fib', [R('vf')]],
    ['Rhythm', 'Junctional rhythm', 'junctional bradycardia, jer, jr, junctional escape beats, narrow escape, junctional rhythm escape, junctional, junctional escape, nodal rhythm, junctional escape rhythm', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 48, v: 32 }]],
    ['Rhythm', 'Accelerated junctional rhythm', 'ajr, accelerated junctional', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 80, v: 32 }]],
    ['Rhythm', 'Junctional tachycardia', 'junctional tachycardia, jet, junctional ectopic tachycardia, jt', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 120, v: 32 }]],
    // (the ventricular escape fires only with conduction lost below the AV node: with the His bundle blocked, as in Training)
    ['Rhythm', 'Ventricular escape rhythm', 'wide escape, ver, ventricular escape beats, ventricular rhythm, broad escape, idioventricular rhythm, idioventricular, ivr, ventricular escape', [R('sinus'), B('SAN', 'arrest'), B('HIS', 'complete'), { k: 'esc', v: 32 }]],
    ['Rhythm', 'Accelerated idioventricular rhythm', 'aivr, accelerated idioventricular, slow vt', [R('sinus'), B('SAN', 'arrest'), B('HIS', 'complete'), { k: 'esc', v: 80 }]],
    ['Rhythm', 'Asystole', 'flatline, flat line, asys, asystolic, standstill, cardiac standstill', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 0, v: 0 }]],
    ['Extra beats', 'PVCs', 'pvc, premature ventricular contraction, veb, vebs, ves, ventricular ectopic beat, premature ventricular contractions, premature ventricular complex, premature ventricular complexes, premature ventricular beat, premature ventricular beats, ventricular premature beat, ventricular premature beats, vpc, vpcs, vpb, vpbs, ventricular ectopic, ventricular ectopics, ventricular ectopy, ventricular extrasystole, ventricular extrasystoles, ectopic, ectopics, ectopic beat, ectopic beats, ectopy, extrasystole, extrasystoles', [X('v0')]],
    ['Extra beats', 'Ventricular bigeminy', 'bigeminy, pvc bigeminy, pvcs in bigeminy, bigeminal pvcs, bigeminal, ventricular bigeminal rhythm', [X('v1')]],
    ['Extra beats', 'Ventricular trigeminy', 'trigeminy, pvc trigeminy, pvcs in trigeminy, trigeminal pvcs, trigeminal', [X('v2')]],
    ['Extra beats', 'Ventricular quadrigeminy', 'quadrigeminy, pvc quadrigeminy, pvcs in quadrigeminy', [X('v3')]],
    ['Extra beats', 'Ventricular couplets', 'couplet, couplets, pvc couplet, pvc couplets, ventricular couplet, paired pvcs, pvc pairs, salvo', [X('vc')]],
    ['Extra beats', 'Non-sustained VT', 'nsvt, nonsustained vt, non sustained vt, non sustained ventricular tachycardia, nonsustained ventricular tachycardia, short run of vt, short runs of vt, vt run, vt runs, run of vt, triplet', [X('vr')]],
    ['Extra beats', 'PACs', 'pac, premature atrial contraction, aeb, aebs, sve, sveb, supraventricular ectopic, premature atrial contractions, premature atrial complex, premature atrial complexes, premature atrial beat, premature atrial beats, atrial premature beat, atrial premature beats, apc, apcs, apb, apbs, atrial ectopic, atrial ectopics, atrial ectopy, atrial extrasystole, atrial extrasystoles', [X('a0')]],
    ['Extra beats', 'Atrial bigeminy', 'pac bigeminy, pacs in bigeminy, bigeminal pacs', [X('a1')]],
    ['Extra beats', 'Atrial trigeminy', 'pac trigeminy, pacs in trigeminy, trigeminal pacs', [X('a2')]],
    ['Extra beats', 'Atrial couplets', 'atrial couplet, pac couplet, pac couplets, paired pacs', [X('ac')]],
    ['Extra beats', 'Short runs of atrial tachycardia', 'atrial run, atrial runs, short svt run, svt run, svt runs, run of svt, paroxysmal atrial tachycardia, pat, short run of atrial tachycardia', [X('ar')]],
    ['Blocks', 'Left bundle branch block', 'left bundle branch, lbbb, left bundle block, left bundle, left bbb, clbbb', [B('LBB', 'complete')]],
    ['Blocks', 'Right bundle branch block', 'right bundle branch, rbbb, right bundle block, right bundle, right bbb, crbbb', [B('RBB', 'complete')]],
    ['Blocks', 'Left anterior fascicular block', 'lafb, lahb, left anterior hemiblock, anterior hemiblock, anterior fascicular block', [B('LAF', 'complete')]],
    ['Blocks', 'Left posterior fascicular block', 'lpfb, lphb, left posterior hemiblock, posterior hemiblock, posterior fascicular block', [B('LPF', 'complete')]],
    ['Blocks', 'Incomplete right bundle branch block', 'incomplete rbbb, irbbb, partial rbbb, incomplete right bundle, rsr pattern, rsr prime', [B('RBB', 'delay')]],
    ['Blocks', 'Bifascicular block', 'rbbb with lafb, bifascicular, bfb', [B('RBB', 'complete'), B('LAF', 'complete')]],
    ['Blocks', 'Trifascicular block', 'trifascicular, tfb', [B('RBB', 'complete'), B('LAF', 'complete'), B('AVN', 'first')]],
    ['Blocks', 'Both bundle branches blocked', 'bilateral bundle branch block, bilateral bbb, bilateral bundle block', [B('RBB', 'complete'), B('LBB', 'complete')]],
    // What is set is the heart: how diseased the AV node and the His–Purkinje system are, in the five settings their
    // sliders have. The ECG patterns (1st degree, Wenckebach, Mobitz II, 2:1, high grade, complete) are findings, and
    // are offered below as lists of the causes that produce them — as "inferior MI" offers its arteries (the author,
    // 2026-12-26: setting a named pattern read the ECG instead of changing the heart).
    ['Blocks', 'AV node: mild', 'mild av node disease, mild av node block, mild av nodal disease, mild av block, mild heart block, mild avb, av node mild, av mild', [L('AVN', 1)]],
    ['Blocks', 'AV node: moderate', 'moderate av node disease, moderate av node block, moderate av nodal disease, moderate av block, moderate heart block, moderate avb, av node moderate, av moderate', [L('AVN', 2)]],
    ['Blocks', 'AV node: severe', 'severe av node disease, severe av node block, severe av nodal disease, severe av block, severe heart block, severe avb, av node severe, av severe', [L('AVN', 3)]],
    ['Blocks', 'AV node: complete', 'complete av node block, complete av nodal block, complete block at av node, complete block in av node, complete av node disease, av node complete block, av node complete', [L('AVN', 4)]],
    ['Blocks', 'His–Purkinje: mild', 'mild his block, mild his disease, mild his purkinje disease, mild infranodal block, his mild, his purkinje mild', [L('HIS', 1)]],
    ['Blocks', 'His–Purkinje: moderate', 'moderate his block, moderate his disease, moderate his purkinje disease, moderate infranodal block, his moderate, his purkinje moderate', [L('HIS', 2)]],
    ['Blocks', 'His–Purkinje: severe', 'severe his block, severe his disease, severe his purkinje disease, severe infranodal block, his severe, his purkinje severe', [L('HIS', 3)]],
    ['Blocks', 'His–Purkinje: complete', 'his bundle block, his block, complete his block, complete block in his bundle, complete block at his bundle, complete his purkinje disease, infranodal block, infrahisian block, infra hisian block, infrahisian complete block, his complete, his purkinje complete', [L('HIS', 4)]],
    ['Blocks', 'SA exit block', 'sinoatrial block, sab, saeb, sinoatrial exit block, sa node block, sa block, sinus exit block', [B('SAN', 'sa-exit')]],
    ['Blocks', 'Sinus pauses', 'tachy brady syndrome, sss, snd, sinus node dysfunction syndrome, sinus node dysfunction, sinus node disease, sinus pause, pause, pauses, sick sinus, sick sinus syndrome', [B('SAN', 'pauses')]],
    ['Blocks', 'Sinus arrest', 'sa arrest', [B('SAN', 'arrest')]],
    ...arteries(false), ...arteries(true),
    ['Conditions', 'Left ventricular hypertrophy', 'lvh, lv hypertrophy, lvh with strain, lv strain', [C('lvh')]],
    ['Conditions', 'Right ventricular hypertrophy', 'rvh, rv hypertrophy', [C('rvh')]],
    ['Conditions', 'Left atrial enlargement', 'left atrial abnormality, left atrial hypertrophy, lae, p mitrale, laa', [C('lae')]],
    ['Conditions', 'Right atrial enlargement', 'right atrial abnormality, right atrial hypertrophy, rae, p pulmonale', [C('rae')]],
    ['Conditions', 'Biatrial enlargement', 'biatrial abnormality, bae', [C('lae'), C('rae')]],
    ['Conditions', 'Acute right heart strain (PE)', 'pe, pulmonary embolism, pulmonary embolus, right heart strain, rv strain, right ventricular strain', [C('rvs')]],
    ['Conditions', 'WPW (accessory pathway)', 'wolf parkinson white, left sided pathway, left sided accessory pathway, left lateral pathway, bypass tract, wpw, wolff parkinson white, accessory pathway, preexcitation, pre excitation', [C('ap')]],
    ['Conditions', 'Pericarditis', 'acute pericarditis, peric, pericardits', [C('peri')]],
    ['Conditions', 'Brugada syndrome', 'brugada, brugada type 1, brugada pattern, brs', [C('brugada')]],
    ['Conditions', 'Wellens, type A (biphasic T)', 'wellens, wellens a, wellens type a, wellens syndrome', [C('wellens', 'A')]],
    ['Conditions', 'Wellens, type B (deep T inversion)', 'wellens b, wellens type b', [C('wellens', 'B')]],
    ['Conditions', 'Hyperkalemia', 'hyper k, moderate hyperkalemia, hyperk, hyperkalaemia, high potassium, high k, mild hyperkalemia', [C('hyperK', 'mild')]],
    ['Conditions', 'Severe hyperkalemia', 'severe hyperk, severe hyperkalaemia', [C('hyperK', 'severe')]],
    ['Conditions', 'Hypokalemia', 'hypo k, hypok, hypokalaemia, low potassium, low k', [C('hypoK')]],
    ['Conditions', 'Hypercalcemia', 'hyperca, hypercalcaemia, high calcium', [C('hyperCa')]],
    ['Conditions', 'Hypocalcemia', 'hypoca, hypocalcaemia, low calcium', [C('hypoCa')]],
    ['Conditions', 'Hypothermia', 'cold', [C('hypothermia')]],
    ['Conditions', 'Long QT', 'lqts, long qt syndrome, lqt, lqt1, lqt2, lqt3, long qt interval, qt long, prolonged qt, prolonged qt interval, drug induced long qt', [C('longqt')]],
    ['Conditions', 'Early repolarization', 'early repolarization, early repolarisation, early repol, ber, er, erp, j point pattern, benign early repolarization, benign early repolarisation', [C('erepol')]],
    ['Conditions', 'Digoxin effect', 'digoxin, digoxin effect, dig, dig effect, digoxin level, digoxin toxicity, dig toxicity, digitalis, digitalis effect, digitalis toxicity', [C('digoxin')]],
    ['Conditions', 'Pericardial effusion', 'pericardial effusion, effusion, pce, tamponade, cardiac tamponade', [C('effusion')]],
    ['Conditions', 'Heart failure (dilated LV)', 'hfref, low ef, reduced ejection fraction, low ejection fraction, hf, heart failure, chf, cardiomyopathy, dilated cardiomyopathy, dcm', [C('hf')]],
    ['Conditions', 'Dual AV-nodal pathways', 'dual av node, dual av nodal pathways, slow pathway', [C('dual')]],
    ['Conditions', 'Atrial fibrosis', 'fibrosis', [C('fib')]],
    ['Conditions', 'Non-specific ST-T changes', 'nonspecific st t changes, non specific st t changes, nsstt', [C('nsstt')]],
    ['Devices', 'Dual chamber pacemaker (DDD)', 'av paced, pm, pcm, permanent pacemaker, av sequential pacing, av sequential pacemaker, pacemaker, pacer, ppm, dual chamber, dual chamber pacemaker, dual chamber pacer, pacing, paced', [D('dual')]],
    ['Devices', 'Single chamber pacemaker (VVI)', 'v paced, v pacing, ventricular paced, ventricular pacer, ventricular pacemaker, single chamber, single chamber pacemaker, single chamber pacer, rv pacing, ventricular pacing', [D('single')]],
    ['Devices', 'CRT-P', 'biv paced, biv pacing, biventricular paced, crtp, crt p, crt, crt pacemaker, biv, biv pacemaker, biv pacer, biventricular, biventricular pacemaker, biventricular pacing', [D('crtp')]],
    ['Devices', 'CRT-D', 'crtd, crt d, crt defibrillator, biv icd, biventricular icd', [D('crtd')]],
    ['Devices', 'ICD', 'icd, defibrillator, aicd, single chamber icd', [D('icd')]],
    ['Devices', 'Dual chamber ICD', 'dual icd, dual chamber defibrillator', [D('icdDual')]],
    ...[['DDDR', 'rate-responsive dual chamber'], ['DDD', 'dual chamber'], ['VVIR', 'rate-responsive ventricular'], ['VVI', 'ventricular demand'], ['AAIR', 'rate-responsive atrial'], ['AAI', 'atrial demand'], ['AAI-DDD', 'AAI with DDD backup'], ['AAIR-DDDR', 'AAIR with DDDR backup'], ['VDD', 'P-tracking ventricular'], ['DDI', 'dual, no tracking'], ['DDIR', 'dual, no tracking, rate-responsive'], ['VOO', 'fixed-rate ventricular'], ['AOO', 'fixed-rate atrial'], ['DOO', 'fixed-rate dual']]
      .map(([m, n]) => ['Pacing modes', `${m} (${n})`, m.toLowerCase().replace('-', ' ') + (m === 'AAI' ? ', atrial pacing, atrial paced, atrial pacemaker, a paced' : ''), [D(null, m)]]),
    ['Pacemaker problems', 'Failure to capture', 'failure to capture, loss of capture, non capture, no capture, failure of capture, non captured spikes, spikes without qrs', [FX('noCapture')]],
    ['Pacemaker problems', 'Undersensing', 'undersensing, under sensing, failure to sense, pacemaker undersensing, spikes after qrs', [FX('undersensing')]],
    ['Pacemaker problems', 'Oversensing', 'oversensing, over sensing, pacemaker oversensing, pacing pauses', [FX('oversensing')]],
    ['Actions', 'Shock', 'cardiovert, cardioversion, defibrillate, defib, dccv, dc cardioversion', [{ k: 'act', v: 'shock' }]],
    ['Actions', 'Adenosine', 'adeno', [{ k: 'act', v: 'adenosine' }]],
    ['Actions', 'Reset', 'normal, normal ecg, normal heart, clear, clear all, remove all, remove everything', [{ k: 'act', v: 'reset' }]],
  ].map(([group, name, syn, items], n) => ({ n, group, name, syn: Array.isArray(syn) ? syn : syn.split(',').map((x) => x.trim()).filter(Boolean), items }));

  const norm = (t) => t.toLowerCase().replace(/[‑–—-]/g, ' ').replace(/[()’'.]/g, '').replace(/\s+/g, ' ').trim();
  // one spelling for each word, in the lists and in what is typed: "tach" and "tachy" are tachycardia, -aemia is -emia
  const ALIAS = { tach: 'tachycardia', tachy: 'tachycardia', tachycardic: 'tachycardia', brady: 'bradycardia', bradycardic: 'bradycardia', fib: 'fibrillation', vent: 'ventricular', deg: 'degree', first: '1st', second: '2nd', third: '3rd', dist: 'distal', blok: 'block', blck: 'block', bock: 'block', blocks: 'block', snus: 'sinus', middle: 'mid', inverted: 'inversion', inversions: 'inversion', waves: 'wave', prolonged: 'long', prolongation: 'long', elevated: 'elevation', depressed: 'depression' };
  const canon = (w) => { const v = w.replace(/kalaemi/, 'kalemi').replace(/calcaemi/, 'calcemi'); return Object.hasOwn(ALIAS, v) ? ALIAS[v] : v; }, key = (p) => p.split(' ').map(canon).join(' ');
  const DICT = new Map(); let LONG = 1;
  const put = (p, e) => { const k = key(norm(p)); if (k && !DICT.has(k)) { DICT.set(k, e); LONG = Math.max(LONG, k.split(' ').length); } };
  for (const e of LIST) for (const p of [e.name.replace(/\(.*\)/, ''), ...e.syn]) { put(p, e); if (/\b(1st|2nd|3rd|first|second|third) degree /.test(p)) put(p.replace(/ degree /, ' '), e); }
  for (const [w, site] of [['av', 'AVN'], ['av node', 'AVN'], ['his', 'HIS'], ['sa node', 'SAN']]) ['mild', 'moderate', 'severe'].forEach((l, i) => { for (const x of [`${l} ${w} block`, `${l} ${w} disease`, `${w} ${l}`]) DICT.set(x, { name: `${{ AVN: 'AV node', HIS: 'His–Purkinje', SAN: 'SA node' }[site]}: ${l}`, group: 'Blocks', items: [{ k: 'level', site, v: i + 1 }] }); });
  // what has no single answer: a list to choose from, never added by itself. [what is typed, a line above the list ('' none), the list]
  const LADS = ['Proximal LAD occlusion', 'Mid LAD occlusion', 'Distal LAD occlusion'], RCAS = ['Proximal RCA occlusion', 'Mid RCA occlusion', 'Distal RCA occlusion'], MAIN = ['Left main occlusion', LADS[0], 'Proximal LCx occlusion', RCAS[0], 'First diagonal occlusion', 'First obtuse marginal occlusion', 'Acute marginal (RV branch) occlusion', 'Posterior descending occlusion'];
  const NARS = MAIN.slice(0, 6).map((x) => x.replace('occlusion', 'narrowing')), AVNS = ['AV node: mild', 'AV node: moderate', 'AV node: severe', 'AV node: complete'], HISS = ['His–Purkinje: mild', 'His–Purkinje: moderate', 'His–Purkinje: severe', 'His–Purkinje: complete'], AVS = [...AVNS, ...HISS];
  const SIGN = 'An ECG finding. Its causes', NONE = 'Not in the simulator', LIKE = `${NONE}. The closest`;
  const SEE = [
    ['av block, heart block, av nodal block, av node block, block, avb, av conduction disease, conduction disease, nodal block, av node disease, av disease, his purkinje disease, his disease', '', AVS],
    ['2nd degree av block, 2nd degree heart block, 2nd degree block, 2nd degree, 2 avb, 2avb, avb 2nd degree, second degree, 2nd av block, 2nd heart block, 2nd block', SIGN, [AVNS[1], AVNS[2], HISS[0], HISS[1], HISS[2]]],
    ['mobitz, mobitz block, mobitz av block', SIGN, [AVNS[1], HISS[0], HISS[1]]],
    // the ECG patterns, each offering the disease that makes it (the simulator sets the heart, not the reading)
    ['1st degree av block, first degree av block, 1st degree heart block, first degree heart block, 1st degree block, first degree block, 1st degree, first degree, 1avb, avb1, 1 avb, 1st avb, avb 1, fdavb, 1davb, 1st av block, 1st heart block, 1st block, long pr block', SIGN, [AVNS[0], AVNS[1]]],
    ['wenckebach, wenck, wenke, mobitz i, mobitz 1, mobitz1, mobitz type 1, mobitz type i, mob 1, mob i, mi block, type 1 2nd degree, type i 2nd degree, type 1 2nd degree av block, second degree av block type 1, 2nd degree av block type 1, 2nd degree type 1, 2nd degree av block type i, 2avb1, 2 avb 1, avb type 1', SIGN, [AVNS[1]]],
    ['mobitz 2, mobitz ii, mobitz2, mobitz type 2, mobitz type ii, mob 2, mob ii, mii, type 2 2nd degree, type ii 2nd degree, type 2 2nd degree av block, second degree av block type 2, 2nd degree av block type 2, 2nd degree type 2, 2nd degree av block type ii, 2avb2, 2 avb 2, avb 2, avb2, avb ii, avb type 2, 2nd av block type 2', SIGN, [HISS[0], HISS[1]]],
    ['2:1, 2:1 block, 2:1 heart block, 2:1 av block, 2 to 1 av block, 2 to 1 block, 2 1 conduction', SIGN, [AVNS[2], HISS[1]]],
    ['high grade av block, high grade block, high grade heart block, high grade, advanced av block, advanced heart block, 3:1 av block, 3:1 block, 3:1 conduction, 4:1 av block, 4:1 block, hgavb, havb', SIGN, [AVNS[2], HISS[2]]],
    ['complete heart block, complete av block, complete block, third degree av block, 3rd degree av block, third degree heart block, 3rd degree heart block, 3rd degree block, third degree block, 3rd degree, third degree, chb, cavb, tavb, 3avb, avb3, avb 3, 3 avb, av dissociation, avd, 3rd av block, 3rd heart block, 3rd block', SIGN, [AVNS[3], HISS[3]]],
    ['bundle branch block, bbb', '', ['Left bundle branch block', 'Right bundle branch block']], ['fascicular block, hemiblock', '', ['Left anterior fascicular block', 'Left posterior fascicular block', 'Bifascicular block']],
    ['occlusion, coronary occlusion, coronary artery occlusion, blocked artery, blocked coronary, coronary spasm, coronary thrombosis, vasospasm', '', MAIN], ['stenosis, coronary stenosis, coronary artery disease, cad, narrowed artery', '', NARS], ['triple vessel disease, 3 vessel disease, three vessel disease, multivessel disease', '', NARS.slice(1, 4)],
    ['atrial enlargement', '', ['Left atrial enlargement', 'Right atrial enlargement', 'Biatrial enlargement']], ['ventricular hypertrophy, hypertrophy', '', ['Left ventricular hypertrophy', 'Right ventricular hypertrophy']], ['biventricular hypertrophy, bvh', 'One at a time', ['Left ventricular hypertrophy', 'Right ventricular hypertrophy']],
    ['escape, escape rhythm', '', ['Junctional rhythm', 'Ventricular escape rhythm']], ['fibrillation', '', ['Atrial fibrillation', 'Ventricular fibrillation']], ['cardiac arrest', '', ['Ventricular fibrillation', 'Ventricular tachycardia', 'Asystole']], ['cor pulmonale', '', ['Right ventricular hypertrophy', 'Right atrial enlargement', 'Acute right heart strain (PE)']],
    ['wide complex tachycardia, broad complex tachycardia, wct, wide qrs tachycardia', SIGN, ['Ventricular tachycardia', 'Antidromic AVRT']], ['narrow complex tachycardia, narrow qrs tachycardia', SIGN, ['Sinus tachycardia', 'Rapid atrial fibrillation', 'Atrial flutter', 'AVNRT', 'Orthodromic AVRT']],
    ['t wave inversion, inversion t wave, t inversion, twi', SIGN, ['Wellens, type A (biphasic T)', 'Wellens, type B (deep T inversion)', 'Non-specific ST-T changes', 'Acute right heart strain (PE)', 'Left ventricular hypertrophy']], ['peaked t wave, tall t wave, tented t wave, peaked t', SIGN, ['Hyperkalemia', LADS[0]]], ['hyperacute t wave, hyperacute t, de winter, de winter t wave', SIGN, [LADS[0]]], ['flat t wave, u wave', SIGN, ['Hypokalemia', 'Non-specific ST-T changes']], ['biphasic t wave', SIGN, ['Wellens, type A (biphasic T)']],
    ['q wave, pathological q wave, pathologic q wave', `${SIGN}, with a time of 1 month`, [...MAIN.slice(1, 4), 'First obtuse marginal occlusion']], ['st depression', SIGN, ['Left main narrowing', 'Proximal LAD narrowing', 'Left ventricular hypertrophy', 'Hypokalemia', 'Digoxin effect']], ['pr depression, diffuse st elevation', SIGN, ['Pericarditis']], ['coved st elevation, coved st', SIGN, ['Brugada syndrome']],
    ['delta wave, short pr, short pr interval, preexcited af, pre excited af, preexcited afib, pre excited afib', SIGN, ['WPW (accessory pathway)']], ['long pr, pr long, long pr interval', SIGN, [AVNS[0], AVNS[1]]], ['torsades risk', SIGN, ['Long QT', 'Hypocalcemia', 'Hypokalemia']], ['short qt, short qt interval, short qt syndrome', SIGN, ['Hypercalcemia', 'Digoxin effect']],
    ['s1q3t3', SIGN, ['Acute right heart strain (PE)']], ['osborn wave, osborn', SIGN, ['Hypothermia']], ['j wave, j point elevation, notched j point, slurred j point', SIGN, ['Early repolarization', 'Hypothermia']], ['low voltage, small complexes, low voltage complexes', SIGN, ['Pericardial effusion']], ['electrical alternans, alternans', SIGN, ['Pericardial effusion']], ['scooped st, sagging st, reverse tick', SIGN, ['Digoxin effect']], ['sine wave', SIGN, ['Severe hyperkalemia']], ['left axis deviation, lad deviation, left axis', SIGN, ['Left anterior fascicular block', 'Left ventricular hypertrophy']], ['right axis deviation, right axis', SIGN, ['Left posterior fascicular block', 'Right ventricular hypertrophy', 'Acute right heart strain (PE)']], ['peaked p wave, tall p wave', SIGN, ['Right atrial enlargement']], ['bifid p wave, notched p wave', SIGN, ['Left atrial enlargement']],
    ['wide qrs, broad qrs', SIGN, ['Left bundle branch block', 'Right bundle branch block', 'Severe hyperkalemia', 'WPW (accessory pathway)']], ['mi, myocardial infarction, heart attack, infarct, infarction, stemi, omi, st elevation, ischemia, ischaemia, acute coronary syndrome, acs', SIGN, MAIN], ['nstemi, unstable angina, angina, std', SIGN, NARS], ['ste', SIGN, MAIN],
    // (arteries this heart does not have: their nearest)
    ['second diagonal, d2, second diagonal occlusion', LIKE, ['First diagonal occlusion']], ['posterolateral branch, posterolateral, plv, pl, rpl, posterolateral artery, posterolateral occlusion', LIKE, ['Distal RCA occlusion', 'Posterior descending occlusion']],
    ['r on t', LIKE, ['PVCs', 'Ventricular bigeminy']], ['pjc, premature junctional contraction, fusion beats, fusion beat', NONE, []],
    ['bidirectional vt', LIKE, ['Ventricular tachycardia']], ['pea, pulseless electrical activity', LIKE, ['Asystole', 'Ventricular escape rhythm']], ['agonal rhythm, agonal', LIKE, ['Ventricular escape rhythm', 'Asystole']],
    ['incomplete lbbb, ilbbb, partial lbbb, incomplete left bundle branch block', LIKE, ['Left bundle branch block']], ['alternating bundle branch block, ivcd, intraventricular conduction delay, rate dependent lbbb, rate dependent rbbb', LIKE, ['Left bundle branch block', 'Right bundle branch block']],
    ['right sided pathway, right sided accessory pathway', LIKE, ['WPW (accessory pathway)']], ['myocarditis, myopericarditis, perimyocarditis', LIKE, ['Pericarditis']], ['brugada type 2, brugada type 3', LIKE, ['Brugada syndrome']], ['hcm, hocm, hypertrophic cardiomyopathy, hypertrophic obstructive cardiomyopathy, aortic stenosis', LIKE, ['Left ventricular hypertrophy']], ['copd, emphysema, pulmonary hypertension, mitral stenosis', LIKE, ['Right ventricular hypertrophy', 'Right atrial enlargement', 'Left atrial enlargement']], ['takotsubo, takotsubo cardiomyopathy, lv aneurysm, ventricular aneurysm', LIKE, LADS],
    ['tca overdose, tca toxicity, sodium channel blocker, sodium channel blocker toxicity, tricyclic overdose', LIKE, ['Severe hyperkalemia', 'Brugada syndrome']], ['hypomagnesemia, hypomagnesaemia, amiodarone, atropine, arvc, epsilon wave, amyloid, amyloidosis, dextrocardia, asd, vsd, atrial septal defect, ventricular septal defect, stroke, cerebral t wave, raised icp, sgarbossa, reperfusion, scar, exercise, failure to capture, failure to sense, magnet, pacemaker mediated tachycardia, pmt', NONE, []],
    ['his bundle pacing, his pacing, left bundle pacing, left bundle branch pacing, left bundle branch area pacing, lbbap, conduction system pacing', LIKE, ['Dual chamber pacemaker (DDD)', 'CRT-P']], ['leadless pacemaker, micra', LIKE, ['Single chamber pacemaker (VVI)']], ['s icd, subcutaneous icd, sicd', LIKE, ['ICD']],
  ].map(([w, note, names]) => ({ words: w.split(',').map((x) => x.trim()), see: true, note, near: names.map((n) => { const e = LIST.find((x) => x.name === n); if (!e) throw new Error(`quickparse: ${n}`); return e; }) }));
  // (a territory: its arteries)
  for (const [t, near] of [['inferior', [...RCAS, 'Posterior descending occlusion', 'Distal LCx occlusion']], ['anterior', LADS], ['anteroseptal', [LADS[0], LADS[1], 'First septal perforator occlusion']], ['septal', ['First septal perforator occlusion', LADS[0]]], ['anterolateral', [LADS[0], 'Left main occlusion', 'First diagonal occlusion']], ['lateral', ['Proximal LCx occlusion', 'First obtuse marginal occlusion', 'First diagonal occlusion']], ['high lateral', ['First diagonal occlusion', 'First obtuse marginal occlusion']], ['inferolateral', ['Distal LCx occlusion', 'Distal RCA occlusion', 'Posterolateral branch occlusion']], ['inferoposterior', [...RCAS, 'Distal LCx occlusion']], ['posterior', ['Proximal LCx occlusion', 'Second obtuse marginal occlusion', 'Posterolateral branch occlusion', 'Distal RCA occlusion']], ['apical', [LADS[2], LADS[1]]], ['rv', [RCAS[0], 'Acute marginal (RV branch) occlusion']], ['right ventricular', [RCAS[0], 'Acute marginal (RV branch) occlusion']]])
    SEE.push({ see: true, note: SIGN, near: near.map((n) => LIST.find((x) => x.name === n)), words: ['mi', 'stemi', 'infarct', 'infarction', 'omi', 'nstemi', 'st elevation', 'ste', 'ischemia', 'ischaemia', 'q wave', 'wall mi', 'wall infarction', 'myocardial infarction'].map((x) => `${t} ${x}`).concat(/^(rv|right|septal|posterior|anterior|lateral)/.test(t) ? [] : [t]) });
  for (const e of SEE) for (const p of e.words) put(p, e);
  const FILL = new Set('with and a an the of at in on to plus rate bpm hr heart then add rhythm pattern syndrome patient is upper mode device artery coronary branch degree wave interval setting to coarse fine sustained typical classic massive controlled frequent isolated known history new onset show me give please make can could you i want need would like create build set generate ecg ekg male female man woman lady beats complex branch very'.split(' '));
  const OCC = new Set('block occlusion occluded occlude blocked infarct infarction mi stemi omi thrombosis wall ischemia ischaemia spasm thrombus acs'.split(' ')), NAR = new Set('narrowed narrowing narrow stenosis stenosed partial'.split(' '));
  // (ECG readings: refused, and the cause asked for, without naming it)
  const SOLO = new Set('tachycardia bradycardia normal clear pause pauses paced pacing cold fibrosis'.split(' '));   // (after a word not understood these would mean something else: "atrial tachycardia")
  const READ = new Set('inferior anterior lateral septal posterior anteroseptal anterolateral inferolateral inferoposterior apical st elevation depression ste std stemi nstemi mi omi infarct infarction ischemia ischaemia'.split(' '));
  const ASK = SIGN;
  const NEG = new Set('no remove without minus delete stop off'.split(' '));
  // every word known, for corrections: a word not here is taken for the nearest one, unless two are as near ("hypekalemia")
  const VOC = [...new Set([...DICT.keys()].flatMap((p) => p.split(' ')).concat([...FILL, ...OCC, ...NAR, ...READ, 'first', 'second', 'third']))], KNOWN = new Set([...VOC, ...NEG, ...Object.keys(ALIAS)]);
  const FIX = new Map();
  function fix(w) {
    if (KNOWN.has(w) || w.length < 5 || !/^[a-z]+$/.test(w)) return [w];
    if (!FIX.has(w)) { let bd = (w.length >= 8 ? 2 : 1) + 1, c = []; for (const v of VOC) { if (v.length < 4 || !/^[a-z]+$/.test(v)) continue; const d = near(w, v, bd) + (w[0] === v[0] ? 0 : 0.5); if (d < bd) { bd = d; c = [v]; } else if (d === bd && c.length) c.push(v); } FIX.set(w, c.length ? c : [w]); }
    return FIX.get(w);
  }
  const AGE = { hyperacute: 0.25, acute: 1, evolving: 4, recent: 48, remote: 720, old: 720, chronic: 720, prior: 720, previous: 720, healed: 720 };
  const STOPS = [0, 0.25, 1, 4, 12, 48, 720];
  const UNIT = (u) => (/^m(in(ute)?s?)?$/.test(u) ? 1 / 60 : /^h(r|rs|our|ours)?$/.test(u) ? 1 : /^d(ays?)?$/.test(u) ? 24 : /^w(k|ks|eeks?)?$/.test(u) ? 168 : /^mo(nths?)?$/.test(u) ? 720 : 0);
  const snap = (h) => STOPS.reduce((a, b) => (Math.abs(Math.log((b || 0.05) / (h || 0.05))) < Math.abs(Math.log((a || 0.05) / (h || 0.05))) ? b : a));
  const timeText = (h) => ({ 0: 'onset', 0.25: '15 min', 1: '1 h', 4: '4 h', 12: '12 h', 48: '2 days', 720: '1 month' })[h];
  function near(a, b, max) {   // edit distance (a swap of two letters counts once), or max + 1
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const c = [i];
      for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1); }
      p2 = p; p = c;
    }
    return p[b.length];
  }
  function tokens(text) {
    const out = [], re = /[,;\n+&]|->|→|\/\s*min\b|\/|\d+[\s-]*(?:yo\b|y\/o\b|years?(?:[\s-]*old)?\b)|\d+(?:\.\d+)?\s*(?:%|s\b|secs?\b|seconds?\b)|\d+(?:\.\d+)?:\d+|[123]\s*°|\d+(?:st|nd|rd|th)\b|\d+(?:\.\d+)?(?=\s*(?:bpm|min|minutes?|m|h|hr|hrs|hours?|d|days?|w|wk|weeks?|mo|months?)\b)|\d+avb\b|\d+\.\d+|[a-z0-9é.’']+/gi; let m;
    while ((m = re.exec(text))) {
      if (/^\/\s*min/i.test(m[0])) continue;
      const w = m[0], sep = /^([,;\n+&/]|->|→)$/.test(w), pc = /^([\d.]+)\s*%$/.exec(w);
      // (an age or a number of seconds: understood, and nothing to set; 90%: a narrowing, 100%: an occlusion)
      const t = sep ? '|' : pc ? (+pc[1] < 100 ? 'narrowed' : 'occluded') : /^\d/.test(w) && /(yo|y\/o|old|years?|s|secs?|seconds?)$/i.test(w) ? 'with' : /°$/.test(w) ? ['1st', '2nd', '3rd'][w[0] - 1] : /^\d+\.\d+$/.test(w) ? w : norm(w);
      if (t === 'the') continue;
      if (t) out.push({ t: sep || t === w ? t : canon(t), at: m.index, end: m.index + w.length });
    }
    out.forEach((x, i) => { const n = out[i + 1]; if (/^[123]$/.test(x.t) && n && n.t === 'degree') x.t = ['1st', '2nd', '3rd'][x.t - 1]; const f = fix(x.t); x.can = f; if (f.length === 1) x.t = canon(f[0]); });
    // (the word "degree" after 1st, 2nd, 3rd says nothing more)
    return out;
  }
  // text → { items, unknown: [words], notes, toks (with ok: understood) }
  // sinus arrhythmia's breathing (the author: one slider; as in people, most pronounced with slow breathing):
  // b breaths a minute to the engine's setSinusArrhythmia. 12: ±18% of the spacing
  const BREATHS = { min: 8, max: 24, def: 12 };
  const breathing = (b) => { const n = Math.max(BREATHS.min, Math.min(BREATHS.max, Math.round(+b) || BREATHS.def)); return { amp: +(0.26 - n / 150).toFixed(3), period: Math.round(60000 / n) }; };
  // what a slider can say and a name cannot, read before the rest (its numbers are not the heart's rate): "sinus arrhythmia 20 breaths/min", "AV node 45%", "His–Purkinje 60%", "activity 50%"
  const NODE = { AVN: [0, 0.3, 0.6, 0.8, 1], HIS: [0, 0.45, 0.7, 0.85, 1] };   // (the severity of each named level)
  // now: what the heart has already, as items (its rhythm, or the escape of a stopped sinus node); a rhythm or an escape typed takes its place
  function fit(items, unknown, notes, now) {
    const held = !now || items.some((x) => !x.off && (x.k === 'rhythm' || x.k === 'esc' || x.k === 'act' || (x.site === 'SAN' && x.type === 'arrest'))) ? [] : now, all = [...held, ...items];
    // what this rhythm cannot show, beside it on one line or already on the heart (now): the rhythm stays (extra atrial beats in AF or flutter; extra beats in a tachycardia that sets every beat; a sinus node that skips when it does not lead)
    const lead = [...held, ...items].filter((x) => x.k === 'rhythm' && !x.off).pop(); if (lead && lead.v !== 'sinus') for (let j = items.length - 1; j >= 0; j--) {
      const x = items[j], low = ['ectopic', 'at'].includes(lead.v), slow = ['af', 'flutter', 'mat'].includes(lead.v);
      if (x.off || !(x.k === 'ect' ? !(low || (x.v[0] === 'v' && slow)) : x.site === 'SAN' && x.type !== 'arrest' && x.v !== 4)) continue;
      items.splice(j, 1); unknown.push(x.name); notes.push(`${x.name} cannot be seen in ${/^[A-Z][a-z]/.test(lead.name) ? lead.name[0].toLowerCase() + lead.name.slice(1) : lead.name}`);
    }
    // nor an AV block in a tachycardia that goes round through the AV node; nor, where the sinus node has stopped under an escape, a sinus node that skips or a partial AV block; nor early atrial beats where the atria are silent (a ventricular escape) or never recovered in time (a junctional rhythm of 110/min or more)
    const under = (!lead || all.some((x) => !x.off && x.site === 'SAN' && x.type === 'arrest')) && all.find((x) => x.k === 'esc' && !x.off && x.name && (x.j || x.v)), full = under && all.some((x) => !x.off && x.name !== under.name && (x.site === 'AVN' || x.site === 'HIS') && (x.type === 'complete' || x.v === 4)), round = lead && ['avnrt', 'avrt', 'antidromic'].includes(lead.v);
    if (round || (under && !full)) for (let j = items.length - 1; j >= 0; j--) {
      const x = items[j], av = (x.k === 'block' || x.k === 'level') && (x.site === 'AVN' || x.site === 'HIS'); if (x.off || !(round ? av : (x.k === 'ect' && x.v[0] === 'a' && ((under.v && !under.j) || under.j >= 110)) || (av && x.type !== 'complete' && x.v !== 4) || (x.site === 'SAN' && x.type !== 'arrest' && x.v !== 4))) continue;
      const n = (round ? lead : under).name, what = !av ? x.name : x.type === 'complete' || x.v === 4 ? 'Complete AV block' : /block|Mobitz/i.test(x.name || '') ? x.name : 'AV block'; items.splice(j, 1); unknown.push(what); notes.push(`${what} cannot be seen in ${/^[A-Z][a-z]/.test(n) && !/^(Ortho|Anti)dromic/.test(n) ? n[0].toLowerCase() + n.slice(1) : n}`);
    }
  }
  function parse(text, now) {
    let b = 0, act = null; const nodes = [], gone = (w) => ' '.repeat(w.length);
    const t = text.replace(/(?:\b(?:with|at)\s+)?\b(\d{1,2})\s*breaths?(?:\s*(?:\/|per|an?)\s*min(?:ute)?)?(?![a-z])/i, (w, n) => { b = +n; return gone(w); })
      .replace(/(?:\bpatient\s+)?\bactivity\s*:?\s*(\d{1,3})\s*%/i, (w, n) => { act = Math.min(100, +n) / 100; return gone(w); })
      .replace(/\b(av node|his(?:[ –-]+purkinje| bundle)?)\s*:?\s*(\d{1,3})\s*%/gi, (w, x, n) => { const site = /^av/i.test(x) ? 'AVN' : 'HIS', s = Math.min(100, +n) / 100, L = NODE[site]; nodes.push({ k: 'level', site, v: L.reduce((a, y, i) => (Math.abs(y - s) < Math.abs(L[a] - s) ? i : a), 0), s, name: `${site === 'AVN' ? 'AV node' : 'His–Purkinje'} ${Math.round(s * 100)}%` }); return gone(w); });
    const p = parseLine(t, now); p.items.push(...nodes);
    if (act !== null) { const d = p.items.find((x) => x.k === 'dev' && !x.off); if (d) d.act = act; else p.unknown.push('activity'); }
    if (!b) return p;
    let a = p.items.find((x) => x.k === 'cond' && x.id === 'sinarr'); if (!a) { const e = LIST.find((x) => x.name === 'Sinus arrhythmia'); p.items.push(...e.items.filter((x) => x.k !== 'rhythm' || !p.items.some((y) => y.k === 'rhythm')).map((x) => ({ ...x, name: e.name }))); a = p.items[p.items.length - 1]; }
    a.b = Math.max(BREATHS.min, Math.min(BREATHS.max, b)); return p;
  }
  function parseLine(text, now) {
    const tk = tokens(text), items = [], unknown = [], notes = [], see = [], flut = tk.some((x) => x.t === 'flutter' || x.t === 'afl' || x.t === 'aflutter');
    let neg = false, narrowNext = null, nums = [], segMi = [];
    const say = (i, n, ok) => { for (let k = 0; k < n; k++) tk[i + k].ok = ok; };
    for (let i = 0; i < tk.length;) {
      const t = tk[i].t;
      if (t === '|') { tk[i].ok = true; neg = false; narrowNext = null; segMi = []; i++; continue; }
      let hit = null, n = 0;
      // atrial flutter's own conduction ("flutter 2:1"): 300 divided by it, not an AV block
      const fl = flut && /^([2-6]):1$/.exec(t); if (fl) { items.push({ k: 'rate', v: Math.round(300 / fl[1]) }); do { tk[i].ok = true; i++; } while (tk[i] && /^(av|block|conduction)$/.test(tk[i].t)); continue; }
      const val = tk[i + 1] && /^\d+(\.\d+)?$/.test(tk[i + 1].t) ? +tk[i + 1].t : 0;
      if (t === 'st' && val >= 100) { hit = DICT.get('sinus tachycardia'); n = 1; }
      if ((t === 'k' || t === 'potassium') && val >= 1.5 && val <= 10) { const e = val < 3.5 ? 'hypokalemia' : val > 7 ? 'severe hyperkalemia' : val >= 5.5 ? 'hyperkalemia' : ''; if (e) { hit = DICT.get(e); n = 2; } }
      for (let L = Math.min(LONG, tk.length - i); L > 0 && !hit; L--) { const w = tk.slice(i, i + L); if (w.some((x) => x.t === '|')) continue; hit = DICT.get(w.map((x) => x.t).join(' ')); if (hit) n = L; }
      if (hit && n === 1 && SOLO.has(t) && i && tk[i - 1].ok === false) hit = null;
      // (the arteries' own words after one: "LAD infarct", "RCA block")
      if (hit && hit.see && OCC.has(t) && segMi.length) hit = null;
      if (hit && hit.see && NAR.has(t) && segMi.length) hit = null;
      if (hit && hit.see && neg) {
        say(i, n, true);
        const SITE = { AVN: 'AV node block', HIS: 'His–Purkinje block', SAN: 'SA node block' }, seen = new Set();
        for (const e of hit.near) for (const it of e.items) {
          if (!['block', 'level', 'cond', 'mi'].includes(it.k)) continue;
          const key = it.k === 'level' || it.k === 'block' ? `b:${it.site}` : JSON.stringify(it); if (seen.has(key)) continue; seen.add(key);
          items.push({ ...it, off: true, name: it.k === 'level' ? SITE[it.site] : e.name });
        }
        i += n; neg = false; continue;
      }
      if (hit && hit.see && !narrowNext) { say(i, n, false); see.push(hit); if (hit.note && !notes.includes(hit.note)) notes.push(hit.note); for (let k = i; k < i + n; k++) tk[k].see = hit; i += n; continue; }
      if (hit && hit.see) hit = null;
      if (hit) {
        say(i, n, true);
        for (const it of hit.items) {
          const o = { ...it, ...(neg ? { off: true } : {}) };
          // (two rhythms: the last one; an escape rhythm goes with the one it escapes from)
          if (o.k === 'rhythm' && !o.off && !hit.items.some((y) => y.k === 'esc')) for (let j = items.length - 1; j >= 0; j--) if (items[j].k === 'rhythm' && !hit.items.includes(items[j]) && !items.some((y) => y.k === 'esc' && y.name === items[j].name)) items.splice(j, 1);
          if (o.k === 'mi') { if (narrowNext) { o.narrow = true; o.name = hit.name.replace('occlusion', 'narrowing'); narrowNext = null; } segMi.push(o); }
          if (o.k === 'dev') { const p = items.find((x) => x.k === 'dev' && !x.off); if (p && !o.off) { if (o.type) p.type = o.type; if (o.mode) p.mode = o.mode; p.at = i; continue; } o.at = i; }
          o.name = o.name || hit.name; items.push(o);
        }
        i += n; if (neg) neg = false; continue;
      }
      if (/^\d+(\.\d+)?$/.test(t)) {
        const nx = tk[i + 1] && tk[i + 1].t, u = nx ? UNIT(nx) : 0;
        if (u) { say(i, 2, true); tk[i + 1].num = true; items.push({ k: 'time', h: snap(+t * u) }); i += 2; continue; }
        if (i && tk[i - 1].see) { tk[i].see = tk[i - 1].see; tk[i].ok = false; i++; continue; }
        if (/\./.test(t)) { tk[i].ok = false; i++; continue; }
        nums.push({ i, v: +t, prev: items[items.length - 1], dev: items.length && items[items.length - 1].k === 'dev' && items[items.length - 1].at !== undefined }); tk[i].ok = true; i++; continue;
      }
      if (NEG.has(t)) { neg = true; tk[i].ok = true; tk[i].wait = true; i++; continue; }
      if (t in AGE) { items.push({ k: 'time', h: AGE[t] }); tk[i].ok = true; i++; continue; }
      if (NAR.has(t)) { if (segMi.length) { const m = segMi[segMi.length - 1]; m.narrow = true; m.name = m.name.replace('occlusion', 'narrowing'); } else narrowNext = true; tk[i].ok = true; i++; continue; }
      if (READ.has(t) && !(OCC.has(t) && segMi.length)) { tk[i].ok = false; i++; if (!notes.includes(ASK)) notes.push(ASK); const e = DICT.get('mi'); if (!see.length) see.push(e); continue; }
      if (OCC.has(t) || FILL.has(t)) { tk[i].ok = true; i++; continue; }
      tk[i].ok = false; i++;
    }
    // numbers: after a device or its mode, its lower rate; with complete block or an escape rhythm alone, the escape's rate;
    // otherwise the heart rate
    const rh = items.find((x) => x.k === 'rhythm' && !x.off), esc = items.find((x) => x.k === 'esc'), chb = items.some((x) => x.k === 'block' && x.site === 'AVN' && x.type === 'complete' && !x.off);
    for (const x of nums) {
      const dev = items.find((y) => y.k === 'dev' && !y.off);
      if (x.dev && dev && x.v >= 30 && x.v <= 150) { if (!dev.lower) dev.lower = x.v; continue; }   // ("60-130": the lower rate)
      if (esc && (x.prev === esc || !items.some((y) => y.k === 'rhythm' && y.name !== esc.name)) && x.v >= 18 && x.v <= 140) { esc.typed = true; if (esc.j) esc.j = x.v; else esc.v = Math.min(120, x.v); continue; }
      if (chb && !rh && x.v >= 18 && x.v < 60) { items.push({ k: 'esc', j: x.v }); continue; }
      if (rh && ['avnrt', 'avrt', 'antidromic', 'vt', 'tdp', 'vf'].includes(rh.v)) { tk[x.i].ok = false; notes.push(`${x.v}: this rhythm sets its own rate`); continue; }
      if (x.v < 30 || x.v > 300) { tk[x.i].ok = false; continue; }
      for (let j = items.length - 1; j >= 0; j--) if (items[j].k === 'rate') items.splice(j, 1);
      items.push({ k: 'rate', v: Math.min(180, x.v) }); if (x.v > 180) notes.push('180 bpm is the fastest rate here');
    }
    // complete AV block is a reading, and asks where it is; beside an escape rhythm the escape says it: a ventricular one is below the His bundle, a junctional one below the AV node
    const whole = DICT.get('complete av block'); if (esc && see.includes(whole)) {
      for (const x of tk) if (x.see === whole) x.ok = true; see.splice(0, see.length, ...see.filter((x) => x !== whole)); if (!see.some((x) => x.note === whole.note)) notes.splice(0, notes.length, ...notes.filter((x) => x !== whole.note));
      items.push({ k: 'block', site: /entricular/.test(esc.name) ? 'HIS' : 'AVN', type: 'complete', name: 'Complete AV block' });
    }
    fit(items, unknown, notes, now);
    // (a time only means something with an infarct: one typed here, or one already on the heart: the page checks)
    for (const x of tk) if (x.ok === false) unknown.push(text.slice(x.at, x.end));
    return { items, unknown, notes, see, toks: tk };
  }
  function label(it) {
    const off = it.off ? 'Remove ' : '';
    if (it.k === 'rate') return `${it.v} bpm`; if (it.k === 'time') return timeText(it.h);
    if (it.k === 'esc') return it.typed ? `${it.j || it.v} bpm` : it.j ? `escape ${it.j} bpm` : it.v ? `escape ${it.v} bpm` : 'no escape';
    if (it.k === 'dev') return off + [{ single: 'Single chamber pacemaker', dual: 'Dual chamber pacemaker', crtp: 'CRT-P', crtd: 'CRT-D', icd: 'ICD', icdDual: 'Dual chamber ICD' }[it.type] || '', it.mode || '', it.lower || ''].filter(Boolean).join(' ');
    return off + it.name;
  }
  // what is understood, once per name ("AF · 140 bpm · LBBB")
  function summary(items) { return [...new Set(items.filter((x) => !(x.k === 'rate' && x.soft)).filter((x) => !(x.k === 'esc' && x.name && !x.typed)).map(label))]; }

  // ---- suggestions: { label, group, items, text } for what is being typed; text: the whole line with it completed
  function find(frag, worst = 2) {
    const ws = frag.split(' '), out = [];
    for (const e of LIST) {
      let best = 9;
      for (const p of new Set([norm(e.name), ...e.syn.map(norm)])) {
        if (p === frag) { best = 0; break; }
        if (p.startsWith(frag)) best = Math.min(best, 1);
        else { const pw = p.split(' '); if (ws.every((w) => pw.some((x) => x.startsWith(w)))) best = Math.min(best, 2); }
      }
      if (best <= worst) out.push([best, e]);
    }
    const s = out.sort((a, b) => a[0] - b[0] || a[1].n - b[1].n).map((x) => x[1]).slice(0, 8), g = [...new Set(s.map((e) => e.group))];
    return s.sort((a, b) => g.indexOf(a.group) - g.indexOf(b.group));   // (one heading per group, the best match's first)
  }
  const TIMES = [0.25, 1, 4, 12, 48, 720].map((h) => ({ label: timeText(h), group: 'Time since onset', items: [{ k: 'time', h }] }));
  function suggest(text, max = 8) {
    const p = parse(text), tk = p.toks, open = !/[\s,;]$/.test(text) && tk.length;
    const mk = (pre, e, o) => { const base = parse(pre); return { label: e.label || e.name, group: e.group, items: base.items.concat(e.items.map((x) => ({ name: e.name, ...x }))), unknown: base.unknown, text: `${pre}${pre && !/\s$/.test(pre) ? ' ' : ''}${(e.name || e.label).replace(/ \(.*\)/, '')}`, ...o }; };
    const last = tk[tk.length - 1];
    if (open && last.num) return [];
    if (open && last.t !== '|') {
      // a number on its own after an infarct: a time in hours or days
      if (/^\d+$/.test(last.t) && !last.see) {
        const pre = text.slice(0, last.at);
        if (parse(pre).items.some((x) => x.k === 'mi') && +last.t < 30) return [['h', 1], ['days', 24]].map(([u, k]) => ({ label: `${last.t} ${u}`, group: 'Time since onset', items: [{ k: 'time', h: snap(+last.t * k) }] })).map((e) => mk(pre, e));
        // (a 1, 2 or 3 alone: the degrees of AV block)
        if (/^[123]$/.test(last.t) && !pre.trim()) return [[0], [1, 2, 3], [5]][last.t - 1].map((i) => mk(pre, LIST.find((x) => x.name === AVS[i]), { near: true }));
        return [];
      }
      // no single answer: the list to choose from (near: none is ready for Enter)
      if (last.see || (p.see.length && READ.has(last.t) && (tk.length < 2 || tk[tk.length - 2].ok !== true || tk[tk.length - 2].t === '|'))) {
        const e = last.see || p.see[p.see.length - 1]; let a = tk.length - 1; while (a > 0 && tk[a - 1].t !== '|' && (last.see ? tk[a - 1].see === e : tk[a - 1].ok === false)) a--;
        const got = e.near.map((x) => mk(text.slice(0, tk[a].at), x, { near: true })), raw = tk.slice(a).map((x) => text.slice(x.at, x.end)).join(' ').toLowerCase();
        // (still a beginning: "mi" of mid, "pac" of pacemaker)
        const more = raw.length <= 4 ? find(raw, 1).filter((x) => !e.near.includes(x)).map((x) => mk(text.slice(0, tk[a].at), x, { near: true })) : [];
        return got.concat(more).slice(0, max);
      }
      // the longest run of words at the end that begins something
      let s = tk.length - 1; while (s > 0 && tk[s - 1].t !== '|' && tk.length - s < 6) s--;
      for (; s < tk.length; s++) {
        let neg = false; let a = s; if (NEG.has(tk[a].t) && a < tk.length - 1) { neg = true; a++; }
        const part = tk.slice(a), raw = part.map((x) => norm(text.slice(x.at, x.end))).join(' ');
        if (part.every((x) => FILL.has(x.t) || OCC.has(x.t)) && s > 0 && tk[s - 1].ok === false) continue;
        let got = find(raw, FILL.has(tk[a].t) && a < tk.length - 1 ? 1 : 2); if (!got.length && !FILL.has(tk[a].t)) got = find(part.map((x) => x.t).join(' '));
        // (a slip as near to two words: both)
        if (!got.length && last.can.length > 1) got = last.can.slice(0, 4).flatMap((w) => find(part.slice(0, -1).map((x) => x.t).concat(w).join(' '))).filter((x, i, l) => l.indexOf(x) === i);
        // (the beginning of something with a list of its own: "isch", "inferior m")
        if (!got.length && raw.length > 1) { const e = SEE.find((y) => y.near.length && y.words.some((w) => w.startsWith(raw))); if (e) return e.near.slice(0, max).map((x) => mk(text.slice(0, tk[s].at), x, { near: true })); }
        if (got.length) return got.slice(0, max).map((e) => mk(text.slice(0, tk[s].at), neg ? { ...e, name: `Remove ${e.name}`, items: e.items.map((x) => ({ ...x, name: e.name, off: true })) } : e));
      }
      return [];
    }
    // after a finished item: what usually comes next
    const it = p.items[p.items.length - 1]; if (!it || !tk.length || last.t === '|') return [];
    if (it.k === 'mi') return TIMES.map((e) => mk(text, e));
    const rate = p.items.some((x) => x.k === 'rate' && !x.soft), rh = p.items.find((x) => x.k === 'rhythm');
    if (it.k === 'rhythm' && !rate && ['sinus', 'af', 'flutter', 'ectopic', 'at', 'mat'].includes(rh.v)) return ({ sinus: [50, 72, 100, 130], af: [60, 80, 110, 150], flutter: [75, 100, 150], ectopic: [60, 80, 100], at: [120, 150, 180], mat: [80, 110, 130] })[rh.v].map((v) => mk(text, { label: `${v} bpm`, group: 'Rate', items: [{ k: 'rate', v }] }));
    if (it.k === 'dev' && !it.mode && it.type) return (MODES[it.type]).slice(0, max).map((m) => mk(text, { name: m, group: 'Mode', items: [{ k: 'dev', mode: m }] })).map((x) => ({ ...x, items: merge(x.items) }));
    return [];
  }
  // (a device and its mode given apart: one item)
  function merge(items) { const d = items.filter((x) => x.k === 'dev' && !x.off); if (d.length < 2) return items; const m = Object.assign({}, ...d.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined)))); return items.filter((x) => !d.includes(x)).concat(m); }
  // the modes each device can be programmed to (as the programmer's list, src/programmer.js)
  const MODES = { dual: ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'AAI', 'AAIR', 'VVI', 'VVIR', 'DOO', 'AOO', 'VOO'], single: ['VVI', 'VVIR', 'VOO'], crtp: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR', 'DOO', 'VOO'], icd: ['VVI', 'VVIR'], icdDual: ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR'], crtd: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR'] };
  const api = { LIST, MODES, BREATHS, breathing, fit, parse: (t, now) => { const p = parse(t, now); p.items = merge(p.items); return p; }, suggest: (t, m) => suggest(t, m).map((x) => ({ ...x, items: merge(x.items) })), summary, label, timeText };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ECGQuickParse = api;
})(this);
