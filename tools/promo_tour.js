// The showcase, second version (2026-12-22): 33 s, 1920x1080, silent. The free simulator leads (VF hook with a shock, an LAD
// occlusion, a bundle branch block, three rhythms, the lead directions), then the course (two shots), Training, and the
// Rhythm Devices Module last (implant and pacing are free; the programmer and the Device clinic carry an in-app purchase tag).
// Full-frame hearts alternate with devices on a light stage with coloured slabs and the logo's squares.
//   node tools/promo_tour.js <outdir> [--skip-clips]                 (records the screens, 4 at a time, then the stage)
//   TOUR_PREVIEW=1 node tools/promo_tour.js <outdir> [--skip-clips]  (stills: records only the frames they need, ~2 min)
// Screens: tools/promo_tour_clips.js (TOUR_CLIPS=hook,pace re-records only these). Timeline: SC; words: TEXT; stills: STILLS.
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { logoSvg, logoFronts, ease } = require('./promo_logo.js');
const { CLIPS, T, FPS, lerp, seg } = require('./promo_tour_clips.js');
const out = path.resolve(process.argv[2] || '.'), clipsDir = path.join(out, 'clips'), SKIP = process.argv.includes('--skip-clips'), PREVIEW = !!process.env.TOUR_PREVIEW;
const ONLY = process.env.TOUR_CLIPS ? process.env.TOUR_CLIPS.split(',') : null;
const W = 1920, H = 1080, TOTAL = 33, PINK = '#ef5b7a', BLUE = '#3d7bf2', GREEN = '#2fbf71', GOLD = '#ffcc33', INK = '#13202b';
// scenes: [from, to] (s)
const SC = { hook: [0, 2.42], logo: [2.42, 3.8], phone: [3.8, 7], tablet: [7, 10], rhythms: [10, 13], leads: [13, 16], course1: [16, 19], course2: [19, 22], train: [22, 24.5], pace: [24.5, 27], prog: [27, 29.5], outro: [29.5, TOTAL] };
// words (*pink*)
const TEXT = { phone: 'Block an artery. *Watch the ECG change.*', tablet: 'Simulated live. *No templates.*', rhythms: 'See every rhythm *in 3D.*', leads: 'See what *each lead* sees.', course1: 'Learn the ECG *from the heart.*', course2: '14 units, *step by step.*', train: 'Then *test yourself.*', pace: 'Implant a *pacemaker.*', prog: 'Then *program it.*' };
const NOTE = 'Free 3D heart simulator. Full course, Training and device programmer are in-app purchases.';
const STILLS = { '01-hook-vf': 0.8, '02-shock': 1.6, '03-first-beat': 2.3, '04a-heart-breaks': 2.52, '04b-burst': 2.67, '04c-fly-in': 2.88, '04d-lock': 3.12, '04e-logo': 3.6, '05-block-artery': 4.7, '06-st-rises': 6.7, '07-tablet-lbbb': 9.6, '08-rhythms': 12.5, '09-leads': 14.8, '10-course-lesson': 18.6, '11-course-question': 21.4, '12-training': 24.2, '13-implant': 25.2, '14-paced': 26.4, '15-programmer': 27.9, '16-device-clinic': 29.2, '17-end': 32.4 };
const USES = { hook: 'hook', phone: 'phoneSim', tablet: 'tabletSim', leads: 'leads', course1: 'phoneCourse', course2: 'tabletCourse', train: 'train', pace: 'pace' };   // (clip time = scene time)
const CLEAR = { phone: [60, 960, 90, 960], tablet: [60, 760, 220, 760], course1: [1000, 1900, 200, 800], course2: [60, 940, 250, 660], train: [60, 760, 250, 660], prog: [60, 700, 230, 720] };   // (no squares behind the words)
const inScene = (t) => Object.keys(SC).find((k) => t >= SC[k][0] && t < SC[k][1]);

