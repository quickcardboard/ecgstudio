// Blind 12-lead ECG reader and scenario scorer: "would a cardiologist's reading match the pathology?"
//
// The reader sees only the 12 recorded leads (1 kHz) and reads them with published criteria;
// the scorer runs each condition on an engine, reads the ECG and compares the reading with the
// simulated pathology (required / allowed / unexpected findings).
//   node tools/reader.js [engine.js path] ['{params}'] [scenario,...]
// Criteria: ACC/AHA/HRS 2009 intraventricular conduction (LAFB, LPFB, LBBB, RBBB, IVCD); Sokolow-Lyon
// LVH (only: no Cornell or aVL criterion); LPFB and RVH not called with an old lateral MI; RVH (RAD with R/S V1 > 1 or R V1 ≥ 0.7 mV); Fourth Universal Definition of
// MI (STEMI: J point ≥ 0.1 mV, V2–V3 ≥ 0.2 mV, two contiguous leads; pathological Q: V2–V3 ≥ 20 ms
// or QS, I/II/aVL/aVF/V4–V6 ≥ 30 ms and ≥ 0.1 mV deep or QS, two contiguous leads; III, aVR and V1
// are not used for Q); QTc (Bazett) > 460 ms long; PR > 200 ms first-degree AV block.
const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'], K = (n) => LEADS.indexOf(n);

