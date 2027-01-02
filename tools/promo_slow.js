// The "slowed down 10×" series, second layout (LBBB, PVC, atrial flutter): silent portrait loops (1080x1920, 60 fps) of the
// course's heart (index.html?learn: the four-chamber cut) at 1/10 speed over a lead II sweep one loop wide, with labels in
// plain words. After promo_beat.js (one heartbeat, WPW) and promo_avnrt.js; new here: everything that must be read keeps
// clear of TikTok's own controls (SAFE: its tabs at the top, the buttons on the right, the caption at the bottom), and the
// trace is scaled to its strip, so no wave is cut off. Each loop is a whole number of cycles of the simulation.
//   node tools/promo_slow.js <outdir> --v lbbb|pvc|skip|flutter|afib|afibfun [--lead III] [--skip-take]
//   SLOW_PREVIEW=0.5,2,4 node tools/promo_slow.js <outdir> --v lbbb     (stills, with the title; SLOW_SAFE=1 shades SAFE)
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || '.'), SKIP = process.argv.includes('--skip-take');
const VARIANT = process.argv.find((a, i) => process.argv[i - 1] === '--v') || 'lbbb';
const PREVIEW = process.env.SLOW_PREVIEW ? process.env.SLOW_PREVIEW.split(',').map(Number) : null;
const FPS = 60, VW = 432, VH = 768, OUT = 2.5, DSF = 4, RATE = 80;
const SAFE = { top: 130, right: 140, rightFrom: 800, bottom: 370 };   // (px of 1080x1920; estimated from TikTok's app)
const BAND = 'drawbox=x=0:y=0:w=1080:h=132:color=0x141f2c:t=fill';   // (the course's header strip, darker than the 3D view: painted over)
const TITLE_TOP = 170;   // px (promo_beat.js: 40, under TikTok's tabs)
const HEART = 'translate(-14px, 12px) scale(0.92)';   // the 3D view moved down and in, under the title
const LH = require(path.join(root, 'src/engine.js')), json = JSON.parse(fs.readFileSync(path.join(root, 'src/anatomy.json'), 'utf8')), ho = LH.hypertrophyOptions({});
const AN = new LH.Anatomy(json, ho.anatomy);
const RA = Array.from({ length: AN.n }, (_, c) => c).filter((c) => AN.label[c] === LH.LAB.RA);
const PVC_SITE = JSON.parse(fs.readFileSync(path.join(root, 'src/learn/strips.json'), 'utf8')).sites.lvfree, PVC_AT = 530;   // (the course's PVC site; ms after the P wave, the last T wave over)
const ORANGE = '#ffb020', PINK = '#ef5b7a', GREEN = '#3dbb7a', CYAN = '#38c6e8', GREY = '#9bb0c3', VIOLET = '#b58cff', RED = '#ff4d4d';
// lead: ms of simulation before the loop's zero; waves: { from, to, at (its line on the strip), name, text, col, lab [x, row] };
// marks: crosses on the heart; rule: [text, from, to]. Times in ms after zero, measured on the app's heart (LBBB and PVC:
// the P wave's start; flutter: the start of lap 1, filled in from the running circuit)
let V = {
  lbbb: { title: 'LBBB, slowed down 10×', lead: 150, ghost: true, heart: { block: { LBB: 'complete', LAF: 'complete', LPF: 'complete' }, leads: { show: ['II'] } }, cycle: 60000 / RATE,
    waves: [{ from: 0, to: 106, at: 53, name: 'P', text: 'the atria fire', col: ORANGE, lab: [82, 0] }, { from: 143, to: 206, at: 166, name: 'Right side', text: 'on time', col: CYAN, lab: [90, 1] },
      { from: 206, to: 267, at: 240, name: 'Left side', text: 'fires late', col: PINK, lab: [285, 0] }, { from: 267, to: 480, at: 400, name: 'T', text: 'recovery', col: GREEN, lab: [310, 1] }],
    marks: [['LBB', 'LBBB', -58, 36], ['LAF', 'LAFB', 22, -34], ['LPF', 'LPFB', 6, 36]], rule: ['Left side blocked = wide QRS', 500, 588], stills: '0,1.9,3.3,3.9,7' },
  pvc: { title: 'PVC, slowed down 10×', lead: 120, heart: { leads: { show: ['II'] } }, cycle: null,
    waves: [{ from: 0, to: 213, at: 173, name: 'Normal beat', text: '', col: GREEN, lab: [70, 0] }, { from: PVC_AT, to: PVC_AT + 177, at: PVC_AT + 80, name: 'PVC', text: 'starts in the ventricle', col: PINK, lab: [270, 0], cell: PVC_SITE },
      { from: PVC_AT + 169, to: PVC_AT + 306, at: PVC_AT + 235, name: '', text: 'the atria fire backwards', col: ORANGE, lab: [110, 1] }, { from: PVC_AT + 420, to: 1370, at: 1160, name: '', text: 'then a pause', col: GREY, lab: [298, 1] }],
    rule: ['Early + wide + a pause = PVC', PVC_AT + 520, 1362], stills: '0,2.9,7.2,8.6,12' },
  flutter: { title: 'Atrial flutter, slowed down 10×', lead: 0, heart: { rhythm: { type: 'flutter', vr: 75 }, leads: { show: [], vector: false } }, cycle: null, laps: 4, waves: [], stills: '0.8,3,5.2,7,8' },
  // the PVC asked as a question: it opens on the extra beat already spreading (zero: the PVC; `sweep`: the strip still reads
  // normal beat, PVC, pause from left to right, so the pen starts part of the way along), one caption at a time (say: name, text, from, to)
  skip: { title: 'Why does your heart skip a beat?', small: 'From ECG Studio · slowed down 5×', lead: -55, slow: 0.2, sweep: PVC_AT + 120, view: 'translate(-16px, 41px) scale(1.04)', heart: { leads: { show: ['II'] } }, cycle: null, waves: [],
    sect: [{ from: -PVC_AT, to: 213 - PVC_AT, col: GREEN }, { from: 0, to: 177, col: PINK }, { from: 420, to: 836, col: '#f0b429' }],
    say: [['An extra beat', 'fires early', -45, 285, PINK, 1], ['Then a pause', 'That’s the “skip”', 300, 545, '#f0b429', 2], ['Some feel a skip,', 'some feel palpitation.', 560, 945, '#f0b429', 2], ['Then', 'back to normal', 955, 1430, GREEN, 0]], stills: '0,0.6,2.2,3.9,5.6' },
  // Christmas: red for the blue, the resting heart snow white, 5× slower; `at`: where in the seeded run (ms) the loop begins; no loop in AF itself, so the
  // end is cross-faded into the start (FADE s), the sweep's pen being at the same place in both
  afib: { title: 'AFib, Christmas edition', small: 'From ECG Studio · slowed down 5×', lead: 40, slow: 0.2, xmas: true, fade: 0.7, at: 15351, heart: { rhythm: { type: 'af', vr: 100 }, leads: { show: [], vector: false } }, cycle: 2600, waves: [],
    rule: ['No P waves + uneven gaps = AFib', -1e6, 1e6], say: [['The atria', 'flicker like Christmas lights'], ['No P waves', 'just a shaky line'], ['Uneven gaps', 'between the beats']], stills: '2,6,10' },
}[VARIANT === 'afibfun' ? 'afib' : VARIANT];
// the same AFib as a joke for colleagues (a group chat, not TikTok: the title may sit higher): a Santa hat, the gaps read as ho ho ho
if (VARIANT === 'afibfun') Object.assign(V, { title: 'An irregularly irregular Christmas', small: 'Season’s greetings', titleTop: 56, crop: [966, 1600], fun: true, rule: ['Diagnosis: Holiday Heart', -1e6, 1e6],
  say: [['Atria:', 'had the mulled wine'], ['AV node:', 'the only one on call'], ['Ventricles:', 'just trying to keep up'], ['Plan:', 'rate control in January']], stills: '1.5,5,8,12' });
