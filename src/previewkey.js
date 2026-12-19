// The author's preview on the web (2026-12-19): ?key=<the author's word> unlocks Training (with the course) and the Rhythm
// Devices Module on this browser, as if bought; ?key=0 turns it off. Only the word's SHA-256 is here (salted
// "ecgstudio:"), so the page's source does not give it away. Inserted by tools/build.py at the top of the scripts that read
// the purchases (src/app.js, src/clinic.js, src/learn.js, src/training.js); it writes the same browser storage they read.
(() => {
  const q = /[?&]key=([^&#]*)/.exec(location.search); if (!q) return;
  const HASH = '38c9025ad40f031bbaa03dc6141654102ec75e325e8cad7b766772b444d3182b';
  const sha256 = (str) => {
    const K = [], H = [], isP = (n) => { for (let f = 2; f * f <= n; f++) if (n % f === 0) return false; return true; }, frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
    for (let n = 2, i = 0; i < 64; n++) if (isP(n)) { if (i < 8) H[i] = frac(Math.pow(n, 1 / 2)); K[i++] = frac(Math.pow(n, 1 / 3)); }
    const b = Array.from(new TextEncoder().encode(str)), l = b.length * 8; b.push(0x80); while (b.length % 64 !== 56) b.push(0);
    for (let i = 7; i >= 0; i--) b.push(i > 3 ? 0 : (l >>> (i * 8)) & 255);
    const r = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < b.length; o += 64) {
      const w = []; for (let i = 0; i < 16; i++) w[i] = (b[o + 4 * i] << 24) | (b[o + 4 * i + 1] << 16) | (b[o + 4 * i + 2] << 8) | b[o + 4 * i + 3];
      for (let i = 16; i < 64; i++) { const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10); w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0; }
      let [a, bb, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
      }
      [a, bb, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
    }
    return H.map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
  };
  const KEYS = ['ecgstudio.premiumPreview', 'ecgstudio.owned.training', 'ecgstudio.devicesPreview', 'ecgstudio.owned.devices'];
  try {
    const v = decodeURIComponent(q[1]);
    if (v === '0') KEYS.forEach((k) => localStorage.removeItem(k));
    else if (sha256('ecgstudio:' + v) === HASH) KEYS.forEach((k) => localStorage.setItem(k, '1'));
  } catch (e) { /* no storage */ }
})();