// ---------------------------------------------------------------- reader
// rec: array of 12-lead samples (mV, 1 ms); hint: approximate QRS onset index of the beat to read; rr: RR (ms)
// opts.minOff: the earliest QRS end (sample index) when the true end of ventricular activation is known (the
// simulation's own timing): a slow terminal deflection running into an elevated ST segment (RBBB with ST
// elevation) is quiet enough to read as the end of the QRS
// opts.maxOff: the latest QRS end, from the same timing (a little after the end of ventricular activation)
function read(rec, hint, rr, opts = {}) {
  const NL = 12, at = (t, k) => rec[Math.max(0, Math.min(rec.length - 1, t))][k];
  // baseline: the flattest 40 ms before the P wave (TP segment)
  let base = null, bestVar = Infinity;
  // (at fast rates the search starts after the previous T wave: RR − 330 ms before the QRS)
  for (let t0 = hint - Math.round(Math.min(480, Math.max(200, (rr || 833) - 330))); t0 <= hint - 160; t0 += 10) {
    let v = 0; const m = new Array(NL).fill(0);
    for (let t = t0; t < t0 + 40; t++) for (let k = 0; k < NL; k++) m[k] += at(t, k) / 40;
    for (let t = t0; t < t0 + 40; t++) for (let k = 0; k < NL; k++) v += (at(t, k) - m[k]) ** 2;
    if (v < bestVar) { bestVar = v; base = m; }
  }
  // (opts.baseGap: the previous T wave is known to end this many ms before the QRS (Training's fast irregular rhythms, without
  // P waves): the flattest 40 ms after it, up to 20 ms before the QRS)
  if (opts.baseGap >= 70) {
    bestVar = Infinity;
    for (let t0 = hint - Math.min(480, Math.round(opts.baseGap)); t0 <= hint - 60; t0 += 5) {
      let v = 0; const m = new Array(NL).fill(0);
      for (let t = t0; t < t0 + 40; t++) for (let k = 0; k < NL; k++) m[k] += at(t, k) / 40;
      for (let t = t0; t < t0 + 40; t++) for (let k = 0; k < NL; k++) v += (at(t, k) - m[k]) ** 2;
      if (v < bestVar) { bestVar = v; base = m; }
    }
  }
  const x = (t, k) => at(t, k) - base[k];
  const sv = (t) => { let s = 0; for (let k = 0; k < NL; k++) s += Math.abs(at(t + 1, k) - at(t, k)); return s; };   // spatial velocity
  let vmax = 0, tmaxV = hint; for (let t = hint - 40; t < hint + 160; t++) { const v = sv(t); if (v > vmax) { vmax = v; tmaxV = t; } }
  const quiet = (t, n, f) => { for (let i = 0; i < n; i++) if (sv(t + i) >= f * vmax) return false; return true; };
  let on = hint - 40; while (on < tmaxV && quiet(on, 3, 0.05)) on++;
  // (a search that starts inside a long P wave reaching the QRS stops at once: then the onset is the
  // last quiet stretch before the steepest point)
  if (on === hint - 40) { on = tmaxV; while (on > hint - 120 && !quiet(on - 3, 3, 0.05)) on--; }
  // QRS end: the first point after the main activity where the signal stays quiet for 8 ms
  let off = tmaxV; while (off < on + 220 && !quiet(off, 8, 0.05)) off++;
  // (a slow late activation can pause briefly: the QRS goes on if activity at QRS speed resumes within 25 ms)
  for (let k = 0; k < 3; k++) { let u = off + 8; while (u < off + 33 && sv(u) < 0.2 * vmax) u++; if (u >= off + 33 || u >= on + 220) break; off = u; while (off < on + 220 && !quiet(off, 8, 0.05)) off++; }
  if (opts.minOff > off) off = Math.min(on + 220, Math.round(opts.minOff));
  // (opts.maxOff: the latest QRS end, from the same timing: at fast rates a discordant ST-T (LBBB at 130/min) leaves the
  // QRS end no quiet stretch, and the search ran on to on + 220 ms)
  if (opts.maxOff && off > opts.maxOff) off = Math.max(on + 40, Math.round(opts.maxOff));
  // P wave: spatial magnitude above 0.02 mV before the QRS
  const mag = (t) => { let s = 0; for (let k = 0; k < NL; k++) s += x(t, k) ** 2; return Math.sqrt(s); };
  // (threshold relative to the P wave's own size: 25% of its peak, at least 0.01 mV)
  // P wave: the deflection around the last clear atrial peak before the QRS (a local maximum of at least
  // 30% of the largest one: the end of the previous T wave can be larger at fast rates or with a short
  // PR), extended while above 8% of that peak (at least 0.006 mV)
  // (from at most RR − 330 ms before the QRS: at fast rates the previous T wave is closer than 360 ms)
  let pmx = 0, ppk = null;
  { const w0 = on - Math.round(Math.min(360, Math.max(150, (rr || 833) - 330))), w1 = on - 15, pk = []; let gmx = 0;
    for (let t = w0; t < w1; t++) { const v = mag(t); gmx = Math.max(gmx, v); let isMax = true; for (let u = t - 20; u <= Math.min(t + 20, w1 - 1); u++) if (u !== t && mag(u) > v) { isMax = false; break; } if (isMax) pk.push(t); }   // (clipped at the window end: a P running into a delta wave peaks there)
    for (const t of pk) if (mag(t) >= Math.max(0.02, 0.3 * gmx)) { ppk = t; pmx = mag(t); }
    if (ppk === null) for (let t = w0; t < w1; t++) { const v = mag(t); if (v > pmx) { pmx = v; ppk = t; } } }
  const pth = Math.max(0.006, 0.08 * pmx);
  let pOn = null, pOff = null;
  if (ppk !== null && pmx > 0.02) { pOn = ppk; while (pOn > on - 400 && mag(pOn - 1) > pth) pOn--; pOff = ppk; while (pOff < on - 5 && mag(pOff + 1) > pth) pOff++; }
  const pr = pOn !== null ? on - pOn : null, pdur = pOn !== null ? pOff - pOn : null;
  // P amplitude per lead (largest excursion between P onset and end), V1 terminal negativity (mm·s, PTF),
  // PR-segment level (10–20 ms before the QRS, against the TP baseline)
  const pAmp = {}, prSeg = {}, prDeep = {}; let ptfV1 = 0;
  for (const n of LEADS) {
    const k = K(n); let a = 0; if (pOn !== null) for (let t = pOn; t <= pOff; t++) if (Math.abs(x(t, k)) > Math.abs(a)) a = x(t, k);
    pAmp[n] = +a.toFixed(3); let sg = 0; for (let t = on - 20; t < on - 10; t++) sg += x(t, k) / 10; prSeg[n] = +sg.toFixed(3);
    // (the deepest PR-segment level: the 10-ms mean furthest from baseline from 90 ms after the P onset (past a normal P) to 10 ms
    // before the QRS, downward in II, upward in aVR: with a long PR the atria have repolarised before the fixed window. Anchored
    // on the P onset: in pericarditis the depressed PR segment can be the last atrial peak the P finder takes)
    if (pOn !== null && (n === 'II' || n === 'aVR')) { let best = 0; for (let t0 = pOn + 90; t0 + 10 <= on - 10; t0++) { let m2 = 0; for (let t = t0; t < t0 + 10; t++) m2 += x(t, k) / 10; if (n === 'II' ? m2 < best : m2 > best) best = m2; } prDeep[n] = +best.toFixed(3); }
  }
  if (pOn !== null) { const k = K('V1'); for (let t = pOn; t <= pOff; t++) if (x(t, k) < 0) ptfV1 += -x(t, k) * 10 * 0.001; }   // mm × s
  // P mitrale notch: two humps in II (5 ms smoothing) with a dip of ≥ 0.02 mV between them; the gap in ms
  let pNotch = 0;
  if (pOn !== null) {
    const k = K('II'), sm = []; for (let t = pOn; t <= pOff; t++) { let a = 0; for (let u = -2; u <= 2; u++) a += x(t + u, k) / 5; sm.push(a); }
    const pk = []; for (let i = 3; i < sm.length - 3; i++) if (sm[i] > 0.03 && sm[i] >= sm[i - 3] && sm[i] > sm[i + 3] && sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1]) pk.push(i);
    for (let a = 0; a < pk.length; a++) for (let b = a + 1; b < pk.length; b++) { let lo = Infinity; for (let i = pk[a]; i <= pk[b]; i++) lo = Math.min(lo, sm[i]); if (Math.min(sm[pk[a]], sm[pk[b]]) - lo >= 0.02) pNotch = Math.max(pNotch, pk[b] - pk[a]); }
  }
  // T wave end: after the T peak, where the magnitude falls under 10% of the peak
  let tpk = off + 60, tmx = 0; for (let t = off + 40; t < off + 420; t++) if (mag(t) > tmx) { tmx = mag(t); tpk = t; }
  let tend = tpk; while (tend < tpk + 250 && mag(tend) > 0.1 * tmx) tend++;
  const qt = tend - on, qtc = qt / Math.sqrt((rr || 833) / 1000);
  const L = leads(x, on, off, tend);
  const qrs = off - on, axis = Math.round(Math.atan2((2 / Math.sqrt(3)) * L.aVF.net, L.I.net) * 180 / Math.PI);
  // delta wave: slow initial QRS (largest-R lead: time from QRS onset to half its R peak)
  const big = LEADS.reduce((b, n) => (L[n].R > L[b].R ? n : b), 'I'), kb = K(big); let up = 0; while (up < 120 && x(on + up, kb) < 0.5 * L[big].R) up++;
  const m = { on, qrs, pr, pdur, qt, qtc: Math.round(qtc), axis, rate: Math.round(60000 / (rr || 833)), pAmp, prSeg, prDeep, ptfV1: +ptfV1.toFixed(3), pNotch, upstroke: up, upLead: big };
  const out = { m, L, interpret };
  // (the beat itself, opts.wave = [from (ms, may be fractional), length], baseline-corrected: for the search tools)
  if (opts.wave) { const [t0, n] = opts.wave, a = Math.floor(t0), fr = t0 - a; out.wave = Array.from({ length: n }, (_, t) => LEADS.map((_n, k) => (1 - fr) * x(a + t, k) + fr * x(a + t + 1, k))); out.t0 = t0; out.tend = tend; }
  return out;
  function interpret() { return diagnose(m, L); }
}

