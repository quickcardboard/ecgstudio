// The desktop's text bar (claude/redesign-1 round 3): turns what is typed ("AF 140, LBBB, inferior MI 4 h, DDDR") into
// settings, and offers suggestions. No page code here: src/app.js (the quick bar) applies the items. Browser
// (window.ECGQuickParse) and Node (tools/quickcheck.js).
// Items: { k: 'rhythm', v } { k: 'rate', v } { k: 'block', site, type } { k: 'level', site, v } { k: 'esc', j, v }
//        { k: 'mi', site, narrow } { k: 'time', h } { k: 'cond', id, v } { k: 'dev', type, mode, lower } { k: 'act', v }
(function (root) {
  'use strict';
  const R = (v) => ({ k: 'rhythm', v }), B = (site, type) => ({ k: 'block', site, type }), C = (id, v = true) => ({ k: 'cond', id, v }), D = (type, mode) => ({ k: 'dev', type, mode }), RT = (v) => ({ k: 'rate', v, soft: true });
  // the coronary arteries by segment: what is on the heart, not what the ECG shows ("RCA occlusion", never "inferior MI";
  // the author, 2026-12-25). [name, node key for src/app.js, other names]; the plain artery is its proximal segment
  const ART = [['Left main', 'LM', 'lm', 'lmca', 'left main coronary artery'],
    ...[['LAD', 'left anterior descending', 'left anterior descending artery'], ['LCx', 'circumflex', 'left circumflex', 'circ', 'cx'], ['RCA', 'right coronary', 'right coronary artery']].flatMap(([a, ...o]) => [['Proximal', 'p'], ['Mid', 'm'], ['Distal', 'd']].map(([w, l]) =>
      [`${w} ${a}`, l + a, ...[a, ...o].flatMap((x) => [`${w} ${x}`, `${l}${x}`, ...(l === 'p' ? [x] : [])])])),
    ['First diagonal', 'D1', 'd1', 'diagonal'], ['Second diagonal', 'D2', 'd2'], ['First septal perforator', 'S1', 's1', 'septal perforator'], ['First obtuse marginal', 'OM1', 'om1', 'om', 'obtuse marginal'], ['Second obtuse marginal', 'OM2', 'om2'],
    ['Acute marginal (RV branch)', 'AM', 'acute marginal', 'rv branch'], ['Posterior descending', 'PDA', 'pda', 'posterior descending artery'], ['Posterolateral branch', 'PLV', 'plv', 'posterolateral']];
  const arteries = (narrow) => ART.map(([n, key, ...o]) => [narrow ? 'Narrowed artery' : 'Occluded artery', `${n} ${narrow ? 'narrowing' : 'occlusion'}`,
    [n, ...o].flatMap((x) => (narrow ? [`${x} narrowing`, `${x} stenosis`, `narrowed ${x}`] : [x, `${x} occlusion`, `${x} block`, `occluded ${x}`, `blocked ${x}`])), [{ k: 'mi', site: key, narrow }]]);
  // [group, name, other words for it (comma separated or a list), items]; the order is the order suggestions come in
  const LIST = [
    ['Rhythm', 'Sinus rhythm', 'sinus, nsr, sr, normal sinus rhythm, normal rhythm', [R('sinus')]],
    ['Rhythm', 'Sinus tachycardia', 'sinus tach, stach, s tach, tachycardia', [R('sinus'), RT(120)]],
    ['Rhythm', 'Sinus bradycardia', 'sinus brady, sbrady, bradycardia, brady', [R('sinus'), RT(45)]],
    ['Rhythm', 'Atrial fibrillation', 'af, afib, a fib, atrial fib', [R('af')]],
    ['Rhythm', 'Rapid atrial fibrillation', 'af with rvr, afib with rvr, af rvr, afib rvr, rapid af, rapid afib, fast af, fast afib', [R('af'), RT(150)]],
    ['Rhythm', 'Atrial flutter', 'flutter, afl, aflutter, a flutter', [R('flutter')]],
    ['Rhythm', 'Ectopic atrial rhythm', 'ear, low atrial rhythm, ectopic atrial', [R('ectopic')]],
    ['Rhythm', 'Multifocal atrial tachycardia', 'mat, multifocal', [R('mat'), RT(125)]],
    ['Rhythm', 'Wandering atrial pacemaker', 'wap, wandering pacemaker', [R('mat'), RT(80)]],
    ['Rhythm', 'AVNRT', 'svt, psvt, supraventricular tachycardia, av nodal reentrant tachycardia, av nodal reentry, nodal reentry', [R('avnrt')]],
    ['Rhythm', 'Orthodromic AVRT', 'avrt, orthodromic', [R('avrt')]],
    ['Rhythm', 'Antidromic AVRT', 'antidromic', [R('antidromic')]],
    ['Rhythm', 'Ventricular tachycardia', 'vt, vtach, v tach, monomorphic vt', [R('vt')]],
    ['Rhythm', 'Torsades de pointes', 'tdp, torsades, torsade, polymorphic vt', [R('tdp')]],
    ['Rhythm', 'Ventricular fibrillation', 'vf, vfib, v fib', [R('vf')]],
    ['Rhythm', 'Junctional rhythm', 'junctional, junctional escape, nodal rhythm, junctional escape rhythm', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 48, v: 32 }]],
    ['Rhythm', 'Accelerated junctional rhythm', 'ajr, accelerated junctional', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 80, v: 32 }]],
    // (the ventricular escape fires only with conduction lost below the AV node: with the His bundle blocked, as in Training)
    ['Rhythm', 'Ventricular escape rhythm', 'idioventricular rhythm, idioventricular, ivr, ventricular escape', [R('sinus'), B('SAN', 'arrest'), B('HIS', 'complete'), { k: 'esc', v: 32 }]],
    ['Rhythm', 'Accelerated idioventricular rhythm', 'aivr, accelerated idioventricular, slow vt', [R('sinus'), B('SAN', 'arrest'), B('HIS', 'complete'), { k: 'esc', v: 80 }]],
    ['Rhythm', 'Asystole', 'flatline, flat line', [R('sinus'), B('SAN', 'arrest'), { k: 'esc', j: 0, v: 0 }]],
    ['Blocks', 'Left bundle branch block', 'lbbb, left bundle block, left bundle, left bbb', [B('LBB', 'complete')]],
    ['Blocks', 'Right bundle branch block', 'rbbb, right bundle block, right bundle, right bbb', [B('RBB', 'complete')]],
    ['Blocks', 'Left anterior fascicular block', 'lafb, lahb, left anterior hemiblock, anterior hemiblock, anterior fascicular block', [B('LAF', 'complete')]],
    ['Blocks', 'Left posterior fascicular block', 'lpfb, lphb, left posterior hemiblock, posterior hemiblock, posterior fascicular block', [B('LPF', 'complete')]],
    ['Blocks', 'Bifascicular block', 'rbbb with lafb, bifascicular', [B('RBB', 'complete'), B('LAF', 'complete')]],
    ['Blocks', '1st-degree AV block', 'first degree av block, 1st degree av block, first degree heart block, 1st degree heart block, first degree block, 1st degree block, first degree, 1st degree, 1avb, avb1, 1 avb', [B('AVN', 'first')]],
    ['Blocks', 'Mobitz I (Wenckebach)', 'wenckebach, wenck, mobitz i, mobitz 1, mobitz type 1, mobitz type i, mobitz1, second degree av block type 1, 2nd degree av block type 1, 2nd degree type 1, 2nd degree av block type i', [B('AVN', 'wenckebach')]],
    ['Blocks', 'Mobitz II', 'mobitz 2, mobitz ii, mobitz type 2, mobitz type ii, mobitz2, second degree av block type 2, 2nd degree av block type 2, 2nd degree type 2, 2nd degree av block type ii', [B('HIS', 'mobitz2')]],
    ['Blocks', '2:1 AV block', '2:1, 2:1 block, 2 to 1 av block, 2 to 1 block', [B('AVN', 'two-to-one')]],
    ['Blocks', 'Complete (3rd-degree) AV block', 'chb, complete heart block, complete av block, third degree av block, 3rd degree av block, third degree heart block, 3rd degree heart block, 3rd degree block, third degree block, 3rd degree, third degree, 3avb, avb3, 3 avb, av dissociation', [B('AVN', 'complete')]],
    ['Blocks', 'SA exit block', 'sinoatrial block, sa block, sinus exit block', [B('SAN', 'sa-exit')]],
    ['Blocks', 'Sinus pauses', 'sinus pause, pause, pauses, sick sinus, sick sinus syndrome', [B('SAN', 'pauses')]],
    ['Blocks', 'Sinus arrest', 'sa arrest', [B('SAN', 'arrest')]],
    ...arteries(false), ...arteries(true),
    ['Conditions', 'Left ventricular hypertrophy', 'lvh, lv hypertrophy', [C('lvh')]],
    ['Conditions', 'Right ventricular hypertrophy', 'rvh, rv hypertrophy', [C('rvh')]],
    ['Conditions', 'Left atrial enlargement', 'lae, p mitrale', [C('lae')]],
    ['Conditions', 'Right atrial enlargement', 'rae, p pulmonale', [C('rae')]],
    ['Conditions', 'Biatrial enlargement', 'bae', [C('lae'), C('rae')]],
    ['Conditions', 'Acute right heart strain (PE)', 'pe, pulmonary embolism, pulmonary embolus, right heart strain, rv strain, right ventricular strain', [C('rvs')]],
    ['Conditions', 'WPW (accessory pathway)', 'wpw, wolff parkinson white, accessory pathway, preexcitation, pre excitation', [C('ap')]],
    ['Conditions', 'Pericarditis', 'acute pericarditis', [C('peri')]],
    ['Conditions', 'Brugada syndrome', 'brugada, brugada type 1, brugada pattern', [C('brugada')]],
    ['Conditions', 'Wellens, type A (biphasic T)', 'wellens, wellens a, wellens type a, wellens syndrome', [C('wellens', 'A')]],
    ['Conditions', 'Wellens, type B (deep T inversion)', 'wellens b, wellens type b', [C('wellens', 'B')]],
    ['Conditions', 'Hyperkalemia', 'hyperk, hyperkalaemia, high potassium, high k, mild hyperkalemia', [C('hyperK', 'mild')]],
    ['Conditions', 'Severe hyperkalemia', 'severe hyperk, severe hyperkalaemia', [C('hyperK', 'severe')]],
    ['Conditions', 'Hypokalemia', 'hypok, hypokalaemia, low potassium, low k', [C('hypoK')]],
    ['Conditions', 'Hypercalcemia', 'hyperca, hypercalcaemia, high calcium', [C('hyperCa')]],
    ['Conditions', 'Hypocalcemia', 'hypoca, hypocalcaemia, low calcium', [C('hypoCa')]],
    ['Conditions', 'Hypothermia', 'cold', [C('hypothermia')]],
    ['Conditions', 'Heart failure (dilated LV)', 'hf, heart failure, chf, cardiomyopathy, dilated cardiomyopathy, dcm', [C('hf')]],
    ['Conditions', 'Dual AV-nodal pathways', 'dual av node, dual av nodal pathways, slow pathway', [C('dual')]],
    ['Conditions', 'Atrial fibrosis', 'fibrosis', [C('fib')]],
    ['Conditions', 'Non-specific ST-T changes', 'nonspecific st t changes, non specific st t changes, nsstt', [C('nsstt')]],
    ['Devices', 'Dual chamber pacemaker (DDD)', 'pacemaker, pacer, ppm, dual chamber, dual chamber pacemaker, dual chamber pacer, pacing, paced', [D('dual')]],
    ['Devices', 'Single chamber pacemaker (VVI)', 'single chamber, single chamber pacemaker, single chamber pacer, rv pacing, ventricular pacing', [D('single')]],
    ['Devices', 'CRT-P', 'crtp, crt p, crt, crt pacemaker, biv, biv pacemaker, biv pacer, biventricular, biventricular pacemaker, biventricular pacing', [D('crtp')]],
    ['Devices', 'CRT-D', 'crtd, crt d, crt defibrillator, biv icd, biventricular icd', [D('crtd')]],
    ['Devices', 'ICD', 'icd, defibrillator, aicd, single chamber icd', [D('icd')]],
    ['Devices', 'Dual chamber ICD', 'dual icd, dual chamber defibrillator', [D('icdDual')]],
    ...[['DDDR', 'rate-responsive dual chamber'], ['DDD', 'dual chamber'], ['VVIR', 'rate-responsive ventricular'], ['VVI', 'ventricular demand'], ['AAIR', 'rate-responsive atrial'], ['AAI', 'atrial demand'], ['AAI-DDD', 'AAI with DDD backup'], ['AAIR-DDDR', 'AAIR with DDDR backup'], ['VDD', 'P-tracking ventricular'], ['DDI', 'dual, no tracking'], ['DDIR', 'dual, no tracking, rate-responsive'], ['VOO', 'fixed-rate ventricular'], ['AOO', 'fixed-rate atrial'], ['DOO', 'fixed-rate dual']]
      .map(([m, n]) => ['Pacing modes', `${m} (${n})`, m.toLowerCase().replace('-', ' '), [D(null, m)]]),
    ['Actions', 'Shock', 'cardiovert, cardioversion, defibrillate, defib', [{ k: 'act', v: 'shock' }]],
    ['Actions', 'Adenosine', 'adeno', [{ k: 'act', v: 'adenosine' }]],
    ['Actions', 'Reset', 'normal, normal ecg, normal heart, clear, clear all, remove all, remove everything', [{ k: 'act', v: 'reset' }]],
  ].map(([group, name, syn, items], n) => ({ n, group, name, syn: Array.isArray(syn) ? syn : syn.split(',').map((x) => x.trim()).filter(Boolean), items }));

  const norm = (t) => t.toLowerCase().replace(/[‑–—-]/g, ' ').replace(/[()’'.]/g, '').replace(/\s+/g, ' ').trim();
  const DICT = new Map(); let LONG = 1;
  for (const e of LIST) for (const p of [e.name.replace(/\(.*\)/, ''), ...e.syn].map(norm)) if (p && !DICT.has(p)) { DICT.set(p, e); LONG = Math.max(LONG, p.split(' ').length); }
  for (const [w, site] of [['av', 'AVN'], ['av node', 'AVN'], ['his', 'HIS'], ['sa node', 'SAN']]) ['mild', 'moderate', 'severe'].forEach((l, i) => { for (const x of [`${l} ${w} block`, `${l} ${w} disease`]) DICT.set(x, { name: `${{ AVN: 'AV node', HIS: 'His–Purkinje', SAN: 'SA node' }[site]}: ${l}`, group: 'Blocks', items: [{ k: 'level', site, v: i + 1 }] }); });
  const WORDS = [...DICT.keys()].filter((p) => !p.includes(' ') && p.length >= 5);
  const FILL = new Set('with and a an the of at in on to plus rate bpm hr heart then add rhythm pattern syndrome patient is upper mode device'.split(' '));
  const OCC = new Set('block occlusion occluded occlude blocked infarct infarction mi stemi omi thrombosis wall'.split(' ')), NAR = new Set('narrowed narrowing narrow stenosis stenosed partial'.split(' '));
  // (ECG readings: refused, and the cause asked for, without naming it)
  const READ = new Set('inferior anterior lateral septal posterior anteroseptal anterolateral inferolateral inferoposterior apical st elevation depression ste std stemi nstemi mi omi infarct infarction ischemia ischaemia'.split(' '));
  const ASK = 'That is what the ECG shows. Type the cause: an artery, such as “distal LAD occlusion”';
  const NEG = new Set('no remove without minus delete stop off'.split(' '));
  const AGE = { hyperacute: 0.25, acute: 1, evolving: 4, recent: 48, old: 720, chronic: 720, prior: 720, previous: 720, healed: 720 };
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
    const out = [], re = /[,;\n+&]|\/\s*min\b|\/|\d+(?:\.\d+)?:\d+|\d+(?:st|nd|rd|th)\b|\d+(?=\s*(?:bpm|min|m|h|hr|hrs|hours?|d|days?|w|wk|weeks?|mo|months?)\b)|\d+avb\b|[a-z0-9é.’']+/gi; let m;
    while ((m = re.exec(text))) { if (/^\/\s*min/i.test(m[0])) continue; const sep = /^[,;\n+&/]$/.test(m[0]), t = sep ? '|' : norm(m[0]); if (t) out.push({ t, at: m.index, end: m.index + m[0].length }); }
    return out;
  }
  // text → { items, unknown: [words], notes, toks (with ok: understood) }
  function parse(text) {
    const tk = tokens(text), items = [], unknown = [], notes = [];
    let neg = false, narrowNext = null, nums = [], segMi = [];
    const say = (i, n, ok) => { for (let k = 0; k < n; k++) tk[i + k].ok = ok; };
    for (let i = 0; i < tk.length;) {
      const t = tk[i].t;
      if (t === '|') { tk[i].ok = true; neg = false; narrowNext = null; segMi = []; i++; continue; }
      let hit = null, n = 0;
      for (let L = Math.min(LONG, tk.length - i); L > 0 && !hit; L--) { const w = tk.slice(i, i + L); if (w.some((x) => x.t === '|')) continue; hit = DICT.get(w.map((x) => x.t).join(' ')); if (hit) n = L; }
      // (what the ECG would show is not typed in: the cause is; READ below)
      if (!hit && !FILL.has(t) && !OCC.has(t) && !NAR.has(t) && !(t in AGE) && !READ.has(t) && !NEG.has(t) && t.length >= 5 && /^[a-z]+$/.test(t)) {   // a slip of the keys
        const max = t.length >= 8 ? 2 : 1; let best = null, bd = max + 1;
        for (const w of WORDS) { const d = near(t, w, max); if (d < bd) { bd = d; best = w; } }
        if (best) { hit = DICT.get(best); n = 1; }
      }
      if (hit) {
        say(i, n, true);
        for (const it of hit.items) {
          const o = { ...it, ...(neg ? { off: true } : {}) };
          if (o.k === 'mi') { if (narrowNext) { o.narrow = true; o.name = hit.name.replace('occlusion', 'narrowing'); narrowNext = null; } segMi.push(o); }
          if (o.k === 'dev') { const p = items.find((x) => x.k === 'dev' && !x.off); if (p && !o.off) { if (o.type) p.type = o.type; if (o.mode) p.mode = o.mode; p.at = i; continue; } o.at = i; }
          o.name = o.name || hit.name; items.push(o);
        }
        i += n; if (neg) neg = false; continue;
      }
      if (/^\d+$/.test(t)) {
        const nx = tk[i + 1] && tk[i + 1].t, u = nx ? UNIT(nx) : 0;
        if (u) { say(i, 2, true); tk[i + 1].num = true; items.push({ k: 'time', h: snap(+t * u) }); i += 2; continue; }
        nums.push({ i, v: +t, dev: items.length && items[items.length - 1].k === 'dev' && items[items.length - 1].at !== undefined }); tk[i].ok = true; i++; continue;
      }
      if (NEG.has(t)) { neg = true; tk[i].ok = true; tk[i].wait = true; i++; continue; }
      if (t in AGE) { items.push({ k: 'time', h: AGE[t] }); tk[i].ok = true; i++; continue; }
      if (NAR.has(t)) { if (segMi.length) { const m = segMi[segMi.length - 1]; m.narrow = true; m.name = m.name.replace('occlusion', 'narrowing'); } else narrowNext = true; tk[i].ok = true; i++; continue; }
      if (READ.has(t) && !(OCC.has(t) && segMi.length)) { tk[i].ok = false; i++; if (!notes.includes(ASK)) notes.push(ASK); continue; }
      if (OCC.has(t) || FILL.has(t)) { tk[i].ok = true; i++; continue; }
      tk[i].ok = false; i++;
    }
    // numbers: after a device or its mode, its lower rate; with complete block or an escape rhythm alone, the escape's rate;
    // otherwise the heart rate
    const rh = items.find((x) => x.k === 'rhythm' && !x.off), esc = items.find((x) => x.k === 'esc'), chb = items.some((x) => x.k === 'block' && x.site === 'AVN' && x.type === 'complete' && !x.off);
    for (const x of nums) {
      const dev = items.find((y) => y.k === 'dev' && !y.off);
      if (x.dev && dev && x.v >= 30 && x.v <= 150) { dev.lower = x.v; continue; }
      if (esc && x.v >= 18 && x.v <= 140) { if (esc.j) esc.j = x.v; else esc.v = Math.min(120, x.v); continue; }
      if (chb && !rh && x.v >= 18 && x.v < 60) { items.push({ k: 'esc', j: x.v }); continue; }
      if (rh && ['avnrt', 'avrt', 'antidromic', 'vt', 'tdp', 'vf'].includes(rh.v)) { tk[x.i].ok = false; notes.push(`${x.v}: this rhythm sets its own rate`); continue; }
      if (x.v < 30 || x.v > 300) { tk[x.i].ok = false; continue; }
      for (let j = items.length - 1; j >= 0; j--) if (items[j].k === 'rate') items.splice(j, 1);
      items.push({ k: 'rate', v: Math.min(180, x.v) }); if (x.v > 180) notes.push('180 bpm is the fastest rate here');
    }
    // (a time only means something with an infarct: one typed here, or one already on the heart: the page checks)
    for (const x of tk) if (x.ok === false) unknown.push(text.slice(x.at, x.end));
    return { items, unknown, notes, toks: tk };
  }
  function label(it) {
    const off = it.off ? 'Remove ' : '';
    if (it.k === 'rate') return `${it.v} bpm`; if (it.k === 'time') return timeText(it.h);
    if (it.k === 'esc') return it.j ? `escape ${it.j} bpm` : it.v ? `escape ${it.v} bpm` : 'no escape';
    if (it.k === 'dev') return off + [{ single: 'Single chamber pacemaker', dual: 'Dual chamber pacemaker', crtp: 'CRT-P', crtd: 'CRT-D', icd: 'ICD', icdDual: 'Dual chamber ICD' }[it.type] || '', it.mode || '', it.lower || ''].filter(Boolean).join(' ');
    return off + it.name;
  }
  // what is understood, once per name ("AF · 140 bpm · LBBB")
  function summary(items) { return [...new Set(items.filter((x) => !(x.k === 'rate' && x.soft)).filter((x) => !(x.k === 'esc' && x.name)).map(label))]; }

  // ---- suggestions: { label, group, items, text } for what is being typed; text: the whole line with it completed
  function find(frag) {
    const ws = frag.split(' '), out = [];
    for (const e of LIST) {
      let best = 9;
      for (const p of new Set([norm(e.name), ...e.syn.map(norm)])) {
        if (p === frag) { best = 0; break; }
        if (p.startsWith(frag)) best = Math.min(best, p === norm(e.name) || !p.includes(' ') ? 1 : 1.5);
        else { const pw = p.split(' '); if (ws.every((w) => pw.some((x) => x.startsWith(w)))) best = Math.min(best, 2); }
      }
      if (best < 9) out.push([best, e]);
    }
    const s = out.sort((a, b) => a[0] - b[0] || a[1].n - b[1].n).map((x) => x[1]).slice(0, 8), g = [...new Set(s.map((e) => e.group))];
    return s.sort((a, b) => g.indexOf(a.group) - g.indexOf(b.group));   // (one heading per group, the best match's first)
  }
  const TIMES = [0.25, 1, 4, 12, 48, 720].map((h) => ({ label: timeText(h), group: 'Time since onset', items: [{ k: 'time', h }] }));
  function suggest(text, max = 8) {
    const p = parse(text), tk = p.toks, open = !/[\s,;]$/.test(text) && tk.length;
    const mk = (pre, e) => { const base = parse(pre); return { label: e.label || e.name, group: e.group, items: base.items.concat(e.items.map((x) => ({ name: e.name, ...x }))), unknown: base.unknown, text: `${pre}${pre && !/\s$/.test(pre) ? ' ' : ''}${(e.name || e.label).replace(/ \(.*\)/, '')}` }; };
    const last = tk[tk.length - 1];
    if (open && last.num) return [];
    if (open && last.t !== '|') {
      // a number on its own after an infarct: a time in hours or days
      if (/^\d+$/.test(last.t)) {
        const pre = text.slice(0, last.at);
        if (parse(pre).items.some((x) => x.k === 'mi') && +last.t < 30) return [['h', 1], ['days', 24]].map(([u, k]) => ({ label: `${last.t} ${u}`, group: 'Time since onset', items: [{ k: 'time', h: snap(+last.t * k) }] })).map((e) => mk(pre, e));
        return [];
      }
      // the longest run of words at the end that begins something
      let s = tk.length - 1; while (s > 0 && tk[s - 1].t !== '|' && tk.length - s < 6) s--;
      for (; s < tk.length; s++) {
        let neg = false; let a = s; if (NEG.has(tk[a].t) && a < tk.length - 1) { neg = true; a++; }
        if (FILL.has(tk[a].t) && a < tk.length - 1) continue;
        const got = find(tk.slice(a).map((x) => x.t).join(' '));
        if (got.length) return got.slice(0, max).map((e) => mk(text.slice(0, tk[s].at), neg ? { ...e, name: `Remove ${e.name}`, items: e.items.map((x) => ({ ...x, name: e.name, off: true })) } : e));
      }
      return [];
    }
    // after a finished item: what usually comes next
    const it = p.items[p.items.length - 1]; if (!it || !tk.length || last.t === '|') return [];
    if (it.k === 'mi') return TIMES.map((e) => mk(text, e));
    const rate = p.items.some((x) => x.k === 'rate' && !x.soft), rh = p.items.find((x) => x.k === 'rhythm');
    if (it.k === 'rhythm' && !rate && ['sinus', 'af', 'flutter', 'ectopic', 'mat'].includes(rh.v)) return ({ sinus: [50, 72, 100, 130], af: [60, 80, 110, 150], flutter: [75, 100, 150], ectopic: [60, 80, 100], mat: [80, 110, 130] })[rh.v].map((v) => mk(text, { label: `${v} bpm`, group: 'Rate', items: [{ k: 'rate', v }] }));
    if (it.k === 'dev' && !it.mode && it.type) return (MODES[it.type]).slice(0, max).map((m) => mk(text, { name: m, group: 'Mode', items: [{ k: 'dev', mode: m }] })).map((x) => ({ ...x, items: merge(x.items) }));
    return [];
  }
  // (a device and its mode given apart: one item)
  function merge(items) { const d = items.filter((x) => x.k === 'dev' && !x.off); if (d.length < 2) return items; const m = Object.assign({}, ...d.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== null && v !== undefined)))); return items.filter((x) => !d.includes(x)).concat(m); }
  // the modes each device can be programmed to (as the programmer's list, src/programmer.js)
  const MODES = { dual: ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'AAI', 'AAIR', 'VVI', 'VVIR', 'DOO', 'AOO', 'VOO'], single: ['VVI', 'VVIR', 'VOO'], crtp: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR', 'DOO', 'VOO'], icd: ['VVI', 'VVIR'], icdDual: ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR'], crtd: ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR'] };
  const api = { LIST, MODES, parse: (t) => { const p = parse(t); p.items = merge(p.items); return p; }, suggest: (t, m) => suggest(t, m).map((x) => ({ ...x, items: merge(x.items) })), summary, label, timeText };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.ECGQuickParse = api;
})(this);
