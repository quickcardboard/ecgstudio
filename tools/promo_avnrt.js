// "AVNRT, slowed down 10×": a ~13.8 s silent portrait explainer (1080x1920, 60 fps) that loops: four laps of the AV-nodal
// re-entry circuit on the course's heart (index.html?learn: the four-chamber cut, dual AV-node pathways) at 1/10 speed.
// Laps 1–2: the camera close on the AV node, the slow and fast pathways circled and named ("down the slow pathway",
// "back up the fast pathway"); then a zoom out (1 s) and laps 3–4 on the whole heart, the lead II strip's QRS and the
// hidden retrograde P labelled, and a rule card; the last second zooms back in, so the last frame leads into the first.
// Our standard lead II strip (a sweep two laps wide) runs at the bottom the whole time. The camera is moved (not the
// picture magnified), between the course's own whole view and its focus on the node, so the close-up stays sharp.
//   node tools/promo_avnrt.js <outdir> [--skip-take]          (~15 min)
//   AVNRT_PREVIEW=0.5,3,7.4,9,11.5,13.3 node tools/promo_avnrt.js <outdir>   (stills)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.AVNRT_PREVIEW ? process.env.AVNRT_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4;
const SPEED = 0.1, LAPS = 4, LEAD_IN = 90;   // the video starts 90 ms (simulated) before a QRS
const ZOOM = 1.0;                            // the zoom out and back in (s of video)
const LAB = { s: [110, 400], f: [320, 140] };   // the pathways' labels (x, y)
const TITLE = '<small>From ECG Studio</small>AVNRT, slowed down 10×';
const MID = 'The signal runs in a circle inside the AV node';
const RULE = 'Loop in the AV node = fast, regular, no P';

