// "Spot the difference" (#1 LBBB, #2 WPW, … EPISODES below): an 18.75 s silent portrait quiz (1080x1920, 60 fps) that loops. Two of the course's hearts
// (index.html?learn: the four-chamber cut) stacked and beating in step at 1/5 speed and 80 bpm, five beats: the top one
// with the episode's problem, the bottom one normal. Three beats to spot it (the conduction system hidden, "One of
// these hearts has a problem", then a 3-2-1 countdown), then two beats of reveal: each heart shrinks a little to make room
// for its V1 strip (our standard strip, from the same simulation), the conduction system appears with the blocked left
// bundle red and circled, the answer card at the top and "Try it yourself at ecgstudio.app". No end screen.
// Each heart is its own take (the top half of a 432x768 phone page, a lesson step injected at recording time; the course
// is not changed); the text is laid over both.
//   node tools/promo_spot.js <outdir> [--ep N] [--skip-take]          (~25 min; N: the episode, 1 by default)
//   SPOT_PREVIEW=1,6,9,12.5,15,18.6 node tools/promo_spot.js <outdir> --ep 2   (stills)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const SKIP = process.argv.includes('--skip-take');
const PREVIEW = process.env.SPOT_PREVIEW ? process.env.SPOT_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, HALF = 384, OUT = 2.5, DSF = 4;
const RATE = 80, SPEED = 0.2, LEAD_IN = 150, BEATS = 5, GUESS_BEATS = 3;
const PERIOD = 60000 / RATE, BEAT_S = PERIOD / 1000 / SPEED, TOTAL = BEATS * BEAT_S;   // 3.75 s a beat, 18.75 s
const REVEAL = GUESS_BEATS * BEAT_S;                                                     // 11.25 s
// the episodes: the top heart's lesson-step settings, what is circled at the reveal (a conduction segment, or 'AP': the
// accessory pathway's marker) with its tag, and the answer card
const EPISODES = {
  1: { heart: { block: { LBB: 'complete' } }, ring: 'LBB', ringTag: 'Blocked', lead: 'V1', name: 'Left bundle branch block', why: 'The left ventricle fires late, so the QRS is wide' },
  2: { heart: { ap: true }, ring: 'AP', ringTag: 'Shortcut', lead: 'II', name: 'WPW (an extra pathway)', why: 'A shortcut fires the ventricles early: short PR, delta wave' },
};
const EPN = Number((process.argv.find((a, i) => process.argv[i - 1] === '--ep')) || 1), EP = EPISODES[EPN];
if (!EP) throw new Error('no episode ' + EPN);
const TAKES = [   // top (the problem), bottom (normal)
  { name: 'top', heart: EP.heart, ring: EP.ring, ringTag: EP.ringTag },
  { name: 'bottom', heart: {}, tag: 'Normal heart' },
];
// the text over both (s): [from, to, html, place]
// (fades in s; the last second turns the answer back into the title, so the loop's end is its start)
const TEXT = [
  [0, REVEAL, `Spot the difference #${EPN}`, 'top', 0, 0.3],
  [TOTAL - 0.7, TOTAL, `Spot the difference #${EPN}`, 'top', 0.5, 0],
  [0.6, REVEAL - 3, 'One of these hearts has a problem', 'mid', 0.3, 0.2],
  [REVEAL - 3, REVEAL - 2, '3', 'count', 0, 0], [REVEAL - 2, REVEAL - 1, '2', 'count', 0, 0], [REVEAL - 1, REVEAL, '1', 'count', 0, 0.2],
  [REVEAL, TOTAL - 0.5, `${EP.name}<small>${EP.why}</small>`, 'top answer', 0.3, 0.4],
  [REVEAL + 3.2, TOTAL - 0.9, 'Try it yourself at ecgstudio.app', 'mid cta', 0.3, 0.4],
];
const ZOOM = 1.0;   // the zoom out at the reveal and back in at the end (s)
const SHRINK = 0.74, ORIGIN_Y = 96, STRIP_MS = 4000;   // the heart in the reveal; the strip's 4 s (25 mm/s)