if (!V) throw new Error('no variant ' + VARIANT);
V.cell = PVC_SITE;
const LINES = (process.argv.find((a, i) => process.argv[i - 1] === '--title') || '').split('|').filter(Boolean).length ? process.argv[process.argv.indexOf('--title') + 1].split('|') : null;   // (--title "Line one|Line two": another title, not kept in the code)
const SPEED = V.slow || 0.1, CROP = V.crop ? `,crop=${V.crop[0]}:${V.crop[1]}:0:0` : '';   // (crop: the space kept for TikTok's buttons and caption cut away)
V.leadName = process.argv.find((a, i) => process.argv[i - 1] === '--lead') || 'II'; V.leadNo = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'].indexOf(V.leadName); if (V.leadNo < 0 || V.leadNo !== 1 && VARIANT !== 'flutter') throw new Error('--lead: a limb lead, flutter only');

const OVERLAY_JS = ([V, GHOST, RA_]) => {
  const RA = new Set(RA_);
  const app = window.ECGStudioApp, S = app.sim, M = app.model, dpr = 4, cv = document.createElement('canvas'), sm = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  cv.width = 432 * dpr; cv.height = 768 * dpr; cv.style.cssText = 'position:fixed;left:0;top:0;width:432px;height:768px;z-index:2147483646;pointer-events:none';
  document.body.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const buf = []; S.onSample((t, v) => { buf.push([t, v[V.leadNo]]); if (buf.length > 16000) buf.splice(0, 4000); });
  const X0 = 14, X1 = 372, LOW = V.laps || V.xmas || V.sweep, TOP = LOW ? 466 : 476, H = 612 - TOP, ROW0 = LOW ? 438 : 398, ROWH = 39, TAB = V.sweep ? 0 : LOW ? 28 : 0, FOOT = V.sweep ? 0 : LOW ? 18 : 0;   // (flutter: the laps' names along the top of the strip, II at its foot)   // (inside SAFE: up to x 940 and y 1530 of the video)
  const NAME = "700 18px 'IBM Plex Sans Condensed'", BODY = "600 14.5px 'IBM Plex Sans'";
  const box = (x, y, name, text, col, a, solid) => {
    g.font = NAME; const w1 = name ? g.measureText(name + (text ? ' ' : '')).width : 0; g.font = BODY; const w2 = text ? g.measureText(text).width : 0, tw = w1 + w2 + 20, bx = Math.min(Math.max(x - tw / 2, 10), 374 - tw);
    g.globalAlpha = a; g.fillStyle = solid ? col : 'rgba(11,19,26,0.94)'; g.beginPath(); g.roundRect(bx, y - 17, tw, 31, 9); g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); g.textAlign = 'left';
    if (name) { g.font = NAME; g.fillStyle = solid ? '#fff' : col; g.fillText(name, bx + 10, y + 5); } if (text) { g.font = BODY; g.fillStyle = '#fff'; g.fillText(text, bx + 10 + w1, y + 4); } g.globalAlpha = 1; return { bx, tw };
  };
  const cross = (p, r, a) => { for (const [c, w] of [['#fff', 7.5], ['#e5202f', 4.6]]) { g.globalAlpha = a; g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(p.x - r, p.y - r); g.lineTo(p.x + r, p.y + r); g.moveTo(p.x + r, p.y - r); g.lineTo(p.x - r, p.y + r); g.stroke(); } g.lineCap = 'butt'; g.globalAlpha = 1; };
  const at = (x, y, z) => { const p = new window.THREE.Vector3(x, y, z).applyMatrix4(window.__g3.inner.matrixWorld).project(window.__g3.camera), r = document.getElementById('c3d').getBoundingClientRect(); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }; };
  const FLAKES = Array.from({ length: 11 }, (_, i) => ({ x: (i * 0.618 * 432 + 24) % 432, y: i * 256 / 11, r: 1.3 + (i * 7 % 5) * 0.45, a: 0.35 + (i % 3) * 0.15, p: i * 0.37 }));
  window.__buf = () => buf;
  let scale = null, ring = null;
  // flutter's path as seen: along the right atrium's cut wall, up the septum, over the roof, down the side wall and back
  // along the floor (the isthmus). When the wave is where was measured on the cells within 8 mm of the cut (PATH: the angle
  // round the chamber's middle on screen, and the part of the lap; smoothed, as the side wall and the floor fire almost together: within 0.13 of a lap of the measured moments there, 0.03 elsewhere); the roof's moment
  // sets the clock. Returns the difference, sector by sector
  const PATH = [[11, 0.13], [-11, 0.15], [-34, 0.21], [-56, 0.32], [-79, 0.44], [-101, 0.61], [-124, 0.76], [-146, 0.88], [-169, 0.94], [-191, 0.97], [-214, 0.99], [-236, 1.01], [-259, 1.03], [-349, 1.13]];
  window.__ringPath = (from, cl) => {
    const g3 = window.__g3, k = g3.inner.matrixWorld.getMaxScaleOnAxis(), rim = [...RA].filter((c) => { const d = g3.plane.distanceToPoint(new window.THREE.Vector3(M.x[c], M.y[c], M.z[c]).applyMatrix4(g3.inner.matrixWorld)) / k; return d > 0 && d < 8 && S.tAct[c] > from - 1; }).map((c) => ({ ...at(M.x[c], M.y[c], M.z[c]), a: (S.tAct[c] - from) / cl * 2 * Math.PI }));
    const xs = rim.map((c) => c.x), ys = rim.map((c) => c.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, sec = Array.from({ length: 16 }, () => ({ c: 0, s: 0, n: 0, x: 0, y: 0 }));
    for (const c of rim) { const b = sec[Math.floor((Math.atan2(c.y - cy, c.x - cx) / (2 * Math.PI) + 1) * 16) % 16]; b.c += Math.cos(c.a); b.s += Math.sin(c.a); b.n++; b.x += c.x; b.y += c.y; }
    const secOf = (ang) => sec[Math.floor((((ang % 360) + 360) % 360) / 22.5) % 16], phOf = (b) => ((Math.atan2(b.s, b.c) / (2 * Math.PI)) + 1) % 1, off = phOf(secOf(-79)) - 0.44, pts = PATH.slice(0, -1).map(([ang, ph]) => ({ ang, ph, b: secOf(ang) })).filter((p) => p.b.n > 4);
    ring = pts.map((p) => ({ ph: p.ph + off, x: p.b.x / p.b.n, y: p.b.y / p.b.n }));
    return { mid: [Math.round(cx), Math.round(cy)], diff: pts.map((p) => { const d = ((phOf(p.b) - p.ph - off + 1.5) % 1 + 1) % 1 - 0.5; return p.ang + ':' + d.toFixed(2); }).join(' ') };
  };
  window.__overlay = (st) => {
    const now = S.t, C = st.cycle, s0 = st.zero - (V.sweep || V.lead), ws = V.sweep ? s0 + Math.floor((now - s0) / C) * C : s0, WIN = C, PX = (X1 - X0) / WIN, MM = PX * 40, xOf = (t) => X0 + (((t - ws) % WIN) + WIN) % WIN * PX, ph = now - st.zero;
    if (!scale) { let lo = 0, hi = 0; for (const [t, v] of buf) if (t > now - WIN) { lo = Math.min(lo, v); hi = Math.max(hi, v); } for (const [, v] of GHOST || []) { lo = Math.min(lo, v); hi = Math.max(hi, v); } const h = H - TAB - FOOT, k = Math.min((h - (TAB ? 14 : 30)) / (hi - lo), 62); scale = { k, base: TOP + TAB + h / 2 + (hi + lo) / 2 * k }; }
    const BASE = scale.base, yOf = (v) => BASE - v * scale.k, sect = V.laps ? st.laps : V.waves;
    const rl = st.rule, ra = rl ? sm(Math.min((ph - rl[1]) / 25, (rl[2] - ph) / 25)) : 0, dim = LOW ? 1 : 1 - ra;   // (the rule takes the labels' place)
    g.clearRect(0, 0, 432, 768);
    if (V.xmas) for (const f of FLAKES) for (let c = 0; c < 3; c++) {   // (snow, slow, a third of the screen per loop; it fades out in front of the heart)
      const u = ph / C, y = (f.y + (c + u) * 256) % 768, x = f.x + 9 * Math.sin(2 * Math.PI * (u + f.p)), e = Math.hypot((x - 199) / 138, (y - 262) / 136); g.globalAlpha = f.a * sm((e - 1) / 0.25) * sm((y - 54) / 40); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, f.r, 0, 7); g.fill(); g.globalAlpha = 1; }
    g.save(); g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip(); g.fillStyle = '#fff4f5'; g.fillRect(X0, TOP, X1 - X0, H);
    for (let i = 0, x; (x = X0 + i * MM) <= X1 + 1; i++) { if (MM < 5 && i % 5 && MM < 3) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(x, TOP); g.lineTo(x, TOP + H); g.stroke(); }
    for (let i = -60; i <= 60; i++) { const y = BASE + i * MM; if (y < TOP || y > TOP + H) continue; g.strokeStyle = i % 5 ? '#f6c9d1' : '#eb8d9f'; g.lineWidth = i % 5 ? 0.6 : 1.2; g.beginPath(); g.moveTo(X0, y); g.lineTo(X1, y); g.stroke(); }
    const lit = (from) => ph < from ? 0.32 + 0.68 * (1 - sm(ph + V.lead > 0 ? (ph + V.lead) / Math.max(40, Math.min(110, from + V.lead)) : 0)) : 0.32 + 0.68 * sm(Math.min(1, (ph - from) / 22) + (1 - sm((ph + V.lead) / Math.max(40, Math.min(110, from + V.lead)))));
    for (const w of sect) { g.fillStyle = w.col; g.globalAlpha = V.laps ? 0.14 + 0.2 * lit(w.from) : 0.06 + 0.13 * lit(w.from); const a = xOf(st.zero + w.from); g.fillRect(a, TOP, (w.to - w.from) * PX, H); g.globalAlpha = 1; }
    const say = V.sweep ? V.say.map((w) => { const d = w[3] > C - 50 ? ph : ph > C - 50 ? ph - C : ph; return sm(Math.min((d - w[2]) / 35, (w[3] - d) / 35)); }) : [];   // (how much each caption shows; the first comes in just before the loop's end, so it is there on the first frame)
    if (V.sweep) for (const [i, w] of V.sect.entries()) { const on = i === 0 ? say[3] : i === 1 ? say[0] : Math.max(say[1], say[2]); g.globalAlpha = 0.1 + 0.22 * on; g.fillStyle = w.col; g.fillRect(xOf(st.zero + w.from), TOP, (w.to - w.from) * PX, H); g.globalAlpha = 1; }
    // AFib: each gap between two beats its own section, red and green in turn, as wide as it lasted; its length counting up
    if (V.xmas) { const E = 10 / PX; g.textAlign = 'center'; for (const [lo, hi, off] of [[ws, now, 0], [now - WIN + E, ws, WIN]]) { const B = off ? V.own.B.map((b) => b - WIN) : S.log.vent.map((v) => v.on); B.forEach((b, i) => {
      const e = B[i + 1] || 1e9, a = Math.max(b, lo), z = Math.min(e, hi); if (z <= a) return; const col = i % 2 ? '#d3222f' : '#16934a', x = X0 + (a - ws + off) * PX, w = (z - a) * PX; g.fillStyle = col; g.globalAlpha = 0.17; g.fillRect(x, TOP, w, H); g.globalAlpha = 1; g.fillRect(x, TOP, w, TAB - 3);
      const sw = off ? ws - WIN : ws; if (b < sw || e < 1e9 && e > sw + WIN || w < 40) return; g.fillStyle = '#fff'; g.font = NAME; const txt = V.fun ? (z - b < 450 ? 'ho' : z - b < 800 ? 'ho ho' : 'ho ho ho') : ((z - b) / 1000).toFixed(1) + ' s'; if (g.measureText(txt).width + 6 < w) g.fillText(txt, x + w / 2, TOP + 19); }); } g.globalAlpha = 1; }
    if (GHOST) { g.save(); g.strokeStyle = 'rgba(90,100,115,0.6)'; g.lineWidth = 2; g.setLineDash([5, 4]); g.beginPath(); GHOST.forEach(([d, v], i) => { const x = X0 + (d + V.lead) * PX; i ? g.lineTo(x, yOf(v)) : g.moveTo(x, yOf(v)); }); g.stroke(); g.setLineDash([]); g.restore(); }
    g.strokeStyle = '#141414'; g.lineWidth = 2.4; g.lineJoin = 'round'; const ERASE = 10 / PX;
    for (const [lo, hi, off] of [[ws, now, 0], [now - WIN + ERASE, ws - 1, WIN]]) { if (hi <= lo) continue; g.beginPath(); let f = true; for (const [t0, v] of off && V.own ? V.own.tr : buf) { const t = off && V.own ? t0 - WIN : t0; if (t < lo || t > hi) continue; const x = X0 + (t - ws + off) * PX; f ? g.moveTo(x, yOf(v)) : g.lineTo(x, yOf(v)); f = false; } g.stroke(); }
    g.fillStyle = 'rgba(194,48,79,0.4)'; g.fillRect(xOf(now) - 1, TOP, 3, H); g.restore();
    g.fillStyle = '#5b2430'; g.font = NAME; g.textAlign = 'left'; g.fillText(V.leadName, X0 + 9, LOW && !V.sweep ? TOP + H - 8 : TOP + 21);
    if (GHOST) { g.font = "600 12.5px 'IBM Plex Sans'"; g.fillStyle = '#5a6473'; g.textAlign = 'right'; g.fillText('- - normal beat', X1 - 9, TOP + H - 9); }
    // the labels' lines, then the labels
    if (!V.laps) for (const pass of [0, 1]) for (const w of V.waves) {
      const [lx, row] = w.lab, ly = ROW0 + row * ROWH, a = lit(w.from) * dim; if (a < 0.01) continue; g.font = NAME; const w1 = w.name ? g.measureText(w.name + ' ').width : 0; g.font = BODY; const tw = w1 + g.measureText(w.text).width + 20, bx = Math.min(Math.max(lx - tw / 2, 10), 374 - tw), xw = xOf(st.zero + w.at);
      if (pass) { box(lx, ly, w.name, w.text, w.col, a); continue; }
      const sx = Math.min(Math.max(xw, bx + 12), bx + tw - 12), my = TOP - 14 + (row ? 0 : -4); g.globalAlpha = a; g.strokeStyle = w.col; g.lineWidth = 2.2; g.beginPath(); g.moveTo(sx, ly + 14); g.lineTo(sx, my); g.lineTo(xw, my); g.lineTo(xw, TOP - 3); g.stroke(); g.fillStyle = w.col; g.beginPath(); g.arc(xw, TOP - 3, 3.5, 0, 7); g.fill();
      if (w.cell !== undefined && ph >= w.from - 12 && ph < rl[1] + 25) { const p = app.screenOf(w.cell), u = (ph - w.from) / 60; g.beginPath(); g.moveTo(Math.min(bx + tw - 14, p.x), ly - 17); g.lineTo(p.x, p.y + 8); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, 7, 0, 7); g.fill(); g.fillStyle = w.col; g.beginPath(); g.arc(p.x, p.y, 5, 0, 7); g.fill(); if (u > 0 && u < 1) { g.globalAlpha = 1 - u; g.lineWidth = 3; g.beginPath(); g.arc(p.x, p.y, 7 + u * 34, 0, 7); g.stroke(); } }
      g.globalAlpha = 1;
    }
    // one caption at a time, larger than the other videos' labels, with a line down to its part of the strip; where the extra beat starts
    if (V.sweep) {
      const dd = ph > C - 50 ? ph - C : ph; if (dd > -10 && dd < 285) { const p = app.screenOf(V.cell), u = dd / 90, a = sm(Math.min((dd + 10) / 12, (285 - dd) / 40)); g.globalAlpha = a; g.fillStyle = '#fff'; g.beginPath(); g.arc(p.x, p.y, 8, 0, 7); g.fill(); g.fillStyle = V.sect[1].col; g.beginPath(); g.arc(p.x, p.y, 5.6, 0, 7); g.fill(); if (u > 0 && u < 1) { g.globalAlpha = 1 - u; g.strokeStyle = V.sect[1].col; g.lineWidth = 3; g.beginPath(); g.arc(p.x, p.y, 8 + u * 36, 0, 7); g.stroke(); } g.globalAlpha = 1; }
      V.say.forEach((w, i) => { const a = say[i]; if (a < 0.01) return; let F1, F2, w1, tw; for (let k = 1; k > 0.6; k -= 0.02) { F1 = `700 ${24 * k}px 'IBM Plex Sans Condensed'`; F2 = `600 ${20 * k}px 'IBM Plex Sans'`; g.font = F1; w1 = g.measureText(w[0] + ' ').width + 2; g.font = F2; tw = w1 + g.measureText(w[1]).width + 30; if (tw <= 358) break; }   // (a long caption a little smaller, to fit)
        const c = V.sect[w[5]], xs = xOf(st.zero + (c.from + c.to) / 2), bx = Math.min(Math.max(xs - tw / 2, 14), 372 - tw), y = 417;
        g.globalAlpha = a; g.strokeStyle = w[4]; g.lineWidth = 2.5; g.beginPath(); g.moveTo(xs, y + 38); g.lineTo(xs, TOP - 1); g.stroke(); g.fillStyle = 'rgba(11,19,26,0.95)'; g.beginPath(); g.roundRect(bx, y, tw, 39, 12); g.fill(); g.stroke();
        g.textAlign = 'left'; g.font = F1; g.fillStyle = w[4]; g.fillText(w[0], bx + 15, y + 27); g.font = F2; g.fillStyle = '#fff'; g.fillText(w[1], bx + 15 + w1, y + 26.5); g.globalAlpha = 1; });
    }
    // the blocked bundle and branches
    for (const [seg, name, dx, dy] of V.marks || []) { const s = M.csSegments[seg], p = app.screenOf(s[Math.floor(s.length * { LBB: 0.4, LAF: 0.7, LPF: 0.6 }[seg])]); g.strokeStyle = '#fff'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + dx, p.y + dy); g.stroke(); cross(p, 6, 1); box(p.x + dx, p.y + dy, name, '', '#e5202f', 1, true); }
    // flutter: the path with the wave's head on it, the laps, and what the AV node does with each
    if (V.laps && ring) {
      const lap = Math.max(0, Math.min(3, Math.floor(ph / (C / 4)))), n = ring.length, q = (u) => { u = ((u - ring[0].ph) % 1 + 1) % 1 + ring[0].ph; let i = n - 1; while (i > 0 && ring[i].ph > u) i--; const a = ring[i], b = ring[(i + 1) % n], bp = i === n - 1 ? b.ph + 1 : b.ph, f = (u - a.ph) / (bp - a.ph); return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; };
      const S1 = Array.from({ length: 145 }, (_, k) => { let x = 0, y = 0; for (let j = -6; j <= 6; j++) { const p = q((k + j) / 144); x += p.x; y += p.y; } return { x: x / 13, y: y / 13 }; }), qs = (u) => S1[Math.round((((u % 1) + 1) % 1) * 144)];
      const u0 = ((now - st.ringFrom) / (C / 4)) % 1;
      for (const [c, w] of [['rgba(0,0,0,0.55)', 8], ['#ffe14d', 4]]) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.setLineDash([9, 10]); g.lineDashOffset = -now * 0.3; g.beginPath(); S1.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.stroke(); } g.setLineDash([]);
      const h = qs(u0), b = qs(u0 - 0.03), an = Math.atan2(h.y - b.y, h.x - b.x); g.save(); g.translate(h.x, h.y); g.rotate(an); g.fillStyle = '#ffe14d'; g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(14, 0); g.lineTo(-9, 11); g.lineTo(-4, 0); g.lineTo(-9, -11); g.closePath(); g.stroke(); g.fill(); g.restore(); g.lineCap = 'butt';
      const av = app.screenOf(M.avn[1]);
      st.avAt.forEach((t, i) => { const d = ph - t; if (d < 0 || d > 95) return; const a = Math.min(1, d / 10, (95 - d) / 20); if (i !== 1) cross(av, 9, a); else { g.globalAlpha = a; for (const [c, w] of [['#fff', 9], [GREEN_, 5.5]]) { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(av.x - 9, av.y); g.lineTo(av.x - 2, av.y + 8); g.lineTo(av.x + 11, av.y - 9); g.stroke(); } g.lineCap = 'butt'; g.globalAlpha = 1; } });
      g.save(); g.beginPath(); g.roundRect(X0, TOP, X1 - X0, H, 10); g.clip(); g.font = NAME; g.textAlign = 'center';
      st.laps.forEach((l, i) => { const x = xOf(st.zero + l.from + 0.01), w = (X1 - X0) / 4, on = i === lap; g.globalAlpha = on ? 1 : 0.4; g.fillStyle = l.col; g.fillRect(x, TOP, w, TAB - 3); g.globalAlpha = 1; g.fillStyle = on ? '#fff' : '#3a2a33'; g.fillText('Lap ' + (i + 1), x + w / 2, TOP + 19); }); g.restore();
      const through = lap === 1 && ph >= st.avAt[1] - 4; box(192, ROW0, through ? 'Lap 2' : 'AV node', through ? 'gets through: the ventricles fire' : lap < 2 ? 'blocks lap 1' : 'blocks laps 3 and 4', through ? GREEN_ : '#ff6b6b', 1);
    }
    if (V.xmas) { const n = V.say.length, u = Math.min(((((ph + V.lead) / C) % 1) + 1) % 1, 0.99999) * n, i = Math.floor(u), f = u - i, col = ['#ff5a5f', '#2fc36f'][i % 2]; box(192, ROW0, V.say[i][0], V.say[i][1], col, sm(Math.min(f, 1 - f) / 0.08)); }
    if (V.fun) {   // the hat on the left atrium, its tip swinging a little with each beat
      const b = S.log.vent.map((v) => v.on).filter((t) => t <= now).pop() || -1e9, d = now - b, sw = 0.16 * Math.exp(-d / 170) * Math.sin(d / 45); g.save(); g.translate(170, 153); g.rotate(-0.13); g.lineJoin = 'round';
      const tx = 50 + sw * 34, ty = -30 + sw * 46; g.fillStyle = '#d3222f'; g.beginPath(); g.moveTo(-34, -4); g.bezierCurveTo(-28, -40, -6, -60, 14, -55); g.bezierCurveTo(34, -51, 46, -42, tx, ty); g.bezierCurveTo(40, -34, 32, -34, 27, -30); g.bezierCurveTo(31, -20, 33, -12, 34, -4); g.closePath(); g.fill();
      g.strokeStyle = 'rgba(110,8,18,0.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(27, -30); g.bezierCurveTo(22, -36, 14, -40, 4, -40); g.stroke();
      g.fillStyle = '#fff'; g.beginPath(); g.arc(tx + 1, ty + 4, 8.5, 0, 7); g.fill(); g.beginPath(); g.roundRect(-41, -9, 82, 17, 8.5); g.fill(); g.fillStyle = 'rgba(150,165,185,0.28)'; g.beginPath(); g.roundRect(-39, 0, 78, 7, 3.5); g.fill(); g.restore(); }
    // the rule
    if (ra > 0) { const msg = rl[0], y = LOW ? 378 : 398, h = LOW ? 36 : 48; g.globalAlpha = ra; g.font = `700 ${LOW ? 21 : 24}px 'IBM Plex Sans Condensed'`; g.textAlign = 'center'; const tw = g.measureText(msg).width + 32; g.fillStyle = 'rgba(11,19,26,0.95)'; g.beginPath(); g.roundRect(192 - tw / 2, y, tw, h, 12); g.fill(); g.strokeStyle = '#f0b429'; g.lineWidth = 2.5; g.stroke(); g.fillStyle = '#fff'; g.fillText(msg, 192, y + h / 2 + 8); g.globalAlpha = 1; }
  };
  const GREEN_ = '#22b36b';
};