// the leads' measurements from the baseline-corrected signal x(t, lead): QRS from on to off, T wave up to tend
function leads(x, on, off, tend) {
  // per-lead QRS measurements
  const L = {};
  for (const n of LEADS) {
    const k = K(n), s = []; for (let t = on; t <= off; t++) s.push(x(t, k));
    // Q wave against the level at QRS onset (the PR segment, as in the Minnesota code), not the TP baseline: a depressed
    // PR segment (pericarditis, atrial repolarisation) would otherwise lengthen every q in the leads facing it
    const thr = 0.025, s0 = s[0]; let i0 = 0; while (i0 < s.length && Math.abs(s[i0] - s0) < thr) i0++;
    let qDur = 0, qAmp = 0;
    if (i0 < s.length && s[i0] < s0) { let i = i0; while (i < s.length && s[i] < s0) { qAmp = Math.min(qAmp, s[i] - s0); i++; } qDur = i; }
    const maxP = Math.max(0, ...s), minN = Math.min(0, ...s), rpt = s.indexOf(Math.max(...s));
    // R and S: the largest positive peak and the most negative point after it; R′: a second positive peak after an S
    let S = 0; for (let i = rpt; i < s.length; i++) S = Math.min(S, s[i]);
    const peaks = []; for (let i = 1; i < s.length - 1; i++) if (s[i] > 0.08 && s[i] >= s[i - 1] && s[i] > s[i + 1]) peaks.push(i);
    let rPrime = 0, rFirst = maxP;
    if (peaks.length >= 2) {
      const a = peaks[0], b = peaks[peaks.length - 1]; let dip = Infinity; for (let i = a; i <= b; i++) dip = Math.min(dip, s[i]);
      if (dip < Math.min(s[a], s[b]) - 0.08) { rFirst = s[a]; rPrime = s[b]; }
    }
    const qs = maxP < 0.1 && minN <= -0.3;   // QS (a tiny r is allowed)
    // slurred/notched broad R: positive for ≥ 60% of the QRS and R peak late
    const posShare = s.filter((v) => v > 0.05).length / s.length;
    const sWide = (() => { let n2 = 0; for (let i = rpt; i < s.length; i++) if (s[i] < -0.05) n2++; return n2; })();
    L[n] = { q: { dur: qDur, amp: +qAmp.toFixed(2) }, R: +maxP.toFixed(2), S: +(-S).toFixed(2), neg: +(-minN).toFixed(2), net: +(maxP + minN).toFixed(2), rpt, qs, rFirst: +rFirst.toFixed(2), rPrime: +rPrime.toFixed(2), posShare: +posShare.toFixed(2), sWide,
      stJ: +x(off, k).toFixed(2), st40: +x(off + 40, k).toFixed(2), st80: +x(off + 80, k).toFixed(2), tTerm: +x(tend - 40, k).toFixed(2), T: +(() => { let b2 = 0; for (let t = off + 40; t < tend; t++) if (Math.abs(x(t, k)) > Math.abs(b2)) b2 = x(t, k); return b2; })().toFixed(2) };
  }
  return L;
}