const OVERLAY_JS = ([STRIP_MS, take, lead]) => {
  const S = window.ECGStudioApp.sim, app = window.ECGStudioApp, M = app.model, dpr = 4, cv = document.createElement('canvas');
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const LI = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'].indexOf(lead);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[LI]]); if (buf.length > 20000) buf.splice(0, 5000); });   // (V1)
  const X0 = 14, X1 = 418, TOP = 288, H = 92, PX = (X1 - X0) / STRIP_MS, MM = PX * 40, BASE = TOP + H * (lead === 'V1' ? 0.42 : 0.74), MV = 10 * MM;
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  window.__overlay = (st) => {
    const now = S.t; g.clearRect(0, 0, 432, 768);
    if (st.vis <= 0) return;
    const a = ease(st.reveal / 0.5) * st.vis; g.globalAlpha = 1;
    // the strip: the last 4 s, scrolling with the simulation, wiped in left to right
    const ws = now - STRIP_MS, xOf = (t) => X0 + (t - ws) * PX, yOf = (v) => BASE - v * MV, edge = ws + STRIP_MS * ease(st.reveal / 0.6);
    g.save(); g.globalAlpha = Math.min(1, st.reveal * 4) * st.vis;
    g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip();
    g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
    const off = ((-ws % 200) + 200) % 200 * PX;
    for (let i = -5, x; (x = X0 + off + i * MM) <= X1 + 1; i++) { if (x < X0 - 1) continue; const k = Math.round((ws + (x - X0) / PX) / 40); g.strokeStyle = k % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = k % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke(); }
    for (let i = -30; i <= 30; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
    g.strokeStyle = '#141414'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); let first = true;
    for (const [t, v] of buf) { if (t < ws || t > edge) continue; const x = xOf(t), y = Math.max(TOP + 2, Math.min(TOP + H - 2, yOf(v))); if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); }
    g.stroke(); g.restore();
    g.globalAlpha = Math.min(1, st.reveal * 4) * st.vis; g.fillStyle = '#5b2430'; g.font = "700 17px 'IBM Plex Sans Condensed'"; g.textAlign = 'left'; g.fillStyle = 'rgba(255,244,245,0.85)'; g.fillRect(X0 + 4, TOP + 4, 26, 22); g.fillStyle = '#5b2430'; g.fillText(lead, X0 + 9, TOP + 20); g.globalAlpha = 1;
    // the blocked branch circled (red), with a small tag
    if (take.ring) {
      let p;
      if (take.ring === 'AP') { const v = new THREE.Vector3(); window.__g3.apMark.getWorldPosition(v); v.project(window.__g3.camera); const rc = document.getElementById('c3d').getBoundingClientRect(); p = { x: rc.left + (v.x + 1) / 2 * rc.width, y: rc.top + (1 - v.y) / 2 * rc.height }; }
      else { const ids = M.csSegments[take.ring]; p = app.screenOf(ids[Math.floor(ids.length * 0.45)]); }
      const r = 19 + 2 * Math.sin(st.reveal * 5);
      g.save(); g.globalAlpha = a; g.strokeStyle = '#ff3b4e'; g.lineWidth = 3; g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 6;
      g.beginPath(); g.arc(p.x, p.y, r * (0.6 + 0.4 * a), 0, Math.PI * 2); g.stroke(); g.shadowColor = 'transparent';
      g.font = "700 15px 'IBM Plex Sans Condensed'"; const msg = take.ringTag, tw = g.measureText(msg).width + 16, tx = p.x + r + 6, ty = p.y - 12;
      g.fillStyle = 'rgba(9,15,22,0.92)'; g.beginPath(); g.roundRect(tx, ty, tw, 24, 7); g.fill(); g.strokeStyle = '#ff3b4e'; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(msg, tx + tw / 2, ty + 17); g.restore();
    }
    if (take.tag) {   // the normal heart named, top left
      g.save(); g.globalAlpha = a; g.font = "700 17px 'IBM Plex Sans Condensed'"; const tw = g.measureText(take.tag).width + 20;
      g.fillStyle = 'rgba(9,15,22,0.92)'; g.beginPath(); g.roundRect(14, 100, tw, 30, 8); g.fill(); g.strokeStyle = '#3dbb7a'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(take.tag, 24, 121); g.restore();
    }
  };
};

