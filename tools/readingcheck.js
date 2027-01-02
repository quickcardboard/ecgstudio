// The simulator's own reading (rhythm line, numbers, findings), the standard check, ~2 min: node tools/readingcheck.js
// The hearts of tools/data/reading_lines.json (one for each mistake the audit of Round 110 found; add one for every new mistake) typed into the page, each
// reading checked against the beats. Needs the built index.html, and NODE_PATH=$(npm root -g) for Playwright.
// The whole audit: tools/readingaudit_gen.js with a longer list.
const { spawn } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reading-')), lines = path.join(__dirname, 'data/reading_lines.json'), N = 4;
const run = (args, opt) => new Promise((ok) => spawn('node', args, opt).on('close', ok));
(async () => {
  const out = [...Array(N).keys()].map((p) => path.join(dir, `r${p}.json`));
  const codes = await Promise.all(out.map((f, p) => run([path.join(__dirname, 'readingaudit_gen.js'), f, lines, `${p}/${N}`], { stdio: ['ignore', 'ignore', 'inherit'] })));
  const n = out.reduce((a, f) => a + (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)).length : 0), 0), want = JSON.parse(fs.readFileSync(lines)).length;
  const bad = codes.some((c) => c) || n !== want ? 1 : await run([path.join(__dirname, 'readingaudit_check.js'), ...out], { stdio: 'inherit', env: { ...process.env, V: '1' } });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(bad ? `NOT ok (${n} of ${want} hearts read)` : `all ok: ${n} hearts`); process.exitCode = bad ? 1 : 0;
})();
