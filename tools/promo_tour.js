// The showcase, second version (2026-12-22), 1920x1080, silent, in two cuts: about a minute, and under 30 s for the App Store (TOUR_CUT=store). The free simulator leads (VF hook with a shock, an LAD
// occlusion, a bundle branch block, three rhythms, the lead directions), then the course (two shots), Training, and the
// Rhythm Devices Module last (implant and pacing are free; the programmer and the Device clinic carry an in-app purchase tag).
// Full-frame hearts alternate with devices on a light stage with coloured slabs and small blocks like the logo's.
//   node tools/promo_tour.js <outdir> [--skip-clips]                 (records the screens, 4 at a time, then the stage)
//   TOUR_PREVIEW=1 node tools/promo_tour.js <outdir> [--skip-clips]  (stills: records only the frames they need, ~2 min)
// Screens: tools/promo_tour_clips.js (TOUR_CLIPS=hook,pace re-records only these). Timeline: SC; words: TEXT; stills: STILLS.
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process'), { chromium } = require('playwright');
const { logoSvg, ease } = require('./promo_logo.js');
const { CLIPS, T, FPS, lerp, seg } = require('./promo_tour_clips.js');
const out = path.resolve(process.argv[2] || '.'), clipsDir = path.join(out, 'clips'), SKIP = process.argv.includes('--skip-clips'), PREVIEW = !!process.env.TOUR_PREVIEW;
const ONLY = process.env.TOUR_CLIPS ? process.env.TOUR_CLIPS.split(',') : null;
const W = 1920, H = 1080, PINK = '#ef5b7a', BLUE = '#3d7bf2', GREEN = '#2fbf71', GOLD = '#ffcc33', INK = '#13202b';
// scenes: [from, to] (s)
const CUTS = {   // [scene, seconds]; both cuts use the same recordings
  long: [['hook', 4.4], ['phone', 4.2], ['infarct', 4.6], ['tablet', 3.4], ['rhythms', 3.6], ['circuit', 6.4], ['walls', 3.6], ['leads', 3.4], ['course1', 3.4], ['course2', 3.4], ['train', 3.4], ['pace', 3.6], ['prog', 5.4], ['outro', 5]],
  store: [['hook', 4.1], ['phone', 3.4], ['tablet', 2.7], ['rhythms', 3], ['leads', 2.7], ['course1', 2.7], ['course2', 2.5], ['train', 2.4], ['pace', 2.8], ['prog', 3.2]],   // the App Store's limit is 30 s: no end screen
};
const CUT = process.env.TOUR_CUT || 'long', SC = {}; let TOTAL = 0; for (const [k, d] of CUTS[CUT]) { SC[k] = [TOTAL, TOTAL + d]; TOTAL = +(TOTAL + d).toFixed(3); }
const CLINIC = CUT === 'long' ? 2.5 : 1.25;   // (s into the last scene: the clinic's phone flies in)
// words (*pink*)
const TEXT = { phone: 'Block an artery. *Watch the ECG change.*', tablet: 'Simulated live. *No templates.*', infarct: 'Watch an *infarct evolve.*', circuit: 'Find *the circuit.*', broke: 'Break *the circuit.*', walls: 'Thicken the wall. *See the voltage.*', rhythms: 'See every rhythm *in 3D.*', leads: 'See what *each lead* sees.', course1: 'Learn the ECG *from the heart.*', course2: '14 units, *step by step.*', train: 'Then *test yourself.*', pace: 'Implant a *pacemaker.*', prog: 'Then *program it.*' };
const NOTE = 'Free 3D heart simulator. Full course, Training and device programmer are in-app purchases.';
const STILLS = Object.fromEntries(Object.entries({ '01-hook-vf': ['hook', 0.8], '02-shock': ['hook', 1.5], '03-first-beat': ['hook', 2.3], '04a-pull-back': ['hook', 2.62], '04b-logo': ['hook', 3.9], '05-block-artery': ['phone', 0.95], '06-st-rises': ['phone', 3.1], '07a-infarct-early': ['infarct', 1.6], '07b-infarct-late': ['infarct', 4.3], '08-tablet-lbbb': ['tablet', 2.5], '09-rhythms': ['rhythms', 2.7],
  '10a-circuit': ['circuit', 1.4], '10b-adenosine': ['circuit', 4.2], '10c-sinus': ['circuit', 6.1], '11-walls': ['walls', 3.2], '12-leads': ['leads', 1.9], '13-course-lesson': ['course1', 2.5], '14-course-question': ['course2', 2.4], '15-training': ['train', 2.2], '16-implant': ['pace', 0.7], '17-paced': ['pace', 2.6], '18-programmer': ['prog', 1.1], '19-device-clinic': ['prog', 3.1], '20-end': ['outro', 3.5] })
  .filter(([, [k]]) => SC[k]).map(([n, [k, x]]) => [n, +(SC[k][0] + x).toFixed(3)]));