// ---------------------------------------------------------------- criteria
// high lateral (I, aVL) marks an LAD occlusion before D1 or a circumflex/diagonal territory; low lateral (V5, V6)
// extends an anterior STEMI ('anterolateral') or belongs to the circumflex
const GROUPS = { septal: ['V1', 'V2'], anterior: ['V3', 'V4'], lowLateral: ['V5', 'V6'], highLateral: ['I', 'aVL'], inferior: ['II', 'III', 'aVF'] };
const NEXT = { II: ['III', 'aVF'], III: ['II', 'aVF'], aVF: ['II', 'III'], I: ['aVL'], aVL: ['I'], V1: ['V2'], V2: ['V1', 'V3'], V3: ['V2', 'V4'], V4: ['V3', 'V5'], V5: ['V4', 'V6'], V6: ['V5'] };
const contiguous = (set) => set.filter((n) => (NEXT[n] || []).some((m) => set.includes(m)));
const territories = (leads) => Object.entries(GROUPS).filter(([, g]) => g.some((n) => leads.includes(n))).map(([t]) => t);
function diagnose(m, L) {
  const dx = [], f = {};
  // pre-excitation (WPW pattern): PR < 120 ms, QRS ≥ 110 ms, slurred initial QRS (delta wave). The
  // abnormal activation makes axis, bundle-branch, hypertrophy and infarct criteria invalid: not read.
  const wpw = m.pr !== null && m.pr < 120 && m.qrs >= 110 && m.upstroke >= 50;
  // atrial enlargement: P ≥ 0.25 mV in II (right, P pulmonale)
  // (left: P mitrale — broad, ≥ 120 ms, and notched in II with humps ≥ 40 ms apart)
  const rae = m.pAmp && m.pAmp.II >= 0.25, lae = m.pdur !== null && m.pdur >= 120 && m.pNotch >= 40;
  if (rae && lae) dx.push('biatrial enlargement'); else if (rae) dx.push('RAE'); else if (lae) dx.push('LAE');
  if (wpw) { dx.push('WPW pattern'); f.axis = 'n/a'; return { dx, f }; }
  // axis
  // axis: normal −30..90, LAD −30..−90, RAD 90..180, extreme ('northwest') −90..−180
  f.axis = m.axis < -90 ? 'extreme' : m.axis < -30 ? 'LAD' : m.axis > 90 ? 'RAD' : 'normal';
  // conduction
  // LBBB as read clinically: wide QRS, QS/rS in V1 and a dominant, q-free R in V6 or lead I with a late
  // R peak (ACC/AHA 2009 lateral-R criterion relaxed: aVL/V5 may be transitional; axis not used).
  const latR = (n) => L[n].posShare >= 0.6 && L[n].q.dur === 0;
  const lbbb = m.qrs >= 120 && (latR('V6') || latR('I')) && Math.max(L.V6.rpt, L.I.rpt) > 60 && (L.V1.qs || L.V1.R < L.V1.neg);
  const rbbb = m.qrs >= 120 && ((L.V1.rPrime > 0 && L.V1.rPrime > L.V1.rFirst) || (L.V2.rPrime > 0 && L.V2.rPrime > L.V2.rFirst) || (L.V1.R > L.V1.S && L.V1.rpt > 50)) && (L.I.sWide >= 40 || L.V6.sWide >= 40 || L.I.S > L.I.R || L.V6.S > L.V6.R);
  if (lbbb) dx.push('LBBB'); else if (rbbb) dx.push('RBBB'); else if (m.qrs >= 110) dx.push('IVCD');
  const narrow = m.qrs < 120;
  if (narrow && m.axis <= -45 && m.axis >= -90 && L.aVL.q.dur > 0 && L.aVL.R > L.aVL.S && ['II', 'III', 'aVF'].every((n) => L[n].S > L[n].R) && L.aVL.rpt >= 45) dx.push('LAFB');
  else if (narrow && m.axis <= -45 && m.axis >= -90) f.lafbIncomplete = true;
  // an old lateral infarct (Q in two contiguous lateral leads) explains a right axis and a tall R in V1 (posterolateral):
  // LPFB and RVH are not called alongside it, as a clinician would exclude them
  const qLat = (n) => (L[n].q.dur >= 30 && L[n].q.amp <= -0.1) || L[n].qs;
  const latMI = (qLat('I') && qLat('aVL')) || (qLat('V5') && qLat('V6'));
  // RVH: right or extreme (northwest, severe RVH) axis with a dominant or tall R in V1
  const rvh = !latMI && (m.axis > 90 || m.axis < -90) && (L.V1.R > L.V1.S || L.V1.R >= 0.7);
  if (narrow && m.axis > 90 && m.axis <= 180 && L.I.S > L.I.R && L.aVL.S > L.aVL.R && L.III.q.dur > 0 && L.III.R > L.III.S && L.aVF.R > L.aVF.S && !rvh && !latMI) dx.push('LPFB');
  // hypertrophy
  const sok = L.V1.S + Math.max(L.V5.R, L.V6.R), corn = L.aVL.R + L.V3.S;
  // LVH: Sokolow-Lyon only (S V1 + R V5/V6 ≥ 3.5 mV; the author's choice: the aVL and Cornell criteria fire on a left-swung
  // axis after an inferior infarct or with LAFB); not read in bundle-branch block
  if (!lbbb && !rbbb && sok >= 3.5) dx.push('LVH');
  if (rvh) dx.push('RVH');
  // poor R-wave progression (R in V3 <= 0.3 mV, narrow QRS); read as possible old anterior MI when not otherwise explained
  f.rV3 = +L.V3.R.toFixed(2);
  if (narrow && L.V3.R <= 0.3) dx.push('poor R progression');
  f.sokolow = +sok.toFixed(2); f.cornell = +corn.toFixed(2);
  // intervals
  if (m.pr !== null && m.pr > 200) dx.push('1st-degree AVB');
  if (m.qtc > 460 && m.qrs < 120) dx.push('long QT');   // (QTc is not judged in a wide QRS)
  // ischaemia (not read in LBBB, whose secondary ST/Q changes mask them)
  if (!lbbb) {
    const ste = contiguous(LEADS.filter((n) => n !== 'aVR' && L[n].stJ >= (n === 'V2' || n === 'V3' ? 0.2 : 0.1)));
    const std = contiguous(LEADS.filter((n) => n !== 'aVR' && L[n].stJ <= -0.05));
    const qLead = (n) => (n === 'V2' || n === 'V3' ? L[n].q.dur >= 20 || L[n].qs : ['I', 'II', 'aVL', 'aVF', 'V4', 'V5', 'V6'].includes(n) && ((L[n].q.dur >= 30 && L[n].q.amp <= -0.1) || L[n].qs));
    const Q = contiguous(LEADS.filter(qLead));
    const twi = contiguous(LEADS.filter((n) => !['aVR', 'III', 'V1'].includes(n) && L[n].T <= -0.1));
    f.ste = ste; f.std = std; f.Q = Q; f.twi = twi; f.steT = territories(ste); f.qT = territories(Q);
    // posterior STEMI equivalent (4th UDMI; ESC 2023 ACS): ST depression ≥ 0.05 mV in two of V1–V3, the
    // deepest ST depression of the 12 leads in V1–V4 and at least 0.1 mV (mirror image of posterior ST
    // elevation; with inferior or lateral elevation it marks posterior extension)
    const antDep = Math.min(...['V1', 'V2', 'V3', 'V4'].map((n) => L[n].stJ)), allDep = Math.min(...LEADS.filter((n) => n !== 'aVR').map((n) => L[n].stJ));
    if (['V1', 'V2', 'V3'].filter((n) => L[n].stJ <= -0.05).length >= 2 && antDep <= -0.1 && antDep <= allDep + 1e-9) f.steT.push('posterior');
    // acute pericarditis: ST elevation in ≥ 4 leads over ≥ 2 territories, ST depression in aVR, no
    // reciprocal depression outside aVR and V1, PR depression (II ≤ −0.08 mV or aVR ≥ +0.08 mV)
    const recip = std.filter((n) => n !== 'V1');
    const peri = ste.length >= 4 && f.steT.filter((t) => t !== 'posterior').length >= 2 && L.aVR.stJ <= -0.05 && !recip.length && m.prSeg && (m.prSeg.II <= -0.08 || m.prSeg.aVR >= 0.08 || (m.prDeep && (m.prDeep.II <= -0.08 || m.prDeep.aVR >= 0.08)));
    // Brugada type 1: coved J elevation ≥ 0.2 mV in V1 or V2, the ST descending into a negative T
    const brug = ['V1', 'V2'].filter((n) => L[n].stJ >= 0.2 && L[n].stJ > L[n].st40 && L[n].st40 > L[n].st80 && L[n].tTerm < -0.03);
    if (peri) dx.push('pericarditis');
    else if (brug.length) dx.push('Brugada type 1');
    else if (f.steT.length) dx.push('STEMI ' + f.steT.join('+'));
    if (Q.length) dx.push('old MI ' + f.qT.join('+'));
    if (twi.length) dx.push('T inversion');
  }
  return { dx, f };
}