const OVERLAY_JS = ([MID, RULE]) => {
  const S = window.ECGStudioApp.sim, app = window.ECGStudioApp, M = app.model, dpr = 4, cv = document.createElement('canvas');
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[1]]); if (buf.length > 20000) buf.splice(0, 5000); });
  const X0 = 14, X1 = 418, TOP = 560, H = 150, ERASE = 30;
  const box = (x, y, name, text, col, a) => {   // a label in the heartbeat video's style
    g.globalAlpha = a; g.font = "700 19px 'IBM Plex Sans Condensed'"; const w1 = name ? g.measureText(name + ' ').width : 0; g.font = "600 15px 'IBM Plex Sans'"; const w2 = g.measureText(text).width;
    const tw = w1 + w2 + 20, bx = Math.min(Math.max(x - tw / 2, 8), 424 - tw);
    g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(bx, y - 18, tw, 32, 9); g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke();
    g.textAlign = 'left'; if (name) { g.font = "700 19px 'IBM Plex Sans Condensed'"; g.fillStyle = col; g.fillText(name, bx + 10, y + 4); }
    g.font = "600 15px 'IBM Plex Sans'"; g.fillStyle = '#fff'; g.fillText(text, bx + 10 + w1, y + 4); g.globalAlpha = 1;
    return { bx, tw };
  };
  const card = (y, msg, col, a) => {
    if (a <= 0) return; g.globalAlpha = a; g.font = "700 19px 'IBM Plex Sans Condensed'"; g.textAlign = 'center';
    const tw = g.measureText(msg).width + 30; g.fillStyle = 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(216 - tw / 2, y, tw, 38, 12); g.fill();
    g.strokeStyle = col; g.lineWidth = 2.5; g.stroke(); g.fillStyle = '#fff'; g.fillText(msg, 216, y + 26); g.globalAlpha = 1;
  };
  const mid = (ids) => { const ps = ids.map((i) => app.screenOf(i)); return { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length }; };
  window.__overlay = (st) => {
    const now = S.t, WIN = 2 * st.cl, PX = (X1 - X0) / WIN, MM = PX * 40, BASE = TOP + H * 0.66, MV = 10 * MM * 0.55;
    const ws = st.start + Math.floor((now - st.start) / WIN) * WIN, xOf = (t) => X0 + ((t - st.start) % WIN + WIN) % WIN * PX, yOf = (v) => BASE - v * MV;
    g.clearRect(0, 0, 432, 768);
    // the strip: ECG paper, a sweep two laps wide (the last sweep ahead of the pen, as in the heartbeat video)
    g.save(); g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip();
    g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
    for (let i = 0, x; (x = X0 + i * MM) <= X1 + 1; i++) { g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke(); }
    for (let i = -40; i <= 40; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
    // (the QRS and the hidden P of the labelled lap shaded, while the labels show)
    if (st.labels > 0) for (const [a, b, col] of [[st.qrs, st.qrs + st.qrsDur, '#ef5b7a'], [st.p, st.p + st.pDur, '#ffb020']]) {
      if (now < a) continue; g.globalAlpha = 0.2 * st.labels; g.fillStyle = col; g.fillRect(xOf(a), col === '#ffb020' ? TOP + H * 0.55 : TOP, (Math.min(now, b) - a) * PX, col === '#ffb020' ? H * 0.45 : H); g.globalAlpha = 1;
    }
    g.strokeStyle = '#141414'; g.lineWidth = 2.4; g.lineJoin = 'round';
    for (const [lo, hi, off] of [[ws, now, 0], [now - WIN + ERASE, ws - 1, WIN]]) {
      if (hi <= lo) continue; g.beginPath(); let first = true;
      for (const [t, v] of buf) { if (t < lo || t > hi) continue; const x = X0 + (t - ws + off) * PX, y = Math.max(TOP + 2, Math.min(TOP + H - 2, yOf(v))); if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); }
      g.stroke();
    }
    g.fillStyle = 'rgba(194,48,79,0.35)'; g.fillRect(xOf(now) - 1, TOP, 3, H);
    g.restore();
    g.fillStyle = '#5b2430'; g.font = "700 18px 'IBM Plex Sans Condensed'"; g.textAlign = 'left'; g.fillText('II', X0 + 10, TOP + 22);
    // the close-up: the two pathways circled and named
    if (st.paths > 0) {
      // each pathway's own tube traced with a thick contour in its colour (the tube, and its colour as the wave passes, seen
      // inside), and a dashed arrow beside it in the direction the signal runs
      // (the points traced from the drawn tubes themselves: each ring's centre, projected; the fast pathway is the compact
      // node's tube up to its last-but-one node, where the slow pathway joins; both in the loop's direction)
      const g3 = window.__g3, rings = (mesh, upto) => {
        const pa = mesh.geometry.attributes.position, n = pa.count / 7, out = [], v = new window.THREE.Vector3(), cv2 = g3.renderer.domElement.getBoundingClientRect();
        for (let r = 0; r <= Math.round((n - 1) * upto); r++) { v.set(0, 0, 0); for (let j = 0; j < 6; j++) v.add(new window.THREE.Vector3().fromBufferAttribute(pa, r * 7 + j)); v.multiplyScalar(1 / 6).applyMatrix4(mesh.matrixWorld).project(g3.camera);
          out.push({ x: cv2.left + (v.x + 1) / 2 * cv2.width, y: cv2.top + (1 - v.y) / 2 * cv2.height }); }
        return out;
      };
      const qS = rings(g3.slowPath, 1), qF = rings(g3.cs.children[0], (M.avn.length - 2) / (M.avn.length - 1)).reverse();
      const mean = (q) => ({ x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length }), cen = mean(qS.concat(qF)), ppu = window.__ppu();
      const oc = window.__oc || (window.__oc = Object.assign(document.createElement('canvas'), { width: 432 * dpr, height: 768 * dpr })), o = oc.getContext('2d');
      const poly = (c, q) => { c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y))); };
      const contour = (q, col, w) => {
        o.setTransform(dpr, 0, 0, dpr, 0, 0); o.clearRect(0, 0, 432, 768); o.lineCap = 'round'; o.lineJoin = 'round';
        o.strokeStyle = 'rgba(0,0,0,0.55)'; o.lineWidth = w + 14; poly(o, q); o.stroke();
        o.strokeStyle = col; o.lineWidth = w + 10; poly(o, q); o.stroke();
        o.globalCompositeOperation = 'destination-out'; o.lineWidth = w; poly(o, q); o.stroke(); o.globalCompositeOperation = 'source-over';
        g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = st.paths; g.drawImage(oc, 0, 0); g.restore();
      };
      const arrow = (q, col, off, other) => {
        const a = q[0], b = q[q.length - 1], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L; let nx = -uy, ny = ux;
        const c = mean(q), oc2 = mean(other); if ((c.x - oc2.x) * nx + (c.y - oc2.y) * ny < 0) { nx = -nx; ny = -ny; }
        const s0 = { x: a.x + nx * off + dx * 0.12, y: a.y + ny * off + dy * 0.12 }, e0 = { x: b.x + nx * off - dx * 0.12, y: b.y + ny * off - dy * 0.12 };
        g.globalAlpha = st.paths; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 4; g.lineCap = 'round'; g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 5;
        g.setLineDash([12, 9]); g.lineDashOffset = -now * 0.12; g.beginPath(); g.moveTo(s0.x, s0.y); g.lineTo(e0.x, e0.y); g.stroke(); g.setLineDash([]);
        g.beginPath(); g.moveTo(e0.x + ux * 13, e0.y + uy * 13); g.lineTo(e0.x - ux * 6 + nx * 10, e0.y - uy * 6 + ny * 10); g.lineTo(e0.x - ux * 6 - nx * 10, e0.y - uy * 6 - ny * 10); g.closePath(); g.fill();
        g.shadowColor = 'transparent'; g.lineCap = 'butt';
        return { x: (s0.x + e0.x) / 2 + nx * 8, y: (s0.y + e0.y) / 2 + ny * 8, nx, ny };
      };
      for (const [q, r, col, name, text, other] of [[qS, 1.1, '#ff4fd8', 'Slow pathway', 'down', qF], [qF, 1.3, '#2ee6ff', 'Fast pathway', 'back up', qS]]) {
        const w = 2 * r * ppu + 4; contour(q, col, w);
        const m = arrow(q, col, w / 2 + 20, other), lx = Math.min(330, Math.max(100, m.x + m.nx * 70)), ly = Math.min(420, Math.max(120, m.y + m.ny * 46));
        g.globalAlpha = st.paths; g.lineWidth = 2; g.strokeStyle = col; g.beginPath(); g.moveTo(lx, ly); g.lineTo(m.x, m.y); g.stroke();
        box(lx, ly, name, text, col, st.paths);
      }
      card(455, MID, '#ef5b7a', st.paths);
    }
    // the whole heart: the labelled lap's QRS and hidden P, with lines down to the strip
    if (st.labels > 0) {
      for (const [t, name, text, col, lx, ly] of [[st.qrs + st.qrsDur * 0.4, 'QRS', 'the ventricles fire', '#ef5b7a', 120, 470], [st.p + st.pDur * 0.5, 'P', 'the atria fire backwards (hidden)', '#ffb020', 270, 515]]) {
        const lit = now < t ? 0.35 : 1, a = st.labels * lit, x = xOf(t);
        g.globalAlpha = a; g.strokeStyle = col; g.lineWidth = 2.2; g.beginPath();
        const my = 540 + (col === '#ffb020' ? 6 : 0); g.moveTo(Math.min(Math.max(x, lx - 60), lx + 60), ly + 14); g.lineTo(Math.min(Math.max(x, lx - 60), lx + 60), my); g.lineTo(x, my); g.lineTo(x, TOP - 4); g.stroke();
        g.fillStyle = col; g.beginPath(); g.arc(x, TOP - 4, 3.5, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
        box(lx, ly, name, text, col, a);
      }
    }
    card(392, RULE, '#f0b429', st.rule);
  };
};