const USES = { hook: 'hook', infarct: 'infarct', circuit: 'circuit', phone: 'phoneSim', tablet: 'tabletSim', leads: 'leads', course1: 'phoneCourse', course2: 'tabletCourse', train: 'train', pace: 'pace' };   // (clip time = scene time)
const PANELS = { rhythms: ['af', 'flutter', 'chb'], walls: ['wallNormal', 'wallThick'] };
const CLEAR = { phone: [60, 960, 90, 960], tablet: [60, 760, 220, 760], course1: [1000, 1900, 200, 800], course2: [60, 940, 250, 660], train: [60, 760, 250, 660], prog: [60, 720, 230, CUT === 'long' ? 720 : 1080] };   // (no squares behind the words)
const inScene = (t) => Object.keys(SC).find((k) => t >= SC[k][0] && t < SC[k][1]);

const back = (u) => { u = Math.max(0, Math.min(1, u)); const c = 1.6; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const tracks = {}, track = (n) => (tracks[n] = tracks[n] || JSON.parse(fs.readFileSync(path.join(clipsDir, n, 'track.json'), 'utf8')));
function frameOf(n, at) { const ks = Object.keys(track(n).frames).map(Number), f = Math.max(0, Math.round(at * FPS)); const k = ks.reduce((a, b) => (Math.abs(b - f) < Math.abs(a - f) ? b : a)); const base = path.join(clipsDir, n, `f${String(k).padStart(4, '0')}`); return { k, src: 'file://' + base + (fs.existsSync(base + '.webp') ? '.webp' : '.jpg'), ...track(n).frames[k] }; }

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
  return { z, x: rnd(i + 50) * W + Math.sin(t * 0.8 + i) * 30, y: ((rnd(i + 90) * (H + 300) - t * sp) % (H + 300) + H + 300) % (H + 300) - 150, rot: (rnd(i + 130) - 0.5) * 60 + t * (rnd(i + 170) - 0.5) * 70, col: ['#f6a4b6', '#5b8bff', '#2fd089', '#f6a4b6', '#9bbcf8', '#8fdcb5'][Math.floor(rnd(i + 210) * 6)], a: Math.min(1, op * 1.25) * (0.7 + 0.3 * rnd(i + 250)) }; }
