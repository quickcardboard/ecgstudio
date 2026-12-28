// "Compare with normal" (the ECG header): a normal beat laid under each beat of the ECG, in blue. The beat is a recording
// (src/normal_beats.json, made by tools/normalbeats.js from the healthy heart: the P wave and the QRS-T apart, at many rates), so no
// second heart is simulated. Used by src/app.js (window.ECGNormalBeat) and tools/normalcheck.js (Node).
//
// Where the beats go ("rhythm-matched"):
// - The rhythm has P waves that lead, or should lead, to a QRS (sinus and atrial rhythms, AV block): a normal P at each P, its QRS a
//   normal PR later. A long PR, a dropped QRS and a delta wave show as differences.
//   (Within SNAP ms of the ECG's own QRS onset, half a small square, the two onsets are put together: a PR of 145 against 136 ms
//   is no finding, and the QRS shapes are compared best from the same start.)
// - It has none (AF, flutter), or the beats come from below (VT, AVNRT, AVRT, an escape with the sinus node arrested, ventricular
//   pacing): a normal beat at each QRS, the two QRS onsets together.
// - VF and torsades: none.
// The QT follows the rest since the normal beat before it, as the heart's does (restitution).
(function (root) {
  'use strict';
  const SRC = [0, 1, 6, 7, 8, 9, 10, 11];   // the recorded leads: I, II, V1–V6
  const MIN_RR = 230, KEEP = 11000, QUIET = 45, SNAP = 20;

  class NormalBeat {
    constructor(json) {
      const dec = (d) => { const s = typeof atob === 'function' ? atob(d) : Buffer.from(d, 'base64').toString('latin1'), a = new Int16Array(s.length / 2); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(2 * i) | (s.charCodeAt(2 * i + 1) << 8); return Float32Array.from(a, (x) => x / 1000); };
      this.dt = json.dt; this.v = json.v.map((x) => ({ ...x, d: dec(x.d) })); this.p = json.p.map((x) => ({ ...x, d: dec(x.d) }));
      this.reset();
    }
    reset() {
      this.beats = [];                       // {p, v, P: [i, f], V: [i, f], rep}: P and QRS onsets (either may be null), the recordings and their mix
      this.t = -1; this.seenP = -1e9; this.seenV = -1e9; this.lastPv = -1e9;
      this.base = new Float64Array(12); this.ease = new Float64Array(12); this.easeN = 0;   // the ECG's own baseline (its isoelectric line)
      this.leveled = false; this.seenF = -1e9; this.rrV = 0; this.none = [];    // (none: stretches with nothing to compare, VF and torsades: [from, to])
      this.ring = null;
    }
    // Every ECG sample. The baseline: the ECG is high-pass filtered (0.05 Hz), so its resting level sinks after each upright wave and
    // climbs back. That level is −k·∫ECG from wherever it was, which needs no quiet stretch (VT has none); each quiet stretch
    // before a beat (events()) puts it right.
    sample(t, L, k) {
      if (t <= this.t) return;               // (a share link's first seconds arrive twice: the page's own run, then the worker's)
      this.t = t;
      if (!this.ring) this.ring = { b: Array.from({ length: 12 }, () => new Float32Array(16384)), y: Array.from({ length: 12 }, () => new Float32Array(1024)) };
      const e = this.easeN > 0 ? 1 / this.easeN : 0; if (this.easeN > 0) this.easeN--;
      for (let q = 0; q < 12; q++) {
        this.base[q] -= k * L[q];
        if (e) { const d = this.ease[q] * e; this.base[q] += d; this.ease[q] -= d; }
        this.ring.b[q][t & 16383] = this.base[q]; this.ring.y[q][t & 1023] = L[q];
      }
    }
    // The ECG was quiet from a to b: its level there is the baseline (w: how far to believe it)
    level(a, b, w) {
      a = Math.max(a, this.t - 1000, 0); b = Math.min(b, this.t); if (b - a < 6 || !this.ring) return;
      const first = !this.leveled; this.leveled = true;
      for (let q = 0; q < 12; q++) {
        let y = 0, z = 0, n = 0; for (let t = Math.floor(a); t <= b; t++, n++) { y += this.ring.y[q][t & 1023]; z += this.ring.b[q][t & 16383]; }
        this.ease[q] = w * (y - z) / n;
      }
      this.easeN = first ? 1 : 30;
    }
    mix(list, key, x) { let i = 0; while (i < list.length - 2 && list[i + 1][key] < x) i++; return [i, Math.max(0, Math.min(1, (x - list[i][key]) / (list[i + 1][key] - list[i][key])))]; }
    get(list, m, key) { return list[m[0]][key] * (1 - m[1]) + list[m[0] + 1][key] * m[1]; }
    // a normal beat with its P at p and / or its QRS at v (the other a normal PR away)
    add(p, v, bpm) {
      const prev = this.beats[this.beats.length - 1], P = this.mix(this.p, 'bpm', bpm), pr = this.get(this.p, P, 'pr');
      if (v === null) v = p + pr; else if (p === null) p = v - pr;
      if (prev && v - prev.v < MIN_RR) return null;
      const V = this.mix(this.v, 'di', prev ? v - prev.v - prev.rep : 1000), b = { p, v, P, V, rep: this.get(this.v, V, 'rep') };
      this.beats.push(b); while (this.beats.length && this.beats[0].v < v - KEEP) this.beats.shift();
      return b;
    }
    // New beats from the simulation's logs (each frame). Returns the earliest time whose normal trace changed.
    events(S) {
      const t = this.t, arr = S.arrhythmia && !S.arrhythmia.pausedRun ? S.arrhythmia.type : null; let from = Infinity;
      const off = arr === 'vf' || arr === 'tdp', cur = this.none[this.none.length - 1];
      if (off) { const a = Math.max(0, S.rhythmChangedAt || 0); if (!cur || cur[1] !== Infinity) { this.none.push([a, Infinity]); from = a; } }
      else if (cur && cur[1] === Infinity) { cur[1] = t; this.seenP = Math.max(this.seenP, t - 5); this.seenF = Math.max(this.seenF, t - 5); this.seenV = Math.max(this.seenV, t - 5); }
      while (this.none.length && this.none[0][1] < t - KEEP) this.none.shift();
      const V = S.log.vent, Aa = S.log.atrial, fire = S.fireLog || [], stim = S.stimLog || [], near = (list, f, x, a, b) => list.some((q) => f(q) && q.t >= x - a && q.t <= x + b);
      const reent = (x) => { const n = (l, f) => (l || []).filter((q) => (!f || q.dir === 'retrograde') && Math.abs(q.t - x) < 900).length; return n(S.retroLog) >= 2 || n(S.apLog, true) >= 2; };
      const paced = (x) => stim.some((q) => q.paced && q.captured && q.kind === 'ventricular' && Math.abs(q.t - x) < 2500);
      const sinus = (S.pacemakers || []).find((q) => q.name === 'sinus'), cl = sinus && sinus.cl > 0 ? sinus.cl : 833, bpmS = S.sinusBpm || 72;
      // what led the ventricles at time x
      const below = (x) => ((arr === 'af' || arr === 'flutter' || arr === 'vt') && x >= (S.rhythmChangedAt || 0) - 60) || reent(x) || paced(x) || this.lastPv < x - Math.max(2200, 2.2 * cl);
      const ev = [];
      for (const a of Aa) {
        if (a.on <= this.seenP || a.on > t - 1 || a.on < t - KEEP) continue;
        // (P waves from elsewhere in the atria: a focus, a paced or premature atrial beat; not a wave coming back up)
        const own = near(fire, (q) => q.name === 'focus', a.on, 40, 3) || near(stim, (q) => q.kind === 'atrial' && q.captured, a.on, 12, 3) || (arr === 'ectopic' && !V.some((v) => v.on > a.on - 260 && v.on < a.on - 60));
        this.seenP = a.on; if (own) ev.push([a.on, 'p']);
      }
      // (the sinus node's own firings, and not its P waves: the one inside a PVC finds the atria just activated from below)
      for (const q of fire) if ((q.name === 'sinus' || q.name === 'sinus-blocked') && q.t > this.seenF && q.t <= t && q.t >= t - KEEP) { this.seenF = q.t; ev.push([q.t, 'p']); }
      for (const v of V) if (v.on > this.seenV && v.on <= t - 1 && v.on >= t - KEEP) { this.seenV = v.on; ev.push([v.on, 'v']); }
      // (a sinus pause: the normal rhythm goes on through it)
      if (S.sinusPauseUntil > t && this.lastPv > 0 && t - this.lastPv >= cl && !below(t)) ev.push([this.lastPv + cl, 'p']);
      ev.sort((a, b) => a[0] - b[0]);
      for (const [x, k] of ev) {
        const lv = V.filter((v) => v.on < x - 1).pop(), rest = lv ? lv.repEnd + QUIET : 0;
        if (k === 'p') { if (x < this.lastPv + 100) continue; this.lastPv = x; }
        const on = k === 'v' && this.beats.find((b) => !b.at && Math.abs(b.v - x) <= SNAP);
        if (on) {
          const i = this.beats.indexOf(on), prev = this.beats[i - 1]; from = Math.min(from, on.v, x); on.v = x; on.at = 1;
          if (prev) { on.V = this.mix(this.v, 'di', x - prev.v - prev.rep); on.rep = this.get(this.v, on.V, 'rep'); }
        } else if (below(x)) {
          if (k !== 'v') continue;
          const pv = this.beats[this.beats.length - 1], rr = pv ? Math.min(2000, x - pv.v) : 833;
          if (x - rest > 40) this.level(Math.max(rest, x - 160), x - 3, arr === 'af' || arr === 'flutter' ? 0.4 : 1);
          // (a normal beat already placed from the P just before, as the rhythm changed: this QRS takes its place)
          if (pv && pv.v > x - MIN_RR && pv.v > x - 160 && !pv.at) { this.beats.pop(); from = Math.min(from, pv.p); }
          const b = this.add(null, x, 60000 / (this.rrV = this.rrV ? 0.7 * this.rrV + 0.3 * rr : rr)); if (b) { b.at = 1; from = Math.min(from, b.p); }
        } else if (k === 'p') {
          if (x - rest > 12) this.level(Math.max(rest, x - 40), x - 2, 1);
          this.rrV = 0; const b = this.add(x, null, bpmS); if (b) from = Math.min(from, x);
        }
      }
      return from;
    }
    // The normal trace from t0 to t1 into 12 buffers; at(t) gives the index
    render(t0, t1, out, at) {
      t0 = Math.max(0, Math.floor(t0)); if (!this.ring) return;
      const dt = this.dt, y = this.y || (this.y = new Float64Array(8)), B = this.beats.filter((b) => b.p < t1 + 1 && b.v > t0 - 700);
      const tmpl = (r, m, x) => {
        for (let j = 0; j < 2; j++) {
          const w = j ? m[1] : 1 - m[1], a = r[m[0] + j]; if (!w) continue;
          const u = x / dt, i = Math.floor(u), f = u - i; if (i >= a.n - 1) continue;
          for (let q = 0; q < 8; q++) { const o = q * a.n + i; y[q] += w * (a.d[o] * (1 - f) + a.d[o + 1] * f); }
        }
      };
      for (let t = t0; t <= t1; t++) {
        const i = at(t);
        if (this.none.some((n) => t >= n[0] && t < n[1])) { for (let k = 0; k < 12; k++) out[k][i] = NaN; continue; }
        y.fill(0);
        for (const b of B) { if (t >= b.p) tmpl(this.p, b.P, t - b.p); if (t >= b.v) tmpl(this.v, b.V, t - b.v); }
        const I = y[0], II = y[1], L = [I, II, II - I, -(I + II) / 2, I - II / 2, II - I / 2, y[2], y[3], y[4], y[5], y[6], y[7]];
        for (let k = 0; k < 12; k++) out[k][i] = L[k] + this.ring.b[k][t & 16383];
      }
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = NormalBeat; else root.ECGNormalBeat = NormalBeat;
})(typeof window !== 'undefined' ? window : this);