// ---------------------------------------------------------------- scenarios
// expect: required diagnoses (all), forbidden (none of), and for ischaemia required / allowed territories
const NOT_ISCH = ['STEMI', 'old MI'];
const SCEN = {
  normal: { expect: { none: ['LAFB', 'LPFB', 'LBBB', 'RBBB', 'IVCD', 'LVH', 'RVH', '1st-degree AVB', 'long QT', 'STEMI', 'old MI', 'T inversion', 'poor R progression', 'WPW', 'RAE', 'LAE', 'biatrial', 'pericarditis', 'Brugada'], axis: 'normal' } },
  WPW: { set: (S) => S.setAccessoryPathway('left-lateral'), expect: { all: ['WPW pattern'], none: ['LBBB', 'RBBB', ...NOT_ISCH] } },
  pericarditis: { set: (S) => S.setPericarditis(true), expect: { all: ['pericarditis'], none: ['STEMI', 'old MI', 'LBBB', 'RBBB'] } },
  Brugada: { set: (S) => S.setBrugada(true), expect: { all: ['Brugada type 1'], none: ['STEMI', 'old MI', 'RBBB', 'LBBB'] } },
  RAE: { set: (S) => S.setAtrialEnlargement({ ra: true }), expect: { all: ['RAE'], none: ['LAE', 'biatrial', 'IVCD', ...NOT_ISCH] } },
  LAE: { set: (S) => S.setAtrialEnlargement({ la: true }), expect: { all: ['LAE'], none: ['RAE', 'biatrial', 'IVCD', ...NOT_ISCH] } },
  BAE: { set: (S) => S.setAtrialEnlargement({ ra: true, la: true }), expect: { all: ['biatrial enlargement'], none: ['IVCD', ...NOT_ISCH] } },
  avb1: { set: (S) => S.setBlock('AVN', 'first'), expect: { all: ['1st-degree AVB'], none: ['LBBB', 'RBBB', 'STEMI', 'poor R progression'] } },
  LAFB: { set: (S) => S.setBlock('LAF', 'complete'), expect: { all: ['LAFB'], none: ['LBBB', 'RBBB', 'IVCD', 'LPFB', ...NOT_ISCH] } },
  LPFB: { set: (S) => S.setBlock('LPF', 'complete'), expect: { all: ['LPFB'], none: ['LBBB', 'RBBB', 'IVCD', 'LAFB', 'RVH', 'poor R progression', ...NOT_ISCH] } },
  LBBB: { set: (S) => S.setBlock('LBB', 'complete'), expect: { all: ['LBBB'], none: ['RBBB'] } },
  RBBB: { set: (S) => S.setBlock('RBB', 'complete'), expect: { all: ['RBBB'], none: ['LBBB', 'LAFB', 'LPFB', ...NOT_ISCH] } },
  LVH: { hyp: { lvh: true }, expect: { all: ['LVH'], none: ['LBBB', 'RBBB', 'RVH', 'old MI'] } },
  RVH: { hyp: { rvh: true }, expect: { all: ['RVH'], none: ['LBBB', 'LVH', 'old MI'] } },
};
// infarcts: territory required / allowed (anything else is unexpected); reciprocal ST depression is not scored
// diagnoses that are a real consequence of the occlusion (anything else besides the infarct is unexpected)
const MI_OK = { all: ['T inversion', 'long QT'], LAD: ['LAFB', 'RBBB'], RCA: ['1st-degree AVB'] };
const MI = {
  pLAD: { f: (b) => b.LAD[0], ste: { req: ['anterior'], ok: ['septal', 'lowLateral', 'highLateral'] }, q: { req: ['anterior'], ok: ['septal', 'lowLateral', 'highLateral'] } },
  mLAD: { f: (b) => b.LAD[Math.round(b.LAD.length * 0.22)], ste: { req: ['anterior'], ok: ['septal', 'lowLateral'] }, q: { req: ['anterior'], ok: ['septal', 'lowLateral'] } },
  dLAD: { f: (b) => b.LAD[Math.round(b.LAD.length * 0.45)], ste: { req: ['anterior'], ok: ['septal', 'lowLateral'] }, q: { req: ['anterior'], ok: ['septal', 'lowLateral'] } },
  // (circumflex and RCA territories include the posterior wall: ST depression in V1–V3 is posterior involvement;
  // a distal circumflex STEMI is often posterior only)
  pLCx: { f: (b) => b.LCx[0], ste: { req: ['lateral'], ok: ['lowLateral', 'highLateral', 'posterior'] }, q: { req: ['lateral'], ok: ['lowLateral', 'highLateral'] } },
  dLCx: { f: (b) => b.LCx[Math.round(b.LCx.length * 0.6)], ste: { req: ['lateral|posterior'], ok: ['lowLateral', 'highLateral', 'inferior', 'posterior'] }, q: { req: ['lateral'], ok: ['lowLateral', 'highLateral', 'inferior'] } },
  pRCA: { f: (b) => b.RCA[0], ste: { req: ['inferior'], ok: ['septal', 'posterior'] }, q: { req: ['inferior'], ok: ['septal'] } },
  PDA: { f: (b) => b.PDA[0], ste: { req: ['inferior'], ok: ['posterior'] }, q: { req: ['inferior'], ok: [] } },
  // more sites (expanded set): left main, marginal branches, mid and distal RCA
  LM: { f: (b) => b.LM[0], ste: { req: ['anterior'], ok: ['septal', 'lowLateral', 'highLateral'] }, q: { req: ['anterior'], ok: ['septal', 'lowLateral', 'highLateral'] } },
  OM1: { f: (b) => b.OM1[0], ste: { req: ['lateral'], ok: ['lowLateral', 'highLateral', 'posterior'] }, q: { req: ['lateral'], ok: ['lowLateral', 'highLateral'] } },
  OM2: { f: (b) => b.OM2[0], ste: { req: ['lateral|inferior'], ok: ['lowLateral', 'highLateral', 'inferior', 'posterior'] }, q: { req: ['lateral|inferior'], ok: ['lowLateral', 'highLateral', 'inferior'] } },
  // isolated RV infarction (acute marginal): ST elevation in V1 (V4R) ± inferior; Q waves are not expected
  AM: { f: (b) => b.AM[0], ste: { req: ['septal|inferior'], ok: ['septal', 'inferior'] }, q: { req: [], ok: [] } },
  mRCA: { f: (b) => b.RCA[Math.round(b.RCA.length * 0.45)], ste: { req: ['inferior'], ok: ['posterior', 'lowLateral'] }, q: { req: ['inferior'], ok: ['lowLateral'] } },
  dRCA: { f: (b) => b.RCA[Math.round(b.RCA.length * 0.8)], ste: { req: ['inferior'], ok: ['posterior', 'lowLateral'] }, q: { req: ['inferior'], ok: ['lowLateral'] } },
};

