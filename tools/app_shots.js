// Screenshots for the app page (ecgstudio.app/training, tools/learn_pages.py), from the built pages:
//   training: a Training question being answered and its result (Training unlocked in a temporary copy): question, result
//   course:   two screens of the course's STEMI lesson 12.1 (the injury current; the territory and the tombstone ST in V3):
//             course-teach, course-stemi
//   devices:  the pacemaker programmer over complete heart block: a phone (dual chamber, full screen) and a tablet held
//             sideways (CRT-D, the programmer beside the 12-lead): devices-phone, devices-tablet
// Writes training/img/*.jpg (phones 600 px wide, the tablet 1400). Rerun after visible changes:
//   node tools/app_shots.js [training,course,devices]   (all by default)
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), { chromium } = require('playwright');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'training', 'img');
const VIEW = { viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const jpg = (png, name, w = 600) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', `scale=${w}:-1:flags=lanczos`, '-q:v', '3', path.join(out, name + '.jpg')]);
const ONLY = (process.argv[2] || 'training,course,devices').split(',');
const sim = 'file://' + path.join(root, 'index.html');
// (the course unlocked and the tour seen, as a returning student's browser)
const unlockCourse = () => { localStorage.setItem('ecgstudio.premiumPreview', '1'); localStorage.setItem('ecgstudio.owned.training', '1'); localStorage.setItem('ecgstudio.tour', '1'); };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(root, 'app', '.shots-'));
  const unlocked = path.join(tmp, 'training.html');   // (same folder depth as app/training.html, so its relative links hold)
  fs.writeFileSync(unlocked, fs.readFileSync(path.join(root, 'app', 'training.html'), 'utf8').replace('<meta name="premium" content="1">', '<meta name="premium" content="0">'));
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    if (ONLY.includes('course')) {
      const ctx = await browser.newContext(VIEW); await ctx.addInitScript(unlockCourse);
      const p = await ctx.newPage();
      await p.goto(sim + '?learn&lesson=12.1');
      await p.waitForFunction(() => window.ECGLearn, null, { timeout: 120000 });
      for (const [si, name] of [[1, 'course-teach'], [4, 'course-stemi']]) {
        await p.evaluate((s) => window.ECGLearn.start('12.1', s), si);
        await p.waitForTimeout(6000);   // (the heart turned and coloured, the strip drawn)
        await p.screenshot({ path: path.join(tmp, name + '.png') }); jpg(path.join(tmp, name + '.png'), name);
      }
      await ctx.close();
    }
    if (ONLY.includes('devices')) {
      for (const [name, view, dev, w] of [['devices-phone', VIEW, 'dual', 600], ['devices-tablet', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'crtd', 1400]]) {
        const ctx = await browser.newContext(view); await ctx.addInitScript(() => localStorage.setItem('ecgstudio.tour', '1'));
        const p = await ctx.newPage();
        await p.goto(sim + '?prog&dev=' + dev);   // (the programmer opens on local files: src/app.js)
        await p.waitForFunction(() => window.ECGStudioApp && window.ECGStudioApp.tour, null, { timeout: 120000 });
        await p.waitForTimeout(2000);
        await p.evaluate(() => window.ECGStudioApp.tour.block('AVN'));   // (complete heart block: every beat paced)
        await p.waitForTimeout(2000);
        await p.locator('#genIcon').click({ force: true });
        await p.waitForTimeout(10000);   // (the EGM and the 12-lead filled with paced beats)
        await p.screenshot({ path: path.join(tmp, name + '.png') }); jpg(path.join(tmp, name + '.png'), name, w);
        await ctx.close();
      }
    }
    if (ONLY.includes('training')) {
    // Training: a question being answered, then its result
    const ctx = await browser.newContext(VIEW), p = await ctx.newPage();
    await p.goto('file://' + unlocked);
    await p.waitForFunction(() => { const b = document.getElementById('hubTrain'); return b && b.offsetParent; }, null, { timeout: 120000 });
    await p.waitForTimeout(1500);
    await p.tap('#hubTrain');
    // (the ECG is ready when the loading panel is gone and the keyboard is up)
    await p.waitForFunction(() => document.getElementById('loading').hidden && !document.getElementById('kbd').hidden, null, { timeout: 180000, polling: 300 });
    await p.waitForTimeout(1500);
    for (const ch of 'sinus') { await p.locator('button[data-k="' + ch + '"]').first().tap(); await p.waitForTimeout(120); }
    await p.waitForTimeout(500);
    await p.screenshot({ path: path.join(tmp, 'question.png') }); jpg(path.join(tmp, 'question.png'), 'question');
    await p.getByRole('button', { name: /^Sinus rhythm/ }).first().tap();
    await p.waitForTimeout(400);
    await p.tap('#submit');
    await p.waitForFunction(() => !document.getElementById('result').hidden, null, { timeout: 30000 });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(tmp, 'result.png') }); jpg(path.join(tmp, 'result.png'), 'result');
    await ctx.close();
    }
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(fs.readdirSync(out).map((f) => `training/img/${f} ${Math.round(fs.statSync(path.join(out, f)).size / 1024)} kB`).join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
