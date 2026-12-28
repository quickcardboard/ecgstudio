// Answer-key self-test, part 2: check Training answer keys against the per-lead measurements they were read from, by the
// usual clinical criteria (independent of the generator's own rules).
//   node tools/keyaudit_check.js files...      (OUT=file.json also writes the full results)
// Flags: unlisted (a clearly visible ST elevation, ST depression, Q waves or T inversion the key neither asks nor accepts:
// naming it is marked wrong), weakNamed (a lead the key names or highlights that does not clearly show the change),
// droppedVisible (a planned ischaemic finding left unasked with ischaemic changes still on the ECG and no ischaemic finding
// asked in its place).
const fs = require('fs');
const items = process.argv.slice(2).flatMap((f) => { try { const j = JSON.parse(fs.readFileSync(f)); return Array.isArray(j) ? j : j.items; } catch (e) { return []; } });
const PAIRS = [['I', 'aVL'], ['II', 'aVF'], ['III', 'aVF'], ['II', 'III'], ['V1', 'V2'], ['V2', 'V3'], ['V3', 'V4'], ['V4', 'V5'], ['V5', 'V6'], ['I', 'V6'], ['aVL', 'V6']];
const GROUP = { I: 'lateral', aVL: 'lateral', V5: 'lateral', V6: 'lateral', II: 'inferior', III: 'inferior', aVF: 'inferior', V1: 'septal', V2: 'septal', V3: 'anterior', V4: 'anterior', aVR: 'aVR' };
const contig = (ls) => { const s = new Set(ls); return [...new Set(PAIRS.filter(([a, b]) => s.has(a) && s.has(b)).flat())]; };
const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
// clearly visible, by the usual criteria (the checker's own, independent of the generator's)
const vis = {
  ste: (L) => contig(LEADS.filter((n) => n !== 'aVR' && L[n].stJ >= (n === 'V2' || n === 'V3' ? 0.2 : 0.1) && L[n].st40 >= 0.075)),
  std: (L) => contig(LEADS.filter((n) => n !== 'aVR' && L[n].stJ <= -0.1 && L[n].st80 <= -0.075)),
  qwaves: (L) => contig(LEADS.filter((n) => !['aVR', 'V1', 'III'].includes(n) && ((L[n].q.dur >= 40 && L[n].q.amp <= -0.1) || (L[n].qs && L[n].neg >= 0.3 && !['V2'].includes(n))))),
  twi: (L) => contig(LEADS.filter((n) => !['aVR', 'V1', 'III'].includes(n) && L[n].T <= -0.15 && L[n].R >= L[n].S)),
};
// key ids that account for each kind of visible change
const ACC = {
  ste: ['ste', 'pericarditis', 'brugada', 'ead', 'hyperacute', 'avrste', 'evolving', 'stemi'],
  std: ['std', 'reciprocal', 'posteriorMI', 'nsstt', 'lvh', 'lvhStrain', 'hypoK', 'avrste', 'digoxin'],
  qwaves: ['qwaves'],
  twi: ['twi', 'wellens', 'nsstt', 'lvh', 'lvhStrain', 'rvh', 'hypoK', 'qwaves'],
};
// recipe conditions whose secondary ST-T / Q make a kind unreadable for itself
const CTX = {
  ste: ['lbbb', 'wpw', 'peri', 'brugada', 'hyperK', 'hyperK2', 'hypothermia', 'lvh', 'digoxin'],
  std: ['lbbb', 'rbbb', 'wpw', 'lvh', 'rvh', 'rvs', 'hypoK', 'peri'],
  qwaves: ['lbbb', 'wpw', 'rvh', 'lpfb', 'lafb', 'lvh'],
  twi: ['lbbb', 'rbbb', 'wpw', 'lvh', 'rvh', 'rvs', 'brugada', 'hypoK', 'hypothermia'],
};
const WIDE = ['vt', 'pvt', 'torsades', 'vf', 'idioventricular', 'aivr', 'paced'];
// (a wide escape rhythm (complete block below the His): its ST-T is secondary, and the key leaves bundle branch blocks neutral)
const wideEscape = (k) => (k.neutral || []).some((x) => ['lbbb', 'rbbb', 'ivcd'].includes(x));
// a named lead that does not clearly show the change: Q under 40 ms unless at least half the QRS's largest deflection (a q
// before a large S is not an infarct Q to the eye), ST under 1 mm, T inversion under 1 mm
const weak = {
  qwaves: (x) => !(x.qs || (x.q.amp <= -0.1 && (x.q.dur >= 40 || (x.q.dur >= 30 && -x.q.amp >= 0.5 * Math.max(x.R, x.S))))),
  ste: (x) => x.stJ < 0.1, std: (x) => x.stJ > -0.1, twi: (x) => x.T > -0.1,
};
const out = { unlisted: [], weakNamed: [], droppedVisible: [] }; let n = 0, skipped = 0;
for (const it of items) {
  if (!it.L) { skipped++; continue; } n++;
  const L = it.L, ks = it.recipe.abn.map((a) => a.k), k = it.key;
  const acc = new Set([...(k.findings || []).map((f) => f.id), ...(k.findings || []).flatMap((f) => [...(f.alts || []), ...(f.part || [])]), ...(k.optional || []), ...(k.neutral || [])]);
  const tag = `${it.title} [${JSON.stringify(it.recipe)}]`;
  if (WIDE.includes(it.recipe.rhythm) || wideEscape(k)) continue;
  // 1. a clearly visible change the key neither asks nor accepts: naming it is marked wrong
  for (const kind of Object.keys(vis)) {
    if (ks.some((x) => CTX[kind].includes(x))) continue;
    const ls = vis[kind](L); if (ls.length < 2) continue;
    if (!ACC[kind].some((id) => acc.has(id))) out.unlisted.push({ kind, leads: ls, tag, key: k });
  }
  // 2. leads the key names (highlights) that do not clearly show the change; 3. named leads outside the regions accepted
  for (const f of k.findings || []) {
    const hl = ((it.hlBy || {})[f.id] || []).filter((nm) => nm !== 'aVR'); if (!weak[f.id]) continue;
    if (f.id === 'ste' && /Sgarbossa/.test(it.lines.ste || '')) continue;   // (concordant ST depression in V1–V3 is a Sgarbossa criterion)
    const w = hl.filter((nm) => L[nm] && weak[f.id](L[nm]));
    if (w.length) out.weakNamed.push({ kind: f.id, leads: w, outsideAsked: w.filter((nm) => f.regions && !f.regions.includes(GROUP[nm])), named: hl, line: it.lines[f.id], tag, vals: w.map((nm) => `${nm}: q ${L[nm].q.dur} ms ${(L[nm].q.amp * 10).toFixed(1)} mm, R ${(L[nm].R * 10).toFixed(1)}, S ${(L[nm].S * 10).toFixed(1)}, stJ ${(L[nm].stJ * 10).toFixed(1)}, T ${(L[nm].T * 10).toFixed(1)}`) });
  }
  // 4. a planned ischaemia finding dropped ("not asked") with ischaemic changes still visible
  const na = (k.notAsked || []).filter((x) => ['ste', 'qwaves', 'std', 'hyperacute', 'twi', 'wellens'].includes(x.id));
  if (na.length && !(k.findings || []).some((f) => ['ste', 'std', 'qwaves', 'twi', 'hyperacute', 'wellens'].includes(f.id))) { const v = Object.fromEntries(Object.keys(vis).map((kind) => [kind, vis[kind](L)]).filter(([, ls]) => ls.length >= 2)); if (Object.keys(v).length) out.droppedVisible.push({ notAsked: na.map((x) => `${x.id}: ${x.detail}`), visible: v, findings: (k.findings || []).map((f) => f.id), tag }); }
}
console.log(`items checked ${n} (no measurements ${skipped})`);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out));
for (const [name, list] of Object.entries(out)) {
  console.log(`\n== ${name}: ${list.length}`);
  for (const x of list.slice(0, 40)) console.log(' ', JSON.stringify(x).slice(0, 600));
}