// opt.make(hyp): the model to use instead; opt.ms, opt.back: how long each single beat is run and which beat from the end is read (3.6 s, the last but one); opt.onBeat(scenario, r): each single beat's measurements; opt.beats: measurements to grade instead of running the beat; opt.wave: keep that many ms of each beat, from 10 ms before its onset (the search tools)
function run(LH, JA, params, names, opt = {}) {
  const out = [];
  const make = opt.make || ((hyp) => {
    const H = LH.hypertrophyOptions(hyp || {}), A = new LH.Anatomy(JSON.parse(JSON.stringify(JA)), H.anatomy);
    return new LH.Model(A, { ...H.params, ...params });
  });
  const M0 = make(null);
  const record = (M, setup, ms = opt.ms || 3600) => {
    const S = new LH.Sim(M, { seed: 1 }); if (setup) setup(S);
    const rec = []; S.onSample((t, v) => rec.push(Array.from(v))); S.run(ms);
    const v = S.log.vent, i = v.length - (opt.back || 2), vb = v[i], rr = i > 0 ? vb.on - v[i - 1].on : 833;
    const r = read(rec, Math.round(vb.on), rr, opt.wave ? { wave: [vb.on - 10, opt.wave] } : {}); r.simQRS = Math.round(vb.last - vb.on); return r;
  };
  const given = (n) => opt.beats && opt.beats[n];
  const want = (n) => !names || names.includes(n) || names.includes(n.split(' ')[0]);
  for (const [name, sc] of Object.entries(SCEN)) {
    if (!want(name)) continue;
    const r = given(name) || record(sc.hyp ? make(sc.hyp) : M0, sc.set), { dx, f } = r.interpret(), e = sc.expect, has = (d) => dx.some((x) => x.startsWith(d));
    if (opt.onBeat) opt.onBeat(name, r);
    const miss = (e.all || []).filter((d) => !has(d)), extra = (e.none || []).filter(has), axisBad = e.axis && f.axis !== e.axis;
    out.push({ scen: name, pass: !miss.length && !extra.length && !axisBad, grade: !miss.length && !extra.length && !axisBad ? 'pass' : miss.length ? 'fail' : 'partial', dx, axis: r.m.axis, qrs: r.m.qrs, simQRS: r.simQRS, pr: r.m.pr, qtc: r.m.qtc, miss, extra: axisBad ? [...extra, 'axis ' + f.axis] : extra, f });
  }
  for (const [site, mi] of Object.entries(MI)) for (const [h, key, label] of [[1, 'ste', '1 h'], [720, 'q', '30 d']]) {
    if (!want(site + ' ' + label)) continue;
    const r = given(`${site} ${label}`) || record(M0, (S) => { S.addOcclusion(mi.f(M0.coronary.branches)); S.setIschemiaTime(h); }), { dx, f } = r.interpret();
    if (opt.onBeat) opt.onBeat(`${site} ${label}`, r);
    const got0 = key === 'ste' ? (f.steT || []) : (f.qT || []), ex = mi[key];
    const got = got0.some((t) => t.endsWith('ateral')) ? [...got0, 'lateral'] : got0;   // 'lateral' = either lateral group
    const alt = (t) => t.split('|');                                   // 'lateral|posterior': either
    const miss = ex.req.filter((t) => !alt(t).some((a) => got.includes(a))), extra = got0.filter((t) => !ex.req.some((r) => alt(r).includes(t)) && !ex.ok.includes(t));
    // (poor R progression is expected after an LAD or left-main infarct: the whole LAD territory)
    const okDx = [...MI_OK.all, ...(site.includes('LAD') || site === 'LM' ? ['poor R progression'] : []), ...(site.includes('LAD') && site !== 'dLAD' ? MI_OK.LAD : []), ...(/RCA|PDA/.test(site) ? MI_OK.RCA : [])];
    for (const d of dx) if (!d.startsWith('STEMI') && !d.startsWith('old MI') && !okDx.includes(d)) extra.push(d);
    out.push({ scen: `${site} ${label}`, pass: !miss.length && !extra.length, grade: miss.length ? 'fail' : extra.length ? 'partial' : 'pass', dx, axis: r.m.axis, qrs: r.m.qrs, simQRS: r.simQRS, miss, extra, leads: key === 'ste' ? f.ste : f.Q });
  }
  // rhythms (10 s strips, blind rhythm reader: tools/rhythmread.js; scenarios: tools/rhythmscen.js)
  const { RHY, SETTLE, STRIP } = require('./rhythmscen.js'), { readRhythm } = require('./rhythmread.js');
  for (const [name, sc] of Object.entries(RHY)) {
    if (!want(name)) continue;
    const S = sc.make(LH, M0, M0.A);
    if (!S) { out.push({ scen: name, grade: 'fail', dx: ['(not induced)'], miss: [sc.expect.rhythm], extra: [] }); continue; }
    S.run(SETTLE); const rec = []; S.onSample((t, v) => rec.push(Array.from(v))); S.run(STRIP);
    const r = readRhythm(rec), e = sc.expect, ok = [].concat(e.rhythm).some((x) => r.rhythm.includes(x)), ideal = !e.ideal || r.rhythm.startsWith(e.ideal);   // (expect.rhythm: one read or a list of acceptable ones)
    out.push({ scen: name, grade: ok ? (ideal ? 'pass' : 'partial') : 'fail', dx: [r.rhythm], rate: r.rate, qrs: r.width, miss: ok ? (ideal ? [] : [e.ideal]) : [e.rhythm], extra: [], hard: e.hard });
  }
  return out;
}