async function recordTake(browser, url, take, file) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp && window.__g3, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 17px 'IBM Plex Sans Condensed'", "600 15px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  await pg.evaluate(([heart, rate]) => { const D = window.ECGLearn.data, u = (D.lessons || D).units.find((x) => x.id === 4), l = u.lessons.find((x) => x.id === '4.1');
    l.steps[0] = { kind: 'Set-up', layout: 'A', heart: Object.assign({ view: 'cut', speed: 1, rate, leads: { show: [], vector: false } }, heart), text: ' ' }; window.ECGLearn.start('4.1', 0); }, [take.heart, RATE]);
  await pg.addStyleTag({ content: '#learn .l-top, #learn .l-body, #learn .l-btns, #learn .l-speed, #learn .l-sheet, #learn .l-bar, #learn header { visibility: hidden !important; } #c3d { transform-origin: 216px ' + ORIGIN_Y + 'px; }' });
  await pg.waitForTimeout(1200);
  await pg.evaluate(OVERLAY_JS, [STRIP_MS, { ring: take.ring, ringTag: take.ringTag, tag: take.tag }, EP.lead]);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    // (the conduction system faded in or out before each frame is drawn (cs 0–1): the app sets it only when the cut changes)
    window.__step = (dt, cs) => {
      const G = window.__g3.cs, ap = window.__g3.apMark; G.visible = cs > 0.001;
      if (ap && window.ECGStudioApp.sim.ap) ap.visible = cs > 0.001;   // (the accessory pathway's marker too)
      for (const grp of [G, ap]) if (grp) grp.traverse((o) => { const m = o.material; if (!m || !o.isMesh) return; const u = m.userData; if (u.op0 === undefined) { u.op0 = m.opacity; u.tr0 = m.transparent; u.dw0 = m.depthWrite; }
        if (u.op0 === 0) return; const full = cs > 0.999; m.transparent = full ? u.tr0 : true; m.opacity = u.op0 * (full ? 1 : cs); m.depthWrite = full ? u.dw0 : false; m.needsUpdate = true; }); window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt, cs = 0) => pg.evaluate(([dt, cs]) => window.__step(dt, cs), [dt, cs]);
  for (;;) { const t = await pg.evaluate(() => window.ECGStudioApp.sim.t); if (t > 6000) break; await step(1000 / 32); }   // (settle at 1×, the strip full)
  await pg.evaluate((s) => window.ECGStudioApp.learn.speed(s), SPEED); await step(1000 / 60);
  // align: the video starts LEAD_IN simulated ms before a P wave (both takes alike, so the hearts beat in step)
  const dSim = 1000 / FPS * SPEED;
  const startAt = await pg.evaluate(([lead, P]) => { const S = window.ECGStudioApp.sim; let n = S.nextSinus(); while (n - lead < S.t + 50) n += P; return n - lead; }, [LEAD_IN, PERIOD]);
  for (;;) { const t = await pg.evaluate(() => window.ECGStudioApp.sim.t); if (t >= startAt - dSim / 2) break; await step(Math.min(1000 / 32, (startAt - t) / SPEED)); }
  const t0 = await pg.evaluate(() => window.ECGStudioApp.sim.t);
  console.log(`  ${take.name}: aligned ${Math.round(t0 - startAt)} ms off (simulated)`);
  const cdp = await ctx.newCDPSession(pg), n = Math.round(TOTAL * FPS), clip = { x: 0, y: 0, width: VW, height: HALF, scale: PREVIEW ? 1 : OUT };
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:960:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = 0; f < n; f++) {
    const t = f / FPS, rv = t - REVEAL;
    const k = rv <= 0 ? 0 : Math.max(0, Math.min(1, rv / ZOOM, (TOTAL - t) / ZOOM)), s = 1 - (1 - SHRINK) * k * k * (3 - 2 * k);   // (out at the reveal, back in at the end)
    const kv = Math.max(0, Math.min(1, (k - 0.55) / 0.45)), vis = kv * kv * (3 - 2 * kv);   // (the strips, conduction system and marks: in once the heart has made room, out before it grows back)
    await pg.evaluate((s) => { document.getElementById('c3d').style.transform = s < 1 ? `scale(${s})` : ''; }, s);
    await step(f ? 1000 / FPS : 0, vis);
    await pg.evaluate((st) => window.__overlay(st), { reveal: Math.max(0, rv), vis });
    if (PREVIEW) { if (PREVIEW.some((x) => Math.round(x * FPS) === f)) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(out, `${take.name}-${t.toFixed(2)}.png`), Buffer.from(r.data, 'base64')); } if (f > Math.max(...PREVIEW) * FPS) break; continue; }
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip });
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (f % (FPS * 2) === 0) console.log(`  ${take.name} ${t.toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  await ctx.close();
}

const CAP_CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@600&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; transform: translateX(-50%); width: max-content; max-width: 980px; text-align: center; }
.cap b { display: inline-block; padding: 20px 40px 24px; border-radius: 26px; background: rgba(9,15,22,0.92); font: 700 60px/1.1 'IBM Plex Sans Condensed', sans-serif;
  border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.45); }
.cap b small { display: block; font: 600 32px/1.25 'IBM Plex Sans', sans-serif; color: #dfe7ee; margin-top: 8px; }
.top { top: 40px; } .answer b { border-bottom-color: #3dbb7a; }
.mid { top: 975px; } .mid b { font-size: 50px; } .cta b { border-bottom-color: #f0b429; }
.count { top: 948px; } .count b { width: 150px; height: 150px; padding: 0; border-radius: 50%; display: grid; place-items: center; font-size: 104px; border: 6px solid #ef5b7a; }`;

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const tmp = path.join(root, '.rec-index.html');
  const need = PREVIEW || !SKIP || TAKES.some((tk) => !fs.existsSync(f(`spot-${tk.name}.mp4`)));
  if (need) {
    // (a handle on the 3D scene's groups, for the conduction system: in the recording's copy only)
    fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio')
      .replace('const grp = g3.cs = new THREE.Group();', 'const grp = g3.cs = new THREE.Group(); window.__g3 = g3;'));
    try { for (const tk of TAKES) await recordTake(browser, 'file://' + tmp, tk, f(`spot-${tk.name}.mp4`)); } finally { fs.rmSync(tmp, { force: true }); }
  }
  // the text: one transparent 1080x1920 image each
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  const caps = [];
  for (const [i, [a, b, html, cls, fi, fo]] of TEXT.entries()) {
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CAP_CSS}</style></head><body><div class="cap ${cls}"><b>${html}</b></div></body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const p = f(`.spot-cap${i}.png`); await page.screenshot({ path: p, omitBackground: true }); caps.push([a, b, p, fi, fo]);
  }
  await browser.close();
  if (PREVIEW) {   // stills: the two halves stacked, with the text of that moment
    for (const x of PREVIEW) {
      const tag = x.toFixed(2), on = caps.filter(([a, b]) => x >= a && x < b);
      const al = ([a, b, , fi, fo]) => Math.min(1, fi ? (x - a) / fi : 1, fo ? (b - x) / fo : 1);
      const args = ['-y', '-loglevel', 'error', '-i', f(`top-${tag}.png`), '-i', f(`bottom-${tag}.png`), ...on.flatMap(([, , p]) => ['-i', p])];
      let fc = '[0][1]vstack,scale=1080:1920[v0]'; on.forEach((c, i) => { fc += `;[${i + 2}]format=rgba,colorchannelmixer=aa=${al(c).toFixed(3)}[c${i}];[v${i}][c${i}]overlay=0:0[v${i + 1}]`; });
      execFileSync('ffmpeg', [...args, '-filter_complex', fc, '-map', `[v${on.length}]`, f(`still-${tag}.png`)]);
    }
    for (const [, , p] of caps) fs.rmSync(p, { force: true });
    console.log('stills in', out); return;
  }
  const final = f(`ecgstudio-spot-the-difference-${EPN}.mp4`);
  const args = ['-y', '-loglevel', 'error', '-i', f('spot-top.mp4'), '-i', f('spot-bottom.mp4'), ...caps.flatMap(([, , p]) => ['-loop', '1', '-t', String(TOTAL), '-i', p]),
    '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo'];
  let fc = '[0:v][1:v]vstack[v0]';
  caps.forEach(([a, b, , fi, fo], i) => {
    let src = `[${i + 2}:v]format=rgba`;
    if (fi) src += `,fade=t=in:st=${a.toFixed(3)}:d=${fi}:alpha=1`;
    if (fo) src += `,fade=t=out:st=${(b - fo).toFixed(3)}:d=${fo}:alpha=1`;
    fc += `;${src}[c${i}];[v${i}][c${i}]overlay=0:0:enable='between(t,${a.toFixed(3)},${(b - 0.001).toFixed(3)})'[v${i + 1}]`;
  });
  fc += `;[v${caps.length}]format=yuv420p[v]`;
  execFileSync('ffmpeg', [...args, '-filter_complex', fc, '-map', '[v]', '-map', `${caps.length + 2}:a`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS),
    '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final], { stdio: 'inherit' });
  for (const [, , p] of caps) fs.rmSync(p, { force: true });
  console.log(final, TOTAL + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
