// Are the coronary arteries drawn on the heart's surface, or inside the wall? For each branch: how far its drawn points
// stand off the surface as it is drawn (mm, along the surface normal), and how many lie at or under the skin, where the
// vessel disappears into the heart. Measured against the drawn surface, not the model's cells: a thickened wall's
// surface is pushed out along its normals (thickenLV) further than the cells grow, so an artery can clear every cell and
// still be swallowed — which is what happened to the acute marginal in RVH (it is drawn along the right ventricle's
// margin rather than through the engine's nodes: src/app.js acuteMarginalCourse). About 2-4 mm proud is healthy; the
// septal perforator (S1) runs inside the septum by design.
//   node tools/amcheck.js [condition typed into the text bar, e.g. RVH]      (default: the plain heart)
const { chromium } = require('playwright');
(async () => {
  const cond = process.argv.slice(2).join(' ');
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('ecgstudio.tour', '1'); localStorage.setItem('ecgstudio.tips', 'x'); } catch (e) { /* private mode */ } });
  const p = await c.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('file://' + require('path').join(__dirname, '..') + '/index.html');
  await p.waitForFunction(() => window.ECGStudioApp && ECGStudioApp.sim, null, { timeout: 60000 });
  await p.waitForTimeout(1200);
  if (cond) { await p.fill('#qIn', cond); await p.keyboard.press('Enter'); await p.waitForTimeout(7000); }
  const out = await p.evaluate(() => {
    const App = window.ECGStudioApp, cor = App.model.coronary, skin = [];
    App.scene.traverse((o) => { if (o.isMesh && o.userData.label >= 1 && o.userData.label <= 4) skin.push([o.geometry.attributes.position.array, o.geometry.attributes.normal.array]); });
    // how far the point stands off EACH chamber's surface, along that surface's normal: the least of them. (The nearest
    // surface alone is not enough: in a groove it can be the far side, which hid the LAD lying inside an RVH wall.)
    const standoff = (q) => {
      let least = null;
      for (const [a, n] of skin) {
        let bd = Infinity, bi = -1;
        for (let i = 0; i < a.length; i += 3) { if (!n[i] && !n[i + 1] && !n[i + 2]) continue; const d = (a[i] - q[0]) ** 2 + (a[i + 1] - q[1]) ** 2 + (a[i + 2] - q[2]) ** 2; if (d < bd) { bd = d; bi = i; } }
        if (bi < 0 || bd > 100) continue;
        const h = (q[0] - a[bi]) * n[bi] + (q[1] - a[bi + 1]) * n[bi + 1] + (q[2] - a[bi + 2]) * n[bi + 2];
        if (least === null || h < least) least = h;
      }
      return least;
    };
    const res = {};
    for (const [name, ids] of Object.entries(cor.branches)) {
      const ds = ids.map((id) => App.coronaryPoint(id)).filter(Boolean).flatMap((q, i, l) => (l[i + 1] ? [q, q.map((x, k) => (x + l[i + 1][k]) / 2)] : [q])).map(standoff).filter((d) => d !== null);
      if (!ds.length) continue;
      res[name] = { n: ds.length, min: +Math.min(...ds).toFixed(2), mean: +(ds.reduce((a, x) => a + x, 0) / ds.length).toFixed(2), under: ds.filter((d) => d < 0.5).length };
    }
    return res;
  });
  console.log(`${cond || 'plain heart'}: how far each artery stands off the heart's surface as drawn`);
  for (const [k, v] of Object.entries(out)) console.log(`  ${k.padEnd(5)} points ${String(v.n).padStart(3)}  min ${String(v.min).padStart(6)} mean ${String(v.mean).padStart(6)} mm  under the skin ${v.under}${v.under ? '  <-' : ''}`);
  await b.close();
})();