module.exports = { read, leads, diagnose, run, SCEN, MI };
if (require.main === module) {
  const path = require('path'), fs = require('fs');
  const ENG = path.resolve(process.argv[2] || path.join(__dirname, '../src/engine.js')), LH = require(ENG);
  if (process.env.TV2) LH.setDefaultTorso2(require(path.resolve(process.env.TV2)));   // solved torso (fullTorso / chestTorso)
  const JA = JSON.parse(fs.readFileSync(path.join(path.dirname(ENG), 'anatomy.json')));
  const params = JSON.parse(process.argv[3] || '{}'), names = process.argv[4] ? process.argv[4].split(',') : null;
  const res = run(LH, JA, params, names);
  if (process.env.JSON) { console.log(JSON.stringify(res)); process.exit(0); }
  for (const r of res) console.log(`${r.grade.padEnd(8)}${r.scen.padEnd(13)} reads: ${r.dx.join(', ') || 'normal'}  [${r.rate ? `rate ${r.rate}, QRS ${r.qrs} ms` : `axis ${r.axis}°, QRS ${r.qrs} ms (sim ${r.simQRS || '-'})${r.pr ? ', PR ' + r.pr : ''}${r.leads ? ', leads ' + r.leads.join(' ') : ''}`}]${r.miss.length ? '  missing: ' + r.miss.join(', ') : ''}${r.extra.length ? '  unexpected: ' + r.extra.join(', ') : ''}${r.hard && r.grade !== 'pass' ? '  (hard for readers)' : ''}`);
  const n = res.length, p = res.filter((r) => r.grade === 'pass').length, pa = res.filter((r) => r.grade === 'partial').length;
  console.log(`\n${p}/${n} read as the simulated pathology, ${pa} partial, ${n - p - pa} wrong`);
}
