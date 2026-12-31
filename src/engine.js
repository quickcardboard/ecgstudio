/* =============================================================================
 * ECG Studio engine — forward cardiac electrophysiology + 12-lead ECG
 *
 * Pipeline (all forward, nothing scripted on the ECG side):
 *   anatomy voxels ─► tissue graph (CSR) ─► event-driven cellular automaton
 *   ─► per-cell transmembrane potential Vm(t) ─► dipole sources (−σ∇Vm)
 *   ─► electrode potentials via precomputed lead weights ─► 12 leads
 *
 * Runs unchanged in the browser (window.ECGStudio) and in Node (module.exports)
 * so ECGs can be generated headlessly for validation and future quiz use.
 *
 * Units: mm, ms, mV.  Note 1 m/s == 1 mm/ms, so conduction velocities below
 * read directly in m/s.
 * Body frame: +X patient left, +Y superior, +Z anterior.
 * ========================================================================== */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------------
  function b64bytes(s) {
    let out;
    if (typeof Buffer !== 'undefined') {
      const b = Buffer.from(s, 'base64');
      out = new Uint8Array(b.length); out.set(b);
    } else {
      const bin = atob(s);
      out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  function decode(s, Type) { return new Type(b64bytes(s).buffer); }

  // Deterministic PRNG (mulberry32) so any ECG can be reproduced from a seed.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Growable typed array
  class Vec {
    constructor(Type, cap = 1024) { this.T = Type; this.a = new Type(cap); this.n = 0; }
    push(v) {
      if (this.n === this.a.length) { const b = new this.T(this.a.length * 2); b.set(this.a); this.a = b; }
      this.a[this.n++] = v;
    }
    view() { return this.a.subarray(0, this.n); }
  }

  // Binary min-heap keyed by Float64 priority (for Dijkstra path planning)
  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
      while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
      k[i] = key; v[i] = val;
    }
    pop() {
      const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
      if (n) {
        let i = 0;
        for (;;) {
          let c = 2 * i + 1; if (c >= n) break;
          if (c + 1 < n && k[c + 1] < k[c]) c++;
          if (k[c] >= lk) break;
          k[i] = k[c]; v[i] = v[c]; i = c;
        }
        k[i] = lk; v[i] = lv;
      }
      return top;
    }
  }

  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const len = (a) => Math.sqrt(dot(a, a));
  const norm = (a) => mul(a, 1 / (len(a) || 1));
  const lerp = (a, b, t) => add(a, mul(sub(b, a), t));

  // ---------------------------------------------------------------------------
  // Tissue labels (from tools/build_anatomy.py)
  // ---------------------------------------------------------------------------
  const LAB = { LV: 1, RV: 2, LA: 3, RA: 4, AO: 5, PA: 6, MV: 7, TV: 8, AOV: 9, PUV: 10, VEIN: 11 };
  // VT exit sites (claude/pacemaker round 59; tools/vtsites.js measures them on the app's heart): an endocardial cell at height
  // z (apex 0, base 1) and angle phi around the ventricle (0 septum, + anterior, − inferior, ±π lateral). Measured:
  //   infbasal  RBBB-like, axis about −90°, positive precordial concordance     lateral  RBBB-like, about −125°, negative V4–V6
  //   antlat    RBBB-like, about +150° (I negative)                              apical   RBBB-like, about −105°, negative V3–V6
  //   septal    LBBB-like, about −35°, transition V5                             lvot     LBBB-like, about +80°, transition V3
  //   rvot      LBBB-like, about +95°, transition V4                             rvapex   LBBB-like, about −70°, transition V5
  const VT_EXITS = {
    infbasal: { name: 'Inferior-basal LV', lab: 1, z: 0.8, phi: -2 }, lateral: { name: 'Lateral LV', lab: 1, z: 0.5, phi: -3 },
    antlat: { name: 'Anterolateral LV', lab: 1, z: 0.5, phi: 2 }, apical: { name: 'LV apex', lab: 1, z: 0.2, phi: 2 },
    septal: { name: 'LV septum', lab: 1, z: 0.5, phi: 0 }, lvot: { name: 'Anterior-basal septum (LV outflow)', lab: 1, z: 0.8, phi: 1 },
    rvot: { name: 'RV outflow (RVOT)', lab: 2, z: 0.95, phi: 2 }, rvapex: { name: 'RV apex', lab: 2, z: 0.3, phi: -2 },
  };

  // Cell kinds. Voxel cells are myocardium; the rest are "overlay" nodes of the
  // specialised conduction system, which is electrically insulated from the
  // myocardium except at explicit junctions (as the real His–Purkinje system is).
  const KIND = { NONE: 0, ATRIAL: 1, VENT: 2, AVN: 3, HIS: 4, BUNDLE: 5, PURK: 6 };
  const ATRIAL_ARR = new Set(['af', 'flutter', 'mat', 'ectopic']);   // atrial arrhythmias (no Ta-wave restitution: see _activate)

  // Conduction-system segments (used for blocks, rendering and picking)
  const SEG = {
    NONE: 0, SAN: 1, AVN: 2, HIS: 3, LBB: 4, LAF: 5, LPF: 6, LSF: 7, RBB: 8,
    PURK_LV: 9, PURK_RV: 10, BACHMANN: 11, CRISTA: 12
  };
  const SEG_NAME = Object.fromEntries(Object.entries(SEG).map(([k, v]) => [v, k]));

  // ---------------------------------------------------------------------------
  // Default physiological parameters (tunable; see validate tool)
  // ---------------------------------------------------------------------------
  const DEFAULTS = {
    // Conduction velocities, m/s (== mm/ms)
    cvVentLong: 0.48232,       // ventricular myocardium along fibres (published 0.50–0.65 m/s)
    cvVentTrans: 0.29846,     // across fibres in the sheet plane (sheet-normal; transmural when cvVentSheet is 0)
    cvVentSheet: 0.40157,      // transmural (sheet) speed (published 0.25–0.60 m/s); 0 = same as cvVentTrans
    cvAtrial: 0.80,        // working atrial myocardium (isotropic)
    cvBachmann: 1.60,      // Bachmann's bundle
    cvCrista: 1.20,        // crista terminalis
    bachmannReach: 0.25,   // Bachmann insertion: fraction of the way SVC→LAA
    csPos: 0.45,           // CS-ostium interatrial connection: fraction CFB→IVC
    cvHis: 1.50,
    cvBundle: 3.03,        // bundle branches and fascicles
    // Spec: conduction system ~3x faster than ventricular myocardium
    cvPurkinje: 2.2736,
    avnSegDelay: 17,       // ms per AV-node segment (5 segments ≈ 85 ms AH)
    avnSegments: 5,
    slowPathSegments: 4, slowPathSegDelay: 50, slowPathErpExtra: 20, slowPathCvK: 1,   // dual AV-node pathways (AVNRT)
    avnFirstDegreeMul: 2.6, // AV-nodal delay factor for 1st-degree block
    // Wenckebach AV node recovery curve: AH = AHmin + α·exp(−(R − Reff)/τ), R = time since last His activation
    wkAHmin: 110, wkAlpha: 260, wkTau: 180, wkReff: 520,
    // graded AV conduction disease (setBlock(site, 'severity', { s }), 0 normal … 1 complete; 2026-11-19): the degree of block
    // emerges from the severity and the atrial rate. AV node: the Wenckebach recovery curve with AH_min, its rise and the
    // effective recovery time growing with s (mild: long PR; then Wenckebach; then 2:1; s ≥ avnSevComplete: complete).
    // His–Purkinje: all-or-none, an effective recovery time growing with s (constant PR, sudden 2:1) and below it a
    // per-beat failure chance (intermittent drops: Mobitz II); s ≥ hisSevComplete: complete
    avnSevAH: [85, 240], avnSevAlpha: 320, avnSevTau: 180, avnSevReff: [200, 1100], avnSevComplete: 0.97,
    hisSevReff: [300, 1300], hisSevDrop: 0.35, hisSevComplete: 0.97,
    avnToneExp: 0.45,      // AV-nodal delay ∝ (72/rate)^exp (autonomic coupling)
    avnToneExpTachy: 0.9, avnToneTachyMax: 150,   // above 72/min, the fast pathway's conduction (not its refractoriness): PR ~145 → ~125 ms at 150/min, no shorter above
    rbbSeptalFrac: 0.174,   // distal fraction of septal RBB giving off RV septal Purkinje (right septal face ~10 ms after the left, Durrer)
    rbbSeptalDelay: 24.438,    // ms extra delay into the RV septal Purkinje

    lafPhi: 1.548, lafZ: 0.7, lpfPhi: -2.052, lpfZ: 0.25, lsfPhi: 0.3, lsfZ: 0.35,
    fascDelayMul: 2,       // conduction-time factor of a fascicle under a 'delay' block (incomplete fascicular block)
    fascApexZ: 0,          // >0: LAF and LPF continue from their terminals toward the apex (to this apicobasal UVC), giving off Purkinje branches in their own territories (0 = off)
    fascApexFrom: 1,       // where along the fascicle the extension branches off (1 = terminal, 0.3 = a third of the way)
    fascApexLafPhi: null, fascApexLpfPhi: null,   // rotational UVC of the extensions' ends (null = the fascicle's own)
    septalFascicle: true,   // left septal fascicle (Durrer's mid-septal root)
    lsfTie: 'LPF',          // the division whose block also blocks the septal fascicle (null: neither)
    ventEscapeFrac: 0.3,    // where along the LPF the ventricular escape focus sits (0 origin … 1 terminal); null: in the muscle under the idioventricular Purkinje node (a wide escape)
    lsfTieDelay: 5.8379,         // >0: that block slows the septal fascicle by this conduction-time factor instead of cutting it (3 until round 12)
    fascConnectFrac: 0.25,  // distal fraction of LAF/LPF giving off Purkinje branches (0.35 until claude/redesign-1 round 12)
    lbbSplitZ: 0.84, lbbSplitPhi: 0.0,  // where the LBB divides (apicobasal / rotational UVC)
    septalTerrHalf: 0.52,    // half-width (rad) of the mid-septal Purkinje territory
    lbbSeptalFrac: 0,           // distal fraction of the LBB trunk giving off septal Purkinje
    lpfApexZ: 0.26,            // apical cap (apicobasal UVC below this) belongs to the LPF territory
    lpfTerrLo: -2.053, lpfTerrHi: 0.686,  // LPF territory in rotational UVC (inferior/posterior wall)
    purkCrossApexZ: 0.144,      // cross-territory links below this apicobasal level are unslowed
    purkCrossSlow: 4.7389,       // conduction-time factor on Purkinje links between fascicle territories
    purkCrossFastPhi: [[0.7, 0.22], [-1.962, 0.05]],  // [[phi, halfWidth], …]: bands of rotational UVC where links between territories are not slowed
    ventSourceGain: 1.6,        // ventricular source strength relative to atrial (restores QRS:P ratio with anisotropy)
    precordialGain: 1.56,        // overall chest-lead gain
    sigmaRatio: 10.796,          // intracellular conductivity along:across fibres (1 = isotropic sources)
    brody: 0.62249,               // radial source enhancement by intracavitary blood (Brody effect)
    brodyFade: 0.36127,        // >0: the enhancement falls off as exp(−depth/brodyFade) from the cavity (depth = transmural UVC, 0 endo … 1 epi); 0 = uniform
    heartPitch: -15,          // degrees about the left–right axis (+ tips the anterior wall upward)
    heartYaw: 12,           // degrees about the vertical axis (+ = apex swung from anterior toward the left)
    heartRotation: 19,    // degrees about the AP axis (+ = more vertical heart); 17 → 19 in claude/redesign-1 round 14: LPFB's axis clear of +90°. src/torso_limb.json is solved for it
    apexX: 72, apexY: -34.83,  // apex position in the chest (mm from midline / from V4 level)
    chestGap: 15,          // closest heart–anterior chest wall distance (mm)
    apexPurkMul: 1.6779, apexPurkZ: 0.228,   // Purkinje links below apexPurkZ (apicobasal UVC) conduct apexPurkMul× faster (1 = off)
    apexPurkSameTerr: false,   // true: the apical speed-up only on links within one fascicle's territory (cross-territory links keep purkCrossSlow)
    apexPurkPhi: 0,        // >0: only where |rotational UVC| < apexPurkPhi (paraseptal), except the apical cap (zuvc < 0.25)
    purkLinkR: 3.389,        // Purkinje node link radius (× node spacing)
    purkZmaxLV: 0.94, purkZmaxRV: 0.93,   // basal limit of Purkinje networks (apicobasal UVC)
    pmjAntero: 1.9588,          // Purkinje -> muscle junction delay (ms)
    pmjRetro: 26.446,          // muscle -> Purkinje (retrograde) junction delay (ms)
    pmjRetroRV: 37.555,        // retrograde PMJ delay in the RV (thin wall, sparse junctions)
// heart failure: the wave of LBBB waits this long (ms) where it passes from the right side (the RV and the right half of
    // the septum, rotational UVC hfSeptalPhi) to the rest of the LV, above the apex (apicobasal UVC hfSeptalApexZ): the slow
    // septal crossing of CRT candidates (LV inner wall first reached at 32 ms, 26 without). One way, right to left.
    hfSeptalDelay: 15, hfSeptalPhi: [-1.2, 1.7], hfSeptalApexZ: 0.3,
    hfPmjRetroExtra: 40,   // heart failure (Sim.setHeartFailure): this much longer muscle -> LV Purkinje entry (20 + 40 = 60 ms)

    // Action potential durations (ms) at long diastolic interval
    apdVent: 295,          // modulated by transmural / apicobasal gradients below
    atrialFrontalRot: 45,   // degrees the atrial sources are turned back (frontal plane) against the ventricular rotation
    atrialSourceGain: 0.31, // atrial source strength (P-wave size; the atria sit high and close to the limb-lead fields)
    rvCvMul: 0.7383,           // RV myocardial conduction speed factor (RVH option)
    lvStrain: 0, rvStrain: 0, lvSourceGain: 1, rvSourceGain: 0.84569,   // 0–1, set with hypertrophy (reverses the transmural gradient)
    apdVentEndoExtra: 47.684,  // endocardium longer than epicardium (upright T waves); Round 67: 85 → 40 (repolarisation refit)
    apdVentApexExtra: -15.453, // apicobasal APD gradient (+: apex longer); Round 67: 20 → −15 (base longer than apex, as measured)
    apdRVoffset: 0,        // RV and LV action potentials of similar length (a longer RV APD gave a dip before the T wave)
    apdAtrial: 190, apdMinAtrial: 135, flutterApdMin: 185,
    taSyncApd: [150, 137], repWAtrialFast: 120,   // the Ta wave at fast rates: atrial APD range over which it grows compact (see _activate)
    apdPurk: 340,
    apdBundle: 360,        // His bundle, LBB and fascicles
    apdRBB: 400,           // right bundle branch: longest refractoriness
    apdAVN: 160,
    // APD restitution: APD = APDmax * (1 - a * exp(-DI/tau))
    restA: 0.70, restTau: 450,
    // CV restitution (slowing in partially recovered tissue)
    cvRestK: 0.6, cvRestTau: 30,
    avnCvRestK: 2.4, avnCvRestTau: 150,  // AV-node decremental conduction (2.4: AVNRT ~175 bpm, orthodromic AVRT > 200 bpm)
    avnErpExtra: 180,      // post-repolarisation refractoriness of AV node (ms)
    electrotonicK: 0.92463,    // APD shortening per ms of later activation (cardiac memory); Round 67: 1.4 → 1.0
    erpFrac: 0.92,         // ERP as fraction of APD (myocardium)

    // Transmembrane potential shape
    vRest: -85, vAmp: 105,
    plateauDecline: 0.05,  // fractional fall in plateau over the APD
    repWVent: 180, repWAtrial: 220, repWAVN: 220,   // width of phase-3 repolarisation window (ms)
    upW: 2.0,                        // width of phase-0 upstroke (ms)

    // Arrhythmia drivers (see Sim.startArrhythmia)
    afFociLA: 8, afFociRA: 3, afClMin: 110, afClMax: 230,
    // Atrial fibrosis (Sim.setAtrialFibrosis): the substrate of AF. Slower atrial conduction (×fibCv) and
    // refractoriness that varies from cell to cell (×(1 ± fibHet)), so AF wavefronts break into wavelets
    // instead of sweeping the atria as one; in sinus rhythm the P wave is broader.
    fibCv: 1, fibHet: 0.45,
    afAvnTopJitter: 150, afRrScale: 0.8, afRrGain: 0.15, afLongShort: 0.55, afDefaultRate: 110, afIrregularity: 0.45, afAvnToV: 110, afAvnRvrExp: 2.5, afRrAvg: 0.15, afSMin: 0.05, afJitterExp: 1.5,   // AF ventricular response: mean rate, ±fraction of RR
    afQtGap: -100, afQtJitter: 80, afJoinToQrs: 40,   // AF: the next conducted QRS no earlier than the last beat's T end (qtEnd) plus afQtGap and a random 0–afQtJitter (on the T's last tail at most, as in fast AF); the lower AV node to QRS onset (ms)
    flutterRingSlow: 1.1, flutterIsthmusSlow: 2.8, flutterGateTol: 0.03, flutterRadius: 25, flutterBachmannSlow: 40,
    // the atria's share of the flutter wave on the surface ECG (Round 73): the left atrium, driven from below, draws the
    // sawtooth (slowly down, sharply up in II, III, aVF; upright in V1); at equal strength the right atrium's wave filled its
    // notches (1 mm, no sawtooth). The ECG only: the EGMs and the 3D view keep the cells' own voltage
    sinusWarmN: 3, sinusWarmCl: 600,   // warm-up after a start from standstill (step)
    flutterRaGain: 0.2, flutterLaGain: 2.5,
    afBlockGain: [3, 1.5],   // the atria's weight on the ECG (right, left) in AF with a complete AV block or its pacemaker: without the irregular beats the fibrillating baseline is all that shows the AF, and at 1 it is 0.2 mm in V1
    ectopicDist: 25,        // ectopic atrial focus: distance (mm) from the AV node, low in the right atrium
    vtCl: 330,
    // scar-related VT (claude/pacemaker round 59): once an occlusion's infarct has healed (ischaemia time above scarVtH hours),
    // a ventricular extrastimulus on the T wave starts a reentrant VT that exits at the scar's border (a living cell next to
    // the scar, chosen at random: one infarct can give several VTs), at a cycle length of scarVtClMin–Max ms
    scarVtH: 48, scarVtClMin: 300, scarVtClMax: 400,
    // reentrant VT (ICD module, the author 2026-12-18: ATP must work on a real circuit). The circuit is abstract (its loop is
    // not drawn in the voxels): it exits at one ventricular cell every cycle length (CL). A wave from outside (a paced or a
    // conducted beat) that reaches that cell, timed from the circuit's last wave:
    //   from erpO × CL on: it enters the excitable gap and resets the circuit (entrainment: the next exit one CL later);
    //   in the window just before (erpO − win to erpO): a paced wave ends the VT with the episode's chance pEnd (it collides
    //     with the circuit's wave and blocks in the slow zone); otherwise it resets it, or with a fast train speeds it up
    //     (chance vtcAccBase + vtcAccSlope × how far the train's interval is under vtcAccFrac × CL; × vtcAccMul; below
    //     vtcVfCl, VF). A conducted (not paced) wave only resets it;
    //   earlier: the entrance is still refractory, nothing happens.
    // Each episode draws its own erpO (vtcErpOMin–Max, lower for fast VTs: vtcFastShift at 240/min), win and pEnd, so the
    // same therapy works on one VT and fails on another; a case can set them (opts.erpO, win, pEnd). Targets (ICD trials):
    // one burst sequence ends about 3 in 4 slow VTs and 2 in 3 fast ones, a ramp fewer, acceleration a few per cent
    vtcErpOMin: 0.82, vtcErpOMax: 0.96, vtcFastShift: 0.02, vtcWinMin: 0.08, vtcWinMax: 0.16, vtcPEndMin: 0.2, vtcPEndMax: 0.5,
    vtcAccBase: 0.004, vtcAccSlope: 1.0, vtcAccFrac: 0.72, vtcAccMul: 0.8, vtcVfCl: 230,
    vtcJitter: 0.02,   // (the window moves beat to beat by ±2% of the cycle)
    // shocks with an energy (ICD): success follows a logistic curve on energy − the patient's defibrillation threshold (J,
    // drawn once per patient between dftMin and dftMax unless set: sim.dftJ), width shockWidth J; VT is cardioverted at a
    // third of it. First shocks that work: 35 J 91%, 40 J 95%, 20 J 57% (trials: 83–93% at the maximum)
    dftMin: 10, dftMax: 26, shockWidth: 7,
    tdpCl: 230, tdpSteps: 16,   // torsades: cycle length (ms, ±8%) and beats per full turn of the axis
    // torsades in runs (opts.runs: the simulator, the Device clinic): each run lasts tdpRunMin–Max ms and stops by itself;
    // after tdpPauseMin–Max ms of the patient's own rhythm it comes back, until a shock or another rhythm. A run turns into
    // VF instead of stopping with the chance tdpVfP
    tdpRunMin: 3000, tdpRunMax: 12000, tdpPauseMin: 2500, tdpPauseMax: 6000, tdpVfP: 0.03,
    vfFoci: 12, vfClMin: 140, vfClMax: 240,
    // VF as scattered wavelets (the author, 2026-11-28: VF looked like torsades): 6 random spots of ventricular muscle every
    // 10–30 ms, only recovered patches responding, and a patchwork of refractoriness (vfApdHet: each cell's APD 0–20% longer,
    // see _activate) that keeps the wavelets from settling into one rotor. On the app's heart (layered walls): 327–363/min,
    // 19–23 mm in II, never organised over 20 s (four runs), the same computing as the 12 fixed foci it replaces (vfScatter 0)
    vfScatter: 1, vfScatterMin: 10, vfScatterMax: 30, vfScatterN: 6, vfApdHet: 0.2, vfApdMin: 120, vfEcgGain: 0.35,
    adenosineDelay: 1000, adenosineBlock: 3000, shockRefractory: 160,

    // Accessory pathway (see Sim.setAccessoryPathway)
    apDelay: 6, apErp: 280,

    // Atrial enlargement (see Sim.setAtrialEnlargement)
    // RA enlargement: the larger right atrium's extra source strength ((raeGain − 1)× its action potential) is seen
    // through lead weights with zero mean over the RA, as a closed region is by the body: the activation wavefront
    // shows (tall P), a fully depolarised RA adds nothing. Raising the RA plateau with plain weights left a standing
    // dipole through the P wave and PR segment (a late hump in lead I, read as P mitrale, and a deep dip after P in II)
    raeGain: 2.2, raeSlow: 0.85,
    laeGain: 2.0, laeSlow: 0.85, laeAvnMul: 1.35, laeBachmannSlow: 1, laeInteratrialSlow: 1, laeInteratrialMm: 10, laeInteratrialEdgeSlow: 28,

    // Ischaemia (see Sim._ischemicState)
    ischBorderMm: 5.02,       // border-zone width over which severity rises to the core value
    ischKatpH: 0.15,       // hours for K-ATP APD shortening to develop (hyperacute T)
    ischInjuryOnset: 0.15, // hours before the injury current starts (the first minutes show hyperacute T only)
    ischInjuryH: 0.6,      // hours for the injury current (resting depolarisation) to develop
    ischApdShort: 0.35, ischApdLate: 0.82685, ischLateH: 3,   // (ischApdLate 0.9 → 0.8 in round 12: the old inferior infarct's T in III was 0.3 mm past the textbook limit)
    // the first minutes of an LAD occlusion (Round 78: the hyperacute T of a proximal LAD was under 10 mm in every chest lead):
    // × short on the K-ATP shortening and × drop on the plateau's fall (taller T, no more ST), and in the free wall more
    // shortening outside than inside (× endo at the endocardium to × epi at the epicardium; more K-ATP current there). Not
    // that gradient in the septum (rotational UVC within septPhi), whose far side is the RV's. Full until hours[0], gone
    // hours[1] later: the STEMI at 1 h is unchanged. Other arteries keep theirs (inferior T already tall). short 1.43 → 1.3,
    // drop 0.4 → 0 and endo 0.1 → 0 with the heart of rounds 13–14, whose ST is higher (15 min read as a STEMI: V3 is ≥ 1.5 mm)
    ischEarlyLAD: { short: 1.3, drop: 0, endo: 0, epi: 1.1, septPhi: [-1.2, 1.4], hours: [0.4, 0.4] },
    ischPlateauDrop: 0.25, ischKatpFloor: 0.7,    // minutes (with the K-ATP shortening): extra fall of the plateau over the APD in the ischaemic zone (a broad T rising from the ST)
    subendoQRS: 0.3,       // (Round 68: 1 → 0.3, left-main narrowing had swung the QRS axis by 60–80°) share of the occlusion's QRS effects (amplitude drop, slowing) in subendocardial ischaemia
    ischSubendoGain: 1.6, subendoInj: 0.6, subendoRVGain: 0.5, subendoSpanPhi: 1.6, subendoSpanZ: 0.5,  // demand ischaemia: the inner wall is the most severely injured
    ischStResolve: 0.6,    // subendocardial: fraction of the injury current gone by 8 h
    // narrowing (Sim.addStenosis): severity of the partial-flow ischaemia in the territory's inner wall, per
    // artery family (the injury of a territory saturates: these give 1.5–2 mm of horizontal ST depression at
    // J+80 in two contiguous leads at 1 h for the proximal artery; a mid-LAD territory reaches ~1 mm at most)
    stenosisSev: { LAD: 0.65, LCx: 0.8, RCA: 0.45, LM: 0.5 },   // (Round 68: LCx 0.55 → 0.8, RCA 0.17 → 0.45 with subendoQRS 0.3)
    // electrolytes and hypothermia (Sim.setElectrolyte): factors on the healthy values
    elecHyperKRepW: 0.5, elecHyperKApd: 0.85, elecHyperKGrad: 0.3, elecHyperKSync: 0, elecHyperKCv: 2.6, elecHyperKCvAtrial: 1.8, elecHyperKPAmp: 0.4,
    elecHypoKRepW: 1.2, elecHypoKSag: 0.05, elecHypoKMid: 0, elecHypoKLayer: 0.5, elecHypoKLayerW: 0.25, elecHypoKTail: 0.13, elecHypoKTailMs: 230, elecHypoKTailW: 130,
    elecHypoCaApd: 1.45, elecHyperCaApd: 0.75,
    elecLongQTApd: 1.6, elecLongQTRepW: 1.2,   // long QT (Sim.setElectrolyte('longQT'), the course only: drugs, inherited): every ventricular cell's APD longer and its repolarisation wider (a long, broad T), unlike low calcium's long ST
    // drug effect (Sim.setElectrolyte('digoxin')): a shorter, sagging plateau (short QT, scooped ST)
    elecDigApd: 0.8, elecDigSag: -0.40, elecDigRepW: 0.9, elecDigPhi0: -2.85, elecDigFloor: 0.23, elecDigRV: 0.3,
    // early repolarisation pattern (Sim.setEarlyRepol; claude/redesign-1 round 8): in the outer layer of the LV's front and
    // side walls and apex (erPhi, erApexZ, erZ), erInf of that in the lower wall and erRV in the RV's outer layer, a notch
    // after the upstroke (erNotch, recovering over erMs) and a slightly lower plateau (erAmpDrop). Measured at 72/min: the
    // J point up 2.5 mm V3, 2.4 V4, 1.3 V2, 1.1 V5, 0.9 I, 0.8 II, aVR −0.9, III and V6 flat; from there the ST falls away
    // (V4: 2.4 → 0.9 mm by J+80) into a tall T (5.2 mm), the PR segment unchanged (−0.19 mm vs TP), V6 ST/T 0.09.
    // Pericarditis beside it: the ST stays up (V4 3.5 → 3.6), PR depression −0.90 mm, V6 ST/T 0.47; the Osborn wave of
    // hypothermia is a hump that is gone by J+40 (V4 1.7 → −0.7).
    erNotch: 0.12, erMs: 220, erMinMs: 20, erAmpDrop: 0.06, erRV: 0.4, erPhi: [[0.6, 2.3]], erInfPhi: [[-2.5, -1.5]], erInf: 0.35, erApexZ: 0.4, erZ: 0.85,
    // fluid around the heart (Sim.setEffusion): the leads are attenuated, and the heart swings, so the size alternates beat to beat
    effusionGain: 0.36, effusionAlt: 0.12,
    elecHypothermiaApd: 1.3, elecHypothermiaCv: 1.25, elecOsbornNotch: 0.25, elecOsbornMinMs: 25, elecOsbornMs: 90,   // (Osborn: the outer wall's notch depth, the ms to its deepest point, and to the dome)
    wellensA: 0.65, wellensB: 1.2, wellensEndo: 0.1, wellensAt: 0.22,   // Wellens (Sim.setWellens): APD prolongation of type A / B, inner-wall share, LAD node (fraction along it)
    stenosisGlobal: 0.3,   // narrowing: share of its severity in the rest of the LV inner wall
    stenosisBaseGain: 1, stenosisBaseZ: 0.6,   // narrowing: severity in the basal inner wall (apicobasal UVC above stenosisBaseZ)
    // occlusion: the injury current (resting depolarisation, the ST shift) per artery family. The inferior wall faces
    // the inferior limb leads squarely in this torso: at full strength an RCA STEMI gave 12–15 mm in III. The scale
    // keeps III at most ~5–6 mm, aVF ~4–5, II ~3–4 at 1 h (and less R loss in the injured wall). It applies to LV
    // muscle only (the RV keeps its V1 elevation). Necrosis, Q waves and the time course are unchanged.
    occlusionInj: { LAD: 1.1538, LCx: 1.5194, RCA: 0.68989, LM: 1 },
    occlusionInjRV: 0.55172,
    // an isolated acute marginal (RV branch) occlusion (Round 76): the RV within spareLadMm of the LAD is spared (the LAD's own RV
    // branches feed it: its injury put the ST elevation in V3–V4), and the rest has inj × the injury current: V1–V2 (never
    // more: from 2.3 the sinus beats stop at 130/min; 1 in an acutely strained RV, which stops at 1.8)
    occlusionAM: { spareLadMm: 40, inj: 1.8 },
    ischHypComp: 1,        // hypertrophy: the injury current divided by (source gain)^ischHypComp (1: as in a normal heart)
    // BANDAGE, not a fix (with cavityWindowT): the late T inversion (APD prolongation in and around the infarct, from ~6 h)
    // per artery family; see cavityWindowT and docs/DEVELOPMENT.md Round 47
    occlusionLate: { LAD: 0.9405, LCx: 1.0859, RCA: 0.037488, LM: 1 },   // (Round 50: RCA 0.1, the inferior wall faces the limb leads squarely: III −17 to −23 mm)   // (× occlusionInj in RV muscle: ~0.6)
    // non-specific ST-T changes (Sim.setNonspecificSTT): the transmural repolarisation gradient that makes the
    // T wave upright is reduced in patches that follow no artery (a smooth pattern from the Sim's seed), by up
    // to nssttGrad of it, and the plateau sags a little (nssttSag): flat or slightly inverted T waves and
    // minimal ST sagging in some lead groups, as with electrolytes, drugs, rate or autonomic tone
    nssttGrad: 1.5, nssttSag: 0.06, nssttPatch: 0.4,   // (Round 68: nssttGrad 1 → 1.5, the T is less transmural since Round 67) (testers: T waves must look flat, ±0.5 mm, in the leads called flat)
    ischTRecover: 0.35,    // fraction of the late T-wave inversion that recovers by ~1 month (it often persists)
    ischDvRest: 22,        // mV resting depolarisation at full injury (and in dead cells)
    ischAmpDrop: 0.6572, ischCvSlow: 0.10291,
    cavityWindowT: 1,      // the cavity window's share during the ST-T (full during the QRS); was 0.25 (a bandage, Round 47) until V3 took half its ST-T from the solved torso (Round 67)
    cavityWindow: 0.71875,    // >0: a chest electrode over a transmural scar sees the LV cavity potential through it (Wilson): V += k·Ω·(φ_cavity − V), Ω = scar share of the electrode's view of the LV epicardium
    scarWindow: 0.77227,       // old scar as an electrical window: its would-be activation counted inverted (0 = silent scar)
    scarRefractory: 200,   // ms between phantom activations of a scar cell
    ladProxFreeWallPhi: 2.0,
    apexTipZ: 0.06,           // apical tip (apicobasal UVC below this) is LAD; the apical inferior wall above it is PDA  // proximal-LAD nodes lateral of this (rotational UVC) supply no free wall
    ladRvMm: 0,            // RV muscle within this distance (mm) of the LAD is supplied by it (RV branches)
    lmRoute: [[6, 11, -10], [17, 11, -8]],   // left main: from the aortic root ~1 cm leftward to the LAD/LCx split (offsets from the aortic-valve centre, mm; null = the old 7 mm trunk)
    d1Path: null, d2Path: null,   // diagonal waypoints [[rotational UVC, apicobasal UVC], ...] (null = built-in)
    septalPerf: [0.14, 0.3, 0.45, 0.6],      // explicit septal perforators: fractions along the LAD (e.g. [0.14, 0.3, 0.45, 0.6]); null = level rule below
    septalSpread: 0.15,
    siteBranches: ['S1', 'D1'],   // occludable side branches that are not drawn or offered in the simulator (Training, share links): the
                                  // first septal perforator (S1: the septum of the first s1Bands perforator bands) and the first diagonal
    extraBranches: ['S1', 'D1'],   // side branches drawn and offered in the simulator besides the main vessels (D2, PLV: possible, weaker patterns)    // septal perforators supply up to this far (apicobasal fraction) above their LAD origin
    ischDeadS: 0.38,       // severity above which a cell dies once the necrosis front reaches it
    occlusionDeadS: null, occlusionBorderMm: { LAD: 15.59 }, occlusionScarWindow: { RCA: 0.39004, LCx: 0.94821 },   // occlusionScarWindow: per family, the scar window instead of scarWindow
    occlusionMarginMm: { RCA: 1.116 },   // per family: the rim of the territory (mm from its edge) that survives (scar only; the acute injury is unchanged)  // per artery family, e.g. { RCA: 0.6 }: a higher threshold leaves more of the territory alive (smaller infarct)
    ischFrontMax: 1.0653,    // how far through the LV wall necrosis reaches (<1 leaves a surviving epicardial rim)
    pericardDepth: 0.7, pericardDv: 14, pericardAmpDrop: 0.35, pericardSag: -0.55, pericardNotch: 0, pericardNotchMin: 10, pericardNotchMs: 80, pericardApd: 0, pericardRepW: 1.4, pericardKeepEnd: 1, pericardAtrialDv: 20, pericardAtrialDecline: 0.5,   // pericarditis: outer 30% of the LV wall, RV and atrial epicardium
    brugadaMm: 32, brugadaDomeLoss: 0.8, brugadaApdLong: 0.5,                       // Brugada: RVOT epicardium within 32 mm of the pulmonary valve
    ischBlockInj: 0.7,     // injury level above which living ischaemic muscle (after 2 h) no longer conducts
    ischHaloMm: 9.2795, ischHaloLate: 0.34176,   // zone of ischaemia around the infarct: width (mm) and late APD prolongation (T inversion)
    ischNecrosisH: 5.6,    // hours for necrosis to advance from endocardium to epicardium
    ischUncouple: 0.7,     // fraction of necrotic/living coupling lost early on (all of it once the scar forms)
    ischSanSlow: 0.25, ischAvnSlow: 1.2, ischAvnErp: 0.6,

    // Automaticity (cycle lengths, ms)
    sinusRate: 72,
    leadRingMm: 10, leadApexGapMm: 8, leadRaGapMm: 15, leadRaOffMm: [8, 16, 23], leadRaLowGapMm: 10, leadSeptumZ: 0.55, leadSeptumPvMm: [28, 36], paceSpikeMs: 4, paceSpikeBiMm: 3, paceSpikeUniMm: 15, paceRefV: 2.0, paceCan: [70, 110, 75], egmGain: 0.0327, egmTipMm: 1.0,   // (pacemaker
    // module: the ring 10 mm behind the tip; the spike's width (ms), its size in the largest lead (mm) at paceRefV volts, bipolar
    // and unipolar; the can's torso position)
    junctionalRate: 48,
    escapeSuppression: 1.5,   // (partial-block escapes, simulator: the first escape interval after conducted beats, × the escape cycle)
    ventEscapeRate: 32,
    idioventricularRate: 34,
    // recurring sinus pauses (SAN 'pauses', the SA node slider): each pause 2–3 s, the next 2–4 s after it ends, so a 10 s
    // strip always shows at least one whole pause (the author: a little random, at least once per 10 s)
    sinusPauseMin: 2000, sinusPauseMax: 3000, sinusPauseGapMin: 2000, sinusPauseGapMax: 4000,

    // ECG
    ecgGain: 0.0091333,      // converts Σ W·Vm into mV (calibrated once on sinus rhythm; rescaled for the rebuild-1 heart and torso-field limb leads)
    precordialDipoleW: 0.32099,
    atrialLimbGain: 2.55473,      // atrial sources in the solved-torso limb leads: keeps the P-wave calibration made with the cylinder field (P in II 0.23 mV)
    limbTorso2: true,          // limb leads I, II from the solved torso (src/torso_limb.json: shoulder/axilla and hip contact patches) instead of the cylinder field
    fullTorso: false,          // with chestTorso: every lead from the solved torso's electrode potentials (limb LA−RA, LL−RA; chest V − WCT), no heart-vector blend
    chestTorsoT: 1, chestTorsoT0: 40, chestTorsoTRamp: 80, chestTorsoTGain: 1.6861, chestTorsoTCav: 0, chestTorsoTLead: [0, 0, 0.5, 0.75, 1, 1],   // ST-T of the chest leads from the solved torso (see the chest leads in Sim)
    chestTorso: false,          // electrodes' local field from the solved torso (src/torso_v2.json) instead of point sources     // share of the precordial signal from the heart-vector projection
    precordialDipoleGain: 2.2073,  // precordial lead-vector length relative to the limb leads
    leadDistExp: 1.0015,           // lead-vector length ∝ (mean distance / distance)^exp
    dowerChest: 0.60054,            // chest dipole directions blended this far toward Dower's measured lead vectors (Frank torso)
    chestLeadY: 0,              // all chest electrodes this much higher (mm; negative = lower)
    v12Y: 19.294,                   // V1/V2 this much (mm) higher above V4-V6 (4th ICS at the sternal edge; ribs slope down laterally)
    ecgHighpass: 0.05,          // Hz, diagnostic-ECG high-pass (baseline restoration)
    ecgLowpass: 40,             // Hz, ECG machine low-pass (0 = off; diagnostic carts use up to 150)
    torsoUniform: 0,            // share of the heart-averaged torso lead vector in place of the per-cell field
    limbRotation: 0,            // extra frontal rotation of the heart as seen by the limb leads (degrees, + = more vertical)
    torsoIIGain: 1,           // lead II length of the torso (Burger) triangle relative to its computed value
    atrialTorsoII: 0.92,        // torso lead II for atrial sources (keeps the P-wave calibration made at torsoBlend 0.6)
    torsoBlend: 1,            // limb leads: share of the bounded-torso lead field (rest: Einthoven projection)
    dipoleGain: 3.0,            // heart-vector scale for the limb leads (mV per unit dipole)
  };

  // Smooth LV free-wall thickening map (0..1) over rotational (phi) and
  // apicobasal (z) coordinates: zero at the septal junctions, ramping to full
  // over the free wall, tapering to the base and to the (normally thin) apex.
  // Shared by the voxel tissue and the displayed surface so they agree.
  // The added layers reach the valve rings (the base is as thick as the mid wall and, as in
  // the mapping literature, activated last); LV_BASE_TAPER (Node test override) restores the old taper.
  const ENV = typeof process !== 'undefined' && process.env ? process.env : {};
  function lvThickenWeight(phi, z) {
    if (!(z >= 0)) return 0;
    const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    const base = ENV.LV_BASE_TAPER ? sm((0.9 - z) / 0.25) : sm((0.99 - z) / 0.06);
    return sm((Math.abs(phi) - 0.5) / 0.9) * base * sm((z - 0.04) / 0.2);
  }
  // apical cap growth map (all round the apex, fading out by mid-apical level)
  function lvApexWeight(phi, z) {
    if (!(z >= 0)) return 0;
    const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    return sm((0.35 - z) / 0.15);
  }

  // rear (inferior + inferolateral) LV wall growth map: rotational UVC below −0.8 (tapering in
  // over 0.4 rad), stopping short of the lateral midline at ±π, same apex/base tapers
  function lvRearWeight(phi, z) {
    const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    return lvThickenWeight(phi, z) * sm((-0.8 - phi) / 0.4) * sm((phi + 3.05) / 0.3);
  }

  // RV free wall growth map: full over the body of the wall, tapering at the
  // base (valve rings, outflow) and the apex
  function rvThickenWeight(phi, z, zMax = 0.92) {
    if (!(z >= 0)) return 0;
    const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    return sm((zMax - z) / 0.2) * sm((z - 0.05) / 0.2);
  }

  // ---------------------------------------------------------------------------
  // Anatomy: decode the embedded voxel grid
  // ---------------------------------------------------------------------------
  class Anatomy {
    // opts.lvWallLayers: grow (+) or strip (−) whole voxel layers on the outer
    // (epicardial) surface of the LV free wall, leaving septum and base alone.
    constructor(json, opts = {}) {
      this.json = json;
      this.h = json.h;
      const [nx, ny, nz] = this.dims = json.dims;
      this.origin = json.origin;
      const n0 = json.count;
      const idx = decode(json.index, Uint32Array), lab = decode(json.label, Uint8Array);
      const q = (k) => { const a = decode(json[k], Int8Array), o = new Float32Array(n0); for (let i = 0; i < n0; i++) o[i] = a[i] / 127; return o; };
      const rho = q('rho'), zz = q('z'), ph = q('phi'), vs = decode(json.vside, Int8Array), fb = decode(json.fiber, Int8Array);
      const V = [];   // editable voxel list
      for (let c = 0; c < n0; c++) V.push({ g: idx[c], l: lab[c], rho: rho[c], z: zz[c], phi: ph[c] * Math.PI, vs: vs[c], f: [fb[3 * c] / 127, fb[3 * c + 1] / 127, fb[3 * c + 2] / 127] });
      // The averaged CT heart's LV free wall (~10 mm) is thickened by 2 voxel
      // layers (~12 mm, upper normal); with the fading Brody effect this keeps
      // the normal, LAFB and LPFB axes together (rebuild-1 round 1 notes).
      const layers = opts.lvWallLayers !== undefined ? opts.lvWallLayers : 2;
      this.lvWallLayers = layers;
      if (layers) this._editLVWall(V, layers);
      // opts.lvRearLayers: extra layers on the inferior and inferolateral ("posterior") wall only,
      // which is normally a little thicker than the anterior wall and apex
      this.lvRearLayers = opts.lvRearLayers !== undefined ? opts.lvRearLayers : (typeof process !== 'undefined' && process.env && process.env.LV_REAR ? +process.env.LV_REAR : 0);   // (LV_REAR: Node test override)
      if (this.lvRearLayers) this._editLVWall(V, this.lvRearLayers, LAB.LV, lvRearWeight);
      // opts.lvApexLayers: extra layers on the apical cap (LV_APEX: Node test override)
      this.lvApexLayers = opts.lvApexLayers !== undefined ? opts.lvApexLayers : (ENV.LV_APEX ? +ENV.LV_APEX : 0);
      if (this.lvApexLayers) this._editLVWall(V, this.lvApexLayers, LAB.LV, lvApexWeight);
      // ventricular hypertrophy (opts.rvWallLayers: RV free wall, outward)
      this.rvWallLayers = opts.rvWallLayers || 0;
      if (this.rvWallLayers) {
        const zm = opts.rvThickZmax ?? 0.92, pc = opts.rvThickPhiC, pw = opts.rvThickPhiW || 0.6;   // optional bias of the thickening around the RV (rotational UVC, rad)
        const wf = pc == null ? (ph, z) => rvThickenWeight(ph, z, zm) : (ph, z) => { const d = Math.atan2(Math.sin(ph - pc), Math.cos(ph - pc)); return rvThickenWeight(ph, z, zm) * Math.exp(-(d / pw) * (d / pw)); };
        this._editLVWall(V, this.rvWallLayers, LAB.RV, wf);
      }
      // atrial wall thickening (opts.raWallLayers / laWallLayers, outward)
      this.raWallLayers = opts.raWallLayers !== undefined ? opts.raWallLayers : 1;   // one extra layer by default (RA force ≈ LA force, see LAE)
      this.laWallLayers = opts.laWallLayers || 0;
      if (this.raWallLayers) this._editLVWall(V, this.raWallLayers, LAB.RA, () => 1);
      if (this.laWallLayers) this._editLVWall(V, this.laWallLayers, LAB.LA, () => 1);
      this._materialize(V);
      this.landmarks = json.landmarks;
      this._classifySurfaces();
    }

    _materialize(V) {
      const [nx, ny, nz] = this.dims, h = this.h, n = this.n = V.length;
      this.label = new Uint8Array(n); this.rho = new Float32Array(n); this.zuvc = new Float32Array(n); this.phi = new Float32Array(n);
      this.vside = new Int8Array(n); this.fiber = new Float32Array(3 * n);
      this.ii = new Int16Array(n); this.jj = new Int16Array(n); this.kk = new Int16Array(n);
      this.pos = new Float32Array(3 * n);
      this.grid = new Int32Array(nx * ny * nz).fill(-1);
      V.forEach((v, c) => {
        const g = v.g, k = g % nz, j = ((g / nz) | 0) % ny, i = (g / (ny * nz)) | 0;
        this.label[c] = v.l; this.rho[c] = v.rho; this.zuvc[c] = v.z; this.phi[c] = v.phi; this.vside[c] = v.vs;
        this.fiber[3 * c] = v.f[0]; this.fiber[3 * c + 1] = v.f[1]; this.fiber[3 * c + 2] = v.f[2];
        this.ii[c] = i; this.jj[c] = j; this.kk[c] = k; this.grid[g] = c;
        this.pos[3 * c] = this.origin[0] + (i + 0.5) * h;
        this.pos[3 * c + 1] = this.origin[1] + (j + 0.5) * h;
        this.pos[3 * c + 2] = this.origin[2] + (k + 0.5) * h;
      });
    }

    _editLVWall(V, layers, label = LAB.LV, weight = lvThickenWeight) {
      const [nx, ny, nz] = this.dims, N = nx * ny * nz;
      const nb = (g) => { const k = g % nz, j = ((g / nz) | 0) % ny, i = (g / (ny * nz)) | 0, out = [];
        if (i > 0) out.push(g - ny * nz); if (i < nx - 1) out.push(g + ny * nz);
        if (j > 0) out.push(g - nz); if (j < ny - 1) out.push(g + nz);
        if (k > 0) out.push(g - 1); if (k < nz - 1) out.push(g + 1); return out; };
      const outside = () => {           // flood-fill empty space from the grid corner
        const occ = new Int32Array(N).fill(-1); V.forEach((v, c) => { occ[v.g] = c; });
        const out = new Uint8Array(N), st = [0]; out[0] = 1;
        while (st.length) { const g = st.pop(); for (const w of nb(g)) if (!out[w] && occ[w] < 0) { out[w] = 1; st.push(w); } }
        return { occ, out };
      };
      const nL = Math.abs(layers);
      // a voxel joins growth layer L when the smooth thickness map asks for at least L of nL layers
      const free = (v, L) => v.l === label && weight(v.phi, v.z) >= (L + 0.5) / nL;
      for (let L = 0; L < Math.abs(layers); L++) {
        const { occ, out } = outside();
        if (layers > 0) {
          const add = new Map();
          for (const v of V) {
            if (!free(v, L)) continue;
            for (const w of nb(v.g)) if (out[w] && !add.has(w)) {
              // keep clear of other structures (atria, great vessels, the other ventricle)
              if (nb(w).some((x) => occ[x] >= 0 && V[occ[x]].l !== label)) continue;
              add.set(w, { g: w, l: label, rho: 1, z: v.z, phi: v.phi, vs: v.vs, f: v.f.slice() });
            }
          }
          for (const v of add.values()) V.push(v);
        } else {
          const keep = V.filter((v) => !(free(v, L) && nb(v.g).some((w) => out[w])));
          V.length = 0; for (const v of keep) V.push(v);
        }
      }
    }

    at(i, j, k) {
      const [nx, ny, nz] = this.dims;
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return -2; // outside grid
      return this.grid[(i * ny + j) * nz + k];
    }
    p(c) { return [this.pos[3 * c], this.pos[3 * c + 1], this.pos[3 * c + 2]]; }

    // Flood-fill empty space from the grid boundary to separate "outside"
    // from the enclosed chamber cavities (valve planes and vein caps seal them),
    // then tag every myocardial voxel that faces a cavity (endocardium) and
    // which chamber that cavity belongs to.
    _classifySurfaces() {
      const [nx, ny, nz] = this.dims, N = nx * ny * nz, g = this.grid;
      const comp = new Int32Array(N).fill(-1); // -1 tissue/unvisited, 0 outside, >0 cavity id
      const stack = new Int32Array(N);
      const fill = (start, id) => {
        let sp = 0; stack[sp++] = start; comp[start] = id; let count = 1;
        while (sp) {
          const v = stack[--sp], k = v % nz, j = ((v / nz) | 0) % ny, i = (v / (ny * nz)) | 0;
          const nb = [[i + 1, j, k], [i - 1, j, k], [i, j + 1, k], [i, j - 1, k], [i, j, k + 1], [i, j, k - 1]];
          for (const [a, b, c] of nb) {
            if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
            const w = (a * ny + b) * nz + c;
            if (comp[w] !== -1 || g[w] >= 0) continue;
            comp[w] = id; stack[sp++] = w; count++;
          }
        }
        return count;
      };
      fill(0, 0);
      let id = 1; const sizes = [];
      for (let v = 0; v < N; v++) if (comp[v] === -1 && g[v] < 0) { sizes[id] = fill(v, id); id++; }
      // Name each cavity by the majority myocardial label lining it
      const votes = [];
      const n = this.n;
      const faceNb = (c) => {
        const i = this.ii[c], j = this.jj[c], k = this.kk[c];
        return [[i + 1, j, k], [i - 1, j, k], [i, j + 1, k], [i, j - 1, k], [i, j, k + 1], [i, j, k - 1]];
      };
      for (let c = 0; c < n; c++) {
        const L = this.label[c]; if (L > 4) continue;
        for (const [a, b, cc] of faceNb(c)) {
          if (a < 0 || b < 0 || cc < 0 || a >= nx || b >= ny || cc >= nz) continue;
          const w = (a * ny + b) * nz + cc, cid = comp[w];
          if (cid > 0) { votes[cid] = votes[cid] || [0, 0, 0, 0, 0]; votes[cid][L]++; }
        }
      }
      const cavLabel = [];
      for (let cid = 1; cid < id; cid++) {
        const v = votes[cid] || [0, 0, 0, 0, 0];
        let best = 0; for (let L = 1; L <= 4; L++) if (v[L] > v[best]) best = L;
        cavLabel[cid] = sizes[cid] > 200 ? best : 0;   // ignore tiny pockets
      }
      this.cavityLabel = cavLabel; this.cavityComp = comp;
      // endoFace[c]: bitmask of chamber cavities this voxel faces (1<<label)
      this.endo = new Uint8Array(n); this.epi = new Uint8Array(n);
      for (let c = 0; c < n; c++) {
        if (this.label[c] > 4) continue;
        for (const [a, b, cc] of faceNb(c)) {
          if (a < 0 || b < 0 || cc < 0 || a >= nx || b >= ny || cc >= nz) { this.epi[c] = 1; continue; }
          const w = (a * ny + b) * nz + cc, cid = comp[w];
          if (cid === 0) this.epi[c] = 1;
          else if (cid > 0 && cavLabel[cid]) this.endo[c] |= 1 << cavLabel[cid];
        }
      }
      this.cavitySizes = sizes;
      this._transmural();
    }

    // Transmural depth tm ∈ [0,1] for ventricular voxels: geodesic distance to
    // the nearest endocardium (either ventricular cavity) relative to distance
    // to the true epicardium. Unlike the dataset's LV-based coordinate, the
    // septum is endocardial on both faces.
    _transmural() {
      const n = this.n, isV = (c) => this.label[c] === LAB.LV || this.label[c] === LAB.RV;
      const vmask = (1 << LAB.LV) | (1 << LAB.RV);
      const dist = (seed) => {
        const d = new Float32Array(n).fill(Infinity), heap = new Heap();
        for (let c = 0; c < n; c++) if (isV(c) && seed(c)) { d[c] = 0; heap.push(0, c); }
        while (heap.size) {
          const c = heap.pop(), i = this.ii[c], j = this.jj[c], k = this.kk[c];
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) {
            const w = this.at(i + a, j + b, k + e); if (w < 0 || !isV(w)) continue;
            const nd = d[c] + this.h * Math.sqrt(a * a + b * b + e * e);
            if (nd < d[w]) { d[w] = nd; heap.push(nd, w); }
          }
        }
        return d;
      };
      const dEndo = dist((c) => this.endo[c] & vmask), dEpi = dist((c) => this.epi[c]);
      this.tm = new Float32Array(n).fill(-1);
      for (let c = 0; c < n; c++) if (isV(c)) {
        const a = dEndo[c], b = dEpi[c];
        this.tm[c] = isFinite(a) && isFinite(b) ? (a + b > 0 ? a / (a + b) : 0.5) : 0;   // 0.5 where a voxel is both endo- and epicardial
      }
    }

    nearest(pt, filter) {
      let best = -1, bd = Infinity;
      for (let c = 0; c < this.n; c++) {
        if (filter && !filter(c)) continue;
        const dx = this.pos[3 * c] - pt[0], dy = this.pos[3 * c + 1] - pt[1], dz = this.pos[3 * c + 2] - pt[2];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    }

    // Geodesic path between voxels through voxels passing `mask` (26-connected)
    path(from, to, mask) {
      const n = this.n, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
      const heap = new Heap(); dist[from] = 0; heap.push(0, from);
      const h = this.h;
      while (heap.size) {
        const c = heap.pop(); if (c === to) break;
        const i = this.ii[c], j = this.jj[c], k = this.kk[c], dc = dist[c];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) {
          if (!a && !b && !e) continue;
          const w = this.at(i + a, j + b, k + e); if (w < 0 || !mask(w)) continue;
          const nd = dc + h * Math.sqrt(a * a + b * b + e * e);
          if (nd < dist[w]) { dist[w] = nd; prev[w] = c; heap.push(nd, w); }
        }
      }
      if (prev[to] < 0 && from !== to) return null;
      const out = []; for (let c = to; c >= 0; c = prev[c]) out.push(c);
      return out.reverse();
    }
  }

  // ---------------------------------------------------------------------------
  // Model: tissue graph + conduction system + lead fields
  // ---------------------------------------------------------------------------
  class Model {
    constructor(anatomy, params) {
      this.A = anatomy;
      this.P = Object.assign({}, DEFAULTS, params || {});
      this._buildCells();
      this._buildConductionSystem();
      this._buildCoronaries();
      this._buildGraph();
      this._placeInTorso();
      this._buildLeadWeights();
    }

    // ---- cells: one per myocardial voxel, plus overlay conduction nodes added later
    _buildCells() {
      const A = this.A, n = A.n;
      this.nVox = n;
      const cap = n + 4000;
      this.kind = new Uint8Array(cap);
      this.seg = new Uint8Array(cap);
      this.x = new Float32Array(cap); this.y = new Float32Array(cap); this.z = new Float32Array(cap);
      this.cvScale = new Float32Array(cap).fill(1);   // local speed multiplier for tracts
      for (let c = 0; c < n; c++) {
        const L = A.label[c];
        this.kind[c] = (L === LAB.LV || L === LAB.RV) ? KIND.VENT : (L === LAB.LA || L === LAB.RA) ? KIND.ATRIAL : KIND.NONE;
        this.x[c] = A.pos[3 * c]; this.y[c] = A.pos[3 * c + 1]; this.z[c] = A.pos[3 * c + 2];
      }
      this.nCells = n;
      this.extraEdges = [];   // [a, b, delayMs] directed edges for overlay nodes
    }

    addNode(kind, seg, p) {
      const id = this.nCells++;
      this.kind[id] = kind; this.seg[id] = seg;
      this.x[id] = p[0]; this.y[id] = p[1]; this.z[id] = p[2];
      return id;
    }
    edge(a, b, t, both = true) { this.extraEdges.push(a, b, t); if (both) this.extraEdges.push(b, a, t); }
    pt(c) { return [this.x[c], this.y[c], this.z[c]]; }

    // Turn a voxel path into a chain of overlay nodes ~every `step` mm
    chain(kind, seg, pts, cv, step = 2.0, startNode = -1) {
      const nodes = [];
      let prev = startNode, prevP = startNode >= 0 ? this.pt(startNode) : null, acc = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (prevP) { acc += len(sub(p, prevP)); }
        if (i === 0 && startNode >= 0) { prevP = p; continue; }
        if (i > 0 && acc < step && i < pts.length - 1) { prevP = p; continue; }
        const id = this.addNode(kind, seg, p);
        if (prev >= 0) this.edge(prev, id, len(sub(p, this.pt(prev))) / cv);
        nodes.push(id); prev = id; prevP = p; acc = 0;
      }
      return nodes;
    }

    _buildConductionSystem() {
      const A = this.A, P = this.P, Lm = A.landmarks, h = A.h;
      const isRA = (c) => A.label[c] === LAB.RA, isLA = (c) => A.label[c] === LAB.LA;
      const isAtr = (c) => isRA(c) || isLA(c);
      const endoLV = (c) => (A.endo[c] & (1 << LAB.LV)) && A.label[c] === LAB.LV;
      const endoRV = (c) => (A.endo[c] & (1 << LAB.RV)) && (A.label[c] === LAB.RV || A.label[c] === LAB.LV);
      const lm = (k) => Lm[k].c;
      const P2 = (c) => A.p(c);
      this.landmarkCells = {};

      // ---- Sinus node: anterolateral SVC–RA junction (top of crista terminalis)
      const svc = lm('SVC'), ivc = lm('IVC');
      const sanTarget = add(svc, [-4, -9, 7]);
      this.sanCell = A.nearest(sanTarget, isRA);
      this.seg[this.sanCell] = SEG.SAN;

      // ---- Crista terminalis: lateral RA ridge from SVC to IVC (fast tract)
      const ivcCell = A.nearest(add(ivc, [-2, 6, 6]), isRA);
      const crista = A.path(this.sanCell, ivcCell, isRA) || [];
      this._markTract(crista, SEG.CRISTA, P.cvCrista / P.cvAtrial, 1);

      // ---- Bachmann's bundle: anterior interatrial band, RA (near SVC) to LA roof/LAA
      const bbStart = A.nearest(add(svc, [6, -6, 10]), isRA);
      // inserts into the anterosuperior LA just across the interatrial groove
      const bbEnd = A.nearest(lerp(svc, lm('LAA'), P.bachmannReach), isLA);
      const bach = A.path(bbStart, bbEnd, isAtr) || [];
      this._markTract(bach, SEG.BACHMANN, P.cvBachmann / P.cvAtrial, 1);
      this.bachmann = bach;

      // ---- Triangle of Koch / central fibrous body.
      // Point on the tricuspid annulus closest to the mitral valve = AV junction.
      const tv = Lm.TV, mv = Lm.MV;
      let n = norm(tv.n);
      if (dot(n, sub(lm('SVC'), tv.c)) < 0) n = mul(n, -1);        // n points into RA
      const R = 2 * tv.r / 1.41;                                     // annulus radius
      let u = sub(mv.c, tv.c); u = norm(sub(u, mul(n, dot(u, n))));
      const cfb = add(tv.c, mul(u, R * 0.85));                       // central fibrous body
      this.cfb = cfb; this.avAxis = n;
      // CS ostium region (posterior-inferior septal RA) used for an interatrial connection
      const csPt = lerp(cfb, ivc, P.csPos);
      this.csCell = A.nearest(csPt, isRA);
      this.interatrialSites = [bach, [this.csCell]];

      // ---- AV node: compact node on the RA septum just atrial to the CFB.
      const avnCell = A.nearest(add(cfb, mul(n, 5)), isRA);
      const avnP = P2(avnCell);
      // His bifurcation: crest of the muscular septum on the ventricular side
      const hisEndCell = A.nearest(add(cfb, mul(n, -9)), (c) => A.label[c] === LAB.LV);
      const hisEndP = P2(hisEndCell);
      this.landmarkCells.avn = avnCell; this.landmarkCells.his = hisEndCell;

      // AV node: chain of slow, decremental segments.
      const nAvn = P.avnSegments;
      const avn = [];
      for (let s = 0; s < nAvn; s++) {
        const id = this.addNode(KIND.AVN, SEG.AVN, lerp(avnP, lerp(avnP, hisEndP, 0.35), s / (nAvn - 1)));
        if (s) this.edge(avn[s - 1], id, P.avnSegDelay);
        avn.push(id);
      }
      // atrial inputs: RA voxels around the compact node (transitional cells)
      for (let c = 0; c < A.n; c++) {
        if (!isRA(c)) continue;
        if (len(sub(P2(c), avnP)) < 6) this.edge(c, avn[0], 3);
      }
      this.avn = avn;

      // Slow AV-nodal pathway (dual AV-node physiology): from the CS-ostium
      // side of the triangle of Koch, slow but quickly recovering, joining
      // the compact node. Present in every heart model but blocked unless
      // Sim.setDualAVN(true): it is the substrate of typical AVNRT.
      const csP = P2(this.csCell), joinP = this.pt(avn[nAvn - 2]);
      const slow = [];
      for (let s = 0; s < P.slowPathSegments; s++) {
        const id = this.addNode(KIND.AVN, SEG.AVN, lerp(csP, joinP, (s + 0.5) / P.slowPathSegments));
        if (s) this.edge(slow[s - 1], id, P.slowPathSegDelay, false);
        slow.push(id);
      }
      // antegrade only (typical slow–fast AVNRT; retrograde slow conduction, the
      // substrate of atypical fast–slow AVNRT, is not modelled)
      this.edge(slow[slow.length - 1], avn[nAvn - 2], P.slowPathSegDelay, false);
      for (let c = 0; c < A.n; c++) if (isRA(c) && len(sub(P2(c), csP)) < 6) this.edge(c, slow[0], 3, false);
      this.avnSlow = slow;

      // His bundle (penetrating + branching portion), insulated
      const hisPts = [];
      const hisStart = this.pt(avn[nAvn - 1]);
      for (let s = 1; s <= 6; s++) hisPts.push(lerp(hisStart, hisEndP, s / 6));
      const his = this.chain(KIND.HIS, SEG.HIS, hisPts, P.cvHis, 2.0, avn[nAvn - 1]);
      // the first His edge leaves the AV node: give it the normal His delay (chain() did)
      this.his = his;
      const hisEnd = his[his.length - 1];

      // ---- Left bundle branch down the LV septal endocardium, then fascicles
      const lbbStart = A.nearest(hisEndP, endoLV);
      const lbbSplit = this._uvcNearest(endoLV, P.lbbSplitPhi, P.lbbSplitZ);   // LBB length set by where it divides
      const lbbPath = A.path(lbbStart, lbbSplit, endoLV).map(P2);
      const lbb = this.chain(KIND.BUNDLE, SEG.LBB, lbbPath, P.cvBundle, 2.0, hisEnd);
      const lbbEnd = lbb[lbb.length - 1];

      const fasc = (seg, phi, zz) => {
        const tgt = this._uvcNearest(endoLV, phi, zz);
        const path = A.path(A.nearest(this.pt(lbbEnd), endoLV), tgt, endoLV).map(P2);
        return this.chain(KIND.BUNDLE, seg, path, P.cvBundle, 2.0, lbbEnd);
      };
      // Two-fascicle left bundle: terminals at Durrer's anterior and posterior
      // paraseptal early-activation sites; their Purkinje branches reach the
      // left septal surface, giving the normal left-to-right septal
      // depolarisation. A separate septal fascicle can be switched on.
      this.laf = fasc(SEG.LAF, P.lafPhi, P.lafZ);
      this.lpf = fasc(SEG.LPF, P.lpfPhi, P.lpfZ);
      this.lsf = P.septalFascicle ? fasc(SEG.LSF, P.lsfPhi, P.lsfZ) : [];
      this.lbb = lbb;

      // ---- Right bundle branch: RV side of septum, then moderator band to
      //      the anterior papillary muscle of the RV free wall
      const septRV = (c) => endoRV(c) && A.label[c] === LAB.LV;
      const rbbStart = A.nearest(hisEndP, septRV);
      const rbbMid = this._nearestWhere(septRV, (c) => Math.abs(A.zuvc[c] - 0.55) + 0.004 * len(sub(P2(c), hisEndP)));
      const rbbPath = A.path(rbbStart, rbbMid, (c) => endoRV(c)).map(P2);
      const rbbSept = this.chain(KIND.BUNDLE, SEG.RBB, rbbPath, P.cvBundle, 2.0, hisEnd);
      const rvFree = (c) => endoRV(c) && A.label[c] === LAB.RV;
      const rbbMidP = P2(rbbMid);
      const mbPhi = P.mbPhi == null ? null : P.mbPhi * Math.PI / 180;   // optional insertion angle (rotational UVC, deg)
      const mbEnd = mbPhi == null ? this._nearestWhere(rvFree, (c) => Math.abs(A.zuvc[c] - 0.40) * 60 - len(sub(P2(c), rbbMidP)) * 0.5 - P2(c)[2] * 0.3)
        : this._nearestWhere(rvFree, (c) => Math.abs(A.zuvc[c] - (P.mbZ ?? 0.40)) * 60 + Math.abs(Math.atan2(Math.sin(A.phi[c] - mbPhi), Math.cos(A.phi[c] - mbPhi))) * 40 + A.tm[c] * 5);
      const mbPts = []; const mbEndP = P2(mbEnd);
      const mbLen = len(sub(mbEndP, rbbMidP)); const nmb = Math.max(2, Math.round(mbLen / 2));
      for (let s = 1; s <= nmb; s++) mbPts.push(lerp(rbbMidP, mbEndP, s / nmb));
      const mb = this.chain(KIND.BUNDLE, SEG.RBB, mbPts, P.cvBundle, 2.0, rbbSept[rbbSept.length - 1]);
      this.rbb = rbbSept.concat(mb);
      this.rbbBand = mb;   // (the moderator band's nodes: the page draws them on an anatomical path, see bandDisplay in src/app.js)

      // ---- Purkinje networks: sparse nodes over the endocardium (not basal)
      // each LV Purkinje node belongs to the territory of the nearer fascicle
      // LPF supplies the inferior/posterior wall (rotational UVC between
      // lpfTerrLo and lpfTerrHi); LAF the anterior and lateral walls; an
      // optional septal fascicle takes the mid-septum.
      // The mid-septal surface is its own territory, fed by the LBB's septal
      // branches (or the septal fascicle when enabled).
      const territory = (c) => {
        const ph = A.phi[c];
        if (Math.abs(ph) < P.septalTerrHalf && A.zuvc[c] > 0.25) return 2;
        if (A.zuvc[c] >= 0 && A.zuvc[c] < P.lpfApexZ) return 1;          // the broad LPF fans to the apex
        return ph > P.lpfTerrLo && ph < P.lpfTerrHi ? 1 : 0;
      };
      this.purkLV = this._purkinjeNet(endoLV, P.purkZmaxLV, SEG.PURK_LV, territory);
      this.purkRV = this._purkinjeNet((c) => endoRV(c), P.purkZmaxRV, SEG.PURK_RV);

      // Fascicle terminals fan into the Purkinje network
      const inTerr = (k) => (b) => this.purkTerritory.get(b) === k;
      const connect = (nodes, net, frac, radius, extra = 0, ok = null) => {
        const from = Math.floor(nodes.length * (1 - frac));
        for (let s = from; s < nodes.length; s++) {
          const a = nodes[s], pa = this.pt(a);
          for (const b of net) {
            if (ok && !ok(b)) continue;
            const d = len(sub(pa, this.pt(b)));
            if (d < radius) this.edge(a, b, d / P.cvPurkinje + 0.5 + extra);
          }
        }
      };
      if (P.lbbSeptalFrac > 0) connect(lbb, this.purkLV, P.lbbSeptalFrac, 8, 0, inTerr(2));   // LBB fans over the left septal surface
      connect(this.laf, this.purkLV, P.fascConnectFrac, 6, 0, inTerr(0));
      connect(this.lpf, this.purkLV, P.fascConnectFrac, 6, 0, inTerr(1));
      if (this.lsf.length) connect(this.lsf, this.purkLV, 0.50, 6, 0, inTerr(2));
      connect(mb, this.purkRV, 0.30, 7);
      // apical septal RV Purkinje (thin RBB branches: activate the RV septal
      // surface shortly after the LV septum, giving the normal septal q/r)
      if (P.rbbSeptalFrac > 0) connect(rbbSept, this.purkRV, P.rbbSeptalFrac, 6, P.rbbSeptalDelay);

      // ---- Escape pacemakers (overdrive-suppressed by faster rhythms)
      this.junctionalCell = his[1];                         // proximal His (junctional)
      this.ventEscapeCell = this.lpf[Math.min(this.lpf.length - 1, Math.floor(this.lpf.length * P.ventEscapeFrac))];  // fascicular/ventricular (ventEscapeFrac along the LPF)
      // idioventricular: an LV Purkinje node in the inferior wall, mid-level
      this.idioCell = this.purkLV.reduce((best, id) => {
        const c = A.nearest([this.x[id], this.y[id], this.z[id]]), sc = Math.abs(A.zuvc[c] - 0.5) + Math.abs(A.phi[c] + 1.5);
        return !best || sc < best.sc ? { id, sc } : best;
      }, null).id;
      if (P.ventEscapeFrac === null) this.ventEscapeCell = A.nearest([this.x[this.idioCell], this.y[this.idioCell], this.z[this.idioCell]]);   // (the muscle under it: a myocardial exit)

      // fascicle extensions toward the apex: both divisions fan out to the apical
      // endocardium; the extension carries its fascicle's segment (blocked with it)
      if (P.fascApexZ > 0) {
        const ext = (nodes, seg, phi, terr) => {
          const tgt = this._uvcNearest((c) => endoLV(c) && territory(c) === terr, phi, P.fascApexZ);
          const start = nodes[Math.min(nodes.length - 1, Math.max(0, Math.round((nodes.length - 1) * P.fascApexFrom)))];
          const path = A.path(A.nearest(this.pt(start), endoLV), tgt, endoLV).map(P2);
          const ch = this.chain(KIND.BUNDLE, seg, path, P.cvBundle, 2.0, start);
          connect(ch, this.purkLV, 1, 6, 0, inTerr(terr));
          return nodes.concat(ch);
        };
        // (the apical cap below lpfApexZ is LPF territory, so the LAF extension stops at its edge)
        this.laf = ext(this.laf, SEG.LAF, P.fascApexLafPhi !== null ? P.fascApexLafPhi : P.lafPhi, 0);
        this.lpf = ext(this.lpf, SEG.LPF, P.fascApexLpfPhi !== null ? P.fascApexLpfPhi : P.lpfPhi, 1);
      }
      // conduction-system node lists for rendering/picking
      this.csSegments = {
        AVN: avn, HIS: his, LBB: lbb, LAF: this.laf, LPF: this.lpf, LSF: this.lsf, RBB: this.rbb,
      };
      // the septal fibres are treated as part of the posterior division: a block of
      // the LPF takes them too (so RBB + LAF + LPF stays a complete block)
      if (this.lsf.length && P.lsfTie) this.lsfTie = P.lsfTie;   // (null: the septal fascicle is not blocked with either division)
    }

    // ---- Coronary arteries (right-dominant) and perfusion territories ----
    // Branches are routed over the ventricular epicardium between anatomical
    // targets: the LAD and PDA in the interventricular grooves, the LCx round
    // the mitral annulus (left AV groove), the RCA round the tricuspid annulus
    // (right AV groove) to the crux. Every ventricular voxel is assigned the
    // node that supplies it (septum: anterior 2/3 LAD, inferior 1/3 PDA; apex:
    // LAD; RV: RCA/acute marginal; free wall: nearest surface branch).
    _buildCoronaries() {
      const A = this.A, P = this.P, lm = A.landmarks;
      const epiV = (c) => A.epi[c] && (A.label[c] === LAB.LV || A.label[c] === LAB.RV);
      const lvEpi = (phi, zz) => this._nearestWhere((c) => A.label[c] === LAB.LV && A.epi[c] && A.zuvc[c] >= 0, (c) => {
        let dp = Math.abs(A.phi[c] - phi); if (dp > Math.PI) dp = 2 * Math.PI - dp;
        return dp * 25 + Math.abs(A.zuvc[c] - zz) * 80;
      });
      const nodes = [], branches = {};
      const addBranch = (name, parentNode, targets) => {
        const ids = []; let prevVox = parentNode >= 0 ? A.nearest([nodes[parentNode].x, nodes[parentNode].y, nodes[parentNode].z], epiV) : targets[0];
        let parent = parentNode, acc = 99;
        for (let k = parentNode >= 0 ? 0 : 1; k < targets.length; k++) {
          const path = A.path(prevVox, targets[k], epiV) || [prevVox, targets[k]];
          for (const c of path) {
            const p = A.p(c);
            if (parent >= 0) { const q = nodes[parent]; acc = Math.hypot(p[0] - q.x, p[1] - q.y, p[2] - q.z); }
            if (acc < 3 && c !== targets[k]) continue;                 // ~3 mm node spacing
            nodes.push({ x: p[0], y: p[1], z: p[2], parent, branch: name, vox: c });
            parent = nodes.length - 1; ids.push(parent);
          }
          prevVox = targets[k];
        }
        branches[name] = ids; return ids;
      };
      const along = (ids, f) => ids[Math.min(ids.length - 1, Math.floor(f * (ids.length - 1)))];
      const ao = lm.AoV.c;
      // left main: from the left-posterior aortic sinus to the LAD/LCx split
      // (lmRoute: [start, split] offsets from the aortic-valve centre, mm; null = the
      // original short trunk, from the ventricle to a split against the aortic root)
      const lmStart = A.nearest(add(ao, P.lmRoute ? P.lmRoute[0] : [12, -4, -6]), epiV), split = P.lmRoute ? A.nearest(add(ao, P.lmRoute[1]), epiV) : lvEpi(1.55, 0.95);
      const LM = addBranch('LM', -1, [lmStart, split]);
      // LAD down the anterior interventricular groove: waypoints on the LV
      // epicardium where it meets the RV anteriorly (the rotational coordinate is
      // distorted near the base, so a fixed angle there lands far round the
      // free wall and the LAD would run with the circumflex in the AV groove)
      const antGroove = (zz) => {
        const near = (c) => { const i = A.ii[c], j = A.jj[c], k = A.kk[c];
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) { const w = A.at(i + a, j + b, k + e); if (w >= 0 && A.label[w] === LAB.RV) return true; }
          return false; };
        return this._nearestWhere((c) => A.label[c] === LAB.LV && A.epi[c] && A.zuvc[c] >= 0 && A.phi[c] > 0.6 && near(c), (c) => Math.abs(A.zuvc[c] - zz) * 80 + Math.abs(A.phi[c] - 1.7) * 5);
      };
      const LAD = addBranch('LAD', LM[LM.length - 1], [antGroove(0.8), antGroove(0.65), antGroove(0.5), antGroove(0.35), antGroove(0.2), lvEpi(1.0, 0.06)]);   // ends at the apex: the inferior wall is PDA territory (right-dominant hearts)
      // diagonals: the anterior–anterolateral junction (the anterolateral free wall is mainly marginal territory)
      // (P.d1Path / P.d2Path: optional [[phi, zuvc], ...] waypoints replacing these)
      const wp = (pts) => pts.map(([ph, z]) => lvEpi(ph, z));
      addBranch('D1', along(LAD, 0.18), wp(P.d1Path || [[1.8, 0.62], [1.9, 0.4]]));
      addBranch('D2', along(LAD, 0.42), wp(P.d2Path || [[1.75, 0.35], [1.85, 0.15]]));
      const LCX = addBranch('LCx', LM[LM.length - 1], [lvEpi(2.2, 0.93), lvEpi(2.8, 0.9), lvEpi(-2.9, 0.88), lvEpi(-2.3, 0.88)]);
      addBranch('OM1', along(LCX, 0.25), [lvEpi(2.3, 0.8), lvEpi(2.35, 0.55), lvEpi(2.4, 0.3)]);   // first obtuse marginal: down the anterolateral–lateral wall
      addBranch('OM2', along(LCX, 0.85), [lvEpi(-2.6, 0.5), lvEpi(-2.5, 0.25)]);
      // RCA round the tricuspid annulus: right-anterior sinus -> acute margin -> crux
      const tv = lm.TV; let tn = norm(tv.n); if (dot(tn, sub(lm.SVC.c, tv.c)) < 0) tn = mul(tn, -1);
      const toAo = sub(ao, tv.c), u0 = norm(sub(toAo, mul(tn, dot(toAo, tn))));
      const w0 = norm([tn[1] * u0[2] - tn[2] * u0[1], tn[2] * u0[0] - tn[0] * u0[2], tn[0] * u0[1] - tn[1] * u0[0]]);
      const Rr = 2 * tv.r / 1.41 + 9;
      const ring = (ang, sgn) => add(tv.c, add(mul(u0, Math.cos(ang) * Rr), mul(w0, sgn * Math.sin(ang) * Rr)));
      const sgn = ring(Math.PI / 2, 1)[0] < ring(Math.PI / 2, -1)[0] ? 1 : -1;   // sweep through the rightmost (acute) margin first
      const rcaStart = A.nearest(add(ao, [-10, -4, 8]), epiV);
      const ringPts = [0.35, 0.9, 1.5, 2.1, 2.6].map((a) => A.nearest(ring(a * 1.0, sgn), (c) => epiV(c)));
      const crux = lvEpi(-0.45, 0.92);
      const RCA = addBranch('RCA', -1, [rcaStart].concat(ringPts, [crux]));
      const acuteIdx = RCA.reduce((b, id) => (nodes[id].x < nodes[b].x ? id : b), RCA[0]);
      addBranch('AM', acuteIdx, [A.nearest(add([nodes[acuteIdx].x, nodes[acuteIdx].y, nodes[acuteIdx].z], [8, -45, 10]), (c) => A.label[c] === LAB.RV && A.epi[c])]);
      const PDA = addBranch('PDA', RCA[RCA.length - 1], [lvEpi(-0.7, 0.7), lvEpi(-0.75, 0.45), lvEpi(-0.7, 0.2), lvEpi(-0.5, 0.08)]);   // down the inferior groove almost to the apex
      addBranch('PLV', RCA[RCA.length - 1], [lvEpi(-1.5, 0.8), lvEpi(-1.9, 0.65)]);
      // (test option) the first septal perforator as a vessel of its own: one node in the mid septum below its LAD origin,
      // appended after every other node so share-link node numbers do not move
      const X = P.extraBranches || [], SB = P.siteBranches || [];
      if ((X.includes('S1') || SB.includes('S1')) && P.septalPerf && P.septalPerf.length) {
        const o = branches.LAD[Math.min(branches.LAD.length - 1, Math.round(Math.min(...P.septalPerf) * (branches.LAD.length - 1)))];
        // (drawn along its course: from the LAD into the septum, then down the mid septum through the bands it feeds, to the
        // level of the next perforator after them; the first node carries the septal territory)
        const fr = P.septalPerf.slice().sort((a, b) => a - b), nb = P.s1Bands || 3, ladAt = (f) => nodes[branches.LAD[Math.min(branches.LAD.length - 1, Math.round(f * (branches.LAD.length - 1)))]];
        const z0 = A.zuvc[nodes[o].vox], zEnd = fr[nb] !== undefined ? ladAt(fr[nb]).zz !== undefined ? ladAt(fr[nb]).zz : A.zuvc[ladAt(fr[nb]).vox] : 0.3;
        const sept = (zz) => this._nearestWhere((q) => A.label[q] === LAB.LV && !A.epi[q] && !A.endo[q] && A.zuvc[q] >= 0, (q) => Math.abs(A.phi[q] - 0.9) * 20 + Math.abs(A.zuvc[q] - zz) * 80);
        const way = [sept(z0 - 0.05)].concat([1, 2, 3].map((k) => sept(z0 - 0.05 - (z0 - 0.05 - zEnd) * k / 3))).map((c) => A.p(c));
        const o0 = [nodes[o].x, nodes[o].y, nodes[o].z], pts = [[0.5, o0, way[0]], [1, o0, way[0]]].map(([f, a, b]) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]).concat(way.slice(1));
        const ids = []; let par = o;
        for (const q of pts) {
          const v = A.nearest(q, (w) => A.label[w] === LAB.LV);
          nodes.push({ x: q[0], y: q[1], z: q[2], parent: par, branch: 'S1', vox: v }); par = nodes.length - 1; ids.push(par);
        }
        branches.S1 = ids;
      }
      const s1Bands = P.s1Bands || 3;   // (how many septal perforator bands, from the base, the septal site takes)
      // node UVC (for LV territory assignment)
      for (const n of nodes) { const c = n.vox; n.phi = A.phi[c]; n.zz = A.zuvc[c]; n.lv = A.label[c] === LAB.LV; }
      // ---- territories
      // (the proximal LAD, curving from the left main round the pulmonary trunk to
      // the anterior groove, gives no free-wall branches on that stretch)
      const lvSurface = ['LAD', 'D1', 'D2', 'LCx', 'OM1', 'OM2', 'PDA', 'PLV'].flatMap((b) => branches[b])
        .filter((id) => !(nodes[id].branch === 'LAD' && Math.abs(nodes[id].phi) > P.ladProxFreeWallPhi && nodes[id].zz > 0.5));
      const rvNodes = branches.RCA.concat(branches.AM);
      const uvcDist = (c, id) => { let dp = Math.abs(A.phi[c] - nodes[id].phi); if (dp > Math.PI) dp = 2 * Math.PI - dp; return dp * 25 + Math.abs(A.zuvc[c] - nodes[id].zz) * 80; };
      const nearestOf = (list, c, metric) => { let b = -1, bd = Infinity; for (const id of list) { const d = metric(c, id); if (d < bd) { bd = d; b = id; } } return b; };
      const zOnly = (c, id) => Math.abs(A.zuvc[c] - nodes[id].zz);
      const euc = (c, id) => { const n = nodes[id]; return (A.pos[3 * c] - n.x) ** 2 + (A.pos[3 * c + 1] - n.y) ** 2 + (A.pos[3 * c + 2] - n.z) ** 2; };
      // Septal perforators run from the LAD into the septum and fan out a
      // little: the septum at apicobasal level z is supplied from the LAD at
      // level z − septalSpread (a perforator reaches ~1.3 cm above its origin
      // and everything below it). The drawn LAD and the septum stay consistent:
      // the further up the LAD an occlusion, the more septum (and septal Q waves).
      // septalPerf: explicit septal perforators at these fractions along the LAD (S1 beside
      // D1, S2… further down). A perforator runs into the septum at right angles and
      // supplies the septal band from its origin down to the next one; the basal septum
      // above S1 is S1's too. Without it, the septum at level z is supplied from the
      // LAD at level z − septalSpread.
      const perf = P.septalPerf && P.septalPerf.length ? P.septalPerf.map((f) => branches.LAD[Math.min(branches.LAD.length - 1, Math.round(f * (branches.LAD.length - 1)))]).sort((a, b) => nodes[b].zz - nodes[a].zz) : null;
      const perfFor = (zz) => { let b = perf[0]; for (const id of perf) if (nodes[id].zz >= zz) b = id; return b; };
      const voxNode = new Int32Array(A.n).fill(-1);
      for (let c = 0; c < A.n; c++) {
        const L = A.label[c]; if (L !== LAB.LV && L !== LAB.RV) continue;
        const ph = A.phi[c], zz = A.zuvc[c];
        if (L === LAB.RV) {
          // the anterior RV beside the interventricular groove is fed by the LAD's right-ventricular branches
          const lad = nearestOf(branches.LAD, c, euc);
          voxNode[c] = P.ladRvMm > 0 && euc(c, lad) < P.ladRvMm * P.ladRvMm && nodes[lad].zz > 0.15 ? lad : nearestOf(rvNodes, c, euc);
        }
        // apical cap: the LAD (to the tip), except its inferior face, which the PDA
        // reaches in right-dominant hearts (AHA segment 15 = RCA, 17 = LAD)
        else if (zz >= 0 && zz < 0.2) voxNode[c] = zz > P.apexTipZ && ph < -0.6 && ph > -2.4 ? nearestOf(branches.PDA, c, euc) : nearestOf(branches.LAD, c, euc);
        else if (ph > 0.1 && ph < 1.7) voxNode[c] = perf ? perfFor(zz) : nearestOf(branches.LAD, c, (x, id) => Math.abs(nodes[id].zz - (zz - P.septalSpread)));   // septum (LAD perforators)
        else if (ph > -0.7 && ph <= 0.1) voxNode[c] = nearestOf(branches.PDA, c, zOnly);                                   // inferior septum (PDA)
        else voxNode[c] = nearestOf(lvSurface, c, uvcDist);
      }
      // nodal arteries (right-dominant): SA-node artery from the proximal RCA, AV-node artery from the crux
      // Offered vessels: the LM trunk, LAD, LCx, RCA, PDA and the marginal branches
      // (obtuse marginals OM1/OM2 of the LCx, acute marginal AM of the RCA). The other
      // side branches' territories go to the point where each branch leaves its
      // parent, so an occlusion proximal to that point still takes them.
      const MAIN = ['LM', 'LAD', 'LCx', 'RCA', 'PDA', 'OM1', 'OM2', 'AM'].concat(X), OWN = MAIN.concat(SB);   // (site branches keep their own territory)
      const mainOf = (id) => { while (id >= 0 && !OWN.includes(nodes[id].branch)) id = nodes[id].parent; return id; };
      for (let c = 0; c < A.n; c++) if (voxNode[c] >= 0) voxNode[c] = mainOf(voxNode[c]);
      const allBranches = Object.assign({}, branches);                  // (every branch, offered or not: maps old share-link node numbers)
      const sites = {}; for (const b of SB) if (branches[b] && !MAIN.includes(b)) sites[b] = branches[b];   // (occludable, not drawn)
      for (const b of Object.keys(branches)) if (!MAIN.includes(b)) delete branches[b];
      // the septal site's territory: the septum (not the free wall) of the first s1Bands perforator bands. Not a subtree:
      // an LAD occlusion keeps taking these bands exactly as before; occluding S1 takes them alone
      if (allBranches.S1 && perf) { const take = new Set(perf.slice(0, s1Bands)); nodes[allBranches.S1[0]].covers = (c) => A.label[c] === LAB.LV && A.phi[c] > 0.1 && A.phi[c] < 1.7 && A.zuvc[c] >= 0.2 && take.has(voxNode[c]); }
      this.coronary = { nodes, branches, allBranches, sites, voxNode, sanNode: RCA[Math.min(2, RCA.length - 1)], avnNode: RCA[RCA.length - 1] };
    }

    // Flutter circuit geometry: every right-atrial voxel's angle around the
    // tricuspid annulus axis, measured from the cavotricuspid isthmus (the
    // IVC side) and increasing toward the septum (counterclockwise seen from
    // the apex); the isthmus cells; the start cells of the circuit.
    flutterGeometry() {
      if (this._flutter) return this._flutter;
      const A = this.A, lm = A.landmarks, tv = lm.TV, c0 = tv.c, n = tv.n;
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const inPlane = (v) => { const d = dot(v, n); const w = [v[0] - d * n[0], v[1] - d * n[1], v[2] - d * n[2]]; const l = Math.hypot(...w); return w.map((x) => x / l); };
      const e1 = inPlane(sub(lm.IVC.c, c0));                     // θ = 0 at the isthmus
      const sep = inPlane(sub(lm.MV.c, c0));
      let e2 = cross(n, e1); if (dot(e2, sep) < 0) e2 = e2.map((x) => -x);   // θ grows toward the septum
      const ang = new Float32Array(this.nVox).fill(NaN), radius = new Float32Array(this.nVox), isthmus = new Uint8Array(this.nVox), start = [];
      for (let c = 0; c < this.nVox; c++) {
        if (A.label[c] !== LAB.RA || this.kind[c] !== KIND.ATRIAL) continue;
        const d = sub(A.p(c), c0);
        let th = Math.atan2(dot(d, e2), dot(d, e1)); if (th < 0) th += 2 * Math.PI;
        ang[c] = th;
        const rr = Math.hypot(...sub(d, n.map((x) => x * dot(d, n)))); radius[c] = rr;
        if ((th < 0.5 || th > 2 * Math.PI - 0.3) && rr < tv.r + 14) isthmus[c] = 1;
        if (th > 0.05 && th < 0.2 && rr < tv.r + 10) start.push(c);
      }
      // LA cells away from the coronary-sinus ostium (entered over Bachmann's
      // bundle and the roof rather than from below)
      const upperLA = new Uint8Array(this.nVox), cs = A.p(this.csCell);
      for (let c = 0; c < this.nVox; c++) {
        if (A.label[c] !== LAB.LA || this.kind[c] !== KIND.ATRIAL) continue;
        if ((A.pos[3 * c] - cs[0]) ** 2 + (A.pos[3 * c + 1] - cs[1]) ** 2 + (A.pos[3 * c + 2] - cs[2]) ** 2 > 22 * 22) upperLA[c] = 1;
      }
      return (this._flutter = { ang, radius, isthmus, start, upperLA });
    }

    // Accessory pathway endpoints: the ventricular voxel on the AV ring in the
    // named direction from the valve centre (torso frame), and the nearest
    // voxel of the atrium across the ring.
    // ---- Pacing lead sites (pacemaker module, phase 1) ----------------------
    // Tip and ring cells of the transvenous leads: RA appendage (the high front of the right atrium), RV apex (the
    // most apical RV endocardial cell 12 mm or more from the LV), RV septum (the anterior mid-to-high septum). The ring sits
    // ringMm back along the lead: toward the tricuspid valve for the RV leads, toward the SVC for the RA lead; the nearest cell
    // of the same chamber stands in for it (the ring itself lies in the blood).
    leadSites() {
      if (this._leadSites) return this._leadSites;
      const A = this.A, P = this.P, T = (c) => this.toTorso(A.p(c));
      const near = (c, lab, rmm) => { const r = Math.ceil(rmm / A.h); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let e = -r; e <= r; e++) { if (a * a + b * b + e * e > r * r) continue; const w = A.at(A.ii[c] + a, A.jj[c] + b, A.kk[c] + e); if (w >= 0 && A.label[w] === lab) return true; } return false; };
      const rvEndo = []; for (let c = 0; c < A.n; c++) if (A.label[c] === LAB.RV && A.endo[c] && this.kind[c] === KIND.VENT) rvEndo.push(c);
      // (RV apex: in the trabeculated apex, at least leadApexGapMm from LV muscle: the very tip, the apical septum, reached the LV
      // in 5 ms and its paced QRS was 128 ms, narrower than septal pacing (the author, 2026-12-14); 8 mm: ~150 ms, axis about
      // −55° (12 mm sat higher: 160 ms but −31°, the inferior leads lost the apical pattern))
      const apexOk = rvEndo.filter((c) => !near(c, LAB.LV, P.leadApexGapMm));
      const rvApex = apexOk.reduce((b, c) => (A.zuvc[c] < A.zuvc[b] ? c : b), apexOk[0]);
      // (RV septum: the anterior mid septum, the cell nearest the middle of the septal cells at zuvc leadSeptumZ ± 0.03 and
      // leadSeptumPvMm below the pulmonary valve: QRS ~142 ms, axis ~105°, inferior R ~20–23 mm. The high septum under the
      // outflow tract paced narrower (122–137 ms) but its inferior R was 27–37 mm: a wave from the top sweeps the whole heart
      // one way, little cancels (the engine's ectopic beats are large); the author, 2026-12-14: too big, the mid septum)
      const pv = A.landmarks.PuV.c, dpv = (c) => { const q = A.p(c); return Math.hypot(q[0] - pv[0], q[1] - pv[1], q[2] - pv[2]); };
      const septal = rvEndo.filter((c) => near(c, LAB.LV, 12));
      let region = septal.filter((c) => Math.abs(A.zuvc[c] - P.leadSeptumZ) <= 0.03 && dpv(c) >= P.leadSeptumPvMm[0] && dpv(c) <= P.leadSeptumPvMm[1]);
      if (!region.length) region = septal;
      const mid = [0, 1, 2].map((a) => region.reduce((m, c) => m + A.p(c)[a], 0) / region.length);
      const rvSeptum = region.reduce((b, c) => { const q = A.p(c), d = Math.hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]); return !b || d < b.d ? { c, d } : b; }, null).c;
      const ra = []; for (let c = 0; c < A.n; c++) if (A.label[c] === LAB.RA && this.kind[c] === KIND.ATRIAL && !this.seg[c] && (A.endo[c] & (1 << LAB.RA))) ra.push(c);   // (endocardial: the lead's tip faces the RA cavity; the appendage's outer tip had none beside it)
      const raT = ra.map((c) => [c, T(c)]), yMax = Math.max(...raT.map(([, q]) => q[1])), yMin = Math.min(...raT.map(([, q]) => q[1])), yAt = (f) => yMin + f * (yMax - yMin);
      // (RA appendage: a cell of the upper RA at least leadRaGapMm from ventricular muscle. The far-field R on
      // the atrial lead is set by how near the ventricles the tip is (after the sense filter, sinus rhythm: 11 mm 0.71 mV,
      // 15 mm 0.39 mV with P 2.1 mV, 17 mm 0.31 mV with P 1.8 mV); the author, 2026-12-14: most patients do not have far-field
      // sensing: below the nominal 0.5 mV)
      const nearVent = (c, rmm) => { const r = Math.ceil(rmm / A.h), p = A.p(c); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let e = -r; e <= r; e++) { const w = A.at(A.ii[c] + a, A.jj[c] + b, A.kk[c] + e); if (w < 0 || this.kind[w] !== KIND.VENT) continue; const q = A.p(w); if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < rmm) return true; } return false; };
      const upper = raT.filter(([, q]) => q[1] > yAt(0.6)), upperOk = upper.filter(([c]) => !nearVent(c, P.leadRaGapMm));
      // (Its site, the author, 2026-12-26: "closer to the sinus node to reduce detection delay… I would rather keep nominal values".
      // The most anterior cell, the tip until then, sensed the P 52 ms after the sinus node fired: a CRT's 100 ms sensed AV delay
      // ended after the heart's own QRS had begun (136 ms). But a lead beside the node (5 ms) makes an ordinary DDD (150 ms) pace a
      // healthy heart, whose own beat reaches the RV lead at 165 ms. So the P must be sensed between 15 and 36 ms: the high front
      // of the appendage, by the band to the left atrium (leadRaOffMm from the sinus node), 22 ms, P 2.7 mV, far-field R 0.32 mV)
      const pS = T(this.sanCell), pB = pS.map((x, i) => x + P.leadRaOffMm[i]), dB = ([, q]) => Math.hypot(q[0] - pB[0], q[1] - pB[1], q[2] - pB[2]);
      const raAppendage = (upperOk.length ? upperOk : upper).reduce((m, r) => (dB(r) < dB(m) ? r : m))[0];
      // (RA lateral wall: the rightmost cell at 90% of the RA's height, the high lateral wall: paced P upright inferiorly (II 2.2,
      // aVF 1.1 mm); lower on the wall it turned negative (at 50–65%: II −1.3 to 0.5, III about −2 mm, a low atrial pattern).
      // Low septal, near the
      // tricuspid annulus: the cell at 5–20% of the RA's height, at least leadRaLowGapMm (10) from ventricular muscle, nearest
      // the annulus toward the septum: P 2.4 mV, far-field R 0.27 mV, paced P negative inferiorly. At 40% the paced P was
      // positive; 4–6 mm from the ventricle the far-field R was 0.4–2.5 mV, sensed at the nominal 0.5 mV (the author: no AR
      // under typical circumstances))
      const raLateral = raT.filter(([, q]) => Math.abs(q[1] - yAt(0.9)) < 3).sort((a, b) => a[1][0] - b[1][0])[0][0];
      const tvc = A.landmarks.TV.c, dTV = (c) => { const q = A.p(c); return Math.hypot(q[0] - tvc[0], q[1] - tvc[1], q[2] - tvc[2]); };
      const low = raT.filter(([, q]) => q[1] >= yAt(0.05) && q[1] <= yAt(0.2)), lowOk = low.filter(([c]) => !nearVent(c, P.leadRaLowGapMm));
      const raLowSeptal = (lowOk.length ? lowOk : low).sort((a, b) => (dTV(a[0]) - 0.3 * a[1][0]) - (dTV(b[0]) - 0.3 * b[1][0]))[0][0];
      const ring = (tip, toward, lab) => {
        const p = A.p(tip), dir = sub(toward, p), L = Math.hypot(...dir), q = add(p, mul(dir, (P.leadRingMm || 10) / L));
        return A.nearest(q, (c) => A.label[c] === lab && !!this.kind[c] && c !== tip);
      };
      const tv = A.landmarks.TV.c, svc = A.landmarks.SVC.c;
      this._leadSites = {
        ra: { tip: raAppendage, ring: ring(raAppendage, svc, LAB.RA), chamber: 'atrium', name: 'RA appendage' },
        raLateral: { tip: raLateral, ring: ring(raLateral, svc, LAB.RA), chamber: 'atrium', name: 'RA lateral wall' },
        raLowSeptal: { tip: raLowSeptal, ring: ring(raLowSeptal, svc, LAB.RA), chamber: 'atrium', name: 'RA low septum' },
        rvApex: { tip: rvApex, ring: ring(rvApex, tv, LAB.RV), chamber: 'ventricle', name: 'RV apex' },
        rvSeptum: { tip: rvSeptum, ring: ring(rvSeptum, tv, LAB.RV), chamber: 'ventricle', name: 'RV septum' },
      };
      // (the Device clinic, claude/pacemaker round 45: an RV lead screwed through the septum, its tip on the LV side: the LV
      // endocardial cell nearest the RV septal site; the ring stays in the RV. Not offered in the simulator's lead lists)
      { const q = A.p(rvSeptum), lvSep = A.nearest(q, (c) => A.label[c] === LAB.LV && (A.endo[c] & (1 << LAB.LV)) && this.kind[c] === KIND.VENT);
        this._leadSites.lvSeptum = { tip: lvSep, ring: rvSeptum, chamber: 'ventricle', name: 'LV septum (through the septum)' }; }
      // CRT (the author, 2026-12-17): the LV lead in a coronary-sinus branch, on the LV epicardium. Rotational UVC (phi):
      // anterior interventricular groove ~1.7 (the LAD), the lateral wall ±π, the posterior (inferior) groove ~−1.7; zuvc
      // apex 0 → base 1. The veins: anterior (anterior interventricular vein), anterolateral, lateral, posterolateral, and
      // the middle cardiac vein in the inferior groove; the lateral vein also apical and basal. The ring (the next
      // electrode of a quadripolar lead) lies up the vein, toward the base.
      const lvEpi = (phi, zz) => this._nearestWhere((c) => A.label[c] === LAB.LV && A.epi[c] && A.zuvc[c] >= 0 && !!this.kind[c], (c) => {
        let dp = Math.abs(A.phi[c] - phi); if (dp > Math.PI) dp = 2 * Math.PI - dp;
        return dp * 25 + Math.abs(A.zuvc[c] - zz) * 80;
      });
      for (const [k, phi, zz, name] of [['lvAnterior', 1.95, 0.5, 'LV anterior vein'], ['lvAnterolateral', 2.45, 0.5, 'LV anterolateral vein'], ['lvLateral', 3.05, 0.5, 'LV lateral vein'],
        ['lvPosterolateral', -2.5, 0.5, 'LV posterolateral vein'], ['lvInferior', -1.9, 0.45, 'LV middle cardiac vein'], ['lvLateralApical', 3.05, 0.25, 'LV lateral vein, apical'], ['lvLateralBasal', 3.05, 0.75, 'LV lateral vein, basal']]) {
        // a quadripolar lead (claude/pacemaker round 44): the electrodes D1 (the tip), M2, M3, P4 up the vein toward the base
        // (about 20, 10 and 17 mm apart); the programmed pacing vector's cathode is the one that paces
        const poles = [0, 0.17, 0.25, 0.38].map((dz) => lvEpi(phi, Math.min(0.95, zz + dz)));
        this._leadSites[k] = { tip: poles[0], ring: poles[1], poles, phi, z: zz, chamber: 'lv', name };
      }
      return this._leadSites;
    }

    // Electrogram electrodes (pacemaker module): an electrode in the blood next to the endocardial cell c, offMm from its
    // centre toward its own chamber's cavity (the thin atrial wall has blood or pericardium on either side). Returns a model-frame point.
    egmPoint(c, offMm) {
      const A = this.A, n = [0, 0, 0], [nx, ny, nz] = A.dims;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) {
        if (!a && !b && !e) continue;
        const i = A.ii[c] + a, j = A.jj[c] + b, k = A.kk[c] + e;
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
        const cid = A.cavityComp[(i * ny + j) * nz + k];
        if (cid > 0 && A.cavityLabel[cid] === A.label[c]) { const l = Math.hypot(a, b, e); n[0] += a / l; n[1] += b / l; n[2] += e / l; }
      }
      // (an epicardial cell, the LV lead in a vein: no cavity beside it; off toward the outside, the empty voxels)
      if (!n[0] && !n[1] && !n[2]) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) {
        if (!a && !b && !e) continue;
        const i = A.ii[c] + a, j = A.jj[c] + b, k = A.kk[c] + e;
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) { const l = Math.hypot(a, b, e); n[0] += a / l; n[1] += b / l; n[2] += e / l; continue; }
        if (A.at(i, j, k) < 0 && !(A.cavityComp[(i * ny + j) * nz + k] > 0)) { const l = Math.hypot(a, b, e); n[0] += a / l; n[1] += b / l; n[2] += e / l; }
      }
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      return add(A.p(c), mul(n, offMm / l));
    }
    // a lead's electrode points (model frame): the tip in the blood offMm off its cell, the ring leadRingMm up the lead (toward
    // the tricuspid valve, or the SVC for the RA lead) from the tip, in the blood
    egmLeadPoints(site, offMm = 1.5) {
      const A = this.A, s = typeof site === 'string' ? this.leadSites()[site] : site, p = this.egmPoint(s.tip, offMm);
      const to = (s.chamber === 'atrium' ? A.landmarks.SVC : A.landmarks.TV).c, d = sub(to, p), L = Math.hypot(...d);
      return { tip: p, ring: add(p, mul(d, (this.P.leadRingMm || 10) / L)) };
    }
    // The course of a transvenous lead through the heart, for drawing it (pacemaker module): from the SVC's opening into the RA
    // to the tip cell, through the blood of the RA and RV cavities (and the tricuspid valve), kept toward the middle of the
    // cavity (the cost of a step grows near the wall), then smoothed. With the slack an implanter leaves (the author,
    // 2026-12-14): it passes through way points, the atrial lead dropping into the low RA and hooking up into the appendage
    // (the J), the RV lead sagging toward the RA floor before the valve, and a septal lead going down toward the apex before
    // it curves up onto the septum. Model-frame points, the first at the SVC, the last the tip's electrode point. Cached.
    leadPath(site) {
      const key = typeof site === 'string' ? site : site.tip, cache = this._leadPaths || (this._leadPaths = {});
      if (cache[key]) return cache[key];
      const A = this.A, s = typeof site === 'string' ? this.leadSites()[site] : site, [nx, ny, nz] = A.dims, N = nx * ny * nz, h = A.h;
      const idx = (i, j, k) => (i * ny + j) * nz + k, ijk = (v) => [(v / (ny * nz)) | 0, ((v / nz) | 0) % ny, v % nz];
      const o = [0, 1, 2].map((a) => A.p(0)[a] - [A.ii[0], A.jj[0], A.kk[0]][a] * h), at = (v) => { const [i, j, k] = ijk(v); return [o[0] + i * h, o[1] + j * h, o[2] + k * h]; };
      let G = this._leadGrid;
      if (!G) {
        // open voxels: the RA (1) and RV (4) cavities, the tricuspid valve (2), and the vein cap of the SVC (3, where the lead comes in)
        const open = new Uint8Array(N), comp = A.cavityComp, CL = A.cavityLabel;
        for (let v = 0; v < N; v++) { const id = comp[v]; if (id > 0 && CL[id] === LAB.RA) open[v] = 1; else if (id > 0 && CL[id] === LAB.RV) open[v] = 4; }
        const svc = A.landmarks.SVC.c, start = [];
        for (let c = 0; c < A.n; c++) {
          const L = A.label[c]; if (L !== LAB.TV && L !== LAB.VEIN) continue;
          const v = idx(A.ii[c], A.jj[c], A.kk[c]);
          if (L === LAB.TV) open[v] = 2;
          else { const q = A.p(c); if (Math.hypot(q[0] - svc[0], q[1] - svc[1], q[2] - svc[2]) < 15) { open[v] = 3; start.push(v); } }
        }
        // distance from the wall, in voxels
        const dt = new Float32Array(N), q = [], F6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
        const inside = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz;
        for (let v = 0; v < N; v++) {
          if (!open[v]) continue; dt[v] = 1e9; const [i, j, k] = ijk(v);
          if (F6.some(([a, b, e]) => !inside(i + a, j + b, k + e) || !open[idx(i + a, j + b, k + e)])) { dt[v] = 1; q.push(v); }
        }
        for (let n = 0; n < q.length; n++) { const v = q[n], [i, j, k] = ijk(v); for (const [a, b, e] of F6) { if (!inside(i + a, j + b, k + e)) continue; const w = idx(i + a, j + b, k + e); if (open[w] && dt[w] > dt[v] + 1) { dt[w] = dt[v] + 1; q.push(w); } } }
        const NB = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let e = -1; e <= 1; e++) if (a || b || e) NB.push([a, b, e, Math.hypot(a, b, e)]);
        G = this._leadGrid = { open, dt, start, NB, inside };
      }
      const { open, dt, start, NB, inside } = G;
      // the shortest path (wall-shy) from a set of voxels to another
      const route = (from, goal) => {
        const dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), H = [];
        const push = (d, v) => { H.push([d, v]); let i = H.length - 1; while (i) { const p = (i - 1) >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } };
        const pop = () => { const top = H[0], last = H.pop(); if (H.length) { H[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < H.length && H[l][0] < H[m][0]) m = l; if (r < H.length && H[r][0] < H[m][0]) m = r; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; i = m; } } return top; };
        for (const v of from) { dist[v] = 0; push(0, v); }
        let end = -1;
        while (H.length) {
          const [d, v] = pop(); if (d > dist[v]) continue;
          if (goal.has(v)) { end = v; break; }
          const [i, j, k] = ijk(v);
          for (const [a, b, e, l] of NB) {
            if (!inside(i + a, j + b, k + e)) continue; const w = idx(i + a, j + b, k + e); if (!open[w]) continue;
            const nd = d + l * (1 + 8 / (dt[w] * dt[w])); if (nd < dist[w]) { dist[w] = nd; prev[w] = v; push(nd, w); }
          }
        }
        const out = []; for (let v = end; v >= 0; v = prev[v]) out.unshift(v); return out;
      };
      // a way point: the open voxel of the given kind, at least 3 voxels from the wall, nearest the target point
      const way = (p, kind) => { let best = -1, bd = Infinity; for (let v = 0; v < N; v++) { if (open[v] !== kind || dt[v] < 3) continue; const q = at(v), d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (d < bd) { bd = d; best = v; } } return best; };
      const lm = A.landmarks, svc = lm.SVC.c, ivc = lm.IVC.c, tv = lm.TV.c, lerp = (a, b, t) => [0, 1, 2].map((x) => a[x] + (b[x] - a[x]) * t);
      const tipP = A.p(s.tip), vias = [];
      if (s.chamber === 'lv') return (cache[key] = this._lvLeadPath(s, route, way, start, open, inside, idx, at, lerp));
      if (s.chamber === 'atrium') {
        // down the RA toward the IVC, then (the appendage) a hook forward and up into it
        const low = lerp(svc, ivc, s.name === 'RA appendage' ? 0.62 : 0.45);
        vias.push(way(s.name === 'RA appendage' ? lerp(low, tv, 0.25) : low, 1));
      } else {
        // slack along the RA floor, then the valve; a septal lead first heads toward the apex
        vias.push(way(lerp(lerp(svc, ivc, 0.6), tv, 0.45), 1));
        const apex = A.p(this.leadSites().rvApex.tip);
        if (s.name !== 'RV apex') vias.push(way(lerp(tv, apex, 0.72), 4));
      }
      // goal: cavity voxels within two voxels of the tip cell
      const goal = new Set(), ti = A.ii[s.tip], tj = A.jj[s.tip], tk = A.kk[s.tip];
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) if (inside(ti + a, tj + b, tk + e) && (open[idx(ti + a, tj + b, tk + e)] === 1 || open[idx(ti + a, tj + b, tk + e)] === 4)) goal.add(idx(ti + a, tj + b, tk + e));
      let from = start, vox = [];
      for (const w of vias.filter((v) => v >= 0)) { const seg = route(from, new Set([w])); vox = vox.concat(vox.length ? seg.slice(1) : seg); from = [w]; }
      const last = route(from, goal); vox = vox.concat(vox.length ? last.slice(1) : last);
      const raw = vox.map(at);
      // every third voxel, then a few passes of neighbour averaging with the ends held, ending at the tip's electrode point
      let pts = raw.filter((_, i) => i % 3 === 0); pts.push(this.egmPoint(s.tip, 0.5));
      for (let it = 0; it < 4; it++) pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : [0, 1, 2].map((a) => 0.25 * pts[i - 1][a] + 0.5 * p[a] + 0.25 * pts[i + 1][a])));
      return (cache[key] = pts);
    }
    // The LV lead's course (CRT, claude/pacemaker round 44): down the RA to the coronary sinus ostium (low on the septum,
    // by the IVC), then outside the heart: around the left AV groove in the coronary sinus and great cardiac vein (from the
    // posterior crux, past the lateral wall toward the front) to the target vein's phi, and down that vein on the LV
    // epicardium to the tip. The middle cardiac vein leaves the coronary sinus at the crux. Points a little off the surface.
    _lvLeadPath(s, route, way, start, open, inside, idx, at, lerp) {
      const A = this.A, lm = A.landmarks, svc = lm.SVC.c, ivc = lm.IVC.c, cs = A.p(this.csCell);
      const w1 = way(lerp(lerp(svc, ivc, 0.6), cs, 0.5), 1);
      const goal = new Set(), ti = A.ii[this.csCell], tj = A.jj[this.csCell], tk = A.kk[this.csCell];
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let e = -3; e <= 3; e++) if (inside(ti + a, tj + b, tk + e) && open[idx(ti + a, tj + b, tk + e)] === 1) goal.add(idx(ti + a, tj + b, tk + e));
      let vox = w1 >= 0 ? route(start, new Set([w1])) : [];
      const last = route(w1 >= 0 ? [w1] : start, goal); vox = vox.concat(vox.length ? last.slice(1) : last);
      const ra = vox.map(at).filter((_, i) => i % 3 === 0);
      const epi = (phi, zz) => this.egmPoint(this._lvEpi(phi, zz), 2.5);
      // around the groove: from the crux (phi -1.75) the short way round through the lateral wall (phi ±π) to the vein
      const crux = -1.75, out = [], zg = 0.97;
      let to = s.phi; if (to > 0) to -= 2 * Math.PI;   // (anterior veins: past −π, through the lateral wall)
      const n = Math.max(1, Math.ceil(Math.abs(to - crux) / 0.18));
      if (s.phi < crux + 0.01 && s.phi > -2.2 && to > -2.2) out.push(epi(crux, zg));   // (the middle cardiac vein: straight down from the crux)
      else for (let i = 0; i <= n; i++) { let ph = crux + (to - crux) * i / n; if (ph < -Math.PI) ph += 2 * Math.PI; out.push(epi(ph, zg)); }
      for (let z = zg - 0.06; z > s.z + 0.01; z -= 0.06) out.push(epi(s.phi, z));
      out.push(this.egmPoint(s.tip, 1.5));
      let pts = ra.concat(out);
      for (let it = 0; it < 3; it++) pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : [0, 1, 2].map((a) => 0.25 * pts[i - 1][a] + 0.5 * p[a] + 0.25 * pts[i + 1][a])));
      return pts;
    }
    _lvEpi(phi, zz) {
      const A = this.A;
      return this._nearestWhere((c) => A.label[c] === LAB.LV && A.epi[c] && A.zuvc[c] >= 0 && !!this.kind[c], (c) => {
        let dp = Math.abs(A.phi[c] - phi); if (dp > Math.PI) dp = 2 * Math.PI - dp;
        return dp * 25 + Math.abs(A.zuvc[c] - zz) * 80;
      });
    }
    // Lead weights of an electrogram: the potential at point p minus at point q (q null: a distant reference, the can),
    // an infinite homogeneous medium: φ(p) = −Σ_pairs (Vm_w − Vm_c)·∂(1/r)/∂x_a·h² (no anisotropy, no torso). Only cells within
    // radiusMm of either point; returns sparse { idx, w } with Σ w·(Vm − Vrest) in arbitrary units (egmGain makes mV)
    egmWeights(p, q, radiusMm) {
      const A = this.A, h = A.h, n = A.n, acc = new Map(), r2 = radiusMm * radiusMm;
      const pts = q ? [[p, 1], [q, -1]] : [[p, 1]];
      const d2 = (x, y) => (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2;
      for (let c = 0; c < n; c++) {
        const kc = this.kind[c]; if (!kc) continue;
        const sc = kc === KIND.VENT ? this.P.ventSourceGain : this.P.atrialSourceGain;   // (the engine's source strengths, as for the ECG)
        const pc = A.p(c); if (!pts.some(([x]) => d2(pc, x) < r2)) continue;
        for (let a = 0; a < 3; a++) {
          const w = A.at(A.ii[c] + (a === 0), A.jj[c] + (a === 1), A.kk[c] + (a === 2));
          if (w < 0 || this.kind[w] !== kc) continue;
          const m = lerp(pc, A.p(w), 0.5); let cc = 0;
          for (const [x, sg] of pts) { const r = Math.max(Math.sqrt(d2(m, x)), 0.5 * h); cc += sg * (m[a] - x[a]) / (r * r * r); }
          cc *= h * h * sc;   // −∂(1/r)/∂x_a = (x_a − e_a)/r³ at the pair's midpoint: −Σ(Vm_w − Vm_c)∂(1/r)/∂x_a
          acc.set(w, (acc.get(w) || 0) + cc); acc.set(c, (acc.get(c) || 0) - cc);
        }
      }
      // (weights under 1e-4 of the largest dropped: half the cells, under 0.5% change in the EGM)
      let mx = 0; for (const v of acc.values()) mx = Math.max(mx, Math.abs(v));
      const keep = [...acc.entries()].filter(([, v]) => Math.abs(v) >= 1e-4 * mx);
      return { idx: Int32Array.from(keep.map((e) => e[0])), w: Float64Array.from(keep.map((e) => e[1])) };
    }

    accessorySite(loc) {
      this._apSites = this._apSites || {};
      if (this._apSites[loc]) return this._apSites[loc];
      const A = this.A, lm = A.landmarks;
      const D = {   // torso-frame directions: X left, Y superior, Z anterior
        'left-lateral': ['MV', [1, 0, 0.1], LAB.LV, LAB.LA],
        'left-posterior': ['MV', [0.3, -0.2, -1], LAB.LV, LAB.LA],
        'posteroseptal': ['TV', [0.6, -0.3, -1], LAB.LV, LAB.RA],
        'right-free-wall': ['TV', [-1, 0, 0], LAB.RV, LAB.RA],
        'right-anteroseptal': ['TV', [0.5, 0.4, 1], LAB.RV, LAB.RA],
      }[loc];
      if (!D) throw new Error('unknown accessory pathway site ' + loc);
      const [valve, dir, vl, al] = D, ctr = this.toTorso(lm[valve].c), dl = Math.hypot(...dir);
      const nearAtrium = (c, r) => { const i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let e = -r; e <= r; e++) { const w = A.at(i + a, j + b, k + e); if (w >= 0 && A.label[w] === al) return true; } return false; };
      let best = -1, bs = -Infinity;
      for (let c = 0; c < A.n; c++) {
        if (A.label[c] !== vl || A.zuvc[c] < 0.8) continue;
        const p = this.toTorso(A.p(c)), sc = ((p[0] - ctr[0]) * dir[0] + (p[1] - ctr[1]) * dir[1] + (p[2] - ctr[2]) * dir[2]) / dl;
        if (sc > bs && nearAtrium(c, 3)) { bs = sc; best = c; }
      }
      const a = A.nearest(A.p(best), (c) => A.label[c] === al);
      return (this._apSites[loc] = { v: best, a });
    }

    // is node `id` at or downstream of node `occl`?
    isDownstream(id, occl) {
      const N = this.coronary.nodes;
      for (let k = id; k >= 0; k = N[k].parent) if (k === occl) return true;
      return false;
    }

    _markTract(path, seg, speedMul, radiusVox) {
      const A = this.A;
      for (const c of path) {
        const i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (let a = -radiusVox; a <= radiusVox; a++) for (let b = -radiusVox; b <= radiusVox; b++) for (let e = -radiusVox; e <= radiusVox; e++) {
          const w = A.at(i + a, j + b, k + e);
          if (w < 0 || (A.label[w] !== LAB.RA && A.label[w] !== LAB.LA)) continue;
          if (this.seg[w] === SEG.SAN) continue;
          this.seg[w] = seg; this.cvScale[w] = Math.max(this.cvScale[w], speedMul);
        }
      }
    }

    _nearestWhere(filter, score) {
      let best = -1, bs = Infinity;
      for (let c = 0; c < this.A.n; c++) { if (!filter(c)) continue; const s = score(c); if (s < bs) { bs = s; best = c; } }
      return best;
    }
    _uvcNearest(filter, phi, zz) {
      const A = this.A;
      return this._nearestWhere(filter, (c) => {
        let dp = Math.abs(A.phi[c] - phi); if (dp > Math.PI) dp = 2 * Math.PI - dp;
        return dp * 1.0 + Math.abs(A.zuvc[c] - zz) * 3.0;
      });
    }

    // Poisson-disc sample endocardial voxels into Purkinje nodes; link nodes
    // within a radius (same chamber), and couple each node to the muscle it
    // lies on through a Purkinje–muscle junction (PMJ).
    _purkinjeNet(filter, zMax, seg, territory = null) {
      const A = this.A, P = this.P, R = 3.6, rnd = rng(1234 + seg);
      const cand = [];
      for (let c = 0; c < A.n; c++) if (filter(c) && A.zuvc[c] >= 0 && A.zuvc[c] < zMax) cand.push(c);
      for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
      const chosen = [];
      const hash = new Map(), cell = (p) => `${Math.floor(p[0] / R)},${Math.floor(p[1] / R)},${Math.floor(p[2] / R)}`;
      const near = (p, r) => {
        const out = [];
        const ci = Math.floor(p[0] / R), cj = Math.floor(p[1] / R), ck = Math.floor(p[2] / R), m = Math.ceil(r / R);
        for (let a = -m; a <= m; a++) for (let b = -m; b <= m; b++) for (let e = -m; e <= m; e++) {
          const l = hash.get(`${ci + a},${cj + b},${ck + e}`); if (l) for (const q of l) out.push(q);
        }
        return out;
      };
      for (const c of cand) {
        const p = A.p(c);
        if (near(p, R).some((q) => len(sub(A.p(q), p)) < R)) continue;
        chosen.push(c);
        const key = cell(p); if (!hash.has(key)) hash.set(key, []); hash.get(key).push(c);
      }
      const nodes = chosen.map((c) => {
        const id = this.addNode(KIND.PURK, seg, A.p(c));
        this.edge(id, c, P.pmjAntero, false);   // anterograde PMJ
        this.edge(c, id, seg === SEG.PURK_RV ? P.pmjRetroRV : P.pmjRetro, false);    // retrograde PMJ
        return id;
      });
      const idOf = new Map(chosen.map((c, i) => [c, nodes[i]]));
      const terr = new Map(chosen.map((c) => [c, territory ? territory(c) : 0]));
      this.purkTerritory = this.purkTerritory || new Map();
      for (const c of chosen) this.purkTerritory.set(idOf.get(c), terr.get(c));
      for (const c of chosen) {
        const p = A.p(c);
        for (const q of near(p, P.purkLinkR * R)) {
          if (q <= c) continue;
          const d = len(sub(A.p(q), p));
          if (d >= P.purkLinkR * R) continue;
          // Links between fascicle territories: normal Purkinje links near the
          // apex (the anastomoses through which a blocked division's territory
          // is reached), slowed by purkCrossSlow elsewhere.
          let f = 1;
          if (terr.get(c) !== terr.get(q)) {
            const apical = A.zuvc[c] >= 0 && A.zuvc[c] < P.purkCrossApexZ && A.zuvc[q] >= 0 && A.zuvc[q] < P.purkCrossApexZ;
            // paraseptal anastomoses (purkCrossFastPhi: [[phi, halfWidth], …]): at the territory boundaries in these bands of
            // the rotational UVC the networks are densely interconnected, so a blocked division's edge is reached at once
            const fast = P.purkCrossFastPhi && P.purkCrossFastPhi.some(([ph, hw]) => Math.abs(A.phi[c] - ph) < hw && Math.abs(A.phi[q] - ph) < hw);
            f = apical || fast ? 1 : P.purkCrossSlow;
          }
          // the apical network is the densest and best interconnected: faster effective conduction
          const inAp = (x) => A.zuvc[x] >= 0 && A.zuvc[x] < P.apexPurkZ && (!P.apexPurkPhi || A.zuvc[x] < 0.25 || Math.abs(A.phi[x]) < P.apexPurkPhi);
          const apexF = P.apexPurkMul > 1 && inAp(c) && inAp(q) && (!P.apexPurkSameTerr || terr.get(c) === terr.get(q)) ? 1 / P.apexPurkMul : 1;
          this.edge(idOf.get(c), idOf.get(q), d / P.cvPurkinje * f * apexF);
        }
      }
      return nodes;
    }

    // ---- CSR graph: myocardial voxel neighbours within radius √5·h, anisotropic
    _buildGraph() {
      const A = this.A, P = this.P, h = A.h, n = this.nVox, N = this.nCells;
      const offs = [];
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let e = -2; e <= 2; e++) {
        const r2 = a * a + b * b + e * e; if (r2 > 0 && r2 <= 5) offs.push([a, b, e, Math.sqrt(r2) * h]);
      }
      // Interatrial connections are restricted to Bachmann's bundle and the
      // CS-ostium/fossa region; elsewhere the atrial walls are not coupled.
      const interOK = new Uint8Array(n);
      for (const site of this.interatrialSites) for (const c of site) {
        const p = A.p(c);
        for (let q = 0; q < n; q++) {
          if (A.label[q] !== LAB.RA && A.label[q] !== LAB.LA) continue;
          const dx = A.pos[3 * q] - p[0], dy = A.pos[3 * q + 1] - p[1], dz = A.pos[3 * q + 2] - p[2];
          if (dx * dx + dy * dy + dz * dz < 36) interOK[q] = 1;
        }
      }
      const src = new Vec(Int32Array, 1 << 21), dst = new Vec(Int32Array, 1 << 21), wt = new Vec(Float32Array, 1 << 21);
      const fb = A.fiber;
      // orthotropic option: a separate speed across the wall (sheet direction = transmural gradient,
      // made orthogonal to the fibre); cvVentTrans then applies to the sheet-normal direction
      const vS = P.cvVentSheet, tw = vS ? new Float32Array(3 * n) : null;
      if (vS) for (let c = 0; c < n; c++) {
        if (this.kind[c] !== KIND.VENT || A.tm[c] < 0) continue;
        const i = A.ii[c], j = A.jj[c], k = A.kk[c], g = [0, 0, 0];
        for (let a = 0; a < 3; a++) { const p1 = A.at(i + (a === 0), j + (a === 1), k + (a === 2)), m1 = A.at(i - (a === 0), j - (a === 1), k - (a === 2));
          const vp = p1 >= 0 && A.tm[p1] >= 0, vm = m1 >= 0 && A.tm[m1] >= 0; g[a] = vp && vm ? (A.tm[p1] - A.tm[m1]) / 2 : vp ? A.tm[p1] - A.tm[c] : vm ? A.tm[c] - A.tm[m1] : 0; }
        const fx = fb[3 * c], fy = fb[3 * c + 1], fz = fb[3 * c + 2], fl = Math.hypot(fx, fy, fz) || 1, d = (g[0] * fx + g[1] * fy + g[2] * fz) / (fl * fl);
        const sx = g[0] - d * fx, sy = g[1] - d * fy, sz = g[2] - d * fz, sl = Math.hypot(sx, sy, sz);
        if (sl > 1e-6) { tw[3 * c] = sx / sl; tw[3 * c + 1] = sy / sl; tw[3 * c + 2] = sz / sl; }
      }
      for (let c = 0; c < n; c++) {
        const kc = this.kind[c]; if (!kc) continue;
        const Lc = A.label[c];
        const i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (const [a, b, e, d] of offs) {
          const w = A.at(i + a, j + b, k + e); if (w < 0) continue;
          const kw = this.kind[w]; if (!kw || kw !== kc) continue;   // fibrous AV insulation
          const Lw = A.label[w];
          if (Lc !== Lw && kc === KIND.ATRIAL && !(interOK[c] && interOK[w])) continue;
          let v;
          if (kc === KIND.VENT) {
            // ellipsoidal anisotropy around the (averaged, sign-aligned) fibre
            let fx = fb[3 * c], fy = fb[3 * c + 1], fz = fb[3 * c + 2];
            let gx = fb[3 * w], gy = fb[3 * w + 1], gz = fb[3 * w + 2];
            if (fx * gx + fy * gy + fz * gz < 0) { gx = -gx; gy = -gy; gz = -gz; }
            fx += gx; fy += gy; fz += gz;
            const fl = Math.hypot(fx, fy, fz) || 1;
            const cs = (a * fx + b * fy + e * fz) / (fl * Math.sqrt(a * a + b * b + e * e));
            const c2 = cs * cs;
            if (vS) {
              let tx = tw[3 * c] + tw[3 * w], ty = tw[3 * c + 1] + tw[3 * w + 1], tz = tw[3 * c + 2] + tw[3 * w + 2];
              const tl = Math.hypot(tx, ty, tz), dl = Math.sqrt(a * a + b * b + e * e);
              const ts = tl > 1e-6 ? (a * tx + b * ty + e * tz) / (tl * dl) : 0, t2 = Math.min(1 - c2, ts * ts);
              v = 1 / Math.sqrt(c2 / (P.cvVentLong * P.cvVentLong) + t2 / (vS * vS) + Math.max(0, 1 - c2 - t2) / (P.cvVentTrans * P.cvVentTrans));
            } else v = 1 / Math.sqrt(c2 / (P.cvVentLong * P.cvVentLong) + (1 - c2) / (P.cvVentTrans * P.cvVentTrans));
            if (P.rvCvMul !== 1 && A.label[c] === LAB.RV && Lw === LAB.RV) v *= P.rvCvMul;   // hypertrophied RV muscle conducts more slowly
            src.push(c); dst.push(w); wt.push(d / v);
          } else {
            // atrial: isotropic; specialised tracts speed up via cvScale (harmonic mean)
            const t = 0.5 * d * (1 / (P.cvAtrial * this.cvScale[c]) + 1 / (P.cvAtrial * this.cvScale[w]));
            src.push(c); dst.push(w); wt.push(t);
          }
        }
      }
      const ex = this.extraEdges;
      for (let q = 0; q < ex.length; q += 3) { src.push(ex[q]); dst.push(ex[q + 1]); wt.push(ex[q + 2]); }
      // counting sort into CSR
      const E = src.n, S = src.view(), D = dst.view(), W = wt.view();
      const start = new Int32Array(N + 1);
      for (let q = 0; q < E; q++) start[S[q] + 1]++;
      for (let q = 0; q < N; q++) start[q + 1] += start[q];
      const fillp = start.slice(0, N), nbr = new Int32Array(E), w0 = new Float32Array(E);
      for (let q = 0; q < E; q++) { const s = S[q], at = fillp[s]++; nbr[at] = D[q]; w0[at] = W[q]; }
      this.start = start; this.nbr = nbr; this.w0 = w0; this.nEdges = E;
    }

    // ---- Torso and electrodes.  Elliptic-cylinder chest (half-width 160 mm,
    // half-depth 110 mm); the heart is translated so the LV apex sits behind
    // the 5th intercostal space in the mid-clavicular line, with the RV ~15 mm
    // behind the anterior chest wall.
    _placeInTorso() {
      const A = this.A, P = this.P, a = 160, b = 110;
      const surfZ = (x) => b * Math.sqrt(Math.max(0, 1 - (x / a) * (x / a)));
      // Heart position in the chest: rotation about the antero-posterior axis
      // through the ventricular centroid (positive = apex swung inferiorly,
      // i.e. a more vertical heart). Normal hearts vary by ±20–30° here.
      let C = [0, 0, 0], nc = 0;
      for (let c = 0; c < A.n; c++) if (A.label[c] === LAB.LV || A.label[c] === LAB.RV) { C = add(C, A.p(c)); nc++; }
      C = mul(C, 1 / nc);
      const th = -P.heartRotation * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
      // R = Rz(−θ) · Rx(pitch): pitch (about the left–right axis) tips the
      // anterior wall upward (+) or downward (−).
      const pa = (P.heartPitch || 0) * Math.PI / 180, cp = Math.cos(pa), sp = Math.sin(pa);
      const Rx = [1, 0, 0, 0, cp, -sp, 0, sp, cp], Rz = [ct, -st, 0, st, ct, 0, 0, 0, 1];
      const R0 = new Array(9).fill(0);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) R0[3 * i + j] += Rz[3 * i + k] * Rx[3 * k + j];
      // then yaw about the torso's vertical axis (+ swings the apex from anterior toward the left)
      const ya = (P.heartYaw || 0) * Math.PI / 180, cy = Math.cos(ya), sy = Math.sin(ya);
      const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
      const Rm = new Array(9).fill(0);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) Rm[3 * i + j] += Ry[3 * i + k] * R0[3 * k + j];
      this.rot = Rm;   // row-major
      this.center = C;
      const rotP = (p) => { const x = p[0] - C[0], y = p[1] - C[1], z = p[2] - C[2];
        return [Rm[0] * x + Rm[1] * y + Rm[2] * z + C[0], Rm[3] * x + Rm[4] * y + Rm[5] * z + C[1], Rm[6] * x + Rm[7] * y + Rm[8] * z + C[2]]; };
      // apex = LV epicardial voxels with the lowest apicobasal coordinate
      let apex = [0, 0, 0], cnt = 0;
      for (let c = 0; c < A.n; c++) if (A.label[c] === LAB.LV && A.zuvc[c] >= 0 && A.zuvc[c] < 0.04 && A.epi[c]) { apex = add(apex, A.p(c)); cnt++; }
      apex = rotP(mul(apex, 1 / cnt));
      // apex behind the 5th intercostal space, mid-clavicular line
      const tx = P.apexX - apex[0], ty = P.apexY - apex[1];
      let tz = Infinity;
      for (let c = 0; c < A.n; c++) {
        const q = rotP(A.p(c));
        tz = Math.min(tz, surfZ(q[0] + tx) - P.chestGap - q[2]);   // gap between RV and chest wall
      }
      this.offset = [tx, ty, tz];
      this.toTorso = (p) => add(rotP(p), this.offset);
      this.apex = apex;
      // chestLeadY: all chest electrodes moved up/down together (mm, + up)
      const chY = P.chestLeadY || 0;
      const on = (x, y) => [x, y + chY, surfZ(x) - 1];
      const v12 = 28 + (P.v12Y || 0);
      const V2 = on(26, v12), V4 = on(78, 0);
      const mid = lerp(V2, V4, 0.5);
      this.electrodes = {
        RA: [-170, 170, 0], LA: [170, 170, 0], LL: [60, -330, 0],
        V1: on(-26, v12), V2: V2, V3: on(mid[0], mid[1] - chY), V4: V4,   // (mid is already at the shifted level)
        V5: on(124, 0), V6: [160, chY, 0],
      };
      this.torso = { a, b };
      // precordial lead directions (unit vectors heart centre -> electrode), torso frame
      const hc = add(C, this.offset);
      this.heartCenterTorso = hc;
      // Lead-vector length falls with electrode distance (torso image-surface
      // lead vectors are longest for V2–V4 and shorter for V1 and V6).
      const dist = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((k) => len(sub(this.electrodes[k], hc)));
      const ref = dist.reduce((a, b) => a + b, 0) / dist.length;
      this.leadDir = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((k, i) => mul(norm(sub(this.electrodes[k], hc)), Math.pow(ref / dist[i], P.leadDistExp)));
      // The heart centre -> electrode direction is only a geometric guess at each
      // chest lead's lead vector; blend it toward Dower's measured lead vectors
      // (Frank torso model; X left, Y inferior, Z posterior), which this geometry
      // otherwise turns 30-35 degrees too far right for V1-V4.
      if (P.dowerChest) {
        const DW = [[-0.515, 0.157, -0.917], [0.044, 0.164, -1.387], [0.882, 0.098, -1.277], [1.213, 0.127, -0.601], [1.125, 0.127, -0.086], [0.831, 0.076, 0.230]];
        this.leadDir = this.leadDir.map((v, i) => { const d = norm([DW[i][0], -DW[i][1], -DW[i][2]]), w = P.dowerChest; return mul(norm(add(mul(norm(v), 1 - w), mul(d, w))), len(v)); });
      }
    }

    // ---- Lead weights.  Infinite homogeneous volume conductor:
    //   φ_e = (1/4πσ) ∫ J_i · (r_e − r)/|r_e − r|³ dV,  J_i = −σ_i ∇Vm
    // Discretising ∇Vm on face-adjacent voxel pairs (i,j) and summing by
    // parts gives φ_e = −K Σ_i W_ei · Vm_i, with
    //   W_ej += c_ij,  W_ei −= c_ij,   c_ij = h² · L_e(mid_ij) · ê_ij.
    // Σ_i W_ei = 0 exactly, so uniform Vm produces no signal (as it must),
    // while gradients of resting potential (ischaemia) produce injury current.
    _buildLeadWeights() {
      const A = this.A, h = A.h, n = this.nVox;
      const names = ['RA', 'LA', 'LL', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
      this.eNames = names;
      // + three uniform-field "leads" giving the heart dipole vector (VCG X,Y,Z)
      // + optionally limb leads I and II from a bounded-torso lead field
      const TF = this.P.torsoField !== undefined ? this.P.torsoField : DEFAULT_TORSO;
      const tE = names.length + 3 + (TF || this.P.limbTorso2 ? 2 : 0), nT = this.P.chestTorsoT > 0 && !this.P.chestTorso ? 9 : 0;   // (chestTorsoT: the 9 electrodes again, from the solved torso)
      const NE = tE + nT + (this.P.cavityWindow > 0 ? 1 : 0);   // (+ a virtual electrode in the LV cavity)
      let tfSample = null, tfScale = 1, tfMean = null;
      if (TF) {
        if (!TF._I) { TF._I = decode(TF.I, Float32Array); TF._II = decode(TF.II, Float32Array); }
        const [nx, ny, nz] = TF.dims, o = TF.origin, th = TF.h;
        // trilinear sample of a lead's gradient field at a torso-frame point
        tfSample = (F, p) => {
          const fx = (p[0] - o[0]) / th, fy = (p[1] - o[1]) / th, fz = (p[2] - o[2]) / th;
          const i0 = Math.max(0, Math.min(nx - 2, Math.floor(fx))), j0 = Math.max(0, Math.min(ny - 2, Math.floor(fy))), k0 = Math.max(0, Math.min(nz - 2, Math.floor(fz)));
          const tx = Math.min(1, Math.max(0, fx - i0)), ty = Math.min(1, Math.max(0, fy - j0)), tz = Math.min(1, Math.max(0, fz - k0));
          const out = [0, 0, 0];
          for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let e = 0; e < 2; e++) {
            const wgt = (a ? tx : 1 - tx) * (b ? ty : 1 - ty) * (e ? tz : 1 - tz);
            const q = 3 * (((i0 + a) * ny + (j0 + b)) * nz + (k0 + e));
            out[0] += wgt * F[q]; out[1] += wgt * F[q + 1]; out[2] += wgt * F[q + 2];
          }
          return out;
        };
        // scale so lead I has the same mean sensitivity over the heart as the
        // uniform-field (Einthoven) model; lead II keeps its relative length
        let sum = 0, cnt = 0;
        for (let c = 0; c < n; c += 7) { if (!this.kind[c]) continue; const v = tfSample(TF._I, this.toTorso(A.p(c))); sum += Math.hypot(v[0], v[1], v[2]); cnt++; }
        tfScale = 1e-4 / (sum / cnt);
        this.torsoLimb = true;
        // heart-averaged lead vectors of leads I and II (torso frame, lead I = unit length): Burger's triangle
        const mI = [0, 0, 0], mII = [0, 0, 0];
        for (let c = 0; c < n; c += 7) { if (this.kind[c] !== KIND.VENT) continue; const p = this.toTorso(A.p(c)); const a = tfSample(TF._I, p), b = tfSample(TF._II, p); for (let d = 0; d < 3; d++) { mI[d] += a[d]; mII[d] += b[d]; } }
        const lI = len(mI);
        // heart-averaged (uniform) torso lead vectors, blended into the per-cell field by torsoUniform
        let nv = 0; for (let c = 0; c < n; c += 7) if (this.kind[c] === KIND.VENT) nv++;
        tfMean = [mul(mI, 1 / nv), mul(mII, 1 / nv)];
        this.limbLeadVectors = { I: mul(mI, 1 / lI), II: mul(mII, 1 / lI) };
        // torso part of the limb leads per unit heart vector (as the forward model sums it), for the lead display
        this.limbTorsoVec = { I: mul(tfMean[0], tfScale / 1e-4), II: mul(tfMean[1], tfScale / 1e-4) };
      }
      const W = new Float32Array(n * NE);
      const E = names.map((k) => this.electrodes[k]);
      const R = this.rot;
      const axes = [0, 1, 2].map((j) => [R[j], R[3 + j], R[6 + j]]);   // columns of R
      // Brody effect: the highly conductive cavity blood amplifies radial
      // (transmural) ventricular sources relative to tangential ones. Model the
      // effective source as −(I + B·r̂r̂ᵀ)∇Vm, r̂ = local transmural direction.
      const B = this.P.brody || 0;
      const rhat = new Float32Array(3 * n);
      if (B) for (let c = 0; c < n; c++) {
        if (this.kind[c] !== KIND.VENT) continue;
        const i = A.ii[c], j = A.jj[c], k = A.kk[c], g = [0, 0, 0];
        for (let a = 0; a < 3; a++) {
          const o = [a === 0, a === 1, a === 2].map(Number);
          const p1 = A.at(i + o[0], j + o[1], k + o[2]), m1 = A.at(i - o[0], j - o[1], k - o[2]);
          const tp = p1 >= 0 && A.tm[p1] >= 0 ? A.tm[p1] : null, tq = m1 >= 0 && A.tm[m1] >= 0 ? A.tm[m1] : null;
          g[a] = tp !== null && tq !== null ? (tp - tq) / 2 : tp !== null ? tp - A.tm[c] : tq !== null ? A.tm[c] - tq : 0;
        }
        const gl = Math.hypot(g[0], g[1], g[2]);
        if (gl < 0.03) continue;                                   // mid-septum etc.: no defined radial direction
        for (let d = 0; d < 3; d++) rhat[3 * c + d] = (R[3 * d] * g[0] + R[3 * d + 1] * g[1] + R[3 * d + 2] * g[2]) / gl;   // torso frame
      }
      // Intracellular conductivity is anisotropic: σi = σt·I + (σl − σt)·f fᵀ
      // (f = fibre direction), so the source −σi∇Vm is stronger for gradients
      // along fibres than across them. Normalised by the mean diagonal so the
      // average source strength is unchanged; only the directional balance moves.
      const kap = this.P.sigmaRatio || 1, aniso = kap - 1, anorm = 1 / (1 + aniso / 3);
      const fb = A.fiber, fwd = new Float32Array(3 * n);
      if (aniso) for (let c = 0; c < n; c++) {
        if (this.kind[c] !== KIND.VENT) continue;
        const f = [fb[3 * c], fb[3 * c + 1], fb[3 * c + 2]], fl = Math.hypot(f[0], f[1], f[2]) || 1;
        for (let d = 0; d < 3; d++) fwd[3 * c + d] = (R[3 * d] * f[0] + R[3 * d + 1] * f[1] + R[3 * d + 2] * f[2]) / fl;   // torso frame
      }
      // chestTorso: the electrodes' local (near-field) potentials from a solved torso
      // volume conductor (tools/torso_v2.py: lungs, cavity blood; reciprocity potentials
      // psi_e, lead field grad psi_e) instead of the point-source 1/r formula. The
      // heart-vector part of the chest leads and the limb leads are unchanged.
      let tv2 = null;
      const T2 = this.P.chestTorso || this.P.limbTorso2 || this.P.chestTorsoT > 0 ? (this.P.torsoV2 || DEFAULT_TORSO2) : null;
      if (T2) {
        const [nx, ny, nz] = T2.dims, o = T2.origin, th = T2.h;
        const psi = names.map((k) => { if (k === T2.ref || !T2.psi[k]) return null; const a = decode(T2.psi[k], Int16Array), f = new Float32Array(a.length), s = T2.scale[k]; for (let i = 0; i < a.length; i++) f[i] = a[i] * s; return f; });
        const grad = (e, p) => {                               // gradient of the trilinear interpolant
          const F = psi[e]; if (!F) return [0, 0, 0];
          const fx = (p[0] - o[0]) / th, fy = (p[1] - o[1]) / th, fz = (p[2] - o[2]) / th;
          const i0 = Math.max(0, Math.min(nx - 2, Math.floor(fx))), j0 = Math.max(0, Math.min(ny - 2, Math.floor(fy))), k0 = Math.max(0, Math.min(nz - 2, Math.floor(fz)));
          const tx = Math.min(1, Math.max(0, fx - i0)), ty = Math.min(1, Math.max(0, fy - j0)), tz = Math.min(1, Math.max(0, fz - k0));
          const v = (a, b, c) => F[((i0 + a) * ny + (j0 + b)) * nz + (k0 + c)];
          let gx = 0, gy = 0, gz = 0;
          for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) gx += (v(1, b, c) - v(0, b, c)) * (b ? ty : 1 - ty) * (c ? tz : 1 - tz);
          for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) gy += (v(a, 1, c) - v(a, 0, c)) * (a ? tx : 1 - tx) * (c ? tz : 1 - tz);
          for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) gz += (v(a, b, 1) - v(a, b, 0)) * (a ? tx : 1 - tx) * (b ? ty : 1 - ty);
          return [gx / th, gy / th, gz / th];
        };
        // scale: mean |grad psi_V2| over the ventricles matches the point-source 1/r² near field (keeps the chest gains meaningful)
        let gs = 0, rs = 0; const eV2 = names.indexOf('V2'), hasV2 = !!(T2.psi.V2);
        for (let c = 0; c < n; c += 5) { if (this.kind[c] !== KIND.VENT) continue; const m = this.toTorso(A.p(c)); const gv = grad(eV2, m); gs += Math.hypot(gv[0], gv[1], gv[2]); const r = sub(E[eV2], m); rs += 1 / dot(r, r); }
        if (!hasV2 && T2.chestScale) { gs = 1; rs = T2.chestScale; }   // (the bundled field has no V2: the scale of its solve is stored)
        tv2 = { grad, scale: gs ? rs / gs : 0, chest: !!this.P.chestTorso && gs > 0, chestT: nT && gs > 0 ? tE : 0 };
        this.torsoTE = tv2.chestT;
        if (this.P.limbTorso2) {   // limb leads from the solved torso: same normalisation as the cylinder field (mean |lead I| over the heart = 1e-4)
          const eLA = names.indexOf('LA'), eLL = names.indexOf('LL'); let sl = 0, cl = 0;
          for (let c = 0; c < n; c += 7) { if (!this.kind[c]) continue; const gv = grad(eLA, this.toTorso(A.p(c))); sl += Math.hypot(gv[0], gv[1], gv[2]); cl++; }
          tv2.limb = { eLA, eLL, scale: 1e-4 / (sl / cl) };
          this.torsoLimb = true;
          // heart-averaged lead vectors (lead display; same conventions as the cylinder field)
          const mI = [0, 0, 0], mII = [0, 0, 0]; let nv = 0;
          for (let c = 0; c < n; c += 7) { if (this.kind[c] !== KIND.VENT) continue; const p = this.toTorso(A.p(c)), a = grad(eLA, p), b = grad(eLL, p); for (let d = 0; d < 3; d++) { mI[d] += a[d]; mII[d] += b[d]; } nv++; }
          const lI = len(mI);
          this.limbLeadVectors = { I: mul(mI, 1 / lI), II: mul(mII, 1 / lI) };
          this.limbTorsoVec = { I: mul(mI, tv2.limb.scale / nv / 1e-4), II: mul(mII, tv2.limb.scale / nv / 1e-4) };
        }
      }
      let cav = null;
      if (this.P.cavityWindow > 0) {
        const cp = [0, 0, 0]; let nc = 0;
        for (let c = 0; c < n; c++) if (this.kind[c] === KIND.VENT && A.label[c] === LAB.LV && (A.endo[c] & (1 << LAB.LV))) { const p = this.toTorso(A.p(c)); cp[0] += p[0]; cp[1] += p[1]; cp[2] += p[2]; nc++; }
        cav = { e: NE - 1, p: mul(cp, 1 / nc) }; this.cavityE = NE - 1; this.cavityPoint = cav.p;
      }
      this._lw = { TF, tfSample, tfScale, tfMean, E, axes, B, rhat, aniso, anorm, fwd, NE, tv2, cav };
      const cc = new Float64Array(NE);
      for (let c = 0; c < n; c++) {
        const kc = this.kind[c]; if (!kc) continue;
        const i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (let a = 0; a < 3; a++) {
          const w = A.at(i + (a === 0), j + (a === 1), k + (a === 2));
          if (w < 0 || this.kind[w] !== kc) continue;
          this.pairCoef(c, w, a, cc);
          for (let e = 0; e < NE; e++) { W[w * NE + e] += cc[e]; W[c * NE + e] -= cc[e]; }
        }
      }
      this.W = W; this.NE = NE;
    }

    // Lead-field coefficient of the voxel pair (c, w = c + axis a): the pair
    // adds out[e]·(Vm_w − Vm_c) to lead e (summation by parts of −σi∇Vm·∇L).
    pairCoef(c, w, a, out) {
      const A = this.A, h = A.h, kc = this.kind[c];
      const { TF, tfSample, tfScale, tfMean, E, axes, B, rhat, aniso, anorm, fwd, tv2, cav } = this._lw;
      let sc = kc === KIND.VENT ? (aniso ? anorm : 1) * this.P.ventSourceGain : this.P.atrialSourceGain;
      // hypertrophied myocytes carry more intracellular current (source
      // strength ∝ conductance); scaling the pair keeps uniform plateaus silent
      if (kc === KIND.VENT && (this.P.lvSourceGain !== 1 || this.P.rvSourceGain !== 1)) {
        const g = (x) => (A.label[x] === LAB.RV ? this.P.rvSourceGain : this.P.lvSourceGain);
        sc *= Math.sqrt(g(c) * g(w));
      }
      const m = this.toTorso(lerp(A.p(c), A.p(w), 0.5));   // pair midpoint, torso frame
      let ex = axes[a];                                       // pair direction, torso frame
      // The heart turns in the chest by its apex swinging about the base, so the
      // atria (at the base) turn less than the ventricles: atrial source
      // directions are turned back by atrialFrontalRot in the frontal plane.
      if (kc !== KIND.VENT && this.P.atrialFrontalRot) {
        const al = this.P.atrialFrontalRot * Math.PI / 180, ca = Math.cos(al), sa = Math.sin(al);
        ex = [ca * ex[0] - sa * ex[1], sa * ex[0] + ca * ex[1], ex[2]];
      }
      // midpoint radial direction and its component along the pair
      const rr = [0.5 * (rhat[3 * c] + rhat[3 * w]), 0.5 * (rhat[3 * c + 1] + rhat[3 * w + 1]), 0.5 * (rhat[3 * c + 2] + rhat[3 * w + 2])];
      let Bp = B;
      if (B && this.P.brodyFade > 0) { const d = 0.5 * (Math.max(0, A.tm[c]) + Math.max(0, A.tm[w])); Bp = B * Math.exp(-d / this.P.brodyFade); }
      const re = Bp * (rr[0] * ex[0] + rr[1] * ex[1] + rr[2] * ex[2]);
      // pair-midpoint fibre (sign-aligned average), and its component along the pair
      let ff = [0, 0, 0], fe = 0;
      if (aniso && kc === KIND.VENT) {
        const sgn = fwd[3 * c] * fwd[3 * w] + fwd[3 * c + 1] * fwd[3 * w + 1] + fwd[3 * c + 2] * fwd[3 * w + 2] < 0 ? -1 : 1;
        ff = [fwd[3 * c] + sgn * fwd[3 * w], fwd[3 * c + 1] + sgn * fwd[3 * w + 1], fwd[3 * c + 2] + sgn * fwd[3 * w + 2]];
        const fl = Math.hypot(ff[0], ff[1], ff[2]) || 1; ff = ff.map((v) => v / fl);
        fe = aniso * (ff[0] * ex[0] + ff[1] * ex[1] + ff[2] * ex[2]);
      }
      for (let d = 0; d < 3; d++) {                           // VCG: uniform lead fields
        const cc = 1e-4 * h * h * sc * (ex[d] + re * rr[d] + fe * ff[d]);
        out[9 + d] = cc;
      }
      // limb leads see the heart turned a further limbRotation degrees about the
      // AP axis (+ = more vertical), applied to source directions only
      let lex = ex, lff = ff, lrr = rr;
      // (ventricles only: the atrial P-wave calibration already has its own atrialFrontalRot)
      if ((TF || (tv2 && tv2.limb)) && this.P.limbRotation && kc === KIND.VENT) {
        const th = -this.P.limbRotation * Math.PI / 180, c = Math.cos(th), s = Math.sin(th);
        const rot = (v) => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
        lex = rot(ex); lff = rot(ff); lrr = rot(rr);
      }
      if (tv2 && tv2.limb) for (let q = 0; q < 2; q++) {      // solved-torso limb leads I (LA−RA), II (LL−RA)
        const G = tv2.grad(q ? tv2.limb.eLL : tv2.limb.eLA, m), k2 = kc !== KIND.VENT ? this.P.atrialLimbGain : 1;
        out[12 + q] = k2 * tv2.limb.scale * h * h * sc * ((G[0] * lex[0] + G[1] * lex[1] + G[2] * lex[2]) + re * (G[0] * lrr[0] + G[1] * lrr[1] + G[2] * lrr[2]) + fe * (G[0] * lff[0] + G[1] * lff[1] + G[2] * lff[2]));
      } else if (TF) for (let q = 0; q < 2; q++) {                    // bounded-torso limb leads I, II
        let Lv = tfSample(q ? TF._II : TF._I, m);
        const u = this.P.torsoUniform;
        if (u) Lv = [0, 1, 2].map((d) => (1 - u) * Lv[d] + u * tfMean[q][d]);
        if (q && kc !== KIND.VENT) Lv = Lv.map((x) => x * this.P.atrialTorsoII / this.P.torsoIIGain);   // torsoIIGain shortens lead II for ventricular sources only
        const cc = tfScale * h * h * sc * ((Lv[0] * lex[0] + Lv[1] * lex[1] + Lv[2] * lex[2]) + re * (Lv[0] * lrr[0] + Lv[1] * lrr[1] + Lv[2] * lrr[2]) + fe * (Lv[0] * lff[0] + Lv[1] * lff[1] + Lv[2] * lff[2]));
        out[12 + q] = cc;
      }
      if (tv2 && tv2.chestT) for (let e = 0; e < 9; e++) {     // chestTorsoT: the electrodes again, from the solved torso (ST-T of the chest leads)
        const G = tv2.grad(e, m);
        out[tv2.chestT + e] = tv2.scale * h * h * sc * ((G[0] * ex[0] + G[1] * ex[1] + G[2] * ex[2]) + re * (G[0] * rr[0] + G[1] * rr[1] + G[2] * rr[2]) + fe * (G[0] * ff[0] + G[1] * ff[1] + G[2] * ff[2]));
      }
      if (tv2 && tv2.chest) {                                 // torso lead fields for the electrode potentials
        for (let e = 0; e < 9; e++) {
          const G = tv2.grad(e, m);
          out[e] = tv2.scale * h * h * sc * ((G[0] * ex[0] + G[1] * ex[1] + G[2] * ex[2]) + re * (G[0] * rr[0] + G[1] * rr[1] + G[2] * rr[2]) + fe * (G[0] * ff[0] + G[1] * ff[1] + G[2] * ff[2]));
        }
        return;
      }
      if (cav) {                                              // virtual electrode in the LV cavity (point-source field)
        const rx = cav.p[0] - m[0], ry = cav.p[1] - m[1], rz = cav.p[2] - m[2], r = Math.max(4, Math.sqrt(rx * rx + ry * ry + rz * rz));
        out[cav.e] = h * h * sc * ((rx * ex[0] + ry * ex[1] + rz * ex[2]) + re * (rx * rr[0] + ry * rr[1] + rz * rr[2]) + fe * (rx * ff[0] + ry * ff[1] + rz * ff[2])) / (r * r * r);
      }
      for (let e = 0; e < 9; e++) {
        const rx = E[e][0] - m[0], ry = E[e][1] - m[1], rz = E[e][2] - m[2];
        const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
        const cc = h * h * sc * ((rx * ex[0] + ry * ex[1] + rz * ex[2]) + re * (rx * rr[0] + ry * rr[1] + rz * rr[2]) + fe * (rx * ff[0] + ry * ff[1] + rz * ff[2])) / (r * r * r);
        out[e] = cc;
      }
    }
  }

  // ST elevation of a transmural (not reperfused) infarct: maximal over the
  // first hours, still clear at 12 h, partly resolved at 2 days and back to
  // baseline within about two weeks (log-time interpolation)
  const ST_RESIDUAL = [[1, 1], [4, 0.95], [12, 0.8], [48, 0.45], [168, 0.15], [360, 0]];
  function stResidual(h) {
    if (h <= ST_RESIDUAL[0][0]) return 1;
    for (let i = 1; i < ST_RESIDUAL.length; i++) if (h <= ST_RESIDUAL[i][0]) {
      const [h0, v0] = ST_RESIDUAL[i - 1], [h1, v1] = ST_RESIDUAL[i];
      return v0 + (v1 - v0) * Math.log(h / h0) / Math.log(h1 / h0);
    }
    return 0;
  }

  // ---------------------------------------------------------------------------
  // Simulation: event-driven cellular automaton with per-cell action potentials
  // ---------------------------------------------------------------------------
  //
  // Each cell is in one of three phases, derived from its last activation time:
  //   RESTING (0)       — excitable, Vm = Vrest
  //   DEPOLARIZED (1)   — upstroke + plateau (absolutely refractory)
  //   REPOLARIZING (2)  — phase 3 back to rest (relatively refractory)
  // When a cell activates at time ta it schedules arrival at each neighbour j
  // at ta + τ_ij · f(DI_j), where τ_ij = distance / anisotropic CV and f()
  // slows conduction into incompletely recovered tissue (CV restitution).
  // Arrivals are kept in a 1-ms bucket queue with exact (sub-ms) times, so the
  // activation sequence matches an eikonal solution on the tissue graph and is
  // independent of the integration step.
  const PHASE = { REST: 0, DEP: 1, REP: 2 };
  const RING = 8192;
  const HRING = 2048;   // repolarisation histogram ring (ms): ≥ longest APD + window
  const FLAT = 100;     // piece/event id: flat plateau after the APD (convolution path); FLAT + 1: end
  const NOTCH = 110, NOTCH_END = 111;   // piece/event id: an early notch before the plateau (hypothermia; NOTCH + 2 its recovering half), and its end
  const REP_SEG = 8;  // straight segments per repolarisation (ECG running sums)  // ms horizon of the arrival queue

  class Sim {
    constructor(model, opts = {}) {
      this.M = model; this.P = model.P;
      const N = model.nCells;
      this.N = N;
      this.rand = rng(opts.seed || 1); this.seed = opts.seed || 1;
      this.t = 0;
      this.tAct = new Float64Array(N).fill(-1e9);
      this.apd = new Float32Array(N);
      this.refEnd = new Float64Array(N).fill(-1e9);  // end of effective refractory period
      this.repEnd = new Float64Array(N).fill(-1e9);  // end of APD
      this.arrive = new Float64Array(N).fill(Infinity);
      this.blocked = new Uint8Array(N);
      this.cvMul = new Float32Array(N).fill(1);       // >1 slows conduction (ischaemia)
      this.cvElec = new Float32Array(N).fill(1);      // >1 slows conduction (electrolytes, hypothermia: setElectrolyte)
      this.notchN = new Float32Array(N); this.notchMs = new Float32Array(N); this.notchMin = new Float32Array(N);   // an early notch: deepest at notchMin, dome back by notchMs (hypothermia's J wave)
      this.buckets = Array.from({ length: RING }, () => []);
      this._assignParams();
      if (!opts.noMemory && this.P.electrotonicK > 0) this._electrotonicMemory();
      this.apdMax0 = this.apdMax.slice(); this.vAmp0 = this.vAmp.slice();               // healthy values, restored when ischemia changes
      this.vRest0 = this.vRest.slice();
      this.pDecl = new Float32Array(N).fill(this.P.plateauDecline);                       // per-cell plateau slope (Brugada: delayed dome)
      this._apdBase = this.apdMax0.slice(); this._vAmpBase = this.vAmp0.slice();           // before pericarditis / Brugada
      this.pericarditis = false; this.brugada = false;
      this.insults = []; this.ischemiaHours = 0; this._ischCells = new Set(); this._nextInsult = 1;
      // ECG bookkeeping. Cells in upstroke or repolarisation are summed
      // explicitly ("dynamic" list); cells on the plateau have Vm linear in t
      // and are folded into two running sums per electrode (see _ecg).
      this.dyn = new Int32Array(N); this.nDyn = 0; this.dynPos = new Int32Array(N).fill(-1);
      this.piece = new Uint8Array(N);                 // current linear piece: 0 none, 1 plateau, 2+j repolarisation segment j
      this.pk0 = new Float64Array(N); this.pk1 = new Float64Array(N);
      this.gen = new Uint32Array(N);                  // activation counter (stale-event guard)
      // repolarisation by convolution: each cell adds W·a once at its repolarisation
      // start τ (histogram per kernel); every step convolves with the fixed smoothstep
      this.hTau = new Int32Array(N).fill(-1e9); this.hAmp = new Float32Array(N); this.hKer = new Uint8Array(N);
      this.H = [new Float64Array(HRING * model.NE), new Float64Array(HRING * model.NE), new Float64Array(HRING * model.NE)];   // [ventricular, atrial, atrial at fast rates]
      const ker = (w) => Float64Array.from({ length: w }, (_, x) => { const u = x / w; return u * u * (3 - 2 * u); });
      this.K = [ker(Math.round(this.P.repWVent)), ker(Math.round(this.P.repWAtrial)), ker(Math.round(this.P.repWAtrialFast || this.P.repWAtrial))];
      this._kerVent0 = this.K[0];
      this.tbuckets = Array.from({ length: RING }, () => []);
      this.W = model.W;                                  // lead weights (copied when necrosis uncouples tissue)
      this.S0 = new Float64Array(model.NE); this.S1 = new Float64Array(model.NE);
      this.leadsLatest = new Float32Array(12);
      this.listeners = [];
      this.pacemakers = []; this.drivers = [];
      this.setRate(this.P.sinusRate);
      // Subsidiary pacemakers are source-dependent: each takes over only when
      // conduction from above it is interrupted, never because the sinus rate
      // is merely slow.
      //   junctional  — sinus node blocked/arrested, or block within the AV node
      //   ventricular — block below the AV node (His bundle, or both bundle branches)
      const anyBlocked = (ids) => ids.some((c) => this.blocked[c]);
      const M = model, cs = M.csSegments;
      // (escapePartial, the simulator's setting (setEscapeArming): a partial AV node or His block arms them too, as it would:
      // an escape pacemaker fires whenever nothing has reached it for one of its cycles. Training keeps them for complete block)
      const gated = (ids) => ids.some((c) => this.gates.has(c));
      this._addPacemaker(M.junctionalCell, 60000 / this.P.junctionalRate, 'junctional',
        () => this.blocked[M.sanCell] || this.sinusArrest || (this.t < this.sinusPauseUntil && this.pauseEscape !== false) || anyBlocked(M.avn),
        () => gated(M.avn));
      // Conduction to the ventricles is lost with His block or block of every
      // ventricular route: RBB plus LBB, or RBB plus both left fascicles.
      const allDistal = () => anyBlocked(cs.RBB) && (anyBlocked(cs.LBB) || (anyBlocked(cs.LAF) && anyBlocked(cs.LPF)));
      this._addPacemaker(M.ventEscapeCell, 60000 / this.P.ventEscapeRate, 'ventricular',
        () => anyBlocked(cs.HIS) || (anyBlocked(cs.LBB) && anyBlocked(cs.RBB)),
        () => gated(M.avn) || gated(cs.HIS));
      // idioventricular pacemaker in the LV Purkinje network, below every blockable segment
      this._addPacemaker(M.idioCell, 60000 / this.P.idioventricularRate, 'idioventricular',
        () => allDistal() && anyBlocked(cs.LPF));
      // beat bookkeeping for interval measurement
      this.log = { atrial: [], vent: [] };
      this.blockLog = [];  // impulses stopped by a fixed-ratio/intermittent block {t, at}
      this.fireLog = [];   // spontaneous pacemaker discharges {name, t}
      this.stimLog = [];   // external stimuli {t, cell, kind, captured}
      this.blocks = {};    // active conduction blocks by structure: {SAN, AVN, HIS, LBB, RBB, LAF, LPF}
      this.gates = new Map();   // cell -> {mode, n, count}: fixed-ratio / pattern conduction
      this.sinusPauseUntil = -1; this.saExit = null; this.avnBlockMul = 1;
      this._curA = null; this._curV = null;
    }

    _assignParams() {
      const M = this.M, P = this.P, A = M.A, N = this.N;
      this.apdMax = new Float32Array(N); this.vRest = new Float32Array(N).fill(P.vRest);
      this.vAmp = new Float32Array(N).fill(P.vAmp); this.repW = new Float32Array(N);
      this.cvK = new Float32Array(N); this.cvTau = new Float32Array(N).fill(P.cvRestTau);
      this.erpExtra = new Float32Array(N);
      for (let c = 0; c < N; c++) {
        const k = M.kind[c];
        let apd = 0;
        if (k === KIND.VENT) {
          // APD heterogeneity: endocardium > epicardium (tm), base > apex (zuvc)
          const tm = A.tm[c], zz = A.zuvc[c] < 0 ? 0.5 : A.zuvc[c];
          // hypertrophy "strain": the transmural repolarisation gradient
          // reverses (epicardium repolarises last), inverting the T wave
          const strain = A.label[c] === LAB.RV ? P.rvStrain : P.lvStrain;
          apd = P.apdVent + P.apdVentEndoExtra * (1 - 2 * strain) * (0.5 - tm) + P.apdVentApexExtra * (0.5 - zz);
          if (A.label[c] === LAB.RV) apd += P.apdRVoffset;
          this.repW[c] = P.repWVent;
        } else if (k === KIND.ATRIAL) { apd = P.apdAtrial; this.repW[c] = P.repWAtrial; }
        else if (k === KIND.PURK || k === KIND.BUNDLE || k === KIND.HIS) {
          // His–Purkinje refractoriness: right bundle longest (classic RBBB aberrancy)
          apd = M.seg[c] === SEG.RBB ? P.apdRBB : k === KIND.PURK ? P.apdPurk : P.apdBundle;
          this.repW[c] = P.repWVent;
        }
        else if (k === KIND.AVN) { apd = P.apdAVN; this.repW[c] = P.repWAVN; this.erpExtra[c] = P.avnErpExtra; }
        this.apdMax[c] = apd;
        this.cvK[c] = k === KIND.AVN ? P.avnCvRestK : P.cvRestK;
        if (k === KIND.AVN) this.cvTau[c] = P.avnCvRestTau;
      }
    }

    // Electrotonic modulation of repolarisation ("cardiac memory"): in the
    // intact heart APD is shorter where activation is later, so repolarisation
    // is more synchronous and the T wave concordant with the QRS. We record
    // the activation map of one reference sinus beat and set
    //   APDmax_i -= κ · (AT_i − mean AT).
    // Abnormal activation later (BBB, ectopy, pacing) keeps this sinus-tuned
    // map, so secondary (discordant) T-wave changes emerge on their own.
    _electrotonicMemory() {
      // the reference beat depends only on the model: compute once, reuse for every Sim (Reset)
      const memo = this.M._memory;
      if (memo) { this.refAT = memo.refAT; for (let c = 0; c < memo.refAT.length; c++) if (memo.refAT[c] >= 0) this.apdMax[c] -= memo.delta[c]; return; }
      const ref = new Sim(this.M, { noMemory: true, seed: 1 });
      ref.run(Math.ceil(60000 / this.P.sinusRate) + 450);
      const vb = ref.log.vent[0];
      if (!vb) return;
      const M = this.M, k = this.P.electrotonicK;
      let sum = 0, n = 0;
      for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.VENT && ref.tAct[c] >= vb.on) { sum += ref.tAct[c] - vb.on; n++; }
      const mean = sum / n;
      this.refAT = new Float32Array(M.nVox).fill(-1);
      for (let c = 0; c < M.nVox; c++) {
        if (M.kind[c] !== KIND.VENT || ref.tAct[c] < vb.on) continue;
        const at = ref.tAct[c] - vb.on;
        this.refAT[c] = at;
        this.apdMax[c] -= k * (at - mean);
      }
      const delta = new Float32Array(M.nVox);
      for (let c = 0; c < M.nVox; c++) if (this.refAT[c] >= 0) delta[c] = k * (this.refAT[c] - mean);
      M._memory = { refAT: this.refAT, delta };
    }

    // armedPartial: the partial-block condition, used with escapePartial (the simulator's setEscapeArming)
    _addPacemaker(cell, cl, name, armed = null, armedPartial = null) {
      // subsidiary pacemakers start their cycle at t=0 (they only escape if not overdriven)
      this.tAct[cell] = 0; this.repEnd[cell] = 0; this.refEnd[cell] = 0;
      this.pacemakers.push({ cell, cl, name, armed, armedPartial });
    }
    // The sinus-rate control stands in for autonomic tone: vagal tone slows the
    // sinus node and AV node together, sympathetic tone speeds both, so PR
    // shortens in sinus tachycardia and lengthens in sinus bradycardia.
    // respiratory sinus arrhythmia: opts { amp: fraction of the cycle (0.15–0.2), period: one breath (ms) }; null turns it off
    setSinusArrhythmia(opts) {
      this.sinusArr = opts && opts.amp > 0 ? { amp: Math.min(0.35, opts.amp), period: opts.period || 5000, t0: this.t } : null;
    }
    // escape pacemaker rates (bpm; 0: that escape does not fire at all). Ventricular sets both ventricular escape foci
    // (below the His bundle and in the left posterior Purkinje network). Each still takes over only when conduction from
    // above it is interrupted; the rate sets how fast it then goes (accelerated junctional, accelerated idioventricular)
    // the escapes with a partial AV node or His block (graded, Mobitz, 2:1): armed (true, the simulator) or only with complete
    // block (false, the default: Training)
    setEscapeArming(partial) { this.escapePartial = !!partial; }
    setEscapeRates({ junctional, ventricular } = {}) {
      this.escapeRates = { ...(this.escapeRates || {}) };
      if (junctional !== undefined) this.escapeRates.junctional = junctional;
      if (ventricular !== undefined) this.escapeRates.ventricular = ventricular;
      const cl = (r) => (r > 0 ? 60000 / r : 0);
      for (const pm of this.pacemakers) {
        if (pm.name === 'junctional' && this.escapeRates.junctional !== undefined) pm.cl = cl(this.escapeRates.junctional);
        if ((pm.name === 'ventricular' || pm.name === 'idioventricular') && this.escapeRates.ventricular !== undefined) pm.cl = cl(this.escapeRates.ventricular);
      }
    }
    // an implanted pacemaker (src/device.js): cfg { mode, aLead, vLead, ... } (Device settings), or null to remove it
    setDevice(cfg) { this.device = null; this.deviceCfg = cfg ? { ...cfg } : null; this.deviceTemp = null; }
    // the patient's actions (the Device clinic): walking (0–1, the rate-responsive sensor's activity) and a provocation
    // ('arm': pressing the palms together, 'cough': a deep breath and cough) for ms milliseconds: src/device.js reads them
    setDeviceActivity(x) { this.deviceActivity = Math.max(0, Math.min(1, +x || 0)); }
    setDeviceProvoke(kind, ms) { this.deviceProvoke = kind ? { kind, until: this.t + (ms || 6000) } : null; }
    // the programmer's tests: temporary settings (test mode, rate, output), or null to return to the programmed ones
    setDeviceTemp(changes) {
      if (!this.deviceCfg) return;
      const prev = this.deviceTemp; this.deviceTemp = changes ? JSON.parse(JSON.stringify(changes)) : null;
      if (!this.device) return;
      if (this.deviceTemp) this.device.program(this.deviceTemp);
      else if (prev) {
        const base = { ...JSON.parse(JSON.stringify(this.device.constructor.NOMINAL)), ...this.deviceCfg }, back = {};
        for (const k of Object.keys(prev)) back[k] = base[k];
        this.device.program(JSON.parse(JSON.stringify(back)));
      }
    }
    // the programmer's Program button: new settings for the implanted device, kept if the device is rebuilt
    setDeviceProgram(changes) {
      if (!this.deviceCfg) return;
      const c = JSON.parse(JSON.stringify(changes));
      Object.assign(this.deviceCfg, c); if (this.device) this.device.program(c);
    }
    _makeDevice() {
      const D = typeof ECGDevice !== 'undefined' ? ECGDevice : (typeof self !== 'undefined' && self.ECGDevice) || (typeof require === 'function' ? require('./device.js') : null);
      if (!D) { this.deviceCfg = null; return; }
      this.device = new D(this, this.deviceCfg);
      if (this.deviceTemp) this.device.program(JSON.parse(JSON.stringify(this.deviceTemp)));
    }
    setRate(bpm) {
      this.sinusBpm = bpm;
      this._avnTone = Math.pow(72 / bpm, this.P.avnToneExp);
      this._avnToneCv = bpm > 72 && this.P.avnToneExpTachy ? Math.max(this._avnTone, Math.pow(72 / Math.min(bpm, this.P.avnToneTachyMax), this.P.avnToneExpTachy)) : this._avnTone;   // (no further than at avnToneTachyMax/min: the ventricles must have recovered)
      this._applyAvn();
      const cl = 60000 / bpm * (1 + this.P.ischSanSlow * (this._sanIschemia || 0));   // SA-node ischaemia slows the sinus rate
      const pm = this.pacemakers.find((p) => p.name === 'sinus');
      if (pm) pm.cl = cl; else this.pacemakers.unshift({ cell: this.M.sanCell, cl, name: 'sinus' });
    }

    // ---- Conduction blocks ---------------------------------------------------
    // Block types by structure (the UI offers the ones listed for each site):
    //   SAN: 'sa-exit' (2nd-degree SA exit block, n:n−1), 'pause' (one sinus pause), 'pauses' (recurring), 'arrest'
    //   AVN: 'first' (1st degree), 'wenckebach' (Mobitz I), 'two-to-one', 'complete'
    //   HIS: 'mobitz2' (infranodal intermittent, n:n−1), 'complete'
    //   LBB, RBB, LAF, LPF: 'complete'
    setBlock(site, type, opts = {}) {
      const M = this.M, P = this.P, cs = M.csSegments;
      const cells = site === 'SAN' ? [M.sanCell] : site === 'AVN' ? M.avn : cs[site];
      // clear what this site had
      for (const c of cells) { this.blocked[c] = 0; this.gates.delete(c); if (site !== 'AVN' && site !== 'SAN') this.cvMul[c] = 1; }
      if (site === 'SAN') { this.saExit = null; this.sinusArrest = false; this.sinusPauseUntil = -1; this.sinusPauses = null; }
      if (site === 'AVN') { this.avnBlockMul = 1; for (const c of M.avn) { this.erpExtra[c] = P.avnErpExtra; this.cvK[c] = P.avnCvRestK; this.cvTau[c] = P.avnCvRestTau; } }
      delete this.blocks[site];
      if (site === M.lsfTie) for (const c of cs.LSF) { this.blocked[c] = 0; this.cvMul[c] = 1; }
      if (!type) { this._applyAvn(); return; }
      this.blocks[site] = { type, ...opts };
      const gate = (cell, mode, n) => this.gates.set(cell, { mode, n, count: 0, site });
      if (site === 'SAN') {
        if (type === 'sa-exit') this.saExit = { n: opts.n || 3, count: 0 };
        else if (type === 'pause') { this.sinusPauseUntil = this.t + (opts.ms || 2800); this.pauseEscape = opts.escape !== false; }   // (escape: false: the junctional escape stays silent too, a pure pause)
        else if (type === 'pauses') { this.sinusPauses = { nextAt: this.t + 1000 + this.rand() * 2000 }; this.pauseEscape = true; }
        else if (type === 'arrest') this.sinusArrest = true;
      } else if (site === 'AVN') {
        if (type === 'first') this.avnBlockMul = P.avnFirstDegreeMul;
        else if (type === 'wenckebach') {
          // Diseased AV node described by its recovery curve: nodal conduction
          // time grows as the recovery time since the previous His activation
          // shortens, and fails below R_eff. Longer conduction leaves less
          // recovery for the next beat, so PR lengthens until a P is blocked.
          this.gates.set(M.avn[0], { mode: 'av-recovery', site: 'AVN', count: 0 });
        } else if (type === 'two-to-one') gate(M.avn[0], 'conduct-1-of', 2);
        else if (type === 'severity') {
          const sv = Math.max(0, Math.min(1, opts.s || 0));
          if (sv >= P.avnSevComplete) for (const c of M.avn) this.blocked[c] = 1;
          else if (sv > 0) this.gates.set(M.avn[0], { mode: 'av-recovery', site: 'AVN', count: 0, s: sv });
        }
        else if (type === 'complete') for (const c of M.avn) this.blocked[c] = 1;
      } else if (site === 'HIS') {
        if (type === 'mobitz2') gate(cs.HIS[1], 'drop-1-of', opts.n || 4);
        else if (type === 'severity') {
          const sv = Math.max(0, Math.min(1, opts.s || 0));
          if (sv >= P.hisSevComplete) for (const c of cs.HIS) this.blocked[c] = 1;
          else if (sv > 0) this.gates.set(cs.HIS[1], { mode: 'his-safety', site: 'HIS', count: 0, s: sv });
        }
        else if (type === 'complete') for (const c of cs.HIS) this.blocked[c] = 1;
      } else if (type === 'complete') for (const c of cells) this.blocked[c] = 1;
      // conduction delay (incomplete block): the bundle/fascicle conducts, slowed by opts.mul
      else if (type === 'delay') for (const c of cells) this.cvMul[c] = opts.mul || P.fascDelayMul;
      if (site === M.lsfTie) {   // septal fibres go with their parent division: blocked, or (lsfTieDelay > 0) slowed by that factor
        const cut = this.blocks[site] && this.blocks[site].type === 'complete';
        for (const c of cs.LSF) { this.blocked[c] = cut && !(P.lsfTieDelay > 0) ? 1 : 0; this.cvMul[c] = cut && P.lsfTieDelay > 0 ? P.lsfTieDelay : 1; }
      }
      this._applyAvn();
    }
    // AF with a rapid ventricular response: sympathetic tone shortens AV-nodal refractoriness, so the node can follow
    // 130–180/min (refractoriness scaled by (100 / rate)^afAvnRvrExp above 100/min; sinus rhythm and slower AF unchanged)
    _afAvnScale() {
      const v = this.arrhythmia && this.arrhythmia.type === 'af' ? this.vResponse : null;
      return v && v > 100 ? Math.pow(100 / v, this.P.afAvnRvrExp) : 1;
    }
    _applyAvn() {
      const tone = this._avnTone || 1;
      for (const c of this.M.avn) {
        this.cvMul[c] = (this._avnToneCv || tone) * (this.avnBlockMul || 1) * (this._avnLae || 1) * (1 + this.P.ischAvnSlow * (this._avnIschemia || 0));
        // nodal refractoriness also follows autonomic tone (vagal lengthens, sympathetic shortens)
        // (AV-nodal ischaemia also lengthens nodal refractoriness: 1st-degree block, Wenckebach)
        if (this.erpExtra) this.erpExtra[c] = this.P.avnErpExtra * tone * (1 + this.P.ischAvnErp * (this._avnIschemia || 0)) * this._afAvnScale();
      }
      // slow pathway: same autonomic coupling, short refractoriness; open only
      // with dual AV-node physiology and no AV-nodal block
      for (const c of this.M.avnSlow || []) {
        this.cvMul[c] = tone * (1 + this.P.ischAvnSlow * (this._avnIschemia || 0));
        if (this.erpExtra) this.erpExtra[c] = this.P.slowPathErpExtra * tone;
        if (this.cvK) this.cvK[c] = this.P.slowPathCvK;
        // (an ischaemic AV node conducts no slow-pathway echoes: inferior MI gives AV block, not AVNRT)
        // (nor during VT/VF: retrograde VA conduction would otherwise start slow-pathway re-entry faster
        // than the VT, which then takes over the ventricles as a narrow-complex tachycardia)
        this.blocked[c] = this.dualAVN && !this.blocks.AVN && !(this._avnIschemia > 0.05) && !this._ventArr ? 0 : 1;
      }
    }
    setDualAVN(on) { this.dualAVN = !!on; this._applyAvn(); }
    // One decision per beat: a site is reached by several converging
    // wavelets within a few ms; they all share the first one's fate.
    _gatePass(g, ta) {
      if (g.lastT !== undefined && ta - g.lastT < 120) return g.last;
      if (g.mode === 'av-recovery') {
        const P = this.P, M = this.M, R = ta - this.tAct[M.his[0]];   // recovery since last nodal output
        g.lastT = ta;
        // (graded severity g.s: the curve's three numbers from avnSev*; else the fixed Wenckebach node)
        const sv = g.s, lerp = (r, f) => r[0] + (r[1] - r[0]) * f;
        const reff = sv !== undefined ? lerp(P.avnSevReff, sv * sv) : P.wkReff, ahMin = sv !== undefined ? lerp(P.avnSevAH, sv) : P.wkAHmin;
        const alpha = sv !== undefined ? P.avnSevAlpha * sv : P.wkAlpha, tau = sv !== undefined ? P.avnSevTau : P.wkTau;
        if (R < reff) { g.last = false; return false; }
        const ah = ahMin + alpha * Math.exp(-(R - reff) / tau);
        // spread the required nodal delay over the AV-node segments for this beat
        const mul = ah / (P.avnSegDelay * (M.avn.length - 1));
        for (const c of M.avn) this.cvMul[c] = mul;
        g.last = true; return true;
      }
      if (g.mode === 'his-safety') {   // (infranodal: all-or-none; the PR does not change)
        const P = this.P, R = ta - this.tAct[this.M.csSegments.HIS[1]], sv = g.s;
        g.lastT = ta;
        const reff = P.hisSevReff[0] + (P.hisSevReff[1] - P.hisSevReff[0]) * sv * sv;
        g.last = R >= reff && this.rand() >= P.hisSevDrop * sv;
        return g.last;
      }
      g.count++; g.lastT = ta;
      g.last = g.mode === 'conduct-1-of' ? g.count % g.n === 1 % g.n    // conducts 1 of every n
        : g.count % g.n !== 0;                                            // drops 1 of every n
      return g.last;
    }

    // ---- Atrial enlargement -------------------------------------------------
    // A dilated, hypertrophied atrium carries more electrically active muscle
    // (stronger sources) over a longer path (later activation). RA enlargement
    // raises the early (right-atrial) part of the P wave: tall, peaked P in II.
    // LA enlargement adds slow interatrial conduction through Bachmann's bundle
    // and a slower, stronger LA: broad notched P in II and a deep terminal
    // negative P in V1.
    setAtrialEnlargement({ ra = false, la = false } = {}) {
      const M = this.M, A = M.A, P = this.P;
      this.atria = { ra, la };
      // LA enlargement: slow conduction from the right atrium into the left
      // across every connection (Bachmann's bundle and the inferior ones), so
      // the LA fires later as a separate wave: the second hump of a notched P
      // wave. (Only RA→LA: the way back meets refractory RA, so no re-entry.)
      if (!this._atrialSide) { this._atrialSide = new Int8Array(M.nVox); for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.ATRIAL) this._atrialSide[c] = A.label[c] === LAB.RA ? 1 : -1; }
      this._iaSlow = la ? P.laeInteratrialEdgeSlow : 0;
      // (with the LA activated late, the PR lengthens a little so the broad P ends before the QRS, as in
      // P mitrale on paper: PR upper-normal, short PR segment)
      this._avnLae = la ? P.laeAvnMul : 1; if (this._applyAvn) this._applyAvn();
      for (let c = 0; c < M.nVox; c++) {
        if (M.kind[c] !== KIND.ATRIAL) continue;
        const isRA = A.label[c] === LAB.RA, on = isRA ? ra : la;
        this.vAmp[c] = P.vAmp * (on && !isRA ? P.laeGain : 1);
        if (isRA) { if (on) (this._raWave || (this._raWave = new Float32Array(M.nVox)))[c] = (P.raeGain - 1) * P.vAmp; else if (this._raWave) this._raWave[c] = 0; }
        let cv = on ? (isRA ? P.raeSlow : P.laeSlow) : 1;
        // interatrial conduction delay: Bachmann's bundle and any fast tract tissue on the LA side
        if (la && (M.seg[c] === SEG.BACHMANN || (!isRA && M.seg[c] === SEG.CRISTA))) cv *= P.laeBachmannSlow;
        if (la && this._interatrial()[c]) cv *= P.laeInteratrialSlow;
        this.cvMul[c] = cv;
      }
      if (ra && !this._raWbar) {
        // mean lead weight over the RA, per electrode (the zero-mean weights of the enlargement term)
        const NE = M.NE, W = this.W, wb = new Float64Array(NE); let n = 0;
        for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.ATRIAL && A.label[c] === LAB.RA) { n++; for (let e = 0; e < NE; e++) wb[e] += W[c * NE + e]; }
        for (let e = 0; e < NE; e++) wb[e] /= Math.max(1, n);
        this._raWbar = wb;
      }
      this._rebuildPlateauSums();
    }

    // atrial cells near the inferior interatrial connections (CS ostium / fossa)
    _interatrial() {
      const M = this.M, A = M.A;
      if (M._interatrialNear) return M._interatrialNear;
      const near = new Uint8Array(M.nVox), r2 = this.P.laeInteratrialMm ** 2;
      for (const site of M.interatrialSites) for (const c of site) {
        const p = A.p(c);
        for (let q = 0; q < M.nVox; q++) {
          if (A.label[q] !== LAB.LA || M.seg[q] === SEG.BACHMANN) continue;   // LA side only (the AV-node approaches stay normal)
          if ((A.pos[3 * q] - p[0]) ** 2 + (A.pos[3 * q + 1] - p[1]) ** 2 + (A.pos[3 * q + 2] - p[2]) ** 2 < r2) near[q] = 1;
        }
      }
      return (M._interatrialNear = near);
    }

    // ---- Myocardial ischemia ------------------------------------------------
    // Insults: a coronary occlusion (everything downstream of a tree node,
    // transmural) or a subendocardial region around a clicked cell. Each
    // affected cell gets a severity s (1 in the core, tapering to the border
    // zone). setIschemiaTime(h) then sets each cell's electrophysiology for
    // h hours after onset (see _ischemicState); the ECG follows on its own.
    addOcclusion(node) {
      const M = this.M, A = M.A, vn = M.coronary.voxNode, aff = new Uint8Array(A.n);
      for (let c = 0; c < A.n; c++) if (M.coronary.nodes[node].covers ? M.coronary.nodes[node].covers(c) : vn[c] >= 0 && M.isDownstream(vn[c], node)) aff[c] = 1;
      const am = M.coronary.nodes[node].branch === 'AM' ? this.P.occlusionAM : null;
      if (am && am.spareLadMm > 0) {
        const N = M.coronary.nodes, lad = M.coronary.branches.LAD, d2 = am.spareLadMm * am.spareLadMm;
        for (let c = 0; c < A.n; c++) if (aff[c] && lad.some((i) => (A.pos[3 * c] - N[i].x) ** 2 + (A.pos[3 * c + 1] - N[i].y) ** 2 + (A.pos[3 * c + 2] - N[i].z) ** 2 < d2)) aff[c] = 0;
      }
      const fam0 = this._family(M.coronary.nodes[node].branch), ob = this.P.occlusionBorderMm;
      const ins = this._makeInsult('occlusion', aff, ob && ob[fam0] !== undefined ? ob[fam0] : this.P.ischBorderMm);
      ins.node = node; ins.branch = M.coronary.nodes[node].branch;
      { const oi = this.P.occlusionInj, fam = this._family(ins.branch); ins.injScale = oi ? (typeof oi === 'number' ? oi : oi[fam] === undefined ? 1 : oi[fam]) : 1;
        const ol = this.P.occlusionLate; ins.lateScale = ol ? (typeof ol === 'number' ? ol : ol[fam] === undefined ? 1 : ol[fam]) : 1;
        const od = this.P.occlusionDeadS; ins.deadS = od && od[fam] !== undefined ? od[fam] : this.P.ischDeadS;
        const om = this.P.occlusionMarginMm; ins.marginMm = om && om[fam] ? om[fam] : 0;
        const osw = this.P.occlusionScarWindow; ins.scarK = osw && osw[fam] !== undefined ? osw[fam] : null; }
      if (am) ins.injRV = am.inj;
      ins.nodal = { san: M.isDownstream(M.coronary.sanNode, node), avn: M.isDownstream(M.coronary.avnNode, node) };
      return this._addInsult(ins);
    }
    // Narrowing (flow-limiting stenosis): partial flow, so the territory downstream of the node is
    // ischaemic in its inner wall only (demand ischaemia, the subendocardial time course: ST depression and
    // T changes that resolve, no necrosis through the wall) instead of transmurally as after an occlusion
    // opts.sev: a factor on the artery's narrowing severity (stenosisSev): <1 milder, >1 tighter (Training's mild/severe)
    addStenosis(node, opts = {}) {
      const M = this.M, A = M.A, vn = M.coronary.voxNode, aff = new Uint8Array(A.n);
      for (let c = 0; c < A.n; c++) if (M.coronary.nodes[node].covers ? M.coronary.nodes[node].covers(c) : vn[c] >= 0 && M.isDownstream(vn[c], node)) aff[c] = 1;
      const ins = this._makeInsult('subendo', aff, this.P.ischBorderMm);
      const br = M.coronary.nodes[node].branch, fam = this._family(br);
      const sv = (typeof this.P.stenosisSev === 'number' ? this.P.stenosisSev : this.P.stenosisSev[fam]) * (opts.sev || 1);
      const dg = this.P.stenosisBaseGain, nodes = M.coronary.nodes;
      for (let q = 0; q < ins.sev.length; q++) { const c = ins.cells[q], b = vn[c] >= 0 ? nodes[vn[c]].branch : ''; ins.sev[q] *= sv * (A.label[c] === LAB.RV ? this.P.subendoRVGain : 1) * (A.zuvc[c] > this.P.stenosisBaseZ ? dg : 1); }   // (thin, low-pressure RV: milder; the basal wall: stenosisBaseGain)
      // (stenosisGlobal: the rest of the LV inner wall shares a little of it (demand): ST depression that does not localise)
      const g = this.P.stenosisGlobal;
      if (g > 0) {
        const have = new Set(ins.cells);
        const xc = [], xs = [];
        for (let c = 0; c < A.n; c++) if (A.label[c] === LAB.LV && !have.has(c) && this.M.kind[c] === KIND.VENT) { xc.push(c); xs.push(g * sv); }
        const cat = (a0, b0) => { const o = new a0.constructor(a0.length + b0.length); o.set(a0); o.set(b0, a0.length); return o; };
        ins.cells = cat(ins.cells, xc); ins.sev = cat(ins.sev, xs);
      }
      ins.node = node; ins.branch = M.coronary.nodes[node].branch; ins.stenosis = true;
      return this._addInsult(ins);
    }
    _family(br) { return /^(LAD|D\d|S\d)$/.test(br) ? 'LAD' : /^(LCx|OM\d|PLV)$/.test(br) ? 'LCx' : /^(RCA|PDA|AM)$/.test(br) ? 'RCA' : 'LM'; }
    // a patch of the clicked wall (same chamber, nearby in the ventricular
    // coordinates, so the opposite wall across the cavity is not included)
    addSubendocardial(cell, radiusMm = 28) {
      const A = this.M.A, aff = new Uint8Array(A.n), p = A.p(cell), L = A.label[cell], ph0 = A.phi[cell], z0 = A.zuvc[cell];
      for (let c = 0; c < A.n; c++) {
        if (A.label[c] !== L) continue;
        if ((A.pos[3 * c] - p[0]) ** 2 + (A.pos[3 * c + 1] - p[1]) ** 2 + (A.pos[3 * c + 2] - p[2]) ** 2 > radiusMm * radiusMm) continue;
        let dp = Math.abs(A.phi[c] - ph0); if (dp > Math.PI) dp = 2 * Math.PI - dp;
        if (dp < this.P.subendoSpanPhi && Math.abs(A.zuvc[c] - z0) < this.P.subendoSpanZ) aff[c] = 1;
      }
      const ins = this._makeInsult('subendo', aff, radiusMm * 0.45);
      if (L === LAB.RV) for (let q = 0; q < ins.sev.length; q++) ins.sev[q] *= this.P.subendoRVGain;   // thin, low-pressure RV: milder demand ischaemia
      ins.cell = cell;
      return this._addInsult(ins);
    }
    // ---- Pericarditis and Brugada syndrome ------------------------------------
    // Acute pericarditis: the inflamed epicardium (outer ventricular layer and
    // the atrial epicardium) is injured: depolarised at rest and with a lower
    // plateau. The injury current points outward everywhere: diffuse ST
    // elevation with ST depression in aVR (and V1), and PR depression from the
    // atrial injury current (PR elevation in aVR).
    // Brugada type 1: the right-ventricular outflow-tract epicardium loses the
    // dome of its action potential (Ito-mediated) and repolarises late: coved
    // ST elevation in V1–V2 descending into a negative T wave.
    _afBlocked() { if (!this.arrhythmia || this.arrhythmia.type !== 'af') return false; const { AVN: a, HIS: h } = this.blocks, P = this.P; return !!((a && (a.type === 'complete' || (a.type === 'severity' && a.s >= P.avnSevComplete))) || (h && (h.type === 'complete' || (h.type === 'severity' && h.s >= P.hisSevComplete)))); }
    // Atrial fibrosis: a structural condition (it stays through a shock, unlike the rhythm). Conduction in
    // the working atrial muscle slows (fibCv) and refractoriness varies cell to cell (fibHet, a fixed
    // pattern from the Sim's seed). Flutter's own slowing is saved on top of it and restored to it.
    setAtrialFibrosis(on) {
      on = !!on; if (on === !!this.atrialFibrosis) return;
      const M = this.M, P = this.P, f = on ? P.fibCv : 1 / P.fibCv;
      const flutter = this.drivers.find((d) => d.kind === 'watch' && d.slowed), saved = flutter ? new Map(flutter.slowed.map((x, i) => [x[0], i])) : null;
      for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.ATRIAL && !M.seg[c]) {
        this.cvMul[c] *= f;
        if (saved && saved.has(c)) flutter.slowed[saved.get(c)][1] *= f;
      }
      if (on) { const r = rng(0x5eed ^ (this.seed || 1)); this._fibHet = new Float32Array(M.nVox).fill(1); for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.ATRIAL && !M.seg[c]) this._fibHet[c] = 1 + P.fibHet * (2 * r() - 1); }
      else this._fibHet = null;
      this.atrialFibrosis = on;
    }
    setPericarditis(on) { this.pericarditis = !!on; this._applyMyocardialDisease(); }
    setNonspecificSTT(on) { this.nsstt = !!on; this._applyMyocardialDisease(); }
    setBrugada(on) { this.brugada = !!on; this._applyMyocardialDisease(); }
    // Heart failure (claude/pacemaker round 43): the CRT substrate. A failing, dilated LV takes up a wave from its own
    // muscle into its Purkinje network poorly, so in LBBB (or paced from the RV, or a left-sided ectopic beat) the LV is
    // activated slowly through the muscle, and late (the septum is crossed slowly, hfSeptalDelay): LBBB about 175 ms instead
    // of 125, the inferolateral wall last, and biventricular pacing narrows it by 15–35 ms. Antegrade conduction (normal beats, RBBB, fascicular blocks) is unchanged.
    setHeartFailure(on) { this.heartFailure = !!on; this._hfRetro = on ? this.P.hfPmjRetroExtra : 0;
      this._hfSept = null;
      if (on && this.P.hfSeptalDelay > 0) {   // (1: the RV and the right half of the septum, 2: the rest of the LV)
        const A = this.M.A, [lo, hi] = this.P.hfSeptalPhi, m = this._hfSept = new Uint8Array(A.n);
        for (let c = 0; c < A.n; c++) m[c] = A.zuvc[c] < this.P.hfSeptalApexZ ? 0 : A.label[c] === LAB.RV ? 1 : A.label[c] === LAB.LV ? (A.phi[c] > lo && A.phi[c] < hi && A.rho[c] > 0.5 ? 1 : 2) : 0;
      }
    }
    // Wellens syndrome (Round 52): a critical proximal LAD lesion that reperfused before the muscle died: no necrosis, no Q
    // waves, ST back to baseline; the anterior wall (the mid-LAD territory) keeps prolonged action potentials, most in the
    // outer wall (the transmural gradient reverses): type 'A' biphasic T, type 'B' deep symmetric T inversion in V2–V4
    // node (optional): the same reperfused pattern below another coronary node (the course's T wave inversion of one
    // wall, any artery: no Q waves, no ST shift); by default the LAD node of Wellens. k (optional): a strength factor on
    // the action potentials' prolongation (1: Wellens; smaller for a larger territory such as the RCA's)
    setWellens(type, node, k = 1) {
      this.wellens = type === 'A' || type === 'B' ? type : null; this._wellensK = k;
      const lad = this.M.coronary.branches.LAD, at = node != null ? node : lad[Math.round(lad.length * this.P.wellensAt)];
      if (this._wellensNode !== at) { this._wellensMap = null; this._wellensNode = at; }
      if (this.wellens && !this._wellensMap) {
        const M = this.M, A = M.A, vn = M.coronary.voxNode, node = at, aff = new Uint8Array(A.n);
        for (let c = 0; c < A.n; c++) if (M.coronary.nodes[node].covers ? M.coronary.nodes[node].covers(c) : vn[c] >= 0 && M.isDownstream(vn[c], node)) aff[c] = 1;
        const ins = this._makeInsult('wellens', aff, this.P.ischBorderMm);
        this._wellensMap = new Map(); for (let q = 0; q < ins.cells.length; q++) this._wellensMap.set(ins.cells[q], ins.sev[q]);
      }
      this._applyMyocardialDisease();
    }
    // Electrolytes and temperature (Round 51), each from its cellular effect:
    //   hyperK 1 (K ≈ 6–7): faster phase-3 repolarisation (repW × elecHyperKRepW) and a shorter APD: tall, narrow, peaked T, short QT
    //   hyperK 2 (K > 7): also slower conduction (wide QRS, long PR) and flattened atrial action potentials (flat, broad P)
    //   hypoK: slower repolarisation (wider repW: flat T), a sagging plateau (ST depression) and the mid-wall layer repolarising
    //          late (U wave, best seen in V2–V3)
    //   hypoCa: a longer plateau (long ST segment, normal T: long QTc); hyperCa: a shorter one (short ST, short QT)
    //   hypothermia: an epicardial notch with a delayed dome (Ito; the J (Osborn) wave), longer APD, slower conduction
    // early repolarisation pattern (benign, common in young athletes): J point and ST up where the T is tall
    setEarlyRepol(on) { this.earlyRepol = !!on; this._applyMyocardialDisease(); }
    // fluid around the heart: every lead smaller, the size alternating beat to beat
    setEffusion(on) { this.effusion = !!on; }
    setElectrolyte(key, level) { this.elec = { ...(this.elec || {}), [key]: level ? (level === true ? 1 : +level) : 0 }; this._applyMyocardialDisease(); }
    _applyMyocardialDisease() {
      const M = this.M, A = M.A, P = this.P;
      // Brugada substrate: the anterior RV outflow epicardium under V1–V2
      // (the RV epicardial cell nearest the V1–V2 midpoint, in the torso frame)
      if (!this._brugadaC) {
        const e1 = M.electrodes.V1, e2 = M.electrodes.V2, mid = [0, 1, 2].map((i) => (e1[i] + e2[i]) / 2);
        let best = -1, bd = Infinity;
        for (let c = 0; c < M.nVox; c++) if (A.label[c] === LAB.RV && A.epi[c]) { const t = M.toTorso(A.p(c)); const d = Math.hypot(t[0] - mid[0], t[1] - mid[1], t[2] - mid[2]); if (d < bd) { bd = d; best = c; } }
        this._brugadaC = A.p(best);
      }
      const puv = this._brugadaC;
      // non-specific ST-T: a smooth patch pattern over the ventricles (three random plane waves, ~5 cm wavelength)
      let patch = null;
      if (this.nsstt) {
        const r = rng(0x57a7 ^ (this.seed || 1)), waves = [0, 1, 2].map(() => { const u = [r() - 0.5, r() - 0.5, r() - 0.5], l = Math.hypot(...u) || 1; return { u: u.map((x) => x / l), k: 2 * Math.PI / (40 + 30 * r()), ph: 2 * Math.PI * r() }; });
        patch = (c) => { let v = 0; for (const w of waves) v += Math.sin(w.k * (A.pos[3 * c] * w.u[0] + A.pos[3 * c + 1] * w.u[1] + A.pos[3 * c + 2] * w.u[2]) + w.ph); return Math.max(0, Math.min(1, 0.5 + v / 3)); };
      }
      for (let c = 0; c < M.nVox; c++) {
        const k = M.kind[c]; if (!k) continue;
        let amp = 1, apd = 1, dv = 0;
        if (k === KIND.VENT) {
          const outer = A.label[c] === LAB.RV ? (A.epi[c] ? 1 : 0) : Math.max(0, Math.min(1, (A.tm[c] - P.pericardDepth) / (1 - P.pericardDepth)));
          const peri = this.pericarditis && outer > 0;
          if (peri) { dv += P.pericardDv * outer; amp *= 1 - P.pericardAmpDrop * outer; apd *= 1 + P.pericardApd * outer; }   // (pericardApd: delayed repolarisation of the inflamed layer; 0 = none)
          const periRepW = peri ? 1 + (P.pericardRepW - 1) * outer : 1;   // (pericardRepW: a wider, more gradual repolarisation of the inflamed layer; 1 = none)
          let nsSag = 0;
          if (patch) {
            // flatten the transmural gradient here: endocardium shorter, epicardium longer, by up to nssttGrad of it
            const f = (1 - P.nssttPatch) + P.nssttPatch * patch(c), tm = A.tm[c] < 0 ? 0.5 : A.tm[c];
            apd *= 1 - P.nssttGrad * f * P.apdVentEndoExtra * (0.5 - tm) / this._apdBase[c];
            nsSag = P.nssttSag * f;
          }
          const E = this.elec || {}, tmE = A.tm[c] < 0 ? 0.5 : A.tm[c];
          let declE = 0, repWE = 1, cvE = 1;
          if (E.hyperK) {
            // (the repolarisation gradient across the ventricles grows too: each cell's APD moves further from the mean)
            const mean = this._apdMeanV || (this._apdMeanV = (() => { let sm = 0, n = 0; for (let q = 0; q < M.nVox; q++) if (M.kind[q] === KIND.VENT) { sm += this._apdBase[q]; n++; } return sm / n; })());
            apd *= P.elecHyperKApd * (1 + P.elecHyperKGrad * (this._apdBase[c] / mean - 1)); repWE *= P.elecHyperKRepW; if (E.hyperK > 1) cvE *= P.elecHyperKCv;
            // (and repolarisation more synchronous: more of the electrotonic APD-activation coupling; a narrow, peaked T)
            const mem = M._memory; if (mem && mem.delta[c]) apd *= 1 - P.elecHyperKSync * mem.delta[c] / this._apdBase[c];
          }
          if (E.hypoK) { repWE *= P.elecHypoKRepW; declE += P.elecHypoKSag; const mid = Math.max(0, 1 - Math.abs(tmE - P.elecHypoKLayer) / P.elecHypoKLayerW); apd *= 1 + P.elecHypoKMid * mid; }
          if (E.hypoCa) apd *= P.elecHypoCaApd;
          if (E.hyperCa) apd *= P.elecHyperCaApd;
          if (E.longQT) { apd *= P.elecLongQTApd; repWE *= P.elecLongQTRepW; }
          if (E.digoxin) { apd *= P.elecDigApd; repWE *= P.elecDigRepW;
            const dw = A.label[c] === LAB.LV ? P.elecDigFloor + Math.max(0, Math.cos(A.phi[c] - P.elecDigPhi0)) : A.label[c] === LAB.RV ? P.elecDigRV : 0;
            if (dw > 0) declE += P.elecDigSag * outer * dw; }
          let notch = 0, nMin = P.elecOsbornMinMs, nMs = P.elecOsbornMs;
          // (pericarditis's curved plateau, when pericardNotch is set: on top of the lowered, climbing plateau, the inflamed layer
          // dips by pericardNotch × outer within pericardNotchMin after the upstroke and recovers by pericardNotchMs: a fast
          // early recovery and a slow late one, so the ST elevation falls quickly after the J point and then levels off into the
          // T (a concave, saddle-shaped ST) instead of a straight line)
          if (peri && P.pericardNotch) { notch = P.pericardNotch * outer; nMin = P.pericardNotchMin; nMs = P.pericardNotchMs; }
          if (this.earlyRepol && (A.label[c] === LAB.LV || (A.label[c] === LAB.RV && A.epi[c] && P.erRV))) {
            const ph = A.phi[c], z = A.zuvc[c];
            const arcs = (a) => a.some(([lo, hi]) => (lo < hi ? ph > lo && ph < hi : ph > lo || ph < hi));   // (arcs of the rotational coordinate; lo > hi wraps through ±π)
            // the front and side walls and the apex carry it; the lower wall only erInf of it (all of it there lifts the
            // limb leads like pericarditis), the RV outer layer erRV
            const reg = A.label[c] === LAB.RV ? P.erRV
              : z < P.erZ ? Math.max(arcs(P.erPhi) || z < P.erApexZ ? 1 : 0, arcs(P.erInfPhi) ? P.erInf : 0) : 0;
            const w = reg * (A.label[c] === LAB.RV ? 1 : Math.max(0, Math.min(1, (tmE - 0.6) / 0.3)));
            if (w > 0) { notch = Math.max(notch, P.erNotch * w); nMs = P.erMs; nMin = P.erMinMs; amp *= 1 - P.erAmpDrop * w; }
          }
          if (E.hypothermia) { apd *= P.elecHypothermiaApd; cvE *= P.elecHypothermiaCv; const epi = A.label[c] === LAB.RV ? (A.epi[c] ? 1 : 0) : Math.max(0, Math.min(1, (tmE - 0.6) / 0.3)); notch = Math.max(notch, P.elecOsbornNotch * epi); }
          // (the J (Osborn) wave: the outer wall's action potential dips right after the upstroke and its dome recovers within
          // elecOsbornMs: a hump at the J point that is gone before the ST; it was a lowered plateau climbing back over the whole
          // APD, which drew a downsloping ST like pericarditis)
          this.notchN[c] = notch; this.notchMs[c] = nMs; this.notchMin[c] = nMin;
          if (this.wellens && this._wellensMap.has(c)) apd *= 1 + (this.wellens === 'A' ? P.wellensA : P.wellensB) * (this._wellensK ?? 1) * this._wellensMap.get(c) * (P.wellensEndo + (1 - P.wellensEndo) * tmE);
          this.cvElec[c] = cvE; this.repW[c] = (this._repWBase || (this._repWBase = this.repW.slice()))[c] * repWE * periRepW;
          if (this.brugada && A.label[c] === LAB.RV && A.epi[c]) {
            const d = Math.hypot(A.pos[3 * c] - puv[0], A.pos[3 * c + 1] - puv[1], A.pos[3 * c + 2] - puv[2]);
            const w = Math.max(0, Math.min(1, (P.brugadaMm - d) / 8));
            amp *= 1 - P.brugadaDomeLoss * w; apd *= 1 + P.brugadaApdLong * w;
          }
          // notch with a delayed dome: the plateau starts low and climbs back to
          // near-normal height (negative slope), so the ST gap closes into a coved shape
          // (pericarditis: the inflamed epicardial plateau starts low and partly recovers
          // (negative slope), so ST elevation is highest at the J point, sags mid-ST and
          // rises again into the T wave: the concave-upward "saddle")
          this.pDecl[c] = (amp < 1 && this.brugada && A.label[c] === LAB.RV ? 1 - (1 - P.plateauDecline) / amp
            : peri ? P.plateauDecline + P.pericardSag * outer : P.plateauDecline + nsSag) + declE;
          // (pericardRepW with pericardKeepEnd: the inflamed layer's repolarisation starts earlier and more gradually but ends
          // when it did: the APD moves earlier by half the widening, so the T's upslope begins inside the ST)
          if (peri && P.pericardKeepEnd && periRepW !== 1) apd -= 0.5 * this._repWBase[c] * repWE * (periRepW - 1) / this._apdBase[c];
          this.vAmp0[c] = this._vAmpBase[c] * amp; this.apdMax0[c] = this._apdBase[c] * apd;
          if (!this._ischCells.has(c)) { this.vAmp[c] = this.vAmp0[c]; this.apdMax[c] = this.apdMax0[c]; }
        } else if (k === KIND.ATRIAL) {
          // inflamed atrial epicardium: depolarised, with a sagging plateau (atrial injury current → PR depression)
          const on = this.pericarditis && A.epi[c];
          if (on) dv += P.pericardAtrialDv;
          this.pDecl[c] = on ? P.pericardAtrialDecline : P.plateauDecline;
          const E = this.elec || {}, sev = E.hyperK > 1;
          this.cvElec[c] = sev ? P.elecHyperKCvAtrial : E.hypothermia ? P.elecHypothermiaCv : 1;
          this.vAmp0[c] = this._vAmpBase[c] * (sev ? P.elecHyperKPAmp : 1); this.vAmp[c] = this.vAmp0[c];
        }
        this.vRest0[c] = P.vRest + dv;
        if (!this._ischCells.has(c)) this.vRest[c] = this.vRest0[c];
      }
      // the ventricular repolarisation shape shared by most cells (the convolution kernel): its width follows the
      // electrolytes (hyperK steeper, hypoK slower), and in hypokalaemia a share elecHypoKTail of the repolarisation
      // is left to a late, slow terminal phase (reduced IK1/IKr): the U wave
      const E = this.elec || {};
      if (E.hyperK || E.hypoK) {
        const ss = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
        const w1 = Math.round(P.repWVent * (E.hyperK ? P.elecHyperKRepW : 1) * (E.hypoK ? P.elecHypoKRepW : 1));
        const f = E.hypoK ? P.elecHypoKTail : 0, d = P.elecHypoKTailMs, w2 = P.elecHypoKTailW, n = f ? Math.max(w1, d + w2) : w1;
        this.K[0] = Float64Array.from({ length: n }, (_, x) => (1 - f) * ss(x / w1) + f * ss((x - d) / w2));
      } else this.K[0] = this._kerVent0;
      this._applyIschemia();
    }

    removeInsult(id) { this.insults = this.insults.filter((x) => x.id !== id); this._applyIschemia(); }
    clearIschemia() { this.insults = []; this._applyIschemia(); }
    setIschemiaTime(h) { this.ischemiaHours = h; this._applyIschemia(); }

    // severity: distance (mm) into the affected region from its edge, smoothed
    _makeInsult(kind, aff, borderMm) {
      const A = this.M.A, n = A.n, dist = new Float32Array(n).fill(Infinity), q = [];
      for (let c = 0; c < n; c++) {
        if (!aff[c]) continue;
        const i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const w = A.at(i + a, j + b, k + e);
          if (w >= 0 && !aff[w] && (A.label[w] === LAB.LV || A.label[w] === LAB.RV)) { dist[c] = A.h; q.push(c); break; }
        }
      }
      for (let qi = 0; qi < q.length; qi++) {               // BFS inward from the edge
        const c = q[qi], i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const w = A.at(i + a, j + b, k + e);
          if (w >= 0 && aff[w] && dist[w] > dist[c] + A.h) { dist[w] = dist[c] + A.h; q.push(w); }
        }
      }
      const cells = [], sev = [];
      for (let c = 0; c < n; c++) if (aff[c]) {
        const d = isFinite(dist[c]) ? dist[c] : borderMm * 2, x = Math.min(1, d / borderMm);
        cells.push(c); sev.push(0.35 + 0.65 * x * x * (3 - 2 * x));
      }
      // the zone of ischaemia around an infarct (living muscle within ischHaloMm
      // of the territory): its prolonged repolarisation inverts the T waves
      const halo = [], hw = [];
      if (kind === 'occlusion' && this.P.ischHaloMm > 0) {
        const hd = new Float32Array(n).fill(Infinity), hq = [];
        for (let c = 0; c < n; c++) if (aff[c]) { hd[c] = 0; hq.push(c); }
        for (let qi = 0; qi < hq.length; qi++) {
          const c = hq[qi], i = A.ii[c], j = A.jj[c], k = A.kk[c];
          for (const [a, b, e] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const w = A.at(i + a, j + b, k + e);
            if (w < 0 || aff[w] || (A.label[w] !== LAB.LV && A.label[w] !== LAB.RV)) continue;
            const d = hd[c] + A.h; if (d >= hd[w] || d > this.P.ischHaloMm) continue;
            hd[w] = d; hq.push(w);
          }
        }
        for (let c = 0; c < n; c++) if (!aff[c] && isFinite(hd[c])) { halo.push(c); hw.push(1 - hd[c] / this.P.ischHaloMm); }
      }
      return { kind, cells: Int32Array.from(cells), sev: Float32Array.from(sev), halo: Int32Array.from(halo), haloW: Float32Array.from(hw) };
    }
    _addInsult(ins) { ins.id = this._nextInsult++; this.insults.push(ins); this._applyIschemia(); return ins.id; }

    // Cell state h hours after onset for severity s and transmural depth tm.
    // Returns {apd, vRest, amp, cv, dead} multipliers/values.
    _ischemicState(s, tm, h, kind, k = 1, kl = 1, hg = 1, ds = this.P.ischDeadS, lad = 0) {   // lad: 1 LAD territory, 2 its free wall (ischEarlyLAD)   // ds: the severity above which the cell dies (per artery family: occlusionDeadS)   // k: occlusionInj of the artery family (the early ST/T sources: injury current, K-ATP shortening)
      const P = this.P, sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
      if (kind === 'subendo') s *= 1 - sm((tm - 0.12) / 0.2);                // confined to the inner wall
      if (s <= 0.01) return null;
      // minutes: K-ATP APD shortening (hyperacute T), gone once the cells have died or recovered (~1 day)
      const katp = sm(h / P.ischKatpH) * (1 - sm((h - 6) / 18));
      // injury current: develops over half an hour, eases after a few hours, gone by ~2 days (ST back to baseline)
      const inj = Math.min(1, s * (kind === 'subendo' ? P.ischSubendoGain : 1)) * (kind === 'subendo' ? P.subendoInj : 1) * sm((h - P.ischInjuryOnset) / P.ischInjuryH)
        * (kind === 'subendo' ? (1 - P.ischStResolve * sm((h - 3) / 5)) * (1 - sm((h - 12) / 30)) : stResidual(h));
      const kk = Math.max(k, P.ischKatpFloor * hg);   // (the hyperacute T keeps at least this share where occlusionInj trims the injury current)
      const E = lad && kind === 'occlusion' ? P.ischEarlyLAD : null, early = E ? 1 - sm((h - E.hours[0]) / E.hours[1]) : 0;
      const eS = early > 0 ? 1 + early * (E.short * (lad === 2 ? E.endo + (E.epi - E.endo) * tm : 1) - 1) : 1, eD = early > 0 ? 1 + early * (E.drop - 1) : 1;
      let apd = 1 - P.ischApdShort * s * katp * kk * eS;
      // prolonged repolarisation in the surviving border: T inversion from ~6 h, deepest at 1–3 days,
      // fading over the following weeks (T waves upright again in an old infarct)
      const late = sm((h - P.ischLateH) / 3) * (1 + 0.8 * sm((h - 12) / 30)) * (1 - P.ischTRecover * sm((h - 200) / 400));
      if (kind !== 'subendo') apd *= 1 + P.ischApdLate * Math.min(1, s + 0.3) * late * kl;   // (inner-wall prolongation would only steepen the normal gradient: tall T)
      // necrosis advances from endocardium to epicardium (wavefront phenomenon)
      // (the innermost layer, fed from the cavity blood, survives with the Purkinje junctions)
      const front = sm((h - 0.4) / P.ischNecrosisH) * (kind === 'subendo' ? 0.4 : P.ischFrontMax);
      const dead = s > ds && (tm > 0.06 || (h > 8 && kind !== 'subendo')) && tm < front;   // (the inner layer is lost too once a transmural infarct is complete; under a subendocardial one it survives on cavity blood)
      // the surviving epicardial rim over a completed infarct is drawn as part of
      // the infarct (it stays electrically alive)
      const rim = !dead && kind !== 'subendo' && s > ds && tm >= front && sm((h - 0.4) / P.ischNecrosisH) > 0.98;
      // severely injured (depolarised) muscle ahead of the necrosis front stops
      // conducting (sodium-channel inactivation) while it still drives injury current
      const unexcitable = !dead && kind !== 'subendo' && h >= 2 && s > ds && inj > P.ischBlockInj;
      return {
        apd, dead, rim, unexcitable, level: Math.max(inj, 0.5 * s * katp), kind, decl: dead ? 0 : P.ischPlateauDrop * s * katp * kk * eD,
        // necrotic muscle stays depolarised (and partly coupled, see _uncoupleDead) until it turns to scar
        vRest: dead ? P.vRest + P.ischDvRest * k * (kind === 'subendo' ? 0 : stResidual(h)) : P.vRest + P.ischDvRest * inj * k,
        // (subendoQRS < 1: subendocardial ischaemia changes the QRS less: its amplitude drop and slowing scaled down)
        amp: dead ? 0 : 1 - P.ischAmpDrop * inj * k * (kind === 'subendo' ? P.subendoQRS : 1),
        cv: 1 + P.ischCvSlow * inj * (kind === 'subendo' ? P.subendoQRS : 1),
      };
    }

    // Display only: how far each occluded-territory cell is into necrosis at h hours
    // (0–1; the ECG does not use it). Dead cells (inside the endocardial-to-epicardial
    // necrosis front) are 1. Muscle that will die (severity above ischDeadS) darkens
    // from the centre of the territory outward between ~1 h and 12 h (the infarct
    // grows from the core of the risk zone toward its border), so the surface shows the
    // infarct spreading instead of turning necrotic all at once when the front completes.
    necrosisDisplay(h) {
      const M = this.M, A = M.A, P = this.P, out = this._necDisp || (this._necDisp = new Float32Array(A.n));
      const cover = this.necCover || (this.necCover = new Uint8Array(A.n));   // 1: an occluded territory's cell (coloured by out)
      const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
      out.fill(0); cover.fill(0);
      const front = sm((h - 0.4) / P.ischNecrosisH) * P.ischFrontMax;
      const g = h <= 0.5 ? 0 : Math.min(1, Math.log(h / 0.5) / Math.log(24));   // 0 at 30 min, 1 at 12 h
      for (const ins of this.insults) {
        if (ins.kind !== 'occlusion') continue;
        const depth = ins._depth || (ins._depth = this._territoryDepth(ins.cells));
        for (let q = 0; q < ins.cells.length; q++) {
          const c = ins.cells[q], sv = ins.sev[q]; cover[c] = 1; if (sv <= (ins.deadS === undefined ? P.ischDeadS : ins.deadS) || (ins.marginMm > 0 && depth.hops[q] * A.h < ins.marginMm)) continue;
          const tm = A.label[c] === LAB.RV ? 0.5 : A.tm[c] < 0 ? 0.5 : A.tm[c];
          const n = (tm > 0.06 || h > 8) && tm < front ? 1 : sm((1.3 * g - (1 - depth[q])) / 0.3);
          if (n > out[c]) out[c] = n;
        }
      }
      return out;
    }
    // normalised depth of each territory cell from the territory's border (0 border, 1 centre)
    _territoryDepth(cells) {
      const M = this.M, idx = new Map(), d = new Float32Array(cells.length).fill(-1), q = [];
      cells.forEach((c, i) => idx.set(c, i));
      cells.forEach((c, i) => {
        for (let e = M.start[c]; e < M.start[c + 1]; e++) { const w = M.nbr[e]; if (w < M.nVox && M.kind[w] === KIND.VENT && !idx.has(w)) { d[i] = 0; q.push(i); break; } }
      });
      for (let k = 0; k < q.length; k++) {
        const c = cells[q[k]];
        for (let e = M.start[c]; e < M.start[c + 1]; e++) { const j = idx.get(M.nbr[e]); if (j !== undefined && d[j] < 0) { d[j] = d[q[k]] + 1; q.push(j); } }
      }
      let mx = 1; for (const v of d) if (v > mx) mx = v;
      const hops = Float32Array.from(d, (v) => (v < 0 ? mx : v));   // (graph steps from the territory's edge: ≥ hops·h mm)
      for (let i = 0; i < d.length; i++) d[i] = d[i] < 0 ? 1 : d[i] / mx;
      d.hops = hops;
      return d;
    }

    _applyIschemia() {
      const M = this.M, A = M.A, P = this.P, h = this.ischemiaHours;
      const lvl = this.ischLevel || (this.ischLevel = new Float32Array(A.n));   // display: 0 healthy, (0,1] ischaemic, 2 necrotic
      for (const c of this._ischCells) {                                     // restore healthy values
        lvl[c] = 0; this.apdMax[c] = this.apdMax0[c]; this.vRest[c] = this.vRest0[c]; this.vAmp[c] = this.vAmp0[c]; this.cvMul[c] = 1; this.blocked[c] = 0;
      }
      if (this._pDeclSave) { for (const [c, v] of this._pDeclSave) this.pDecl[c] = v; this._pDeclSave.clear(); }
      this._ischCells = new Set();
      const best = new Map();                                                // strongest insult per cell
      for (const ins of this.insults) for (let q = 0, lad = P.ischEarlyLAD && ins.branch && this._family(ins.branch) === 'LAD'; q < ins.cells.length; q++) {
        // transmural depth: the thin RV wall has none in the model; occlusions treat
        // it as mid-wall (it dies through its thickness), subendocardial patches
        // take its inner layers (everything off the epicardial surface)
        const c = ins.cells[q], rv = A.label[c] === LAB.RV, tm = rv ? (ins.kind === 'subendo' ? (A.epi[c] ? 1 : 0.05) : 0.5) : A.tm[c] < 0 ? 0.5 : A.tm[c];
        const hg = P.ischHypComp ? Math.pow(rv ? P.rvSourceGain : P.lvSourceGain, -P.ischHypComp) : 1;   // (hypertrophy: its source gain would multiply the injury current too)
        const salv = ins.marginMm > 0 && (ins._depth || (ins._depth = this._territoryDepth(ins.cells))).hops[q] * A.h < ins.marginMm;   // (occlusionMarginMm: the salvaged rim)
        const st = this._ischemicState(ins.sev[q], tm, h, ins.kind, rv && ins.injRV ? (P.rvStrain > 1 ? 1 : ins.injRV * Math.min(1, hg)) : (ins.injScale === undefined ? 1 : rv ? Math.min(1, ins.injScale * this.P.occlusionInjRV) : ins.injScale) * hg, ins.lateScale === undefined ? 1 : ins.lateScale, hg, salv ? Infinity : ins.deadS === undefined ? this.P.ischDeadS : ins.deadS, lad ? (!rv && (A.phi[c] < P.ischEarlyLAD.septPhi[0] || A.phi[c] > P.ischEarlyLAD.septPhi[1]) ? 2 : 1) : 0);   // (RV muscle less reduced: the V1 elevation of RV involvement)
        if (!st) continue;
        st.scarK = ins.scarK;   // (occlusionScarWindow: this artery's scar window)
        const prev = best.get(c);
        if (!prev || st.vRest > prev.vRest || st.dead) best.set(c, st);
      }
      // Living ischaemic muscle cut off from healthy tissue by necrosis cannot
      // be activated and does not survive: it joins the infarct (otherwise it
      // would sit at rest beside depolarised tissue as a permanent injury current).
      if (h > 0.4) {
        const reach = new Uint8Array(M.nCells), q = [];
        for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.VENT && !best.has(c)) { reach[c] = 1; q.push(c); }
        for (let qi = 0; qi < q.length; qi++) {
          const c = q[qi];
          for (let e = M.start[c]; e < M.start[c + 1]; e++) {
            const w = M.nbr[e]; if (reach[w] || w >= M.nVox) continue;
            const st = best.get(w); if (!st || st.dead) continue;
            reach[w] = 1; q.push(w);
          }
        }
        for (const [c, st] of best) if (!st.dead && !reach[c] && M.kind[c] === KIND.VENT) { st.dead = true; st.vRest = P.vRest; st.amp = 0; }
      }
      let nDead = 0;
      const ph = this.phantom = new Uint8Array(M.nCells), phK = this.phantomK = new Float32Array(M.nCells);
      for (const [c, st] of best) {
        if (st.dead && st.kind !== 'subendo' && M.kind[c] === KIND.VENT) { ph[c] = 1; phK[c] = st.scarK === null || st.scarK === undefined ? P.scarWindow : st.scarK; }   // (a subendocardial scar is covered by living muscle: no window)
        this.apdMax[c] = this.apdMax0[c] * st.apd; this.vRest[c] = st.vRest; this.vAmp[c] = this.vAmp0[c] * st.amp;
        this.cvMul[c] = st.cv; this.blocked[c] = st.dead || st.unexcitable ? 1 : 0; this._ischCells.add(c);
        if (st.decl > 0) { const sv = this._pDeclSave || (this._pDeclSave = new Map()); if (!sv.has(c)) sv.set(c, this.pDecl[c]); this.pDecl[c] = Math.min(0.9, sv.get(c) + st.decl); }
        lvl[c] = st.dead || st.rim ? 2 : st.level;   // (display only: 2 = necrotic)
        if (st.dead) nDead++;
      }
      this.nDead = nDead;
      // zone of ischaemia around the infarct: late APD prolongation (T inversion), same time course
      const sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
      const lateF = sm((h - P.ischLateH) / 3) * (1 + 0.8 * sm((h - 12) / 30)) * (1 - P.ischTRecover * sm((h - 200) / 400));
      if (lateF > 0) for (const ins of this.insults) if (ins.halo) for (let q = 0; q < ins.halo.length; q++) {
        const c = ins.halo[q]; if (best.has(c)) continue;
        const f = 1 + P.ischHaloLate * ins.haloW[q] * lateF * (ins.lateScale === undefined ? 1 : ins.lateScale);
        if (this.apdMax0[c] * f > this.apdMax[c]) { this.apdMax[c] = this.apdMax0[c] * f; this._ischCells.add(c); }
      }
      this._uncoupleDead();
      this._buildPhantom();
      this._buildCavityWindow();
      // nodal arteries: proximal RCA occlusion slows the sinus node and the AV node
      // (nodal ischaemia recovers over the first days)
      const nodalT = Math.min(1, h / 0.5) * (1 - Math.min(1, Math.max(0, (h - 48) / 96)));
      const inj = this.insults.some((x) => x.nodal && x.nodal.san) ? nodalT : 0;
      const avn = this.insults.some((x) => x.nodal && x.nodal.avn) ? nodalT : 0;
      this._sanIschemia = inj; this._avnIschemia = avn;
      this.setRate(this.sinusBpm);
      this.invalidateBaseline(); this._rebuildPlateauSums(); this._hpReset = true;
    }

    // Necrotic cells lose their gap junctions. A cell that cannot fire but is
    // still coupled would act as a current sink next to every depolarised
    // neighbour (a permanent injury source); uncoupled, it is electrically
    // silent and its absence from the QRS leaves a Q wave. The coupling of
    // each necrotic/living voxel pair is removed from the lead weights
    // (fraction ischUncouple; the remainder keeps some ST elevation).
    _uncoupleDead() {
      // coupling loss grows as the necrotic zone turns to scar (complete by ~2 days)
      const h = this.ischemiaHours, sm = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
      const M = this.M, A = M.A, NE = M.NE, u = 1 - (1 - this.P.ischUncouple) * stResidual(h);
      if (!this.nDead) { this.W = M.W; return; }
      const W = this.W = M.W.slice(), cc = new Float64Array(NE);
      for (const c of this._ischCells) {
        if (!this.blocked[c]) continue;
        const i = A.ii[c], j = A.jj[c], k = A.kk[c];
        for (let a = 0; a < 3; a++) for (const sg of [1, -1]) {
          const w = A.at(i + sg * (a === 0), j + sg * (a === 1), k + sg * (a === 2));
          if (w < 0 || M.kind[w] !== KIND.VENT || this.blocked[w]) continue;
          const lo = sg > 0 ? c : w, hi = sg > 0 ? w : c;           // pairs are stored low → high along the axis
          M.pairCoef(lo, hi, a, cc);
          for (let e = 0; e < NE; e++) { W[hi * NE + e] -= u * cc[e]; W[lo * NE + e] += u * cc[e]; }
        }
      }
    }

    // Old scar as an electrical "window". A dead wall is not merely silent:
    // the electrode over it looks through the hole at the cavity, which is
    // negative throughout the QRS, so it records a Q/QS. In the dipole sum
    // this is the scar's would-be activation counted inverted: dead cells are
    // activated as phantoms (from living muscle, Purkinje and each other, never
    // back into living tissue) and add −scarWindow × their pair sources. Only
    // pairs inside the scar are used, so a fully activated scar sums to zero:
    // no ST or T contribution, only the QRS while the phantom front moves.
    // Cavity window (Wilson): the share Ω_e of each chest electrode's view of the LV
    // epicardium (solid-angle weight cosθ/r², facing cells only) that is transmurally
    // necrotic; that electrode then sees Ω_e of the cavity potential through the hole.
    _buildCavityWindow() {
      const M = this.M, A = M.A, k = this.P.cavityWindow;
      this._cavOmega = null;
      if (!(k > 0) || !this.nDead || M.cavityE === undefined) return;
      const om = new Float64Array(6), tot = new Float64Array(6), C = M.cavityPoint;
      // living ventricular muscle on a 2 mm torso-frame grid: a scar is a window only where
      // no living wall lies between it and the electrode (line of sight)
      const g = 2, key = (x, y, z) => ((Math.round(x / g) + 512) * 1024 + (Math.round(y / g) + 512)) * 1024 + (Math.round(z / g) + 512);
      const live = new Set();
      for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.VENT && !this.blocked[c]) { const q = M.toTorso(A.p(c)); live.add(key(q[0], q[1], q[2])); }
      const visible = (p, el) => {
        const d = sub(el, p), r = len(d), u = mul(d, 1 / r);
        for (let t = 4; t < Math.min(r, 120); t += 1.5) if (live.has(key(p[0] + u[0] * t, p[1] + u[1] * t, p[2] + u[2] * t))) return false;
        return true;
      };
      for (let c = 0; c < M.nVox; c++) {
        if (M.kind[c] !== KIND.VENT || A.label[c] !== LAB.LV || !A.epi[c]) continue;
        const p = M.toTorso(A.p(c)), out = norm(sub(p, C));
        for (let e = 0; e < 6; e++) {
          const el = M.electrodes['V' + (e + 1)], d = sub(el, p), r = len(d), cs = dot(d, out) / r;
          if (cs <= 0) continue;
          const w = cs / (r * r); tot[e] += w;
          if (this.blocked[c] && visible(p, el)) om[e] += w;
        }
      }
      this._cavOmega = Array.from(om, (v, e) => k * v / (tot[e] || 1));
    }
    _buildPhantom() {
      const M = this.M, A = M.A, NE = M.NE, ph = this.phantom, k = this.P.scarWindow;
      this._pOn = false;
      if (!k || !this.nDead || !ph) return;
      const idx = this._pIdx = new Int32Array(M.nCells).fill(-1);
      let n = 0; for (let c = 0; c < M.nVox; c++) if (ph[c]) idx[c] = n++;
      const Wp = this._pW = new Float64Array(n * NE), cc = new Float64Array(NE);
      for (let c = 0; c < M.nVox; c++) {
        if (!ph[c]) continue;
        const i = A.ii[c], j = A.jj[c], kk = A.kk[c];
        for (let a = 0; a < 3; a++) {
          const w = A.at(i + (a === 0), j + (a === 1), kk + (a === 2));
          if (w < 0 || !ph[w]) continue;
          M.pairCoef(c, w, a, cc);                                // pair stored low (c) → high (w)
          const oh = idx[w] * NE, ol = idx[c] * NE, rk = this.phantomK ? 0.5 * (this.phantomK[c] + this.phantomK[w]) / k : 1;   // (per-artery window relative to scarWindow)
          for (let e = 0; e < NE; e++) { Wp[oh + e] += rk * cc[e]; Wp[ol + e] -= rk * cc[e]; }
        }
      }
      this._pAct = new Float64Array(M.nCells).fill(-1e9);
      this._pSum = new Float64Array(NE); this._pFirst = null; this._pOn = true;
    }
    _phantomActivate(c, ta) {
      const P = this.P;
      if (ta - this._pAct[c] < P.scarRefractory) return;
      this._pAct[c] = ta;
      if (this._pFirst === null) this._pFirst = ta;
      const NE = this.M.NE, o = this._pIdx[c] * NE, sum = this._pSum, Wp = this._pW;
      for (let e = 0; e < NE; e++) sum[e] += Wp[o + e];
      const M = this.M, st = M.start, nb = M.nbr, w0 = M.w0, ph = this.phantom;
      for (let e = st[c]; e < st[c + 1]; e++) {
        const j = nb[e]; if (!ph[j]) continue;
        const tArr = ta + w0[e] * this.cvMul[j];
        if (tArr - this._pAct[j] >= P.scarRefractory) this.schedule(j, tArr);
      }
    }

    // plateau running sums use per-cell amplitude: rebuild after parameters change
    _rebuildPlateauSums() {
      this.S0.fill(0); this.S1.fill(0);
      this.pk0.fill(0); this.pk1.fill(0);
      for (let c = 0; c < this.M.nVox; c++) if (this.piece[c]) this._setPiece(c, this.piece[c]);
      for (const H of this.H) H.fill(0);
      for (let c = 0; c < this.M.nVox; c++) if (this.hTau[c] + this.K[this.hKer[c]].length > this.t) this._histAdd(c, 1);
    }

    // ---- External stimulation (clicks now; pacing leads later) ---------------
    // Captures only if the tissue is excitable; logged so the interpreter can
    // label the beat (PAC / PVC) and the UI can flash the site.
    stimulate(c, time = this.t) {
      const t = Math.max(time, this.t), k = this.M.kind[c];
      const kind = k === KIND.ATRIAL ? 'atrial' : k === KIND.VENT ? 'ventricular' : 'conduction';
      const rec = { t, cell: c, kind, captured: false };
      this.stimLog.push(rec); if (this.stimLog.length > 40) this.stimLog.shift();
      if (this.blocked[c] || t < this.refEnd[c]) return rec;      // refractory: no capture
      this.schedule(c, t); this._pendingStim = rec;
      if (k === KIND.VENT && (this.vulnerable() || (!this.arrhythmia && this.scarSubstrate()))) {
        const vb = this.log.vent[this.log.vent.length - 1];
        if (vb && t > vb.on + 0.6 * (vb.repEnd - vb.on) && t < vb.repEnd + 20) {
          if (this.vulnerable()) { this._pendingRonT = c; rec.ronT = true; }
          else { this._pendingScarVt = c; rec.ronT = true; rec.scarVt = true; }   // (healed scar: VT from its border)
        }
      }
      return rec;
    }

    // ---- Repeating premature beats (the text bar's PVCs, bigeminy, trigeminy; PACs the same) ---------------------
    // o: { chamber: 'v' | 'a', every: n (one after every n-th beat of the rhythm; 0: now and then), burst: beats in a row
    // (2: a couplet, 3 and up: a short run), cyc: ms between them, cell } or null. Fired at a
    // (a PVC from the anterior wall of the RV: left bundle branch block shape, upright and about 17 mm in II and III; of 40 sites
    // measured the RV outflow gave 32 mm)
    // fixed coupling, after the T wave (a PAC so that its QRS is), and only if no beat of the rhythm came first
    setEctopy(o) {
      if (!o) { this.ectopy = null; return; }
      const v = o.chamber !== 'a', cell = o.cell !== undefined ? o.cell : v ? this.vtExitCell({ lab: LAB.RV, z: 0.6, phi: 0.8 }) : this.lowAtrialCell();
      this.ectopy = { chamber: v ? 'v' : 'a', every: o.every || 0, burst: Math.max(1, o.burst || 1), cyc: o.cyc || (v ? 360 : 390), cell, handled: this.t, n: 0, next: o.every || 3, at: 0, last: -1e9, quiet: -1e9, coup: 0 };
    }
    _runEctopy(t) {
      const e = this.ectopy, v = e.chamber === 'v', a = this.arrhythmia && this.arrhythmia.type;
      if (a && a !== 'ectopic' && (!v || !(a === 'af' || a === 'flutter' || a === 'mat'))) { e.at = 0; return; }
      const lg = v ? this.log.vent : this.log.atrial, b = lg[lg.length - 1];
      if (!b) return;
      if (e.at && b.on > e.handled) e.at = 0;
      if (e.at) {
        if (t >= e.at) {
          this.stimulate(e.cell, t);
          for (let i = 1; i < e.burst; i++) this.stimulateAt(e.cell, t + i * e.cyc);   // (a couplet or a short run: the beats after the first)
          e.last = t + (e.burst - 1) * e.cyc; e.quiet = e.last + 400; e.at = 0;
        }
        return;
      }
      if (b.on <= e.handled || b.on < e.quiet) { e.handled = Math.max(e.handled, b.on); return; }
      if (v ? Math.abs(b.on - e.last) < 80 : b.on > e.last - 10 && b.on < e.last + 120) { e.handled = b.on; return; }
      if (t < b.on + (v ? 210 : 60)) return;   // (its T end is known by then: qtEnd)
      e.handled = b.on;
      if (++e.n < e.next) return;
      e.n = 0; e.next = e.every || 3 + Math.floor(4 * this.rand());
      const sinus = this.pacemakers.find((pm) => pm.name === 'sinus'), qt = this.qtEnd(), min = qt + (v ? 40 : 10), want = v ? qt + 60 : Math.max(380, 0.6 * (sinus ? sinus.cl : 800));
      if (e.coup < min || e.coup > want + 60) e.coup = want;   // (kept from beat to beat, unless the rate has changed)
      e.at = b.on + e.coup;
    }
    // the low right-atrial focus of the ectopic atrial rhythm: the nearest right-atrial cell to the AV node at least ectopicDist mm away
    lowAtrialCell() {
      const M = this.M, a0 = M.avn[0]; let c = -1, best = Infinity;
      for (let q = 0; q < M.nVox; q++) {
        if (M.kind[q] !== KIND.ATRIAL || M.seg[q] || M.A.label[q] !== LAB.RA) continue;
        const d = Math.hypot(M.x[q] - M.x[a0], M.y[q] - M.y[a0], M.z[q] - M.z[a0]);
        if (d >= this.P.ectopicDist && d < best) { best = d; c = q; }
      }
      return c;
    }

    // ---- Arrhythmias ---------------------------------------------------------
    // Sustained arrhythmias are produced by drivers placed in the tissue: the
    // activation they launch spreads, collides, meets refractory tissue and
    // reaches the ventricles through the AV node like any other wave, so the
    // ventricular response, the ECG and the AV relationship all emerge.
    //   af      — many left- and right-atrial foci firing at random short cycle
    //             lengths: multiple wavelets, irregular AV-nodal penetration
    //   flutter — a stimulus circulating around the tricuspid ring (typical,
    //             counterclockwise: up the septum, down the free wall)
    //   ectopic — one low right-atrial focus (near the coronary-sinus ostium)
    //             replacing the sinus node at the sinus rate: inverted P in the
    //             inferior leads, short PR
    //   mat     — four atrial foci taking turns irregularly at the set atrial rate (±25%)
    //   vt      — one ventricular focus at a fixed fast rate (monomorphic VT)
    //   vf      — many ventricular foci at random short cycle lengths
    startArrhythmia(type, opts = {}) {
      const M = this.M, A = M.A, P = this.P, r = this.rand;
      this.stopArrhythmia();
      const pick = (f, n) => { const pool = []; for (let c = 0; c < M.nVox; c++) if (f(c)) pool.push(c); const out = []; for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]); return out; };
      const atrial = (lab) => (c) => M.kind[c] === KIND.ATRIAL && A.label[c] === lab && !M.seg[c];
      const vent = (c) => M.kind[c] === KIND.VENT;
      const rand = (a, b) => () => a + (b - a) * r();
      if (type === 'af') {
        const foci = pick(atrial(LAB.LA), P.afFociLA).concat(pick(atrial(LAB.RA), P.afFociRA));
        for (const c of foci) this.drivers.push({ kind: 'focus', cell: c, next: this.t + r() * 150, cl: rand(P.afClMin, P.afClMax) });
      } else if (type === 'flutter') {
        // Typical flutter is macro-re-entry around the tricuspid annulus. The
        // circuit is enforced by letting right-atrial tissue conduct only one
        // way around the annulus (counterclockwise seen from the apex: up the
        // septum, down the free wall; clockwise reverses it), with slower
        // conduction in the circuit (most of all in the cavotricuspid
        // isthmus). One stimulus at the isthmus then circulates by itself;
        // the left atrium follows passively through the interatrial routes.
        const fl = M.flutterGeometry();
        const side = new Int8Array(M.nVox); for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.ATRIAL) side[c] = A.label[c] === LAB.RA ? 1 : -1;
        this._flutterGate = { ang: fl.ang, side, upperLA: fl.upperLA, dir: opts.clockwise ? -1 : 1, tol: P.flutterGateTol };
        const slowed = [];
        // (conduction near the annulus axis is slowed in proportion, so no short
        // cut around the axis outruns the circuit's angular speed)
        for (let c = 0; c < M.nVox; c++) if (isFinite(fl.ang[c])) {
          slowed.push([c, this.cvMul[c]]);
          this.cvMul[c] *= (fl.isthmus[c] ? P.flutterIsthmusSlow : P.flutterRingSlow) * Math.max(1, P.flutterRadius / fl.radius[c]);
        }
        this.drivers.push({ kind: 'watch', slowed, cell: fl.start[0], lastAct: this.tAct[fl.start[0]], cls: [] });
        for (const c of fl.start) this.schedule(c, this.t);
      } else if (type === 'ectopic') {
        // nearest right-atrial cell to the AV node at least ectopicDist mm away from it
        const a0 = M.avn[0]; let c = -1, best = Infinity;
        for (let q = 0; q < M.nVox; q++) {
          if (!atrial(LAB.RA)(q)) continue;
          const d = Math.hypot(M.x[q] - M.x[a0], M.y[q] - M.y[a0], M.z[q] - M.z[a0]);
          if (d >= P.ectopicDist && d < best) { best = d; c = q; }
        }
        if (opts.cell !== undefined) c = opts.cell;
        const sinus = this.pacemakers.find((pm) => pm.name === 'sinus');
        this.drivers.push({ kind: 'focus', cell: c, next: this.t + 100, cl: () => (sinus ? sinus.cl : 800) });
      } else if (type === 'mat') {
        const foci = opts.cells && opts.cells.length >= 3 ? opts.cells : pick((c) => M.kind[c] === KIND.ATRIAL && !M.seg[c], 4);
        // cycle lengths vary ±25% around the atrial rate (the sinus rate setting)
        const sinus = this.pacemakers.find((pm) => pm.name === 'sinus');
        this.drivers.push({ kind: 'rotate', cells: foci, next: this.t + 200, cl: () => (sinus ? sinus.cl : 500) * (0.75 + 0.5 * r()) });
      } else if (type === 'vt' && opts.circuit) {
        // (a reentrant circuit: see vtcErpOMin)
        const c = opts.cell !== undefined ? opts.cell : pick(vent, 1)[0], cl = opts.cl || P.vtCl;
        const fast = Math.max(0, Math.min(1, (400 - cl) / 150)), erpO = opts.erpO || P.vtcErpOMin + (P.vtcErpOMax - P.vtcErpOMin) * r() - P.vtcFastShift * fast;
        const win = opts.win || P.vtcWinMin + (P.vtcWinMax - P.vtcWinMin) * r(), pEnd = opts.pEnd !== undefined ? opts.pEnd : P.vtcPEndMin + (P.vtcPEndMax - P.vtcPEndMin) * r();
        this.drivers.push({ kind: 'circuit', cell: c, cl, erpA: (erpO - win) * cl, erpO: erpO * cl, pEnd, head: this.t - cl, next: this.t, fired: -1e9, seen: this.tAct[c] });
      } else if (type === 'vt') {
        const c = opts.cell !== undefined ? opts.cell : pick(vent, 1)[0];
        this.drivers.push({ kind: 'focus', cell: c, next: this.t, cl: () => opts.cl || P.vtCl });
      } else if (type === 'tdp') {
        // torsades de pointes (Round 53): one ventricular focus at tdpCl whose site moves a step every beat around a loop
        // over the LV epicardium (around the ventricle while swinging between apex and base), so the QRS axis turns
        // through a full circle every tdpSteps beats: the QRS "twists" around the baseline, its amplitude waxing and waning
        const A = M.A, path = [];
        for (let i = 0; i < P.tdpSteps; i++) {
          const th = 2 * Math.PI * i / P.tdpSteps, ph = -Math.PI + th, z = 0.42 + 0.3 * Math.cos(th);
          let best = -1, bd = Infinity;
          for (let c = 0; c < M.nVox; c++) if (vent(c) && A.label[c] === LAB.LV && A.epi[c]) { let dp = Math.abs(A.phi[c] - ph); if (dp > Math.PI) dp = 2 * Math.PI - dp; const d = dp * dp + 4 * (A.zuvc[c] - z) ** 2; if (d < bd) { bd = d; best = c; } }
          if (best >= 0) path.push(best);
        }
        this.drivers.push({ kind: 'tdp', cells: path, i: 0, next: this.t, cl: () => P.tdpCl * (0.92 + 0.16 * r()), end: opts.runs ? this.t + P.tdpRunMin + (P.tdpRunMax - P.tdpRunMin) * r() : Infinity, runs: !!opts.runs });
      } else if (type === 'vf') {
        if (P.vfScatter) {
          // (scattered wavelets: each stimulus at a new random spot in the ventricular muscle, every vfScatterMin–Max ms; only
          // patches that have just recovered respond, so the wavelets are small, many and colliding, with no fixed source)
          const cells = []; for (let c = 0; c < M.nVox; c++) if (vent(c)) cells.push(c);
          this._vfHet = null;   // (a new patchwork for each episode)
          this.drivers.push({ kind: 'scatter', cells, next: this.t, cl: rand(P.vfScatterMin, P.vfScatterMax) });
        } else for (const c of pick(vent, P.vfFoci)) this.drivers.push({ kind: 'focus', cell: c, next: this.t + r() * 120, cl: rand(P.vfClMin, P.vfClMax) });
      } else throw new Error('unknown arrhythmia ' + type);
      this.arrhythmia = { type, t: this.t, cell: opts.cell, clockwise: !!opts.clockwise };
      if (opts.exit) this.arrhythmia.exit = opts.exit;   // (VT: its exit site, a VT_EXITS key or 'scar')
      this.rhythmChangedAt = this.t;
      if (type === 'vt' || type === 'vf' || type === 'tdp') { this._ventArr = true; this._applyAvn(); }
    }
    // substrate for R-on-T ventricular fibrillation: acute ischaemia (minutes
    // to ~2 days after onset)
    vulnerable() { return this.insults.length > 0 && this.ischemiaHours >= 0.1 && this.ischemiaHours <= 48; }
    // a healed infarct (an occlusion, ischaemia time above scarVtH) with scar in it: the substrate for scar-related VT
    scarSubstrate() { return this.ischemiaHours > this.P.scarVtH && this.nDead > 0 && this.insults.some((x) => x.kind === 'occlusion'); }
    // the scar's border: living ventricular cells next to a healed infarct's scar (the LV endocardial ones when there are
    // any: the exit of most scar VTs); scarExitCell(u), u in [0, 1), picks one (the sim's rand when omitted)
    scarBorderCells() {
      const M = this.M, A = M.A, ph = this.phantom, all = [], endo = [];
      if (!ph) return all;
      if (!this.scarSubstrate()) return all;
      for (let c = 0; c < M.nVox; c++) {   // (any living cell next to the scar: a salvaged rim can sit inside or outside the territory)
        if (M.kind[c] !== KIND.VENT || ph[c] || this.blocked[c]) continue;
        let edge = false; for (let e = M.start[c]; e < M.start[c + 1]; e++) if (ph[M.nbr[e]]) { edge = true; break; }
        // (off the septum: next to the Purkinje-rich septal endocardium the VT spreads too fast, a QRS under 120 ms on the
        // app's heart (round 59); nor at the very apex, where the angle around the ventricle has no meaning)
        if (edge) { all.push(c); if (A.endo[c] && A.label[c] === LAB.LV && Math.abs(A.phi[c]) > 0.6 && A.zuvc[c] > 0.1) endo.push(c); }
      }
      return endo.length >= 8 ? endo : all;   // (the LV's inner border: most scar VTs exit there; an RV-only scar uses its own border)
    }
    scarExitCell(u) { const b = this.scarBorderCells(); return b.length ? b[Math.min(b.length - 1, Math.floor((u === undefined ? this.rand() : u) * b.length))] : -1; }
    // the cell of a named VT exit site (VT_EXITS)
    vtExitCell(key) {
      const x = typeof key === 'object' ? key : VT_EXITS[key], M = this.M, A = M.A; if (!x) return -1;
      let best = -1, bd = Infinity;
      for (let c = 0; c < M.nVox; c++) {
        if (M.kind[c] !== KIND.VENT || A.label[c] !== x.lab || !A.endo[c]) continue;
        const dp = Math.atan2(Math.sin(A.phi[c] - x.phi), Math.cos(A.phi[c] - x.phi)), d = (A.zuvc[c] - x.z) ** 2 + 0.25 * dp * dp;
        if (d < bd) { bd = d; best = c; }
      }
      return best;
    }

    // the end of the last beat's T wave, in ms after its QRS onset: 90% of the ventricular myocardium that beat activated has
    // finished repolarising (each cell's repolarisation window is centred on its APD, repW wide). Cached per beat once the
    // beat is complete. Used to keep AF's next conducted beat and Training's premature beats off the T wave
    qtEnd() {
      const v = this.log.vent[this.log.vent.length - 1];
      if (!v) return this._qtVal || 400;
      if (this._qtFor === v.on) return this._qtVal;
      if (this.t < v.on + 200 && this._qtVal) return this._qtVal;   // (the beat still under way: the one before)
      const M = this.M, vals = [];
      for (let c = 0; c < M.nVox; c++) if (M.kind[c] === KIND.VENT && this.tAct[c] >= v.on - 20) vals.push(this.repEnd[c] + 0.5 * this.repW[c]);
      if (vals.length < 50) return this._qtVal || 400;
      vals.sort((a, b) => a - b);
      const q = vals[Math.floor(0.9 * (vals.length - 1))] - v.on;
      if (this.t > v.on + 200) { this._qtFor = v.on; this._qtVal = q; }
      return q;
    }
    // AF: would a QRS at time t land on the last beat's T wave? (its end (qtEnd) plus afQtGap, plus a random 0–afQtJitter
    // drawn once per beat: one fixed limit lined every early beat up at it, and the response looked regular)
    _afOnT(t) {
      const P = this.P, v = this.log.vent[this.log.vent.length - 1], lim = v.on + this.qtEnd() + P.afQtGap;
      if (t >= lim + P.afQtJitter) return false;
      if (this._afJitFor !== v.on) { this._afJitFor = v.on; this._afJit = this.rand() * P.afQtJitter; }
      return t < lim + this._afJit;
    }
    // ventricular response in AF and flutter (bpm; null = natural for flutter, default for AF)
    // opts.variable (flutter): conduction ratios drawn at random beat by beat (e.g. [2, 4]: variable 2:1–4:1 block),
    // so the response is irregular; bpm then only sets the first ratio
    setVentricularResponse(bpm, opts = {}) {
      this.vResponse = bpm || null;
      this.vVariable = Array.isArray(opts.variable) && opts.variable.length ? opts.variable.slice() : null;
      if (this.erpExtra) this._applyAvn();
      if (this.arrhythmia && this.arrhythmia.type === 'flutter') this._setFlutterRatio();
    }
    // flutter: the AV node conducts one in N flutter waves (N from the set ventricular rate). The gate
    // passes the first wave arriving once the target RR has nearly elapsed since the last one it passed,
    // so waves blocked in the node are not counted twice. The gate sits at the top of the node, ahead of
    // its natural 2:1 block (counted lower down, a 4:1 setting gave 8:1 and odd ratios were impossible)
    _setFlutterRatio() {
      const d = this.drivers.find((x) => x.kind === 'watch');
      const cl = d && d.cls.length ? d.cls.reduce((a, b) => a + b, 0) / d.cls.length : 175;
      const n = this.vResponse ? Math.max(2, Math.round(60000 / this.vResponse / cl)) : 0;
      // (the slow pathway enters the node lower down: its last cell is gated by the same rule)
      const slow = this.M.avnSlow || [];
      this._flutterRatio = n ? { cell: this.M.avn[0], cells: new Set([this.M.avn[0]].concat(slow.length ? [slow[slow.length - 1]] : [])), n, rr: n * cl, cl, lastPass: -1e9, lastT: -1e9, last: true, variable: this.vVariable } : null;
    }
    _flutterPass(ta) {
      const g = this._flutterRatio;
      if (ta - g.lastT < 60) return g.last;                    // converging wavelets share one decision
      g.lastT = ta; g.last = ta - g.lastPass >= g.rr - 0.5 * g.cl;
      if (g.last) { g.lastPass = ta; if (g.variable) g.rr = g.variable[Math.floor(this.rand() * g.variable.length)] * g.cl; }
      return g.last;
    }

    stopArrhythmia() {
      for (const d of this.drivers) if (d.slowed) for (const [c, v] of d.slowed) this.cvMul[c] = v;
      if (this.drivers.length) this.rhythmChangedAt = this.t;
      this.drivers = []; this.arrhythmia = null; this._flutterGate = null; this._flutterRatio = null;
      if (this._ventArr) { this._ventArr = false; this._applyAvn(); }
    }

    _runDrivers(t) {
      for (const d of this.drivers.slice()) {
        if (d.kind === 'circuit') { this._runCircuit(d, t); continue; }
        if (d.kind === 'tdp' && t >= d.end) {   // (torsades in runs: this run stops by itself, or turns into VF)
          const P = this.P, r = this.rand;
          if (r() < P.tdpVfP) { this.startArrhythmia('vf'); return; }
          this.drivers = this.drivers.filter((x) => x !== d); this._ventArr = false; this._applyAvn(); this.rhythmChangedAt = t;
          this.arrhythmia.pausedRun = { cells: d.cells, resumeAt: t + P.tdpPauseMin + (P.tdpPauseMax - P.tdpPauseMin) * r() };
          continue;
        }
        if (d.kind === 'watch') {                                // flutter: measure the circuit's cycle length
          const a = this.tAct[d.cell];
          if (a !== d.lastAct) {
            if (a - d.lastAct < 400) { d.cls.push(a - d.lastAct); if (d.cls.length > 12) d.cls.shift(); }
            d.lastAct = a;
            if (this.vResponse && d.cls.length === 4) this._setFlutterRatio();
          }
          continue;
        }
        if (t >= d.next) {
          const c = d.kind === 'rotate' || d.kind === 'scatter' ? d.cells[Math.floor(this.rand() * d.cells.length)] : d.kind === 'tdp' ? d.cells[d.i++ % d.cells.length] : d.cell;
          if (d.kind === 'rotate') { this.fireLog.push({ name: 'focus', t, cell: c }); if (this.fireLog.length > 40) this.fireLog.shift(); }   // (which MAT focus fired: read by the training generator)
          if (t >= this.refEnd[c] && !this.blocked[c]) this.schedule(c, t);
          if (d.kind === 'scatter') for (let k = 1; k < this.P.vfScatterN; k++) { const q = d.cells[Math.floor(this.rand() * d.cells.length)]; if (t >= this.refEnd[q] && !this.blocked[q]) this.schedule(q, t); }
          d.next = t + d.cl();
        }
      }
    }

    // a reentrant VT circuit (see vtcErpOMin): watch its exit cell for waves from outside, and fire it every cycle
    _runCircuit(d, t) {
      const P = this.P, a = this.tAct[d.cell], log = (k) => { (this.vtcLog = this.vtcLog || []).push({ t, k, cl: d.cl }); if (this.vtcLog.length > 60) this.vtcLog.shift(); };
      if (a !== d.seen) {
        d.seen = a;
        if (Math.abs(a - d.fired) > 6) {   // (not its own exit: a wave from outside reached the circuit)
          const iv = a - d.head, j = (this.rand() * 2 - 1) * P.vtcJitter * d.cl, erpO = d.erpO + j, erpA = d.erpA + j;
          const paced = a - this._lastVPace < 1.2 * d.cl;   // (a paced wave: a ventricular pulse within the last cycle)
          if (iv >= erpO || (iv >= erpA && (!paced || d.lock))) { d.head = a; d.next = a + d.cl; log('reset'); }   // (just sped up by this train: its other pulses entrain the new circuit)
          else if (iv >= erpA) {
            const pa = P.vtcAccBase + P.vtcAccSlope * Math.max(0, P.vtcAccFrac - (this.lastPaceIv || 1e9) / d.cl);
            if (this.rand() < d.pEnd) { this.drivers = this.drivers.filter((x) => x !== d); log('end'); if (!this.drivers.length) this.stopArrhythmia(); return; }
            if (this.rand() < pa) {
              const cl = Math.round(d.cl * P.vtcAccMul); log('accel');
              if (cl < P.vtcVfCl) { this.drivers = this.drivers.filter((x) => x !== d); this.startArrhythmia('vf'); return; }
              Object.assign(d, { cl, erpA: d.erpA / d.cl * cl, erpO: d.erpO / d.cl * cl, head: a, next: a + cl, lock: true });
            } else { d.head = a; d.next = a + d.cl; log('reset'); }
          }
          // (earlier: the circuit's entrance is still refractory; the wave goes no further)
        }
      }
      if (t >= d.next) {
        if (d.lock && !(t - this._lastVPace < 1.5 * d.cl)) d.lock = false;   // (the train is over)
        if (t >= this.refEnd[d.cell] && !this.blocked[d.cell]) { this.schedule(d.cell, t); d.fired = t; }   // (else: exit block, the tissue outside still refractory)
        d.head = t; d.next = t + d.cl;
      }
    }
    // DC shock: every excitable cell is depolarised at once, so no wavefront
    // can find excitable tissue ahead of it; drivers stop; the sinus node
    // (reset by the shock) takes over again.
    // end every wave in the atria (and nothing else): leaving AF for another rhythm, so no fibrillatory wavelet
    // survives in the left atrium (the ventricles and the conduction system are untouched)
    resetAtria() {
      const M = this.M, t = this.t;
      for (let c = 0; c < M.nCells; c++) {
        if (M.kind[c] !== KIND.ATRIAL || M.seg[c] || this.blocked[c]) continue;
        if (t < this.refEnd[c]) this.refEnd[c] = Math.max(this.refEnd[c], t + this.P.shockRefractory);
        this.arrive[c] = Infinity;
      }
      this.rhythmChangedAt = t;
    }
    // (opts.energy, J: an ICD shock, which can fail (see dft); none: always succeeds, as before. Returns true when it worked)
    shock(opts = {}) {
      if (opts.energy !== undefined && this.drivers.length) {
        if (this.dftJ === undefined) this.dftJ = this.P.dftMin + (this.P.dftMax - this.P.dftMin) * this.rand();
        const vt = this.arrhythmia && this.arrhythmia.type === 'vt', need = this.dftJ * (vt ? 1 / 3 : 1);
        const p = 1 / (1 + Math.exp(-(opts.energy - need) / this.P.shockWidth));
        if (this.rand() >= p) { this.shockLog = (this.shockLog || []).concat([{ t: this.t, failed: true, energy: opts.energy }]).slice(-10); return false; }
      }
      this.stopArrhythmia();
      const M = this.M, t = this.t;
      // (tissue already refractory has its refractoriness prolonged by the
      // shock, and pending wavefronts are cancelled, so no wave survives)
      for (let c = 0; c < M.nCells; c++) {
        if (!M.kind[c] || this.blocked[c]) continue;
        if (t >= this.refEnd[c]) this.schedule(c, t);
        else { this.refEnd[c] = Math.max(this.refEnd[c], t + this.P.shockRefractory); this.arrive[c] = Infinity; }
      }
      this.shockLog = (this.shockLog || []).concat([{ t }]).slice(-10);
      this.rhythmChangedAt = t;
      return true;
    }

    // Adenosine (IV bolus): after ~1 s, transient complete AV-nodal block for
    // a few seconds. Terminates re-entry that uses the AV node (AVNRT,
    // AVRT) and exposes atrial activity in flutter and AF; accessory
    // pathways are not affected.
    giveAdenosine() { this.adenosine = { start: this.t + this.P.adenosineDelay, end: this.t + this.P.adenosineDelay + this.P.adenosineBlock }; this.rhythmChangedAt = this.adenosine.start; }

    // a stimulus delivered at a set (future) time; refractory tissue ignores it
    // a pacing pulse from a lead (pacemaker module): the stimulus at the tip (captures unless refractory or blocked) and its
    // spike on the ECG. site: a leadSites() key or { tip, ring }; opts.unipolar: tip to can (a large spike), else tip to ring;
    // opts.volts: the output (the spike's size scales with it; paceRefV, the nominal 2.0 V, if not given); opts.capture: false
    // for a pulse below threshold
    pace(site, opts = {}) {
      const s = typeof site === 'string' ? this.M.leadSites()[site] : site, t = Math.max(opts.time || this.t, this.t);
      // (opts.capture false: the output is below the lead's threshold: the spike without a capture)
      const rec = opts.capture === false ? { t, cell: s.tip, kind: s.chamber, captured: false } : this.stimulate(s.tip, t); rec.paced = true;
      if (s.chamber === 'ventricle') { this.lastPaceIv = this._lastVPace !== undefined ? t - this._lastVPace : null; this._lastVPace = t; }
      (this.paceSpikes = this.paceSpikes || []).push({ t, tip: s.tip, ring: s.ring, unipolar: !!opts.unipolar, amp: (opts.volts || this.P.paceRefV) / this.P.paceRefV });
      if (this.paceSpikes.length > 8) this.paceSpikes.shift();
      return rec;
    }
    // an electrogram sample (pacemaker module): Σ w·(Vm − Vrest) over the channel's cells (Model.egmWeights), × egmGain (mV)
    egmSample(ch, t = this.t) {
      const idx = ch.idx, w = ch.w, tA = this.tAct, apd = this.apd, rw = this.repW, vR = this.vRest, vA = this.vAmp, pd = this.pDecl, nN = this.notchN, uw = this.P.upW, n = idx.length; let s = 0;
      for (let i = 0; i < n; i++) {
        const c = idx[i], q = t - tA[c], a = apd[c], h = 0.5 * rw[c]; if (q <= 0 || q >= a + h) continue;   // (at rest: nothing)
        // (on the plateau, most of the time: vm()'s straight line, without the call; the same value to the last bit)
        if (q >= uw && q <= a - h && !nN[c]) { const vr = vR[c]; s += w[i] * (vr + vA[c] * (1 - pd[c] * (q / a)) - vr); }
        else s += w[i] * (this.vm(c, t) - vR[c]);
      }
      return s * this.P.egmGain;
    }
    stimulateAt(c, time) { (this.timedStims = this.timedStims || []).push({ c, time: Math.round(time) }); }
    // time of the next sinus discharge
    nextSinus() { const pm = this.pacemakers.find((p) => p.name === 'sinus'); return pm ? Math.max(this.t, this.tAct[pm.cell] + pm.cl) : this.t; }

    schedule(c, time) {
      if (time >= this.arrive[c] && this.arrive[c] > this.tAct[c]) return;  // already sooner
      this.arrive[c] = time;
      const b = Math.floor(time);
      if (b - this.t >= RING) return;
      this.buckets[((b % RING) + RING) % RING].push(c, time);
    }


    _activate(c, ta) {
      const P = this.P;
      // diastolic interval since previous repolarisation
      const DI = ta - this.repEnd[c];
      let apd = this.apdMax[c] * (1 - P.restA * Math.exp(-Math.max(DI, 0) / P.restTau));
      // (VF: a fixed patchwork of refractoriness, each ventricular cell's APD 0–vfApdHet longer, drawn when VF starts: it keeps
      // breaking the wavefronts, as in real VF; without it the scattered wavelets could settle within seconds into one stable
      // rotor, a regular VT-like wave. Longer only: shorter APDs leave the ECG's fast plateau sums (16× the cells summed one
      // by one, 2.6× the time). 0.4 slowed it to ~175/min and ~3 mm on the app's heart; 0.2 keeps ~350/min)
      if (P.vfApdHet && c < this.M.nVox && this.arrhythmia && this.arrhythmia.type === 'vf' && this.M.kind[c] === KIND.VENT) {
        if (!this._vfHet) { this._vfHet = new Float32Array(this.M.nVox); for (let q = 0; q < this.M.nVox; q++) this._vfHet[q] = 1 + P.vfApdHet * this.rand(); }
        apd *= this._vfHet[c];
        // (and no shorter than vfApdMin: the scattered stimuli otherwise drove some episodes into a degenerate state, every
        // patch re-firing the moment it recovered, its APD collapsing: ~600/min, ~3 mm, twice the computing)
        if (apd < P.vfApdMin) apd = P.vfApdMin;
      }
      // atrial refractoriness floor at the fastest rates; in flutter the circuit
      // turns with an excitable gap at ~200 ms (≈300/min), not at the refractory limit of AF
      // (the left atrium, driven passively, keeps its own floor: at the flutter floor it could not follow
      // every turn of the circuit and dropped waves irregularly, which made flutter look like AF)
      const apdMinA = this._flutterGate && this._flutterGate.side[c] > 0 ? P.flutterApdMin : P.apdMinAtrial;
      if (this.M.kind[c] === KIND.ATRIAL) {
        if (this._fibHet) apd *= this._fibHet[c];
        const floor = this._fibHet ? apdMinA * this._fibHet[c] : apdMinA;
        if (apd < floor) apd = floor;
      }
      this.tAct[c] = ta; this.apd[c] = apd;
      // (flutter: this activation's weight on the ECG, held until the cell's next one, so it changes without a step)
      if (this.M.kind[c] === KIND.ATRIAL && (this._flutterGate || this._ecgG || this._afBlocked())) {
        const fg = this._flutterGate, g = c >= this.M.nVox ? 1 : fg ? (fg.side[c] > 0 ? P.flutterRaGain : P.flutterLaGain) : this._afBlocked() ? P.afBlockGain[this.M.A.label[c] === LAB.RA ? 0 : 1] : 1;
        (this._ecgG || (this._ecgG = new Float32Array(this.tAct.length).fill(1)))[c] = g;
      }
      // The atrial repolarisation (Ta wave) grows more synchronous at fast rates: a share of the atrial cells, from none at
      // an APD of taSyncApd[0] to all at taSyncApd[1] (≈ 150/min), repolarise over the shorter window repWAtrialFast (the
      // cells mixed by a fixed hash). A compact Ta wave, with the PR shortened by sympathetic tone (avnToneExpTachy), lands
      // on the J point: the J-point dip and quickly up-sloping ST of sinus tachycardia (exercise). At rest nothing changes.
      // Only in sinus beats (the atria activated within 250 ms of a sinus firing): not in atrial arrhythmias (their f and F
      // waves), reentry (AVNRT's retrograde P stays hidden), nor in inflamed atria (pericarditis' PR depression)
      if (this.M.kind[c] === KIND.ATRIAL && c < this.M.nVox) {
        this.repW[c] = P.repWAtrial;
        if (ta - (this._sinusFireT ?? -1e9) < 250 && !(this.arrhythmia && ATRIAL_ARR.has(this.arrhythmia.type)) && Math.abs(this.pDecl[c] - P.plateauDecline) < 1e-6) {
          const [a0, a1] = P.taSyncApd, f = Math.min(1, Math.max(0, (a0 - apd) / (a0 - a1)));
          if (f > 0 && ((c * 0.6180339887) % 1) < f) this.repW[c] = P.repWAtrialFast;
        }
      }
      this.repEnd[c] = ta + apd;
      this.refEnd[c] = ta + apd * P.erpFrac + this.erpExtra[c];
      this.arrive[c] = Infinity;
      if (this._pendingStim && this._pendingStim.cell === c) { this._pendingStim.captured = true; this._pendingStim = null; }
      if (c < this.M.nVox && this.M.kind[c]) this._ecgEnter(c, ta, this.apd[c]);
      if (this._raWave && this.atria && this.atria.ra && c < this.M.nVox && this._raWave[c] && !(this._raIn || (this._raIn = new Uint8Array(this.M.nVox)))[c]) { this._raIn[c] = 1; (this._raList || (this._raList = [])).push(c); }
      this._logActivation(c, ta);
      // propagate
      const M = this.M, st = M.start, nb = M.nbr, w0 = M.w0, nVox = M.nVox;
      const cvE = this.cvElec, blocked = this.blocked, cvMul = this.cvMul, refEnd = this.refEnd, repEnd = this.repEnd, cvK = this.cvK, cvTau = this.cvTau, arrive = this.arrive, tAct = this.tAct;
      const fg = this._flutterGate, iaSlow = this._iaSlow;
      const hfR = this._hfRetro, segs = M.seg, hfS = c < nVox && this._hfSept && this._hfSept[c] === 1 ? this._hfSept : null, hfSD = this.P.hfSeptalDelay;
      // AF: an impulse reaching the lower AV node (where the pathways join) before the last beat's T wave has ended (less
      // afQtGap) does not go on: the next QRS would land on that T. The random RR drawn below knew nothing of the QT, so
      // with a long QT (hypocalcaemia, hypothermia, hypokalaemia) the short cycles put the QRS on the T (the author: R on T).
      // (checked here, against the beat that has just ended, not as a floor set at the previous conduction: that used the
      // QT of the beat before, too short after a long pause, and every wave it blocked re-armed the node and slowed it)
      const afJoin = this.arrhythmia && this.arrhythmia.type === 'af' ? M.avn[M.avn.length - 2] : -1;
      for (let e = st[c]; e < st[c + 1]; e++) {
        const j = nb[e];
        if (blocked[j]) { if (this._pOn && this.phantom[j] && ta + w0[e] * cvMul[j] - this._pAct[j] >= P.scarRefractory) this.schedule(j, ta + w0[e] * cvMul[j]); continue; }
        let tau = w0[e] * cvMul[j] * cvE[j];
        if (hfR && j >= nVox && c < nVox && segs[j] === SEG.PURK_LV) tau += hfR;   // (heart failure: slow LV Purkinje entry)
        if (hfS && j < nVox && hfS[j] === 2) tau += hfSD;   // (heart failure: slow crossing of the septum, right to left)
        if (fg && j < nVox && c < nVox) {          // one-way conduction around the annulus (flutter circuit)
          const a = fg.ang[c], b = fg.ang[j];
          if (a === a && b === b) { let d = b - a; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI; if (d * fg.dir < -fg.tol) continue; }
          else if (fg.side[c] < 0 && fg.side[j] > 0) continue;   // LA back into RA: no short cut around the circuit
          else if (fg.side[c] > 0 && fg.side[j] < 0 && fg.upperLA[j]) tau *= P.flutterBachmannSlow;   // LA driven from below (CS), not over Bachmann's bundle
        }
        if (iaSlow && j < nVox && c < nVox && this._atrialSide[c] > 0 && this._atrialSide[j] < 0) tau *= iaSlow;   // RA→LA delay (LAE)
        const tEst = ta + tau;
        if (tEst < refEnd[j]) continue;               // will meet refractory tissue
        if (j === afJoin && this.log.vent.length && this._afOnT(tEst + P.afJoinToQrs)) continue;
        // (already due sooner from another neighbour: the slowing below only makes this arrival later, so schedule() would
        // drop it. Skipping the exponential here is most of the saving at fast rates; Round 73)
        const aj = arrive[j]; if (tEst >= aj && aj > tAct[j]) continue;
        const dij = tEst - repEnd[j], ct = cvTau[j];
        if (dij < 12 * ct) tau *= 1 + cvK[j] * Math.exp(-Math.max(dij, 0) / ct);   // (fully recovered tissue: no slowing)
        const tArr = ta + tau;
        if (tArr < arrive[j] || arrive[j] <= tAct[j]) this.schedule(j, tArr);
      }
      // AF: concealed conduction. Fibrillatory impulses that penetrate the AV
      // node leave its lower part (where fast and slow pathways join)
      // refractory for a random time around the target RR, so the response
      // is irregularly irregular at the ventricular rate set by the user.
      const avnJoin = this.M.avn[this.M.avn.length - 2];
      // (and at the top of the node: each impulse that enters leaves it refractory a random while longer, so it does
      // not fire on its own recovery clock and the response is not whole multiples of one cycle)
      if (P.afAvnTopJitter && (c === this.M.avn[0] || c === (this.M.avnSlow || [])[0]) && this.arrhythmia && this.arrhythmia.type === 'af') this.refEnd[c] += P.afAvnTopJitter * Math.pow(Math.min(1, 60000 / (this.vResponse || P.afDefaultRate) / 600), P.afJitterExp) * this.rand();   // (less at fast rates, so a rapid response is reachable)
      if (c === avnJoin && this.arrhythmia && this.arrhythmia.type === 'af') {
        // the mean rate meets the setting: the gate's wait is scaled by _afS (from afRrScale), which follows the beats
        // conducted, eased toward the setting a little each beat (afRrGain), since the wait for the next wave after the
        // gate reopens differs with the rate and the atria
        const target = 60000 / (this.vResponse || P.afDefaultRate);
        if (this._afS === undefined || this._afTarget !== target) { if (this._afS === undefined) this._afS = P.afRrScale; this._afTarget = target; this._afJoin = null; this._afM = 0; }
        let lastRR = 0;
        if (this._afJoin !== null && this._afJoin !== undefined) { const got = ta - this._afJoin; lastRR = got; if (got > 0 && got < 3 * target) {
          // (claude/pacemaker round 58: corrected on the running mean of the intervals (afRrAvg), not each one, so the
          // irregular intervals do not jerk it; the arithmetic mean meets the setting; floor afSMin)
          this._afM = this._afM ? this._afM + P.afRrAvg * (got - this._afM) : got;
          this._afS = Math.max(P.afSMin, Math.min(1.3, this._afS * Math.pow(target / this._afM, P.afRrGain)));
        } }
        this._afJoin = ta;
        const rr = target * this._afS;
        // (no very short interval straight after a long one, at least afLongShort of it: a long-short pair at fast rates
        // started a ventricular re-entry in the model)
        if (P.afLongShort && lastRR > 0 && lastRR < 3000) this.refEnd[c] = Math.max(this.refEnd[c], ta + P.afLongShort * lastRR);
        this.refEnd[c] = Math.max(this.refEnd[c], ta + rr * (1 - P.afIrregularity + 2 * P.afIrregularity * this.rand()) - P.afAvnToV);
      }
      // retrograde fast-pathway conduction (AVNRT bookkeeping): the top of the
      // AV node fired from below
      if (c === this.M.avn[0] && this.tAct[this.M.avn[1]] < ta && this.tAct[this.M.avn[1]] > ta - 60) {
        const log = this.retroLog || (this.retroLog = []); log.push({ t: ta }); if (log.length > 40) log.shift();
      }
      // vulnerable period: a ventricular stimulus captured on the T wave of an
      // ischaemic heart degenerates into ventricular fibrillation
      if (this._pendingRonT && c === this._pendingRonT) { this._pendingRonT = null; this.startArrhythmia('vf'); this.arrhythmia.trigger = 'R-on-T'; }
      // (a healed scar: the extrastimulus starts a reentrant VT exiting at the scar's border)
      if (this._pendingScarVt && c === this._pendingScarVt) {
        this._pendingScarVt = null; const x = this.scarExitCell(), P = this.P;
        if (x >= 0) { this.startArrhythmia('vt', { cell: x, circuit: true, cl: P.scarVtClMin + (P.scarVtClMax - P.scarVtClMin) * this.rand(), exit: 'scar' }); this.arrhythmia.trigger = 'scar'; }
      }
      // accessory pathway: fast, non-decremental, conducts both ways
      const ap = this.ap;
      if (ap && (c === ap.a || (c === ap.v && !ap.antegradeOnly)) && ta >= ap.refEnd) {   // (antegradeOnly: no retrograde conduction)
        ap.refEnd = ta + ap.erp;
        this.schedule(c === ap.a ? ap.v : ap.a, ta + ap.delay);
        const log = this.apLog || (this.apLog = []);
        log.push({ t: ta, dir: c === ap.a ? 'antegrade' : 'retrograde' }); if (log.length > 60) log.shift();
      }
    }

    // ---- Accessory pathway (Wolff–Parkinson–White) ---------------------------
    // A strand of working muscle bridging the AV ring at one site. It conducts
    // without the AV node's decrement, so the ventricle near its insertion is
    // pre-excited (short PR, delta wave) and the rest is activated by the
    // normal system: a fusion beat. Locations around the mitral and tricuspid rings.
    // opts.antegradeOnly: the pathway conducts atrium → ventricle only (no retrograde conduction): the substrate of antidromic
    // AVRT, whose circuit comes back up the AV node; opts.delay, opts.erp: its conduction delay and refractory period (ms)
    setAccessoryPathway(loc, opts = {}) {
      this.ap = null; this.apLocation = null;
      if (!loc) return;
      const site = this.M.accessorySite(loc);
      this.ap = { a: site.a, v: site.v, delay: opts.delay || this.P.apDelay, erp: opts.erp || this.P.apErp, refEnd: -Infinity, antegradeOnly: !!opts.antegradeOnly };
      this.apLocation = loc;
    }

    _logActivation(c, ta) {
      const k = this.M.kind[c];
      if (k === KIND.ATRIAL) {
        if (!this._curA || ta - this._curA.last > 60) { this._curA = { on: ta, last: ta, n: 0 }; this.log.atrial.push(this._curA); if (this.log.atrial.length > 50) this.log.atrial.shift(); }
        this._curA.last = ta; this._curA.n++;
      } else if (k === KIND.VENT) {
        if (!this._curV || ta - this._curV.last > 60) {
          this._curV = { on: ta, last: ta, n: 0, repEnd: 0, origin: c };
          this.log.vent.push(this._curV); if (this.log.vent.length > 50) this.log.vent.shift();
          const old = this.log.vent[this.log.vent.length - 6]; if (old) { delete old.ts; delete old.rs; }
        }
        this._curV.last = ta; this._curV.n++;
        this._curV.repEnd = Math.max(this._curV.repEnd, this.repEnd[c]);
        if (this.insults.length) { (this._curV.ts || (this._curV.ts = [])).push(ta); (this._curV.rs || (this._curV.rs = [])).push(this.repEnd[c]); }
      }
    }

    // End of the QRS and of repolarisation for a logged beat. With ischaemia a
    // few cells, reached late around necrosis or with greatly prolonged action
    // potentials, set the absolute extremes without showing on the ECG: the
    // ends are then the 99.5th activation percentile + 10 ms (the normal tail) and
    // the 98th repolarisation percentile.
    beatEnds(vb) {
      if (!vb.ts || vb.ts.length < 200) return { last: vb.last, repEnd: vb.repEnd };
      if (vb._ends && vb._ends.n === vb.ts.length) return vb._ends;
      const pc = (a, q) => { const b = Float64Array.from(a).sort(); return b[Math.floor(q * (b.length - 1))]; };
      return (vb._ends = { last: Math.min(vb.last, pc(vb.ts, 0.995) + 10), repEnd: pc(vb.rs, 0.98), n: vb.ts.length });
    }

    // Transmembrane potential of cell c at time t. Parametric action potential
    // with compact phases so most of it is cheap to sum:
    //   phase 0  smoothstep upstroke over upW ms
    //   phase 2  plateau declining linearly by plateauDecline·Amp over the APD
    //   phase 3  smoothstep repolarisation over a window repW centred on the APD
    vm(c, t) {
      const s = t - this.tAct[c], vr = this.vRest[c];
      const apd = this.apd[c], w = this.repW[c], uw = this.P.upW;
      if (s <= 0 || s >= apd + 0.5 * w) return vr;
      let up = 1; if (s < uw) { const x = s / uw; up = x * x * (3 - 2 * x); }
      let rep = 1; const r0 = apd - 0.5 * w;
      if (s > r0) { const x = (s - r0) / w; rep = 1 - x * x * (3 - 2 * x); }
      let pl = 1 - this.pDecl[c] * (s < apd ? s / apd : 1);
      const nn = this.notchN[c];   // (the notch: deepening to its lowest at notchMin, then recovering by notchMs; both capped to fit the APD)
      if (nn) { const e = this._nEnd(c); if (s < e) { const m = this._nMin(c); pl *= 1 - nn * (s < m ? (m > 0 ? s / m : 1) : 1 - (s - m) / (e - m)); } }
      return vr + this.vAmp[c] * up * pl * rep;
    }

    // the notch's end and lowest point (ms after activation), capped so the notch ends well before repolarisation starts (the
    // ECG pieces need it to): at most 55% of the APD, its lowest point at most 40% of that
    _nEnd(c) { return Math.min(this.notchMs[c], 0.55 * this.apd[c]); }
    _nMin(c) { return Math.min(this.notchMin[c], 0.4 * this._nEnd(c)); }

    phase(c, t = this.t) {
      const s = t - this.tAct[c], apd = this.apd[c], w = this.repW[c];
      if (s < 0 || s >= apd + 0.3 * w) return PHASE.REST;
      return s < apd - 0.3 * w ? PHASE.DEP : PHASE.REP;
    }

    // --- ECG list management -------------------------------------------------
    _dynAdd(c) { if (this.dynPos[c] < 0) { this.dynPos[c] = this.nDyn; this.dyn[this.nDyn++] = c; } }
    _dynRemove(c) {
      const q = this.dynPos[c]; if (q < 0) return;
      const last = this.dyn[--this.nDyn]; this.dyn[q] = last; this.dynPos[last] = q; this.dynPos[c] = -1;
    }
    // Plateau: Vm − Vrest = A(1 − p·(t − ta)/apd) = A(1 + p·ta/apd) − t·A·p/apd
    // Linear pieces: outside its upstroke a cell's Vm − Vrest is carried as a
    // straight line k0 − t·k1 in the running sums S0/S1 (exact on the plateau;
    // repolarisation is split into REP_SEG straight segments through the exact
    // AP shape). Only cells in their upstroke are summed sample by sample.
    _setPiece(c, piece) {
      const M = this.M, NE = M.NE, o = c * NE, W = this.W;
      let k0 = 0, k1 = 0;
      if (piece === FLAT) {                                  // plateau after the APD (pl = 1 − p), cancelled by the convolution
        k0 = this.vAmp[c] * (1 - this.pDecl[c]);
      } else if (piece === NOTCH || piece === NOTCH + 2) {   // the notch: down to its lowest point, then back up to the dome (two straight lines)
        const ta = this.tAct[c], tm = ta + Math.max(this.P.upW, this._nMin(c)), t0 = piece === NOTCH ? Math.ceil(ta + this.P.upW) : tm, t1 = piece === NOTCH ? tm : ta + this._nEnd(c), va = this.vm(c, t0) - this.vRest[c], vb = this.vm(c, t1) - this.vRest[c];
        const b = (vb - va) / Math.max(1, t1 - t0); k0 = va - b * t0; k1 = -b;
      } else if (piece === 1) {                              // plateau
        const A = this.vAmp[c], p = this.pDecl[c], apd = this.apd[c];
        k0 = A * (1 + p * this.tAct[c] / apd); k1 = A * p / apd;
      } else if (piece >= 2) {                               // repolarisation segment piece − 2
        const ta = this._segT(c, piece - 2), tb = this._segT(c, piece - 1), va = this.vm(c, ta) - this.vRest[c], vb = this.vm(c, tb) - this.vRest[c];
        const b = (vb - va) / Math.max(1, tb - ta); k0 = va - b * ta; k1 = -b;
      }
      if (this._ecgG) { k0 *= this._ecgG[c]; k1 *= this._ecgG[c]; }
      const d0 = k0 - this.pk0[c], d1 = k1 - this.pk1[c];
      if (d0 || d1) { const S0 = this.S0, S1 = this.S1; for (let e = 0; e < NE; e++) { const we = W[o + e]; S0[e] += we * d0; S1[e] += we * d1; } }
      this.pk0[c] = k0; this.pk1[c] = k1; this.piece[c] = piece;
    }
    // start of repolarisation segment j (j = REP_SEG: end of repolarisation)
    _segT(c, j) {
      const x = this.tAct[c] + this.apd[c], h = 0.5 * this.repW[c], r0 = Math.floor(x - h), r1 = Math.ceil(x + h);
      return r0 + Math.round((r1 - r0) * j / REP_SEG);
    }
    // Each phase-transition event schedules the next one (plateau → segment 0 →
    // … → rest), so the work is spread over the T wave rather than all queued
    // during the QRS.
    // The 2-ms upstroke is not summed sample by sample: the cell goes straight
    // onto its plateau piece (the ECG's 40 Hz low-pass cannot tell a 2-ms rise
    // from a step), which keeps fast rhythms (VT, VF) in real time.
    _ecgEnter(c, ta, apd) {
      if (this.piece[c]) this._setPiece(c, 0);
      const g = ++this.gen[c];
      const tPl = Math.ceil(ta + this.P.upW), tRep = Math.floor(ta + apd - 0.5 * this.repW[c]);
      this._histRemove(c);
      if (tRep <= tPl) { this._dynAdd(c); return; }             // (very short APD: summed explicitly)
      this._dynRemove(c);
      const notched = this.notchN[c] > 0 && ta + this._nEnd(c) < tRep - 1;
      this._setPiece(c, notched ? NOTCH : 1);
      if (notched) { this.tbuckets[Math.max(Math.ceil(ta + Math.max(this.P.upW, this._nMin(c))), this.t + 1) % RING].push(c, g, NOTCH + 2); this.tbuckets[Math.max(Math.ceil(ta + this._nEnd(c)), this.t + 1) % RING].push(c, g, NOTCH_END); }
      const p = this.pDecl[c];
      if (Math.abs(p) > 0.1 + 1e-6) {                           // unusual plateau (Brugada dome, inflamed atria): exact segments
        this.tbuckets[Math.max(this._segT(c, 0), this.t + 1) % RING].push(c, g, 2);
        return;
      }
      // Vm − Vrest = A·pl(s)·(1 − R) ≈ A·pl(s) − A(1 − p)·R (error < 1% of the T wave for |p| ≤ 0.1):
      // a linear/flat plateau piece minus a(=A(1 − p))·R from the convolution
      const k = this.M.kind[c] === KIND.ATRIAL ? (this.repW[c] === this.P.repWAtrialFast && this.P.repWAtrialFast !== this.P.repWAtrial ? 2 : 1) : 0, w = this.K[k].length;
      const tau = Math.round(ta + apd - 0.5 * this.repW[c]), a = this.vAmp[c] * (1 - p) * (this._ecgG ? this._ecgG[c] : 1);
      this.hTau[c] = tau; this.hAmp[c] = a; this.hKer[c] = k;
      this._histAdd(c, 1);
      this.tbuckets[Math.max(Math.ceil(ta + apd), this.t + 1) % RING].push(c, g, FLAT);
      this.tbuckets[Math.max(tau + w, this.t + 1) % RING].push(c, g, FLAT + 1);
    }
    _histAdd(c, sign) {
      const NE = this.M.NE, H = this.H[this.hKer[c]], o = (((this.hTau[c] % HRING) + HRING) % HRING) * NE, W = this.W, ow = c * NE, a = sign * this.hAmp[c];
      for (let e = 0; e < NE; e++) H[o + e] += W[ow + e] * a;
    }
    _histRemove(c) {
      if (this.hTau[c] + this.K[this.hKer[c]].length > this.t) this._histAdd(c, -1);
      this.hTau[c] = -1e9;
    }    // Advance one millisecond
    step() {
      const t = this.t;
      if (this.deviceCfg && !this.device) this._makeDevice();   // (built at the first step: the page's replica never steps, and never computes the lead weights)
      if (this.device) this.device.tick(t);   // (an implanted pacemaker: its timing, sensing and pacing; src/device.js)
      // 0. recurring sinus pauses: at a random moment the node stops for a random 2–3 s, then the next is drawn
      if (this.sinusPauses && t >= this.sinusPauses.nextAt) {
        const P = this.P, d = P.sinusPauseMin + this.rand() * (P.sinusPauseMax - P.sinusPauseMin);
        this.sinusPauseUntil = t + d;
        this.sinusPauses.nextAt = t + d + P.sinusPauseGapMin + this.rand() * (P.sinusPauseGapMax - P.sinusPauseGapMin);
      }
      // 1. automaticity: a pacemaker fires when its cycle length has elapsed
      //    since it was last activated (being activated resets it: overdrive suppression)
      for (const pm of this.pacemakers) {
        if (pm.cl <= 0) continue;
        // (the ventricular escape sits in the left posterior fascicle; with that fascicle blocked it comes from the Purkinje focus under it. It fell silent: LPFB beside a complete block was a standstill)
        const at = pm.name === 'ventricular' && this.blocked[pm.cell] ? this.M.idioCell : pm.cell;
        if (this.blocked[at]) continue;
        // (armed by a partial block only: overdrive suppression. A focus slower than the sinus node, last activated by a conducted
        // beat, first fires after escapeSuppression × its cycle, so a single dropped beat (Mobitz I or II, 2:1) does not bring it
        // out; once it is firing on its own, or when it is faster than the sinus node, its own cycle)
        let suppress = 1;
        if (pm.armed && !pm.armed()) {
          if (!(this.escapePartial && pm.armedPartial && pm.armedPartial())) continue;
          const sinus = this.pacemakers.find((x) => x.name === 'sinus');
          if (sinus && pm.cl > sinus.cl && !(pm.lastFire !== undefined && Math.abs(this.tAct[at] - pm.lastFire) < 5)) suppress = this.P.escapeSuppression;
        }
        if (pm.name === 'sinus' && (this.sinusArrest || t < this.sinusPauseUntil || (this.arrhythmia && (this.arrhythmia.type === 'ectopic' || this.arrhythmia.type === 'mat')))) continue;
        // (respiratory sinus arrhythmia: the sinus cycle follows breathing, shorter in inspiration)
        let cl = pm.name === 'sinus' && this.sinusArr ? pm.cl * (1 + this.sinusArr.amp * Math.sin(2 * Math.PI * (t - this.sinusArr.t0) / this.sinusArr.period)) : pm.cl * suppress;
        // (warm-up: the first sinus cycles after the heart starts are no shorter than sinusWarmCl. The first beat out of
        // standstill has the longest refractoriness: a second one at 130/min or more broke up at the border of an old
        // anterior infarct into a lasting ventricular re-entry; Round 73)
        if (pm.name === 'sinus' && (this._sinusN || 0) <= this.P.sinusWarmN) cl = Math.max(cl, this.P.sinusWarmCl);
        if (t - this.tAct[at] >= cl && t >= this.refEnd[at]) {
          // SA exit block: the node keeps its rhythm, but every nth impulse fails to exit
          if (pm.name === 'sinus' && this.saExit && ++this.saExit.count % this.saExit.n === 0) {
            this.tAct[pm.cell] = t; this.fireLog.push({ name: 'sinus-blocked', t });
            continue;
          }
          this.schedule(at, t); pm.lastFire = t;
          if (pm.name === 'sinus') { this._sinusFireT = t; this._sinusN = (this._sinusN || 0) + 1; }
          this.fireLog.push({ name: pm.name, t }); if (this.fireLog.length > 40) this.fireLog.shift();
        }
      }
      // 1b. arrhythmia drivers (fibrillatory foci, flutter circuit, MAT, VT)
      if (this.drivers.length) this._runDrivers(t);
      else if (this.arrhythmia && this.arrhythmia.pausedRun && t >= this.arrhythmia.pausedRun.resumeAt) {   // (torsades in runs: the next run)
        const P = this.P, r = this.rand, pr = this.arrhythmia.pausedRun; this.arrhythmia.pausedRun = null;
        this.drivers.push({ kind: 'tdp', cells: pr.cells, i: Math.floor(r() * pr.cells.length), next: t, cl: () => P.tdpCl * (0.92 + 0.16 * r()), end: t + P.tdpRunMin + (P.tdpRunMax - P.tdpRunMin) * r(), runs: true });
        this._ventArr = true; this._applyAvn(); this.rhythmChangedAt = t;
      }
      if (this.ectopy) this._runEctopy(t);
      if (this.timedStims && this.timedStims.length) {
        for (const q of this.timedStims) if (q.time <= t) this.stimulate(q.c, t);
        this.timedStims = this.timedStims.filter((q) => q.time > t);
      }
      if (this.adenosine && t >= this.adenosine.end) this.adenosine = null;
      const adeno = this.adenosine && t >= this.adenosine.start;
      // 2. process arrivals in [t, t+1)
      const bucket = this.buckets[t % RING];
      for (let q = 0; q < bucket.length; q += 2) {
        const c = bucket[q], ta = bucket[q + 1];
        if (ta !== this.arrive[c]) continue;          // superseded
        if (this._pOn && this.blocked[c] && this.phantom[c]) { this.arrive[c] = Infinity; this._phantomActivate(c, ta); continue; }
        if (this.blocked[c] || ta < this.refEnd[c] || (adeno && this.M.kind[c] === KIND.AVN)) { this.arrive[c] = Infinity; continue; }
        if (this._flutterRatio && this._flutterRatio.cells.has(c) && !this._flutterPass(ta)) { this.arrive[c] = Infinity; continue; }
        const gate = this.gates.get(c);
        if (gate && !this._gatePass(gate, ta)) { this.arrive[c] = Infinity; this.blockLog.push({ t: ta, at: gate.site }); if (this.blockLog.length > 40) this.blockLog.shift(); continue; }
        this._activate(c, ta);
      }
      bucket.length = 0;
      this.t = t + 1;
      // 3. phase transitions for the ECG sum (upstroke→plateau→repolarisation)
      const tb = this.tbuckets[this.t % RING];
      for (let q = 0; q < tb.length; q += 3) {
        const c = tb[q]; if (tb[q + 1] !== this.gen[c]) continue;
        const kind = tb[q + 2];
        if (kind === FLAT) { this._setPiece(c, FLAT); continue; }
        if (kind === FLAT + 1) { this._setPiece(c, 0); this.hTau[c] = -1e9; continue; }   // window over: plateau piece and R = 1 cancel
        if (kind === NOTCH + 2) { if (this.piece[c] === NOTCH) this._setPiece(c, NOTCH + 2); continue; }   // lowest point: the notch recovers
        if (kind === NOTCH_END) { if (this.piece[c] === NOTCH || this.piece[c] === NOTCH + 2) this._setPiece(c, 1); continue; }   // dome recovered: onto the plateau line
        if (kind === 1) this._dynRemove(c);
        this._setPiece(c, kind < 2 + REP_SEG ? kind : 0);    // last event: back at rest
        if (kind < 2 + REP_SEG) { const tn = this._segT(c, kind - 1); this.tbuckets[Math.max(tn, this.t) % RING].push(c, tb[q + 1], kind + 1); }
      }
      // histogram slots that left every kernel window are cleared for reuse
      { const NE = this.M.NE, o = ((((this.t - 400) % HRING) + HRING) % HRING) * NE; for (const H of this.H) for (let e = 0; e < NE; e++) H[o + e] = 0; }
      tb.length = 0;
      this._ecg(this.t);
    }

    run(ms) { for (let i = 0; i < ms; i++) this.step(); }

    // 4. ECG: φ_e = −K [Σ_dyn W_ei (Vm_i − Vrest_i) + (S0_e − t·S1_e) + baseline_e]
    _ecg(t) {
      const M = this.M, W = this.W, NE = M.NE, phi = this._phi || (this._phi = new Float64Array(NE));
      for (let e = 0; e < NE; e++) phi[e] = this.S0[e] - t * this.S1[e];
      for (let k = 0; k < this.K.length; k++) {               // − Σ_x K(x)·H(t − x): cells repolarising now
        const H = this.H[k], K = this.K[k];
        for (let x = 0; x < K.length; x++) {
          const kx = K[x], o = ((((t - x) % HRING) + HRING) % HRING) * NE;
          if (kx === 0) continue;
          for (let e = 0; e < NE; e++) phi[e] -= kx * H[o + e];
        }
      }
      if (this._raList && this._raList.length) {
        // RA enlargement: (raeGain − 1)× each activated RA cell's action potential, through zero-mean RA weights
        const L = this._raList, wb = this._raWbar; let n = 0;
        for (let q = 0; q < L.length; q++) {
          const c = L[q], s = t - this.tAct[c];
          if (s >= this.apd[c] + 0.5 * this.repW[c] || !this.atria || !this.atria.ra) { this._raIn[c] = 0; continue; }
          L[n++] = c;
          if (s <= 0) continue;
          const dv = this._raWave[c] * (this.vm(c, t) - this.vRest[c]) / this.vAmp[c], o = c * NE;
          for (let e = 0; e < NE; e++) phi[e] += (W[o + e] - wb[e]) * dv;
        }
        L.length = n;
      }
      for (let q = 0; q < this.nDyn; q++) {
        const c = this.dyn[q];
        const dv = this.vm(c, t) - this.vRest[c];
        if (dv === 0 && t > this.tAct[c]) { this._dynRemove(c); q--; continue; }   // back at rest
        const o = c * NE, dg = this._ecgG ? dv * this._ecgG[c] : dv;
        for (let e = 0; e < NE; e++) phi[e] += W[o + e] * dg;
      }
      if (this._pOn && this._pFirst !== null) {
        if (t > this._pFirst + 160) { this._pSum.fill(0); this._pFirst = null; }   // scar fully activated: its inverted sources sum to zero
        else { const k = this.P.scarWindow * this.P.vAmp, sum = this._pSum; for (let e = 0; e < NE; e++) phi[e] -= k * sum[e]; }
      }
      const g = -this.P.ecgGain;
      const base = this._baseline || (this._baseline = this._computeBaseline());
      const v = (e) => g * (phi[e] + base[e]);
      // Heart vector (VCG), torso frame: X left, Y superior, Z anterior
      const D = this.dipole || (this.dipole = new Float32Array(3));
      for (let a = 0; a < 3; a++) D[a] = v(9 + a) * this.P.dipoleGain;
      // Limb leads: projection of the heart vector on Einthoven's frontal
      // lead axes (I 0°, II +60°, III +120°; +angles are inferior), then
      // Goldberger's augmented leads — the limb electrodes are far-field.
      const L = this.leadsLatest, c60 = 0.5, s60 = 0.8660254;
      leads: {
      if (this.P.fullTorso && this.M._lw && this.M._lw.tv2 && this.M._lw.tv2.chest) {
        // one volume conductor for all leads: potentials at the electrodes (RA is the reference)
        const ra = v(0), la = v(1), ll = v(2), wctF = (ra + la + ll) / 3, P = this.P;
        L[0] = la - ra; L[1] = ll - ra; L[2] = ll - la;
        L[3] = -(L[0] + L[1]) / 2; L[4] = (L[0] - L[2]) / 2; L[5] = (L[1] + L[2]) / 2;
        for (let k = 0; k < 6; k++) {
          L[6 + k] = v(3 + k) - wctF;
          if (this._cavOmega) { const om = this._cavOmega[k]; L[6 + k] = (1 - om) * L[6 + k] + om * (v(this.M.cavityE) - wctF) * (P.cavityTorsoScale || 1); }
        }
        break leads;
      }
      if (this.M.torsoLimb) {
        // bounded-torso lead fields (a computed Burger triangle), optionally
        // blended with the Einthoven projection (torsoBlend = torso share)
        const b = this.P.torsoBlend, g = this.P.dipoleGain, lr = this._limbRot || (this._limbRot = [Math.cos(this.P.limbRotation * Math.PI / 180), Math.sin(this.P.limbRotation * Math.PI / 180)]);
        const dx = lr[0] * D[0] + lr[1] * D[1], dy = -lr[1] * D[0] + lr[0] * D[1];   // heart vector turned by limbRotation
        L[0] = b * v(12) * g + (1 - b) * dx;
        L[1] = b * this.P.torsoIIGain * v(13) * g + (1 - b) * (c60 * dx - s60 * dy);
        L[2] = L[1] - L[0];
      } else {
        L[0] = D[0];
        L[1] = c60 * D[0] - s60 * D[1];
        L[2] = -c60 * D[0] - s60 * D[1];
      }
      L[3] = -(L[0] + L[1]) / 2; L[4] = (L[0] - L[2]) / 2; L[5] = (L[1] + L[2]) / 2;
      // Precordial leads: a blend of (a) the heart vector projected on each
      // lead's direction (the dominant, dipolar part of chest potentials) and
      // (b) the near-field electrode potential vs Wilson's central terminal,
      // which keeps each lead sensitive to the tissue beneath it.
      const wct = (v(0) + v(1) + v(2)) / 3, P = this.P, dir = this.M.leadDir;
      // BANDAGE, not a fix (cavityWindowT): the cavity window is there for the Q waves of a transmural scar, but it
      // also carried the cavity's inverted T into V3–V5, giving −12 to −16 mm anterior T inversion at 2–30 days,
      // and V6 (no window) looked unrelated to V5. Full strength during the QRS, then cavityWindowT of it from 15 ms
      // after the last ventricular activation (40 ms ramp) until the next QRS. The real fix is the chest leads' forward
      // model (a solved-torso chest field with the infarct patterns re-tuned).
      let cavF = 1;
      if (this._cavOmega && P.cavityWindowT < 1 && this._curV) { const end = this._curV.last + 15; if (t > end) cavF = 1 - Math.min(1, (t - end) / 40) * (1 - P.cavityWindowT); }
      // chestTorsoT (with chestTorso): the ST-T of the chest leads from the solved torso (electrode potential − WCT,
      // cavity window at full strength), the QRS from the blend above: share chestTorsoT, ramped in from chestTorsoT0 ms
      // after the last ventricular activation over chestTorsoTRamp ms
      let wT = 0;
      const tE = this.M.torsoTE;
      if (P.chestTorsoT > 0 && tE && this._curV) { const end = this._curV.last + P.chestTorsoT0; if (t > end) wT = Math.min(1, (t - end) / P.chestTorsoTRamp) * P.chestTorsoT; }
      for (let k = 0; k < 6; k++) {
        const u = dir[k], proj = D[0] * u[0] + D[1] * u[1] + D[2] * u[2];
        L[6 + k] = P.precordialGain * (P.precordialDipoleW * P.precordialDipoleGain * proj + (1 - P.precordialDipoleW) * (v(3 + k) - wct));
        if (this._cavOmega) { const om = this._cavOmega[k] * cavF; L[6 + k] = (1 - om) * L[6 + k] + om * P.precordialGain * (v(this.M.cavityE) - wct); }
        if (wT > 0) {
          const wctT = (v(tE) + v(tE + 1) + v(tE + 2)) / 3;
          let f = v(tE + 3 + k) - wctT;
          if (this._cavOmega && P.chestTorsoTCav > 0) { const om = this._cavOmega[k] * P.chestTorsoTCav; f = (1 - om) * f + om * (v(this.M.cavityE) - wct); }
          const wk = wT * (P.chestTorsoTLead ? P.chestTorsoTLead[k] : 1);
          L[6 + k] = (1 - wk) * L[6 + k] + wk * P.chestTorsoTGain * f;
        }
      }
      }
      // recording chain: 2nd-order Butterworth low-pass per lead (ECG machine filter)
      if (this.P.ecgLowpass > 0) {
        const bq = this._bq || (this._bq = this._makeLowpass(this.P.ecgLowpass));
        const st = this._bqState || (this._bqState = new Float64Array(12 * 2));
        for (let k = 0; k < 12; k++) {            // transposed direct form II
          const x = L[k], y = bq.b0 * x + st[2 * k];
          st[2 * k] = bq.b1 * x - bq.a1 * y + st[2 * k + 1];
          st[2 * k + 1] = bq.b2 * x - bq.a2 * y;
          L[k] = y;
        }
      }
      // 0.05 Hz high-pass (diagnostic ECG): removes the DC offset of injury
      // currents so ST deviation reads against the TP segment, as on a cart
      if (this.P.ecgHighpass > 0) {
        const a = this._hpA || (this._hpA = 1 / (1 + 2 * Math.PI * this.P.ecgHighpass / 1000));
        const hx = this._hpX || (this._hpX = Float64Array.from(L)), hy = this._hpY || (this._hpY = new Float64Array(12));
        if (this._hpReset) { hx.set(L); this._hpReset = false; }   // absorb the step when ischaemia changes
        for (let k = 0; k < 12; k++) { const y = a * (hy[k] + L[k] - hx[k]); hx[k] = L[k]; hy[k] = y; L[k] = y; }
      }
      // VF: a smaller ECG (the author, 2026-11-28: "the amplitude should be much lower"). Real VF is mostly 3–10 mm: its
      // wavelets are far smaller than this model's and cancel more, and the ischaemic ventricles' action potentials shrink
      // within the first minute. The leads are scaled by vfEcgGain while VF runs, easing in and out over ~0.5 s
      const gT = this.arrhythmia && this.arrhythmia.type === 'vf' ? this.P.vfEcgGain : 1;
      if (this._vfG === undefined) this._vfG = 1;
      if (this._vfG !== gT) { this._vfG += (gT - this._vfG) / 500; if (Math.abs(this._vfG - gT) < 1e-4) this._vfG = gT; }
      if (this._vfG !== 1) for (let k = 0; k < 12; k++) L[k] *= this._vfG;
      // pacing spikes (pacemaker module): the pulse as a current dipole in the torso frame, from the lead tip to the ring
      // (bipolar, ~10 mm) or to the can in the left infraclavicular pocket (unipolar), projected as the heart vector is:
      // Einthoven's axes for the limb leads, each chest lead's direction for V1–V6; paceSpikeMs long, so a 250 Hz strip
      // shows it
      if (this.paceSpikes && this.paceSpikes.length) {
        const P = this.P, M = this.M, dir = M.leadDir;
        for (const sp of this.paceSpikes) {
          if (t <= sp.t || t > sp.t + P.paceSpikeMs) continue;   // (the ECG is output after each step, at t + 1: the pulse's paceSpikeMs samples follow it)
          if (!sp.p) {
            // (the tip is the cathode, the ring or can the anode: the dipole points from the tip to it. Its direction gives each
            // lead's polarity; its size is set so the largest lead shows paceSpikeBiMm / paceSpikeUniMm at paceRefV, in
            // proportion to the output (the author, 2026-12-14: an RV apical bipolar spike projected at ~1 mm was too small)
            const tip = M.toTorso(M.A.p(sp.tip)), ref = sp.unipolar ? P.paceCan : M.toTorso(M.A.p(sp.ring)), u = [0, 1, 2].map((a) => ref[a] - tip[a]);
            const lead = (q) => { const l2 = 0.5 * q[0] - 0.8660254 * q[1]; return [q[0], l2, l2 - q[0], -(q[0] + l2) / 2, (2 * q[0] - l2) / 2, (2 * l2 - q[0]) / 2].concat([0, 1, 2, 3, 4, 5].map((k) => q[0] * dir[k][0] + q[1] * dir[k][1] + q[2] * dir[k][2])); };
            const big = Math.max(...lead(u).map(Math.abs)) || 1, mm = sp.unipolar ? P.paceSpikeUniMm : P.paceSpikeBiMm;
            sp.p = u.map((x) => x * (mm / 10) * sp.amp / big);
          }
          const [px, py] = sp.p, d = [px, 0.5 * px - 0.8660254 * py];
          L[0] += d[0]; L[1] += d[1]; L[2] += d[1] - d[0]; L[3] += -(d[0] + d[1]) / 2; L[4] += (2 * d[0] - d[1]) / 2; L[5] += (2 * d[1] - d[0]) / 2;
          for (let k = 0; k < 6; k++) L[6 + k] += sp.p[0] * dir[k][0] + sp.p[1] * dir[k][1] + sp.p[2] * dir[k][2];
        }
      }
      // fluid around the heart: every lead attenuated, and the swinging heart makes every second beat bigger
      if (this.effusion) { const P = this.P, g = P.effusionGain * (1 + (this.log.vent.length % 2 ? 1 : -1) * P.effusionAlt); for (let k = 0; k < 12; k++) L[k] *= g; }
      for (const f of this.listeners) f(t, L);
    }

    _makeLowpass(fc) {                             // bilinear-transform Butterworth, fs = 1 kHz
      const K = Math.tan(Math.PI * fc / 1000), q = Math.SQRT1_2, norm = 1 / (1 + K / q + K * K);
      const b0 = K * K * norm;
      return { b0, b1: 2 * b0, b2: b0, a1: 2 * (K * K - 1) * norm, a2: (1 - K / q + K * K) * norm };
    }
    // Contribution of heterogeneous resting potentials (zero unless ischaemic)
    _computeBaseline() {
      const M = this.M, W = this.W, NE = M.NE, b = new Float64Array(NE);
      for (let c = 0; c < M.nVox; c++) {
        if (!M.kind[c]) continue;
        const dv = this.vRest[c] - this.P.vRest; if (!dv) continue;
        for (let e = 0; e < NE; e++) b[e] += W[c * NE + e] * dv;
      }
      return b;
    }
    invalidateBaseline() { this._baseline = null; }

    onSample(f) { this.listeners.push(f); }
  }

  const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

  // The cylinder torso's limb-lead fields (tools/torso_leadfield.py, tools/data/torso_leadfield.json): superseded by the
  // solved torso (limbTorso2, below; the output is identical without it), so none by default. Experiments can pass one in
  // (setDefaultTorso, or P.torsoField).
  let DEFAULT_TORSO = null;
  const setDefaultTorso = (tf) => { DEFAULT_TORSO = tf; };
  // solved torso volume conductor for the chest leads' local field (chestTorso; tools/torso_v2.py)
  let DEFAULT_TORSO2 = null;
  if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
    try { DEFAULT_TORSO2 = require(__dirname + '/torso_limb.json'); } catch (e) { DEFAULT_TORSO2 = null; }
  }
  const setDefaultTorso2 = (tf) => { DEFAULT_TORSO2 = tf; };

  // Ventricular hypertrophy presets: thicker free wall (anatomy), stronger
  // sources (lead fields) and a reversed transmural repolarisation gradient
  // (strain). Validated with tools/hyper.js.
  // rvs: acute right heart strain (S1Q3T3; Round 74), the acutely loaded right ventricle of a pulmonary embolism. The model has no
  // dilated RV, so its larger, later forces come from a moderately thicker free wall (centred 0.6 rad, towards the inferior
  // wall), and its T wave changes from a repolarisation gradient reversed further than RVH's (rvStrain 3) with a shorter RV
  // action potential (−40 ms: the QTc stays normal). Read at 72/min: S in I 7 mm, Q in III 4 mm / 45 ms, T in III −3.5 mm,
  // T inversion in V1–V3, axis +25° → +54°, QRS unchanged. RVH takes precedence (one right ventricle).
  function hypertrophyOptions({ lvh = false, rvh = false, rvs = false } = {}) {
    if (rvs && !rvh) return {
      anatomy: { lvWallLayers: lvh ? 6 : 2, rvWallLayers: 4, rvThickPhiC: 0.6, rvThickPhiW: 0.8 },
      params: { lvStrain: lvh ? 1 : 0, lvSourceGain: lvh ? 1.5 : 1, rvStrain: 3, rvSourceGain: 0.7 * DEFAULTS.rvSourceGain, rvCvMul: DEFAULTS.rvCvMul, apdRVoffset: DEFAULTS.apdRVoffset - 40 },
    };
    return {
      // RVH: free-wall hypertrophy (thickening centred on the free wall, sparing the septal insertions),
      // slower conduction in the hypertrophied RV muscle, stronger sources and a strain gradient
      anatomy: { lvWallLayers: lvh ? 6 : 2, rvWallLayers: rvh ? 6 : 0, ...(rvh ? { rvThickPhiC: 0.0, rvThickPhiW: 0.8 } : {}) },   // (centre 0.4 → 0.0 rad: the 0.4 heart had an inferior Q of 41 ms, 10.7 mm in III)
      params: { lvStrain: lvh ? 1 : 0, lvSourceGain: lvh ? 1.5 : 1, rvStrain: rvh ? 0.7 : 0, rvSourceGain: (rvh ? 1.8 : 1) * DEFAULTS.rvSourceGain, rvCvMul: (rvh ? 0.8 : 1) * DEFAULTS.rvCvMul },   // (relative to the default RV muscle speed)
    };
  }

  const api = { hypertrophyOptions, VT_EXITS, Anatomy, Model, Sim, DEFAULTS, LAB, KIND, SEG, SEG_NAME, PHASE, LEADS, rng, setDefaultTorso, setDefaultTorso2, lvThickenWeight, rvThickenWeight };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ECGStudio = api;
})(typeof window !== 'undefined' ? window : globalThis);