const back = (u) => { u = Math.max(0, Math.min(1, u)); const c = 1.6; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const tracks = {}, track = (n) => (tracks[n] = tracks[n] || JSON.parse(fs.readFileSync(path.join(clipsDir, n, 'track.json'), 'utf8')));
function frameOf(n, at) { const ks = Object.keys(track(n).frames).map(Number), f = Math.max(0, Math.round(at * FPS)); const k = ks.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a)); return { k, src: 'file://' + path.join(clipsDir, n, `f${String(k).padStart(4, '0')}.jpg`), ...track(n).frames[k] }; }

// our ECG paper with a live lead: the newest sample at the right edge
function strip(n, fr, lead, name, x, y, w, h, secs, o = {}) {
  const mm = w / (secs * 25), base = h * (o.base || 0.6), li = 1 + lead; let g = '', d = '';
  for (let i = 0, gx; (gx = i * mm) <= w; i++) g += `<path d="M${gx.toFixed(1)} 0V${h}" stroke="${i % 5 ? '#f6c9d1' : '#eb8d9f'}" stroke-width="${i % 5 ? 0.8 : 1.5}"/>`;
  for (let i = 0, gy; (gy = i * mm) <= h; i++) g += `<path d="M0 ${gy.toFixed(1)}H${w}" stroke="${i % 5 ? '#f6c9d1' : '#eb8d9f'}" stroke-width="${i % 5 ? 0.8 : 1.5}"/>`;
  for (const s of track(n).samples) { const dt = fr.t - s[0]; if (dt < 0 || dt > secs * 1000) continue; d += `${d ? 'L' : 'M'}${(w - 26 - dt / 1000 * 25 * mm).toFixed(1)} ${Math.max(4, Math.min(h - 4, base - s[li] * 10 * mm * (o.gain || 1))).toFixed(1)}`; }
  const id = `c${n}${lead}`;
  return `<svg style="position:absolute;left:${x}px;top:${y}px;border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.45);${o.css || ''}" width="${w}" height="${h}"><defs><clipPath id="${id}"><rect width="${w}" height="${h}" rx="18"/></clipPath></defs><g clip-path="url(#${id})"><rect width="${w}" height="${h}" fill="#fff4f5"/>${g}<path d="${d}" fill="none" stroke="#141414" stroke-width="${o.sw || 4}" stroke-linejoin="round"/></g><text x="20" y="38" font-family="IBM Plex Sans Condensed" font-weight="700" font-size="32" fill="#5b2430">${name}</text>${o.hi ? `<rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="16" fill="none" stroke="${o.hi}" stroke-width="7"/>` : ''}</svg>`;
}
// square i of the floating background at time t
function squareAt(i, t, op) { const z = 24 + rnd(i) * 120, sp = 60 + (1 - z / 144) * 90;
  return { z, x: rnd(i + 50) * W + Math.sin(t * 0.8 + i) * 30, y: ((rnd(i + 90) * (H + 300) - t * sp) % (H + 300) + H + 300) % (H + 300) - 150, rot: (rnd(i + 130) - 0.5) * 60 + t * (rnd(i + 170) - 0.5) * 70, col: [PINK, BLUE, GREEN, '#f6a4b6', '#9bbcf8', '#8fdcb5'][Math.floor(rnd(i + 210) * 6)], a: op * (0.5 + 0.5 * rnd(i + 250)) }; }
const avoided = (av, x, y, z) => av && (av.length === 4 ? x > av[0] - z * 0.7 && x < av[1] + z * 0.7 && y > av[2] - z * 0.7 && y < av[3] + z * 0.7 : Math.abs(x - W / 2) < av[0] && Math.abs(y - H / 2) < av[1]);
// (avoid: a half-size kept clear around the centre, or a clear box [x0, x1, y0, y1] for the words)
function squares(t, n, op, avoid) { let s = '';
  for (let i = 0; i < n; i++) { const { x, y, z, col, a, rot } = squareAt(i, t, op); if (avoided(avoid, x, y, z)) continue;
    s += `<rect x="${-z / 2}" y="${-z / 2}" width="${z}" height="${z}" rx="${z * 0.18}" fill="${col}" opacity="${a.toFixed(2)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})"/>`; }
  return `<svg style="position:absolute;inset:0" width="${W}" height="${H}">${s}</svg>`; }
