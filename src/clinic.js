// The Device clinic (index.html?clinic; the app's "clinic" module, opened from Training's home): simulated patients with a
// pacemaker, interrogated with the programmer (src/programmer.js) and graded. A visit: the clinic's home (rating, past
// visits) → New patient (a short card: age, device, implant date, indication, why they came) → Interrogate (the simulator's
// heart, locked, with the programmer open) → End session in the programmer → findings and next steps (multiple choice,
// drawn for the case) → End visit → the score and the reasons. Each visit is a fresh variation of a case (its numbers drawn
// at random). The author, 2026-12-15: technical steps first, little history; paid, with the programmer (not yet gated).
//
// Grading is on what the learner did and left behind, not on button order: the tests done, the thresholds measured
// against the true ones, a safety margin on every chamber paced (output ≥ 2× threshold at the programmed pulse width), the
// case's own goal (the mode for the rhythm, the RV pacing it leaves), the findings and next steps chosen, and any changes
// left unprogrammed.
(function () {
  'use strict';
  if (!/(^|[?&])clinic\b/.test(location.search.slice(1))) return;
  const $ = (id) => document.getElementById(id);
  const INAPP = !!(window.ECGInApp && window.ECGInApp.active);
  const KEY = 'ecgstudio.clinic';
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* no storage */ } } };
  const store = (() => { try { return JSON.parse(ls.get(KEY)) || { visits: [] }; } catch (e) { return { visits: [] }; } })();
  const save = () => ls.set(KEY, JSON.stringify(store));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  const pick = (r, a) => a[Math.floor(r() * a.length)];
  const step = (r, lo, hi, s) => Math.round((lo + Math.floor(r() * (Math.round((hi - lo) / s) + 1)) * s) * 100) / 100;
  const shuffle = (r, a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthsAgo = (n) => { const d = new Date(); d.setMonth(d.getMonth() - n); return `${MONTH[d.getMonth()]} ${d.getFullYear()}`; };

  // ------------------------------------------------------------------ the answers offered at the end of a visit
  const FINDINGS = {
    normal: 'Normal device and lead function',
    depend: 'Pacing dependent (no escape rhythm)',
    rvThr: 'Raised RV capture threshold',
    raThr: 'Raised atrial capture threshold',
    rvPace: 'Unnecessary RV pacing (intact AV conduction)',
    aUnder: 'Atrial undersensing',
    vOver: 'Ventricular oversensing',
    ahre: 'Atrial high-rate episodes',
    eri: 'Battery at elective replacement (ERI)',
    fracture: 'RV lead conductor fracture',
    chrono: 'Chronotropic incompetence',
  };
  const STEPS = {
    fu12: 'Routine follow-up in 12 months',
    fu3: 'Recheck in 3 months',
    remote: 'Remote monitoring between visits',
    cxr: 'Chest X-ray for lead position',
    echo: 'Repeat echocardiogram',
    anticoag: 'Discuss anticoagulation with the cardiologist',
    replace: 'Book a generator replacement',
    revise: 'Refer for lead revision',
    holter: 'Holter monitor',
  };

  // ------------------------------------------------------------------ the cases (level 1). make(r): one variation.
  // heart: { rate, blocks, esc: { j, v } (escape rates, 0: none) }; set: the device as programmed (with leadProps: the true
  // leads, history: the values at the last visit); findings/steps: { ok: [ids], neutral: [ids] }; goal(final): the case's
  // own programming check; truth: what was going on, for the reasons
  const AV_SYNC = ['DDD', 'DDDR', 'VDD'];
  const CASES = [
    {
      id: 'routine', level: 1, name: 'Routine follow-up',
      make(r) {
        const dep = r() < 0.35, j = dep ? 0 : step(r, 36, 48, 2);
        const thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 480, 820, 10);
        return {
          patient: { indication: 'Complete heart block', months: step(r, 14, 84, 1), reason: 'Routine yearly check. Feels well.' },
          heart: { rate: step(r, 64, 82, 2), blocks: { AVN: 'complete' }, esc: { j, v: dep ? 0 : 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: 2.0, pw: 0.4 }, vOutput: { volts: 2.5, pw: 0.4 },
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { thr: { A: thrA, V: thrV }, imp: { A: impA + step(r, -30, 30, 10), V: impV + step(r, -30, 30, 10) } } },
          findings: { ok: ['normal'].concat(dep ? ['depend'] : []) }, steps: { ok: ['fu12'], neutral: ['remote'] },
          truth: `Complete heart block, ${dep ? 'with no escape rhythm: pacing dependent' : `with a junctional escape at ${j}/min`}. Leads normal (thresholds A ${thrA.toFixed(2)} V, RV ${thrV.toFixed(2)} V at 0.4 ms). Nothing needed changing.`,
          goal: (f) => goalAvBlock(f),
        };
      },
    },
    {
      id: 'rvThr', level: 1, name: 'Rising RV threshold',
      make(r) {
        const thrA = step(r, 0.5, 1, 0.25), last = step(r, 0.5, 1, 0.25), thrV = step(r, 1.5, 2.25, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 500, 800, 10);
        const months = step(r, 2, 5, 1);
        return {
          patient: { indication: 'Complete heart block', months, reason: `Check ${months} months after implant. Feels well.` },
          heart: { rate: step(r, 64, 80, 2), blocks: { AVN: 'complete' }, esc: { j: step(r, 38, 48, 2), v: 30 } },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, aOutput: { volts: 2.0, pw: 0.4 }, vOutput: { volts: 2.5, pw: 0.4 },
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { thr: { A: thrA, V: last }, imp: { A: impA + 40, V: impV + 60 } } },
          findings: { ok: ['rvThr'] }, steps: { ok: ['fu3'], neutral: ['cxr', 'remote'] },
          truth: `The RV threshold rose from ${last.toFixed(2)} V at the last visit to ${thrV.toFixed(2)} V at 0.4 ms, so the programmed 2.5 V left less than a 2× safety margin. Raise the RV output (or the pulse width) to at least twice the threshold, and recheck soon: a rise in the first months can be lead maturation or a micro-dislodgement.`,
          goal: (f) => {
            const g = goalAvBlock(f); if (!g.ok) return g;
            const m = margin(f, 'V'); return m >= 2 ? { ok: true, why: `RV output now ${m.toFixed(1)}× the threshold.` } : { ok: false, why: `RV output only ${m.toFixed(1)}× the threshold: it should be at least 2×.` };
          },
        };
      },
    },
    {
      id: 'rvPace', level: 1, name: 'Avoidable RV pacing',
      make(r) {
        const first = r() < 0.4, thrA = step(r, 0.5, 1, 0.25), thrV = step(r, 0.5, 1, 0.25), impA = step(r, 420, 640, 10), impV = step(r, 480, 800, 10);
        const ef0 = step(r, 55, 62, 1), ef = ef0 - step(r, 8, 12, 1);
        return {
          patient: { indication: 'Sick sinus syndrome (symptomatic sinus bradycardia)', months: step(r, 14, 60, 1), reason: `Routine check. Mild breathlessness; an echo last month showed LVEF ${ef}% (${ef0}% before implant).` },
          heart: { rate: step(r, 40, 52, 2), blocks: first ? { AVN: 'first' } : {}, esc: null },
          set: { mode: 'DDD', lowerRate: 60, upperTrackRate: 130, pav: 180, sav: 150, aOutput: { volts: 2.0, pw: 0.4 }, vOutput: { volts: 2.5, pw: 0.4 },
            leadProps: { atrium: { threshold: thrA, impedance: impA }, ventricle: { threshold: thrV, impedance: impV } },
            history: { thr: { A: thrA, V: thrV }, imp: { A: impA + 20, V: impV + 20 } } },
          findings: { ok: ['rvPace'] }, steps: { ok: ['fu12'], neutral: ['remote', 'echo'] },
          truth: `Sinus bradycardia with intact AV conduction${first ? ' (first-degree AV block, but conducting)' : ''}. DDD with AV delays of 180/150 ms paced the RV on almost every beat, ahead of the patient's own conduction; long-term RV pacing can lower the ejection fraction. A mode that favours conduction (AAI-DDD) or AV delays long enough for the own QRS removes it.`,
          goal: (f, res) => {
            const s = res.since, n = s ? s.VS + s.VP : 0;
            if (n >= 6) { const vp = s.VP / n; return vp < 0.2 ? { ok: true, why: `RV pacing ${Math.round(vp * 100)}% after your change.` } : { ok: false, why: `RV pacing still ${Math.round(vp * 100)}% after your last change.` }; }
            const m = baseMode(f.mode);
            if (m === 'AAI-DDD') return { ok: true, why: 'AAI-DDD lets the own conduction through and switches to DDD if it fails.' };
            if (m === 'AAI') return { ok: true, why: 'AAI stops RV pacing; AAI-DDD would also protect against AV block.' };
            return { ok: false, why: 'The device was left pacing the RV ahead of the patient\'s own conduction.' };
          },
        };
      },
    },
  ];
  const baseMode = (m) => String(m || '').replace(/R$/, '').replace(/R-/, '-');
  const PACES = { AOO: 'A', AAI: 'A', VOO: 'V', VVI: 'V', VDD: 'V', DOO: 'AV', DDI: 'AV', DDD: 'AV', 'AAI-DDD': 'AV' };
  // the threshold at a pulse width (strength–duration, as the device: src/device.js captures)
  const thrAt = (lead, pw) => lead.threshold * (1 + lead.chronaxie / pw) / (1 + lead.chronaxie / 0.4);
  let V = null;   // the visit: { c, spec, seed, opts, res, grade }
  function leadOf(ch) { const L = V.res && V.res.leads; return L ? L[ch === 'A' ? 'atrium' : 'ventricle'] : { ...{ chronaxie: 0.3 }, ...V.spec.set.leadProps[ch === 'A' ? 'atrium' : 'ventricle'] }; }
  function margin(f, ch) { const o = ch === 'A' ? f.aOutput : f.vOutput, L = leadOf(ch); return o.volts / thrAt(L, o.pw); }
  function goalAvBlock(f) {
    const m = baseMode(f.mode);
    if (AV_SYNC.includes(m)) return { ok: true, why: `${f.mode} keeps the ventricles paced in time with the atria.` };
    if (m === 'AAI' || m === 'AOO') return { ok: false, harm: true, why: `${f.mode} does not pace the ventricles: in complete heart block that leaves only the escape rhythm.` };
    if (m === 'AAI-DDD') return { ok: true, why: 'AAI-DDD switches to DDD at once in complete heart block.' };
    return { ok: false, why: `${f.mode} paces the ventricles without tracking the atria: AV synchrony is lost.` };
  }

  // ------------------------------------------------------------------ grading
  function grade() {
    const res = V.res, f = res.set, dual = V.spec.type === 'dual', items = [];
    const add = (name, pts, max, ok, why) => items.push({ name, pts: Math.round(pts * 10) / 10, max, ok, why });
    // the tests (25)
    const tests = dual ? [['sense', 'Sensing test', 6], ['imp', 'Impedance test', 5], ['thrA', 'Atrial threshold test', 7], ['thrV', 'RV threshold test', 7]] : [['sense', 'Sensing test', 8], ['imp', 'Impedance test', 7], ['thrV', 'RV threshold test', 10]];
    for (const [k, n, p] of tests) add(n, res.done[k] ? p : 0, p, !!res.done[k], res.done[k] ? 'Done.' : 'Not done: every routine check measures it.');
    // thresholds measured (10): within one step above the true one, at the pulse width tested
    const chs = dual ? ['A', 'V'] : ['V'];
    for (const ch of chs) {
      const T = res.tests[ch] && res.tests[ch].thr, p = 10 / chs.length, name = `${ch === 'A' ? 'Atrial' : 'RV'} threshold measured`;
      if (!T) { add(name, 0, p, false, 'Not measured.'); continue; }
      const tr = thrAt(leadOf(ch), T.pw), ok = T.below ? tr <= T.v + 1e-6 : T.v >= tr - 0.01 && T.v <= tr + 0.51;
      add(name, ok ? p : 0, p, ok, `You found ${T.below ? 'below ' : ''}${T.v.toFixed(2)} V; the true threshold is ${tr.toFixed(2)} V at ${T.pw.toFixed(1)} ms.${ok ? '' : T.v < tr ? ' Too low: the first pulse that did not capture was missed.' : ''}`);
    }
    // safety margin (20) on each chamber the final mode paces; loss of capture costs 10 more
    const paced = (PACES[baseMode(f.mode)] || 'V').split('').filter((ch) => dual || ch === 'V');
    let harm = 0;
    for (const ch of paced) {
      const o = ch === 'A' ? f.aOutput : f.vOutput, tr = thrAt(leadOf(ch), o.pw), m = o.volts / tr, p = 20 / paced.length;
      const nm = `${ch === 'A' ? 'Atrial' : 'RV'} output safety margin`;
      if (m < 1) { harm += 10; add(nm, 0, p, false, `${o.volts} V at ${o.pw} ms is below the threshold (${tr.toFixed(2)} V): no capture. Dangerous.`); }
      else add(nm, m >= 2 ? p : 0, p, m >= 2, `${o.volts} V at ${o.pw} ms is ${m.toFixed(1)}× the threshold${m >= 2 ? '' : ': at least 2× is needed'}${m > 4 ? ' (more than needed: it shortens the battery)' : ''}.`);
    }
    // the case's own goal (15)
    const g = V.spec.goal(f, res); if (g.harm) harm += 10;
    add(V.case.name, g.ok ? 15 : 0, 15, g.ok, g.why);
    // findings and next steps (15 each)
    for (const [k, name, sel, key] of [['findings', 'Findings', V.picks.findings, V.spec.findings], ['steps', 'Next steps', V.picks.steps, V.spec.steps]]) {
      const ok = key.ok, neu = key.neutral || [], POOL = k === 'findings' ? FINDINGS : STEPS;
      const hits = ok.filter((x) => sel.includes(x)), wrong = sel.filter((x) => !ok.includes(x) && !neu.includes(x)), miss = ok.filter((x) => !sel.includes(x));
      const pts = Math.max(0, (hits.length - wrong.length) / ok.length) * 15;
      add(name, pts, 15, !wrong.length && !miss.length, [hits.length ? `Right: ${hits.map((x) => POOL[x]).join('; ')}.` : '', miss.length ? `Missed: ${miss.map((x) => POOL[x]).join('; ')}.` : '', wrong.length ? `Not right here: ${wrong.map((x) => POOL[x]).join('; ')}.` : ''].filter(Boolean).join(' '));
    }
    if (res.discarded) items.push({ name: 'Changes left unprogrammed', pts: -5, max: 0, ok: false, why: `${res.discarded} change${res.discarded > 1 ? 's were' : ' was'} set up but never programmed.` });
    if (harm) items.push({ name: 'Patient safety', pts: -Math.min(harm, 30), max: 0, ok: false, why: 'Points taken off for leaving the patient at risk (above).' });
    const total = Math.max(0, Math.min(100, Math.round(items.reduce((a, b) => a + b.pts, 0))));
    return { items, total };
  }

  // ------------------------------------------------------------------ style
  const CSS = `
#clinic{position:fixed;inset:0;z-index:80;background:#0b131a;color:#e3eaf0;color-scheme:dark;overflow:auto;font:15px/1.45 var(--font-ui,system-ui,sans-serif);
  --c-surface:#121d27;--c-raised:#1b2834;--c-line:#24323f;--c-muted:#93a3b1;--c-accent:#ef5b7a;--c-ok:#3fbf7f;--c-warn:#f0b429}
#clinic[hidden]{display:none}
#clinic .cw{max-width:720px;margin:0 auto;padding:calc(env(safe-area-inset-top,0px) + 14px) 16px calc(env(safe-area-inset-bottom,0px) + 28px);box-sizing:border-box}
#clinic .ch{display:flex;align-items:center;gap:10px;min-height:44px;margin-bottom:10px}
#clinic .ch h2{margin:0;font:600 21px/1.2 var(--font-display,inherit);flex:1}
#clinic button{font:inherit;color:inherit;cursor:pointer}
#clinic .back{background:none;border:0;padding:6px 2px;color:var(--c-muted);font-weight:600}
#clinic .card{background:var(--c-surface);border:1px solid var(--c-line);border-radius:14px;padding:16px;margin:12px 0}
#clinic .stats{display:grid;grid-template-columns:1fr 1fr;gap:10px}
#clinic .stats div{background:var(--c-surface);border:1px solid var(--c-line);border-radius:12px;padding:12px 14px}
#clinic .stats b{display:block;font:600 26px/1.1 var(--font-data,monospace)}
#clinic .stats span{color:var(--c-muted);font-size:13px}
#clinic .big{display:block;width:100%;height:56px;border-radius:14px;border:0;background:var(--c-accent);color:#160a0d;font-weight:700;font-size:17px;margin:14px 0}
#clinic .sec{border:1px solid var(--c-line);background:var(--c-raised)}
#clinic h3{font:600 13px/1 var(--font-ui,inherit);color:var(--c-muted);margin:22px 2px 8px;text-transform:uppercase;letter-spacing:.06em}
#clinic .list{border:1px solid var(--c-line);border-radius:12px;overflow:hidden;background:var(--c-surface)}
#clinic .list div{display:flex;gap:10px;padding:11px 14px;border-top:1px solid var(--c-line)}
#clinic .list div:first-child{border-top:0}
#clinic .list span{flex:1}
#clinic .list small{color:var(--c-muted)}
#clinic .muted{color:var(--c-muted)}
#clinic .pt{display:grid;grid-template-columns:auto 1fr;gap:7px 16px;margin:0}
#clinic .pt dt{color:var(--c-muted)}
#clinic .pt dd{margin:0}
#clinic .opts{display:flex;flex-direction:column;gap:8px}
#clinic .opts button{display:flex;align-items:center;gap:12px;text-align:left;padding:12px 14px;border-radius:12px;border:1px solid var(--c-line);background:var(--c-surface)}
#clinic .opts button i{flex:none;width:20px;height:20px;border-radius:6px;border:2px solid var(--c-muted);box-sizing:border-box;display:grid;place-items:center;font-style:normal;font-size:13px;font-weight:800;color:#160a0d}
#clinic .opts button[aria-pressed="true"]{border-color:var(--c-accent);background:rgba(239,91,122,.1)}
#clinic .opts button[aria-pressed="true"] i{background:var(--c-accent);border-color:var(--c-accent)}
#clinic .opts button[aria-pressed="true"] i::after{content:"✓"}
#clinic .score{text-align:center;margin:8px 0 4px}
#clinic .score b{font:600 56px/1 var(--font-data,monospace)}
#clinic .score span{color:var(--c-muted)}
#clinic .list .it{display:grid;grid-template-columns:22px 1fr auto;gap:4px 10px;padding:11px 14px;border-top:1px solid var(--c-line)}
#clinic .list .it:first-child{border-top:0}
#clinic .list .it .ic{font-weight:800}
#clinic .list .it .ic.y{color:var(--c-ok)} #clinic .list .it .ic.n{color:var(--c-accent)}
#clinic .list .it span{flex:none}
#clinic .list .it .p{font-family:var(--font-data,monospace);color:var(--c-muted)}
#clinic .list .it .w{grid-column:2 / 4;color:var(--c-muted);font-size:13.5px}
#clinic .row{display:flex;gap:10px;margin-top:16px}
#clinic .row button{flex:1;height:48px;border-radius:12px;border:1px solid var(--c-line);background:var(--c-raised);font-weight:600}
#clinic .row button.pri{background:var(--c-accent);border-color:var(--c-accent);color:#160a0d}
#clinicBar{display:none}
body.clinic-visit #clinicBar{display:flex;align-items:center;gap:8px;padding:calc(env(safe-area-inset-top,0px) + 8px) 12px 8px;background:#0b131a;color:#e3eaf0;border-bottom:1px solid #24323f;font:14px/1.3 var(--font-ui,system-ui,sans-serif)}
#clinicBar b{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
#clinicBar button{height:34px;padding:0 12px;border-radius:17px;border:1px solid #24323f;background:#1b2834;color:#e3eaf0;font:600 13.5px var(--font-ui,inherit);cursor:pointer}
#clinicBar button.pri{background:#ef5b7a;border-color:#ef5b7a;color:#160a0d}
body.clinic-visit header.top, body.clinic-visit #controls, body.clinic-visit #mTabs, body.clinic-visit #mMenu, body.clinic-visit .genPop{display:none !important}
.pg .mbox .ptc{margin:0 0 6px}
.pg .mbox .ptc dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:8px 0 0}
.pg .mbox .ptc dt{color:var(--muted)}
.pg .mbox .ptc dd{margin:0}
`;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement('div'); root.id = 'clinic'; root.setAttribute('role', 'main'); document.body.appendChild(root);
  const bar = document.createElement('div'); bar.id = 'clinicBar';
  bar.innerHTML = '<button type="button" id="cbLeave">‹ Leave</button><b id="cbTitle"></b><button type="button" id="cbPatient">Patient</button><button type="button" class="pri" id="cbProg">Programmer</button>';
  const appEl = $('app'); appEl.insertBefore(bar, appEl.firstChild);
  document.body.classList.add('clinic');

  let A = null, screen = 'home';   // (A: window.ECGStudioApp once the simulator is up)
  const show = (html) => { root.hidden = false; root.innerHTML = `<div class="cw">${html}</div>`; root.scrollTop = 0; document.body.classList.remove('clinic-visit'); };
  const on = (id, f) => { const b = $(id); if (b) b.onclick = f; };
  function leave() { if (INAPP) window.ECGInApp.go('training'); else location.href = 'app/training.html?prog'; }
  const rating = () => { const v = store.visits.slice(-10); return v.length ? Math.round(v.reduce((a, b) => a + b.score, 0) / v.length) : null; };

  function home() {
    screen = 'home'; V = null;
    if (A && A.clinic) A.clinic.device(null);
    const r = rating(), last = store.visits.slice(-8).reverse();
    show(`<div class="ch"><button type="button" class="back" id="cHomeBack">‹ Training</button><h2>Device clinic</h2></div>
      <div class="stats"><div><b>${r === null ? '–' : r}</b><span>Rating (your last 10 visits, out of 100)</span></div><div><b>${store.visits.length}</b><span>Patients seen</span></div></div>
      <button type="button" class="big" id="cNew"${A ? '' : ' disabled'}>${A ? 'New patient' : 'Loading the heart…'}</button>
      <p class="muted">Each patient has a pacemaker and a reason to be seen. Interrogate the device, test it, reprogram what needs it, then end the session and choose your findings and next steps.</p>
      <h3>Recent visits</h3>
      ${last.length ? `<div class="list">${last.map((v) => `<div><span>${esc(v.title)}<br><small>${new Date(v.t).toLocaleDateString()}</small></span><b>${v.score}</b></div>`).join('')}</div>` : '<p class="muted">No visits yet.</p>'}`);
    on('cHomeBack', leave); on('cNew', newPatient);
  }

  function newPatient() {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0, r = rng(seed);
    const want = new URLSearchParams(location.search).get('case');   // (?clinic&case=rvThr: one case, for previews and checks)
    const c = CASES.find((x) => x.id === want) || pick(r, CASES.filter((x) => x.level === 1)), spec = c.make(r);
    spec.type = 'dual';
    const sex = r() < 0.5 ? 'woman' : 'man', age = step(r, 58, 88, 1);
    spec.patient = { ...spec.patient, age, sex, device: 'Dual chamber pacemaker', implanted: monthsAgo(spec.patient.months) };
    // the answers offered: the right ones, the case's neutral ones, and a few others, mixed
    const offer = (key, POOL) => shuffle(r, [...new Set([...key.ok, ...(key.neutral || []), ...shuffle(r, Object.keys(POOL).filter((x) => !key.ok.includes(x) && !(key.neutral || []).includes(x))).slice(0, 3)])]);
    V = { case: c, spec, seed, opts: { findings: offer(spec.findings, FINDINGS), steps: offer(spec.steps, STEPS) }, picks: { findings: [], steps: [] }, res: null };
    screen = 'patient';
    show(`<div class="ch"><button type="button" class="back" id="cBack">‹ Clinic</button><h2>New patient</h2></div>
      <div class="card">${patientDl()}</div>
      <button type="button" class="big" id="cGo">Interrogate</button>`);
    on('cBack', home); on('cGo', interrogate);
  }
  function patientDl() {
    const p = V.spec.patient;
    return `<dl class="pt"><dt>Patient</dt><dd>${p.age}-year-old ${p.sex}</dd><dt>Device</dt><dd>${esc(p.device)}, implanted ${p.implanted}</dd><dt>Indication</dt><dd>${esc(p.indication)}</dd><dt>Today</dt><dd>${esc(p.reason)}</dd></dl>`;
  }

  function interrogate() {
    const L = A.learn, s = V.spec;
    L.fresh(s.heart.rate); L.block(s.heart.blocks || null); L.escape(s.heart.esc || null);
    A.clinic.device({ type: s.type, set: s.set });
    screen = 'visit'; root.hidden = true; document.body.classList.add('clinic-visit');
    $('cbTitle').textContent = `${s.patient.age}-year-old ${s.patient.sex} · ${s.patient.device}`;
    setTimeout(() => { const P = A.clinic.programmer; if (P) P.show(); }, 300);
  }
  on('cbProg', () => { const P = A && A.clinic.programmer; if (P) P.show(); });
  on('cbPatient', () => { const P = A && A.clinic.programmer; if (P) { P.show(); setTimeout(() => { const b = document.getElementById('pgPat'); if (b) b.click(); }, 50); } });
  on('cbLeave', () => { if (confirm('Leave this patient? The visit will not be scored.')) { const P = A.clinic.programmer; if (P && P.open) P.hide(); home(); } });

  // End session in the programmer: the visit's results, then the findings and next steps
  function ended(res) {
    if (!V || screen !== 'visit') return;
    V.res = res; screen = 'conclude';
    const opt = (k, POOL) => `<div class="opts" data-k="${k}">${V.opts[k].map((x) => `<button type="button" aria-pressed="false" data-v="${x}"><i></i><span>${esc(POOL[x])}</span></button>`).join('')}</div>`;
    show(`<div class="ch"><h2>End of the visit</h2></div>
      <p class="muted">Choose all that apply.</p>
      <h3>Findings</h3>${opt('findings', FINDINGS)}
      <h3>Next steps</h3>${opt('steps', STEPS)}
      <button type="button" class="big" id="cEnd">End visit</button>`);
    root.querySelectorAll('.opts button').forEach((b) => {
      b.onclick = () => {
        const k = b.parentNode.dataset.k, v = b.dataset.v, a = V.picks[k], i = a.indexOf(v);
        if (i < 0) a.push(v); else a.splice(i, 1);
        b.setAttribute('aria-pressed', String(i < 0));
      };
    });
    on('cEnd', result);
  }

  function result() {
    const g = V.grade = grade();
    store.visits.push({ t: Date.now(), id: V.case.id, title: `${V.case.name} · ${V.spec.patient.age}-year-old ${V.spec.patient.sex}`, score: g.total, level: V.case.level });
    if (store.visits.length > 200) store.visits.splice(0, store.visits.length - 200);
    save(); screen = 'result';
    if (A && A.clinic) A.clinic.device(null);
    show(`<div class="ch"><h2>${esc(V.case.name)}</h2></div>
      <div class="score"><b>${g.total}</b><span> / 100</span></div>
      <div class="card"><b>What was going on</b><p style="margin:6px 0 0">${esc(V.spec.truth)}</p></div>
      <div class="list">${g.items.map((it) => `<div class="it"><span class="ic ${it.ok ? 'y' : 'n'}">${it.ok ? '✓' : '✗'}</span><b>${esc(it.name)}</b><span class="p">${it.max ? `${it.pts}/${it.max}` : it.pts}</span><span class="w">${esc(it.why)}</span></div>`).join('')}</div>
      <div class="row"><button type="button" id="cHome">Back to clinic</button><button type="button" class="pri" id="cNext">Next patient</button></div>`);
    on('cHome', home); on('cNext', newPatient);
  }

  window.ECGClinic = {
    patientHtml: () => V && screen === 'visit' ? `<div class="ptc"><h3>Patient</h3><dl>${patientDl().replace(/^<dl class="pt">|<\/dl>$/g, '')}</dl></div>` : null,
    ended,
    get visit() { return V; }, grade: () => grade(), CASES, store,
  };

  if (INAPP) {
    window.ECGInApp.listen('back', () => {
      if (screen === 'home') leave();
      else if (screen === 'patient' || screen === 'result') home();
      else if (screen === 'visit') { const P = A && A.clinic.programmer; if (P && P.open) P.hide(); }
      window.ECGInApp.post('back', { handled: true });
    });
    window.ECGInApp.listen('cmd', () => { if (screen !== 'visit' && screen !== 'conclude') home(); });
  }
  home();
  const wait = setInterval(() => {
    if (!window.ECGStudioApp || !window.ECGStudioApp.clinic || !window.ECGStudioApp.sim || !window.ECGStudioApp.clinic.programmer) return;
    clearInterval(wait); A = window.ECGStudioApp;
    if (screen === 'home') home();
  }, 200);
})();