// the plain beat behind LBBB's trace: lead II on the same heart at the same rate
function ghost() { const M = new LH.Model(new LH.Anatomy(json, ho.anatomy), ho.params), S = new LH.Sim(M), tr = []; S.setRate(RATE); S.onSample((t, v) => tr.push([t, v[1]])); while (S.t < 4000) S.step(); const f = S.nextSinus(); while (S.t < f + V.cycle) S.step(); return tr.filter(([t]) => t >= f - V.lead && t <= f + V.cycle - V.lead).map(([t, v]) => [Math.round(t - f), +v.toFixed(4)]); }

async function recordTake(browser, url, file, probe) {   // (probe: AF's own trace over the loop, drawn ahead of the pen, so the strip loops exactly)
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DSF, isMobile: true, hasTouch: true, colorScheme: 'dark' }), pg = await ctx.newPage(); pg.on('pageerror', (e) => console.error('page error:', e.message));
  await pg.goto(url + '?learn&app&noworker'); await pg.waitForFunction(() => window.ECGLearn && window.ECGStudioApp && window.__g3, null, { timeout: 180000 });
  await pg.evaluate(() => Promise.all(["700 18px 'IBM Plex Sans Condensed'", "600 14px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  await pg.evaluate(([rate, heart]) => { const D = window.ECGLearn.data, l = (D.lessons || D).units.find((x) => x.id === 4).lessons.find((x) => x.id === '4.1'); l.steps[0] = { kind: 'Set-up', layout: 'A', heart: { view: 'cut', quiet: true, speed: 1, rate, ...heart }, text: ' ' }; window.ECGLearn.start('4.1', 0); }, [RATE, V.heart]);
  await pg.addStyleTag({ content: `#learn .l-top, #learn .l-body, #learn .l-btns, #learn .l-speed, #learn .l-sheet, #learn .l-bar, #learn header { visibility: hidden !important; } #c3d .hv, .lead.hv { display: none !important; } #c3d { transform: ${V.view || HEART}; }` });
  await pg.waitForTimeout(1200);
  if (V.xmas) await pg.evaluate((r) => { const L = window.ECGStudioApp.learn; L.restart(); L.rhythm('af', { rate: 80, vr: r.vr }); }, V.heart.rhythm);   // (from nothing, in fixed steps: the same beats in every take)
  await pg.evaluate(OVERLAY_JS, [V, V.ghost ? ghost() : null, V.laps ? RA : []]);
  await pg.evaluate(([pvc, cell, wait]) => {
    let q = []; window.__t = performance.now(); performance.now = () => window.__t; window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
    window.__step = (dt) => { window.__t += dt; const cbs = q; q = []; for (const cb of cbs) cb(window.__t); };
    // (every simulated ms: a PVC after each sinus beat, and the AV node's top cell watched)
    const S = window.ECGStudioApp.sim, M = window.ECGStudioApp.model; window.__fires = []; window.__av = []; let last = -1, la = -1;
    S.onSample(() => { const f = S.fireLog.filter((x) => x.name === 'sinus').pop(); if (f && f.t !== last) { last = f.t; window.__fires.push(f.t); if (pvc) S.stimulateAt(cell, f.t + wait); } const c = M.x.length && window.__near; if (c !== undefined && c >= 0 && S.tAct[c] !== la && S.tAct[c] > 0) { la = S.tAct[c]; window.__av.push(la); } });
    let best = 1e9, b = -1; for (let c = 0; c < M.nVox; c++) { if (c === M.avn[0] || M.avn.includes(c) || !M.kind[c] || (M.avnSlow || []).includes(c)) continue; const d = Math.hypot(M.x[c] - M.x[M.avn[0]], M.y[c] - M.y[M.avn[0]], M.z[c] - M.z[M.avn[0]]); if (d < best) { best = d; b = c; } } window.__near = b;
  }, [VARIANT === 'pvc' || VARIANT === 'skip', PVC_SITE, PVC_AT]);
  await pg.evaluate(() => window.__step(16)); await pg.evaluate(() => { window.__nodraw = true; });   // (nothing drawn while it settles, nor in stills' unseen frames)
  const step = (dt) => pg.evaluate((dt) => window.__step(dt), dt), simT = () => pg.evaluate(() => window.ECGStudioApp.sim.t);
  for (const end = V.xmas ? (probe ? V.at + V.cycle + 60 : V.at - 700) : V.laps ? 9500 : V.cycle ? 7000 : 8500; await simT() < end;) await pg.evaluate(() => { for (let i = 0; i < 16; i++) window.__step(1000 / 32); });
  if (probe) { const own = await pg.evaluate(([a, z]) => ({ tr: window.__buf().filter(([t]) => t >= a - 2 && t <= z + 2), B: window.ECGStudioApp.sim.log.vent.map((v) => v.on) }), [V.at, V.at + V.cycle]); await ctx.close(); return own; }
  const m = await pg.evaluate(() => { const S = window.ECGStudioApp.sim; return { t: S.t, fires: window.__fires.slice(-6), av: window.__av.slice(-16), v: S.log.vent.slice(-6).map((v) => [v.on, v.last]) }; });
  const st = { rule: V.rule };
  let cycle = V.cycle, zero;
  if (VARIANT === 'lbbb') zero = m.fires[m.fires.length - 1];
  if (VARIANT === 'pvc') { cycle = m.fires.at(-1) - m.fires.at(-2); zero = m.fires.at(-1); }
  if (VARIANT === 'skip') { cycle = m.fires.at(-1) - m.fires.at(-2); zero = m.fires.at(-1) + PVC_AT; }
  if (V.laps) {   // lap 2 gets through (its beat near the middle of the strip, the author): it begins as its wave nears the AV node, and its beat falls inside it
    const rr = m.v.slice(1).map((v, i) => v[0] - m.v[i][0]); cycle = rr.reduce((a, b) => a + b, 0) / rr.length; const cl = cycle / 4, von = m.v[5][0], avs = m.av.filter((t) => t < von), hit = avs[avs.length - 1] || von - 130;
    zero = Math.min(hit - 12, von - 90) - cl; st.avAt = [0, 1, 2, 3].map((i) => hit - cl - zero + i * cl); st.laps = [0, 1, 2, 3].map((i) => ({ from: i * cl, to: (i + 1) * cl - 2, col: ['#f08c00', '#22b36b', '#1c9fd0', '#8f5fe8'][i] })); console.log('  flutter: RR', rr.map(Math.round).join(' '), 'node reached', Math.round(von - hit), 'ms before the QRS; laps', cl.toFixed(1), 'ms');
    st.ringFrom = m.t - cl; const path0 = await pg.evaluate(([f, c]) => window.__ringPath(f, c), [m.t - cl, cl]); if (process.env.SLOW_DEBUG) console.log(JSON.stringify(path0)); st.rule = ['4 laps = 1 heartbeat', -1e6, 1e6];
  }
  if (V.xmas) { zero = V.at + V.lead; if (process.env.SLOW_DEBUG) { while (await simT() < 22000) await pg.evaluate(() => { for (let i = 0; i < 8; i++) window.__step(1000 / 32); }); console.log('  beats at', (await pg.evaluate(() => window.ECGStudioApp.sim.log.vent.map((v) => Math.round(v.on)))).join(' ')); return; } }
  console.log(`  ${VARIANT}: loop ${Math.round(cycle)} ms, QRS ${m.v.slice(-2).map((v) => Math.round(v[1] - v[0])).join(' ')} ms; sinus`, m.fires.slice(1).map((f, i) => Math.round(f - m.fires[i])).join(' '));
  await pg.evaluate((s) => window.ECGStudioApp.learn.speed(s), SPEED);
  while (zero - V.lead < (V.xmas ? 0 : m.t + 40)) zero += cycle;
  if (!PREVIEW && V.xmas) await pg.evaluate(() => { window.__nodraw = false; });
  // (drawn again from 130 ms before the start, so the heart vector's arrow has settled: else it flashes where the loop meets)
  const start = zero - V.lead, d = 1000 / FPS * SPEED; for (;;) { const t = await simT(); if (t >= start - d / 2) { if (t > start + 5) throw new Error('the start was passed: ' + (t - start) + ' ms late'); break; } if ((!PREVIEW || PREVIEW[0] < 0.4) && start - t < 130) await pg.evaluate(() => { window.__nodraw = false; }); await step(Math.min(1000 / 32, Math.max(1, (start - t) / SPEED))); }
  Object.assign(st, { zero, cycle });
  const n = Math.round(cycle / d) + (PREVIEW ? 0 : Math.round((V.fade || 0) * FPS)), cdp = await ctx.newCDPSession(pg), clip = { x: 0, y: 0, width: VW, height: VH, scale: PREVIEW ? OUT / DSF * 1 : OUT };
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-vf', 'scale=1080:1920:flags=lanczos,setsar=1', '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let f = 0; f < n; f++) {
    const want = !PREVIEW || PREVIEW.some((x) => Math.round(x * FPS) === f); if (PREVIEW) await pg.evaluate((w) => { window.__nodraw = !w; }, PREVIEW.some((x) => x * FPS - f > -0.6 && x * FPS - f < 30)); if (f || PREVIEW) await step(f ? 1000 / FPS : 0.01); if (PREVIEW && !want) { if (f > Math.max(...PREVIEW) * FPS) break; continue; }
    await pg.evaluate((s) => window.__overlay(s), st);
    const r = await cdp.send('Page.captureScreenshot', PREVIEW ? { format: 'png', clip: { ...clip, scale: 1 } } : { format: 'jpeg', quality: 95, clip });
    if (PREVIEW) { fs.writeFileSync(path.join(out, `raw-${(f / FPS).toFixed(2).padStart(5, '0')}.png`), Buffer.from(r.data, 'base64')); continue; }
    if (!ff.stdin.write(Buffer.from(r.data, 'base64'))) await new Promise((res) => ff.stdin.once('drain', res)); if (f % 120 === 0) console.log(`  take ${(f / FPS).toFixed(1)} s`);
  }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); } await ctx.close();
}