// a slanted slab of colour sweeping in behind a device
const slab = (u, col, x, w, skew = -14) => `<div style="position:absolute;left:${x}px;top:-200px;width:${w}px;height:1480px;background:${col};transform:translateX(${(1 - ease(Math.min(1, u))) * 2200}px) skewX(${skew}deg)"></div>`;
// the words, slammed in one after another
function words(txt, lt, x, y, size, col, w = 760, align = 'left') { let hot = false, i = 0; const s = txt.split(' ').map((q) => { if (q.startsWith('*')) hot = true; const u = back((lt - 0.1 - i++ * 0.07) / 0.28), h = hot; if (q.endsWith('*')) hot = false;
    return `<span style="display:inline-block;color:${h ? PINK : col};opacity:${Math.max(0, Math.min(1, u * 1.5))};transform:translateY(${(1 - u) * 60}px) scale(${1.5 - 0.5 * u})">${q.replace(/\*/g, '')}</span>`; }).join(' ');
  return `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;text-align:${align};font:700 ${size}px/1.02 'IBM Plex Sans Condensed';letter-spacing:-0.01em">${s}</div>`; }
const pill = (txt, x, y, col, u = 1) => `<div style="position:absolute;left:${x}px;top:${y}px;padding:12px 26px 13px;border-radius:99px;background:${col};color:#fff;font:600 30px/1 'IBM Plex Sans';opacity:${Math.min(1, u)};white-space:nowrap">${txt}</div>`;
// a device: x, y, w of its frame; it flies in turned and settles; push: [scale, fx, fy] zooms toward a point of its screen
function device(n, fr, x, y, w, b, r, lt, o = {}) { const v = CLIPS[n]().v, sw = w - 2 * b, h = Math.round(sw * v.h / v.w + 2 * b), u = back(lt / 0.55), [ry, rx, rz] = o.tilt || [0, 0, 0], [dx, dy] = o.from || [1300, 300], [z, fx, fy] = o.push || [1, 0.5, 0.5];
  const sc = z, tx = (1 - u) * dx, ty = (1 - u) * dy + Math.sin(lt * 1.6) * 6;
  return `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform-origin:${fx * 100}% ${fy * 100}%;transform:perspective(2200px) translate(${tx}px,${ty}px) rotateY(${ry + (1 - u) * -50}deg) rotateX(${rx}deg) rotateZ(${rz + (1 - u) * 14}deg) scale(${sc});border-radius:${r}px;background:#0d1116;box-shadow:0 60px 120px rgba(10,20,40,.42),0 12px 30px rgba(10,20,40,.3),inset 0 0 0 3px #3a424c"><img src="${fr.src}" style="position:absolute;left:${b}px;top:${b}px;width:${sw}px;height:${h - 2 * b}px;border-radius:${r - b}px">${o.over ? `<div style="position:absolute;left:${b}px;top:${b}px">${o.over}</div>` : ''}</div>`; }
// a ring on a point of a device's screen (its own CSS px) and a label above it
function callout(n, sw, p, txt, u) { const k = sw / CLIPS[n]().v.w, x = p.x * k, y = p.y * k, a = back(u); return `<div style="position:absolute;left:${x - 38}px;top:${y - 38}px;width:64px;height:64px;border:6px solid ${PINK};border-radius:50%;transform:scale(${2 - a});opacity:${Math.min(1, u * 2)};box-shadow:0 0 0 3px rgba(255,255,255,.8)"></div><div style="position:absolute;left:${x}px;top:${y - 270}px;width:4px;height:${232 * Math.min(1, u)}px;background:${PINK};margin-left:-3px"></div><div style="position:absolute;left:${x}px;top:${y - 318}px;transform:translateX(-50%) scale(${a});padding:10px 20px 12px;border-radius:12px;background:${PINK};color:#fff;font:700 36px/1 'IBM Plex Sans Condensed';white-space:nowrap">${txt}</div>`; }
const hero = (fr, css = '') => `<img src="${fr.src}" style="position:absolute;inset:0;width:${W}px;height:${H}px;object-fit:cover;${css}">`;