async function recordTake(browser, url, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp && window.__g3, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 17px 'IBM Plex Sans Condensed'", "600 15px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  // the step: the four-chamber cut, AVNRT started as the course starts it (the lesson runs it at 1× until the loop goes)
  await pg.evaluate(() => { const D = window.ECGLearn.data, u = (D.lessons || D).units.find((x) => x.id === 4), l = u.lessons.find((x) => x.id === '4.1');
    l.steps[0] = { kind: 'Set-up', layout: 'A', heart: { view: 'cut', speed: 1, rate: 80, rhythm: { type: 'avnrt' }, leads: { show: [], vector: false } }, text: ' ' }; window.ECGLearn.start('4.1', 0); });
  await pg.addStyleTag({ content: '#learn .l-top, #learn .l-body, #learn .l-btns, #learn .l-speed, #learn .l-sheet, #learn .l-bar, #learn header { visibility: hidden !important; }' });
  await pg.waitForTimeout(1200);
  await pg.evaluate(OVERLAY_JS, [MID, RULE]);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt) => pg.evaluate((dt) => window.__step(dt), dt);
  // settle at 1× until the loop has run a while (the strip full), then measure it
  for (let i = 0; ; i++) {
    const s = await pg.evaluate(() => { const S = window.ECGStudioApp.sim; return { t: S.t, arr: S.arrhythmia && S.arrhythmia.type, ind: window.ECGStudioApp.learn.inducing() }; });
    if (s.t > 8000 && !s.ind) break; if (i % 100 === 0) console.log('  settling', Math.round(s.t), s.arr); await step(1000 / 32);
  }
  const m = await pg.evaluate(() => {
    const S = window.ECGStudioApp.sim, V = S.log.vent.slice(-8), rr = V.slice(1).map((v, i) => v.on - V[i].on), cl = rr.slice(-4).reduce((a, b) => a + b, 0) / 4;
    const v = V[V.length - 2], a = S.log.atrial.filter((x) => x.on > v.on - 120 && x.on < v.on + 200).map((x) => x.on - v.on);
    return { cl, rr, qrsDur: (v.last || v.on + 80) - v.on, pOff: a.length ? a[0] : 40 };
  });
  console.log('  AVNRT: RR', m.rr.map(Math.round).join(' '), 'cycle', m.cl.toFixed(1), 'ms; QRS', Math.round(m.qrsDur), 'ms; retrograde atria', Math.round(m.pOff), 'ms after the QRS onset');
  await pg.evaluate((s) => window.ECGStudioApp.learn.speed(s), SPEED); await step(1000 / 60);
  // the camera's two states: the course's whole view and its focus on the AV node (K× closer), in between by a blend
  // the camera's two states: the course's whole view, and the AV node seen face-on to the plane its two pathways lie in (in
  // the course's view the slow pathway points almost at the camera and the two overlap), the loop ~250 px across; in between
  // the view direction turns, the look-at point slides and the lens narrows. The cut stays where the course put it.
  await pg.evaluate(() => {
    const L = window.ECGStudioApp.learn, M = window.ECGStudioApp.model, g3 = window.__g3, cam = g3.camera, THREE = window.THREE;
    for (const m of [g3.slowPath, g3.cs.children[0]]) { m.material.depthTest = false; m.renderOrder = 10; }   // (the pathways over the tissue in front)
    L.focus(null); g3.scene.updateMatrixWorld(true);
    g3.controls.update = () => false; g3.controls.enabled = false;   // (the camera is ours; the cut plane stays as the course set it)
    const w = (i) => new THREE.Vector3(M.x[i], M.y[i], M.z[i]).applyMatrix4(g3.inner.matrixWorld);
    const sl = M.avnSlow.concat([M.avn[M.avn.length - 2]]).map(w), fa = M.avn.slice(0, M.avn.length - 1).map(w), all = sl.concat(fa);
    const Fp = all.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / all.length);
    const T0 = g3.controls.target.clone(), D = cam.position.distanceTo(T0), d0 = cam.position.clone().sub(T0).normalize(), F0 = cam.fov, up = cam.up.clone();
    const n = sl[sl.length - 1].clone().sub(sl[0]).cross(fa[fa.length - 1].clone().sub(fa[0])).normalize(); if (n.dot(d0) < 0) n.negate();
    const q1 = new THREE.Quaternion().setFromUnitVectors(d0, n), q0 = new THREE.Quaternion();
    let K = 1;
    const set = (u, k) => {
      const d = d0.clone().applyQuaternion(q0.clone().slerp(q1, u)), t = T0.clone().lerp(Fp, u);
      cam.position.copy(t).addScaledVector(d, D); cam.up.copy(up); cam.lookAt(t);
      cam.fov = Math.atan(Math.tan(F0 * Math.PI / 360) / Math.pow(k, u)) * 360 / Math.PI; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    };
    const cw = g3.renderer.domElement.clientWidth / 2, ch = g3.renderer.domElement.clientHeight / 2;
    set(1, 1); const sp = (v) => v.clone().project(cam), xs = all.map((p) => sp(p).x * cw), ys = all.map((p) => sp(p).y * ch);
    K = Math.min(14, Math.max(3, 210 / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))));
    window.__zoom = (u) => set(u, K);
    window.__ppu = () => { const r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), a = Fp.clone().project(cam), b = Fp.clone().add(r).project(cam); return Math.hypot((b.x - a.x) * cw, (b.y - a.y) * ch); };
    window.__K = K; window.__ang = Math.acos(n.dot(d0)) * 180 / Math.PI;
  });
  await pg.evaluate(() => window.__zoom(0)); await step(0);   // (one frame drawn at the course's view: the cut plane is laid there, and stays)
  console.log('  close-up:', await pg.evaluate(() => `${window.__K.toFixed(1)}x, turned ${window.__ang.toFixed(0)} deg`));
  // align: the video starts LEAD_IN before a QRS
  const dSim = 1000 / FPS * SPEED;
  const startAt = await pg.evaluate(([lead, cl]) => { const S = window.ECGStudioApp.sim, v = S.log.vent[S.log.vent.length - 1].on; let n = v; while (n - lead < S.t + 30) n += cl; return n - lead; }, [LEAD_IN, m.cl]);
  for (;;) { const t = await pg.evaluate(() => window.ECGStudioApp.sim.t); if (t >= startAt - dSim / 2) break; await step(Math.min(1000 / 32, (startAt - t) / SPEED)); }
  const t0 = await pg.evaluate(() => window.ECGStudioApp.sim.t);
  const TOTAL = LAPS * m.cl / 1000 / SPEED, n = Math.round(TOTAL * FPS), HALF = TOTAL / 2;
  console.log(`  aligned ${Math.round(t0 - startAt)} ms off; ${TOTAL.toFixed(2)} s, ${n} frames`);
  const cdp = await ctx.newCDPSession(pg), clip = { x: 0, y: 0, width: VW, height: VH, scale: PREVIEW ? 1 : OUT };
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  // (a warm-up frame at the close-up, thrown away: the first screenshot after a camera change can still show the last view)
  await pg.evaluate(() => window.__zoom(1)); await step(0); await cdp.send('Page.captureScreenshot', { format: 'jpeg', clip: { ...clip, scale: 0.25 } });
  const sm = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  const lap3 = t0 + LEAD_IN + 2 * m.cl;   // (the QRS of lap 3: the one labelled)
  for (let f = 0; f < n; f++) {
    const t = f / FPS;
    // zoom: in for laps 1–2, out over ZOOM s, whole heart, back in over the last ZOOM s
    const zo = t < HALF ? 0 : t < HALF + ZOOM ? sm((t - HALF) / ZOOM) : t < TOTAL - ZOOM ? 1 : sm((TOTAL - t) / ZOOM);
    await pg.evaluate((u) => window.__zoom(u), 1 - zo);
    await step(1000 / FPS);   // (every frame steps, the first too: a zero step draws nothing new, and the first frame kept the last view drawn)
    if (f === 0 && process.env.AVNRT_DEBUG) console.log(await pg.evaluate(() => { const a = window.ECGStudioApp, M = a.model, r = (i) => { const p = a.screenOf(i); return p ? [Math.round(p.x), Math.round(p.y)] : null; }; return JSON.stringify({ slow: M.avnSlow.map(r), avn: M.avn.map(r), his: (M.csSegments.HIS || []).slice(0, 3).map(r), vis: window.__g3.slowPath && window.__g3.slowPath.visible }); }));
    const paths = sm(1 - zo * 2.5) * 1, labels = t > HALF + ZOOM * 0.6 && t < TOTAL - ZOOM * 0.4 ? Math.min(1, (t - HALF - ZOOM * 0.6) / 0.4, (TOTAL - ZOOM * 0.4 - t) / 0.4) : 0;
    const rt = t - (HALF + ZOOM + 2.0), rule = rt > 0 ? Math.min(1, rt / 0.3, (TOTAL - ZOOM - 0.2 - t) / 0.3) : 0;
    await pg.evaluate((st) => window.__overlay(st), { start: t0, cl: m.cl, paths, labels: Math.max(0, labels), rule: Math.max(0, rule), lab: LAB, qrs: lap3, qrsDur: m.qrsDur, p: lap3 + m.pOff, pDur: 70 });
    if (PREVIEW) { if (PREVIEW.some((x) => Math.round(x * FPS) === f)) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(out, `still-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64')); } if (f > Math.max(...PREVIEW) * FPS) break; continue; }
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip });
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (f % (FPS * 2) === 0) console.log(`  take ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  await ctx.close();
  return TOTAL;
}

const CAP_CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@600&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; top: 40px; transform: translateX(-50%); width: max-content; max-width: 940px; text-align: center; }
.cap b { display: inline-block; padding: 22px 40px 26px; border-radius: 26px; background: rgba(9,15,22,0.9); font: 700 60px/1.1 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.45); }
.cap b small { display: block; font: 600 32px/1.2 'IBM Plex Sans', sans-serif; color: #ff8fa5; margin-bottom: 8px; }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n), take = f('avnrt-take.mp4'), lenFile = f('avnrt-take.len');
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let TOTAL;
  if (PREVIEW || !SKIP || !fs.existsSync(take)) {
    const tmp = path.join(root, '.rec-index.html');
    fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio')
      .replace('const grp = g3.cs = new THREE.Group();', 'const grp = g3.cs = new THREE.Group(); window.__g3 = g3;')
      // (every frame drawn: the app draws the 3D at most every 30 ms on touch, every other frame of a 60 fps take)
      .replace("const DRAW_GAP = matchMedia('(pointer: coarse)').matches ? 30 : 14;", 'const DRAW_GAP = 0;').replace('(++Q.frame % Q.every === 0 || ui.paused)', '(++Q.frame, true)')
      // (the two pathways' tubes thinner, so the close-up shows two neat strands rather than two thick blocks)
      .replace('{ ids: segs.AVN, r: 2.4, rM: 3.0 }', '{ ids: segs.AVN, r: 1.3, rM: 1.3 }').replace('r: 2.0, rM: 2.6 }', 'r: 1.5, rM: 1.5 }').replace('TubeGeometry(curve, tub, isM() ? 2.2 : 1.4, rad, false)', 'TubeGeometry(curve, tub, 1.1, rad, false)'));   // (the camera and the world, for the zoom)
    try { TOTAL = await recordTake(browser, 'file://' + tmp, take); fs.writeFileSync(lenFile, String(TOTAL)); } finally { fs.rmSync(tmp, { force: true }); }
  } else TOTAL = Number(fs.readFileSync(lenFile, 'utf8'));
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap"><b>${TITLE}</b></div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const cap = f('.avnrt-title.png'); await page.screenshot({ path: cap, omitBackground: true });
  await browser.close();
  if (PREVIEW) {
    for (const x of PREVIEW) { const s = f(`still-${x.toFixed(2)}.png`); if (fs.existsSync(s)) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', s, '-i', cap, '-filter_complex', '[0]scale=1080:1920[a];[a][1]overlay=0:0', s + '.tmp.png']), fs.renameSync(s + '.tmp.png', s); }
    fs.rmSync(cap, { force: true }); console.log('stills in', out); return;
  }
  const final = f('ecgstudio-avnrt-slowed.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', take, '-i', cap, '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo',
    '-filter_complex', '[0:v][1:v]overlay=0:0,format=yuv420p[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS),
    '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final], { stdio: 'inherit' });
  fs.rmSync(cap, { force: true });
  console.log(final, TOTAL.toFixed(2) + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