const avoided = (av, x, y, z) => av && (av.length === 4 ? x > av[0] - z * 0.7 && x < av[1] + z * 0.7 && y > av[2] - z * 0.7 && y < av[3] + z * 0.7 : Math.abs(x - W / 2) < av[0] && Math.abs(y - H / 2) < av[1]);
// (avoid: a half-size kept clear around the centre, or a clear box [x0, x1, y0, y1] for the words)
// a block like the logo's: three shaded faces, edge e, slightly turned
const shade = (c, k) => `color-mix(in srgb, ${k > 0 ? '#fff' : '#0b1a30'} ${Math.abs(k) * 100}%, ${c})`;
function block(x, y, e, c, a, rot) { if (e < 1) return ''; const w = e * 0.866, h = e / 2; return `<g opacity="${a.toFixed(2)}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})"><path d="M0 ${-e}L${w} ${-h}L0 0L${-w} ${-h}Z" fill="${shade(c, 0.35)}"/><path d="M${-w} ${-h}L0 0V${e}L${-w} ${h}Z" fill="${shade(c, -0.28)}"/><path d="M${w} ${-h}L0 0V${e}L${w} ${h}Z" fill="${c}"/></g>`; }
function squares(t, n, op, avoid, o = {}) { let s = '';
  for (let i = 0; i < n; i++) { const { x, y, z, col, a, rot } = squareAt(i, t, op); if (avoided(avoid, x, y, z)) continue;
    s += block(x, y, z * 0.52 * (o.grow ? back(o.grow - rnd(i + 330) * 0.5) : 1), col, a, rot * 0.25); }
  return `<svg style="position:absolute;inset:0" width="${W}" height="${H}">${s}</svg>`; }
// a slanted slab of colour sweeping in behind a device
const tintOf = (c) => `color-mix(in srgb, ${c} 32%, #f4f6fb)`;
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

const HEART = { x: 0, y: -110, s: 0.55 };   // (the heart's place and size as the logo takes over)
// the shock's rays
const rays = (u) => { let r = ''; for (let i = 0; i < 22; i++) { const a = i / 22 * 2 * Math.PI + rnd(i) * 0.2, r0 = 380 + ease(Math.min(1, u / 0.35)) * 520 * (0.7 + rnd(i + 9) * 0.6), len = 260 * Math.max(0, 1 - u / 0.4) * (0.5 + rnd(i + 30)); if (len > 2) r += `<path d="M${(1190 + Math.cos(a) * r0).toFixed(0)} ${(540 + Math.sin(a) * r0).toFixed(0)}l${(Math.cos(a) * len).toFixed(0)} ${(Math.sin(a) * len).toFixed(0)}" stroke="${i % 3 ? '#fff' : PINK}" stroke-width="${8 + 8 * rnd(i + 60)}" stroke-linecap="round"/>`; } return `<svg style="position:absolute;inset:0" width="${W}" height="${H}">${r}</svg>`; };

const band = `<div style="position:absolute;inset:0 0 auto 0;height:176px;background:#f4f6fb"></div>`;
// full-height panels slamming in one at a time, each a heart, its name and its live strip
function panels(list, lt, lead, name, gain, img) { const pw = W / list.length; return list.map(([n, label, col], i) => { const u = back((lt - i * 0.55) / 0.4), f = frameOf(n, lt);
  return `<div style="position:absolute;left:${i * pw}px;top:0;width:${pw}px;height:1080px;overflow:hidden;transform:translateY(${(1 - u) * (i % 2 ? -1200 : 1200)}px);border-left:${i ? 8 : 0}px solid ${col};box-sizing:border-box;background:linear-gradient(${tintOf(col)},#f4f6fb 75%)"><img src="${f.src}" style="position:absolute;left:${(pw - img) / 2}px;top:-10px;width:${img}px">${strip(n, f, lead, name, 32, 850, pw - 64, 190, 2.6 * pw / 640, { sw: 4, gain, base: 0.66 })}<div style="position:absolute;left:28px;top:778px;padding:9px 20px 11px;border-radius:12px;background:${col};color:#fff;font:700 38px/1 'IBM Plex Sans Condensed'">${label}</div></div>`; }).join(''); }
