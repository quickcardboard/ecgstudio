// "Name the rhythm from the heart alone": a ~21 s silent portrait quiz (1080x1920, 60 fps) in three rounds. Each round
// shows the course's heart (index.html?learn: the four-chamber cut) running a rhythm, slowed down, with no ECG; then the
// answer: its name in plain words and our standard lead II strip (the same simulation) with coloured lines from the strip
// to the part of the heart that makes it. Round 1 atrial fibrillation (½), round 2 atrial flutter (⅕: one lap of the
// circuit a second), round 3 complete heart block with a junctional escape (½; the atria at 86 and the escape at 36: about
// 2.4 P waves to a QRS, so they march through, not 2:1; the atria under 87 bpm, where the engine's tachycardia Ta wave
// mixes in fast-recovering cells, taSyncApd, and the atria's recovery looked speckled like AF on the heart). Text only: a title over round 1, the round
// card, the answer card, "How many did you get?" over the last answer; a faint ecgstudio.app under the strip; no end
// screen. Each round is its own take (a fresh lesson step injected at recording time; the course is not changed).
//   node tools/promo_rounds.js <outdir>                         (~15 min)
//   ROUNDS_PREVIEW=1.0,4,6.5,10,13,16,20 node tools/promo_rounds.js <outdir>   (stills, times in the whole video)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.');
const PREVIEW = process.env.ROUNDS_PREVIEW ? process.env.ROUNDS_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4;
const TITLE = 1.5;   // the title's time over round 1 (s)
// a round: the lesson step's heart, speed (the app's: 1, 0.5, 0.2, 0.1), the guess and the reveal (s of video), the
// answer card, and the strip's pointers: each a coloured line from a feature of the strip (pick: 'gap', the middle of the
// longest stretch between QRS complexes; 'p', the latest P wave; 'qrs', the latest QRS) to a heart cell
const ROUNDS = [
  { heart: { rate: 80, rhythm: { type: 'af', vr: 100 } }, speed: 0.5, guess: 5.0, reveal: 2.6, ask: 'What rhythm is this?',
    name: 'Atrial fibrillation', why: 'The atria quiver: no P waves, an irregular beat',
    ptrs: [{ pick: 'gap', cell: 'lowra', col: '#ffb020', tag: 'no P waves' }] },
  { heart: { rate: 80, rhythm: { type: 'flutter', vr: 75 } }, speed: 0.2, guess: 3.5, reveal: 2.6, ask: 'What rhythm is this?',
    name: 'Atrial flutter', why: 'One wave going round in circles: sawtooth waves',
    ptrs: [{ pick: 'gap', cell: 'lowra', col: '#ffb020', tag: 'sawtooth' }] },
  { heart: { rate: 86, block: { AVN: 'complete' }, escape: { j: 36 } }, speed: 0.5, guess: 4.5, reveal: 3.6, ask: 'This one\'s hard',
    name: 'Complete heart block', why: 'Nothing gets through: the atria and ventricles beat on their own',
    ptrs: [{ pick: 'p', cell: 'lowra', col: '#ffb020', tag: 'P waves' }, { pick: 'qrs', cell: 'vt', col: '#ef5b7a', tag: 'QRS' }], last: 1.8 },
];
const SITES = { lowra: 1010, laa: 20665, vt: 41680, rv: 10460 };   // (src/learn/strips.json's sites)
const STRIP_MS = 4000;   // the strip: the last 4 s of the simulation (25 mm/s)
const SPEED_WORD = { 1: '', 0.5: '½ speed', 0.2: '⅕ speed', 0.1: '1/10 speed' };
const T0 = []; { let t = 0; for (const r of ROUNDS) { T0.push(t); t += r.guess + r.reveal; } }
const TOTAL = ROUNDS.reduce((s, r) => s + r.guess + r.reveal, 0);

