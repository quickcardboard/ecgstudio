// The simulator's reading, audit part 1: each typed line put on the real page (index.html, by its own text bar), run on, and what the page says kept beside what really happened in the heart
// (the engine's atrial and ventricular beats) and the 12 leads, for tools/readingaudit_check.js.
//   node tools/readingaudit_gen.js out.json lines.json part/of      (lines.json: ["AF, LBBB", …]; about 4 s a line; up to four at once)
// The page's own clock is driven by hand (the heart runs as fast as the machine can) and nothing is painted.
const fs = require('fs'), path = require('path'), { chromium } = require('playwright'), [out, lines, part] = [process.argv[2], JSON.parse(fs.readFileSync(process.argv[3])), (process.argv[4] || '0/1').split('/').map(Number)];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), c = await b.newContext({ viewport: { width: 1280, height: 720 } }), items = []; let p = null, errors = [];
  await c.addInitScript(() => {
    localStorage.setItem('ecgstudio.tutorial', 'done'); let now = 1000, q = []; const real = performance.now.bind(performance); window.__real = real;
    performance.now = () => now; window.requestAnimationFrame = (f) => q.push(f); window.cancelAnimationFrame = () => {};
    window.__frame = (dt) => { now += dt; const l = q; q = []; for (const f of l) f(now); };
    for (const P of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (P) P.prototype.drawElements = P.prototype.drawArrays = function () {};
    for (const k of ['stroke', 'fill', 'fillRect', 'drawImage', 'fillText', 'strokeText']) CanvasRenderingContext2D.prototype[k] = function () {};
  });
  const open = async () => { if (p) await p.close(); p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto('file://' + path.join(__dirname, '..', 'index.html') + '?noworker'); for (let i = 0; i < 400; i++) { if (await p.evaluate(() => { __frame(16); return !!window.ECGStudioApp; })) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error('the page did not open'); };
  await open();
  for (let j = part[0]; j < lines.length; j += part[1]) {
    const line = lines[j], t0 = Date.now(); errors = []; let r = null;
    try {
      r = await p.evaluate(async (line) => {
        const App = window.ECGStudioApp, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), $ = (i) => document.getElementById(i), settle = async () => { for (let i = 0; i < 6; i++) { __frame(16); await wait(15); } for (let i = 0; i < 300 && !$('loading').hidden; i++) { __frame(16); await wait(50); } };
        App.tour.quickAdd('reset'); await settle(); { const t = App.sim.t; while (App.sim.t < t + 2500) __frame(250); }
        const M0 = App.model; App.tour.quickAdd(line); await settle(); if (/\b(LVH|RVH|strain|heart failure)\b/.test(line)) { for (let i = 0; i < 400 && App.model === M0; i++) { __frame(16); await wait(50); } await settle(); await settle(); } const left = $('qIn').value, from = App.sim.t, A = new Map(), V = new Map(), F = new Set(), X = new Set(), says = [], leads = Array.from({ length: 12 }, () => []);
        let S = null; const hook = () => { if (App.sim === S) return; S = App.sim; S.onSample((t, L) => { if (t >= from + 8000 && t < from + 18000 && t % 4 === 0) for (let k = 0; k < 12; k++) leads[k].push(Math.round(L[k] * 1000)); }); }; hook();
        let last = ''; while (App.sim.t < from + 18600) {
          __frame(250); hook(); for (const a of S.log.atrial) A.set(a.on, a); for (const v of S.log.vent) V.set(v.on, v); for (const f of S.fireLog) F.add(f); for (const x of S.stimLog) X.add(x);
          const say = [$('rhythm').textContent, [...$('chips').children].map((x) => `${x.querySelector('em').textContent}: ${x.textContent.slice(x.querySelector('em').textContent.length)}`), [...$('findings').children].map((x) => x.textContent)], s = JSON.stringify(say); if (s !== last) { says.push([Math.round(S.t - from), ...say]); last = s; }
        }
        const rel = (x) => Math.round(x - from - 8000), on = [...$('qChips').querySelectorAll('.qchip')].map((x) => x.textContent.trim());
        return { left, on, says, leads, blocks: Object.fromEntries(Object.entries(S.blocks).map(([k, v]) => [k, v && { type: v.type, s: v.s, n: v.n }])), arr: S.arrhythmia && S.arrhythmia.type, insults: S.insults.map((x) => x.kind), ap: !!S.ap, A: [...A.values()].map((a) => ({ on: rel(a.on), last: rel(a.last) })), V: [...V.values()].map((v) => ({ on: rel(v.on), last: rel(v.last), end: isFinite(v.repEnd) ? rel(v.repEnd) : null })),
          fires: [...F].filter((f) => f.t > from).map((f) => [f.name, rel(f.t)]), stims: [...X].filter((x) => x.t > from).map((x) => ({ kind: x.kind, t: rel(x.t), cap: !!x.captured, paced: !!x.paced })) };
      }, line);
    } catch (e) { errors.push(e.message); await open(); }
    items.push({ line, ...(r || {}), errors }); fs.writeFileSync(out, JSON.stringify(items)); console.log(j, line, '|', r && r.says.length ? r.says[r.says.length - 1][1] : 'nothing', '|', Date.now() - t0, 'ms', errors.join(' ').slice(0, 200));
  }
  await b.close();
})();