// the two AV-node pathways traced (the wave seen inside the contour), named, with the way round
function outline(fr, a) { const k = W / 1280, P = (q) => q.map((p) => [p[0] * k, p[1] * k]), D = (q) => 'M' + q.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L'), S = P(fr.slow), F = P(fr.fast), mean = (q) => [0, 1].map((i) => q.reduce((x, p) => x + p[i], 0) / q.length), c = mean(S.concat(F)); let h = '';
  [[S, '#e0269f', 'Slow pathway: down'], [F, '#0a9fc4', 'Fast pathway: back up']].forEach(([q, col, txt], i) => { const m = mean(q), dx = m[0] - c[0], dy = m[1] - c[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, off = q.map((p) => [p[0] + ux * 74, p[1] + uy * 74]).slice(Math.round(q.length * 0.12), Math.round(q.length * 0.88)), lx = m[0] + ux * 120, right = ux > 0, ly = m[1] + uy * 120;
    h += `<mask id="mk${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><path d="${D(q)}" stroke="#fff" stroke-width="66" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${D(q)}" stroke="#000" stroke-width="42" fill="none" stroke-linecap="round" stroke-linejoin="round"/></mask><rect width="${W}" height="${H}" fill="${col}" mask="url(#mk${i})"/>`
      + `<marker id="ar${i}" viewBox="0 0 10 10" refX="4" refY="5" markerWidth="3.6" markerHeight="3.6" orient="auto"><path d="M0 0L10 5L0 10Z" fill="${col}"/></marker><path d="${D(off)}" fill="none" stroke="#fff" stroke-width="17" stroke-linecap="round"/><path d="${D(off)}" fill="none" stroke="${col}" stroke-width="9" stroke-dasharray="24 18" stroke-dashoffset="${(-fr.t * 0.3).toFixed(1)}" marker-end="url(#ar${i})"/>`;
    const tw = txt.length * 19 + 44, bx = right ? lx : lx - tw; h += `<rect x="${bx}" y="${ly - 32}" width="${tw}" height="62" rx="14" fill="${col}"/><text x="${bx + tw / 2}" y="${ly + 12}" text-anchor="middle" font-family="IBM Plex Sans Condensed" font-weight="700" font-size="40" fill="#fff">${txt}</text>`; });
  return `<svg style="position:absolute;inset:0;opacity:${a}" width="${W}" height="${H}">${h}</svg>`; }

function draw(t) {
  const s = inScene(t) || 'outro', lt = t - SC[s][0], fr = USES[s] && frameOf(USES[s], lt); let h = '', bg = '#f4f6fb';
  if (s === 'hook') { const sh = lt - T.shock, shake = sh >= 0 && sh < 0.5 ? (0.5 - sh) * 40 : 0, SW = 2.86, k = ease(seg(lt, 2.35, 2.84));   // (SW: the beat passes from the heart to the logo)
    // the shock: a gold burst behind the heart, one frame of white over it
    if (sh >= 0 && sh < 0.9) h += `<div style="position:absolute;inset:0;background:radial-gradient(circle at 1190px 540px,#fff 0,#ffe27a 16%,${GOLD} 42%,rgba(255,204,51,.35) 100%);opacity:${1 - ease(sh / 0.9)}"></div>` + rays(sh);
    // the heart: right of the words, then to the middle at the logo's size and angle
    const x = lerp(230, HEART.x, k) + Math.sin(t * 90) * shake, y = lerp(0, HEART.y, k) + Math.cos(t * 77) * shake;
    if (lt < SW + 0.1) h += `<div style="position:absolute;inset:0;transform:translate(${x}px,${y}px) scale(${lerp(1.04, HEART.s, k)});opacity:${1 - seg(lt, SW, SW + 0.1)}">${hero(fr)}</div>`;
    h += sh < 0 ? words('This heart is in *VF.*', lt, 90, 390, 144, INK, 640) : sh < 0.85 ? words('SHOCK.', sh + 0.12, 90, 410, 230, INK, 800) : '';
    if (sh >= 0 && sh < 0.1) h += `<div style="position:absolute;inset:0;background:#fff;opacity:${1 - sh / 0.1}"></div>`;
    if (lt >= SW) { const u = lt - SW, p = Math.min(1, u / 0.35); h = squares(t, 60, 0.9, [560, 400], { grow: u / 0.5 }) + h + logoBlock(0.98 + u, false, { drop: 5, a: seg(u, 0, 0.08), pop: 1 + 0.14 * Math.sin(p * Math.PI) * (1 - p * 0.3), nm: 0.7 + (u - 0.45) }); } }
  else if (s === 'phone') { const z = back((lt - 1.75) / 0.45);   // (V3 blown up out of the phone's ECG once the artery is blocked)
    h = slab(lt / 0.4, PINK, 980, 760) + squares(t, 34, 0.7, CLEAR[s]) + device('phoneSim', fr, 1230, 40, 462, 14, 62, lt, { tilt: [-16, 4, 5], push: [1 + 0.02 * lt, 0.5, 0.5] }) + words(TEXT.phone, lt, 90, 110, 128, INK, 900)
      + (z > 0 ? strip('phoneSim', fr, 8, 'V3', 90, 620, 1500, 360, 3.2, { sw: 7, gain: 0.42, base: 0.5, css: `transform-origin:92% 40%;transform:scale(${Math.max(0.02, z)}) rotate(${(1 - z) * -10 - 1.5}deg);` }) : ''); }
  else if (s === 'tablet') h = slab(lt / 0.4, BLUE, 1120, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('tabletSim', fr, 760, 170, 1090, 19, 44, lt, { tilt: [-13, 5, 2], from: [1500, -200], push: [1 + 0.03 * lt, 0.4, 0.5], over: fr.lbb && lt > T.lbbb + 0.15 ? callout('tabletSim', 1090 - 38, fr.lbb, 'Left bundle blocked', (lt - T.lbbb - 0.15) / 0.35) : '' }) + words(TEXT.tablet, lt, 90, 280, 126, INK, 620);
  else if (s === 'rhythms') h = panels([['af', 'Atrial fibrillation', PINK], ['flutter', 'Atrial flutter', BLUE], ['chb', 'Complete heart block', GREEN]], lt, 1, 'II', 0.75, 680) + band + words(TEXT.rhythms, lt, 0, 34, 112, INK, W, 'center');
  else if (s === 'walls') h = panels([['wallNormal', 'Normal heart', BLUE], ['wallThick', 'Thick left ventricle (LVH)', PINK]], lt, 10, 'V5', 0.45, 860) + band + words(TEXT.walls, lt, 0, 34, 112, INK, W, 'center');
  else if (s === 'infarct') { const n = 5, names = ['15 min', '1 h', '12 h', '2 days', '1 month'], ts = Object.values(track('infarct').frames), since = lt - (Math.min(...Object.entries(track('infarct').frames).filter(([, f]) => f.k === fr.k).map(([f]) => +f)) / FPS || 0), pos = fr.k - (fr.k && !PREVIEW ? 1 - ease(Math.min(1, since / 0.25)) : 0), X = 90, WW = 800;
    h = slab(lt / 0.4, tintOf('#8a63d2'), 1000, 760) + `<div style="position:absolute;inset:0;transform:translate(400px,-70px)">${hero(fr)}</div>` + words(TEXT.infarct, lt, 90, 150, 140, INK, 900);
    // the app's time slider, drawn large
    h += `<div style="position:absolute;left:${X}px;top:530px;width:${WW}px;height:14px;border-radius:9px;background:#d5dcea"><div style="width:${pos / (n - 1) * 100}%;height:100%;border-radius:9px;background:${PINK}"></div><div style="position:absolute;left:${pos / (n - 1) * 100}%;top:-17px;width:48px;height:48px;margin-left:-24px;border-radius:50%;background:${PINK};border:6px solid #fff;box-sizing:border-box;box-shadow:0 6px 18px rgba(10,20,40,.35)"></div></div>`
      + names.map((q, i) => `<div style="position:absolute;left:${X + i / (n - 1) * WW - 100}px;top:576px;width:200px;text-align:center;font:${i === fr.k ? 700 : 600} ${i === fr.k ? 38 : 30}px/1 'IBM Plex Sans';color:${i === fr.k ? PINK : '#7b8896'}">${q}</div>`).join('');
    const w = 1800, secs = 5; h += strip('infarct', fr, 8, 'V3', 60, 730, w, 300, secs, { sw: 6, gain: 0.36, base: 0.44 });
    for (const [bt, name] of fr.beats) { const x = 60 + w - 26 - (fr.t - bt) / 1000 * w / secs; if (x > 150 && fr.t - bt > 60) h += `<div style="position:absolute;left:${Math.min(x + 20, 1735)}px;top:744px;white-space:nowrap;padding:7px 15px 9px;border-radius:10px;background:#5b2430;color:#fff;font:700 28px/1 'IBM Plex Sans Condensed';opacity:${Math.min(1, (fr.t - bt) / 160)}">${name}</div>`; } }
  else if (s === 'circuit') { const a = seg(fr.z, 0.55, 1), broke = Object.entries(track('circuit').frames).filter(([, f]) => f.broke).map(([f]) => +f / FPS), bt = broke.length ? lt - Math.min(...broke) : -1;
    h = slab(lt / 0.4, tintOf(GREEN), 1000, 760) + (bt >= 0 && bt < 0.7 ? `<div style="position:absolute;inset:0;background:${BLUE};opacity:${0.35 * (1 - bt / 0.7)}"></div>` : '') + hero(fr);
    h += `<div style="position:absolute;inset:0;background:linear-gradient(90deg,#f4f6fb 24%,rgba(244,246,251,.85) 36%,rgba(244,246,251,0) 52%);opacity:${fr.z}"></div>`;
    if (a > 0 && fr.slow) h += outline(fr, a);
    h += strip('circuit', fr, 1, 'II', 60, 830, 1800, 200, 5, { sw: 5, gain: 0.85, base: 0.6 }) + (lt < 2.5 ? words(TEXT.circuit, lt, 90, 190, 144, INK, 640) : words(TEXT.broke, lt - 2.6, 90, 190, 144, INK, 640))
      + (lt < 2.5 ? pill('AVNRT, slowed 4×', 94, 500, '#5d6b78', (lt - 0.3) / 0.2) : lt > 2.9 ? pill('Adenosine given', 94, 500, BLUE, (lt - 2.9) / 0.2) : ''); }
  else if (s === 'leads') { h = slab(lt / 0.4, '#e3ebfb', 1180, 1100) + `<div style="position:absolute;inset:0;transform:translate(-370px,-10px)">${hero(fr)}</div>`; const L = [['I', 0, '#ffc53d'], ['II', 1, '#ffc53d'], ['V1', 6, '#38c6e8'], ['V5', 10, '#38c6e8']];
    L.forEach(([n, i, c], k) => { const u = back((lt - 0.15 - k * 0.08) / 0.35), on = fr.hi === n; h += strip('leads', fr, i, n, 1250 + (on ? -40 : 0) + (1 - u) * 800, 330 + k * 180, 620, 162, 2.4, { sw: 4, hi: on ? c : null, gain: 0.55, css: on ? '' : 'opacity:.6;' }); });
    h += `` + words(TEXT.leads, lt, 1000, 60, 116, INK, 880, 'right'); }
  else if (s === 'course1') h = slab(lt / 0.4, GREEN, 200, 760) + squares(t, 34, 0.7, CLEAR[s]) + device('phoneCourse', fr, 350, 62, 440, 14, 60, lt, { tilt: [15, 4, -4], from: [-1300, 300], push: [1 + 0.01 * lt, 0.5, 0.4] }) + words(TEXT.course1, lt, 1030, 250, 140, INK, 830) + pill('Units 1–4 free', 1034, 720, GREEN, (lt - 0.8) / 0.3);
  else if (s === 'course2') h = slab(lt / 0.4, GREEN, 1080, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('tabletCourse', fr, 980, 60, 830, 18, 44, lt, { tilt: [-12, 4, 3], push: [1 + 0.015 * lt, 0.5, 0.6] }) + words(TEXT.course2, lt, 90, 320, 142, INK, 800);
  else if (s === 'train') h = slab(lt / 0.4, BLUE, 1120, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('train', fr, 760, 170, 1090, 19, 44, lt, { tilt: [-13, 4, -2], from: [1400, 500], push: [1 + 0.03 * lt, 0.7, 0.2] }) + words(TEXT.train, lt, 90, 320, 142, INK, 600);
  else if (s === 'pace') { h = slab(lt / 0.4, tintOf(BLUE), 1000, 760) + `<div style="position:absolute;inset:0;transform:translateX(370px)">${hero(fr)}</div>` + strip('pace', fr, 1, 'II', 60, 830, 1800, 200, 5, { sw: 5, gain: 0.55, base: 0.5 }) + words(TEXT.pace, lt, 80, 230, 136, INK, 720); }
  else if (s === 'prog') { const c = lt - CLINIC, k = ease(seg(c, 0, 0.5));
    h = slab(lt / 0.4, PINK, 1000, 900) + squares(t, 34, 0.7, CLEAR[s]) + device('programmer', frameOf('programmer', lt), 755 - 25 * k, 170, 1090, 19, 44, lt, { tilt: [lerp(-14, -20, k), 5, 2], from: [1500, 200], push: [1.02 + 0.03 * lt - 0.06 * k, 0.25, 0.15] });
    if (c > 0) h += device('clinic', frameOf('clinic', c), 1370, 60, 450, 14, 60, c, { tilt: [-8, 3, -3], from: [500, 1200] });
    h += words(TEXT.prog, lt, 80, 270, 122, INK, 640) + pill('In-app purchase', 92, 575, '#5d6b78', (lt - 0.3) / 0.2) + (SC.outro ? '' : `<div style="position:absolute;left:94px;top:960px;width:600px;font:500 28px/1.35 'IBM Plex Sans';color:#3f4c58">${NOTE}</div>`); }
  else h = squares(t, 70, 0.8, [860, 430]) + logoBlock(lt * 1.6, true);
  return `<div style="position:absolute;inset:0;background:${bg};overflow:hidden">${h}</div>`;
}
const badge = (f) => 'file://' + path.join(__dirname, 'promo_assets', f);
function logoBlock(lt, end, o = {}) { const nm = back(((o.nm ?? lt) - 0.7) / 0.4), ur = back((lt - 1.4) / 0.4);
  return `<div style="position:absolute;left:0;top:${end ? 110 : 230}px;width:${W}px;display:flex;flex-direction:column;align-items:center;color:${INK}"><div style="width:${end ? 300 : 380}px;height:${end ? 300 : 380}px;opacity:${o.a ?? 1};transform:scale(${o.pop || 1})">${logoSvg(Math.max(0, o.drop ? lt : lt * 1.3), 420, o.drop).replace('<svg', '<svg style="width:100%;height:100%"')}</div><div style="font:700 ${end ? 140 : 170}px/1 'IBM Plex Sans Condensed';margin-top:10px;transform:scale(${1.4 - 0.4 * nm});opacity:${Math.max(0, Math.min(1, nm))}">ECG <span style="color:${PINK}">Studio</span></div>`
    + (end ? `<div style="display:flex;gap:26px;align-items:center;margin-top:46px;opacity:${Math.max(0, Math.min(1, ur))};transform:scale(${0.8 + 0.2 * ur})"><div style="padding:20px 46px;border-radius:99px;background:${PINK};color:#160a0d;font:700 52px/1.2 'IBM Plex Sans'">ecgstudio.app</div><img src="${badge('badge-app-store.svg')}" style="height:98px"><img src="${badge('badge-google-play.svg')}" style="height:98px"></div><div style="margin-top:54px;font:500 36px/1.3 'IBM Plex Sans';color:#3f4c58">${NOTE}</div>` : '') + '</div>'; }

(async () => {
  fs.mkdirSync(clipsDir, { recursive: true });
  // the clip frames the stills need (clip → times)
  const need = {}; const add = (c, x) => { (need[c] = need[c] || []).push(+Math.max(0, x).toFixed(3)); };
  for (const t of Object.values(STILLS)) { const s = inScene(t), lt = t - SC[s][0]; if (USES[s]) add(USES[s], lt); for (const c of PANELS[s] || []) add(c, lt); if (s === 'prog') { add('programmer', lt); if (lt > CLINIC) add('clinic', lt - CLINIC); } }
  const todo = Object.keys(CLIPS).filter((c) => (ONLY ? ONLY.includes(c) : !SKIP)), run = (c) => new Promise((res, rej) => { const p = spawn(process.execPath, [path.join(__dirname, 'promo_tour_clips.js'), clipsDir, c, ...(PREVIEW ? [(need[c] || [0]).join(',')] : [])], { stdio: 'inherit' }); p.on('close', (k) => (k ? rej(new Error('clip ' + c)) : res())); });
  await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length) await run(todo.shift()); }));
  const st = path.join(out, `.stage-${process.pid}.html`), file = path.join(out, `ecgstudio-tour-${CUT}.mp4`);
  fs.writeFileSync(st, `<!doctype html><meta charset="utf-8"><style>@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&family=IBM+Plex+Sans+Condensed:wght@700&display=block'); html,body{margin:0;overflow:hidden}</style><div id="s"></div>`);
  const stage = async (times, each) => { const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] }), page = await browser.newPage({ viewport: { width: W, height: H } });
    await page.goto('file://' + st); await page.evaluate(() => Promise.all(["700 90px 'IBM Plex Sans Condensed'", "500 30px 'IBM Plex Sans'", "600 30px 'IBM Plex Sans'", "700 30px 'IBM Plex Sans'"].map((f) => document.fonts.load(f))));
    for (const [k, t] of times) { await page.evaluate((h) => { document.getElementById('s').innerHTML = h; return Promise.all([...document.images].map((i) => i.decode().catch(() => { throw new Error('image ' + i.src); }))); }, draw(t)); await each(page, k); } await browser.close(); };
  if (PREVIEW) { await stage(Object.entries(STILLS), (page, k) => page.screenshot({ path: path.join(out, `still-${k}.png`) })); fs.rmSync(st, { force: true }); console.log(`stills in ${out} (${CUT}, ${TOTAL} s)`); return; }
  const N = Math.round(TOTAL * FPS), PARTS = 4, parts = await Promise.all(Array.from({ length: PARTS }, async (_, p) => {
    const a = Math.round(p * N / PARTS), b = Math.round((p + 1) * N / PARTS), f = path.join(out, `.part-${CUT}-${p}.mp4`), ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '15', '-pix_fmt', 'yuv420p', f], { stdio: ['pipe', 'inherit', 'inherit'] });
    await stage(Array.from({ length: b - a }, (_, i) => [a + i, (a + i) / FPS]), async (page) => { const im = await page.screenshot({ type: 'jpeg', quality: 95 }); if (!ff.stdin.write(im)) await new Promise((r) => ff.stdin.once('drain', r)); });
    ff.stdin.end(); await new Promise((r) => ff.on('close', r)); return f; }));
  const lst = path.join(out, `.parts-${CUT}.txt`); fs.writeFileSync(lst, parts.map((f) => `file '${f}'`).join('\n'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-f', 'lavfi', '-t', String(TOTAL), '-i', 'anullsrc=r=48000:cl=stereo', '-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file], { stdio: 'inherit' });
  for (const f of [...parts, lst, st]) fs.rmSync(f, { force: true }); console.log(file, TOTAL + ' s');
})().catch((e) => { console.error(e); process.exit(1); });
