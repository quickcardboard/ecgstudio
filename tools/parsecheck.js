// Parse-checks the scripts of the built pages (run from the repository root before every push): node tools/parsecheck.js
const fs = require('fs');
for (const f of ['index.html','app/training.html','app/index.html']) {
  const h = fs.readFileSync(f, 'utf8');
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/g; let m, n = 0, bad = 0;
  while ((m = re.exec(h))) {
    const at = m[1];
    if (/\bsrc=/.test(at) || /json|text\/plain/.test(at)) continue;
    n++;
    try { new Function(m[2]); } catch (e) { bad++; console.log(f, 'script', n, e.message); }
  }
  console.log(f, n, 'scripts,', bad, 'errors');
  if (bad) process.exitCode = 1;
}
