// ECG Studio: implanted pacemaker (pacemaker module, phase 1). The device is a timing state machine stepped with the heart
// (Sim.step calls device.tick each ms). It senses the heart, decides, and paces through the engine's leads (Sim.pace); the
// ECG, capture and conduction all come from the engine. Browser: window.ECGDevice; Node: require('./src/device.js').
//
//   const dev = new Device(sim, { mode: 'DDD' }); sim.device = dev;     (settings: NOMINAL below, overridden per key)
//   dev.program({ lowerRate: 70 })     changes settings (the programmer's Program button)
//   dev.setActivity(0.5)               the patient's activity, 0–1, for the rate-responsive modes (R)
//   dev.markers                        the event markers: { t, code } (AS AP AR VS VP VR, MS mode switch)
//
// Sensing: the device reads its own electrogram (EGM), the potential between the lead's tip and ring (bipolar) or tip and
// can (unipolar), computed from the heart's cells (Model.egmWeights); the sense amplifier's band-pass filter, then the
// programmed sensitivity, blanking and refractory periods. Far-field and T-wave signals are sensed if they are large enough.
//   dev.drain()                        what the programmer shows, since the last call: the EGMs as displayed (1 kHz), the
//                                      markers, the counters, the measured P and R waves, the time in mode switch
//   dev.egm.A / dev.egm.V              the latest sample { raw, d, shown, f } in mV (raw; d: the display's light filter; shown:
//                                      d with the pulses' artifacts; f: after the sense filter)
(function (root) {
  // the author's nominal values (2026-12-14; docs/PACEMAKER_PLAN.md). arp (AAI) and the mode switch rate: proposed, not yet
  // confirmed by the author
  const hn = (x) => { const v = Math.sin(x * 12.9898 + 78.233) * 43758.5453; return 2 * (v - Math.floor(v)) - 1; };   // (a hash noise, -1..1)
  const NOMINAL = {
    mode: 'DDD',
    lowerRate: 60, upperTrackRate: 130, upperSensorRate: 120,
    pav: 180, sav: 150,                          // paced / sensed AV delay (ms)
    pvarp: 250, vrp: 250, arp: 250,              // post-ventricular atrial refractory, ventricular refractory, atrial refractory (AAI)
    pvab: 150, vBlankAfterAP: 30,                // post-ventricular atrial blanking, ventricular blanking after an atrial pulse
    aOutput: { volts: 2.0, pw: 0.4 }, vOutput: { volts: 2.0, pw: 0.4 },
    aSens: 0.5, vSens: 2.5,                      // sensitivity (mV): an event smaller than this is not sensed
    aPolarity: 'bipolar', vPolarity: 'bipolar',   // sensing polarity (and pacing, unless aPacePolarity / vPacePolarity are set)
    aLead: 'ra', vLead: 'rvApex',                // Model.leadSites() keys
    modeSwitch: true, modeSwitchRate: 170, modeSwitchBeats: 8,
    vhrRate: 160, ahrRate: 170,                  // (episode detection, the programmer's diagnostics only: the author, round 22)
    // (proposed, not yet confirmed by the author) the sense amplifier's own blanking: after a sensed event, after a pulse
    aSenseBlank: 100, vSenseBlank: 120, aPaceBlank: 120, vPaceBlank: 200,
    // CRT (the author, 2026-12-17): an LV lead in a coronary-sinus branch (Model.leadSites lv*; null: none). Each
    // ventricular pulse paces both ventricles (crtPace 'BiV'), or one ('RV', 'LV'); vvDelay ms: the LV first by that much
    // (negative: the RV first). The ventricular timing and the marker go with the first pulse.
    lvLead: null, lvOutput: { volts: 2.5, pw: 0.4 }, lvPacePolarity: 'D1-M2', crtPace: 'BiV', vvDelay: 0,
    // (lvPacePolarity: the quadripolar LV lead's pacing vector, cathode-anode: D1 (the tip), M2, M3, P4 up the vein, RV the RV
    // lead's ring; the cathode paces, at its own site: LV_POLES)
  };
  // the implanted leads (set, not programmable): capture threshold at 0.4 ms, chronaxie (strength–duration), pacing impedance.
  // Typical values (the author: thresholds 0.5–1.0 V at 0.4 ms, 400–1000 Ω). The sensed P and R come from the EGM
  const LEADS = {
    atrium: { threshold: 0.75, chronaxie: 0.3, impedance: 550 },
    ventricle: { threshold: 0.75, chronaxie: 0.3, impedance: 650 },
    lv: { threshold: 1.0, chronaxie: 0.3, impedance: 750, gain: 0.3 },   // (gain: the epicardial EGM as computed, 30–40 mV, brought to a usual 10–12 mV)   // (a coronary-sinus lead: higher thresholds than an endocardial one)
  };
  // the LV pacing vectors (claude/pacemaker round 44): the cathode's pole (0 D1 … 3 P4), its threshold factor (the proximal
  // poles lie where the vein is wider and touch less muscle) and the vector's impedance (Ω, added to the lead's own)
  const LV_VECTORS = { 'D1-M2': [0, 1, 0], 'D1-P4': [0, 1, 60], 'M2-P4': [1, 1.15, 20], 'M3-P4': [2, 1.3, -20], 'D1-RV': [0, 0.9, -120], 'M2-RV': [1, 1.05, -140], 'M3-RV': [2, 1.2, -150], 'P4-RV': [3, 1.5, -160] };
  // the phrenic nerve (claude/pacemaker round 46): it runs down the lateral pericardium over the LV, so an LV cathode on the
  // lateral wall can stimulate it (the diaphragm twitches with each LV pulse, felt as hiccups). The stimulation threshold
  // (V at 0.4 ms) of a pole at rotational coordinate phi and height z (apex 0, base 1): lowest on the lateral wall at mid to
  // apical height, about 5 V there; poles away from it reach none within the outputs (above 10 V). A Device clinic case can
  // set its own per pole: leads.lv.pns = [D1, M2, M3, P4] (V; null: none)
  function pnsDefault(phi, z) {
    const d = Math.PI - Math.abs(phi), v = 3 + 8 * d + 8 * Math.abs(z - 0.35); return v > 10 ? null : Math.round(v * 4) / 4;
  }
  // the sense amplifier's band-pass (Hz): two high-pass poles, one low-pass (a slow T wave and the far-field R are reduced)
  const FILTER = { hp: 30, lp: 120 };
  // the EGM display's light filter (Hz): one high-pass pole (a slow far-field T and baseline drift smaller), one low-pass
  const DISPLAY = { hp: 8, lp: 150 };
  const EGM_RADIUS = 40;   // (mm: cells within this distance of an electrode make the EGM)
  const MODES = {
    // pace: chambers paced; sense: chambers sensed; track: a sensed P starts the AV delay; inhibit: a sensed event inhibits
    AOO: { pace: 'A', sense: '', track: false }, VOO: { pace: 'V', sense: '', track: false }, DOO: { pace: 'AV', sense: '', track: false },
    AAI: { pace: 'A', sense: 'A', track: false }, VVI: { pace: 'V', sense: 'V', track: false },
    VDD: { pace: 'V', sense: 'AV', track: true }, DDI: { pace: 'AV', sense: 'AV', track: false }, DDD: { pace: 'AV', sense: 'AV', track: true },
    // AAI with ventricular sensing that switches to DDD when a P wave is not conducted (the author, 2026-12-15; generic name):
    // see admAtrial
    'AAI-DDD': { pace: 'AV', sense: 'AV', track: true },
    // sensing only, no pacing: the programmer's "hold to suppress pacing" in the sensing test (claude/pacemaker round 47)
    ODO: { pace: '', sense: 'AV', track: false }, OVO: { pace: '', sense: 'V', track: false },
  };
  // AAI-DDD: the conduction checks after a switch to DDD: first after 1 min, then each interval doubled up to 16 h while
  // conduction stays absent; a check runs one atrial cycle in AAI
  const ADM = { firstCheck: 60000, maxCheck: 16 * 3600000, backupAV: 80 };

  class Device {
    constructor(sim, settings = {}) {
      this.S = sim; this.set = JSON.parse(JSON.stringify(NOMINAL)); this.leads = JSON.parse(JSON.stringify(LEADS));
      Object.assign(this.set, settings);
      // (a case's leads, the Device clinic: threshold, chronaxie, impedance per lead, set in place of the typical values)
      if (settings.leadProps) for (const k of Object.keys(settings.leadProps)) if (this.leads[k]) Object.assign(this.leads[k], settings.leadProps[k]);
      this.activity = 0; this.markers = []; this.counters = { AS: 0, AP: 0, VS: 0, VP: 0, AR: 0, VR: 0, PNS: 0 };
      this.out = { t0: sim.t, A: [], V: [], L: [], m: [], amp: [] }; this.amps = { A: [], V: [] }; this.msMs = 0; this.ms0 = sim.t;
      this.reset();
    }
    reset() {
      const t = this.S.t;
      this.lastA = t; this.lastV = t;           // last atrial / ventricular event (either chamber starts its cycle now)
      this.aKind = null;                        // the last atrial event: 'AS' or 'AP'
      this.vDue = null;                         // a ventricular pulse scheduled (end of the AV delay, or tracking)
      this.egm = this.channels();
      this.aRefUntil = -1e9; this.aBlankUntil = -1e9; this.vRefUntil = -1e9; this.vBlankUntil = -1e9;
      this.aSenses = []; this.switched = false; // mode switch: recent atrial sensed intervals
      this.adm = { sub: 'AAI', prevA: null, vSeen: false, checking: false, every: ADM.firstCheck, nextCheck: Infinity, inDDD: 0, toDDD: 0 };
    }
    program(changes) {
      // (a mode sent again unchanged, e.g. a test's temporary program at each output step, keeps the timing: only a new
      // mode clears a scheduled ventricular pulse and the mode switch)
      const newMode = 'mode' in changes && changes.mode !== this.set.mode;
      Object.assign(this.set, changes);
      if (newMode) { this.switched = false; this.aSenses = []; this.vDue = null; this.adm = { sub: 'AAI', prevA: null, vSeen: false, checking: false, every: ADM.firstCheck, nextCheck: Infinity, inDDD: 0, toDDD: 0 }; }
      if ('aLead' in changes || 'vLead' in changes || 'lvLead' in changes || 'aPolarity' in changes || 'vPolarity' in changes) this.egm = this.channels();
    }
    // an EGM channel: the lead's weights (cached on the model per lead and polarity) and the filter's state
    // (a CRT-P: the LV lead's EGM too, D1 to M2, claude/pacemaker round 47: shown during the LV tests; the LV paces only)
    channels() { const e = { A: this.channel('A'), V: this.channel('V') }; if (this.set.lvLead) e.L = this.channel('L'); return e; }
    channel(ch) {
      const M = this.S.M, lead = ch === 'A' ? this.set.aLead : ch === 'L' ? this.set.lvLead : this.set.vLead, uni = ch !== 'L' && (ch === 'A' ? this.set.aPolarity : this.set.vPolarity) === 'unipolar';
      const key = lead + (uni ? ':uni' : ':bi'), cache = M._egmCache || (M._egmCache = {});
      if (!cache[key]) { const e = M.egmLeadPoints(lead, M.P.egmTipMm); cache[key] = M.egmWeights(e.tip, uni ? null : e.ring, EGM_RADIUS); }
      return { w: cache[key], raw: 0, f: 0, x1: 0, h1: 0, h2: 0, d: 0, dh: 0, shown: 0, pulseAt: -1e9, art: 0, blankUntil: -1e9 };
    }
    // one EGM sample through the sense filter (1 kHz)
    sample(ch, t) {
      const c = this.egm[ch]; c.ts = t; const x = this.S.egmSample(c.w, t) * (this.leads[ch === 'A' ? 'atrium' : ch === 'L' ? 'lv' : 'ventricle'].gain || 1) + (ch === 'L' ? 0 : this.noise(ch, t)),   // (gain: a case's lead that picks up smaller signals, the Device clinic)
        a = 1 / (1 + 2 * Math.PI * FILTER.hp / 1000), b = 1 - Math.exp(-2 * Math.PI * FILTER.lp / 1000);
      const h1 = a * (c.h1 + x - c.raw), h2 = a * (c.h2 + h1 - c.h1);
      const ad = 1 / (1 + 2 * Math.PI * DISPLAY.hp / 1000), bd = 1 - Math.exp(-2 * Math.PI * DISPLAY.lp / 1000), dh = ad * (c.dh + x - c.raw);
      c.raw = x; c.h1 = h1; c.h2 = h2; c.f += b * (h2 - c.f); c.dh = dh; c.d += bd * (dh - c.d);
      // shown: the display with the pulse's artifact, a sharp spike and its small recharge (the display only: sensing is blanked)
      const k = t - c.pulseAt; c.shown = c.d + (k === 1 ? c.art : k === 2 ? -0.25 * c.art : 0);
      if (c.pkUntil) {
        if (t <= c.pkUntil) c.pk = Math.max(c.pk, Math.abs(c.f));
        else { const a = this.amps[ch]; a.push(c.pk); if (a.length > 8) a.shift(); c.pkUntil = 0; this.out.amp.push({ ch, v: c.pk, t }); }
      }
      return c;
    }
    setActivity(x) { this.activity = Math.max(0, Math.min(1, x)); }
    site(ch) { return this.S.M.leadSites()[ch === 'A' ? this.set.aLead : this.set.vLead]; }
    // the operating mode: the programmed one, or after a mode switch its non-tracking form (DDD → DDI, VDD → VVI), with rate
    // response kept
    baseMode() { return this.set.mode.replace(/R$/, '').replace(/R-/, '-'); }   // (AAIR-DDDR → AAI-DDD)
    rateResponsive() { return /R$/.test(this.set.mode); }
    mode() {
      let m = this.baseMode(); if (m === 'AAI-DDD') m = this.adm.sub;
      return this.switched ? (m === 'DDD' ? 'DDI' : m === 'VDD' ? 'VVI' : m) : m;
    }
    // the lower rate interval: the lower rate, or with rate response the sensor rate (lower → upper sensor rate with activity)
    lri() {
      const s = this.set, act = Math.max(this.activity, this.S.deviceActivity || 0), r = this.rateResponsive() ? s.lowerRate + act * (s.upperSensorRate - s.lowerRate) : s.lowerRate;
      return 60000 / r;
    }
    uri() { return 60000 / this.set.upperTrackRate; }
    // (lab: the label shown when it differs from the code: a CRT-P's ventricular pulse is BP (both ventricles) or LVP (the LV
    // only); the code stays VP for the timing and the counters)
    mark(t, code, lab) { const m = lab ? { t, code, lab } : { t, code }; this.out.m.push(m); this.markers.push(m); if (this.markers.length > 400) this.markers.shift(); if (this.counters[code] !== undefined) this.counters[code]++; }
    // capture: the output above the lead's threshold at this pulse width (strength–duration: threshold × (1 + c/pw) relative
    // to 0.4 ms)
    // (the Device clinic's lead problems) noise on a channel: a ring-conductor fracture (lead.ringFx, sensing bipolar:
    // make-break spikes in short irregular bursts) and myopotentials (lead.myo, sensing unipolar: the pectoral muscle,
    // longer bursts when the arm is used). Pseudo-random from the time, so a seed replays it.
    noise(ch, t) {
      const L = this.leads[ch === 'A' ? 'atrium' : 'ventricle']; if (!L.ringFx && !L.myo) return 0;
      const uni = (ch === 'A' ? this.set.aPolarity : this.set.vPolarity) === 'unipolar';
      const burst = (P, len, salt) => { const k = Math.floor(t / P), s0 = k * P + (0.5 + 0.5 * hn(k * 7.13 + salt)) * (P - len); return t >= s0 && t < s0 + len; };
      // (the patient's provocations, Sim.setDeviceProvoke: pressing the palms together brings the myopotentials in bursts
      // every 1.5 s; a deep breath and cough flexes the broken conductor every 0.7 s)
      const pv = this.S.deviceProvoke && t < this.S.deviceProvoke.until ? this.S.deviceProvoke.kind : null;
      if (L.ringFx && !uni && (burst(L.ringFx.every || 3500, L.ringFx.len || 140, 1.7) || (pv === 'cough' && burst(700, 140, 2.3)))) return (L.ringFx.mv || 7) * hn(t * 1.31);
      // (myo.bip: the noise that still reaches a bipolar lead, mV, smaller (the author, 2026-12-18: oversensed at a sensitive
      // setting; the fix is a less sensitive value, tested with the arm exercise))
      if (L.myo && (uni || L.myo.bip) && (burst(L.myo.every || 7000, L.myo.len || 800, 3.1) || (pv === 'arm' && burst(1500, 600, 4.1)))) return (uni ? L.myo.mv || 6 : L.myo.bip) * hn(t * 0.73) * (0.6 + 0.4 * Math.sin(t / 37));
      return 0;
    }
    // the tissue under the lead tip (the simulator: an occlusion whose territory reaches the lead, atrial fibrosis): the
    // capture threshold rises with it (the author, 2026-12-17: damaged tissue linked to the threshold; the Device clinic
    // sets its thresholds by case and has no ischaemia, so its factor is 1). The muscle within 3 mm of the tip: acutely
    // ischaemic (depolarised) muscle up to 2×, dead muscle up to 6× (0.75 V becomes 4.5 V when all of it is scar); atrial
    // fibrosis 1.5×. The pulse excites the tip cell, or when that one is dead the nearest living muscle within 6 mm (the
    // stronger pulse's wider field); none: no capture at any output.
    // a channel's lead, output and pacing polarity: 'A', 'V' (RV) or 'L' (LV, CRT)
    leadOf(ch) { return this.leads[ch === 'A' ? 'atrium' : ch === 'L' ? 'lv' : 'ventricle']; }
    siteKey(ch) { return ch === 'A' ? this.set.aLead : ch === 'L' ? this.set.lvLead : this.set.vLead; }
    outputOf(ch) { return ch === 'A' ? this.set.aOutput : ch === 'L' ? this.set.lvOutput : this.set.vOutput; }
    pacePolarity(ch) { const s = this.set; return ch === 'A' ? s.aPacePolarity || s.aPolarity : ch === 'L' ? s.lvPacePolarity || 'bipolar' : s.vPacePolarity || s.vPolarity; }
    lvVector() { return LV_VECTORS[this.set.lvPacePolarity] || LV_VECTORS['D1-M2']; }
    // the LV vector test (claude/pacemaker round 46): each vector's capture threshold (V at 0.4 ms; null: no capture, the
    // cathode in scar) with the tissue under its cathode, and the phrenic nerve threshold of each pole
    lvTest() {
      if (!this.set.lvLead) return null;
      const keep = this.set.lvPacePolarity, L = this.leads.lv, thr = {};
      for (const k of Object.keys(LV_VECTORS)) { this.set.lvPacePolarity = k; const ts = this.tissue('L'); thr[k] = ts.cell === null ? null : L.threshold * ts.k; }
      this.set.lvPacePolarity = keep;
      return { thr, pns: [0, 1, 2, 3].map((p) => this.pnsThreshold(p)) };
    }
    // the phrenic nerve threshold (V at 0.4 ms) of an LV cathode pole, or of the programmed vector's; null: none
    pnsThreshold(pole) {
      const site = this.S.M.leadSites()[this.set.lvLead]; if (!site || !site.poles) return null;
      const p = pole === undefined ? this.lvVector()[0] : pole, L = this.leads.lv;
      if (L && L.pns) return L.pns[p] == null ? null : L.pns[p];
      const A = this.S.M.A, c = site.poles[p]; return pnsDefault(A.phi[c], A.zuvc[c]);
    }
    // the cell a channel's pulse excites: the tip, or for the LV the programmed cathode
    tipCell(ch) { const site = this.S.M.leadSites()[this.siteKey(ch)]; if (!site) return null; return ch === 'L' && site.poles ? site.poles[this.lvVector()[0]] : site.tip; }
    tissue(ch) {
      const S = this.S, M = S.M, A = M.A, site = M.leadSites()[this.siteKey(ch)];
      if (!site) return { k: 1, cell: null };
      const tip = this.tipCell(ch);
      // (L: the vector's factor, and a Device clinic case's own factor for the cathode's pole, leads.lv.poleK: e.g. the
      // distal poles' tissue scarred, so a proximal vector captures where the distal one does not)
      const LL = this.leads.lv, pk = ch === 'L' && LL && LL.poleK ? LL.poleK[this.lvVector()[0]] || 1 : 1;
      let k = (ch === 'A' && S.atrialFibrosis ? 1.5 : 1) * (ch === 'L' ? this.lvVector()[1] * pk : 1), cell = tip;
      const lvl = S.ischLevel, sick = S._ischCells && S._ischCells.size;
      if (!lvl || !sick) return { k, cell };
      const zc = M._tipZone || (M._tipZone = {}), z = zc[tip] || (zc[tip] = (() => {
        const r = Math.ceil(6 / A.h), out = [], c0 = tip;
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let e = -r; e <= r; e++) {
          const d = Math.hypot(a, b, e) * A.h; if (d > 6) continue;
          const w = A.at(A.ii[c0] + a, A.jj[c0] + b, A.kk[c0] + e); if (w >= 0 && w < M.nVox && M.kind[w]) out.push([w, d]);
        }
        return out.sort((x, y) => x[1] - y[1]);
      })());
      let n = 0, isch = 0, dead = 0;
      for (const [c, d] of z) { if (d > 3) break; n++; if (lvl[c] >= 2) dead++; else if (lvl[c] > 0) isch += lvl[c]; }
      if (n) k *= (1 + isch / n) * (1 + 5 * dead / n);
      if (lvl[cell] >= 2 || S.blocked[cell]) { const alive = z.find(([c]) => !(lvl[c] >= 2) && !S.blocked[c]); cell = alive ? alive[0] : null; }
      return { k, cell };
    }
    captures(ch) {
      const L = this.leadOf(ch), o = this.outputOf(ch), pol = this.pacePolarity(ch);
      if (L.ringFx && pol !== 'unipolar' && hn(this.S.t * 0.917) > 0.1) return false;   // (a broken ring conductor: about half the bipolar pulses lost)
      const ts = this.tissue(ch); if (ts.cell === null) return false;
      return o.volts >= L.threshold * ts.k * (1 + L.chronaxie / o.pw) / (1 + L.chronaxie / 0.4);
    }
    pace(ch, t) {
      const o = this.outputOf(ch), s = this.set;
      // (a CRT device: the RV and LV pulses, vvDelay apart, the first at t)
      const crt = ch === 'V' && s.lvLead, vv = crt ? s.vvDelay || 0 : 0, who = crt ? (s.crtPace === 'LV' ? ['L'] : s.crtPace === 'RV' ? ['V'] : ['V', 'L']) : [ch];
      for (const c of who) {
        const at = t + (c === 'L' ? Math.max(0, -vv) : Math.max(0, vv)) * (who.length > 1 ? 1 : 0);
        const lead = this.siteKey(c), cap = this.captures(c), ts = cap ? this.tissue(c) : null, site = this.S.M.leadSites()[lead];
        // (an LV pulse at or above the phrenic nerve's threshold: the diaphragm twitches; counted for the Device clinic's patient)
        if (c === 'L') { const pn = this.pnsThreshold(), oo = this.outputOf('L'), L = this.leadOf('L'); if (pn !== null && oo.volts >= pn * (1 + L.chronaxie / oo.pw) / (1 + L.chronaxie / 0.4)) this.counters.PNS = (this.counters.PNS || 0) + 1; }
        this.S.pace(ts && site && ts.cell !== site.tip ? { ...site, tip: ts.cell } : lead, { time: at, volts: this.outputOf(c).volts, unipolar: this.pacePolarity(c) === 'unipolar', capture: cap });   // (the tip in scar: the nearest living muscle)
      }
      this.egm[ch].blankUntil = t + (ch === 'A' ? this.set.aPaceBlank : this.set.vPaceBlank);
      this.egm[ch].pulseAt = t; this.egm[ch].art = (ch === 'A' ? 10 : 30) * o.volts / 2;   // (mV: well above the signals, clipped on screen)
      if (ch === 'A') { this.mark(t, 'AP'); this.atrialEvent(t, 'AP'); }
      else { this.mark(t, 'VP', crt ? (who.length > 1 ? 'BP' : who[0] === 'L' ? 'LVP' : null) : null); this.ventricularEvent(t); }
    }
    // sensing: the filtered EGM reaching the sensitivity, outside blanking (the amplifier's own after a sensed event or a
    // pulse, and the other chamber's: PVAB, ventricular blanking after an atrial pulse); in a refractory period it is marked
    // (AR, VR) and does not reset the timing
    sense(ch, t) {
      const c = this.sample(ch, t);
      if (t < c.blankUntil || t < (ch === 'A' ? this.aBlankUntil : this.vBlankUntil)) return null;
      if (Math.abs(c.f) < (ch === 'A' ? this.set.aSens : this.set.vSens)) return null;
      c.blankUntil = t + (ch === 'A' ? this.set.aSenseBlank : this.set.vSenseBlank);
      c.pkUntil = t + 40; c.pk = Math.abs(c.f);   // (the sensed P or R wave's amplitude: the filtered peak over 40 ms)
      return t;
    }
    // AAI-DDD in AAI: each atrial event closes the last atrial cycle; a cycle with no sensed ventricular event (a P wave not
    // conducted) switches to DDD at once, with a backup ventricular pulse 80 ms after this atrial event. A conduction check
    // that fails doubles the next check's interval
    admAtrial(t, kind) {
      const a = this.adm;
      if (a.prevA !== null && !a.vSeen) {
        a.sub = 'DDD'; a.toDDD++; a.every = a.checking ? Math.min(a.every * 2, ADM.maxCheck) : ADM.firstCheck; a.checking = false;
        a.nextCheck = t + a.every; this.mark(t, 'SW>DDD');
        this.lastA = t; this.aKind = kind; this.vDue = t + ADM.backupAV;
        if (kind === 'AP') this.vBlankUntil = t + this.set.vBlankAfterAP;
        return true;
      }
      if (a.prevA !== null && a.checking) { a.checking = false; a.every = ADM.firstCheck; }   // (conduction is back: stays in AAI)
      a.prevA = t; a.vSeen = false;
      return false;
    }
    atrialEvent(t, kind) {
      if (this.baseMode() === 'AAI-DDD' && this.adm.sub === 'AAI') {
        if (this.admAtrial(t, kind)) return;
        if (kind === 'AP') this.vBlankUntil = t + this.set.vBlankAfterAP;
      }
      const m = MODES[this.mode()];
      this.lastA = t; this.aKind = kind;
      if (this.mode() === 'AAI' || this.mode() === 'AOO') { this.aRefUntil = t + this.set.arp; return; }
      if (!m.pace.includes('V')) return;
      if (kind === 'AP') { this.vBlankUntil = t + this.set.vBlankAfterAP; this.vDue = t + this.set.pav; }
      else if (m.track) this.vDue = Math.max(t + this.set.sav, this.lastV + this.uri());   // (tracking, no faster than the upper rate)
    }
    ventricularEvent(t) {
      this.lastV = t; this.vDue = null;
      this.vRefUntil = t + this.set.vrp;
      if (MODES[this.mode()].sense.includes('A') || MODES[this.mode()].pace.includes('A')) { this.aRefUntil = t + this.set.pvarp; this.aBlankUntil = t + this.set.pvab; }
    }
    // mode switch: the mean of the last modeSwitchBeats atrial intervals (sensed events, refractory ones included) faster than
    // modeSwitchRate switches to the non-tracking mode; back when the mean is slower. (A mean, as devices use: fibrillation
    // sensed at one tip is irregular, and a run of fast intervals in a row did not come)
    atrialRate(t) {
      if (!this.set.modeSwitch || !MODES[this.baseMode()].track) return;
      const a = this.aSenses; a.push(t); if (a.length > this.set.modeSwitchBeats + 1) a.shift();
      if (a.length < this.set.modeSwitchBeats + 1) return;
      const mean = (a[a.length - 1] - a[0]) / (a.length - 1), lim = 60000 / this.set.modeSwitchRate;
      if (mean < lim && !this.switched) { this.switched = true; this.vDue = null; this.mark(t, 'MS'); }
      else if (mean > lim && this.switched) { this.switched = false; this.mark(t, 'MS-end'); }
    }
    // the programmer's feed (src/programmer.js): taken by the page each frame (or sent by the simulation worker)
    drain() {
      const adm = this.baseMode() === 'AAI-DDD' ? { sub: this.adm.sub, toDDD: this.adm.toDDD, inDDD: this.adm.inDDD, nextCheck: this.adm.sub === 'DDD' ? this.adm.nextCheck : null } : null;
      const o = this.out, med = (a) => { if (!a.length) return null; const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
      this.out = { t0: this.S.t, A: [], V: [], L: [], m: [], amp: [] };
      return { t0: o.t0, A: Float32Array.from(o.A), V: Float32Array.from(o.V), L: this.egm.L ? Float32Array.from(o.L) : null, m: o.m, counters: { ...this.counters }, switched: this.switched,
        mode: this.mode(), adm, amps: o.amp, t: this.S.t, amp: { A: med(this.amps.A), V: med(this.amps.V) }, burden: this.msMs / Math.max(1, this.S.t - this.ms0), set: this.set, leads: this.leads,
        // (the last complete ventricular beat's activation time, the paced QRS for the LV vector test; the LV test's numbers)
        qrs: (() => { const vs = this.S.log && this.S.log.vent; if (!vs) return null; for (let i = vs.length - 1; i >= 0 && i >= vs.length - 4; i--) if (vs[i].on < this.S.t - 300) return { on: vs[i].on, dur: Math.round(vs[i].last - vs[i].on) }; return null; })(),
        lv: this.lvTest() };
    }
    tick(t) {
      this._tick(t);
      // the programmer's EGMs: every channel, whatever the mode senses (a channel the mode does not sense is sampled for the
      // display only), without the pulses' spikes (the author, round 21–22)
      for (const ch of ['A', 'V']) if (this.egm[ch].ts !== t) this.sample(ch, t);
      if (this.egm.L) this.sample('L', t);
      this.out.A.push(this.egm.A.d); this.out.V.push(this.egm.V.d); this.out.L.push(this.egm.L ? this.egm.L.d : 0);
      if (this.out.A.length > 5000) { this.out.A.splice(0, 1000); this.out.V.splice(0, 1000); this.out.L.splice(0, 1000); this.out.t0 += 1000; }   // (nobody reading)
      if (this.switched) this.msMs++;
    }
    _tick(t) {
      if (this.baseMode() === 'AAI-DDD') {
        const a = this.adm;
        if (a.sub === 'DDD') {
          a.inDDD++;
          // a conduction check, right after a ventricular event: one atrial cycle in AAI
          if (t >= a.nextCheck && t - this.lastV <= 1 && this.vDue === null) { a.sub = 'AAI'; a.checking = true; a.prevA = null; a.vSeen = false; this.mark(t, 'SW>AAI'); }
        } else return this.tickAAI(t);
      }
      return this.tickModes(t);
    }
    // the AAI part of AAI-DDD: AAI timing; the ventricle sensed (outside its refractory period) only to see conduction; a backup
    // ventricular pulse when one is due
    tickAAI(t) {
      const ta = this.sense('A', t);
      if (ta !== null) {
        this.atrialRate(ta);
        if (ta < this.aRefUntil) this.mark(ta, 'AR'); else { this.mark(ta, 'AS'); this.atrialEvent(ta, 'AS'); }
      }
      if (this.adm.sub !== 'AAI') return;
      const tv = this.sense('V', t);
      if (tv !== null && tv >= this.vBlankUntil) {
        if (tv < this.vRefUntil) this.mark(tv, 'VR');
        else { this.mark(tv, 'VS'); this.lastV = tv; this.vRefUntil = tv + this.set.vrp; this.adm.vSeen = true; }
      }
      if (t - this.lastA >= this.lri()) this.pace('A', t);
    }
    tickModes(t) {
      const mode = this.mode(), m = MODES[mode], lri = this.lri();
      // 1. sensing
      // (each implanted lead's EGM is read every ms, sensed or not, for its display and the filter)
      const bm = MODES[this.baseMode()], hasA = (bm.pace + bm.sense).includes('A'), hasV = (bm.pace + bm.sense).includes('V');
      if (hasA) {
        const ta = this.sense('A', t);
        if (ta !== null && m.sense.includes('A')) {
          this.atrialRate(ta);
          // (refractory: PVARP, the AAI atrial refractory period, and the AV delay itself, which is part of the total atrial
          // refractory period: an atrial event then must not restart it)
          if (ta < this.aRefUntil || (this.vDue !== null && m.track)) this.mark(ta, 'AR');
          else { this.mark(ta, 'AS'); this.atrialEvent(ta, 'AS'); }
        }
      }
      if (hasV) {
        const tv = this.sense('V', t);
        if (tv !== null && m.sense.includes('V')) {
          if (tv < this.vRefUntil) this.mark(tv, 'VR');
          else { this.mark(tv, 'VS'); this.ventricularEvent(tv); }
        }
      }
      // 2. timers
      const mode2 = this.mode(), m2 = MODES[mode2];
      if (mode2 === 'AAI' || mode2 === 'AOO') { if (t - this.lastA >= lri) this.pace('A', t); return; }
      if (mode2 === 'VVI' || mode2 === 'VOO') { if (t - this.lastV >= lri) this.pace('V', t); return; }
      if (mode2 === 'VDD') {
        if (this.vDue !== null && t >= this.vDue) this.pace('V', t);
        else if (t - this.lastV >= lri) this.pace('V', t);
        return;
      }
      // dual chamber (DDD, DDI, DOO): ventricular-based timing. The atrial escape interval (VA) runs from the last ventricular
      // event; an atrial event starts the AV delay
      if (this.vDue !== null && t >= this.vDue) { this.pace('V', t); return; }
      const aDone = this.lastA > this.lastV;   // (an atrial event since the last ventricular one)
      if (!aDone && t - this.lastV >= lri - this.set.pav) { this.pace('A', t); return; }
      // DDI: after a sensed P no tracking: the ventricle is paced at the lower rate interval from the last ventricular event
      if (mode2 === 'DDI' && aDone && this.aKind === 'AS' && this.vDue === null && t - this.lastV >= lri) this.pace('V', t);
    }
  }
  Device.NOMINAL = NOMINAL; Device.LEADS = LEADS; Device.MODES = MODES; Device.LV_VECTORS = LV_VECTORS;
  if (typeof module !== 'undefined' && module.exports) module.exports = Device; else root.ECGDevice = Device;
})(typeof self !== 'undefined' ? self : this);
