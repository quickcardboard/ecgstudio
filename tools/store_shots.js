// Store screenshots for Google Play and the App Store: one set, each screen of the app in a phone frame under a headline
// (white IBM Plex Sans Condensed with one coloured word, a light subline, a glow in that colour), the phone running off
// the bottom, as the first Play set. Each is drawn at the store's exact size, so nothing is scaled by the store:
//   apple-*.png  1320×2868  (App Store, iPhone 6.9"; App Store Connect scales it down for the smaller iPhones)
//   play-*.png   1080×2160  (Google Play, phone; 2:1 is the tallest Play accepts)
// The screens are captured from the built pages at 393×798, 3× (an iPhone 16's screen below its status bar).
// --tablet: the same screens on a 13" iPad held upright (1032×1352, 2×, below its status bar; the course runs upright
// only), in a tablet frame under the headline:
//   ipad-*.png         2064×2752  (App Store, iPad 13")
//   play-tablet-*.png  1440×2560  (Google Play, 7" and 10" tablets; 9:16)
// Not part of the build.
//   node tools/store_shots.js <outdir> [--tablet] [--skip-capture] [names]   (names: e.g. hero,patient; all by default)
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const TABLET = process.argv.includes('--tablet');
const root = path.resolve(__dirname, '..'), out = path.resolve(process.argv[2] || 'store-shots'), raw = path.join(out, TABLET ? 'raw-tablet' : 'raw');
const SKIP = process.argv.includes('--skip-capture'), ONLY = (process.argv.slice(3).find((a) => !a.startsWith('--')) || '').split(',').filter(Boolean);
const sim = 'file://' + path.join(root, 'index.html');
const SB = 54;   // (the phone's status bar, drawn by the frame: the app is captured below it)
const TSB = 24;   // (the tablet's status bar)
const PHONE = TABLET ? { viewport: { width: 1032, height: 1376 - TSB }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 393, height: 852 - SB }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const FONTS = path.join(root, 'app', 'node_modules', '@fontsource');
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

// [name, headline (the *word* coloured), subline, colour, chip or null]
const SLIDES = [
  ['hero', 'A 3D heart that writes its own *12-lead ECG*', 'Change the heart, and every lead changes with it', '#ef5b7a', null],
  ['course', 'Learn the ECG *from the heart*', 'A full course, from the wiring of the heart to the 12-lead', '#ef5b7a', null],
  ['stemi', 'See *why* the ST rises', 'Each lesson shows the heart behind the tracing', '#f0b429', 'Anterior STEMI'],
  ['question', 'A new ECG *every time*', 'Name the rhythm and every finding', '#f0b429', null],
  ['result', 'Graded *finding by finding*', 'A rating for every skill, and reviews of what you missed', '#3ecf8e', null],
  ['patient', 'Run a *device clinic*', 'More than 200 patient scenarios, each visit a new patient', '#5aa9ff', null],
  ['programmer', 'A full *pacemaker programmer*', 'EGMs, thresholds, sensing, modes and timing', '#5aa9ff', null],
  ['infarct', 'Block an artery, watch the *infarct evolve*', 'From the first hour to the old scar', '#ef5b7a', null],
];