const CSS = `@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@600&family=IBM+Plex+Sans+Condensed:wght@700&display=block');
html, body { margin: 0; width: 1080px; height: 1920px; background: transparent; overflow: hidden; color: #fff; }
.cap { position: absolute; left: 50%; top: ${V.titleTop || TITLE_TOP}px; transform: translateX(-50%); width: max-content; max-width: 960px; text-align: center; }
.cap b { display: inline-block; padding: 18px 40px 22px; border-radius: 26px; background: rgba(9,15,22,0.9); font: 700 60px/1.1 'IBM Plex Sans Condensed', sans-serif; border-bottom: 8px solid #ef5b7a; box-shadow: 0 10px 40px rgba(0,0,0,0.45); }
.cap b small { display: block; font: 600 30px/1.2 'IBM Plex Sans', sans-serif; color: #ff8fa5; margin-bottom: 6px; }
${V.xmas ? '.cap b { border-bottom: 0; position: relative; overflow: hidden; } .cap b::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 8px; background: linear-gradient(90deg, #e0313f 50%, #1fa855 50%); } .cap b small { color: #ffb3b8; }' : ''}
${V.crop ? `.cap { left: ${V.crop[0] / 2}px; } .cap b { font-size: 58px; padding: 14px 48px 24px; } .cap b i { display: block; font: 700 44px/1.15 'IBM Plex Sans Condensed', sans-serif; color: #ffd9dc; }` : ''}
.z { position: absolute; background: rgba(255,40,40,0.28); }`;
(async () => {
  fs.mkdirSync(out, { recursive: true }); const f = (n) => path.join(out, n), take = f(`${VARIANT}-take.mp4`);
  if (PREVIEW) for (const x of fs.readdirSync(out)) if (/^raw-.*png$/.test(x)) fs.rmSync(f(x));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  if (PREVIEW || !SKIP || !fs.existsSync(take)) {
    const tmp = path.join(root, `.rec-slow-${VARIANT}-${V.leadName}${process.pid}.html`); let s = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const rep = (a, b) => { if (!s.includes(a)) throw new Error('not in index.html: ' + a); s = s.split(a).join(b); };
    rep('Math.min(1.5, window.devicePixelRatio', 'Math.min(4, window.devicePixelRatio'); rep('Math.min(2, window.devicePixelRatio', 'Math.min(4, window.devicePixelRatio');
    rep('const grp = g3.cs = new THREE.Group();', 'const grp = g3.cs = new THREE.Group(); window.__g3 = g3;');
    rep("const DRAW_GAP = matchMedia('(pointer: coarse)').matches ? 30 : 14;", 'const DRAW_GAP = 0;'); rep('!hidden3D && !(PG && PG.open) && (++Q.frame % Q.every === 0 || ui.paused)', '!hidden3D && !window.__nodraw && (++Q.frame, true)');   // (the heart drawn on every frame)
    if (V.xmas) { rep('rest: [0.95, 0.62, 0.71], front: [0.10, 0.30, 1.00], dep: [0.30, 0.47, 0.90],', `rest: [0.97, 0.93, 0.90], front: [0.93, 0.04, 0.08], dep: [0.82, 0.10, 0.13],`); rep('rep: [0.14, 0.72, 0.38]', 'rep: [0.05, 0.62, 0.25]'); }
    fs.writeFileSync(tmp, s); try { if (V.xmas) V.own = await recordTake(browser, 'file://' + tmp, null, true); await recordTake(browser, 'file://' + tmp, take); } finally { fs.rmSync(tmp, { force: true }); }
  }
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } }), zones = process.env.SLOW_SAFE ? `<div class="z" style="left:0;top:0;width:1080px;height:${SAFE.top}px"></div><div class="z" style="right:0;top:${SAFE.rightFrom}px;width:${SAFE.right}px;bottom:${SAFE.bottom}px"></div><div class="z" style="left:0;bottom:0;width:1080px;height:${SAFE.bottom}px"></div>` : '';
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>${CSS}</style><div class="cap"><b>${LINES ? LINES[0] + (LINES[1] ? `<i>${LINES[1]}</i>` : '') : `<small>${V.small || 'From ECG Studio'}</small>${V.title}`}</b></div>${zones}`); await page.evaluate(() => document.fonts.ready);
  const cap = f(`.title-${VARIANT}.png`); await page.screenshot({ path: cap, omitBackground: true }); await browser.close();
  if (PREVIEW) { for (const x of fs.readdirSync(out).filter((x) => /^raw-.*png$/.test(x)).sort()) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f(x), '-i', cap, '-filter_complex', '[0]scale=1080:1920:flags=lanczos,' + BAND + '[a];[a][1]overlay' + CROP, '-frames:v', '1', f(x.replace('raw-', `${VARIANT}-`))]); for (const x of fs.readdirSync(out)) if (/^raw-/.test(x)) fs.rmSync(f(x)); fs.rmSync(cap); console.log('stills in', out); return; }
  if (V.fade) {   // (the FADE seconds taken past the end, faded out over the start: the end then runs on into the start)
    const full = f(`${VARIANT}-full.mp4`), D = V.cycle / SPEED / 1000; if (!SKIP || !fs.existsSync(full)) fs.renameSync(take, full);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', full, '-filter_complex', `[0:v]split[a][b];[a]trim=0:${D},setpts=PTS-STARTPTS[m];[b]trim=start=${D},setpts=PTS-STARTPTS,format=yuva420p,fade=t=out:st=0:d=${V.fade}:alpha=1[t];[m][t]overlay=eof_action=pass,format=yuv420p[v]`, '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-r', String(FPS), take]);
  }
  const final = f(`ecgstudio-${VARIANT}-slowed.mp4`), dur = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', take]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', take, '-i', cap, '-f', 'lavfi', '-t', String(dur), '-i', 'anullsrc=r=48000:cl=stereo', '-filter_complex', '[0:v]' + BAND + '[a];[a][1:v]overlay=0:0' + CROP + ',format=yuv420p[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-r', String(FPS), '-c:a', 'aac', '-t', String(dur), '-movflags', '+faststart', final]);
  fs.rmSync(cap); console.log(final, dur + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