const OVERLAY_JS = ([STRIP_MS, SITES]) => {
  const S = window.ECGStudioApp.sim, app = window.ECGStudioApp, dpr = 4, cv = document.createElement('canvas');
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[1]]); if (buf.length > 20000) buf.splice(0, 5000); });
  const X0 = 14, X1 = 418, TOP = 500, H = 150, PX = (X1 - X0) / STRIP_MS, MM = PX * 40, BASE = TOP + H * 0.62, MV = 10 * MM;
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  // a card in the house style (dark box, pink underline): a big line and an optional small line above it
  const card = (y, big, small, a, size = 24, line = '#ef5b7a', below = '') => {
    if (a <= 0) return; g.save(); g.globalAlpha = a; g.textAlign = 'center';
    g.font = `700 ${size}px 'IBM Plex Sans Condensed', 'Noto Color Emoji'`; const wb = g.measureText(big).width;
    g.font = "600 13px 'IBM Plex Sans'"; const ws = small ? g.measureText(small).width : 0;
    g.font = "600 14px 'IBM Plex Sans'"; const wl = below ? g.measureText(below).width : 0;
    const w = Math.min(416, Math.max(wb, ws, wl) + 34), h = size * 1.1 + (small ? 21 : 0) + (below ? 22 : 0) + 20, x = 216 - w / 2;
    g.translate(0, (1 - a) * 8);
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 16; g.shadowOffsetY = 4;
    g.fillStyle = 'rgba(9,15,22,0.92)'; g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill(); g.shadowColor = 'transparent';
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, 10); g.clip(); g.fillStyle = line; g.fillRect(x, y + h - 3.2, w, 3.2); g.restore();
    let ty = y + 10;
    if (small) { g.font = "600 13px 'IBM Plex Sans'"; g.fillStyle = '#ff8fa5'; g.fillText(small, 216, ty + 12); ty += 21; }
    g.font = `700 ${size}px 'IBM Plex Sans Condensed', 'Noto Color Emoji'`; g.fillStyle = '#fff'; g.fillText(big, 216, ty + size * 0.86);
    if (below) { g.font = "600 14px 'IBM Plex Sans'"; g.fillStyle = '#dfe7ee'; g.fillText(below, 216, ty + size * 1.1 + 17); }
    g.restore();
  };
  window.__overlay = (st) => {
    const now = S.t; g.clearRect(0, 0, 432, 768);
    // the top: the title (round 1), the round card, then the answer
    if (st.title > 0) card(26, 'Name the rhythm from the heart alone', 'From ECG Studio', st.title, 22);
    if (st.ask > 0) card(26, `${st.n}/3 · ${st.askText}`, '', st.ask, 26);
    if (st.ans > 0) {
      card(26, st.name, '', st.ans, 28, '#3dbb7a', st.why);
    }
    if (st.last > 0) card(TOP + H + 14, 'How many did you get? 👇', '', st.last, 24);
    // the speed, small, top right of the heart
    if (st.speed && !st.strip) { g.font = "600 13px 'IBM Plex Sans'"; g.fillStyle = 'rgba(223,231,238,0.75)'; g.textAlign = 'right'; g.fillText(st.speed, 418, 470); }
    // the timer: a thin bar running down while the viewer guesses
    if (st.timer != null) {
      const w = 300, x = 216 - w / 2, y = 572;
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.beginPath(); g.roundRect(x, y, w, 6, 3); g.fill();
      g.fillStyle = '#ef5b7a'; g.beginPath(); g.roundRect(x, y, Math.max(6, w * st.timer), 6, 3); g.fill();
    }
    // the strip (the reveal): wiped in left to right, then scrolling with the simulation
    if (st.strip > 0) {
      const ws = now - STRIP_MS, xOf = (t) => X0 + (t - ws) * PX, yOf = (v) => BASE - v * MV, edge = ws + STRIP_MS * ease(st.strip);
      g.save(); g.globalAlpha = Math.min(1, st.strip * 3);
      g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip();
      g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
      const off = ((-ws % 200) + 200) % 200 * PX;   // (the grid scrolls with the trace)
      for (let i = -5, x; (x = X0 + off + i * MM) <= X1 + 1; i++) { if (x < X0 - 1) continue; const k = Math.round((ws + (x - X0) / PX) / 40); g.strokeStyle = k % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = k % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke(); }
      for (let i = -30; i <= 30; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
      g.strokeStyle = '#141414'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath(); let first = true;
      for (const [t, v] of buf) { if (t < ws || t > edge) continue; const x = xOf(t), y = Math.max(TOP + 2, Math.min(TOP + H - 2, yOf(v))); if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y); }
      g.stroke(); g.restore();
      g.fillStyle = '#5b2430'; g.font = "700 18px 'IBM Plex Sans Condensed'"; g.textAlign = 'left'; g.globalAlpha = Math.min(1, st.strip * 3); g.fillText('II', X0 + 10, TOP + 22); g.globalAlpha = 1;
      // the pointers: a coloured line from the strip's feature up to the heart, a dot at each end and a small tag
      const vent = S.log.vent.filter((b) => b.on > ws + 40 && b.on < now - 60).map((b) => b.on);
      const atr = (S.log.atrial || []).filter((b) => b.on > ws + 40 && b.on < now - 60).map((b) => b.on);
      // (each feature chosen once, when the strip comes in, then carried along as the strip scrolls: chosen toward the
      // right so it stays on the strip to the end; the QRS at least 700 ms from the P so the tags do not overlap)
      const near = (xs, u) => xs.length ? xs.reduce((a, b) => Math.abs(b - ws - u * STRIP_MS) < Math.abs(a - ws - u * STRIP_MS) ? b : a) : null;
      const picks = (window.__picks = window.__picks || {})[st.n] || (window.__picks[st.n] = []);
      st.ptrs.forEach((p, i) => {
        if (picks[i] !== undefined) return;
        if (p.pick === 'p') { const c = atr.filter((a) => !vent.some((v) => Math.abs(a + 45 - v - 40) < 180)); const a = near(c, 0.72); picks[i] = a == null ? null : a + 45; }
        else if (p.pick === 'qrs') { const other = picks[st.ptrs.findIndex((q) => q.pick === 'p')]; const v = near(vent.filter((x) => other == null || Math.abs(x + 40 - other) > 700), 0.88); picks[i] = v == null ? null : v + 40; }
        else { const m = []; for (let k = 1; k < vent.length; k++) m.push((vent[k - 1] + vent[k]) / 2 + 60); picks[i] = near(m, 0.8); }   // (between two QRS complexes)
      });
      for (const [i, p] of st.ptrs.entries()) {
        const t = picks[i];
        if (t == null) continue;
        const a = Math.max(0, Math.min(1, (st.strip - 0.55) / 0.3)); if (a <= 0) continue;
        if (xOf(t) < X0 + 6) continue;   // (scrolled off)
        const sx = xOf(t), sy = TOP - 3, h = app.screenOf(SITES[p.cell]), dx = h.x, dy = h.y;
        g.save(); g.globalAlpha = a; g.strokeStyle = p.col; g.lineWidth = 2.4; g.lineCap = 'round';
        const k = ease(a); g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + (dx - sx) * k, sy + (dy - sy) * k); g.stroke();
        g.fillStyle = p.col; for (const [x, y] of [[sx, sy], [dx, dy]]) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
        g.font = "700 15px 'IBM Plex Sans Condensed'"; const tw = g.measureText(p.tag).width + 16, tx = Math.min(Math.max(sx - tw / 2, 8), 424 - tw), ty = sy - 34;
        g.fillStyle = 'rgba(9,15,22,0.92)'; g.beginPath(); g.roundRect(tx, ty, tw, 24, 7); g.fill(); g.strokeStyle = p.col; g.lineWidth = 1.8; g.stroke();
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(p.tag, tx + tw / 2, ty + 17); g.restore();
      }
    }
    // the legend: what the heart's colours mean
    { const items = [['#3f6fe0', 'depolarization'], ['#3dbb7a', 'repolarization'], ['#f2a7b8', 'resting']];
      g.font = "600 13px 'IBM Plex Sans'"; const gap = 18, ws2 = items.map(([, l]) => 16 + g.measureText(l).width), tot = ws2.reduce((a, b) => a + b, 0) + gap * 2;
      let x = 216 - tot / 2; const y = 726; g.textAlign = 'left';
      items.forEach(([c, l], i) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y - 10, 11, 11, 3); g.fill(); g.fillStyle = '#dfe7ee'; g.fillText(l, x + 16, y); x += ws2[i] + gap; }); }
    // the site, faint, at the bottom
    g.font = "600 13px 'IBM Plex Sans'"; g.fillStyle = 'rgba(223,231,238,0.42)'; g.textAlign = 'center'; g.fillText('ecgstudio.app', 216, 752);
  };
};