async function capture(browser) {
  fs.mkdirSync(raw, { recursive: true });
  const want = (n) => !ONLY.length || ONLY.includes(n);
  const shot = (p, n) => p.screenshot({ path: path.join(raw, n + '.png') });
  const seen = () => { localStorage.setItem('ecgstudio.tour', '1'); };
  // the simulator: a sinus heart, then a proximal LAD occlusion at 1 hour, V1–V3 shown
  if (want('hero') || want('infarct')) {
    const ctx = await browser.newContext(PHONE); await ctx.addInitScript(seen);
    const p = await ctx.newPage(); await p.goto(sim);
    await p.waitForFunction(() => window.ECGStudioApp && window.ECGStudioApp.sim, null, { timeout: 120000 });
    await p.waitForTimeout(16000);
    if (want('hero')) await shot(p, 'hero');
    if (want('infarct')) {
      await p.evaluate(() => { const A = window.ECGStudioApp; A.tour.occlude(A.model.coronary.branches.LAD[0]); });   // (the tutorial's hook: it also refreshes the reading)
      await p.waitForTimeout(12000);
      await p.evaluate(() => window.ECGStudioApp.tour.group(2));   // (V1–V3 on the phone's strip: the ST rise; the strip's title stays the rhythm)
      await p.waitForTimeout(6000); await shot(p, 'infarct');
    }
    await ctx.close();
  }
  // the course: lesson 12.1, its first teaching screen and the tombstone ST
  if (want('course') || want('stemi')) {
    const ctx = await browser.newContext(PHONE);
    await ctx.addInitScript(() => { localStorage.setItem('ecgstudio.premiumPreview', '1'); localStorage.setItem('ecgstudio.owned.training', '1'); localStorage.setItem('ecgstudio.tour', '1'); });
    const p = await ctx.newPage(); await p.goto(sim + '?learn&lesson=12.1');
    await p.waitForFunction(() => window.ECGLearn, null, { timeout: 120000 });
    for (const [si, n] of [[1, 'course'], [4, 'stemi']]) {
      if (!want(n)) continue;
      await p.evaluate((s) => window.ECGLearn.start('12.1', s), si);
      await p.waitForTimeout(7000); await shot(p, n);
    }
    await ctx.close();
  }
  // Training (unlocked in a temporary copy): a question being answered, then its result
  if (want('question') || want('result')) {
    const tmp = fs.mkdtempSync(path.join(root, 'app', '.shots-')), file = path.join(tmp, 'training.html');
    fs.writeFileSync(file, fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8').replace('<meta name="premium" content="1">', '<meta name="premium" content="0">'));
    try {
      const ctx = await browser.newContext(PHONE), p = await ctx.newPage();
      await p.goto('file://' + file);
      await p.waitForFunction(() => { const b = document.getElementById('hubTrain'); return b && b.offsetParent; }, null, { timeout: 120000 });
      await p.waitForTimeout(1500); await p.tap('#hubTrain');
      await p.waitForFunction(() => document.getElementById('loading').hidden && !document.getElementById('kbd').hidden, null, { timeout: 180000, polling: 300 });
      await p.waitForTimeout(1500);
      // (a fixed ECG, not a random one: sinus rhythm with left bundle branch block, as a review item, then shown as Train)
      await p.evaluate(() => { const T = window.ECGTraining; T.goHome(); T.st.reviews.push({ id: 'shot', recipe: { rhythm: 'sinus', rate: 74, seed: 11, abn: [{ k: 'lbbb' }] }, due: 0 }); T.st.mode = 'review'; T.st.reviewRun = ['shot']; document.getElementById('home').hidden = true; T.nextItem(); });
      await p.waitForFunction(() => window.ECGTraining.st.item && document.getElementById('loading').hidden, null, { timeout: 180000, polling: 300 });
      await p.evaluate(() => { window.ECGTraining.st.mode = 'train'; });
      await p.waitForTimeout(1500);
      await p.evaluate(() => { const T = window.ECGTraining; T.pick(T.st.item.key.rhythm); });   // (the rhythm named, the finding being typed)
      for (const ch of 'left') { await p.locator('button[data-k="' + ch + '"]').first().tap(); await p.waitForTimeout(120); }
      await p.waitForTimeout(500); await shot(p, 'question');
      await p.evaluate(() => { const T = window.ECGTraining, k = T.st.item.key; T.st.typed = ''; T.pick(k.rhythm); for (const f of k.findings) T.pick(f.id); T.submit(); });
      await p.waitForFunction(() => !document.getElementById('result').hidden, null, { timeout: 30000 });
      await p.waitForTimeout(1500); await shot(p, 'result');
      await ctx.close();
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  }
  // the Device clinic: a new patient (an atrial lead dislodged, seed 5), then the programmer at interrogation
  if (want('patient') || want('programmer')) {
    const ctx = await browser.newContext(PHONE); await ctx.addInitScript(seen);
    const p = await ctx.newPage(); await p.goto(sim + '?clinic&case=aDislodge&seed=5');
    await p.waitForSelector('#c_brady', { timeout: 120000 }); await p.waitForTimeout(3000);
    await p.click('#c_brady'); await p.waitForSelector('#cGo'); await p.waitForTimeout(800);
    if (want('patient')) await shot(p, 'patient');
    await p.click('#cGo'); await p.waitForTimeout(14000);
    if (want('programmer')) await shot(p, 'programmer');
    await ctx.close();
  }
}

const font = (dir, file) => 'file://' + path.join(FONTS, dir, 'files', file);
function page([name, head, sub, color, chip], W, H) {
  const img = 'file://' + path.join(raw, name + '.png');
  const headHtml = head.replace(/\*(.+?)\*/g, `<em>$1</em>`);
  // (sizes in CSS px of a W-wide canvas: the phone ~80% wide, its screen 393×852 scaled to fit)
  const pw = Math.round(W * 0.8), bez = Math.round(pw * 0.035), sw = pw - 2 * bez, sh = Math.round(sw * 852 / 393), sb = sw * SB / 393;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Cond; font-weight: 700; src: url(${font('ibm-plex-sans-condensed', 'ibm-plex-sans-condensed-latin-700-normal.woff2')}); }
@font-face { font-family: Sans; font-weight: 400; src: url(${font('ibm-plex-sans', 'ibm-plex-sans-latin-400-normal.woff2')}); }
@font-face { font-family: Sans; font-weight: 500; src: url(${font('ibm-plex-sans', 'ibm-plex-sans-latin-500-normal.woff2')}); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
body { position: relative; background: #0b131a; color: #fff; font-family: Sans; }
.glow { position: absolute; inset: 0; background:
  radial-gradient(ellipse 90% 55% at 50% 62%, ${color}38, transparent 70%),
  radial-gradient(ellipse 70% 30% at 50% 0%, ${color}22, transparent 75%),
  linear-gradient(#0e1922, #081016); }
.trace { position: absolute; left: 0; right: 0; top: ${Math.round(H * 0.33)}px; height: ${Math.round(W * 0.3)}px; opacity: 0.22; }
.text { position: absolute; left: ${Math.round(W * 0.07)}px; right: ${Math.round(W * 0.07)}px; top: ${Math.round(W * 0.1)}px; text-align: center; }
h1 { margin: 0; font: 700 ${(W * 0.088).toFixed(1)}px/1.06 Cond; letter-spacing: -0.005em; text-wrap: balance; }
h1 em { font-style: normal; color: ${color}; }
p { margin: ${Math.round(W * 0.03)}px auto 0; max-width: 92%; font: 400 ${(W * 0.043).toFixed(1)}px/1.3 Sans; color: #b9c6d2; text-wrap: balance; }
.phone { position: absolute; left: ${Math.round((W - pw) / 2)}px; top: var(--top); width: ${pw}px; height: ${sh + 2 * bez}px; box-sizing: border-box;
  padding: ${bez}px; border-radius: ${Math.round(pw * 0.15)}px; background: linear-gradient(145deg, #3a4651, #151c23 40%, #252f38);
  box-shadow: 0 0 0 ${Math.max(1, Math.round(pw * 0.004))}px #55626e, 0 ${Math.round(W * 0.04)}px ${Math.round(W * 0.12)}px #000c, 0 0 ${Math.round(W * 0.2)}px ${color}30; }
.screen { position: relative; width: ${sw}px; height: ${sh}px; border-radius: ${Math.round(pw * 0.12)}px; overflow: hidden; background: #0b131a; }
.screen img { display: block; width: 100%; height: ${(sh - sb).toFixed(2)}px; }
.sbar { height: ${sb.toFixed(2)}px; display: flex; align-items: center; justify-content: space-between; padding: 0 ${(sw * 0.085).toFixed(1)}px 0 ${(sw * 0.1).toFixed(1)}px; font: 500 ${(sw * 0.042).toFixed(1)}px/1 Sans; color: #fff; }
.sbar svg { height: ${(sw * 0.032).toFixed(1)}px; }
.island { position: absolute; top: ${Math.round(sw * 0.025)}px; left: 50%; width: ${Math.round(sw * 0.3)}px; height: ${Math.round(sw * 0.085)}px; transform: translateX(-50%); border-radius: 999px; background: #000; }
.chip { position: absolute; right: ${Math.round(W * 0.03)}px; top: var(--chip); padding: ${Math.round(W * 0.022)}px ${Math.round(W * 0.035)}px; border-radius: 999px;
  background: #121d27ee; border: ${Math.max(1, Math.round(W * 0.003))}px solid ${color}; font: 500 ${(W * 0.036).toFixed(1)}px/1 Sans; color: #e3eaf0;
  box-shadow: 0 ${Math.round(W * 0.015)}px ${Math.round(W * 0.05)}px #0009; display: flex; align-items: center; gap: ${Math.round(W * 0.018)}px; }
.chip i { width: ${Math.round(W * 0.022)}px; height: ${Math.round(W * 0.022)}px; border-radius: 50%; background: ${color}; box-shadow: 0 0 ${Math.round(W * 0.02)}px ${color}; }
</style></head><body>
<div class="glow"></div>
<svg class="trace" viewBox="0 0 400 100" preserveAspectRatio="none"><path d="M0 60 H60 l6 -6 6 6 H90 l4 6 6 -52 6 62 4 -10 H150 q10 -14 22 0 H240 l6 -6 6 6 H270 l4 6 6 -52 6 62 4 -10 H330 q10 -14 22 0 H400" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
<div class="text"><h1>${headHtml}</h1><p>${sub}</p></div>
<div class="phone"><div class="screen"><div class="sbar"><span>9:41</span><svg viewBox="0 0 64 12"><g fill="#fff"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="6" width="3" height="6" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/><rect x="36" y="0.5" width="24" height="11" rx="3" fill="none" stroke="#fff" stroke-opacity=".5"/><rect x="38" y="2.5" width="18" height="7" rx="1.5"/><rect x="61" y="4" width="2" height="4" rx="1" fill-opacity=".5"/></g></svg></div><img src="${img}"><div class="island"></div></div></div>
${chip ? `<div class="chip"><i></i>${chip}</div>` : ''}
<script>
  // the phone starts under the text; the chip sits on the phone's upper third
  const t = document.querySelector('.text').getBoundingClientRect(), y = Math.round(Math.max(t.bottom + ${W * 0.075}, ${W * 0.53}));   // (the same height on every slide unless the text is taller)
  document.body.style.setProperty('--top', y + 'px'); document.body.style.setProperty('--chip', Math.round(y + ${W * 0.42}) + 'px');
</script></body></html>`;
}

// the tablet's slide: a 13" iPad held upright (its screen 1032×1376 with the status bar) under the headline (the side
// layout, for a canvas wider than 3:2, is not used now)
function pageTablet([name, head, sub, color], W, H) {
  const img = 'file://' + path.join(raw, name + '.png'), side = W / H > 1.5;
  const headHtml = head.replace(/\*(.+?)\*/g, `<em>$1</em>`);
  const tw = Math.round(side ? W * 0.64 : W / H > 0.7 ? W * 0.86 : W * 0.92), bez = Math.round(tw * 0.03), sw = tw - 2 * bez, sh = Math.round(sw * 1376 / 1032), sb = sw * TSB / 1032;
  const tx = side ? Math.round(W * 0.335) : Math.round((W - tw) / 2), ty = side ? Math.round((H - sh - 2 * bez) / 2) : null;
  const fs1 = side ? W * 0.041 : W * 0.068, fs2 = side ? W * 0.019 : W * 0.031;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Cond; font-weight: 700; src: url(${font('ibm-plex-sans-condensed', 'ibm-plex-sans-condensed-latin-700-normal.woff2')}); }
@font-face { font-family: Sans; font-weight: 400; src: url(${font('ibm-plex-sans', 'ibm-plex-sans-latin-400-normal.woff2')}); }
@font-face { font-family: Sans; font-weight: 500; src: url(${font('ibm-plex-sans', 'ibm-plex-sans-latin-500-normal.woff2')}); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; }
body { position: relative; background: #0b131a; color: #fff; font-family: Sans; }
.glow { position: absolute; inset: 0; background:
  radial-gradient(ellipse 60% 70% at ${side ? '66% 50%' : '50% 70%'}, ${color}38, transparent 70%),
  radial-gradient(ellipse 50% 40% at ${side ? '10% 50%' : '50% 0%'}, ${color}22, transparent 75%),
  linear-gradient(#0e1922, #081016); }
.trace { position: absolute; left: 0; right: 0; top: ${Math.round(H * 0.4)}px; height: ${Math.round(H * 0.25)}px; opacity: 0.2; }
.text { position: absolute; ${side ? `left: ${Math.round(W * 0.045)}px; width: ${Math.round(W * 0.26)}px; top: 50%; transform: translateY(-50%); text-align: left;` : `left: ${Math.round(W * 0.1)}px; right: ${Math.round(W * 0.1)}px; top: ${Math.round(H * 0.06)}px; text-align: center;`} }
h1 { margin: 0; font: 700 ${fs1.toFixed(1)}px/1.06 Cond; text-wrap: balance; }
h1 em { font-style: normal; color: ${color}; }
p { margin: ${Math.round(fs1 * 0.45)}px ${side ? '0' : 'auto'} 0; font: 400 ${fs2.toFixed(1)}px/1.35 Sans; color: #b9c6d2; text-wrap: balance; }
.tab { position: absolute; left: ${tx}px; top: var(--top); width: ${tw}px; height: ${sh + 2 * bez}px; box-sizing: border-box; padding: ${bez}px;
  border-radius: ${Math.round(tw * 0.04)}px; background: linear-gradient(145deg, #3a4651, #151c23 40%, #252f38);
  box-shadow: 0 0 0 ${Math.max(1, Math.round(tw * 0.002))}px #55626e, 0 ${Math.round(H * 0.03)}px ${Math.round(H * 0.1)}px #000c, 0 0 ${Math.round(H * 0.2)}px ${color}30; }
.cam { position: absolute; top: ${(bez / 2 - tw * 0.003).toFixed(1)}px; left: 50%; width: ${(tw * 0.006).toFixed(1)}px; height: ${(tw * 0.006).toFixed(1)}px; border-radius: 50%; background: #0a0f14; box-shadow: inset 0 0 0 1px #2c3640; }
.screen { position: relative; width: ${sw}px; height: ${sh}px; border-radius: ${Math.round(tw * 0.025)}px; overflow: hidden; background: #0b131a; }
.screen img { display: block; width: 100%; height: ${(sh - sb).toFixed(2)}px; }
.sbar { height: ${sb.toFixed(2)}px; display: flex; align-items: center; justify-content: space-between; padding: 0 ${(sw * 0.022).toFixed(1)}px; font: 500 ${(sb * 0.55).toFixed(1)}px/1 Sans; color: #fff; }
.sbar svg { height: ${(sb * 0.42).toFixed(1)}px; }
</style></head><body>
<div class="glow"></div>
<svg class="trace" viewBox="0 0 400 100" preserveAspectRatio="none"><path d="M0 60 H60 l6 -6 6 6 H90 l4 6 6 -52 6 62 4 -10 H150 q10 -14 22 0 H240 l6 -6 6 6 H270 l4 6 6 -52 6 62 4 -10 H330 q10 -14 22 0 H400" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>
<div class="text"><h1>${headHtml}</h1><p>${sub}</p></div>
<div class="tab"><div class="screen"><div class="sbar"><span>9:41&nbsp;&nbsp;Tue 23 Dec</span><svg viewBox="0 0 44 12"><g fill="#fff"><rect x="14" y="0.5" width="24" height="11" rx="3" fill="none" stroke="#fff" stroke-opacity=".5"/><rect x="16" y="2.5" width="18" height="7" rx="1.5"/><rect x="39" y="4" width="2" height="4" rx="1" fill-opacity=".5"/><path d="M0 4 a8 8 0 0 1 11 0 l-1.4 1.5 a6 6 0 0 0 -8.2 0z M2.6 7 a4.4 4.4 0 0 1 5.8 0 l-1.4 1.5 a2.4 2.4 0 0 0 -3 0z M4.6 10 l1 -1 1 1 -1 1z"/></g></svg></div><img src="${img}"></div></div>
<script>
  ${side ? `document.body.style.setProperty('--top', '${ty}px');` : `const t = document.querySelector('.text').getBoundingClientRect(); document.body.style.setProperty('--top', Math.round(Math.max(t.bottom + ${W * 0.06}, ${W * 0.3})) + 'px');`}
</script></body></html>`;
}

(async () => {
  const browser = await chromium.launch({ args: ARGS });
  try {
    if (!SKIP) await capture(browser);
    for (const [kind, W, H, dpr] of TABLET ? [['ipad', 1032, 1376, 2], ['play-tablet', 720, 1280, 2]] : [['apple', 440, 956, 3], ['play', 360, 720, 3]]) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr }), p = await ctx.newPage();
      for (const [i, s] of SLIDES.entries()) {
        if (ONLY.length && !ONLY.includes(s[0])) continue;
        if (!fs.existsSync(path.join(raw, s[0] + '.png'))) { console.log('no capture:', s[0]); continue; }
        const f = path.join(out, `.${kind}.html`); fs.writeFileSync(f, TABLET ? pageTablet(s, W, H) : page(s, W, H));
        await p.goto('file://' + f); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
        await p.screenshot({ path: path.join(out, `${kind}-${i + 1}-${s[0]}.png`) });
        fs.rmSync(f);
      }
      await ctx.close();
    }
  } finally { await browser.close(); }
  console.log(fs.readdirSync(out).filter((f) => f.endsWith('.png')).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