// The hook's last frame breaks into 60 px tiles (BURST: its picture and each tile's mean colour). The dark ones shrink away from
// the heart outward (the light stage behind), the heart's burst out; some fly onto the logo's front faces, the rest become
// the floating squares.
const TILE = 60, HC = [1130, 420], LOGO = { x: 770, y: 230, s: 380 }, CLEAR_LOGO = [560, 330]; let BURST = null;
const hue = (c) => { const v = c[0] === '#' ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/[\d.]+/g).map(Number); return v[0] >= v[1] && v[0] >= v[2] * 0.95 ? 0 : v[1] >= v[2] ? 1 : 2; };   // pink, green, blue
function tilesOf(png) {
  const nx = W / TILE, ny = H / TILE, rgb = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', png, '-vf', `scale=${nx}:${ny}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']), all = [], S = LOGO.s;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = [...rgb.subarray((j * nx + i) * 3, (j * nx + i) * 3 + 3)]; all.push({ x: i * TILE, y: j * TILE, c: `rgb(${c})`, heart: Math.max(...c) > 105 && (j + 1) * TILE <= 800 }); }
  const free = all.filter((q) => q.heart), take = (x, y, col) => { let b = 0, bd = Infinity; free.forEach((q, k) => { const d = Math.hypot(q.x + 30 - x, q.y + 30 - y) + (hue(q.c) === hue(col) ? 0 : 900); if (d < bd) { bd = d; b = k; } }); return free.splice(b, 1)[0]; };
  logoFronts(S).forEach((f, k) => { const cx = f.o[0] + (f.u[0] + f.v[0]) / 2, cy = f.o[1] + (f.u[1] + f.v[1]) / 2; if (!free.length) throw new Error('too few heart tiles for the logo'); const q = take(HC[0] + (cx - S / 2) * 2, HC[1] + (cy - S / 2) * 2, f.col); q.face = { ...f, o: [f.o[0] + LOGO.x, f.o[1] + LOGO.y] }; q.k = k; });
  const n = Math.min(90, free.length), left = [...free]; free.forEach((q) => { q.sq = -1; });
  for (const same of [true, false]) for (let i = 0; i < n; i++) { if (free.some((q) => q.sq === i)) continue; const c = hue(squareAt(i, 0, 1).col), k = left.findIndex((q) => !same || hue(q.c) === c); if (k >= 0) left.splice(k, 1)[0].sq = i; }
  return { src: 'file://' + png, all, free: free.length };
}
function burst(t, bt) {
  const lock = 0.8, out3 = (u) => 1 - Math.pow(1 - u, 3); let h = '';
  const tile = (q, m, col, tex, a, rad) => `<div style="position:absolute;left:0;top:0;width:${TILE + (tex > 0.99 ? 0.6 : 0)}px;height:${TILE + (tex > 0.99 ? 0.6 : 0)}px;transform-origin:0 0;transform:matrix(${m.map((x) => x.toFixed(4)).join(',')});background:${col};opacity:${a.toFixed(2)};border-radius:${rad}px;overflow:hidden">${tex > 0 ? `<div style="position:absolute;inset:0;background:url(${BURST.src}) ${-q.x}px ${-q.y}px;opacity:${tex.toFixed(2)}"></div>` : ''}</div>`;
  // about the tile's centre: scale and turn
  const about = (cx, cy, s, deg) => { const r = deg * Math.PI / 180, c = Math.cos(r) * s, n = Math.sin(r) * s; return [c, n, -n, c, cx - 30 * c + 30 * n, cy - 30 * n - 30 * c]; };
  const mix = (a, b, u) => (u <= 0 ? a : u >= 1 ? b : `color-mix(in srgb, ${b} ${(u * 100).toFixed(1)}%, ${a})`);
  const dark = [], fly = [], home = [];
  for (const q of BURST.all) { const cx = q.x + 30, cy = q.y + 30, dx = cx - HC[0], dy = cy - HC[1], D = Math.hypot(dx, dy) || 1, r = rnd(q.x * 3 + q.y);
    if (!q.heart) { const u = seg(bt, 0.03 + D / 4600, 0.2 + D / 4600); if (u < 1) dark.push(tile(q, about(cx, cy, 1 - ease(u), 50 * u * (r - 0.5)), q.c, 1, 1, 0)); continue; }
    const o = out3(seg(bt, 0, 0.42)), push = (150 + 330 * r) * o, bx = cx + dx / D * push + (r - 0.5) * 90 * o, by = cy + dy / D * push * 0.8, spin = (rnd(q.x + q.y * 5) - 0.5) * 220 * o, tex = 1 - seg(bt, 0.02, 0.2), bs = 1 - 0.18 * o;
    if (q.face) { const v = ease(seg(bt, 0.26 + 0.16 * r, 0.62 + 0.16 * r)), A = about(bx, by, bs, spin * (1 - v)), f = q.face, B = [f.u[0] / TILE, f.u[1] / TILE, f.v[0] / TILE, f.v[1] / TILE, f.o[0], f.o[1]]; if (bt < lock) home.push(tile(q, A.map((x, i) => lerp(x, B[i], v)), mix(q.c, f.col, hue(q.c) === hue(f.col) ? v : seg(bt, 0.04, 0.2)), tex, 1, 9 * o * (1 - v))); }
    else if (q.sq < 0) { if (bt < 0.5) fly.push(tile(q, about(bx, by, bs * (1 - ease(seg(bt, 0.15, 0.5))), spin), q.c, tex, 1, 9 * o)); }
    else if (bt < lock) { const g = squareAt(q.sq, t, 0.95), v = ease(seg(bt, 0.2, lock)), gone = avoided(CLEAR_LOGO, g.x, g.y, g.z) ? 1 - v : 1; fly.push(tile(q, about(lerp(bx, g.x, v), lerp(by, g.y, v), lerp(bs, g.z / TILE, v) * gone, lerp(spin, g.rot, v)), mix(q.c, g.col, hue(q.c) === hue(g.col) ? v : seg(bt, 0.04, 0.2)), tex, lerp(1, g.a, v), 9 * o + (0.18 * TILE - 9) * v)); } }
  h += dark.join('') + (bt < lock ? fly.join('') : squares(t, Math.min(90, BURST.free), 0.95, CLEAR_LOGO));
  const p = bt < lock ? 0 : Math.max(0, 1 - (bt - lock) / 0.25), la = seg(bt, lock - 0.05, lock);   // (the blocks' sides appear as the last face lands, with a small bounce)
  return h + `<img src="${BURST.src}" style="position:absolute;width:1px;height:1px;opacity:0">` + (la > 0 ? logoBlock(9, false, { a: la, pop: 1 + 0.1 * Math.sin(p * Math.PI), nm: 0.7 + (bt - lock + 0.06) * 1.6 }) : '') + home.join('');
}

