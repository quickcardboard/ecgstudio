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
  // (t inside this period's burst: one of len ms in every P ms, at a pseudo-random place)
  const burstAt = (t, P, len, salt) => { const k = Math.floor(t / P), s0 = k * P + (0.5 + 0.5 * hn(k * 7.13 + salt)) * (P - len); return t >= s0 && t < s0 + len; };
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
  // ICD (claude/pacemaker round 52; the author's defaults 2026-12-18, docs/PACEMAKER_PLAN.md "ICD programmer"): a device
  // whose settings have icd (a copy of ICD_NOMINAL, changed per key) detects ventricular tachycardia in three zones and
  // treats it. tachy: 'on' (therapies), 'monitor' (detects and stores only), 'off'. Each zone: from (/min), mode ('on',
  // 'monitor', 'off'), detection (VT zones: nid consecutive intervals faster than the lowest active zone, the zone by the mean of
  // the last 4; after a therapy rnid; VF: x of the last y intervals), and therapies in order: ATP (type Burst, Ramp or
  // Scan; pulses; cl: the first interval, % of the VT cycle; dec: ms less per pulse (Ramp) or per sequence (Scan); seq:
  // sequences; min: the shortest interval) and shocks (j, J). VF: atpCharging, one burst while charging when the cycle is
  // 240 ms or longer. sensFloor: the sensitivity (mV) the auto-adjusting threshold decays to; atpOutput: the ATP pulses
  const ICD_NOMINAL = {
    tachy: 'on',
    zones: [
      { id: 'VT-1', from: 160, mode: 'on', nid: 30, rnid: 12, rx: [{ t: 'atp', type: 'Burst', pulses: 8, cl: 84, dec: 10, seq: 3, min: 220 }, { t: 'atp', type: 'Ramp', pulses: 8, cl: 81, dec: 10, seq: 2, min: 220 }, { t: 'shock', j: 30 }, { t: 'shock', j: 40 }, { t: 'shock', j: 40 }] },
      { id: 'VT-2', from: 185, mode: 'on', nid: 24, rnid: 12, rx: [{ t: 'atp', type: 'Burst', pulses: 8, cl: 84, dec: 10, seq: 1, min: 200 }, { t: 'atp', type: 'Scan', pulses: 8, cl: 81, dec: 10, seq: 2, min: 200 }, { t: 'shock', j: 35 }, { t: 'shock', j: 40 }, { t: 'shock', j: 40 }] },
      { id: 'VF', from: 220, mode: 'on', x: 18, y: 24, atpCharging: true, rx: [40, 40, 40, 40, 40, 40].map((j) => ({ t: 'shock', j })) },
    ],
    svtLimit: 200,
    // (the discriminators, VT zones only, up to svtLimit: used at the first detection (round 56; A>V not yet: no atrial lead):
    // sudden onset %, R-R stability ms, A>V count (a device with an atrial lead), morphology % match, sustained rate
    // time-out min)
    disc: { onset: { on: true, v: 75 }, stab: { on: true, v: 40 }, av: { on: true }, morph: { on: true, v: 70 }, timeout: { on: false, v: 3 } },
    sensFloor: 0.3, atpOutput: { volts: 8, pw: 1.5 },
  };
  // (the ICD's own timing: the auto-adjusting threshold starts at autoStart × the last R wave's peak when blanking ends and
  // decays with autoTau ms (after a pulse: from autoPaced mV); a shock's charge takes chargeBase + chargePerJ × J ms; at
  // its end the tachycardia must still be there: at least 3 beats in the last confirmWin ms, all but one faster than the
  // lowest zone + confirmMs; it is then delivered on the next sensed beat (syncMs at most); an episode ends after termN slow intervals)
  // (the discriminators, claude/pacemaker round 56: morphology compares each sensed beat's RV EGM (morphW ms around its
  // peak, shifted up to morphShift ms for the best fit) with a template averaged from beats slower than tplRate/min; a beat
  // matches at disc.morph.v % or more; SVT when morphN of the last morphOf beats match. Stability: the mean change between
  // successive intervals over the last stabN. Onset: the mean of the first onsetN fast intervals as a % of the mean of the
  // onsetN before them; above disc.onset.v % is gradual)
  const DISC = { morphPre: 30, morphPost: 50, morphShift: 8, tplRate: 100, tplMin: 3, morphN: 6, morphOf: 8, stabN: 12, onsetN: 4, avN: 8, avTol: 1.2, avWin: 6000 };
  const ICD = { autoStart: 0.5, autoTau: 400, autoPaced: 6, chargeBase: 1500, chargePerJ: 150, confirmWin: 1500, confirmMs: 60, syncMs: 2000, termN: 8, atpChargingMinCl: 240, atpChargingCl: 88 };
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
      if (settings.icd) this.set.icd = Object.assign(JSON.parse(JSON.stringify(ICD_NOMINAL)), settings.icd);   // (an ICD: zones and therapies, ICD_NOMINAL)
      // (an ICD's RV sensitivity is the floor its auto-adjusting threshold decays to, 0.3 mV nominal; claude/pacemaker round 68)
      if (settings.icd && settings.vSens === undefined) this.set.vSens = this.set.icd.sensFloor;
      this.icdEpisodes = [];
      // (a case's leads, the Device clinic: threshold, chronaxie, impedance per lead, set in place of the typical values)
      if (settings.leadProps) for (const k of Object.keys(settings.leadProps)) if (this.leads[k]) Object.assign(this.leads[k], settings.leadProps[k]);
      this.activity = 0; this.markers = []; this.counters = { AS: 0, AP: 0, VS: 0, VP: 0, AR: 0, VR: 0, PNS: 0 };
      this.out = { t0: sim.t, A: [], V: [], L: [], m: [], amp: [] }; this.amps = { A: [], V: [] }; this.msMs = 0; this.ms0 = sim.t;
      this.reset();
    }
    reset() {
      const t = this.S.t;
      this.lastA = t; this.lastV = t;           // last atrial / ventricular event (either chamber starts its cycle now)
      this.noBeat = t < 50;                     // (a heart that has only just started: no beat yet for the upper rate limit to count from, which made the first paced beat late and the second early; over a scar that began VT)
      this.aKind = null;                        // the last atrial event: 'AS' or 'AP'
      this.vDue = null;                         // a ventricular pulse scheduled (end of the AV delay, or tracking)
      this.egm = this.channels();
      this.aRefUntil = -1e9; this.aBlankUntil = -1e9; this.vRefUntil = -1e9; this.vBlankUntil = -1e9;
      this.aSenses = []; this.switched = false; // mode switch: recent atrial sensed intervals
      this.adm = { sub: 'AAI', prevA: null, vSeen: false, checking: false, every: ADM.firstCheck, nextCheck: Infinity, inDDD: 0, toDDD: 0 };
      this.icdS = { iv: [], ivT: [], aT: [], lastV: null, cnt: 0, slow: 0, state: 'idle', ep: null, atp: null, charge: null, ptr: {}, ring: new Float32Array(1024), tpl: null, tplN: 0, pend: [], morph: [], base: null, first: [] };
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
      const c = this.egm[ch]; c.ts = t; const x = this.S.egmSample(c.w, t) * (this.leads[ch === 'A' ? 'atrium' : ch === 'L' ? 'lv' : 'ventricle'].gain || 1) + (ch === 'L' ? 0 : this.noise(ch, t)) + (ch === 'V' ? this.tWave(t) : 0),   // (gain: a case's lead that picks up smaller signals, the Device clinic)
        a = 1 / (1 + 2 * Math.PI * FILTER.hp / 1000), b = 1 - Math.exp(-2 * Math.PI * FILTER.lp / 1000);
      const h1 = a * (c.h1 + x - c.raw), h2 = a * (c.h2 + h1 - c.h1);
      const ad = 1 / (1 + 2 * Math.PI * DISPLAY.hp / 1000), bd = 1 - Math.exp(-2 * Math.PI * DISPLAY.lp / 1000), dh = ad * (c.dh + x - c.raw);
      c.raw = x; c.h1 = h1; c.h2 = h2; c.f += b * (h2 - c.f); c.dh = dh; c.d += bd * (dh - c.d);
      if (ch === 'V' && this.icdS) this.icdS.ring[t & 1023] = c.d;   // (an ICD: the RV EGM kept 1 s for the morphology)
      // shown: the display with the pulse's artifact, a sharp spike and its small recharge (the display only: sensing is blanked)
      const k = t - c.pulseAt; c.shown = c.d + (k === 1 ? c.art : k === 2 ? -0.25 * c.art : 0);
      if (c.pkUntil) {
        if (t <= c.pkUntil) c.pk = Math.max(c.pk, Math.abs(c.f));
        else { const a = this.amps[ch]; a.push(c.pk); if (a.length > 8) a.shift(); c.pkUntil = 0; c.lastPk = c.pk; this.out.amp.push({ ch, v: c.pk, t }); }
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
    // a tall, peaked T wave on the RV EGM (the Device clinic: T-wave oversensing, claude/pacemaker round 68): leads.ventricle.
    // twave = { mv, w, from }, a bump of mv (raw, before the filters) and half-width w ms, peaking at the QT of the rate (about
    // 300 ms at 70/min, 250 ms at 110/min) after each ventricular activation. The computed T is far too slow and small for the
    // sense amplifier's band to pass; a peaked T (hyperkalaemia, a lead with a small R and a large local T) is not
    tWave(t) {
      const T = this.leads.ventricle.twave; if (!T) return 0;
      const v = this.S.log && this.S.log.vent; if (!v || !v.length) return 0;
      let k = v.length - 1; while (k > 0 && v[k].on > t) k--;
      const on = v[k].on, rr = k > 0 ? Math.min(1500, Math.max(300, on - v[k - 1].on)) : 850, pk = on + 300 * Math.sqrt(rr / 850), x = (t - pk) / (T.w || 20);
      // (from: the rate it appears at, growing to its full size 30/min above it: a T that becomes tall and sharp on exertion)
      const g = T.from ? Math.max(0, Math.min(1, (60000 / rr - T.from) / 30)) : 1;
      return t < on ? 0 : (T.mv || 4) * g * Math.exp(-0.5 * x * x);
    }
    noise(ch, t) {
      const L = this.leads[ch === 'A' ? 'atrium' : 'ventricle']; if (!L.ringFx && !L.myo) return 0;
      const uni = (ch === 'A' ? this.set.aPolarity : this.set.vPolarity) === 'unipolar';
      const burst = (P, len, salt) => burstAt(t, P, len, salt);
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
    captures(ch, out) {
      const L = this.leadOf(ch), o = out || this.outputOf(ch), pol = this.pacePolarity(ch);
      if (L.ringFx && pol !== 'unipolar' && hn(this.S.t * 0.917) > (L.ringFx.lose === undefined ? 0.1 : 1 - 2 * L.ringFx.lose)) return false;   // (a broken ring conductor: about half the bipolar pulses lost; ringFx.lose: another share)
      // (intermittent loss of capture, Training's strips: lead.capFx = { every, len }: a stretch of len ms in every `every` ms in
      // which no pulse captures, as with a tip that moves off the muscle)
      if (L.capFx && burstAt(this.S.t, L.capFx.every, L.capFx.len, 5.3)) return false;
      const ts = this.tissue(ch); if (ts.cell === null) return false;
      const ok = o.volts >= L.threshold * ts.k * (1 + L.chronaxie / o.pw) / (1 + L.chronaxie / 0.4);
      // (a threshold test, set.capGrace (the author, 2026-12-18: "the threshold isn't always lost on the first step for a new
      // output"): near threshold capture is intermittent, so the first capGrace pulses at the first output below it still
      // capture. The test keeps it under its pulses per step, so capture is still lost within that step and the threshold
      // found is the same. Only when coming down from capture; a lower output after that has none.)
      const g = this._grace || (this._grace = {}), G = g[ch];
      if (ok) { g[ch] = { ok: true }; return true; }
      if (!G || G.ok || G.v !== o.volts) g[ch] = { ok: false, v: o.volts, left: G && G.ok && this.set.capGrace > 0 ? this.set.capGrace : 0 };
      if (g[ch].left > 0) { g[ch].left--; return true; }
      return false;
    }
    // (atp: an ICD's ATP pulse: the RV lead only, at the ATP output, marked TP)
    pace(ch, t, atp) {
      const o = atp ? this.set.icd.atpOutput : this.outputOf(ch), s = this.set;
      // (a CRT device: the RV and LV pulses, vvDelay apart, the first at t)
      const crt = ch === 'V' && s.lvLead && !atp, vv = crt ? s.vvDelay || 0 : 0, who = crt ? (s.crtPace === 'LV' ? ['L'] : s.crtPace === 'RV' ? ['V'] : ['V', 'L']) : [ch];
      for (const c of who) {
        const at = t + (c === 'L' ? Math.max(0, -vv) : Math.max(0, vv)) * (who.length > 1 ? 1 : 0);
        const lead = this.siteKey(c), cap = this.captures(c, atp ? o : null), ts = cap ? this.tissue(c) : null, site = this.S.M.leadSites()[lead];
        // (an LV pulse at or above the phrenic nerve's threshold: the diaphragm twitches; counted for the Device clinic's patient)
        if (c === 'L') { const pn = this.pnsThreshold(), oo = this.outputOf('L'), L = this.leadOf('L'); if (pn !== null && oo.volts >= pn * (1 + L.chronaxie / oo.pw) / (1 + L.chronaxie / 0.4)) this.counters.PNS = (this.counters.PNS || 0) + 1; }
        this.S.pace(ts && site && ts.cell !== site.tip ? { ...site, tip: ts.cell } : lead, { time: at, volts: atp ? o.volts : this.outputOf(c).volts, unipolar: this.pacePolarity(c) === 'unipolar', capture: cap });   // (the tip in scar: the nearest living muscle)
      }
      this.egm[ch].blankUntil = t + (ch === 'A' ? this.set.aPaceBlank : this.set.vPaceBlank);
      this.egm[ch].pulseAt = t; this.egm[ch].art = (ch === 'A' ? 10 : 30) * Math.min(o.volts, 5) / 2;   // (mV: well above the signals, clipped on screen)
      if (ch === 'V' && this.set.icd) this.egm.V.lastPk = ICD.autoPaced;
      if (ch === 'A') { this.mark(t, 'AP'); this.atrialEvent(t, 'AP'); }
      else if (atp) { this.mark(t, 'TP'); this.ventricularEvent(t); }
      else { this.mark(t, 'VP', crt ? (who.length > 1 ? 'BP' : who[0] === 'L' ? 'LVP' : null) : null); this.ventricularEvent(t); if (this.set.icd) this.icdBeat(t, false); }
    }
    // sensing: the filtered EGM reaching the sensitivity, outside blanking (the amplifier's own after a sensed event or a
    // pulse, and the other chamber's: PVAB, ventricular blanking after an atrial pulse); in a refractory period it is marked
    // (AR, VR) and does not reset the timing
    sense(ch, t) {
      const c = this.sample(ch, t);
      if (t < c.blankUntil || t < (ch === 'A' ? this.aBlankUntil : this.vBlankUntil)) return null;
      // (an ICD's ventricular channel: the auto-adjusting threshold, from half the last R wave down to the floor)
      const thr = ch === 'V' && this.set.icd ? Math.max(this.set.vSens, ICD.autoStart * (c.lastPk || 2) * Math.exp(-(t - c.blankUntil) / ICD.autoTau)) : ch === 'A' ? this.set.aSens : this.set.vSens;
      if (Math.abs(c.f) < thr) return null;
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
      // (the ICD's A>V discriminator, claude/pacemaker round 62: every atrial event, refractory ones included, is counted;
      // a dual chamber ICD compares the atrial rate with the ventricular one)
      if (this.set.icd) { const a = this.icdS.aT; a.push(t); if (a.length > 24) a.shift(); }
      if (this.baseMode() === 'AAI-DDD' && this.adm.sub === 'AAI') {
        if (this.admAtrial(t, kind)) return;
        if (kind === 'AP') this.vBlankUntil = t + this.set.vBlankAfterAP;
      }
      const m = MODES[this.mode()];
      this.lastA = t; this.aKind = kind;
      if (this.mode() === 'AAI' || this.mode() === 'AOO') { this.aRefUntil = t + this.set.arp; return; }
      if (!m.pace.includes('V')) return;
      if (kind === 'AP') { this.vBlankUntil = t + this.set.vBlankAfterAP; this.vDue = t + this.set.pav; }
      else if (m.track) this.vDue = Math.max(t + this.set.sav, (this.noBeat ? -Infinity : this.lastV) + this.uri());   // (tracking, no faster than the upper rate)
    }
    ventricularEvent(t) {
      this.lastV = t; this.vDue = null; this.noBeat = false;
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
        lv: this.lvTest(),
        // (an ICD: its state and the stored tachy episodes, for the programmer's Tachy screens)
        icd: this.set.icd ? { state: this.icdS.state, zone: this.icdS.ep && this.icdS.ep.zone, episodes: this.icdEpisodes } : null };
    }
    tick(t) {
      if (this.set.icd) this.icdTick(t);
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
        if (ta < this.aRefUntil) { this.mark(ta, 'AR'); if (this.set.icd) { const a = this.icdS.aT; a.push(ta); if (a.length > 24) a.shift(); } } else { this.mark(ta, 'AS'); this.atrialEvent(ta, 'AS'); }
      }
      if (this.adm.sub !== 'AAI') return;
      const tv = this.sense('V', t);
      if (tv !== null && tv >= this.vBlankUntil) {
        if (tv < this.vRefUntil) this.mark(tv, 'VR');
        else { this.mark(tv, 'VS'); this.lastV = tv; this.noBeat = false; this.vRefUntil = tv + this.set.vrp; this.adm.vSeen = true; }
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
          if (ta < this.aRefUntil || (this.vDue !== null && m.track)) { this.mark(ta, 'AR'); if (this.set.icd) { const a = this.icdS.aT; a.push(ta); if (a.length > 24) a.shift(); } }
          else { this.mark(ta, 'AS'); this.atrialEvent(ta, 'AS'); }
        }
      }
      if (hasV) {
        const tv = this.sense('V', t);
        if (tv !== null && m.sense.includes('V')) {
          // (an ICD labels each sensed beat by its interval's zone: TS a VT zone, FS the VF zone)
          const zl = this.set.icd ? this.zoneLabel(tv) : null;
          if (tv < this.vRefUntil) this.mark(tv, 'VR', zl);
          else { this.mark(tv, 'VS', zl); this.ventricularEvent(tv); }
          if (this.set.icd) this.icdBeat(tv, true);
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

    // ---- ICD: detection and therapies ----
    tdi(z) { return 60000 / z.from; }
    icdZones() { const I = this.set.icd; return I.zones.filter((z) => z.mode !== 'off'); }
    // the zone a cycle length falls in (the fastest active zone it reaches), or null
    zoneOf(cl) { let out = null; for (const z of this.icdZones()) if (cl < this.tdi(z)) out = z; return out; }
    zoneLabel(t) { const I = this.icdS; if (I.lastV === null) return null; const z = this.zoneOf(t - I.lastV); return z ? (z.id === 'VF' ? 'FS' : 'TS') : null; }
    mean4() { const a = this.icdS.iv.slice(-4); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 1e9; }
    // a ventricular event (sensed, or a brady pulse): the intervals, the counters, detection and termination
    icdBeat(t, sensed) {
      const I = this.icdS, set = this.set.icd, zs = this.icdZones();
      const low = zs.length ? Math.max(...zs.map((z) => this.tdi(z))) : 0, iv = I.lastV === null ? null : t - I.lastV;
      I.lastV = t;
      if (iv === null) return;
      if (sensed) { I.iv.push(iv); if (I.iv.length > 24) I.iv.shift(); I.ivT.push([t, iv]); if (I.ivT.length > 24) I.ivT.shift(); I.pend.push({ t, slow: iv >= 60000 / DISC.tplRate }); }
      // (onset: the intervals before the first fast one, and the first fast ones)
      if (sensed && iv < low && I.cnt === 0) { const pre = I.iv.slice(-1 - DISC.onsetN, -1); I.base = pre.length ? pre.reduce((a, b) => a + b, 0) / pre.length : null; I.first = []; }
      if (sensed && iv < low && I.first.length < DISC.onsetN) I.first.push(iv);
      if (sensed && iv < low) { I.cnt++; I.slow = 0; } else { I.cnt = 0; I.slow++; }
      if (set.tachy === 'off' || !zs.length) return;
      if (I.state === 'charging' || I.state === 'sync') { if (I.state === 'sync' && sensed) this.deliver(t); return; }
      if (I.state === 'atp') return;
      // termination: termN slow intervals in a row after a detection
      if (I.ep && I.slow >= ICD.termN) return this.endEpisode(t);
      const vf = zs.find((z) => z.id === 'VF'), fdi = vf ? this.tdi(vf) : 0;
      const after = I.state !== 'idle' && I.state !== 'withheld', vx = after ? 12 : vf ? vf.x : 0, vy = after ? 16 : vf ? vf.y : 0;   // (VF: x of y; redetection 12 of 16)
      const nVf = vf ? I.iv.slice(-vy).filter((x) => x < fdi).length : 0;
      let z = null;
      if (vf && nVf >= vx) z = vf;
      else { const zz = this.zoneOf(this.mean4()); if (zz && zz.id !== 'VF' && (I.cnt >= (after ? zz.rnid : zz.nid) || I.state === 'withheld')) z = zz; }   // (withheld: re-checked at every beat while the rate stays in a VT zone, so the time-out and a VT starting during it are seen)
      if (!z) return;
      if (I.state === 'monitor' || I.state === 'exhausted') { if (z.mode !== 'on' || set.tachy !== 'on' || I.state === 'exhausted' && I.ep.zone === z.id) return; }
      // the discriminators: VT zones, below the SVT limit, at the first detection (and each beat while withheld)
      if (!after && z.id !== 'VF' && 60000 / this.mean4() < set.svtLimit && this.discriminate(t, z)) return;
      this.detect(t, z, after);
    }
    // the discriminators' verdict now (null: none on or none applies): { svt, onset, stab, morph } with each one's measure
    discVerdict() {
      const I = this.icdS, D = this.set.icd.disc, out = { svt: false };
      if (D.onset.on && I.base && I.first.length) {
        const pct = Math.round(I.first.reduce((a, b) => a + b, 0) / I.first.length / I.base * 100);
        out.onset = { pct, svt: pct > D.onset.v };   // (gradual: the rate rose by less than 100 − v %)
      }
      if (D.stab.on) {
        const a = I.iv.slice(-DISC.stabN); let sum = 0; for (let i = 1; i < a.length; i++) sum += Math.abs(a[i] - a[i - 1]);
        const ms = a.length > 1 ? Math.round(sum / (a.length - 1)) : 0; out.stab = { ms, svt: ms > D.stab.v };
      }
      if (D.morph.on && I.tplN >= DISC.tplMin && I.morph.length >= DISC.morphOf) {
        const m = I.morph.slice(-DISC.morphOf), n = m.filter((x) => x >= D.morph.v).length;
        out.morph = { n, of: DISC.morphOf, pct: Math.round(m.reduce((a, b) => a + b, 0) / m.length), svt: n >= DISC.morphN };
      }
      // A>V (a device with an atrial lead): the mean atrial interval against the mean ventricular one over the same beats.
      // More atrial events than ventricular ones is a supraventricular rhythm; a ventricular rate above the atrial one is
      // ventricular tachycardia with AV dissociation, and that answer overrules the other discriminators (as devices do).
      if (D.av.on && I.aT.length >= DISC.avN + 1) {
        const a = I.aT.slice(-DISC.avN - 1), span = a[a.length - 1] - a[0];
        const aMs = span / (a.length - 1), vMs = this.mean4();
        if (span > 0 && a[a.length - 1] > this.icdS.lastV - DISC.avWin) {   // (atrial events from the same stretch of time)
          // A clearly faster than V (by avTol): a supraventricular rhythm. V clearly faster than A: ventricular tachycardia.
          // One for one, neither says anything and the other discriminators decide.
          out.av = { a: Math.round(60000 / aMs), v: Math.round(60000 / vMs), svt: aMs * DISC.avTol <= vMs, vt: vMs * DISC.avTol <= aMs };
        }
      }
      out.svt = !!((out.onset && out.onset.svt) || (out.stab && out.stab.svt) || (out.morph && out.morph.svt) || (out.av && out.av.svt));
      if (out.av && out.av.vt) out.svt = false;   // (V faster than A: ventricular tachycardia whatever the rest say)
      return out;
    }
    // true: therapy withheld (an SVT); the episode is stored as withheld, re-checked each beat, and treated when the
    // discriminators say VT or the sustained rate time-out ends
    discriminate(t, z) {
      const I = this.icdS, D = this.set.icd.disc, v = this.discVerdict();
      const out = I.state === 'withheld' && D.timeout.on && t - I.ep.t0 >= D.timeout.v * 60000;
      if (!v.svt || out) { if (I.ep) { I.ep.disc = v; if (out) I.ep.timeout = true; I.ep.td = t; } else I.discAt = v; return false; }
      if (I.state !== 'withheld') {
        I.ep = { t0: t, zone: z.id, cl: Math.round(this.mean4()), rx: [], zones: [z.id], result: null, svt: true, disc: v };
        this.icdEpisodes.push(I.ep); if (this.icdEpisodes.length > 50) this.icdEpisodes.shift();
        I.state = 'withheld'; this.mark(t, 'SVT', 'withheld');
      } else I.ep.disc = v;
      return true;
    }
    // each sensed beat's morphology, once its EGM has passed: the template (slow beats, outside an episode) or a match %
    icdMorph(t) {
      const I = this.icdS; if (!I.pend.length || t < I.pend[0].t + DISC.morphPost + DISC.morphShift + 30) return;
      const b = I.pend.shift(), R = I.ring, W = DISC.morphPre + DISC.morphPost;
      let pk = b.t, pv = 0; for (let k = b.t - 10; k <= b.t + 40; k++) { const x = Math.abs(R[k & 1023]); if (x > pv) { pv = x; pk = k; } }
      if (!(pv > 0)) return;
      const seg = (s) => { const o = new Float32Array(W); for (let i = 0; i < W; i++) o[i] = R[(s + i) & 1023] / pv; return o; };
      if (b.slow && !I.ep && I.state === 'idle') {   // (the template: the mean of the slow beats, updated slowly)
        const x = seg(pk - DISC.morphPre);
        if (!I.tpl) I.tpl = x; else { const k = Math.max(1 / 8, 1 / (I.tplN + 1)); for (let i = 0; i < W; i++) I.tpl[i] += k * (x[i] - I.tpl[i]); }
        I.tplN++; return;
      }
      if (I.tplN < DISC.tplMin) return;
      const T = I.tpl; let ta = 0; for (let i = 0; i < W; i++) ta += Math.abs(T[i]);
      let best = 0;
      for (let sh = -DISC.morphShift; sh <= DISC.morphShift; sh++) {
        const x = seg(pk - DISC.morphPre + sh); let d = 0; for (let i = 0; i < W; i++) d += Math.abs(x[i] - T[i]);
        best = Math.max(best, 100 * (1 - d / ta));
      }
      I.morph.push(Math.round(best)); if (I.morph.length > 16) I.morph.shift();
    }
    detect(t, z, re) {
      const I = this.icdS, set = this.set.icd;
      if (!I.ep) { I.ep = { t0: t, zone: z.id, cl: Math.round(this.mean4()), rx: [], zones: [z.id], result: null, disc: I.discAt || null }; this.icdEpisodes.push(I.ep); if (this.icdEpisodes.length > 50) this.icdEpisodes.shift(); }
      I.discAt = null; if (I.ep.svt && !I.ep.td) I.ep.td = t;
      else if (!I.ep.zones.includes(z.id)) I.ep.zones.push(z.id);
      if (z.id === 'VF' || I.ep.zone !== 'VF') I.ep.zone = z.id;   // (the episode's zone: the fastest reached)
      this.mark(t, z.id === 'VF' ? 'FD' : 'TD', z.id);   // (detection: VT or VF, with the zone)
      I.cnt = 0; I.slow = 0;
      if (set.tachy !== 'on' || z.mode !== 'on') { I.state = 'monitor'; return; }
      // the next therapy of this zone (no ATP after a shock in the same episode)
      const p = I.ptr[z.id] || (I.ptr[z.id] = { line: 0, seq: 0 });
      const shocked = I.ep.rx.some((r) => r.k === 'shock' && r.delivered);
      while (p.line < z.rx.length && z.rx[p.line].t === 'atp' && shocked) { p.line++; p.seq = 0; }
      const line = z.rx[p.line];
      if (!line) { I.state = 'exhausted'; this.mark(t, 'RX-END'); return; }
      if (line.t === 'atp') {
        const k = p.seq; p.seq++; if (p.seq >= line.seq) { p.line++; p.seq = 0; }
        this.startATP(t, line, k, z);
      } else { p.line++; this.startCharge(t, line.j, z); }
    }
    // an ATP sequence: the intervals from the VT's cycle (the mean of the last 4), the first pulse that long after the last
    // sensed beat
    startATP(t, line, k, z, charging) {
      const I = this.icdS, cl = this.mean4(), first = Math.round(cl * line.cl / 100), iv = [];
      for (let i = 0; i < line.pulses; i++) iv.push(Math.max(line.min, line.type === 'Ramp' ? first - i * line.dec : line.type === 'Scan' ? first - k * line.dec : first));
      const times = []; let at = I.lastV + iv[0]; if (at <= t) at = t + 1;
      for (let i = 0; i < iv.length; i++) { times.push(at); at += iv[i + 1] || 0; }
      I.atp = { times, i: 0 };
      if (!charging) I.state = 'atp';
      I.ep.rx.push({ k: 'atp', type: line.type, seq: k + 1, zone: z.id, t, first, last: iv[iv.length - 1], charging: !!charging });
    }
    startCharge(t, j, z) {
      const I = this.icdS;
      const rx = { k: 'shock', j, zone: z.id, t };
      I.charge = { until: t + ICD.chargeBase + ICD.chargePerJ * j, j, z, t0: t, rx }; I.state = 'charging';   // (rx: this shock's line in the episode)
      I.ep.rx.push(rx);
      // (VF: one burst while charging when the cycle is in the VF zone but 240 ms or longer: a fast VT, not VF)
      if (z.atpCharging && this.mean4() >= ICD.atpChargingMinCl && this.mean4() < this.tdi(z) && !I.ep.rx.some((r) => r.charging)) this.startATP(t, { type: 'Burst', pulses: 8, cl: ICD.atpChargingCl, dec: 0, min: 200 }, 0, z, true);
    }
    // the charge is complete: confirm the tachycardia is still there, then shock on the next sensed beat; otherwise abort
    chargeEnd(t) {
      const I = this.icdS, c = I.charge, zs = this.icdZones(), low = Math.max(...zs.map((z) => this.tdi(z)));
      // (only the beats of the last confirmWin ms: a tachycardia that stopped during the charge is not confirmed by its old beats)
      const last = I.ivT.filter(([at]) => at > t - ICD.confirmWin).map(([, x]) => x), fast = last.filter((x) => x < low + ICD.confirmMs).length;
      const recent = t - I.lastV < low + ICD.confirmMs && last.length >= 3 && fast >= last.length - 1;
      const rx = c.rx;
      rx.chargeMs = Math.round(t - c.t0);
      if (recent) { I.state = 'sync'; c.syncBy = t + ICD.syncMs; this.mark(t, 'CE'); }
      else { rx.aborted = true; this.mark(t, 'CE', 'aborted'); I.charge = null; I.state = 'redetect'; I.cnt = 0; I.slow = 0; I.iv = []; I.ivT = []; }   // (redetection on new beats only)
    }
    deliver(t) {
      const I = this.icdS, c = I.charge, rx = c.rx;
      const ok = this.S.shock({ energy: c.j });
      rx.delivered = true; rx.ok = ok; rx.at = t;
      this.mark(t, 'CD', c.j + ' J');
      this.egm.V.pulseAt = t; this.egm.V.art = 60; this.egm.V.blankUntil = t + 500; this.egm.V.lastPk = ICD.autoPaced;
      I.charge = null; I.state = 'redetect'; I.cnt = 0; I.slow = 0; I.iv = []; I.ivT = []; I.lastV = t; this.lastV = t;
    }
    endEpisode(t) {
      const I = this.icdS, ep = I.ep;
      ep.end = t; ep.dur = Math.round(t - ep.t0);
      const given = ep.rx.filter((r) => r.k === 'atp' || r.delivered);
      ep.result = I.state === 'withheld' ? 'withheld' : I.state === 'monitor' ? 'monitored' : given.length ? 'terminated' : 'ended';   // (ended: stopped before a therapy, e.g. a shock aborted)
      if (given.length) given[given.length - 1].success = true;
      this.mark(t, 'END');
      I.ep = null; I.state = 'idle'; I.ptr = {}; I.cnt = 0; I.slow = 0; I.atp = null; I.charge = null;
    }
    icdTick(t) {
      const I = this.icdS;
      this.icdMorph(t);
      if (I.atp && t >= I.atp.times[I.atp.i]) {
        this.pace('V', t, true); I.atp.i++;
        if (I.atp.i >= I.atp.times.length) { I.atp = null; I.lastV = t; I.cnt = 0; I.slow = 0; if (I.state === 'atp') { I.state = 'redetect'; I.iv = []; I.ivT = []; } }   // (redetection on the beats after the sequence)
      }
      if (I.state === 'charging' && t >= I.charge.until) this.chargeEnd(t);
      if (I.state === 'sync' && t >= I.charge.syncBy) this.deliver(t);   // (no beat sensed in time: delivered unsynchronised)
    }
  }
  Device.NOMINAL = NOMINAL; Device.ICD_NOMINAL = ICD_NOMINAL; Device.ICD = ICD; Device.DISC = DISC; Device.LEADS = LEADS; Device.MODES = MODES; Device.LV_VECTORS = LV_VECTORS;
  // Training's pacemaker ECGs (src/training_gen.js) and the simulator links made from them (pm=<name>.<rate>): the device's type
  // (app.js DEV_TYPES) and settings. Unipolar pulses: tall spikes, easy to see on a phone. The faults are the lead's:
  // capture lost for a stretch at a time; an R wave a tenth of its size, under the sensitivity; a broken ring conductor, whose
  // bursts of noise are sensed as beats and hold the pacing back (the pulses are unipolar, so they still capture)
  const UNI = { aPacePolarity: 'unipolar', vPacePolarity: 'unipolar' };
  Device.STRIPS = {
    atrial: { type: 'dual', set: { ...UNI, mode: 'AAI' } },
    ventricular: { type: 'single', set: { ...UNI, mode: 'VVI' } },
    dual: { type: 'dual', set: { ...UNI, mode: 'DDD' } },
    noCapture: { type: 'single', set: { ...UNI, mode: 'VVI', leadProps: { ventricle: { capFx: { every: 5200, len: 2700 } } } } },
    noCaptureDual: { type: 'dual', set: { ...UNI, mode: 'DDD', leadProps: { ventricle: { capFx: { every: 5200, len: 2700 } } } } },
    undersensing: { type: 'single', set: { ...UNI, mode: 'VVI', leadProps: { ventricle: { gain: 0.1 } } } },
    oversensing: { type: 'single', set: { ...UNI, mode: 'VVI', leadProps: { ventricle: { ringFx: { every: 4800, len: 2200 } } } } },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Device; else root.ECGDevice = Device;
})(typeof self !== 'undefined' ? self : this);