async function recordRound(browser, url, ri, ff) {
  const R = ROUNDS[ri];
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker');
  await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 17px 'IBM Plex Sans Condensed'", "600 15px 'IBM Plex Sans'", "16px 'Noto Color Emoji'"].map((f) => document.fonts.load(f, '👇'))));
  // the step: the four-chamber cut, no lead axes, the round's rhythm at 1× while it settles (then the round's speed)
  await pg.evaluate((heart) => { const D = window.ECGLearn.data, u = (D.lessons || D).units.find((x) => x.id === 4), l = u.lessons.find((x) => x.id === '4.1');
    l.steps[0] = { kind: 'Set-up', layout: 'A', heart: Object.assign({ view: 'cut', speed: 1, leads: { show: [], vector: false } }, heart), text: ' ' }; window.ECGLearn.start('4.1', 0); }, R.heart);
  await pg.addStyleTag({ content: '#learn .l-top, #learn .l-body, #learn .l-btns, #learn .l-speed, #learn .l-sheet, #learn .l-bar, #learn header { visibility: hidden !important; } #c3d { transform: translateY(44px) scale(1.38); transform-origin: 216px 232px; }' });
  await pg.waitForTimeout(1200);
  await pg.evaluate(OVERLAY_JS, [STRIP_MS, SITES]);
  await pg.evaluate(() => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t;
    window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
  });
  const step = (dt) => pg.evaluate((dt) => window.__step(dt), dt);
  // settle: 9 s of simulation at 1× (the rhythm under way, the strip's 5 s full), then the round's speed
  for (;;) { const t = await pg.evaluate(() => window.ECGStudioApp.sim.t); if (t > 9000) break; await step(1000 / 32); }
  await pg.evaluate((s) => window.ECGStudioApp.learn.speed(s), R.speed); await step(1000 / 60);
  const cdp = await ctx.newCDPSession(pg), n = Math.round((R.guess + R.reveal) * FPS), clip = { x: 0, y: 0, width: VW, height: VH, scale: PREVIEW ? 1 : OUT };
  for (let f = 0; f < n; f++) {
    const t = f / FPS, T = T0[ri] + t, end = R.guess + R.reveal;
    if (f) await step(1000 / FPS);
    const titleOn = ri === 0 ? TITLE : 0;
    const st = {
      n: ri + 1, askText: R.ask, name: R.name, why: R.why, ptrs: R.ptrs, speed: SPEED_WORD[R.speed],
      title: ri === 0 ? Math.max(0, Math.min(1, (titleOn - t) / 0.2)) : 0,
      ask: t >= R.guess ? 0 : ri === 0 ? Math.max(0, Math.min(1, (t - titleOn) / 0.2)) : 1,
      timer: t >= titleOn && t < R.guess ? 1 - (t - titleOn) / (R.guess - titleOn) : null,
      ans: t >= R.guess ? Math.min(1, (t - R.guess) / 0.2) : 0,
      strip: t >= R.guess ? Math.min(1, (t - R.guess) / 0.7) : 0,
      last: R.last && t >= end - R.last ? Math.min(1, (t - end + R.last) / 0.2) : 0,
    };
    await pg.evaluate((s) => window.__overlay(s), st);
    if (PREVIEW) {
      if (PREVIEW.some((x) => Math.round(x * FPS) === Math.round(T * FPS))) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip }); fs.writeFileSync(path.join(out, `still-${T.toFixed(2)}.png`), Buffer.from(r.data, 'base64')); }
      if (!PREVIEW.some((x) => x > T && x < T0[ri] + end)) break;
      continue;
    }
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, clip });
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res));
    if (f % (FPS * 2) === 0) console.log(`  round ${ri + 1} ${t.toFixed(1)} s`);
  }
  await ctx.close();
}

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const f = (n) => path.join(out, n);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const tmp = path.join(root, '.rec-index.html');
  fs.writeFileSync(tmp, fs.readFileSync(path.join(root, 'index.html'), 'utf8')
    .split('Math.min(1.5, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio').split('Math.min(2, window.devicePixelRatio').join('Math.min(4, window.devicePixelRatio'));
  const take = f('rounds-take.mp4');
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), take], { stdio: ['pipe', 'inherit', 'inherit'] });
  try {
    for (let i = 0; i < ROUNDS.length; i++) {
      if (PREVIEW && !PREVIEW.some((x) => x >= T0[i] && x < T0[i] + ROUNDS[i].guess + ROUNDS[i].reveal)) continue;
      await recordRound(browser, 'file://' + tmp, i, ff);
    }
  } finally { fs.rmSync(tmp, { force: true }); }
  await browser.close();
  if (PREVIEW) { console.log('stills in', out); return; }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  const final = f('ecgstudio-name-the-rhythm.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', take, '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo',
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-t', String(TOTAL), '-movflags', '+faststart', final], { stdio: 'inherit' });
  fs.rmSync(take, { force: true });
  console.log(final, TOTAL.toFixed(1) + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