function draw(t) {
  const s = inScene(t) || 'outro', lt = t - SC[s][0], fr = USES[s] && frameOf(USES[s], lt); let h = '', bg = '#f4f6fb';
  if (s === 'hook') { bg = INK; const sh = lt - T.shock, fl = sh >= 0 ? Math.max(0, 1 - sh / 0.12) : 0, shake = sh >= 0 && sh < 0.5 ? (0.5 - sh) * 40 : 0;
    h = hero(fr, `transform:translate(${-190 + Math.sin(t * 90) * shake}px,${-60 + Math.cos(t * 77) * shake}px) scale(1.04)`);   // (the heart to the right of the words, above the strip)
    h = `<div style="position:absolute;inset:0;transform:translateX(420px)">${h}</div>`;
    if (sh >= 0 && sh < 0.75) h = `<div style="position:absolute;inset:0;background:${GOLD};opacity:${0.85 * (1 - sh / 0.7)}"></div>` + h;
    h += strip('hook', fr, 1, 'II', 60, 800, 1800, 220, 5, { sw: 5, base: 0.62 });
    h += sh < 0 ? words('This heart is in *VF.*', lt, 80, 230, 136, '#fff', 600) : sh < 0.8 ? words('SHOCK.', sh + 0.12, 80, 270, 230, '#141414', 800) : '';
    if (fl) h += `<div style="position:absolute;inset:0;background:#fff;opacity:${fl}"></div>`; }
  else if (s === 'logo') h = burst(t, lt);
  else if (s === 'phone') { const z = back((lt - 1.75) / 0.45);   // (V3 blown up out of the phone's ECG once the artery is blocked)
    h = slab(lt / 0.4, PINK, 980, 760) + squares(t, 34, 0.7, CLEAR[s]) + device('phoneSim', fr, 1230, 40, 462, 14, 62, lt, { tilt: [-16, 4, 5], push: [1 + 0.02 * lt, 0.5, 0.5] }) + words(TEXT.phone, lt, 90, 110, 128, INK, 900)
      + (z > 0 ? strip('phoneSim', fr, 8, 'V3', 90, 620, 1500, 360, 3.2, { sw: 7, gain: 0.42, base: 0.5, css: `transform-origin:92% 40%;transform:scale(${Math.max(0.02, z)}) rotate(${(1 - z) * -10 - 1.5}deg);` }) : ''); }
  else if (s === 'tablet') h = slab(lt / 0.4, BLUE, 1120, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('tabletSim', fr, 760, 170, 1090, 19, 44, lt, { tilt: [-13, 5, 2], from: [1500, -200], push: [1 + 0.03 * lt, 0.4, 0.5], over: fr.lbb && lt > T.lbbb + 0.15 ? callout('tabletSim', 1090 - 38, fr.lbb, 'Left bundle blocked', (lt - T.lbbb - 0.15) / 0.35) : '' }) + words(TEXT.tablet, lt, 90, 280, 126, INK, 620);
  else if (s === 'rhythms') { bg = INK; [['af', 'Atrial fibrillation', PINK], ['flutter', 'Atrial flutter', BLUE], ['chb', 'Complete heart block', GREEN]].forEach(([n, name, col], i) => { const u = back((lt - i * 0.55) / 0.4), f = frameOf(n, lt);
      h += `<div style="position:absolute;left:${i * 640}px;top:0;width:640px;height:1080px;overflow:hidden;transform:translateY(${(1 - u) * (i % 2 ? -1200 : 1200)}px);border-left:${i ? 8 : 0}px solid ${col};box-sizing:border-box;background:#13202b"><img src="${f.src}" style="position:absolute;left:-20px;top:-10px;width:680px">${strip(n, f, 1, 'II', 32, 850, 576, 190, 2.6, { sw: 4, gain: 0.75, base: 0.66 })}<div style="position:absolute;left:28px;top:778px;padding:9px 20px 11px;border-radius:12px;background:${col};color:#fff;font:700 38px/1 'IBM Plex Sans Condensed'">${name}</div></div>`; });
    h += `<div style="position:absolute;inset:0 0 auto 0;height:290px;background:linear-gradient(#13202b 62%,rgba(19,32,43,0))"></div>` + words(TEXT.rhythms, lt, 0, 46, 112, '#fff', W, 'center'); }
  else if (s === 'leads') { bg = INK; h = `<div style="position:absolute;inset:0;transform:translate(-60px,40px)">${hero(fr)}</div>`; const L = [['I', 0, '#ffc53d'], ['II', 1, '#ffc53d'], ['V1', 6, '#38c6e8'], ['V5', 10, '#38c6e8']];
    L.forEach(([n, i, c], k) => { const u = back((lt - 0.15 - k * 0.08) / 0.35), on = fr.hi === n; h += strip('leads', fr, i, n, 1250 + (on ? -40 : 0) + (1 - u) * 800, 330 + k * 180, 620, 162, 2.4, { sw: 4, hi: on ? c : null, gain: 0.55, css: on ? '' : 'opacity:.72;' }); });
    h += `<div style="position:absolute;inset:0 0 auto 0;height:230px;background:linear-gradient(rgba(11,19,26,.95),rgba(11,19,26,0))"></div>` + words(TEXT.leads, lt, 1000, 60, 116, '#fff', 880, 'right'); }
  else if (s === 'course1') h = slab(lt / 0.4, GREEN, 200, 760) + squares(t, 34, 0.7, CLEAR[s]) + device('phoneCourse', fr, 350, 62, 440, 14, 60, lt, { tilt: [15, 4, -4], from: [-1300, 300], push: [1 + 0.01 * lt, 0.5, 0.4] }) + words(TEXT.course1, lt, 1030, 250, 140, INK, 830) + pill('Units 1–4 free', 1034, 720, GREEN, (lt - 0.8) / 0.3);
  else if (s === 'course2') h = slab(lt / 0.4, GREEN, 1080, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('tabletCourse', fr, 980, 60, 830, 18, 44, lt, { tilt: [-12, 4, 3], push: [1 + 0.015 * lt, 0.5, 0.6] }) + words(TEXT.course2, lt, 90, 320, 142, INK, 800);
  else if (s === 'train') h = slab(lt / 0.4, BLUE, 1120, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('train', fr, 760, 170, 1090, 19, 44, lt, { tilt: [-13, 4, -2], from: [1400, 500], push: [1 + 0.03 * lt, 0.7, 0.2] }) + words(TEXT.train, lt, 90, 320, 142, INK, 600);
  else if (s === 'pace') { bg = INK; h = `<div style="position:absolute;inset:0;transform:translateX(370px)">${hero(fr)}</div>` + strip('pace', fr, 1, 'II', 60, 830, 1800, 200, 5, { sw: 5, gain: 0.8, base: 0.5 }) + words(TEXT.pace, lt, 80, 230, 136, '#fff', 720); }
  else if (s === 'prog') { const c = lt - 1.25, k = ease(seg(c, 0, 0.5));
    h = slab(lt / 0.4, PINK, 1000, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('programmer', frameOf('programmer', lt), 755 - 25 * k, 170, 1090, 19, 44, lt, { tilt: [lerp(-14, -20, k), 5, 2], from: [1500, 200], push: [1.02 + 0.06 * lt - 0.08 * k, 0.25, 0.15] });
    if (c > 0) h += device('clinic', frameOf('clinic', c), 1370, 60, 450, 14, 60, c, { tilt: [-8, 3, -3], from: [500, 1200] });
    h += words(TEXT.prog, lt, 80, 270, 122, INK, 640) + pill('In-app purchase', 92, 575, '#5d6b78', (lt - 0.3) / 0.2); }
  else h = squares(t, 60, 0.8, [800, 430]) + logoBlock(lt * 1.6, true);
  return `<div style="position:absolute;inset:0;background:${bg};overflow:hidden">${h}</div>`;
}
const badge = (f) => 'file://' + path.join(__dirname, 'promo_assets', f);
function logoBlock(lt, end, o = {}) { const nm = back(((o.nm ?? lt) - 0.7) / 0.4), ur = back((lt - 1.4) / 0.4);
  return `<div style="position:absolute;left:0;top:${end ? 110 : 230}px;width:${W}px;display:flex;flex-direction:column;align-items:center;color:${INK}"><div style="width:${end ? 300 : 380}px;height:${end ? 300 : 380}px;opacity:${o.a ?? 1};transform:scale(${o.pop || 1})">${logoSvg(Math.max(0, lt * 1.3)).replace('<svg', '<svg style="width:100%;height:100%"')}</div><div style="font:700 ${end ? 140 : 170}px/1 'IBM Plex Sans Condensed';margin-top:10px;transform:scale(${1.4 - 0.4 * nm});opacity:${Math.max(0, Math.min(1, nm))}">ECG <span style="color:${PINK}">Studio</span></div>`
    + (end ? `<div style="display:flex;gap:26px;align-items:center;margin-top:46px;opacity:${Math.max(0, Math.min(1, ur))};transform:scale(${0.8 + 0.2 * ur})"><div style="padding:20px 46px;border-radius:99px;background:${PINK};color:#160a0d;font:700 52px/1.2 'IBM Plex Sans'">ecgstudio.app</div><img src="${badge('badge-app-store.svg')}" style="height:98px"><img src="${badge('badge-google-play.svg')}" style="height:98px"></div><div style="margin-top:54px;font:500 36px/1.3 'IBM Plex Sans';color:#3f4c58">${NOTE}</div>` : '') + '</div>'; }

(async () => {
  fs.mkdirSync(clipsDir, { recursive: true });
  // the clip frames the stills need (clip → times)
  const need = {}; const add = (c, x) => { (need[c] = need[c] || []).push(+Math.max(0, x).toFixed(3)); };
  for (const t of Object.values(STILLS)) { const s = inScene(t), lt = t - SC[s][0]; if (USES[s]) add(USES[s], lt); if (s === 'rhythms') for (const c of ['af', 'flutter', 'chb']) add(c, lt); if (s === 'prog') { add('programmer', lt); if (lt > 1.25) add('clinic', lt - 1.25); } }
  add('hook', SC.hook[1] - 0.5 / FPS);   // (the frame the burst breaks up)
  const todo = Object.keys(CLIPS).filter((c) => (ONLY ? ONLY.includes(c) : !SKIP)), run = (c) => new Promise((res, rej) => { const p = spawn(process.execPath, [path.join(__dirname, 'promo_tour_clips.js'), clipsDir, c, ...(PREVIEW ? [(need[c] || [0]).join(',')] : [])], { stdio: 'inherit' }); p.on('close', (k) => (k ? rej(new Error('clip ' + c)) : res())); });
  await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length) await run(todo.shift()); }));
  const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] }), page = await browser.newPage({ viewport: { width: W, height: H } }), st = path.join(out, '.stage.html');
  fs.writeFileSync(st, `<!doctype html><meta charset="utf-8"><style>@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&family=IBM+Plex+Sans+Condensed:wght@700&display=block'); html,body{margin:0;overflow:hidden}</style><div id="s"></div>`);
  await page.goto('file://' + st); await page.evaluate(() => Promise.all(["700 90px 'IBM Plex Sans Condensed'", "500 30px 'IBM Plex Sans'", "600 30px 'IBM Plex Sans'", "700 30px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
  const show = (t) => page.evaluate((h) => { document.getElementById('s').innerHTML = h; return Promise.all([...document.images].map((i) => i.decode().catch(() => { throw new Error('image ' + i.src); }))); }, draw(t));
  { const png = path.join(out, `burst-${process.pid}.png`); await show(SC.hook[1] - 0.5 / FPS); await page.screenshot({ path: png }); BURST = tilesOf(png); }
  const times = PREVIEW ? Object.entries(STILLS) : Array.from({ length: TOTAL * FPS }, (_, k) => [k, k / FPS]), file = path.join(out, 'ecgstudio-tour.mp4');
  const ff = PREVIEW ? null : spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (const [k, t] of times) { await show(t);
    if (PREVIEW) await page.screenshot({ path: path.join(out, `still-${k}.png`) });
    else { const b = await page.screenshot({ type: 'jpeg', quality: 95 }); if (!ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r)); } }
  if (ff) { ff.stdin.end(); await new Promise((r) => ff.on('close', r)); }
  fs.rmSync(st, { force: true }); fs.rmSync(BURST.src.slice(7), { force: true }); await browser.close(); console.log(PREVIEW ? 'stills in ' + out : file);
})().catch((e) => { console.error(e); process.exit(1); });
