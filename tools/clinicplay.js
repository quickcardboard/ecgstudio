// node tools/clinicplay.js out.json [id,id+id,…]: the Device clinic's play-through (claude/pacemaker round 68). Every case
// (2 seeds) and every combination (1 seed) in Chromium: the case's goal on the settings as found, on each single programmable
// change and on pairs of changes, and the best grade a perfect visit can reach (tests right, EGMs opened, the exact key).
// DEP=1 (or 0): every Tachy patient who can be pacing dependent is (or none is).
const { chromium } = require('playwright'), fs = require('fs');
const OUT = process.argv[2] || 'play.json', ONLY = process.argv[3] ? process.argv[3].split(',') : null;
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { localStorage.setItem('ecgstudio.devicesPreview', '1'); localStorage.setItem('ecgstudio.owned.devices', '1'); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto('file://' + require('path').resolve(__dirname, '../index.html') + '?clinic' + (process.env.DEP ? '&dep=' + process.env.DEP : '')); await p.waitForSelector('#c_tachy:not([disabled])', { timeout: 90000 }); await p.waitForTimeout(1500);
  let ids = await p.evaluate(() => { const C = window.ECGClinic, P = C.pairs(); return [...C.CASES.filter((c) => c.level === 1).flatMap((c) => [c.id, c.id]), ...P.brady, ...P.tachy]; });
  if (ONLY) ids = ONLY;
  const out = [];
  for (const id of ids) {
    errs.length = 0;
    await p.evaluate((id) => window.ECGClinic.open(id), id); await p.click('#cGo'); await p.waitForTimeout(1800);
    const r = await p.evaluate(() => {
      const C = window.ECGClinic, V = C.visit, P = window.ECGStudioApp.clinic.programmer, D = window.ECGDevice;
      const res0 = P.results(0), f0 = res0.set, type = V.spec.type, icd = !!f0.icd, crt = /crt/.test(type), dual = type !== 'single' && type !== 'icd';
      const J = (x) => JSON.parse(JSON.stringify(x));
      const goal = (f) => { try { return V.spec.goal(f, { ...res0, set: f }); } catch (e) { return { ok: false, why: 'ERROR ' + e.message }; } };
      const R = (a, z, s) => { const o = []; for (let v = a; v <= z + 1e-9; v += s) o.push(Math.round(v * 100) / 100); return o; };
      const vars = [];   // [label, mutate(f)]
      const put = (lbl, fn) => vars.push([lbl, fn]);
      const modes = type === 'single' ? ['VVI', 'VVIR', 'VOO'] : type === 'icd' ? ['VVI', 'VVIR'] : type === 'crtp' || type === 'crtd' ? ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR', 'DOO', 'VOO'] : type === 'icdDual' ? ['DDD', 'DDDR', 'DDI', 'DDIR', 'VDD', 'VVI', 'VVIR', 'AAI-DDD'] : ['DDD', 'DDDR', 'AAI-DDD', 'AAIR-DDDR', 'DDI', 'DDIR', 'VDD', 'AAI', 'AAIR', 'VVI', 'VVIR', 'DOO', 'AOO', 'VOO'];
      for (const m of modes) if (m !== f0.mode) put('mode ' + m, (f) => { f.mode = m; });
      const num = (k, vals) => { for (const v of vals) if (v !== f0[k]) put(`${k} ${v}`, (f) => { f[k] = v; }); };
      num('lowerRate', [30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90]);
      if (dual) { num('upperTrackRate', [100, 110, 120, 130, 140, 150, 160]); num('pav', [100, 130, 150, 180, 200, 250, 300]); num('sav', [80, 100, 120, 150, 200, 250, 300]);
        num('pvarp', [200, 250, 275, 300, 325, 350, 400, 450]); num('pvab', [20, 30, 40, 50, 60, 80, 100, 150, 200, 250]); num('aSens', [0.15, 0.25, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 2.8, 4.0]);
        put('modeSwitch off', (f) => { f.modeSwitch = !f0.modeSwitch; }); num('modeSwitchRate', [120, 130, 135, 140, 150, 160, 170, 180, 200]); num('ahrRate', [150, 170, 190, 220]);
        num('aPolarity', ['bipolar', 'unipolar']); for (const v of R(0.5, 5, 0.25).concat([5.5, 6, 7.5])) if (v !== f0.aOutput.volts) put('aVolts ' + v, (f) => { f.aOutput.volts = v; }); for (const w of [0.4, 0.5, 0.8, 1.0]) if (w !== f0.aOutput.pw) put('aPw ' + w, (f) => { f.aOutput.pw = w; }); }
      num('upperSensorRate', [100, 110, 120, 130, 140]); num('vrp', [200, 250, 300, 350]);
      num('vSens', [0.3, 0.45, 0.6, 0.9, 1.2, 1.5, 2.0, 2.5, 2.8, 3.5, 4.0, 5.6, 8.0]); num('vPolarity', ['bipolar', 'unipolar']); num('vhrRate', [150, 160, 180, 200]);
      for (const v of R(0.5, 5, 0.25).concat([5.5, 6, 7.5])) if (v !== f0.vOutput.volts) put('vVolts ' + v, (f) => { f.vOutput.volts = v; });
      for (const w of [0.4, 0.5, 0.8, 1.0]) if (w !== f0.vOutput.pw) put('vPw ' + w, (f) => { f.vOutput.pw = w; });
      if (crt) { for (const v of R(0.5, 5, 0.25).concat([5.5, 6, 7.5])) if (v !== f0.lvOutput.volts) put('lvVolts ' + v, (f) => { f.lvOutput.volts = v; });
        for (const w of [0.4, 0.5, 0.8, 1.0]) if (w !== f0.lvOutput.pw) put('lvPw ' + w, (f) => { f.lvOutput.pw = w; });
        for (const k of Object.keys(D.LV_VECTORS)) if (k !== f0.lvPacePolarity) put('lvVector ' + k, (f) => { f.lvPacePolarity = k; });
        num('crtPace', ['BiV', 'LV', 'RV']); num('vvDelay', [-40, -20, 20, 40, 60]); }
      if (icd) {
        put('tachy off', (f) => { f.icd.tachy = f0.icd.tachy === 'on' ? 'off' : 'on'; });
        f0.icd.zones.forEach((z, i) => {
          for (const m of ['on', 'off', 'monitor']) if (m !== z.mode) put(`${z.id} ${m}`, (f) => { f.icd.zones[i].mode = m; });
          for (let v = 120; v <= 280; v += 10) if (v !== z.from) put(`${z.id} from ${v}`, (f) => { f.icd.zones[i].from = v; });
        });
        // (a zone moved with the ones above it: the usual way to lower VT detection)
        for (const d of [-60, -40, -20, 20]) put(`zones ${d > 0 ? '+' : ''}${d}`, (f) => { f.icd.zones.forEach((z) => { z.from += d; }); });
        for (const k of Object.keys(f0.icd.disc)) put(`disc ${k} ${f0.icd.disc[k].on ? 'off' : 'on'}`, (f) => { f.icd.disc[k].on = !f0.icd.disc[k].on; });
        for (const v of [150, 170, 180, 190, 210, 230]) if (v !== f0.icd.svtLimit) put('svtLimit ' + v, (f) => { f.icd.svtLimit = v; });
      }
      const g0 = goal(J(f0)), rows = [];
      for (const [lbl, fn] of vars) { const f = J(f0); fn(f); const g = goal(f); rows.push({ lbl, ok: !!g.ok, harm: !!g.harm, n: (g.why.match(/✓/g) || []).length, why: g.why }); }
      // combinations: a change fixing part 1 with one fixing part 2
      const parts = /\+/.test(V.case.id);
      let comboOk = null;
      if (!g0.ok && !rows.some((x) => x.ok)) {
        const aff = rows.slice(0, 450);
        outer: for (let i = 0; i < aff.length; i++) for (let k = i + 1; k < aff.length; k++) { const f = J(f0); vars.find((v) => v[0] === aff[i].lbl)[1](f); vars.find((v) => v[0] === aff[k].lbl)[1](f); const g = goal(f); if (g.ok && !g.harm) { comboOk = [aff[i].lbl, aff[k].lbl]; break outer; } }
      }
      // the best grade of a perfect visit: every test done and measured right, all EGMs opened and reported, the exact key,
      // the wound seen; over the settings as found, each passing change and the found combination, each with outputs at 2–3×
      const best = []; const cands = [[]].concat(rows.filter((x) => x.ok && !x.harm).map((x) => [x.lbl]), comboOk ? [comboOk] : []);
      const keep = { res: V.res, picks: V.picks, acts: V.acts, mon: V.mon };
      const done = { sense: 1, imp: 1, thrA: 1, thrV: 1, thrL: 1 };
      for (const c of cands.slice(0, 60)) for (const fixOut of [false, true]) {
        const f = J(f0); for (const l of c) vars.find((v) => v[0] === l)[1](f);
        if (fixOut) { const LP = f.leadProps || {}; for (const [k, lp] of [['aOutput', LP.atrium], ['vOutput', LP.ventricle]]) if (lp && f[k]) { const need = Math.ceil(2.5 * lp.threshold * 4) / 4; if (f[k].volts < 2 * lp.threshold || f[k].volts > 4 * lp.threshold) f[k] = { volts: Math.max(need, 0.5), pw: 0.4 }; } }
        const tests = {};
        for (const ch of ['A', 'V', 'L']) {
          let bestT = null;
          for (const v of R(0.25, 7.5, 0.25)) { V.res = { ...res0, set: f, done, tests: { [ch]: { thr: { v, pw: 0.4, pol: f.lvPacePolarity, below: false } } } }; V.picks = { findings: [], steps: [] }; V.acts = { wound: true }; V.mon = { worst: 0 };
            const it = C.grade().items.find((x) => /threshold measured/.test(x.name) && x.name.startsWith({ A: 'Atrial', V: 'RV', L: 'LV' }[ch])); if (it && it.ok) { bestT = v; break; } }
          if (bestT !== null) tests[ch] = { thr: { v: bestT, pw: 0.4, pol: f.lvPacePolarity, below: false } };
        }
        const eps = (res0.eps || []).map((e) => ({ ...e, feat: e.feat.map((x) => ({ ...x, viewed: true, rep: true })) }));
        V.res = { ...res0, set: f, done, tests, eps, discarded: 0 }; V.picks = { findings: V.spec.findings.ok.slice(), steps: V.spec.steps.ok.slice() }; V.acts = { wound: true }; V.mon = { worst: 0 };
        const g = C.grade(); best.push({ c: c.join(' & ') + (fixOut ? ' (+outputs)' : ''), total: g.total, lost: g.items.filter((x) => x.max > 0 ? x.pts < x.max : x.pts < 0).map((x) => `${x.name} ${x.pts}/${x.max}: ${x.why}`) });
      }
      Object.assign(V, keep);
      best.sort((a, b) => b.total - a.total);
      const pass = rows.filter((x) => x.ok), harm = rows.filter((x) => x.harm);
      return { id: V.case.id, seed: V.seed, type, truth: V.spec.truth, f: { mode: f0.mode, lr: f0.lowerRate, aSens: f0.aSens, vSens: f0.vSens, pvab: f0.pvab, aOut: f0.aOutput, vOut: f0.vOutput, lv: crt ? [f0.lvOutput, f0.lvPacePolarity] : null, zones: icd ? f0.icd.zones.map((z) => `${z.id}:${z.from}:${z.mode}`) : null },
        found: { ok: !!g0.ok, harm: !!g0.harm, why: g0.why }, nVars: rows.length, pass: pass.map((x) => x.lbl), passHarm: pass.filter((x) => x.harm).map((x) => x.lbl), harm: harm.map((x) => x.lbl), comboOk,
        whyPass: [...new Set(pass.map((x) => x.why))].slice(0, 6), whyFail: [...new Set(rows.filter((x) => !x.ok).map((x) => x.why))].slice(0, 8), best: best[0], findings: V.spec.findings, steps: V.spec.steps };
    });
    r.errs = errs.slice(); out.push(r);
    console.log(`${r.id.padEnd(26)} found ${r.found.ok ? 'OK ' : '-- '} pass ${String(r.pass.length).padStart(3)} harm ${String(r.harm.length).padStart(3)} best ${r.best ? r.best.total : '?'}${r.comboOk ? ' combo' : ''}${errs.length ? ' ERR ' + errs[0] : ''}`);
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  }
  await b.close();
})();
