// The text bar's parser (src/quickparse.js): node tools/quickcheck.js
const Q = require('../src/quickparse.js'); let bad = 0;
const T = [
  ['AF 140', 'Atrial fibrillation|140 bpm'], ['AF 140 LBBB RCA occlusion 4h', 'Atrial fibrillation|Left bundle branch block|Proximal RCA occlusion|4 h|140 bpm'],
  ['LBBB, sinus 95', 'Left bundle branch block|Sinus rhythm|95 bpm'], ['old LAD occlusion', '1 month|Proximal LAD occlusion'], ['narrowed LAD', 'Proximal LAD narrowing'], ['narrowed distal circumflex', 'Distal LCx narrowing'],
  ['LAD stenosis', 'Proximal LAD narrowing'], ['mid LAD partial', 'Mid LAD narrowing'], ['distal LAD occlusion 2 days', 'Distal LAD occlusion|2 days'], ['RCA block', 'Proximal RCA occlusion'], ['blocked OM1', 'First obtuse marginal occlusion'], ['mid RCA infarct 12 hours', 'Mid RCA occlusion|12 h'],
  ['inferior MI', '', 'inferior|MI'], ['ST elevation', '', 'ST|elevation'], ['anterior STEMI, LBBB', 'Left bundle branch block', 'anterior|STEMI'], ['LAD and RCA occlusion', 'Proximal LAD occlusion|Proximal RCA occlusion'],
  ['wenkebach', 'Mobitz I (Wenckebach)'], ['Mobitz II 80', 'Mobitz II|80 bpm'], ['2:1 AV block', '2:1 AV block'], ['3rd degree AV block + dual chamber pacemaker', 'Complete (3rd-degree) AV block|Dual chamber pacemaker'], ['CHB 35', 'Complete (3rd-degree) AV block|escape 35 bpm'],
  ['DDDR 70', 'DDDR 70'], ['VVI 50', 'VVI 50'], ['CRT-D DDDR', 'CRT-D DDDR'], ['single chamber VVIR 60', 'Single chamber pacemaker VVIR 60'], ['AAIR-DDDR', 'AAIR-DDDR'],
  ['no LBBB', 'Remove Left bundle branch block'], ['remove WPW', 'Remove WPW (accessory pathway)'], ['no RCA occlusion', 'Remove Proximal RCA occlusion'], ['severe hyperkalemia', 'Severe hyperkalemia'], ['pericaditis', 'Pericarditis'], ['RBBB with LAFB', 'Bifascicular block'],
  ['AIVR 90', 'Accelerated idioventricular rhythm|90 bpm'], ['VT', 'Ventricular tachycardia'], ['1st-degree AV block', '1st-degree AV block'], ['pulmonary embolism', 'Acute right heart strain (PE)'], ['moderate AV block', 'AV node: moderate'],
  ['AF with RVR', 'Rapid atrial fibrillation'], ['LVH', 'Left ventricular hypertrophy'], ['heart failure LBBB CRT-P', 'Heart failure (dilated LV)|Left bundle branch block|CRT-P'], ['foo bar LBBB', 'Left bundle branch block', 'foo|bar'], ['VT 200', 'Ventricular tachycardia', '200'],
  ['AF at 200/min', 'Atrial fibrillation|180 bpm'], ['asystole', 'Asystole'], ['sinus 90, ventricular escape 40', 'Sinus rhythm|Ventricular escape rhythm|40 bpm|90 bpm'], ['flutter 150', 'Atrial flutter|150 bpm'], ['ICD VT', 'ICD|Ventricular tachycardia'], ['DDDR 70 LBBB 90', 'DDDR 70|Left bundle branch block|90 bpm'],
  // the audit of 2026-12-26: what used to be taken for something else, spellings, sentences
  ['atrial tachycardia', '', 'atrial|tachycardia'], ['right ventricular infarct', '', 'right|ventricular|infarct'], ['PVC', '', 'PVC'], ['heart block', '', 'heart|block'], ['HCM', '', 'HCM'], ['incomplete RBBB', '', 'incomplete|RBBB'], ['escape 40', '', 'escape|40'],
  ['LAD 100%', 'Proximal LAD occlusion'], ['90% LAD stenosis', 'Proximal LAD narrowing'], ['DDDR 60-130', 'DDDR 60'], ['70 year old with AF and LBBB', 'Atrial fibrillation|Left bundle branch block'], ['K 7.5', 'Severe hyperkalemia'], ['normal sinus', 'Sinus rhythm'], ['flutter 4:1', 'Atrial flutter|75 bpm'], ['AF->sinus', 'Sinus rhythm'],
  ['atrial fibrilation', 'Atrial fibrillation'], ['ventricular tachycadia', 'Ventricular tachycardia'], ['left bundle brach blok', 'Left bundle branch block'], ['junctional rythm', 'Junctional rhythm'], ['scond diagonal', 'Second diagonal occlusion'], ['hyperkalaemia', 'Hyperkalemia'], ['1° AV block', '1st-degree AV block'], ['high-grade av block', 'High-grade AV block'], ['complete His block', 'Complete His bundle block'], ['give me a patient with prox LAD occlusion', 'Proximal LAD occlusion'],
];
for (const [t, want, unk = ''] of T) { const p = Q.parse(t), got = Q.summary(p.items).join('|'), u = p.unknown.join('|'); if (got !== want || u !== unk) { bad++; console.log('BAD ', t, '→', got, u && `[? ${u}]`, '· wanted', want); } }
const S = [['atrial tach', 'Ectopic atrial rhythm'], ['inferior MI', 'Proximal RCA occlusion'], ['inferior m', 'Proximal RCA occlusion'], ['heart block', '1st-degree AV block'], ['peaked T waves', 'Hyperkalemia'], ['hypekalemia', 'Hyperkalemia'], ['2', 'Mobitz I (Wenckebach)'], ['dist', 'Distal LAD occlusion'], ['rca', 'Proximal RCA occlusion'], ['narrowed l', 'Left main narrowing'], ['lad st', 'Proximal LAD narrowing'], ['circ', 'Proximal LCx occlusion'], ['ddd', 'DDD (dual chamber)'], ['vv', 'VVIR (rate-responsive ventricular)'], ['AF 140, lb', 'Left bundle branch block'], ['atr', 'Atrial fibrillation'], ['RCA occlusion ', '15 min'], ['RCA occlusion 4', '4 h'], ['AF ', '60 bpm'], ['crt-d ', 'DDD'], ['no lb', 'Remove Left bundle branch block'], ['left ant', 'Left anterior fascicular block'], ['pac', 'Dual chamber pacemaker (DDD)'], ['wen', 'Mobitz I (Wenckebach)']];
for (const [t, want] of S) { const g = Q.suggest(t).map((x) => x.label); if (g[0] !== want) { bad++; console.log('BAD suggest', t, '→', g.slice(0, 4).join(' | ')); } }
// one slip of the keys in each word of every name: corrected, or at least never taken for something else
{
  const as = (t) => JSON.stringify(Q.parse(t).items.map(({ at, ...o }) => o)); let n = 0, ok = 0, wrong = 0, seed = 7; const rnd = (m) => (seed = (seed * 1103515245 + 12345) % 2147483648) % m;
  for (const e of Q.LIST) {
    if (/Pacing|Actions/.test(e.group)) continue;
    const name = e.name.replace(/ \(.*\)/, ''), want = as(name), ws = name.split(' ');
    ws.forEach((w, wi) => { if (w.length < 6 || !/^[A-Za-z]+$/.test(w)) return; for (let r = 0; r < 6; r++) { const i = 1 + rnd(w.length - 2), v = [w.slice(0, i) + w.slice(i + 1), w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2), w.slice(0, i) + 'aeio'[rnd(4)] + w.slice(i + 1)][r % 3], t = ws.map((x, k) => (k === wi ? v : x)).join(' '), g = as(t); n++; if (g === want) ok++; else if (g !== '[]' && !Q.parse(t).unknown.length) { wrong++; console.log('BAD typo', t, '→', Q.summary(Q.parse(t).items).join('|')); } } });
  }
  console.log(`${ok}/${n} typos corrected, ${wrong} taken for something else`); if (wrong || ok / n < 0.95) bad++;
}
console.log(`${T.length + S.length - bad}/${T.length + S.length} text bar checks`); process.exitCode = bad ? 1 : 0;
