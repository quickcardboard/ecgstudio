# ECG Studio development notes

Model choices, validation results and per-round revision notes: the full history, oldest first. **Do not read it through.**
The current model, validation baselines and known limitations are in `CLAUDE.md`, the current state in `docs/HANDOFF.md`.
Search this file for a topic, a parameter or a round ("Round 68", "claude/round-3 round 2"); the newest rounds are at the end.
Every change adds a section at the end (`Round N` on `milestone-1`; `<branch> round N` on a feature branch).

## Milestones 1–4 (October 2026; historical: much of this model has changed since)

| Area | Done |
|---|---|
| Anatomy | Average adult four-chamber heart (Rodero et al. 2021), voxelized at 2 mm (≈37k cells), with decimated surfaces for rendering |
| Conduction system | SA node, crista terminalis, Bachmann's bundle, AV node (5 decremental segments), His, LBB → LAF/LPF (two-fascicle model; an optional septal fascicle is off by default), RBB → moderator band, LV/RV Purkinje networks, escape pacemakers |
| Engine | Event-driven automaton with sub-ms arrival times, fibre anisotropy, APD/CV restitution, AV-node decrement and autonomic coupling, per-cell parametric action potential, electrotonic APD modulation |
| ECG | Limb leads from the Einthoven projection of the heart vector (Goldberger augmented leads); precordial leads blend the heart vector projected on distance-weighted lead vectors (70%) with near-field chest-electrode potentials (30%), chest-lead gain 0.95 |
| UI | 3D external and four-chamber cutaway views (stencil-capped cut face), label and lead-vector overlays with a live heart vector, 12-lead + rhythm strip on standard paper, interpretation banner, rate and time-scale controls, resizable split |

### Validation (headless engine: `node tools/evalecg.js`, `node tools/fascsearch.js '[{}]'`)

| Rate | PR | QRS | QT / QTc |
|---|---|---|---|
| 45 bpm | 157 ms | 83 ms | 425 / 368 ms |
| 72 bpm | 140 ms | 86 ms | 376 / 411 ms |
| 100 bpm | 132 ms | 83 ms | 331 / 427 ms |
| 160 bpm | 126 ms | 83 ms | 283 / 462 ms |

Frontal axes at 72 bpm: P +81°, QRS +24° (area) / +45° (net deflection), T +74°. J points and
ST segments within ±0.04 mV in all leads (`node tools/stcheck.js`). Septal q in I and
V6, r in V1, R/S transition at V4, upright T in I, II and V2–V6.

| Condition | QRS axis (area / deflection) | QRS | Pattern |
|---|---|---|---|
| LAFB | −47° / −52° | 113 ms | rS in II, III, aVF; qR in aVL |
| LPFB | +90° / +90° | 104 ms | rS in I and aVL; qR in II, III, aVF |
| LBBB | — | 149 ms | QS-type V1, broad R in I |
| RBBB | — | 112 ms | incomplete; morphology refined in milestone 2 |

Rhythm source is block-dependent: every sinus rate stays sinus; SA- or AV-node block brings out a
junctional escape (48 bpm) and His block a ventricular escape (40 bpm). Plots: `docs/validation-*.png`.

### Model choices behind the fascicular blocks

Realistic LAFB/LPFB axes required, together: fibre-direction-dependent sources (intracellular
along:across ≈ 8.4:1), limb leads from an insulated-torso lead field (`tools/torso_leadfield.py`, a
computed Burger triangle), and an LV free wall thickened by up to ~6 mm on a smooth map that
tapers to the septal junctions, base and apex (`lvThickenWeight`, shared by tissue and display). The heart sits 67° below horizontal
(CT: 52°) with 39° anterior tilt. `tools/research/` reproduces the investigation, and
`tools/data/fascicular_candidate_v2.json` records the parameter set. The ECG output passes a 40 Hz
low-pass (`ecgLowpass`), as on a monitoring ECG.

### Milestone 2: conduction blocks and ectopy

Click a structure in the cutaway (Block mode) to choose a block, or click tissue (Stimulate mode) for
a PAC/PVC. Engine API: `sim.setBlock(site, type, opts)`, `sim.stimulate(cell)`.

| Site | Blocks | Mechanism |
|---|---|---|
| SA node | SA exit block (n:n−1), sinus pause, sinus arrest | node keeps its rhythm but impulses fail to exit / node stops |
| AV node | 1st degree; Mobitz I; 2:1; complete | slowed nodal conduction; AV-nodal recovery curve (Wenckebach emerges and is rate-dependent); 1-in-2 conduction; conduction loss → junctional escape |
| His bundle | Mobitz II (n:n−1); complete | intermittent infranodal failure with fixed PR; conduction loss → ventricular escape 40 bpm |
| Bundle branches, fascicles | complete | segment non-conducting; RBB + LBB → fascicular escape (40 bpm), RBB + LAF + LPF → idioventricular escape (34 bpm), both read as 3rd-degree AV block |

Checked in-app (`tools/blocks.js`, rhythm strips in `docs/m2/`): Wenckebach at 72 bpm runs PR 197→276→327→372→423
ms then drops (1:1 with long PR at 60 bpm, 3:2 at 90 bpm); RBBB 124–128 ms with rsR′ in V1 (axis read from the
first 60 ms); LBBB 143 ms; RBBB+LAFB −69°; PACs reset the sinus node (non-compensatory pause); PVCs give a full
compensatory pause. PACs within ~60 ms of the QRS meet refractory atria; at QRS +100–140 ms they block in the AV
node (non-conducted PAC); later ones conduct with decremental PR prolongation (245 ms at +180 ms, 201 ms at +500 ms).
The cutaway can be rotated freely: the cut plane always faces the viewer and a depth slider moves it along the
view axis; presets give the anterior (four-chamber), lateral and short-axis cuts (the short axis shows the delayed
wall in LAFB vs LPFB). External view presets: front, left, inferior, back. The interpretation banner states rhythm, AV and intraventricular conduction and ectopy.

### Milestone 3: coronary occlusion and ischemia

Click a coronary artery in the external view (Ischemia mode) to occlude it there, or click ventricular muscle on
the cutaway face for a subendocardial patch; the *Time since onset* slider (0–8 h) moves all regions through the
time course. Engine API: `sim.addOcclusion(node)`, `sim.addSubendocardial(cell, radiusMm)`, `sim.setIschemiaTime(h)`,
`sim.removeInsult(id)`, `sim.clearIschemia()`; the tree is `model.coronary`.

| Piece | Model |
|---|---|
| Coronary tree | LM → LAD (D1, D2) and LCx (OM1, OM2); RCA → acute marginal, PDA, posterolateral (right dominant). Geodesic paths on the epicardium, ~3 mm nodes; each ventricular voxel is assigned to its supplying node (LAD wraps the apex, septum split LAD/PDA) |
| Severity | 1 in the core, tapering over a 9 mm border zone |
| Minutes | K-ATP APD shortening → hyperacute T |
| 0.5 h | injury current: resting depolarisation (+22 mV) and a lower plateau (−35%), conduction slowing → ST elevation over the territory, reciprocal depression |
| 0.4–6 h | necrosis advances endocardium → epicardium (inner layer fed by cavity blood survives); necrotic cells stop firing and lose 85% of their coupling in the lead weights → Q waves |
| 3–8 h | ST elevation partly resolves; APD prolongation in the surviving border → terminal T inversion |
| Nodal arteries | occlusion proximal to the SA-node artery slows the sinus rate; proximal to the crux (AV-node artery) lengthens the PR |
| Subendocardial | inner ~25% of a wall patch, stronger injury → ST depression in the leads facing it |
| ECG | 0.05 Hz diagnostic high-pass |

The slider steps through onset, 15 min, 1 h, 4 h, 12 h, 2 days and 1 month: the injury current fades by ~2 days
(ST back to baseline), border-zone APD prolongation peaks at 1–3 days (deep T inversion) and fades over weeks (T
upright in an old infarct), scar uncoupling completes, and nodal ischemia recovers. Only the main arteries (LM, LAD,
LCx, RCA, PDA) are drawn; side-branch territories belong to the parent vessel at the branch origin.

Headless check (`node tools/ischemia.js`, plots in `docs/m3/`): proximal LAD → ST elevation in I, aVL, V2–V5 with
inferior reciprocal depression; mid LAD → V2–V5 only; LCx → ST depression V1–V3 (posterior) with slight V5–V6
elevation; proximal RCA → ST elevation III > II, aVL depression, V1 elevation (RV), sinus slowing and PR lengthening;
distal RCA → inferior elevation with V1–V4 depression. By 6–8 h: Q waves (QS in III for RCA, loss of R in V3–V4 for
LAD) and terminal T inversion. The interpretation reads ST at J + 40 ms, new Q waves and T changes against the
heart's own healthy beat, and names the territory with STEMI thresholds.

### Structural changes

| Toggle | Model | ECG (tools/pwave.js, tools/hyper.js, tools/wpw.js) |
|---|---|---|
| RAE | RA sources ×2.4, RA conduction slightly faster (synchronous) | P 0.30 mV in II, duration unchanged |
| LAE | LA sources ×1.8; RA→LA conduction across every interatrial connection ×1/40 (one way, so no re-entry) | P ≈150 ms, notched in II (humps ~80 ms apart), PR unchanged, modest terminal negativity in V1 |
| LVH | anatomy rebuilt with the LV free wall +6 mm, LV lead-field pair coefficients ×1.6 (more intracellular current), reversed transmural APD gradient | Sokolow–Lyon 3.6 mV, Cornell 2.4 mV, QRS 102–106 ms, T inversion I, aVL, V6 |
| RVH | RV free wall +10 mm, RV pair coefficients ×1.8, 70% reversed gradient | axis +136°, R/S V1 0.63/0.05 mV, T inversion V1–V2 |
| WPW | bidirectional non-decremental atrioventricular strand (6 ms, ERP 280 ms) at left lateral, left posterior, posteroseptal, right free wall or right anteroseptal ring sites | PR 44–101 ms, QRS 121–181 ms, delta waves |

Limitations: the LAE V1 terminal negativity is shallow (the model's left atrium projects little onto V1), and the
delta-wave polarity does not follow localisation algorithms for every site (the model's heart sits fairly vertical).

### Heart orientation (revised)

The long axis now lies ~42° below horizontal in the frontal plane (was 67°), tilted ~52° anteriorly
(rotation +5.9°, pitch −23.1°, apex lower in the chest). The earlier vertical position was compensating for
an over-strong fibre anisotropy of the sources (σ ratio 8.42), which by itself rotated the QRS axis ~55°
superiorly; the effective source anisotropy is smaller than the intracellular ratio because the
extracellular space is anisotropic too. With σ ratio 6, re-searched fascicle sites/territories
(`tools/fasclocal.js`, ROT/PITCH bounds) and no right-bundle septal branches: normal +59°, LAFB −45°,
LPFB +90°, LBBB +82°, RBBB+LAFB −82° (first 60 ms). Atrial sources ×0.6 keep P at 0.21 mV in II.
For isolated RBBB the banner reports the axis of the conducted LV beat.

### Milestone 4: arrhythmias

Buttons in the Arrhythmias panel, or click gestures (≥4 rapid clicks on the LA → AF, RA → flutter, ≥3 separate
atrial sites → MAT, ≥4 on a ventricle → VT, ≥7 → VF; a PVC on the T wave of an acutely ischemic heart → VF).
Engine API: `sim.startArrhythmia(type, opts)`, `stopArrhythmia()`, `shock()`, `giveAdenosine()`, `setDualAVN(on)`,
`stimulateAt(cell, t)`. Checks: `node tools/arrhythmia.js`, `tools/avnrt.js`, `tools/avrt.js`.

| Rhythm | Mechanism | Result |
|---|---|---|
| AF | 11 atrial foci at random 110–230 ms; random concealed conduction in the AV node | irregularly irregular, ~110–130 bpm; with WPW, pre-excited AF ~180 bpm |
| Flutter | true re-entry around the tricuspid annulus: RA conducts one way (counterclockwise), slowed circuit and isthmus, LA entered from the CS side | ~330–360/min, 2:1 conduction; sawtooth in II, revealed by adenosine |
| MAT | four atrial foci taking turns at 380–640 ms | ~120 bpm, varying P waves and PR |
| AVNRT | antegrade slow AV-nodal pathway (CS side, short refractoriness) + retrograde fast pathway; induced by a PAC 220–280 ms after the P | 174 bpm, narrow QRS, retrograde P at the end of the QRS; ends with adenosine |
| AVRT | orthodromic: down the AV node, up a left-sided pathway | ~190 bpm, narrow QRS, RP ~40 ms; ends with adenosine |
| VT | single ventricular focus, 330 ms | 182 bpm, QRS ~160–200 ms, AV dissociation |
| VF | 12 ventricular foci at random 140–240 ms | chaotic |
| Shock | depolarises all excitable tissue and prolongs refractoriness of the rest | terminates every rhythm above; sinus resumes |

| Ectopic atrial rhythm | one low right-atrial focus (≈25 mm from the AV node, near the CS ostium) replaces the sinus node at the set rate | inverted P in II, III, aVF, PR ~125 ms |

Atrial refractoriness now has a floor (APD ≥135 ms at the shortest intervals), and the AV-node post-repolarisation
refractoriness is 180 ms. Limitations: AF fibrillatory waves are fine (low amplitude); clockwise flutter is not offered
(the model's clockwise circuit runs too fast); AF, MAT, VT and VF are driven by foci rather than self-sustaining
re-entry.

### Round 6 revisions

- **Speed:** repolarisation enters the ECG sums as piecewise-linear pieces (8 segments per cell) instead of
  per-step updates, about 3× faster (0.21 ms/step in sinus rhythm, 0.36 ms in AF, headless), ECG within 0.03 mV.
  At most 40 simulation steps per frame, and allocation-free cell colouring.
- **Orientation and sources:** σ ratio 10 and rotation +12° give normal +63°, LAFB −58°, LPFB +95° (reads right axis
  deviation; the LPFB axis does not move past ~+96° with any orientation or fascicle setting tried).
  The chest-lead gain was raised (0.625 → 0.95) toward normal precordial voltages (V4 R 0.7 mV, V5 0.9 mV);
  LVH source gain is 1.5 (Sokolow 4.5 mV). Cornell is not applied when R dominates V1 (RVH).
- **Atria:** the right atrial wall is one voxel layer thicker (also drawn), with atrial source gain 0.4, so in LAE the
  first (right-atrial) hump of P mitrale is as tall as the second; normal P stays 0.21 mV.
- **Ischemia:** stronger injury (action-potential amplitude −55%, APD −45%) gives tombstone ST elevation; the injury
  current starts after ~10 minutes, so the 15-minute stop shows hyperacute T with modest ST elevation. Subendocardial
  patches are larger (radius 55 mm, wider inner-wall spread). Q waves are not called in leads with reciprocal ST
  depression. `node tools/ischaudit.js <sites> <hours>` reads every occlusion site at every slider stop. Limitations:
  mid/distal LAD and LCx infarcts show lost R waves rather than true Q waves; proximal RCA rarely forms inferior Q.
- **Adenosine** blocks the AV node for ~3 s after a 1 s delay. Dual AV-nodal pathways are always present.
- **UI:** four control tabs (Rhythm, Blocks, Ischemia, Structure; clicks stimulate only in Rhythm). Cut slider, view
  presets (Anterior, Lateral, Apex), labels, lead vectors and a legend toggle sit in a bar under the heart.
  Phones: landscape only, with a Heart | ECG switch showing one pane at a time; from iPad mini width both panes
  show (stacked when the tablet is upright).

### Round 7 revisions

- **Heart position:** a yaw about the body's vertical axis (+15°) swings the apex from anterior toward the left, with
  pitch −15° and rotation +14°. The long axis now points 43° below horizontal, 36° anterior (was 51°) and 45° from the
  left in the horizontal plane. Axes: normal +61°, LAFB −67°, LPFB +96°; LBBB reads ~+95° (a known limitation).
  The Anterior preset always looks along the four-chamber direction.
- **Septal blood supply:** septal perforators come from the proximal and mid LAD (the apical third gives few), so the
  septum at apicobasal level z is supplied from a fixed fraction of the LAD's length (not from the LAD node at the same
  level). Mid-LAD occlusions now take the mid and lower septum; distal LAD spares it, reading inferior + V3–V5.
- **Infarct size and Q waves:** cells die above severity 0.38 (was 0.6), necrosis reaches 70% through the LV wall
  (a surviving epicardial rim carries the late T inversion; the thin RV wall dies through), and late APD
  prolongation is 0.9. ST is read at J+20 and J+40 and counted only when both agree. A Q of ≥40 ms (≥0.05 mV) is
  pathological as well as ≥30 ms and ≥0.1 mV. Results (`node tools/ischaudit.js`, 2 days): LM Q I, aVL, V1–V3, V5–V6;
  proximal LAD Q I, aVL, V1–V3, V5; mid LAD QS V1–V3 with T inversion V2–V3; distal LAD Q aVF; LCx Q aVF and V6;
  RCA/PDA Q II, III, aVF. Limitation: LCx infarcts do not produce Q waves in I and aVL.
- **Rhythms:** the rate slider sets the atrial rate for ectopic atrial rhythm and MAT (MAT foci fire at that cycle
  length ±25%; starting MAT raises the rate to 120 and the previous sinus rate returns when it ends). AVNRT is induced
  as in an EP study: PACs after sinus beats at 280, 260 … 160 ms until one starts the tachycardia; slow-pathway delay
  50 ms per segment. Rapid-click gestures are gone; sustained arrhythmias start from the buttons, a timed PAC
  (AVNRT/AVRT) or a PVC on the T wave of an acutely ischemic heart (VF).
- **View bar:** External and Cut at either end of the cut slider jump straight to either state.

### Round 8 revisions (textbook calibration)

- **Limb leads:** the computed bounded-torso lead field made lead II 2.7× and III 3.2× as sensitive as lead I
  (real Burger triangles are within ~20–30%). That one distortion weakened lead I, pulled every axis toward +90°
  (LBBB +95°, LPFB stuck near +90°) and inflated inferior reciprocal changes. Limb leads now blend 60% torso field with
  40% Einthoven projection (`torsoBlend`), limb gain 3.0, chest gain 0.52.
- **Orientation:** yaw +8°, pitch −10°, rotation +14° (long axis ~53° below horizontal, 39° anterior).
- **Atria:** the apex swings about the base, so the atria turn less than the ventricles; atrial source directions are
  turned back 30° in the frontal plane (`atrialFrontalRot`). Atrial gain 0.31, LAE gain 2.6.
- **Normal ECG at 72 bpm:** PR 140, QRS 92, QT/QTc 380/416 ms; P +69°, 0.23 mV; QRS axis +18–24°; R in I 0.85, II 0.77 mV;
  R V1→V6 0.14, 0.36, 0.43, 0.63, 0.61, 0.81 mV (transition V4–V5). Blocks: LAFB −57°, LPFB +92°, LBBB +70°, RBBB LV axis
  unchanged. LVH Sokolow 4.0 / Cornell 3.9 mV with lateral strain; RVH R/S V1 1.06/0.18, R aVR 0.9, axis +154°.
- **Infarct timeline (not reperfused):** ST elevation follows a literature residual (100% at 1 h, 95% at 4 h, 80% at
  12 h, 45% at 2 days, 15% at 1 week, 0 by ~2 weeks). Necrotic muscle stays depolarised and half coupled early, turning
  to fully uncoupled scar as ST resolves. Necrosis is transmural by ~6 h; ahead of the front, severely injured muscle
  (after 2 h) is inexcitable but still drives injury current, so the QRS stays narrow. T inversion comes from the
  textbook "zone of ischemia": living muscle within 10 mm of the territory with prolonged repolarisation (late APD
  ×1.45 at the edge), 35% of which recovers by 1 month. QRS and QT ends with ischemia use the 99.5th activation
  percentile + 10 ms and the 98th repolarisation percentile (a few late or long cells don't set the interval).
  Sample (2 days): mid LAD ST elevation V3–V4 0.4 mV, T inversion V2–V5 to −1.1 mV, QS V1; mid RCA ST elevation III
  0.67 mV, Q II/III/aVF, T inversion aVF −1.35 mV; LCx Q I, aVL (−0.37 mV / 56 ms), V6, T inversion V6. 1 month: ST at
  baseline, Q waves and T inversion persist; QT 420–450 ms. With T inversion and Q waves the interpretation calls the
  infarct's age undetermined.

### Round 9

- **Mid-LAD Q waves:** septal perforators run from the LAD into the septum and fan out a little: the septum at level z
  is supplied from the LAD at z − 0.15 (`septalSpread`), so the drawn LAD and the septal territory stay consistent
  (an occlusion never infarcts septum well above it). The more proximal the occlusion, the more septal Q: just past
  D1 or at 30% of the LAD, QS V1–V3 (V1 from 4 h, V1–V3 by 2 days); at 60%, anterior/apical changes only; proximal
  adds the high lateral wall (Q in I, aVL). Early coupling of necrotic muscle 30% (was 50%), which keeps ST elevation
  clear at 12 h without masking the QS. `tools/ischaudit.js` samples mid LAD at 30%.
- **Smoother QRS at full speed:** phase-transition events are chained (each schedules the next) instead of ten being
  queued per cell during the QRS, the propagation loop skips the recovery term for fully recovered tissue, and the app
  caps simulation work at ~9 ms per frame, carrying the rest into the following frames. Worst 40-step chunk 59 → 33 ms.

### Round 10

- **UI:** control tabs (Rhythm, Blocks, Ischemia, Structure, Learn) sit in the top row of the heart view; clicking the
  open tab hides the panel (no separate header). The view name sits at the bottom left, above the view bar.
- **Learn tab:** generated from the interpreter's measurements of the current beat: a step-by-step reading (rate,
  rhythm, P/PR, QRS, axis, ST/T/Q, QT with this ECG's values), the key features of each active condition (rhythm,
  blocks, ectopy, hypertrophy, enlargement, WPW, ischemia stage) and pitfalls.
- **User guide** in sections (Getting started, Heart view, Control tabs, Rhythms, Ischemia, ECG panel, About).
- **T waves:** the limb-lead T waves were about twice textbook height (II 1.14 mV, taller than the R; aVR −0.86 mV).
  With the apicobasal APD gradient at +20 ms (`apdVentApexExtra`): I 0.48, II 0.61, III 0.30, aVF 0.43, aVR −0.51 mV;
  V3 0.38, V4 0.57 mV (V2 and V6 somewhat small, 0.14–0.15 mV). LVH strain and RVH patterns unchanged.

### Round 11

- **Real time on slower machines:** the ECG paper is drawn incrementally (only the slice swept since the last frame,
  ~0.1 ms/frame instead of a full redraw), the simulation runs first with a 60 ms budget and up to 250 steps per
  frame, and the 3D view adapts: when frames run slower than ~30 fps it is drawn every 2nd–4th frame and then at a
  lower pixel ratio (1.5 → 0.75), recovering when there is headroom. Headless software rendering: 0.43× → ~0.95× real time.
- **Pericarditis** (Structure): injured epicardium (outer 30% of the LV wall, RV and atrial epicardium; depolarised,
  lower or sagging plateau): diffuse ST elevation 0.1–0.27 mV (I, II, aVF, V2–V5), ST depression in aVR, PR depression
  in II (−0.1 mV) with PR elevation in aVR. Read as "acute pericarditis pattern".
- **Brugada type 1** (Structure): RV outflow epicardium under V1–V2 loses its AP dome (plateau starts at 20% and climbs
  back: per-cell plateau slope) and repolarises 50% later: coved J-point elevation ~0.4 mV in V2 descending into a
  negative T (V1 0.15 mV → −0.22 mV). Read as "Brugada type 1 pattern".
- **Flutter:** the circuit turned at the atrial refractory limit (~400/min). While flutter runs the atrial
  refractory floor is 185 ms: 291/min with 2:1 conduction (145 bpm).
- **AV-nodal ischaemia** (proximal RCA) lengthens nodal refractoriness and closes the slow pathway: first-degree AV block
  instead of the spontaneous AVNRT that scrubbing the time slider used to start.
- **Subendocardial ischaemia:** the RV patch now works (inner layers of the thin RV wall, half severity); injury
  scaled to textbook ST depression (0.1–0.4 mV). aVR elevation is −(I + II)/2 of the ST depression in I and II.
- **UI:** short tab instructions; Speed, Pause, Reset in the page header; Reset also clears structural changes and
  returns to 72 bpm; Help (renamed) in separate pages; Learn keeps key features and pitfalls only.

### Round 12

- **Pericarditis ST shape:** the inflamed epicardial plateau starts 40% low and partly recovers (`pericardSag` −0.55,
  a negative plateau slope), so ST elevation is highest at the J point (II 0.31 mV), sags mid-ST (0.14 mV) and rises
  again into the T wave: the concave-upward "saddle", not the early-repolarisation look. PR depression unchanged.
- **Dip before the T wave:** an artefact of the RV action potential being 30 ms longer than the LV's
  (`apdRVoffset`). Set to 0 (RV and LV APDs similar): the ST segment now rises smoothly into the T wave; T heights
  I 0.40, II 0.45, aVF 0.28, aVR −0.42, V3 0.41, V4 0.55 mV.
- **QT:** measured by the tangent method on the drawn ECG (steepest T downslope to baseline, later of II and V5), as
  on paper; normal beat QT 393 ms. QTc uses Fridericia (Bazett over-corrects at fast rates); flagged above 450 ms.
- **Fast rhythms:** repolarisation enters the ECG by convolution: each cell adds its lead weights once (at its
  repolarisation start) to a time histogram, convolved every step with the fixed smoothstep; plateaus stay linear
  pieces. Cells with an unusual plateau (Brugada, inflamed epicardium) keep exact segments. Cost per simulated ms:
  sinus 0.13 → 0.08, VT 0.65 → 0.39, VF 1.55 → 1.0 ms (headless browser ~0.9× real time in VT and VF).

### Round 14: limb-lead recalibration (fascicular block voltage)

LAFB and LPFB limb-lead voltages were about twice textbook values (aVL R 2.7, S aVF 3.0,
R III in LPFB 3.9 mV), larger than the limb leads in hypertrophy. Diagnosis: the 3D heart
vector grows only ~20% in fascicular block (2.6 → 3.1), and the plain Einthoven projection
gives textbook voltages (aVL 1.8, R III 1.6 mV). The inflation came from the computed torso
(Burger) triangle, whose lead II and III vectors were 2.6× and 3.1× the length of lead I,
amplifying the coherent superior/inferior late forces of a blocked fascicle against a normal
beat whose inferior forces largely cancel. The torso's tilt of lead I (−30°) is kept, since it
gives the rS in I of LPFB.

- `torsoIIGain` 0.6 shortens the torso lead II for ventricular sources (`atrialTorsoII` 0.92
  keeps the P-wave calibration); `torsoBlend` 0.6 → 0.7.
- `limbRotation` 8°: the limb leads see the ventricles turned 8° more vertical (source
  directions only), leaving precordial leads and anatomy unchanged. Larger rotations (12°)
  gave a normal axis near +45° but moved the inferior Q out of lead II.
- `torsoUniform` (0, off) blends a heart-averaged torso lead vector into the per-cell field;
  it showed the regional variation of the torso field is not the cause.

| | before | after |
|---|---|---|
| Normal axis (area/net) | 22/13 | 33/26 |
| LAFB axis, aVL R, S II, S aVF | −58, 2.7, 2.2, 3.0 | −48, 2.4, 1.3, 2.1 |
| LPFB axis, R III | +92, 3.9 | +100, 3.2 |
| LBBB axis | 70 | 77 |
| P II, normal | 0.23 | 0.23 |

Precordial leads are unchanged. The ischemia audit keeps every territory. Inferior Q in II now
appears later (pRCA, PDA), and reciprocal aVR depression in RCA occlusion is smaller.

### Round 15: ischemia time-slider descriptors checked against the ECG

Every occlusion site (LM, p/m/d LAD, p/d LCx, p/m/d RCA, PDA) and four subendocardial
patches (anterior, lateral, inferior, RV) were measured at every slider stop (ST at J+40,
T peak, Q by the app's rules). Transmural course: tall T and modest ST at 15 min; ST peak
at 1 h; about two thirds of peak at 4 h with Q waves already forming; about half at 12 h with
T inversion beginning; a quarter at 2 days with deep T inversion; baseline ST, persisting Q
and T inversion at 1 month. The stop texts now say this, and the circumflex gets a note
(ST depression V1–V3, slight V5–V6 elevation, no Q waves for distal occlusions).

Model fixes for subendocardial ischemia:
- The innermost layer (Purkinje junctions) no longer dies under a subendocardial infarct
  (it is fed by cavity blood); its loss had produced Q waves in aVL and V1–V3 from 12 h.
- No late APD prolongation in subendocardial ischemia: prolonging the inner wall only
  steepened the normal transmural gradient, giving T waves 2–4× too tall at 2 days.
- Remaining: the inferior patch deepens the inferior q to ~30 ms, 0.2–0.3 mV with R kept.

### Round 16: share links, ECG export, offline build, licence

- Share (top bar) copies a link whose `#` part holds the scenario: `r` rate, `a` arrhythmia,
  `v` AF/flutter ventricular rate, `b` blocks (`SITE.type`), `o` occluded coronary nodes, `se`
  subendocardial cells, `h` hours, `s` structure flags, `ap` accessory pathway. Every field is
  validated against the app's own lists. With blocks or ischemia, 2.6 s of healthy rhythm run
  first so the interpretation has the heart's normal beat for comparison.
- Save PNG (ECG pane) downloads the tracing with the interpretation above it and a
  "simulated, not a patient record" stamp.
- Three.js r128 and OrbitControls are vendored (`vendor/`) and inlined: the app runs offline.
- `site.json` holds the author, contact and year shown in Help → About and the page metadata;
  the build stamps the version (date + commit). `LICENSE`: all rights reserved.

### Round 17: old-infarct Q waves (scar as an electrical window)

Old LAD infarcts left a small early r (0.05–0.2 mV) in V1–V4, so the tracing read as poor R
progression rather than Q/QS, and V4 never qualified. Cause: with the anterior septum dead, the
surviving RV free wall (moderator band, ~20 ms) and the PDA-supplied inferior septum still push
the anterior leads positive before the posterior LV forces arrive. Near-field weighting,
anisotropy and the Brody effect all scale normal R and infarct r together; moving the
conduction system (LAF toward the apex, faster Purkinje) helps but disturbs the normal axis.

Fix that leaves every non-infarct ECG untouched (`scarWindow` 0.5): a transmural scar acts as
the classic "window". Dead cells are activated as phantoms (from living muscle, Purkinje and each
other, never back into living tissue, `scarRefractory` 200 ms) and add −scarWindow × vAmp × their
pair sources, using only pairs inside the scar, so a fully activated scar sums to exactly zero:
no ST/T contribution and no step when it resets (measured 0.000 mV). Subendocardial scars are
excluded (covered by living muscle).

| Site, 1 month | Q before | Q with scarWindow 0.5 |
|---|---|---|
| LM | I aVL V2 V3 V5 V6 | I aVL V2–V6 |
| pLAD | I aVL V1–V3 V5 | I aVL V1–V5 (clean QS, r ≤ 0.02 mV) |
| mLAD | aVL V1–V3 | aVL V1–V5 |
| dLAD | III aVF | II III aVF |
| pLCx / dLCx | I aVL V6 / none | I aVL V6 / V6 |
| RCA, PDA | II III aVF | II III aVF (II from 12 h) |

Unchanged: normal ECG (identical), blocks, ST/T course of every site, subendocardial patches.
Reciprocal R grows somewhat (proximal RCA: R in I 1.1 → 1.5 mV). Remaining: an apical (distal
LAD) infarct keeps R in V3–V4, because the apex is activated late (20–27 ms) by the Purkinje
network; fixing that needs the conduction-system retune described above. `ladRvMm` (LAD supply of
the anterior RV strip) stays off.

### Round 22: coronary territories against the AHA 17-segment model (from branch cs-tune)

`tools/aha_segments.js` measures which artery supplies each AHA wall. The model gave most of the
anterolateral wall to the LAD (64–74%), where the AHA typical assignment is the circumflex. Two
causes: the diagonals reached too far round and OM1 ran too posteriorly; and the proximal LAD,
which curves from the left main round the pulmonary trunk to the anterior groove, was claiming the
basal anterolateral wall through the nearest-node rule although it gives no free-wall branches on
that stretch. Fixes: OM1 down the anterolateral–lateral wall, diagonals at the anterior–anterolateral
junction, proximal-LAD nodes lateral of `ladProxFreeWallPhi` excluded from free-wall assignment.
Agreement with AHA 81% → 88%; anterolateral wall now 78–85% circumflex. Proximal LCx at 1 h gives ST
elevation in I, aVL, V5–V6 with reciprocal III/aVF and posterior (V1–V4) depression (was V6 only);
mid LAD loses I/aVL and shows the wrap-around inferior pattern; distal LCx unchanged.

### Round 23: LAD in the anterior interventricular groove

The LAD shared its first ~15 mm with the circumflex (LAD–LCx angle 0°, gap 0 mm; 9–14° by
20–30 mm), so the two could not be told apart when clicked. Cause: its first waypoint was given in
the rotational coordinate (angle 1.6 at 75% height), which is distorted near the base and landed
53 mm from the left-main split, round the free wall; the shortest surface path ran out along the
AV groove with the LCx and swept back. The LAD waypoints are now taken from the anatomy: LV
epicardium bordering the RV anteriorly (the anterior interventricular groove) at 80/65/50/35/20%
height, then round the apex as before. The LAD now leaves the left main at ~50° and is 70–75° from
the LCx by 20–30 mm (anatomical bifurcation angle typically 70–90°), passing left of the pulmonary
trunk straight down the groove. AHA agreement 88% → 89%. Ischaemia audit: proximal LCx old infarct
adds Q in V5–V6; mid-LAD old infarct Q in III and V1–V3 (was III, aVF, V1–V4); distal LAD at 1 h
ST elevation V2–V5 (was V1–V5); other sites unchanged.

### mobile-1 round 1: Conditions tab

- The Structure tab is now **Conditions**: a list of active conditions (each removable with ×),
  "+ Add condition" opening a searchable catalogue grouped by category (Chambers, Accessory
  pathways, Pericardium, Channelopathies) showing names only, and up to four recently used
  conditions (kept in this browser's localStorage only).
- Every condition is one entry in `CONDITIONS` (`src/app.js`): id, category, short label, name, extra
  search words, `apply(value)` for the simulation, `options` for a choice such as the WPW pathway location,
  and `rebuild: true` for conditions that rebuild the heart (LVH, RVH). The tab, search, Reset,
  share links and the hypertrophy cache key all read this list. To add a condition: an entry
  here, its engine setter, and its interpretation/Learn text.
- Share links are unchanged (`s=` on/off conditions, `ap=` pathway), so older links still open.
- AVNRT/AVRT set or clear the pathway through `setCondition`, so the active list stays in step.
- Engine untouched; validation tools not affected.
- Fix: a click on the heart surface near an artery could pick a side-branch node (D1, OM1, …),
  which is not offered for occlusion, and throw; only the offered vessels are searched now.

### mobile-1 round 2: phone layout prototype

Phones get their own layout (`body.m`, set by `setMode()` from two media queries: portrait
width ≤ 743 px, or a touch screen ≤ 500 px tall held sideways). Tablets and desktop are unchanged.

- Portrait only: heart (44%) above the ECG, interpretation bar under the ECG, tab bar at the
  bottom. The old landscape-only phone layout and "turn your phone sideways" prompt are gone;
  a phone held sideways shows the full 12-lead ECG instead.
- ECG: one lead group at a time (I–III, aVR–aVF, V1–V3, V4–V6), swiped or picked with the dots,
  drawn swept at 25 mm/s and 10 mm/mV over 2.5, 5 (default) or 10 s (`drawLeads`). A double-tap
  shows the full 12-lead sheet turned 90° (flip button for the other way), interpretation in a
  collapsible column on the left and a fixed lead II rhythm strip; double-tap again to return.
- Interpretation bar: rhythm and measurement chips; a tap expands it with the findings.
- Controls: the tab bar opens the existing panel as a bottom sheet in the page flow (half
  height, so the heart and ECG stay visible), or full height by dragging or tapping the handle.
  Drag down or swipe down at the top of its content to close.
- Header: speed chip (tap to step 1× → 1/50×), ⏯ (tap pause, press and hold reset), ⋯ menu
  (share via the system share sheet, save ECG image via the share sheet or download, help).
  The image export draws the 12-lead sheet offscreen when it is not on screen (`sheetCanvas`).
- Heart gestures (tab-independent; `initTouch`): tap muscle = PAC/PVC; three taps within 0.5 s
  on the right atrium = flutter, left atrium = AF, ventricles = VT, a fourth = VF (each tap still
  stimulates, as in burst pacing). In the cut view, tap the AV node or His bundle to step
  none → 1st degree → Wenckebach → 2:1 → Mobitz II → complete (nodal) → complete (His) → none,
  three quick taps = AVNRT (AVRT with a pathway); tap the SA node to step SA exit block → pause →
  arrest → none; tap a bundle branch or fascicle to toggle it. Conduction paths are drawn 1.6×
  thicker with a wider touch target, and a tap snaps to the nearest conduction point within
  22 px. Press and hold (0.55 s, with a filling ring) = occlusion, or subendocardial ischemia on
  the cut face or inner wall; the Ischemia sheet then opens. Taps are timed by the touch event's
  own timestamp, so a busy frame does not split a burst.
- Opening the Blocks tab cuts the heart and turns to the four-chamber view (not undone on leaving).
- Double-tap empty space beside the heart: full-screen heart with one live lead (tap to change
  lead). Floating Shock (VT/VF) and Adenosine (AVNRT, AVRT, flutter) buttons.
- Each sheet, menu, popover and full-screen view is a history entry, so the system back button
  closes it first. Page pinch-zoom, text selection and long-press callouts are off on the
  touch surfaces.
- `ECGStudioApp.touchTarget(x, y)` reports what a tap at a page point would act on (tests).
- Help guide text is unchanged (written for the desktop); the phone tab notes describe the gestures.

### mobile-1 round 3: phone layout feedback

- Full-screen heart keeps the tab bar and the controls sheet (ischemia, conditions… stay reachable);
  a double-tap on its live lead returns to the two-pane view (a single tap still changes lead,
  after a short wait).
- View controls (cut slider, Anterior/Lateral/Apex, labels, leads, legend) moved from a popover
  over the heart into a **View** tab in the tab bar; Learn moved to the button at the heart's top
  right. The sheet is now as tall as its content (up to 42% of the screen), so the heart's angle
  and cut stay visible while adjusting them.
- Heart pane 44% → 50% of the two-pane view (the three-lead ECG had spare room between leads).

### mobile-1 round 4: phone sheet over the ECG, sliding lead groups

- Heart pane 60% of the two-pane view. Tab bar order: Rhythm, Blocks, View, Ischemia, Conditions.
- The controls sheet now floats over the ECG (fixed above the tab bar, as tall as its content up
  to the ECG pane's top, `--sheetmax` from `sizeSheet()`), so opening a menu never resizes the
  heart. Over the full-screen heart it may cover the lower 45%. Dragging the handle up still
  gives full height.
- Lead groups slide: while swiping, the strip follows the finger with the neighbouring group
  drawn beside it (`#cgroup2`); past a quarter of the width or on a quick flick it slides on
  (0.22 s), otherwise it slides back. Tapping an adjacent page dot slides too.

### mobile-1 round 5: phone ECG controls over the grid, live-lead menu

- The strip under the lead groups is gone: the tracing fills the ECG area and the seconds button,
  smaller page dots (centred) and the one-time double-tap hint float over the grid.
- Full-screen heart: the live lead's label is a button that opens a 12-lead menu (closes with the
  back button or a tap outside); a double-tap on the strip still returns to the two-pane view.

### mobile-1 round 6: ischemia time scrubber on the heart

- While any ischemia is present, a slim time scrubber runs along the bottom of the heart pane
  (above the live lead on the full-screen heart), replacing the view label. It has the same seven
  discrete stops as the Ischemia tab's slider (Onset … 1 month) and stays in step with it in both
  directions, so time can be scrubbed while the ECG stays visible. Floating Shock/Adenosine move
  up above it; it disappears when the last occlusion or patch is removed. Phones only.

### Round 24: chest-lead directions toward Dower; V1/V2 one space higher

The chest leads' dipole directions (heart centre → electrode) pointed 30–35° too far to the
patient's right for V1–V4 compared with Dower's measured lead vectors (V2 at 109° vs 88° in the
transverse plane); I and V6 already matched within ~5°. `dowerChest: 0.5` blends each direction half
way to Dower's (Frank torso; a blend because that torso is not this heart's), and `v12Y: 24` puts
V1/V2 24 mm higher above V4–V6 (4th intercostal space at the sternal edge; the ribs slope down to V4
in the mid-clavicular line). The Leads view draws the chest arrows along these directions.
Normal R/S V1–V6: 0.17/1.10, 0.38/1.48, 0.46/1.56, 0.59/0.62, 0.84/0.03, 0.84/0.06 (was 0.14/1.13,
0.36/1.84, 0.42/2.05, 0.62/1.24, 0.60/0.02, 0.81/0.06): R grows to V5, transition at V4. Limb leads,
blocks and fascicular blocks unchanged; ischaemia audit: LM adds V3 STE, distal LAD at 1 h adds V1,
old distal LAD adds a Q in V6, proximal RCA adds V3 to its reciprocal depression; anterior STE and
old anterior QS kept.

### Round 25: true anterior view; the old "Anterior" preset is now "4-chamber"

The default camera preset looks along the four-chamber plane, which is tilted well away from the
chest. It is now labelled **4-chamber** (still the default, and still used for block clicks on the
phone), and a new **Anterior** preset looks from the front of the chest: camera on the torso's
anterior axis, head up, patient's left on the viewer's right. The 3D scene is already in the torso
frame the lead fields use, so in this view the limb-lead vectors lie in the screen plane, V2 points
almost straight at the viewer and V1–V6 fan from the viewer's left to right; a cut from here is a
coronal (frontal) section. Help → View controls lists the four presets.

### Round 26: textbook lead axes in the Leads view; model lead vectors on request

The Leads view drew the limb leads from the raw torso lead field alone (I −30°, II +81° ×2.6,
III +98° ×3.1 relative to I), more distorted than Burger's measured triangle (via Dower/Frank:
I −20°, II +78° ×1.6, III +107° ×2.0) and not what the ECG uses, which blends that field with
Einthoven's axes (`torsoBlend`, `torsoIIGain`, `limbRotation`): heart-averaged I −23°, II +74° ×1.4,
III +108° ×1.8, close to Burger. (Malmivuo & Plonsey, *Bioelectromagnetism* ch. 18, covers these
distortion factors: torso boundary, heart eccentricity, lungs, intracavitary blood.)
For teaching the view now shows the textbook reference by default: Einthoven's hexaxial frontal
axes and the standard horizontal-plane chest fan (V1 120°, V2 90°, V3 75°, V4 60°, V5 30°, V6 0°
from the patient's left toward anterior). The legend's switch ("Textbook axes" ⇄ "Model lead
vectors") shows the vectors the model computes with: the blended limb vectors (engine exposes
`limbTorsoVec`, the torso part per unit heart vector) and the Dower-blended chest directions.
Textbook chest arrows keep the textbook azimuths but take each electrode's height from the heart
centre: V1/V2 (4th intercostal space) 27–36° up, V3 22°, V4–V6 (5th space, level with the heart
centre) about 0°.

### refine-2 round 1: inferior wall to the PDA; the LAD ends at the apex

Strategy for this branch: fix the LAD misses first, then move position and activation toward
physiology without losing what the live model does well; every change is gated on
`tools/fullcheck.js` (ischaemia lead groups at 1 h and 30 days, axes, QRS shape) and, for activation,
`tools/acttune.js` (mapping data). The checker now expects no inferior ST or Q from LAD occlusions
(the inferior wall is mainly PDA territory in right-dominant hearts).

Changes: the LAD stops at the apex (no wrap onto the inferior wall; drawn shorter too); the PDA runs
down the inferior groove almost to the apex; the apical cap is LAD except its inferior face above the
tip (`apexTipZ` 0.06), which goes to the PDA (AHA: apex 17 = LAD, apical inferior 15 = RCA).
AHA agreement 89% → 91%. Checker misses 13 → 5 (mid LAD: STE V1–V5, Q V1–V3, no inferior changes).
Normal ECG and blocks unchanged.

Still open: old mid-LAD infarct lacks a Q in V4 (r 0.60 → 0.38); old distal LAD (apical) infarct
shows a QS in III instead of Q in V4–V5. Causes: the apex lies ~35 mm below V4 and activates late
(30 ms; Durrer 8–24 ms), so its loss trims the R instead of making a Q. Tried and rejected here
(each alone): stronger scar window (0.7/0.9: no anterior Q, more inferior), chest leads lowered to
the apex (worse, 8–11 misses), faster Purkinje (2.3–3.4 m/s: loses pLAD/mLAD Q), faster apical
Purkinje (`apexPurkMul` 1.8–2.5, added off by default: apex 21–26 ms but normal axis −22 to −49°).
Activation and lead geometry have to move together (next round). New options, off by default:
`chestLeadY`, `apexPurkMul`/`apexPurkZ`.

### refine-2 round 2: joint re-fit of activation, position and lead settings (not adopted)

`tools/refit.js` scores a set (3 × ischaemia misses, +10 per miss beyond the baseline; axes with the
normal axis per 3°; ½ × the QRS checklist; ½ × the activation-mapping score); `tools/es_tune.js`
optimised Purkinje speed, apical Purkinje, junction delay, bundle speed, heart orientation and the
limb/chest lead settings within physiological ranges (40 generations × 8; ~23 s per evaluation after
removing duplicated occlusion runs, caching the hypertrophy anatomies and 3 s ischaemia beats).
Best set (tools/data/refit_round2.json): score 35.5 → 16.2; normal axis +29 → +43° (app reading),
activation score 12.8 → 5.3 (apex 30 → 25 ms, HV 24 → 27 ms, Purkinje 2.25 m/s, PMJ 4 ms); blocks,
WPW, P waves, hypertrophy and arrhythmias keep their patterns, QRS ~6 ms narrower. Not adopted:
LAFB −48 → −37/−40°, old mid-LAD Q V1–V3 → V1–V2, old distal-LAD Q still absent in V4–V5, PDA at 1 h
adds V1/V4 STE. The scoring weighted LAFB lightly and read Q waves on a shorter beat than the audit.

### refine-2 round 3: activation-only re-fit with the septal fascicle (not adopted)

The septal fascicle's block is now tied to its parent division (the posterior one here), as on
cs-tune: RBB + LAF + LPF stays complete, and clearing the block releases the septal fibres (off by
default). Alone it moves Durrer's mid-septal early site from 9.6 to 4–6 ms but delays the anterior
and posterior sites ~3 ms, and the territories are walled off by `purkCrossSlow` 6.8.

Tool fix: the checker, activation score and optimiser had defaulted to a 2-layer LV wall (the test
model's); the app's normal heart has 3. They now take it from `hypertrophyOptions`. On the app heart,
round 1 has 9 checker misses (not 5): old mid-LAD Q missing V3–V4; distal LAD STE/Q in III/aVF and no
STE in V5; PDA STE in V1. Normal +33°, LAFB −49°, LPFB +100°, activation score 15.3, apex 29 ms.

Activation-only re-fit (Purkinje speed, apical network, septal fascicle territory/landing,
cross-link slowing; position and lead settings fixed; tools/data/refit_round3.json): misses 9 → 8
(mid-LAD Q gains V3, distal-LAD inferior Q gone; distal-LCx Q in V6 lost), activation 15.3 → 7.0,
apex 25 ms. Not adopted: LPFB by tools/fascsearch.js +83/75° (no right axis deviation; the re-fit's
own measure read +94°), and the LAD Q waves in V4–V5 are still absent. Activation alone does not fix
them; the apex geometry (apex ~35 mm below V4, facing the inferior leads) is the remaining lever.

### refine-2 round 4: literature target for the distal LAD; more local field in the chest leads

Checker: the distal LAD is tested just past the second diagonal (the apical-anterior infarct) and
judged against the MRI-based classification (Bayés de Luna et al., Circulation 2006): Q waves
V1–V2 extending to V3–V6, none in I/aVL (core V2–V4); ST elevation V3–V4; no inferior changes (the
inferior wall is PDA territory here). Round 1 on this target: 7 misses.

Infarct size is not the limit: at 30 days the whole downstream territory is dead (`ischDeadS` has no
effect then); a distal-LAD infarct is 16% of the LV, yet V4/V5 early r rises slightly and the only Q
is in III. The apex lies ~35 mm below V4, under no chest electrode; V3–V4 overlie mid-anterior wall.
Lowering the chest leads to the apex or turning the heart (pitch −25°, yaw 18°, rotation 4°) and
raising the apex all made the ischaemia pattern worse (10–13 misses).

Change: chest leads take 45% of their signal from the local field (`precordialDipoleW` 0.7 → 0.55).
Misses 7 → 5: mid-LAD old-infarct Q gains V3, PDA occlusion loses its V1 ST elevation. Limb leads,
axes, fascicular and AV blocks, arrhythmias, P waves unchanged. Chest voltages ~15% lower (normal
V2 R/S 0.32/1.28, R V1–V6 0.14, 0.32, 0.30, 0.49, 0.79, 0.73); LVH (lv 6) Sokolow 4.20 → 3.70,
Cornell 2.70 → 2.52; WPW delta polarity in V1–V5 shifts toward ± in some sites. 0.5 dips V3 below V2;
0.6 keeps the PDA V1 ST elevation. Still missing: old mid-LAD Q in V4; old distal-LAD Q in V2–V4
(Q in III instead).

### refine-2 round 5: torso-based local field for the chest leads (option, off)

`chestTorso` takes the electrodes' local potentials from a volume conductor solved for the live
heart (tools/export_heart_torso.js + tools/torso_v2.py → src/torso_v2.json: lungs 0.04 S/m, liver,
spine, cavity blood; its own Burger triangle I −16°, II +68° ×1.7, III +100° ×1.9) instead of point
sources; the heart-vector part and the limb leads are unchanged. At `precordialDipoleW` 0.55 it gives
the same 5 checker misses as the point-source version with better normal progression (R V1–V6 0.14,
0.35, 0.39, 0.53, 0.91, 0.83). Off by default; the browser build does not embed the field yet.

Apical (distal-LAD) Q in V2–V4 still absent with either local field. Diagnostic: with the measured
source ratio (sigmaRatio 3; live 10) the apical infarct removes much more early anterior force
(early r V2 0.67 → 0.41, V3 0.99 → 0.76, V5 0.59 → 0.36) but still no Q, and the whole normal ECG
changes (V3 R ~1 mV, axes). The test model's apical Q came from its combination: CT orientation,
measured source ratio, early apex (16–20 ms) and a physical torso for every lead.

### refine-2 round 6: explicit septal perforators (option, off) and what they show

`septalPerf` (fractions along the LAD, e.g. [0.14, 0.3, 0.45, 0.6]; default off) gives the septum to
explicit perforators: each supplies the septal band from its origin down to the next, S1 also the
basal septum above it. No necrosis above an occlusion. Checker misses 5 → 12: mid- and distal-LAD
infarcts lose all anterior Q and show QS in II/III/aVF (mid LAD early r V1–V4 0.14/0.32/0.30/0.49 →
0.11/0.29/0.29/0.43; II/III/aVF → ~0). Not fixed by a silent scar (`scarWindow` 0: 11 misses), the
measured source ratio (3 or 5: 11–12), or the torso chest field (12). The anterior Q waves of the
default rule come from the extra, early-activating septal necrosis (upward reach `septalSpread`);
loss of anterior free wall, D2 territory and the apical cap projects onto the inferior leads (the
apex faces down as well as forward in this CT heart). The default rule is kept as a documented
compensation; making the anterior free wall's early forces visible to V2–V4 needs a forward-model
rebuild with re-tuned activation rather than further parameter search.

### refine-2 round 7: regional decomposition of the LAD infarct signal (diagnostics only)

Following an outside review, each lead was split by region (sum over voxel pairs, exact to 1e-8;
`tools/regiondecomp.js`), with activation geometry (`tools/actgeom.js`), Purkinje breakthroughs
(`tools/purkbreak.js`) and a transmural/tangential source split (`tools/srcsplit.js`). Septal
perforators on (`septalPerf` [0.14, 0.3, 0.45, 0.6]).

- The early r in V2–V3 comes from the upper (zuvc ≥ 0.5) anterior wall and septum (20–25 ms: V2
  +0.17–0.23, V3 +0.27–0.31 mV), which mid- and distal-LAD infarcts leave alive.
- The lower anterior wall and septum (0.25–0.5), which they kill, are activated from above
  (anterior endocardium 19 → 23 → 26 ms base to apex; apex median 29 ms) and point down
  (Y −0.12 to −0.22): losing them gives the inferior Q. The apex itself projects correctly
  (forward-left, V3–V4).
- Not the cause: source anisotropy (sigmaRatio 1/3/10 give the same anterior loss), the
  heart-vector part of the chest leads (the local part agrees), Purkinje speed alone
  (cvPurkinje 3, purkCrossSlow 1: breakthroughs 11–16 ms, anterior forces unchanged).
- Apical Purkinje links faster (apexPurkMul 4, apexPurkZ 0.5) turns the lower anterior forces
  forward-left and fits mapping better (acttune 15.3 → 6.5, apex median 13 ms). Full check
  (ISCH_MS 3600): misses 15 → 10, no inferior Q from LAD infarcts, V4 Q appears; but the normal
  axis swings to −53° (LPFB 80°). With cvPurkinje 3 and purkCrossSlow 1 as well: 8 misses, V1–V3 Q
  in proximal/mid LAD, axis −26°, LPFB 40°. Next: why an apex-first sequence moves the normal
  axis left (late basal/superior forces) rather than tuning further.

LAD supply of the anterior RV strip (`ladRvMm`, perforators on, ISCH_MS 3600). The strip (4–12% of
the RV) adds little to V2–V3 at 20–40 ms (≤ 0.01 mV) and slightly deepens the inferior Q; its 1-h
injury current adds inferior ST elevation. Misses: 15 → 18 (10 mm), 19 (20 mm). With the apex-first
sequence (apexPurkMul 4, apexPurkZ 0.5): 10 → 11 / 13; at 20 mm mid LAD gains Q V1–V5 (all core
leads) but Q and ST in II, distal LAD Q V3–V5. Kept off; worth revisiting once the axis of the
apex-first sequence is understood.

Why the apex-first sequence moves the normal axis left (QRS area per region in I/aVF, mV·ms over
0–100 ms, `AREA=1 TMAX=100 REG=time tools/regiondecomp.js`). Current model: net aVF only +8.4 out of
regional terms of ±15 (septum I −15.6, RV I −14.9, lateral I +21.3); the inferior share comes from the
apex (+6.7), anterior wall (+5.6) and inferior wall (+3.0), the first two because they are activated
base → apex. Apical cap alone 4× faster (apexPurkZ 0.25): apex +1.6, anterior +1.9, lateral −0.7 →
axis −19°. Below 0.5 (4×): the lateral wall fills apex → base (18/23/28 ms) and its aVF area goes
+2.6 → −29.3, RV −3 → −11 → −60° (−42° with pure Einthoven limb leads, so not the torso field).
Limiting the speed-up to the paraseptal wall (new `apexPurkPhi`, default off) does not help
(−53° to −57°). So the normal inferior axis and the wrong LAD Q share one cause: forces pointing
down because the lower walls are activated from above. A literature apex-first sequence needs an
inferior force the model is missing (candidates: oversized rightward septal and RV areas, the
heart's frontal tilt within the normal range, the inferior wall's late upward basal sweep).

Candidate 1, earlier right-septal activation (`rbbSeptalFrac`/`rbbSeptalDelay`, RV septal Purkinje
from the right bundle). The septum's lead-I area goes −15.6 → +4.6 and the RV's −14.9 → −0.2, but
aVF barely moves, so the axis turns toward 0° (current sequence 32° → 7–26°) and the apex-first
sequence stays left (−28° to −49°, from −60°). It also reverses septal activation (right face 15–16
ms before the left 23–35 ms; acttune 15.3 → 23–67). Rejected: the missing inferior force is not the
septum. The apex-first deficit is the lateral wall (aVF −29.3, unchanged by any septal setting).

Lateral wall and wall thickness (`tools/lattime.js`): transmural transit is 35–40 ms (endocardium
20–37, epicardium 50–74 ms), and only ~10% of endocardial cells are Purkinje breakthroughs. The CT
heart's own LV wall is 9.5–10.8 mm (cavity-to-epicardium); the +3 layers make the mid lateral and
inferior walls 14–15 mm (hypertrophy range). Without them transit is 20–25 ms and acttune improves
(15.3 → 11.3), but the area axis is −81° (apex-first −78°): the extra layers compensate for missing
inferior force. Frontal tilt (`heartRotation` −6…44, long axis 33–80°) does not rescue apex-first
(−68° … −24°); torsoIIGain 1 only scales.

Brody effect (`brody`, radial sources ×(1+B), uniform through the wall; off until now) restores it.
Area axis, current/apex-first: +3 layers B 2: 56°/6°, B 3: –/26°; normal wall B 2: 52°/−34°, B 4:
–/25°. Full check (perforators on, ISCH_MS 3600; misses, normal/LAFB/LPFB axes by the standard
measure):

| variant | misses | N / LAF / LPF | LAD Q |
|---|---|---|---|
| perforators (reference) | 15 | 33 / −49 / 100 | II III aVF (mid, distal) |
| B 1 | 11 | 49 / −29 / 92 | III aVF (mid, distal) |
| apex-first, B 2 | 10 | 8 / −8 / 60 | none (mid, distal) |
| apex-first, B 3 | 14 | 25 / 15 / 58 | none |
| normal wall, B 2 | 10 | 53 / −19 / 90 | none; R V1 0.39 |
| normal wall, apex-first, B 3–4 | 14 | 7–25 / −16…24 / 47 | mid LAD V1–V2 |

The Brody term removes the inferior Q of LAD infarcts but not the missing V2–V4 Q (the upper
anterior wall that makes the early r survives these infarcts), and it costs the fascicular axes.
Not adopted. The uniform B overstates the effect away from the cavity; a cavity-distance-weighted
form would be the physical version.

Coronary anatomy of the anterior wall. The septal territory rule is phi 0.1–1.7 and the LAD runs
at phi ≈ 1.7, so the AHA "anterior" 60° sector of the earlier tables (1.05–2.09) is half anterior
septum. Split by supply (`SUPPLY=0.18,0.3,0.45 SEPT=1 REG=time`), the normal early r in V2–V4
(25 ms: V2 +0.28, V3 +0.39, V4 +0.33) comes almost entirely from tissue fed before 18% of the LAD:
the S1 septal band and D1's upper free wall. The mid-LAD test site (`Math.round(0.3·len)`, node 10)
lies one node below S2 (node 9), so S2's septal band (395 cells at zuvc 0.5–0.67) survives it, and
D1 (waypoints phi 1.8–1.9 down to zuvc 0.4) runs beside the LAD and takes the mid-anterior wall.

Options (off): `d1Path`/`d2Path` replace the diagonal waypoints; tools/fullcheck.js and
regiondecomp.js take `MLAD_F` (mid-LAD site as a fraction of the LAD) and fullcheck `QDBG=site`
(prints the Q/QS measures); tools/earlyqrs.js prints early QRS samples normal vs infarct.
Diagonals across the anterior wall (D1 [[2.05,0.65],[2.3,0.45]], D2 [[1.95,0.38],[2.15,0.18]]; AHA
agreement 91 → 89%) and the mid-LAD site just after S1/D1 (MLAD_F 0.22): mid LAD r40 V1–V4
0.19/0.44/0.41/0.66 → 0.04/0.16/0.11/0.42 mV (V1 QS, V2–V3 poor R progression just above the QS
threshold r40 < 0.1), inferior Q only in III; misses 15 → 13 (with Brody 1: 10, mid LAD r 0.06/0.18/
0.28/0.40, no inferior Q). Distal LAD r in V1–V4 is unchanged in every variant: its territory (apex
and lower walls) does not make the early anterior forces.

Full regression of the lateral diagonals as default (candidate eaef6ef, reverted). Identical:
evalecg, fascsearch, blocks, wpw, pwave (both), hyper, stcheck, arrhythmia, avnrt, avrt. Changed:
AHA agreement 91 → 89% (mid anterolateral LCx 95 → 79%, apical lateral LCx 69 → 58%: the diagonals
take marginal territory); full check on the live septal rule 7 → 8 misses (mid LAD adds ST elevation
in I; MLAD_F 0.22: 7), with perforators 15 → 15 (0.22: 13); ischaudit: proximal LAD gains Q in aVL/V4
at 12 h (good), mid LAD gains ST elevation in I/aVL at 1 h, distal LAD in II at 1 h, proximal LCx
loses 500 cells and V5 ST elevation at 12 h. The V2–V3 r loss needs the perforators as well, so the
change is a trade-off, not a pure gain; a shorter diagonal course that stays out of the
anterolateral sector is the next variant to try.

D1-only course (variant H, `d1Path` [[2.0,0.66],[2.1,0.52]], D2 unchanged; AHA 90%, apical lateral
LCx 69% kept, mid anterolateral 95 → 88%). No gain: full check 7 → 8 on the live rule (mid LAD ST
elevation in I), 7 at MLAD_F 0.22 (same as the built-in diagonals at 0.22); with perforators 15 → 16,
and 14 at 0.22 (built-in at 0.22: also 14). It still costs the proximal LCx (8140 → 7929 cells, V5 ST
elevation lost at 12 h) and gives proximal LAD a V4 Q at 12 h. The diagonal course is not what
limits the anterior Q waves; the mid-LAD site after S1/D1 (MLAD_F 0.22) is neutral on the live rule
(7 → 7) and gains one miss with perforators (15 → 14). Built-in diagonals kept.

Mid-LAD test site now 22% of the LAD (just after S1/D1) in every tool (`MLAD_F` overrides).

Fading Brody effect (`brodyFade`: enhancement × exp(−depth/brodyFade), depth = transmural UVC; off).
Axis screen (CS_LITE, perforators on): normal 10 mm wall with B 4 / fade 0.25 gives N 34°, LAFB −45°,
LPFB 102° (uniform B 2 had LAFB −19°); every apex-first combination loses LPFB (33–57°). Full check
(calibrated gain; misses with the live septal rule / with perforators):

| variant | live | perf | normal/LAF/LPF | R V1–V6 | notes |
|---|---|---|---|---|---|
| reference | 7 | 14 | 33/−49/100 | 0.19/0.44/0.41/0.66/1.07/0.99 | |
| normal wall, B 4, fade 0.25 | 11 | 14 | 34/−45/102 | 0.86/1.61/1.80/1.63/1.15/0.66 | tall V1–V2 R; proximal RCA loses its inferior Q |
| normal wall, B 2, fade 0.5 | 13 | 13 | 29/−43/100 | 0.66/1.38/1.63/1.64/1.14/0.77 | same |
| +3 layers, B 2, fade 0.25 | 8 | 11 | 43/−44/96 | 0.28/0.56/0.60/0.72/1.06/0.97 | no inferior Q from LAD; distal LCx Q in I not V6; mid LAD Q in aVL |

The fade keeps the fascicular axes, but with a normal wall the chest R waves become too tall in
V1–V3 and the inferior Q of proximal RCA occlusion is lost. On the live wall, B 2 / fade 0.25 removes
the inferior Q from LAD infarcts (perforators: 14 → 11) at the cost of distal-LCx and aVL errors.
Mid/distal LAD still have no V2–V4 Q in any variant. Not adopted.

### rebuild-1 round 1: physiological base (branch cut from refine-2)

Defaults on this branch (R0), from the refine-2 round 7 diagnostics:
- septal perforators `septalPerf` [0.14, 0.3, 0.45, 0.6] instead of the upward-reach rule;
- LV free wall +2 layers (~12 mm, upper normal; the CT wall is ~10 mm, +3 gave 14–15 mm);
- right-bundle septal Purkinje `rbbSeptalFrac` 0.3, `rbbSeptalDelay` 25: right septal face 31 ms,
  10 ms after the left (was 39 ms: the left-to-right septal front ran unopposed, and with the
  thinner wall V1–V2 R reached 0.9–1.6 mV);
- fading Brody effect `brody` 2, `brodyFade` 0.25 (radial sources near the cavity enhanced);
- `ecgGain` 0.0174 → 0.0194 (calibrated heart-vector gain ratio R0/live).

Full regression against refine-2 (live defaults):
- normal: QRS 92 → 86 ms, axis 29 → 22°, II R 0.73 → 1.13, T III −0.14 → +0.26 (limitation fixed),
  q I/V6 −0.05/−0.04 → −0.07/−0.08, R V1–V6 0.14/0.32/0.30/0.48/0.79/0.73 → 0.23/0.47/0.52/0.62/
  0.83/0.74; fascsearch score 4.06 → 2.2 (LAFB −49 → −44°, LPFB 100 → 93°, aVL R 2.4 → 2.9);
  activation score 15.3 → 12.5;
- LVH Sokolow 3.72 → 4.51, Cornell 2.53 → 2.77; RVH axis 165 → 149°, V1 R/S 0.98/0.12;
- blocks, arrhythmias, AVNRT/AVRT, WPW, P waves: same behaviour (sinus QRS 89 → 83 ms; VT QRS
  167 → 183 ms); stcheck within 0.04 mV; AHA agreement 91% (unchanged);
- ischaemia (full check, mid LAD at 22%): 7 → 9 misses. Gone: inferior Q of distal LAD, PDA ST in
  V1. New: mid LAD Q only in V1 (the live rule's V1–V3 came from the septal-reach compensation;
  r in V1–V3 now halved), distal LAD Q in aVF, mid LAD ST elevation in I. ischaudit: RCA sites show
  a III Q from 1 h; distal LCx adds inferior ST at 1 h and III/aVF Q at 30 days (inferolateral).
Remaining core problem: V2–V4 Q for mid and distal LAD. Apex-first activation still moves the
normal axis left on R0 (apexPurkMul 1.5–3: −43° … +15°), so it stays off.

Rear-only wall (`lvRearLayers`, inferior + inferolateral, rotational UVC < −0.8; option, off; Node
override LV_REAR). Thickness (cavity to epicardium, anterior/lateral/inferior mid): R0 12.4/13.3/13.3
mm; +0 & rear +2: 9.5/10.8/13.3; +1 & rear +1: 10.9/12.0/13.5. The rear wall barely moves the axis
(no Brody: −15° … +4°); the Brody term still sets it. Matching R0's axes with a thinner anterior wall
(+1 & rear +2, Brody 2: 26/−46/93°) gives 10 misses (R0 9); +0 & rear +3: 10; +0 & rear +2 with
Brody 4: 9 (LPFB 88°). Mid/distal LAD V2–V4 Q missing in all: anterior wall thickness does not decide
which early forces survive the infarct. Not adopted.

### rebuild-1 round 2: what keeps the V2–V4 r after mid- and distal-LAD infarcts (R0, diagnostics)

Mid LAD (22%, `SUPPLY=0.18,0.3,0.45 SEPT=1 tools/regiondecomp.js '{}' mLAD`): all LAD territory past
D1 dies (4748 cells, 21% of LV). The surviving S1 septal band (1740 cells), D1 free wall (1155) and
RV still push V1–V3 positive at 20–40 ms (S1 +0.09/0.13/0.14, upper D1 +0.03/0.09/0.16, RV
+0.10/0.15/−0.08 mV) against the inferior and LCx walls; V4 also gets +0.27 from the lateral (LCx)
wall. So the residual small r in V1–V2 comes from tissue that does survive a post-S1/D1 occlusion;
V3–V4 keep r from D1 and the lateral wall.

Distal LAD (`scratchpad dsize`): the checker's site (45%, just past D2) kills 11.8% of the LV (apex
77%, apical anterior 73%, apical septal 53%, mid anterior 28%), a realistic apical-anterior infarct;
ischaudit's 70% site kills only the apex tip (4.4%). Timing (`REG=dead`): the dying tissue adds to
V2–V4 only from 30 ms (apex 35–40 ms: V4 +0.43–0.51), after the r peak (V2–V3 at 20–25 ms), and its
anterior part pulls V2–V3 negative at 20–30 ms. Infarct V4 loses its late r (35 ms 0.44 → 0.05) but
not the initial r. Apex endocardium mean 30 ms (earliest 14) against Durrer's early apex: distal
LAD Q waves need the apex earlier, which (apexPurkMul) still costs the normal axis and LPFB.

Fascicle terminals to the apex (options, off): `fascApexZ` continues LAF and LPF toward the apex,
each giving off Purkinje branches in its own territory (the extension carries its fascicle's segment,
so a fascicular block blocks it); `fascApexFrom` lets it branch part-way along the fascicle;
`fascApexLafPhi`/`fascApexLpfPhi` aim it. LAFB/LPFB keep their axes (−45°/93°) in every variant,
but the apex is not earlier (apical endocardium median 30 → 27–31 ms; target 8–24): the fascicles
reach their terminals at +10 ms and the extension delivers to the apical network at ~20 ms, no
sooner than the network itself (apical Purkinje median 22 ms). Branching earlier (fascApexFrom
0–0.6) lowers the normal axis (6–16°) without an earlier apex.
`apexPurkSameTerr` (apical speed-up only within one fascicle's territory, option): apex median 13–25
ms, LPFB a little better than with bridging (m4/z0.5: 67° vs 51°), but the normal axis still falls
(−1° … −45°). So the conflict is not the territory bridge: whenever the apex fires early, this
model's normal axis turns left (lateral wall filled apex → base, refine-2 round 7).

Lateral wall against the literature (R0, `tools/lattime.js`; tools now default to the model's own
wall). Literature (abstracts/secondary sources; full texts not reachable from this environment):
Durrer 1970 — three LV endocardial sites at 0–5 ms, confluent by 15–20 ms, the posterobasal area
activated last; intraoperative mapping — terminal epicardial activation in the basal lateral wall
at 62–74 ms; ECGI in normal hearts — apex-to-base activation of the posterior LV, LV base last.
Model: anterolateral endocardium 20–31 ms (mid-height first), inferolateral endocardium 33–36 ms at
every height; latest epicardium at the mid inferolateral wall (67–68 ms) while the basal lateral
epicardium finishes at 36 (anterolateral) / 50 ms (inferolateral). So the model's base is early,
the opposite of the literature (the added wall layers taper off toward the base, leaving it thin).
An earlier basal lateral wall would move away from the literature, so that direction is dropped.
A late base adds upward terminal force, so the normal axis would need its inferior force from
elsewhere.

### rebuild-1 round 3: late base, apical thickening, limb-lead forward model (screens on R0)

Options (off; Node overrides): `LV_BASE_FULL` (the added layers reach the valve rings: basal lateral
epicardium 36/50 → 45/59 ms, late region 73 → 76 ms, as the literature has the base last) and
`lvApexLayers`/`LV_APEX` (apical cap; note the normal apex is the thinnest part of the LV).
Axes (CS_LITE, normal/LAFB/LPFB/LBBB), current sequence; apex-first (apexPurkMul 4, z 0.5, same
territory) in brackets:
- R0 26/−44/93/59 (−45/−55/67/11); base full 26/−45/93/56 (−38); apex +2 36/−39/92/60 (−37);
  both 34/−41/92/57 (−30).
- limb leads: torsoBlend 0 (Einthoven) 14/−26/69/29; 0.35: 18/−36/84/42; 1 (torso field only)
  38/−48/98/74; torsoIIGain 0.8/1: 36/−47/92/65, 44/−50/92/70; limbRotation 0/16: 6/−49/86/44,
  47/−36/98/70. Apex-first stays at −25° … −53° in every variant.
- Torso field only with no adjustments (torsoBlend 1, torsoIIGain 1, limbRotation 0): 32/−60/92/73.
Full check: torso field only 9 misses; with precordialGain 0.66 (restores chest R after the
calibration) 8 misses (mid/distal LAD V2–V4 Q, mid LAD aVL ST, distal LAD III ST), R V1–V6
0.31/0.62/0.68/0.82/1.08/0.97. Its limb voltages at app scale (calibrated gain ×0.76): normal II R
1.2, LAFB aVL R 3.1, LPFB III R 4.2 mV (R0: 2.9/3.2; textbook ~1.5), i.e. the fascicular-amplitude
limitation grows. torsoBlend 1 alone: 12 misses (proximal RCA/PDA lose the II Q), fascsearch 1.8.

Adopted on rebuild-1 (round 3): wall layers reach the base (`LV_BASE_TAPER` restores the taper),
limb leads from the torso field alone (`torsoBlend` 1, `torsoIIGain` 1, `limbRotation` 0),
`precordialGain` 0.66, `ecgGain` 0.0194 → 0.0143 (calibrated ratio). Full regression against R0:
normal axis 22 → 29°, T axis 39 → 60°, T III +0.26 → +0.49, T aVL +0.18 → −0.10, II R 1.13 → 1.14;
LAFB −44 → −62° (aVL R 2.9 → 3.1), LPFB 93 → 91° (III R 3.2 → 4.5); RVH axis 149 → 121°, R aVR
1.42 → 0.21; LVH Sokolow 4.60, Cornell 2.80; blocks, WPW, P waves, arrhythmias, AVNRT/AVRT
unchanged in behaviour (sinus QRS 84 ms); AHA 90%; checker 9 → 10 (proximal RCA loses the II Q,
distal LAD a III Q).

### rebuild-1 round 4: cavity window (Wilson) for transmural scars

A chest electrode over a transmural scar looks through it at the LV cavity, whose potential is
negative from the start of LV activation; that, not the late would-be activation of the dead
tissue, is what removes the initial r. New `cavityWindow` k: a virtual electrode at the LV cavity
centroid (point-source field, one more lead weight), and per chest electrode the share Ω_e of its
view of the LV epicardium (facing cells, cosθ/r², line of sight not crossing living ventricular
muscle on a 2 mm grid) that is necrotic; the chest lead becomes (1 − kΩ)·V + kΩ·g·(φ_cav − WCT).
Ω (k 1, 30 days): proximal LAD V3–V5 0.72/0.99/0.54; mid LAD 0.71/0.98/0.44; distal LAD 0.49/0.78/
0.15; proximal LCx V5/V6 0.45/0.89; distal LCx V6 0.44; PDA none; proximal RCA V1 0.52 (the dead RV
opens the view). The normal ECG is unchanged (no scar, no window); the activation sequence and axes
are untouched.
Full check (k 0.3/0.45/0.6/1): 6/5/5/5 misses (10 without). At 0.45: mid LAD Q V1–V5 (all core
leads), distal LAD Q V3–V5 (V2 missing) and III; remaining: mid LAD aVL ST, distal LAD III Q and ST,
proximal RCA no II Q. ischaudit: mid LAD Q V1–V5 from 12 h, ST/T course as before (ST elevation at
48 h slightly shorter); proximal LCx unchanged. Default k 0.45 (QS depth ~ −2 mV in V3–V4).

### rebuild-1 round 5: contiguous-lead checker; fascicular block voltages

tools/fullcheck.js now counts a finding in a lead that should not have it only when a contiguous
lead shows it too (II/III/aVF, I/aVL/V5/V6, neighbouring chest leads; clinical two-contiguous-lead
rule; CONTIG=0 restores the per-lead count). Core leads still count one by one. Rebuild: 5 → 2
misses (distal LAD no Q in V2, proximal RCA no Q in II); the lone aVL ST (mid LAD) and lone III
Q/ST (distal LAD, III ST +0.12 mV, II/aVF +0.09/+0.11) no longer count.

Fascicular-block limb voltages (fascsearch at calibrated app scale; textbook ~1–1.5 mV): LAFB aVL R
3.1, LPFB III R 4.5 (R0 2.9/3.2, live 2.4/3.2). New `setBlock(site, 'delay', {mul})` (fascicle
slowed instead of cut; `fascDelayMul` 2; tools: FASC_DELAY). Amplitude follows the axis shift:
delay ×2 LAFB −45°/aVL 2.1, LPFB 83°/III 2.6; ×3 −55°/3.0, 89°/3.9; complete −62°/3.1, 91°/4.5.
Levers screened (purkCrossSlow 1.5–6.8, torsoUniform 0–1, torsoIIGain 0.8–1, brody 2–3): none
keeps normal 30–75°, LAFB ≤ −45° and LPFB > 90° together with lower voltages; the best lower
the voltages by ~20–30% (e.g. cross 1.5, uniform 1, Brody 3: 24/−52/90°, aVL 2.1, III 3.7).
In this model a fascicular block reaches its axis only with a frontal QRS vector ~2.5× the normal
one (real LAFB: ~1–1.3×); not adopted, kept as a known limitation.

Over-cancellation investigation (block/normal voltage ratio at equal gain, fascsearch; textbook
LAFB aVL R / normal II R ~1–1.3). Rebuild 2.6 (LPFB III/II 3.7). The block amplitudes stay ~3–4
across settings; the ratio is high because the normal net forces are small: brody 0 → normal II
0.7 (ratio 4.0), sigmaRatio 5/3/1 → 2.2/3.2/5.7 (ratio 1.6/1.1/0.75). The fibre-direction source term
(sigmaRatio 10, κ = 9; the measured effective ratio is ~3) both drives the cancellation and makes
the fascicular axis shifts: at sigmaRatio 3 LAFB no longer deviates (+21°).
At sigmaRatio 3–4 without the Brody term the normal axis is 54–62° and LAFB −40 … −58° with aVL/II
1.1–1.7, but LPFB stays at 79–87° (LPF territory 0.25/0.4 apical cap, phi −1.54/−1.2 … 0.56/0.9,
purkCrossSlow 10–20). purkCrossSlow ≥ 25 gives sustained Purkinje re-entry after the first beat
(runs from 578 ms to the end), so the apparent LPFB > 100° results at 40 were invalid; screens now
check for it. Full check sigmaRatio 4, brody 0, purkCrossSlow 15: 1 miss (distal LAD V2 Q;
proximal RCA regains the II Q), normal 54°, LAFB −42°, LPFB 84°, RVH 104°, R V1–V6
0.21/0.47/0.61/0.60/0.89/0.86 (gain ×0.70 of the adopted calibration). Not adopted: LPFB loses its
right axis deviation.

LPFB at the measured fibre ratio (sigmaRatio 4, brody 0, purkCrossSlow 15). Anatomical LPF variants
(terminal at the posteromedial papillary level, phi −1.9…−1.3, zuvc 0.29–0.5; territory to phi −2.0/
−2.4; left septal fascicle with or without a mid-septal territory) all give 84–87°. Regional QRS
areas (`AREA=1 BLOCK=LPF REG=time tools/regiondecomp.js`): the inferior wall's late forces turn
down-right (I −18.6, aVF +41 mV·ms) and the septum loses its left-to-right force (I +16.2, as in
LPFB's rS in I / qR in III), but the anterior and lateral walls keep I +45, so lead I stays positive.
A more vertical heart moves the normal axis three times faster than LPFB (heartRotation 14 → 26:
normal 54 → 80°, LPFB 85 → 92°). Read as a cardiologist would: LPFB I R/S 1.0/0.7 (no rS) and
LAFB QRS 124 ms with II R/S 1.6/2.0 (QRS ≥ 120 ms excludes LAFB) — neither block is recognisable,
whereas the current rebuild gives LAFB QRS 112 ms, II rS 0.8/2.7, and LPFB I 0.6/0.7, III qR 4.5.
Not adopted. The axis numbers alone hid this; a criteria-based reader is needed for scoring.

### rebuild-1 round 6: blind criteria-based reader (tools/reader.js)

Scoring by "would a cardiologist's reading match the pathology?". The reader sees only the 12
leads: baseline from the flattest TP stretch; QRS onset/end from the spatial velocity (QRS within
~5 ms of the simulator's activation span); P wave around the largest atrial peak (PR reads ~15 ms
shorter than atrial activation, as on paper); T end; per-lead q (duration/depth), R, S, R′, QS,
R-peak time, J-point ST and T. Criteria: ACC/AHA/HRS 2009 (LAFB, LPFB, LBBB, RBBB, IVCD), Sokolow-
Lyon/Cornell LVH (not in BBB; with RVH only Sokolow), RVH, PR > 200, QTc > 460 (narrow QRS only),
Fourth Universal Definition STEMI and pathological Q (two contiguous leads; III, aVR, V1 not used
for Q). Scenarios: normal, 1st-degree AVB, LAFB, LPFB, LBBB, RBBB, LVH, RVH, seven occlusions at 1 h
(STEMI territory) and 30 days (Q territory), with required/allowed territories and associated
findings allowed where they follow from the occlusion (LAFB/RBBB with proximal/mid LAD, 1st-degree
AVB with RCA/PDA, T inversion, long QT). `node tools/reader.js [engine.js] ['{params}'] [scen,...]`.
Results (tools/data/reader_*.json): live 14/22 read correctly, 4 partial, 4 wrong; rebuild 14/22,
6 partial, 2 wrong; physiological fibre ratio (sigmaRatio 4, brody 0, purkCrossSlow 15) 12/22, 7, 3.
- all: normal, RBBB, LVH, pLAD, pLCx 1 h, PDA 1 h read right; dLCx (1 h and 30 d) reads normal in all
  three (distal LCx occlusion is often ECG-silent clinically); mid LAD 1 h adds lateral ST
  elevation (I/aVL) in all three; LAFB reads LAFB + a pseudo-infarct (broad q 34–45 ms in I/aVL,
  q in V2–V3/V5–V6) in all three.
- live only: LBBB fails (reads IVCD + septal/anterior Q), RVH with an inferior Q, distal LAD 30 d
  without Q.
- rebuild: LBBB right; new partials: lateral Q added to mid/distal LAD at 30 d, RVH reading after
  proximal LCx (loss of lateral forces with tall V1 R, the posterior-MI mimic), LVH after proximal
  RCA, LAFB reading after distal LCx.
- physiological: LPFB fails (reads an inferior old MI), LAFB widens to IVCD.

LAFB pseudo-infarct (rebuild). The reader's "old MI" in LAFB is q 34 ms / −0.23 mV in I and 45 ms /
−0.53 mV in aVL (textbook LAFB: small, narrow q), q 25–32 ms in V5–V6, and QS-like V2–V3 (r 0.06–0.09
mV). Regional forces in the first 35 ms (`BLOCKT=LAF LIMB=1 REG=time tools/regiondecomp.js`): the
inferior wall's early forces (aVL −0.3 … −0.47 mV) are no longer cancelled, because the LAF
territory's endocardium activates 30–40 ms late (anterior free wall 54–61 ms vs 15–28, anterolateral
50–64 vs 21–28; its Purkinje nodes median 33 ms). Interconnection (purkCrossSlow 6.8 → 1.5), Purkinje
speed (1.82 → 2.5–3 m/s) and LBB-trunk septal branches (lbbSeptalFrac with a septal territory: the
normal QRS widens to ~145 ms, the territory is cut off) do not narrow the q without losing the
deviation: q width and LAFB axis both follow the territory delay (cross 1.5 + Purkinje 3 m/s: delay
18 ms, axis −23°, q aVL 33 ms). Real LAFB reaches −60° with a ~20 ms delay and q ≤ 20 ms; this model
needs ~35 ms for the same deviation — the over-cancellation of round 5 again. Not fixed.

Mid-LAD "lateral" ST was V5 (+0.23 mV next to V4 +0.66), not I/aVL (aVL +0.17, I +0.05: no two
contiguous). The reader now splits high lateral (I, aVL) from low lateral (V5, V6): V5–V6 are
allowed with LAD sites ("anterolateral"), I/aVL only with proximal LAD; the circumflex needs either.
Re-score: live 15/22 (3 partial, 4 wrong), rebuild 17/22 (3, 2), physiological fibre ratio 15/22 (4, 3).
Rebuild remaining: LAFB pseudo-infarct; RVH reading after proximal LCx; LVH after proximal RCA;
distal LCx reads normal (1 h) / LAFB (30 d).

### rebuild-1 round 7: measured fibre ratio, reader-scored structural search (tools/fibresearch.js)

96 variants at sigmaRatio 3–4, brody 0, sampled over physiological/anatomical ranges (purkCrossSlow
6.8–15, cvPurkinje 1.82–2.8, lafPhi 2.1–2.75, lafZ 0.54–0.75, lpfPhi −2.23…−1.6, lpfZ 0.29–0.4,
lpfTerrLo −1.54…−2.2, heartRotation 14–22), each checked for re-entry (none), calibrated and read
by tools/reader.js on normal, LAFB, LPFB, LBBB, RBBB (tools/data/fibresearch_stage1.json). Best 3/5
(46 variants): normal, LBBB, RBBB read right; LAFB and LPFB fail in every variant — LPFB reads
normal at 85–88°, LAFB reaches −4 … −32° with a narrow QRS and reads as an old high-lateral/
anterior MI. Limb-lead model at sigmaRatio 4 (torsoBlend 0/0.5, torsoUniform 1, torsoIIGain 1.3,
limbRotation ±10): LPFB 47–90° (90 only with the normal axis at 73°); heart yaw −2…18 and pitch
−20…0: LPFB 82–86°. At the measured fibre ratio LPFB has a ~85° ceiling in this heart that no
conduction-system structure, orientation or limb-lead setting tested moves; sigmaRatio 10 stays.

### rebuild-1 round 8: conductivities, a full torso conductor for every lead, and the reader

Conductivities (literature check). Clerc 1976 (calf trabeculae; cable analysis: intra/extra
resistance ratios 3.6 along and 12.6 across fibres), as usually tabulated: intracellular ~0.17/0.02 S/m
(ratio ~9), extracellular ~0.63/0.24 S/m (~2.6); bulk ~0.80/0.26 S/m (~3). The "measured effective
~3" quoted in earlier rounds is the bulk tissue ratio; the impressed source uses the intracellular
tensor, so sigmaRatio 10 is physiological for the sources. What the model lacked is the medium: an
anisotropic heart inside a torso instead of an isotropic infinite medium (chest) and a fitted
limb-lead field.

Full torso conductor. tools/export_heart_torso.js exports fibre directions; tools/torso_v2.py
ANISO=1 gives the myocardium a bulk tensor (n·σ·n per face, Clerc bulk 0.80/0.26 S/m), with lungs
0.05, blood 0.65, torso 0.22 S/m, 3 mm grid (1.5 min per solve set). Computed Burger triangle: I −15…
−18°, II 71–74°, III 104–106°, |II|/|I| 1.6. Engine `fullTorso` (with `chestTorso`, off): every lead
from the solved electrode potentials (I = LA − RA, II = LL − RA; chest V − WCT), no heart-vector blend,
limb rotation, lead II gain or chest gain; one calibrated gain. Electrode–ventricle distances: V1 42,
V2 26, V3 19, V4 20 (LV), V5 39, V6 77 mm.
Reader, activation unchanged (tools/data/reader_fulltorso_*.json): isotropic heart 13/22 (1 partial,
8 wrong); anisotropic 14/22 (1, 7); anisotropic + Brody 2: 11/22 (2, 9); rebuild 17/22 (3, 2). In the
torso: LAFB (pseudo-infarct), LPFB (reads normal, 84°), LBBB (reads IVCD + LVH), and the 30-day Q
of mid/distal LAD fail; V5 R ~2.5 mV. (The cavity window has no cavity electrode in the torso path:
pairCoef returns before it, so it only attenuates; a solved cavity lead field would be needed.)
So the physical conductor alone does not fix the fascicular blocks with today's activation, and
it loses the anterior Q that the window provided.

Activation re-validated in the torso conductor (tools/fibresearch.js with BASE/SPACE/TV2; results
tools/data/fibresearch_torso.json). Fixed: fullTorso + chestTorso, anisotropic myocardium,
sigmaRatio 10 (intracellular), brody 0, cavityWindow 0; heart pose fixed (the field belongs to it).
64 variants over purkCrossSlow 3–10, cvPurkinje 1.82–2.8, LAF/LPF terminals and LPF territory,
apexPurkMul 1–2, rbbSeptalFrac 0.3–0.5; no re-entry. Best 3/5 (3 variants): normal, LAFB and RBBB
read right — LAFB now without the pseudo-infarct (e.g. purkCrossSlow 6.8, lafPhi 2.4, lafZ 0.65,
lpfPhi −1.9, lpfZ 0.29, lpfTerrLo −2.2, apexPurkMul 2, rbbSeptalFrac 0.3: LAFB −50°, QRS 99 ms) —
but LPFB reads normal/LVH at 64–86° in every variant and LBBB reads IVCD (QRS 147 ms, V5/V6 R-peak
time 42–44 ms instead of > 60: the torso near field gives V5/V6 an early peak). Normal axes −13 …
+30°; LVH read in most blocks (V5 R ~2.5 mV). The ~85° LPFB ceiling is the same in the hybrid and
in the torso conductor, so it comes from the heart (geometry/activation of the posterior territory),
not the forward model.

### rebuild-1 round 9: Durrer-root conduction system (literature roots, near-continuous endocardial layer)

What our activation was validated against: Durrer 1970 summary times (three early LV sites at 0–5
ms, confluence by 15–20 ms, posterobasal last) and LBBB/RBBB mapping. The Purkinje network itself
(territory boundaries in UVC, 6.8× slowed cross-links, fascicles ending at the papillary muscles,
LAF phi 2.75, LPF −2.23) is not from literature. Root-node models (Cardone-Noott et al. 2016,
Europace) place a few roots at Durrer's early sites (anterior paraseptal high, central septal,
posterior paraseptal at one third from the apex) on one fast endocardial layer; fascicular block
removes roots. (Full text not reachable from this environment: pmc.ncbi.nlm.nih.gov blocked.)
Search over Durrer-type roots (tools/data/fibresearch_durrer_*.json: lafPhi 1.2–1.8, lafZ 0.7–0.8,
lpfPhi −0.5…−1.2, lpfZ 0.33–0.4, septal fascicle on/off, purkCrossSlow 1–2.5, fascConnectFrac 0.3–
0.59), 48 each in the hybrid and torso forward models, no re-entry. Hybrid: LPFB 77–90° (none > 90);
torso: 63–85°. Best hybrid variant (purkCrossSlow 1.5, cvPurkinje 1.82, lafPhi 1.8, lafZ 0.7, lpfPhi
−1.2, lpfZ 0.4, septalFascicle, fascConnectFrac 0.3): reader 17/22 (= rebuild; LPFB fails at 90°,
I r/S 0.4/0.4; LAFB −63° with the pseudo-infarct; dLCx 30 d now right), full checker 1 miss (rebuild
2), activation score 8.0 (rebuild 12.5; early anterior/septal/posterior sites 4.1/8.2/4.1 ms, LV
endocardium 75% at 30 ms, apex median 27 ms, total 80 ms), R V1–V6 0.26/0.50/0.51/0.57/1.20/0.96.

Cardone-Noott et al. 2016 (Europace 18 Suppl 4: iv4–iv15, PMC5225966), checked in full: root points
"four LV earliest activation sites (LV mid septum, LV basal anterior paraseptal, and two LV
mid-posterior) and three in the RV (RV mid septum, two RV free wall)", from Durrer's "basal anterior
paraseptal, the mid-septum and the posterior apex regions"; each endocardial node activates at a time
proportional to its distance to the nearest root (Dijkstra), the speed tuned to Durrer's endocardial
times. LAFB by knocking out the anterior root: QRS < 120 ms, late axis −50°, qR aVL, R-peak time aVL
42 ms. LPFB by knocking out the posterior roots: "right-deviated late QRS axis to 100°; Rs or RS
patterns in leads I and aVL; qR patterns in leads III and aVF". So the published model's LPFB also has
lead I equiphasic/R-dominant and meets LPFB by the late axis; our Durrer-root variant (LPFB 90°, I r/S
0.4/0.4) sits at the same place. LBBB = both LV branches knocked out.

Frontal tilt with the Durrer-root variant (reader, tools/data/reader_durrer_tilt*.json): heartRotation
14 (now): LPFB 90° fails, LBBB passes (17/22); 15, 16, 17: LPFB 91° passes, normal 54/57/59°, but LBBB
(axis 76–79°) reads IVCD — lead I upright for only 53% of the QRS and aVL mostly negative — (17/22
each); 20/23: 16/22, 14/22. LPFB and LBBB trade places within one degree: both depend on the same
balance of lead I, so with this heart one of the two is borderline.

## rebuild-1 round 10: why LBBB swings right

- Across every model so far, LBBB axis minus normal axis is positive (rebuild +26°, full torso +35°, live +59°); textbook LBBB keeps or shifts the axis left. The forward model is therefore not the cause.
- `BLOCK=LBB ZSPLIT=1 node tools/actgeom.js '{}'`: under LBBB every LV region propagates posteriorly and slightly downward; none propagates superiorly. The LV is entered at the anterior RV–LV junction (LV endo 25 ms, about 8 ms after the RV); the inferior septum activates at about 60 ms. The wave sweeps one way, anterior → lateral → inferior, and ends inferolaterally (110 ms). Mapping studies (Vassallo 1984, Auricchio 2004, ECGI) describe septal entry about 35–48 ms after QRS onset, spread both ways around the LV, and the lateral base last.
- LV Purkinje distal to the block is entered retrogradely only late (59–90 ms). pmjRetro 3–8 shortens the QRS (136–141 ms) but moves the axis only 3–4°.
- New option `mbPhi` (moderator-band insertion angle; default off keeps the old placement). Moving the band to 20–30° gives septal LV entry, but the **normal** axis also swings: mbPhi 75 → 34°, 65 → 7°, 55 → −41°, 45 → −55° (default rule 50°). rbbSeptalDelay 10 moves normal to 4° and LBBB to 46°. Placing the RV's early breakthrough a few millimetres differently swings the normal frontal axis by tens of degrees, so the normal limb-lead axis is set by small RV forces rather than by the LV. This is the over-cancellation problem again: the LV's net frontal force is too small.
- RBBB reads −74° in the rebuild (the reader passes RBBB on morphology); textbook RBBB keeps a normal axis, so this would read as bifascicular block.

## rebuild-1 round 11: left-ventricle vs RV frontal forces, and the limb-lead field

- `REG=rv AREA=1 node tools/regiondecomp.js` (new mode: RV split by height and side). In the normal beat the left ventricle's net frontal QRS area is I +30 / aVF +17.5 mV·ms. Single RV sub-regions contribute up to aVF −18; moving the moderator band to 45° takes the RV from −10/−2 to −1/−21 and the left ventricle from aVF 17.5 to 4.2.
- RV Purkinje spreads at about 1.8 m/s straight-line (`cvPurkinje` 1.82). cvPurkinje 2.5 / 3.2 reduces the band sensitivity only partly (normal 61° → −27°, 63° → −9° with mbPhi 45) and fails LAFB/RBBB at 3.2.
- RBBB: the late RV wave travels rightward and anterior (direction −0.42, +0.09, +0.45) but gives aVF −36 against I −20 mV·ms: the limb leads overweight vertical forces.
- Heart-mean limb lead vectors (lead I = 1). Cylinder torso field used by the app (`torso_leadfield.py`: RA/LA on the top face of the cylinder, LL on the bottom): I (0.87, 0.49, −0.07), aVF length 2.75, so lead I is tilted 29° upward and aVF is 3.2× its Einthoven length. The full torso conductor (`torso_v2.py`, shoulder/axilla side patches): I (0.94, 0.35, −0.03), |aVF|/|I| 1.6.
- Same activation, Einthoven limb leads (`torsoBlend` 0): normal 14°, LBBB 32°, LPFB 59°, LAFB −42°, RBBB −48°; mbPhi 45 moves the normal axis 35° (against about 90° with the cylinder field). The cylinder field roughly triples the axis sensitivity, and the heart tilt was fitted around it. The activation still puts LBBB about 18° right of normal.

## rebuild-1 round 12: limb leads from the solved torso (option, not adopted)

- New option `limbTorso2` (default off): limb leads I and II from the solved torso's LA/LL reciprocity fields (`torso_v2.py`, anisotropic myocardium, shoulder/axilla and hip patches); chest leads, cavity window and the rest unchanged. Normalised like the cylinder field (mean |lead I| over the heart). Supply the field with `TV2=<file>` (`tools/reader.js`) or `setDefaultTorso2`; the bundled `src/torso_v2.json` is an older 4 mm solve.
- The solved field holds only for the heart position it was solved at: a tilt scan with the 14° field gave nonsense (more vertical → axis further left). Each tilt was therefore re-exported and re-solved (`export_heart_torso.js` + `ANISO=1 torso_v2.py`, about 1.5 min each).
- Burger triangle of the solved torso (lead I = 1): I at −15°, II 1.5–1.7 at 71°, III 1.8–1.9 at 104°.
- Reader (normal / LAFB / LPFB / LBBB / RBBB axes):

  | tilt | normal | LAFB | LPFB | LBBB | RBBB |
  |---|---|---|---|---|---|
  | 8 | 30 | −39 (fail) | 75 (fail) | 63 | −53 |
  | 14 | 41 | −31 (fail) | 80 (fail) | 65 | −40 |
  | 20 | 46 | −21 (fail) | 84 (fail) | 69 | −29 |
  | 26 | 52 | −13 (fail) | 87 (fail) | 73 (IVCD) | −24 |
  | cylinder field, 14 | 50 | −65 | 91 | 76 | −74 |

- With the more anatomical limb field, the LAFB-to-LPFB axis span is about 110° at every tilt (textbook about 160–170°); with the cylinder field it is 156°. The cylinder field's 3× vertical gain was what carried LAFB and LPFB past −45° and +90°. LBBB stays 21–33° right of normal, and the band sensitivity remains (mbPhi 45 moves the normal axis 41° → −19°). Not adopted: the activation, not the limb field, is the remaining cause. The fascicular blocks' late forces are too weak relative to the normal beat, and RBBB's terminal RV forces point upward.

## rebuild-1 round 13: why LAFB/LPFB axes fall short with the realistic limb field

- Activation delays under block (`BLOCK=LAF|LPF ZSPLIT=1 node tools/actgeom.js`): LAFB delays the anterior/lateral base by about 28 ms and the mid lateral wall by 17 ms; LPFB delays the inferior wall by 28 ms and the apex by 18 ms. Both are in the literature range; the delay is not the problem.
- Block − normal frontal area by region (`TV2=... REG=time AREA=1 BLOCK=LAF node tools/regiondecomp.js '{"limbTorso2":true}'`; regiondecomp now honours TV2): in LAFB the lateral wall adds aVF −48 (upward, as it should) but the anterior wall adds aVF +31, so the area axis only reaches −29°. In LAFB the anterior wall is reached from the septum and swept circumferentially (direction left, posterior, slightly down). With the cylinder field the lateral term was −84, which hid the anterior one.
- Apical anastomoses (`purkCrossApexZ` 0.35 / 0.45 / 0.55) and a narrower LPF territory (`lpfTerrHi` 0.2) with the realistic limb field: LAFB −36° at best, LPFB 74–81°. Normal 27–41°, LBBB 65°, RBBB −40° to −50°. No pass.
- LV long axis in the torso frame: 52° below horizontal in the frontal plane, 39° anterior (CT literature about 40–50° and 30–45°), so the heart's placement is not grossly off.
- The 1.5× fascicular limb voltages and the textbook fascicular axes come from the same cause, the cylinder field's 3× vertical gain. Under a realistic limb field the activation gives LAFB about −35° and LPFB about 80°.

## rebuild-1 round 14: literature on calibrated ECG models, and the joint refit

Read in full (arXiv): Camps et al. 2020 (2010.15214), Camps et al. 2023 (2306.13740, digital twins from 12-lead ECG + MRI with realistic Purkinje networks), Zappon et al. 2024 (2407.17146, ECG variability), Grandits, Gillette et al. 2024 (2411.00165, identifiability of the conduction system).

- The field fixes the structure (anatomy, torso, Purkinje network, root regions) and the ranges from data, then fits a few parameters jointly to the ECG: root nodes / Purkinje–muscle junctions and conduction speeds. Generic literature values are not expected to reproduce an ECG on their own.
- Purkinje speed: 2–4 m/s (Durrer); the best QRS fits came at 4 m/s or with the roots firing at once. Ours is 1.82.
- Myocardium: fibre 0.50–0.65, cross-fibre 0.29–0.48, transmural 0.25–0.60 m/s (anisotropy ratio about 1.35–1.7); fast endocardial layer 0.7–1.5 (sparse) to 1.0–1.9 m/s (dense). Ours is 0.62 / 0.26 (ratio 2.4), with the cross-fibre speed at or below the bottom of the published range.
- Grandits et al.: different activation maps can give identical ECGs, so a prior on Purkinje–muscle junctions is needed (our activation-map score plays that role).
- Zappon et al.: diagnostic ECG features are fairly robust to realistic heart position/orientation and conductivity uncertainty in a calibrated model. Our model's sensitivity is therefore a model defect, not the norm.
- `tools/physfit.js`: joint random search with the solved-torso limb leads (field re-solved per tilt: `TV2DIR/tv<tilt>.json`), score = reader passes + ½ partials − axis shortfall/30°. Stage 1 (old speed ranges, 16 candidates) stalled at LAFB about −30°, LPFB about 75°; stage 2 uses the published speed ranges.

### Joint refit results (round 14, continued)

- Stage 2 (96 candidates, published speed ranges; `tools/data/physfit_stage2.json`): with cross-fibre 0.45 m/s, LAFB reaches −46° to −61° and LPFB 78–96° under the realistic limb leads, but the QRS shortens (normal 62–70, LBBB 118–122, RBBB 108–116 ms) and the blocks fail the 120 ms rule. With cross-fibre 0.29, QRS is realistic but LAFB is only −30° to −45°.
- New option `cvVentSheet` (default 0 = off): a separate transmural (sheet) speed, with `cvVentTrans` then the sheet-normal speed. Split test (`physfit_sheet.json`): the **transmural** speed sets the fascicular axes (sheet 0.45: LAFB −49° to −56°, LPFB 85–96°; sheet 0.25: LAFB −1° to −13°); the sheet-normal speed matters little. A slow transmural wave adds large through-wall forces that dilute the blocks' directional sweep.
- With sheet 0.45, sheet-normal 0.29, fibre 0.65 and Purkinje 1.5 m/s at tilt 20 (`physfit_purk.json`; shorter basal Purkinje coverage swung the normal axis to −70° and was dropped): normal 31° / 78 ms, LAFB −57°, LPFB 101°, but LBBB 79° (reads IVCD: aVL negative) and RBBB −69°.
- Full 22-scenario reader on that candidate: **12 pass, 6 partial, 4 wrong** (current defaults 17/3/2). New failures: RVH (axis −155°), pRCA 30 d (no inferior Q), LBBB. Not adopted. The LBBB axis (one-way left-ventricle sweep) and the RBBB superior axis remain the open activation problems under the realistic limb field.

## rebuild-1 round 15: jointly refitted model adopted

- Reader changes (how a cardiologist reads): LBBB = QRS ≥ 120, QS/rS in V1, dominant q-free R in V6 or I with a late R peak (aVL/V5 may be transitional; axis not used). New finding "poor R progression" (narrow QRS, R in V3 ≤ 0.3 mV), counted against normal, 1st-degree AVB, LPFB and non-LAD infarcts.
- Refit round 2 (`physfit_round2.json`, 48 candidates scored on all 22 scenarios with the solved-torso limb leads) gave 18/2/2 with the old reader; adopted as defaults: `limbTorso2` true (limb leads from `src/torso_limb.json`, the LA/LL fields of the 3 mm anisotropic solve at heartRotation 14), `cvVentLong` 0.6, `cvVentSheet` 0.4 (transmural), `cvVentTrans` 0.26 (sheet-normal), `cvPurkinje` 1.8, `purkCrossSlow` 3, `septalFascicle` true, `fascConnectFrac` 0.45, LAF 1.8/0.7, LPF −1.8/0.3, `ecgGain` 0.01348, `atrialLimbGain` 1.85 (P in II back to 0.23 mV; RAE 0.36). The page ships the 0.9 MB limb field instead of the 2.9 MB cylinder field (index.html 5.5 → 3.6 MB); `src/torso_leadfield.json` stays for Node experiments, `src/torso_v2.json` (old 4 mm solve) removed.
- Reader, both models scored with the new reader (`reader_physfit.json`): **old defaults 17 / 3 / 2, new 17 / 3 / 2**. The new model fixes dLCx 30 d (lateral Q instead of reading as LAFB) and pLCx 30 d (no false RVH); it loses LPFB (axis 89°, one degree short); pLCx 1 h gains poor R progression.
- Activation-map score 11.6 (old 13.2, lower is better); normal total activation 77 ms.
- Validation suite before → after: normal QRS 87 → 80 ms, axis 29° → −6° (normal, but lead III now negative); LAFB −59° → −47°/−51°, aVL R 3.1 → 2.3 mV; LPFB 91° → 87–89°, III R 4.5 → 3.4 mV (the fascicular limb voltages move towards textbook); LVH Cornell 2.8 → 6.0 with deeper lateral T inversion; hyper.js RVH preset axis 121° → 88° (the reader's RVH scenario still reads RVH at 154°); fullcheck: pRCA now has Q in II (old limitation fixed); dLAD old infarct adds inferior Q (wrap-around LAD pattern); arrhythmia, AVNRT, AVRT, WPW and ST baseline unchanged.
- Browser check (1440×900, 1280×720, 844×390): loads without errors, reads "Normal sinus rhythm, axis −2°".

## rebuild-1 round 16: LPFB fix attempt (not adopted)

- Grid tilt 14/17/20 × LPF φ −1.6/−1.8/−2.0 × z 0.25/0.3, each tilt with its own solved field (`tools/data/physfit_tilt_lpf.json`, 22 scenarios): at tilt 17 and 20, LPFB passes (91°, 93°) and the score is 18 / 2 / 2, but **RVH fails** at every such candidate. Its axis wraps past 180° (−157° to −178° at tilt 17, −106° to −122° at tilt 20) and the reader calls LVH. At tilt 14, LPFB stays at 89°.
- RVH preset at tilt 17 with rvSourceGain 1.0 / 1.2 / 1.4 / 1.6: axis −17° / −23° / −51° / −135°. The RV's added force points **up and right**, not down and right as in textbook RVH (+110° to +150°); the 154° at tilt 14 is reached from the superior side. Same defect as the RBBB axis (−57° to −74°): the RV's late forces are superior. Not pushed to milestone-1: fixing LPFB this way trades it for RVH.

## rebuild-1 round 17: tilt 17, reader axis fix, release to milestone-1

- RV forces: by sub-region (`REG=rv AREA=1 node tools/regiondecomp.js`) the RVH preset's added force comes from the upper RV (outflow/base, facing up) and the posterior RV (facing right and down); the anterior mid RV faces forward and slightly left. The RV centroid sits right, above and in front of the LV centroid (frontal −147°), which is where the RVH axis goes. Thickening only the RV body (`rvThickZmax` 0.55–0.7, option, off) gives no RVH at all (axis 28–52°).
- Reader fix: axes beyond −90° are **extreme ("northwest")**, not left axis deviation; RVH accepts right or extreme axis with a dominant/tall R in V1 (extreme axis occurs in severe RVH). The RVH ECG at tilt 17 (axis −163°, R/S in V1 0.80/0.20, V1–V2 T inversion) is read as RVH.
- Defaults: `heartRotation` 17 with `src/torso_limb.json` re-solved for that tilt; P wave unchanged (II 0.23, RAE 0.36 mV).
- Reader, all with the fixed reader: **tilt 17: 18 pass / 3 partial / 1 wrong**; tilt 14: 16 / 4 / 2; old (live) model: 17 / 3 / 2 (`tools/data/reader_tilt17.json`). Remaining: LAFB pseudo-infarct (partial), pLCx 1 h poor R progression (partial), pLCx 30 d extra RVH read (partial; extreme axis), dLCx 1 h STEMI not visible.
- Validation (tilt 17 vs tilt 14 defaults): normal QRS 80 ms, axis −12° (evalecg) / 9–15° (reader); LAFB −46°/−48°, aVL R 2.2 mV; LPFB 89°/91°, III R 3.4 mV; arrhythmia, AVNRT, AVRT, WPW, ST baseline and the ischaemia lead groups unchanged.

## rvh-1 round 1: RVH out of the extreme axis

- Diagnosis (`tools/data/reader_rvh1.json`, RVH-only runs): with the old preset (uniform RV thickening of 5 layers up to the outflow tract), the RVH axis came from the outflow tract (facing up) and swung to −110° to −164°. Stopping the thickening below the outflow (`rvThickZmax` 0.8) removed RVH altogether (axis 0–20°): the RV body's walls face opposite ways (anterior paraseptal: forward and left; inferior/posterior free wall: right and down) and cancel when thickened uniformly.
- Physiology used: pressure-overload RVH is free-wall hypertrophy, with the septal insertions at the interventricular grooves not part of the free wall, and hypertrophied RV muscle conducts more slowly (RV activation delay in RVH). New options: `rvThickPhiC` / `rvThickPhiW` (Anatomy: Gaussian weighting of the thickening around the RV in rotational UVC) and `rvCvMul` (RV muscle conduction speed factor). Both are off by default; the normal heart is unchanged (evalecg identical).
- Free-wall weighting alone (centre 0.2–0.4 rad, width 0.6–0.8, 6–8 layers) gives axis +124° to +138° with R > S in V1; with `rvCvMul` 0.7–0.8 the R in V1 rises to 0.7–1.2 mV.
- RVH preset now: 6 layers centred at 0.4 rad (width 0.8), `rvCvMul` 0.8, `rvStrain` 0.7, `rvSourceGain` 1.8. Read: RVH, axis +142°, QRS 84 ms, V1 R/S 0.95/0.09, R in aVR 1.2 mV, T inversion V1–V2. App: "right axis deviation" with the RVH finding.
- Reader: 18 / 3 / 1 (unchanged; RVH passes with a textbook axis instead of an extreme one). `tools/hyper.js` accepts `an` (extra anatomy options); the CLAUDE.md command now runs the LVH and RVH presets.

## Round 27: subendocardial ischemia switched off

- Clicking the cut face or the inner wall no longer starts subendocardial ischemia (`SUBENDO_ON = false` in `src/app.js`); share links with `se=` load without it. The engine's `addSubendocardial` and the related interpretation and Learn text stay in place for when it returns.
- Reason: the local patch produced territory-specific reciprocal ST elevation that real subendocardial ischemia does not show (ST change from normal at 1 h, 55 mm patch: true lateral patch III +0.30, aVR +0.33 mV; inferior patch aVL +0.45 mV; posterolateral patch aVR +0.40 mV). Clinically, subendocardial ST depression does not localise (widest in V4–V6 and I/II) and only aVR (± V1) rises, by about 1–2 mm for a single region; ≥ 1 mm aVR elevation with widespread depression suggests left main or three-vessel disease. Planned rework: a circumferential band of the inner LV layer, strongest at the clicked region, checked against those criteria.
- Text: the Ischemia tab note (desktop and phone) and Help → Control tabs no longer mention subendocardial patches.

## Round 28: WPW left lateral only

- The Conditions list offers one accessory pathway, left lateral; the posteroseptal option is removed to keep things simple for now. The engine's `setAccessoryPathway` keeps its other sites; share links or recently-used entries naming another site load without a pathway.

### mobile-1 round 7: installable app (PWA)

- `manifest.webmanifest` (name, standalone display, theme colours, icons) and `sw.js` sit beside
  `index.html` at the site root, with icons in `icons/` (192, 512, maskable 512, Apple touch 180,
  drawn from the favicon's heart and trace). The app adds the manifest link and registers the
  service worker only when served over http(s), so `file://` loading is unchanged.
- Service worker: same-origin requests network-first with the cache as the offline fallback (so
  a new deploy shows at once); Google Fonts cache-first. Bump `CACHE` in `sw.js` only to drop
  old caches; updates do not need it.
- Phone ⋯ menu: **Install app** (download icon). Android/Chrome: the browser's own install
  prompt. iOS Safari (no prompt API) and other cases: a short how-to. Hidden when already
  running as the installed app.
- Checked over http://127.0.0.1: no manifest or installability errors in Chrome; after one
  visit the page reloads and simulates offline.

### mobile-1 round 8: steady interpretation, shock/adenosine cues, gesture changes

- Interpretation (all layouts): a change of rhythm, block or condition, a shock, Reset or a new
  run starts a full 10 s acquisition (`ACQ_MS`, simulated time; `markChange()`) showing only
  "Acquiring…"; afterwards a reading that cannot be made (too few beats, e.g. a slow escape in
  complete heart block) keeps the last one instead of flipping back to "Acquiring…". VF is read at
  once. The phone interpretation bar keeps its height while acquiring.
- Heart-view background: a yellow flash on a shock (0.7 s) and a blue tint fading from the dose to
  the end of the adenosine AV-nodal block (`stageColour()`), in the Shock/Adenosine button
  colours. Shock button text centred.
- Phone tab notes shortened (Rhythm, Blocks). Gestures: taps count as a burst only within 40 px
  of the first; either atrium 3 taps = flutter, 4 = AF; ventricles 3 = VT, 4 = VF; AV node 3 taps
  = AVNRT; accessory pathway marker (any view) 3 taps = orthodromic AVRT, 1–2 taps explain this.
  The model induces AVRT over a left lateral pathway only (a posteroseptal one does not re-enter
  from an atrial premature beat, `tools/avrt.js posteroseptal`), so the posteroseptal pathway is
  switched to left lateral, with a message, as the AVRT button already did.
- 3D view: panes narrower than 0.85 (width/height) widen the vertical field of view so the heart
  keeps the two-pane framing (whole heart visible in the full-screen phone view).

### mobile-1 round 9: sheets close from the handle only, desktop Install button, link fix

- Phone sheets no longer close when their content is dragged down (scrolling the Conditions
  catalogue closed it); only dragging the handle down (or ✕, or back) closes a sheet.
- Desktop header: an **Install app** button appears when the browser offers installation
  (`beforeinstallprompt`, Chrome/Edge) and opens its prompt; the phone ⋯ menu item is unchanged.
- Share links: an occlusion on a coronary node that is not an offered vessel (a side-branch node,
  e.g. links made before the anatomy changes) is skipped instead of throwing in `segmentName`
  and leaving the page on the loading screen (`#o=40` reproduced it).

## Round 29: septal fascicle hidden and tied to the LPF

- The septal fibres (Durrer's mid-septal root, `septalFascicle`) stay in the model but are no longer drawn or labelled, and have no block menu of their own; share links with `b=LSF.complete` load without that block.
- Their block behaviour is tied explicitly to the left posterior fascicle (`lsfTie = 'LPF'`, previously chosen by distance and already the LPF): an LPF block blocks the septal fibres too. ECGs are unchanged (fascsearch: LAFB −46°/−48°, LPFB 89°/91°).

## Round 30: coronary artery labels

- With Labels on, the external view names the drawn coronary arteries: left main, LAD, circumflex, RCA and PDA (red dot, `.tag.cor`). Each label sits at a point along its vessel, lifted off the surface, and hides when that surface faces away. Diagonal and obtuse-marginal labels are defined but skipped while those branches are not drawn.
- Labels take an optional viewing cone (`cosMin`). The left main runs behind the pulmonary trunk to the left atrial appendage, so its label shows only within about 60° of a left, slightly superior view (the Lateral preset) and not from the front or behind.

## Round 31: rhythm menu, conditions, marginal arteries, necrosis display, VT and pericarditis fixes

- **Rhythm tab (all layouts):** the eight arrhythmia buttons are replaced by a rhythm menu showing the rhythm running now (`currentRhythm()`: the arrhythmia driver, AVNRT/AVRT from the retrograde logs, sinus after a shock or adenosine), with Sinus rhythm at the top. Choosing Sinus stops a driver (and ends AVNRT/AVRT with a silent cardioversion). The rate slider shows only for sinus, AF, flutter, ectopic atrial rhythm and MAT. Adenosine and Shock sit under their own **Therapy** heading. On phones the sheet goes full height while the list is open.
- **Phone floating buttons:** Shock for AF, flutter, ectopic atrial rhythm, MAT, VT and VF; Adenosine for AVNRT and AVRT only. The lightning icon is gone from the Shock button.
- **Conditions:** choosing a condition returns to the active list. "Accessory pathways" is now **Conduction abnormalities**, holding WPW (one entry, left lateral pathway; the site option is gone) and **Dual AV-nodal pathways**. Dual pathways are off by default (`ui.struct.dual`); starting AVNRT adds them, as AVRT adds WPW. Sinus ECG is identical with and without them (PR 141 ms, QRS 77 ms at 72 bpm). Share links: `s=ap,dual`; old `ap=left-lateral` links load WPW. Recently-used entries saved as `ap:left-lateral` read as WPW.
- **Coronaries:** the obtuse marginals (OM1, OM2) and the acute marginal (AM) are drawn, labelled and can be occluded (`MAIN` in `_buildCoronaries`). Node numbering and every existing territory are unchanged (`ischaudit` identical for the ten standard sites). Occlusion audit (`node tools/ischaudit.js OM1,OM2,AM 1,720`): OM1 1 h STE I, aVL, V4–V6 with inferior reciprocal depression, 30 d Q I, V5–V6; OM2 1 h STE II, III, aVF, V5–V6, 30 d Q II, III, aVF, V5–V6; AM 1 h STE II, III, aVF, V3–V4, 30 d Q II, III, aVF. The AM result is not textbook (isolated RV infarction gives ST elevation in V1/V4R and rarely inferior Q waves): the RV in the model has no transmural depth and the AM territory reaches the inferior RV.
- **Left main:** in the model the left main starts on the ventricle and bifurcates against the aortic root, so its tube was a stub hidden behind the great vessels. It is now drawn from an ostium on the aortic wall facing the Lateral view (`lmOstium()`, ~11 mm away, above the bifurcation) down to the bifurcation, thicker (1.9 mm) and with a 5 mm click target. In the Lateral view at 1440×900 the left main now has its own click area above the bifurcation (it used to resolve to the proximal LAD). Display only: the engine's left main is unchanged.
- **Necrosis display:** `Sim.necrosisDisplay(h)` (display only) gives each occluded-territory cell a necrosis fraction: 1 inside the endocardial-to-epicardial necrosis front, otherwise growing from the centre of the risk zone to its border between 30 min and 12 h (normalised depth from the territory border, `_territoryDepth`). The tissue colour blends from the ischemic tint to the necrotic colour by it, and a change of time stop animates the shown time over 1.2 s (`paintTissue`, `animateNecrosis`; none with reduced motion). Epicardial surface of a proximal LAD infarct, fraction above 0.5: 1 h 0%, 2 h 9%, 4 h 26%, 8 h 100%; it used to switch all at once when the front completed (~6 h).
- **VT turning narrow (tester report):** reproduced. With dual AV-nodal pathways (always on until now), retrograde conduction from the VT entered the slow pathway and started AV-nodal re-entry with a cycle of 304 ms, faster than the VT's 330 ms. After a run of fusion beats (QRS 186 → 159 → 133 → 107 → 81 ms) the ventricles followed the narrow re-entry. Seen at sinus rates of 120–180 bpm, which could be set during VT. The slow pathway is now closed while VT or VF runs (`_ventArr` in `_applyAvn`); `arrhythmia.js` output is unchanged and 30 s VT runs at sinus rates 72–180 bpm stay wide (QRS 186 ms throughout). Dual pathways being off by default and the rate slider hidden in VT also remove the route.
- **Pericarditis ST:** with `pericardAmpDrop` 0.4, ST elevation measured from the PR segment was II 4.4 mm (J 4.7), I 3.2, V3–V4 3.8–3.9 mm. Literature: ST elevation in acute pericarditis is modest, usually well under 5 mm (Spodick, JAMA 2003), with ST/T in V6 above about 0.25 favouring pericarditis (Ginzton and Laks, Circulation 1982) and PR depression around 1 mm. `pericardAmpDrop` 0.3: II 3.1 mm (J 3.5), I 2.0, aVF 2.2, V3 2.1, V4 2.3, V5 1.1 mm; aVR −2.6 mm; PR depression in II −1.5 mm (unchanged). The app still reads the acute pericarditis pattern (eight leads ≥ 0.08 mV). V6 ST/T is low (0.16) because V6 shows almost no ST elevation in the model. Below 0.3 the elevation falls off steeply (0.25: II 2.2 mm, chest leads ≤ 1.2 mm).
- **Help:** a Resources page lists the papers, data and guidelines used (anatomy and activation, ECG criteria, ischemia and infarction, pericarditis and Brugada). The About text says the dual AV-nodal pathways are optional.
- Validation after the changes, identical to before: `evalecg`, `arrhythmia`, `avnrt`, `avrt`, `stcheck`, `ischaudit` (all ten standard sites); reader 18 pass / 3 partial / 1 wrong (unchanged).

## Round 32: phone Help pages, single-row Help tabs, marker tap, Help from the ⋯ menu

- **Help on phones** has its own pages (author's text): Getting started (introduction, panels, speed and pause, gestures, Learn button), Control panel (Rhythm, Blocks, View, Ischemia, Conditions) and About (limitations, educational aid, credits and version, a link to Resources). Desktop keeps Getting started, View controls, Control tabs and About; Resources is shared. Tabs carry `.dk` / `.mo`; `showGuide()` opens the first page of the current layout.
- **Help tabs** sit in one row (no wrapping; scrolls sideways if ever too narrow). On a 390 px phone the four tabs fit (33–364 px).
- **Phones:** a tap on the yellow occlusion marker removes that occlusion, as the Help says (before, only press-and-hold did; a tap stimulated a beat). Markers behind the heart are ignored.
- **Fix:** Help opened from the ⋯ menu closed again at once: the menu's `history.back()` popstate arrived after Help had pushed its own entry and closed it. `swapLayer()` now replaces the menu's history entry with Help's.

## Round 33: Resources from About only; markers removed by press and hold

- The Resources tab is gone from the top of Help (desktop and phone); Resources opens from a link on the About page (both layouts).
- Round 32's tap-to-remove on the occlusion marker is reverted: on phones a marker is removed by press and hold, as before (a tap stimulates a beat). The "Tap the yellow marker" line is removed from the phone Help.

## Round 34: a longer left main (anatomy), share-link compatibility

- The left main was 7 mm and ran the wrong way: from the ventricle to a split against the aortic root. Round 31 drew a separate tube from the aortic wall to make it clickable, which looked odd. That drawing is removed.
- The engine now routes the left main from the aortic root about 1 cm leftward before the LAD and circumflex leave it (`lmRoute` in `DEFAULTS`: start and split as offsets from the aortic-valve centre; `null` restores the old trunk). Path 11.3 mm, 4 nodes (typical adult left main about 10 mm). In the Lateral view the left main's click area is about three times larger, above and beside the bifurcation.
- Effect on the ECG: the normal ECG (`evalecg`) and `fullcheck` are identical; reader 18 pass / 3 partial / 1 wrong (unchanged). `ischaudit`: territories change by 1–2% (pLAD 7738 → 7863 dead cells, pLCx 8133 → 7964, RCA sites +44). Lead patterns are the same, except proximal LAD at 1 h also shows ST elevation in aVR (and T inversion in II).
- Share links: node numbers change with the tree. New links carry `c=2`. Links without it (made on the live site before this change) are mapped by branch and position along it, through `coronary.allBranches` and a table of the old tree's branch sizes (`legacyNode`). Checked: old `o=0` → left main, `o=3` → proximal LAD, `o=18` → mid LAD, `o=60,130` → proximal circumflex and mid RCA, `o=153` → PDA.

## Round 35: reader fix (posterior STEMI), expanded reader (57 scenarios), flutter rate control

- **The one wrong read (distal circumflex at 1 h):** the model already shows the textbook finding: ST depression 0.19–0.26 mV in V1–V4 with ST elevation in V6 alone, a posterior STEMI (a STEMI equivalent in the 4th Universal Definition and the ESC 2023 ACS guideline). The reader had no posterior criterion and read "normal". New criterion: ST depression ≥ 0.05 mV in two of V1–V3, the deepest ST depression of the 12 leads in V1–V4 and at least 0.1 mV. Circumflex and RCA occlusions may read posterior. Result: 19 pass / 3 partial / 0 wrong on the original 22, nothing else changed.
- **Reader, single beat (`tools/reader.js`):** new criteria: WPW pattern (PR < 120 ms, QRS ≥ 110 ms, slurred upstroke ≥ 50 ms; axis, block, hypertrophy and infarct criteria not read under pre-excitation); acute pericarditis (ST elevation in ≥ 4 leads over ≥ 2 territories, ST depression in aVR, no reciprocal depression outside aVR/V1, PR depression in II ≤ −0.08 mV or PR elevation in aVR ≥ 0.08 mV); Brugada type 1 (coved J elevation ≥ 0.2 mV in V1 or V2 descending into a negative terminal T); right (P ≥ 0.25 mV in II), left (P ≥ 120 ms or V1 terminal force ≥ 0.04 mm·s) and biatrial enlargement. Fix: a QRS-onset search starting inside a long P wave (LAE, P ending at the QRS) no longer takes the P as QRS (QRS 117 → 72 ms); other reads unchanged.
- **New single-beat scenarios:** WPW, pericarditis, Brugada, RAE, LAE, biatrial; occlusions of the left main, OM1, OM2, acute marginal, mid and distal RCA at 1 h and 30 days. The acute marginal expects the textbook RV-infarct pattern (V1 ± inferior ST elevation, no Q).
- **Rhythm reader (`tools/rhythmread.js`), blind, 10 s strips:** QRS from spatial-velocity peaks; VF from incoherent QRS morphology; P waves from the residual after subtracting the median QRST (edges tapered; waves inside a T wave kept only if as large as, and shaped like, those outside); atrial waves locked to the QRS (flutter at a fixed ratio) counted in the raw diastolic stretches. Reading order: wide regular fast → VT; flutter waves 170–260 ms → flutter; regular: P before each QRS → sinus (brady/tachy) or ectopic atrial (negative P in II); more P than QRS with fixed PR → 2:1, variable → complete block (junctional or ventricular escape by QRS width); no P before a fast narrow QRS → SVT (AVNRT or AVRT); irregular: dropped P with changing / fixed PR → Mobitz I / II; every P conducted → SA block or sinus arrhythmia; ≥ 3 P shapes, P before most QRS, rate > 100 → MAT; otherwise AF.
- **Rhythm scenarios (`tools/rhythmscen.js`):** sinus brady and tachy, AF, flutter 2:1 and 4:1, ectopic atrial, MAT, AVNRT and AVRT (induced as in the app), VT, VF, Mobitz I, Mobitz II, 2:1, complete block in the AV node and in the His bundle, SA exit block.
- **Engine fix, flutter rate control:** the ventricular-rate setting gave half the set rate (75 → 36 bpm): the 1-in-N gate sat below the AV node's own natural 2:1 block and counted only the waves that got through it, and odd ratios were impossible. The gate is now at the top of the node (and at the slow pathway's entry, which bypassed it) and passes the first wave once the target RR has nearly elapsed: set 40 / 60 / 75 / 100 → 41 / 58 / 72 / 97 bpm, with and without dual pathways. Unforced flutter is unchanged (145 bpm, 2:1).
- **Result: 42 pass / 11 partial / 4 wrong of 57.** Wrong: RAE, LAE and biatrial enlargement (model P waves, below) and flutter at 2:1 (waves hidden in the QRS and T; also a classic miss for human readers). Partial: LAFB (pseudo-infarct, known), AVRT (read only as SVT, below), poor R-wave progression (R in V3 ≤ 0.3 mV) as an extra finding in several left-sided infarcts, RVH or LVH read beside some old infarcts (pLCx, LM, mid/distal RCA at 30 days), left main 1 h with LAE and first-degree AV block, OM1 1 h with anterior ST elevation (V4).
- **Model findings for later rounds:**
  - Atrial enlargement P waves: RAE P is tall (0.36 mV in II) but 135 ms wide, so it reads as biatrial; LAE P is 0.26 mV in II, so it also reads biatrial; with both, P in II is only 0.24 mV and reads as LAE only.
  - Orthodromic AVRT: the retrograde atrial activation starts 45 ms after QRS onset (AVNRT 36 ms). Textbook AVRT has RP > 70 ms (100–140 ms for a left lateral pathway), so the model's AVRT cannot be told from AVNRT. The pathway's ventricular end is reached about 39 ms into the QRS and `apDelay` is 6 ms.
- Validation after the flutter change: `evalecg`, `arrhythmia`, `avnrt`, `avrt`, `stcheck` identical.

## Round 36: atrial enlargement P waves, AVNRT and AVRT rates

- **P waves** (keys: RAE = tall P, LAE = P mitrale shape). `raeGain` 2.4 → 2.6, `laeGain` 2.6 → 2.0, new `laeAvnMul` 1.35: with the LA activated late, AV-nodal conduction is a little longer in LAE, so the broad P ends before the QRS (PR upper-normal, short PR segment, as P mitrale looks on paper; before, the P ran into the QRS and the reader took it as a wide QRS).
  - `pwave.js`, RAE: P in II 0.38 mV, activation 104 ms, no notch. LAE: 0.18 mV, activation 141 ms, notched (humps 75 ms apart), PR 167 ms. Biatrial: 0.26 mV, activation 140 ms, notched 79 ms. Normal unchanged (0.23 mV, 106 ms).
  - App reads: "Right atrial enlargement (P pulmonale): P 0.37 mV"; "Left atrial enlargement (P mitrale): 153 ms wide, notched in II (humps 75 ms apart)"; "Biatrial enlargement: P 0.26 mV and 152 ms wide, notched".
  - Reader: RAE = P ≥ 0.25 mV in II; LAE = P mitrale (≥ 120 ms and notched in II, humps ≥ 40 ms apart; the V1 terminal-force criterion dropped, as tall RAE P waves met it too); biatrial = both.
- **AVNRT vs AVRT by rate** (AVNRT 140–180 bpm, orthodromic AVRT above 200): `avnCvRestK` 4 → 2.4 (less AV-nodal slowing at short coupling). AVNRT 163 → 174 bpm (cycle 344 ms), AVRT 190 → 206 bpm (291 ms); induction windows unchanged (AVNRT premature beats 200–280 ms, AVRT 240–300 ms). The rhythm reader reads an SVT without visible P as AVRT at ≥ 200 bpm and AVNRT below. Learn text: AVNRT typically 140–180 bpm; AVRT often above 200 bpm.
- Side effects (before → after): sinus PR 141 → 140 ms; first-degree PR 259 → 256 ms; Wenckebach PR steps 272–449 → 269–433 ms; AF at 107 bpm RR SD 191 → 145 ms (still irregularly irregular); flutter, MAT, VT, VF, WPW, axes (fascsearch), hypertrophy and fullcheck practically unchanged; `ischaudit`: proximal LAD 48 h loses the last V4 ST elevation, old distal LAD loses R loss in aVL, proximal circumflex Q also in aVL.
- **Rhythm reader:** VF only on incoherent QRS shape (the "no quiet baseline" rule called VT VF once VT conducted back to the atria); flutter from the autocorrelation of the raw atrial leads in diastole (best lag 150–300 ms; 4:1 flutter 0.79 at 220 ms, AF 0.31, other rhythms ≤ 0.21); MAT also needs RR irregularity below AF's (RR CV < 0.2) and PR SD ≤ 95 ms.
- **Reader: 46 pass / 10 partial / 1 wrong of 57** (wrong: flutter at 2:1, waves hidden in the QRS and T). Partial: extra findings beside correct diagnoses (poor R progression, LVH/RVH beside old infarcts, LAFB pseudo-infarct).

## Round 37: reader fixes for combined abnormalities (P waves)

Found while generating training ECGs that combine several abnormalities; the 57 validation scenarios
grade the same before and after (PR moves by 1–10 ms in WPW, pericarditis, RAE, BAE and first-degree block).

- `tools/rhythmread.js`
  - P polarity from the first lobe of the atrial complex, not its largest point: the atrial repolarisation
    wave after the P (PR depression of pericarditis) is larger and opposite, and made sinus rhythm read
    as ectopic atrial rhythm.
  - The QRS-T template is subtracted relative to its own baseline (its last sample, after the T wave):
    a TP segment shifted off zero (pericarditis injury current) left a step at the window edges.
  - The T-wave zone runs 40 ms past the measured T end: the tail of a long T wave read as a second P
    wave per beat (LAE read as 2:1 AV block).
  - The template window starts 15 ms before the QRS onset (at least 45 ms before the peak): with a
    delta wave the peak is late and the delta wave stayed in the residual, larger than the P waves.
- `tools/reader.js` (single-beat read)
  - At fast rates the baseline search and the P search start at most RR − 330 ms before the QRS (sinus
    tachycardia at 115/min read the previous T wave as a tall P: RAE and first-degree block).
  - The P wave is the last clear atrial peak before the QRS (a local maximum of at least 30% of the
    largest), up to 15 ms before the onset, not the largest: WPW above 75/min read the previous T wave
    as the P (P running into the delta wave).

## Round 38: atrial fibrosis (AF substrate), flutter that repeats

Testers saw AF that looked like flutter and flutter that looked like AF.

- AF was too organised: its 11 focal drivers sweep the whole atria at every firing (atrial refractory
  floor ~125 ms, atria activated in ~100 ms), so the atrial waves repeated every 160–176 ms (diastolic
  autocorrelation 0.62 in II). New **atrial fibrosis** (`Sim.setAtrialFibrosis`, `fibHet` 0.45): the
  refractoriness of each working atrial cell varies ×(1 ± 0.45) in a fixed pattern from the Sim's seed, so
  AF breaks into wavelets: fine, irregular f-waves (autocorrelation 0.36, ~0.08 mV in II). Slower atrial
  conduction (`fibCv`) is available but left at 1: in this model it made the sinus P taller and shorter
  (read as RAE). Fibrosis is structural: it stays through a shock; with it the sinus P is unchanged.
  In the app it is a condition (Chambers: "Atrial fibrosis (AF substrate)"), drawn as tan patches on the
  atria (legend), shared in links (`s=fib`); starting AF adds it with a note, as AVRT adds the pathway.
- Flutter looked irregular because the left atrium could not follow the circuit: every atrial cell had
  the flutter refractory floor (185 ms) and the passively driven LA dropped waves at random (LA cycle
  246 ± 15 ms against the circuit's 207 ± 3). The floor now applies to the right-atrial circuit only: the
  LA follows 1:1 and the flutter waves repeat identically (autocorrelation 0.99 in II and V1).
- Open: the flutter waves are ~1.5 mm in II (textbook 2–5 mm) and V1 sees little atrial activity in this
  torso (sinus P in V1 −0.02 mV), so f-waves and flutter waves are small in V1.
- Checks: `evalecg` identical; reader 46/57 as before (2:1 flutter, a known hard case, now read as AVNRT
  instead of "regular tachycardia"); `arrhythmia.js af,flutter` rates unchanged; app: AF adds fibrosis,
  shock keeps it, share link `#r=72&s=fib`.

## Round 39: dual AV-nodal pathways drawn

The slow AV-nodal pathway (`Model.avnSlow`, coronary-sinus ostium to the lower compact node) was modelled
but not drawn. It is now a tube of its own beside the compact node (the fast pathway), yellow like the
rest of the conduction system (not a colour of its own: teal could be taken for a WPW pathway), coloured
by the activation of its own segments, and shown only with the condition "Dual AV-nodal pathways" (also
switched on by AVNRT). In AVNRT the activation front is seen going down the slow pathway and back up the
fast one. Reset hides it again. Checked: page loads without errors, AVNRT turns the pathway on, Reset off.
## training-1 round 1: Training prototype (phones, portrait)

First prototype of the training mode in the design document: one screen, a fixed bank of 10 items, no
ratings kept and no storage. Served at `training/index.html` (ecgstudio.app/training once merged); not
linked from the menu yet.

- Bank: `node tools/trainbank.js` runs 10 scenarios (normal, AF, flutter 4:1, AVNRT, AVRT, Mobitz I,
  complete AV block, LBBB, old inferior infarct at 30 days, proximal LAD STEMI at 1 h), records 10 s of
  12-lead ECG after 4 s settling, and reads it blind (`reader.js` beat read, `rhythmread.js` rhythm read).
  An item is kept only if the reading matches its gate; all 10 pass. Output `src/training_bank.json`
  (250 Hz, µV Int16, base64; about 80 kB per item) with the measurements, answer key, highlight leads,
  caliper and the simulator link for "Show me why". Rerun after engine changes.
- Measurements shown are the reader's. At 170–210/min the single-beat reader has no TP segment, so the
  tachycardias take axis and QRS from the same heart in sinus rhythm and show no QTc; PR is not shown where
  it is not a fixed interval (AF, flutter, SVT, Mobitz I, complete block).
- Vocabulary: `src/training_vocab.txt`, plain text for the author to edit (id | name | synonyms | flags).
- Page: `src/training.html` + `src/training.js`, assembled by `tools/build.py` into `training/index.html`.
  ECG halves (limb leads 0–5 s, chest leads 5–10 s; 2.5 s per lead, lead II rhythm strip), swipe between
  them, double-tap (or the phone held sideways) for the full 12-lead. QWERTY keyboard without space; a
  hardware keyboard also works for desktop testing. Region mode for any finding flagged `region`.
- Scoring as in the design: rhythm 40% (an accepted alternative such as "SVT" for AVNRT: half), required
  findings share 60% (the region is half of a finding's share), optional findings +5%, a finding not present
  −10% (−20% on an ECG with no other abnormality). Session rating Elo-style, not saved.

## training-1 round 2: keyboard, compact ECG, menu, suggestions by frequency

- Keyboard styled like a phone's own: number row, QWERTY, delete, space bar, a magnified key preview, and
  room below for the home indicator. Submit sits beside the text field. "No other abnormality" is removed
  (picking it after a full answer was scored as a wrong finding).
- ECG at the same paper scale (5 s across the width) with the rows 17 mm apart (was a quarter of the free
  height); the space left over goes above the keyboard. The result sits directly under the ECG.
- Menu (⋯): Statistics (this session: rating, answered, average score and time, rhythm accuracy, per ECG),
  How training works, Restart session, the simulator. Session statistics and rating are kept in
  sessionStorage, so they survive "Show me why" and back; nothing is kept beyond the tab.
- Vocabulary ordered by how common each term is (file order = suggestion order); an exact abbreviation
  goes first ("af", "chb", "3avb"). More synonyms and numbered forms (1AVB, 2AVB1, 3AVB, 2:1 as "21");
  "old MI" and "STEMI" are synonyms of Q waves and ST elevation, so they ask for the location.

## training-1 round 3: the first keyboard back, ECG fills the screen

- Keyboard as in round 1 (three letter rows across the full width, no number row) plus a space bar row.
  The key left of z, where Submit was, is now **Add**: it adds the first suggestion (Enter on a hardware
  keyboard does the same).
- The ECG takes all the height between the measurements and the answer area (rows a quarter of it each;
  the paper scale stays 5 s across the width), also on the result screen.

## training-1 round 4: live ECG generation, what a student would see

- No question bank: `src/training_gen.js` builds each ECG on the phone in a background worker (engine,
  `tools/reader.js`, `tools/rhythmread.js` and the generator, assembled by `tools/build.py`), two ahead
  of the user. A scenario is a rhythm plus 0–4 abnormalities, chosen near the user's level: Glicko-2 per
  skill (rhythm, conduction, ischemia, conditions), item rating from the rhythm and the number and type of
  abnormalities (+60 when P waves are hidden), aiming at about 72% expected success.
- The check, "how would a student see this?":
  - rhythm and rate from the engine's activation times; P waves must not lie inside a QRS or T wave
    (≤ 20% of them for sinus rhythms, ≤ 50% for AV block rhythms). The blind rhythm reader runs for the
    record only (it misread Mobitz I/II as AF and sinus rhythm as flutter on visible P waves).
  - morphology on the median beat (all beats aligned at the engine's ventricular onset): each abnormality
    on its own published criteria (no chained rules), and a twin run without it must differ by ≥ 1 mm
    (0.5 mm for P waves). Highlights: the textbook leads where the twin shows the change.
  - the blind beat read of the median beat must not show a finding that was not put in.
- Combination rules (author's clinical calls): at most one QRS-changing condition (LBBB, RBBB, LAFB, LPFB,
  LVH, RVH, Brugada, WPW) except RBBB + LAFB/LPFB; LBBB without ischemia; RBBB with acute STEMI but not
  old infarct or pericarditis; pericarditis only with atrial enlargement or first-degree block; WPW with
  ischemia but not atrial enlargement or first-degree block; LAFB not with an inferior infarct, LPFB not
  with an LAD or circumflex one; at 106–125/min no first-degree block, WPW, BBB, pericarditis or BAE.
- Audit: `node tools/trainlive.js [N] [seed]` (pass rate by rhythm, abnormality, pair, and the stage
  that rejected). Before the median-beat and twin check 25/60 passed; after it 40/60 (every
  single-abnormality ECG), before the combination rules above.
- Open: AF looks organised (11 fixed-rate foci, mostly left atrial: waves repeat every 160–176 ms, tiny
  in V1) and flutter's inferior sawtooth is small and uneven: proposed engine work on milestone-1.

## training-1 round 5: training home

- Home screen (opened first; the heart is built in the background meanwhile): rating, day streak, level
  with experience to the next, Daily ECG, Train, Reviews (due count), practice by skill (the skill's
  rating; ECGs aimed at that skill), Statistics, How it works, the simulator. Prototype: all unlocked.
- Daily ECG: the same for everyone on a date (generator seeded by the date, target 1500), not rated;
  the result can be shared as text (score, streak, link; no answer).
- Reviews: an ECG scored under 80% returns after 1, 3, 7, 16 and 35 days (Leitner boxes; a miss
  starts again at 1 day), rebuilt in the worker from its recipe (same seed: the same ECG).
- Streak: a day counts with the daily ECG or 5 ECGs. Levels (experience = 10 × score × (1 + number of
  abnormalities)): Medical student, Clerk, Intern, Resident, Registrar, Cardiology fellow, Cardiologist,
  Electrophysiologist, Professor of cardiology (0, 150, 400, 900, 1800, 3200, 5500, 9000, 14000 XP).
- Stored on the phone (localStorage `ecgTraining.v1`): ratings, last 300 answers, reviews, days, XP.
- The simulator's phone menu links to Training (milestone-1).
- Testers' bug report (round 5): "⚑ Report a problem with this ECG" under the result and in the ⋯ menu
  opens the share sheet (or copies to the clipboard) with the simulator link, the key, the answer and
  score, the measurements, the reader's checks, the generator recipe and the build version.
- Scoring fix: on an ECG whose only abnormality is the rhythm, the rhythm is the whole score (a wrong
  rhythm scored 60% before: the findings' share was given for naming no finding).
- Round 5 changes: the simulator link is at the top of the home screen; a day counts for the streak
  with one ECG; levels Clerk, Nursing student, Medical student, Intern, Resident, Cardiology fellow,
  Cardiologist, Electrophysiologist, Professor of cardiology (same XP thresholds).

## training-1 round 6: titles, statistics, recent infarct

- Ischemia variety: the generator used only an occlusion at 1 h (STEMI) and 30 days (old infarct). Added
  the infarct at 2 days (`recent`: Q waves and T inversion over the territory, required with their
  regions; residual ST elevation optional), LAD and RCA sites pass, circumflex sites are mostly rejected
  (false RVH/LVH reads). Subendocardial ischemia (ST depression) works in the engine but is switched off
  in the simulator (Round 27: territory-specific reciprocal ST elevation), so "Model" could not show it:
  not generated until decided. Hyperacute T (15 min) is not used: the reader has no criterion for it.
  Isolated T inversion (Wellens-type) is not produced by the model.
- Levels (XP) removed. Titles from the overall rating, like chess titles, and they can be lost: Clerk
  (< 1300), Nursing student (1300), Medical student (1450; a new user is 1500), Intern (1600), Resident
  (1750), Cardiology fellow (1900), Cardiologist (2050), Electrophysiologist (2200), Professor of
  cardiology (2350). First guesses, to be tuned.
- Statistics: skill radar (1100–2100, 1500 dashed), the last 5 ECGs with the rating change (daily: not
  rated). Home: Statistics and How it works set apart below a divider. How it works: the author's text.
- Ratings already weigh the ECG's difficulty (Glicko-2 against the item rating): at 1500, right on a
  1900 ECG +33, wrong −3; wrong on a 1200 ECG −30 (a 2300 player −37).

## training-1 round 7: hyperacute T, circumflex infarcts, speed

- Hyperacute T (occlusion at 15 min) in the generator, with a checker rule: T ≥ 5 mm (limb) or ≥ 10 mm
  (chest) in two contiguous leads of the territory, no ST-elevation criteria met, and at least 1.5× the
  same heart's T without the occlusion (twin). LAD and RCA sites pass (V3–V4 ~10 mm; III 12 mm, aVF
  9 mm); circumflex fails (its lateral T barely grows). Answer: hyperacute T waves with the region.
- Circumflex (and mid RCA) old and 2-day infarcts were rejected for "RVH"/"LVH" in the blind read: the
  infarct moves the axis and the R waves (lateral/posterior loss: right axis and a tall R in V1; inferior
  loss: tall R in aVL) and the reader's voltage rules have no infarct exception. With an old or recent
  infarct these reads are no longer findings; tall R in V1 / posterior MI are accepted as optional.
- Radar: a fifth axis, speed (median time of the last 20 answers scored ≥ 80%; 10 s = edge, 60 s =
  centre, log scale).
- Probed for later: subendocardial ischemia over a whole artery territory ("tight narrowing", partial
  flow) instead of a clicked patch: LAD 1 h gives ST depression 1.5–2 mm in I, aVL, V4–V6, lateral T
  inversion and ST elevation in aVR, fading over 4–12 h; circumflex similar; RCA too strong (8 mm, with
  reciprocal ST elevation in aVL).

## Round 40: coronary narrowing (partial flow)

A narrowed artery is now modelled beside the occlusion. `Sim.addStenosis(node)`: the territory downstream
of the node becomes ischaemic in its inner wall only (the subendocardial time course: injury current that
eases from 3 h and is gone by about a day and a half, no transmural necrosis), at severity `stenosisSev`
0.4 (the injury of a whole territory saturates at full severity; 0.4 brings it to textbook size). This
replaces the clicked subendocardial patch (still off, Round 27) as the way to show demand ischaemia.

- ECG at 1 h (mm): proximal LAD: ST depression I 1.4, aVL 1.1, V4 1.2, V5 0.9, ST elevation aVR 1.0
  (interpretation: "subendocardial ischemia (NSTEMI pattern)"); circumflex: ST depression I/II ~2, aVR
  +2; RCA: inferior ST depression ~4 with inferior T inversion and ~2 mm ST elevation in aVL (still
  deep, and the reciprocal aVL elevation of Round 27 remains: open).
- App: desktop click on an artery narrows it, double-click occludes it (the single click waits 350 ms);
  phone: hold until the ring fills once and release to narrow, keep holding until it fills again in red to
  occlude. The same gesture on a marked artery removes it, the other switches narrowing ↔ occlusion.
  Narrowing: orange marker, orange vessel downstream, "Narrowing" in the legend and the ischemia list;
  share links `n=` (with `c=2`). Tab notes, Help (Control tabs, Gestures) and the Learn entry on
  subendocardial ischemia updated.
- Checks: `evalecg` identical (nothing changes without a narrowing).

## training-1 round 8: narrowing in the quiz

- New ischemia scenario `narrow` (Round 40's `addStenosis` at 1 h, sites proximal/mid LAD, proximal/mid
  RCA, proximal circumflex): answer "ST depression" located where it is deepest, any other lead group that
  shows it accepted (ST depression does not localise the artery); T inversion, flat T and reciprocal
  change optional. Checker: ST depression ≥ 0.5 mm in two contiguous leads (not aVR or V1), no ST-elevation
  criteria met. Not combined with LBBB, RBBB, LVH/RVH (strain), WPW, pericarditis or Brugada. "Model"
  opens the simulator with the narrowing (`n=`).

## Round 41: reader option for the QRS end

`read(rec, hint, rr, { minOff })`: the earliest QRS end when the true end of ventricular activation is
known (the training generator passes the simulation's own timing). With RBBB and ST elevation the slow R′
runs into the raised ST segment and was taken as the end of the QRS (74 ms instead of ~130 ms; the R′ was
then outside the measured QRS and read as a coved Brugada ST). Off by default: validation identical.

## training-1 round 9: audit fixes

- The generator passes the engine's end of ventricular activation to the reader (`minOff`, Round 41):
  RBBB with ST elevation measured 74 ms (the R′ ran into the raised ST) and now ~125 ms.
- Q waves read beside an acute STEMI are optional (they form within hours), not a rejection.
- Rules: LAFB not with a circumflex infarct; first-degree block not with an RCA infarct (nodal
  ischemia sinks the P into the T); hyperacute T not with WPW or hypertrophy, judged in the territory's
  own leads, rise ≥ 1.4× the twin's T; flutter without ischemia (flutter waves on the ST segment);
  complete AV block may have up to 65% of P waves hidden.
- Checker rules made textbook (author's review): ST depression ≥ 1 mm at J+80 ms, horizontal or
  downsloping (< 0.5 mm rise from J to J+80; upsloping is nonspecific), two contiguous leads (not aVR,
  V1); T inversion ≥ 1 mm with R/S > 1 (4th UDMI), two contiguous leads (not aVR, III, V1). With these,
  circumflex and RCA narrowings pass (1–4 mm horizontal); LAD narrowings (~1 mm at J, less at J+80) do
  not.

## Round 42: narrowing tuned per artery; textbook ST depression and T inversion in the panel

- `stenosisSev` per artery family (LAD 0.65, circumflex 0.55, RCA 0.17, left main 0.5): at 1 h the
  proximal arteries give 1.5–2 mm horizontal ST depression at J+80 in two contiguous leads (proximal LAD
  I/aVL/V4 1.7–1.9; circumflex V4–V5 1.7–2.1; RCA III/aVF 1.7–1.9), fading over 4–12 h; side branches
  ~1 mm; left main 3–4 mm widespread with aVR +3. A mid-LAD territory reaches ~1 mm at most at any
  severity (too small). The engine is adjusted rather than the criteria (author's call).
- Interpretation panel, same rules as the training checker: subendocardial ST depression ≥ 1 mm at J+80,
  horizontal or downsloping (< 0.5 mm rise from J), two contiguous leads, not aVR or V1 (otherwise "no
  diagnostic ST change"); T inversion ≥ 1 mm with R/S > 1 (4th UDMI), or behind Q/QS waves. `measureBeat`
  gains the J-point and J+80 levels.
- Checks: `evalecg` identical; panel reads proximal LAD, circumflex and RCA narrowings as subendocardial
  ischemia, mid LAD as no diagnostic change, a 2-day anterior infarct with T inversion V2–V5, acute STEMI
  unchanged.
- Training (round 9): T inversion also counts behind Q/QS waves (as the panel); narrowing questions use
  proximal LAD, proximal circumflex and proximal/mid RCA (mid LAD stays under 1 mm). Narrowings now pass
  with 1.5–2.5 mm horizontal ST depression. Audit before the textbook rules: 40/50 (0–1 abnormalities
  26/28).

## Round 43: non-specific ST-T changes

`Sim.setNonspecificSTT(on)`: the transmural repolarisation gradient that makes T upright (endocardium
85 ms longer than epicardium) is reduced in patches across both ventricles, by up to `nssttGrad` 0.9 of it
(a smooth pattern of three random plane waves, ~4–7 cm, from the Sim's seed, mixed `nssttPatch` 0.5 with a
uniform part), and the plateau sags by up to `nssttSag` 0.06. No territory, no necrosis, no injury current.

- Result over seeds 1–8: T flat (−1 to +1 mm) in V5–V6 in every heart, in II/aVF in most, V3–V4 in some,
  with minimal inferior inversion (−0.5 to −0.8 mm; −2 mm in aVF for one seed), ST sag ≤ 0.4 mm, QTc
  −10 ms. A stronger setting was too uniform; a milder one left only V6 flat.
- App: condition "Non-specific ST-T changes" (Repolarization; share key `s=nsstt`), Learn entry; the panel
  reports "Flat T waves in …: non-specific ST-T changes" when T is between −1 and +1 mm in two contiguous
  leads where it is normally upright (I, II, aVF, V3–V6), without ischemia, WPW, hypertrophy, pericarditis,
  Brugada or bundle-branch block. No false report in the normal heart, LVH or LAFB.
- Checks: `evalecg` identical.

## training-1 round 10: non-specific ST-T changes in the quiz

- Abnormality `nsstt` (Round 43 engine), conditions skill: answer "Non-specific ST-T abnormality" (no
  location). Checker: T between −1 and +1 mm in two contiguous leads where T is normally upright (I, II,
  aVF, V3–V6), and neither the ischemic T-inversion nor the ST-depression rule met. Not combined with
  ischemia, pericarditis, Brugada, bundle-branch block, hypertrophy, WPW or flutter.
- Vocabulary: "Flat T waves" (a region term) is folded into "Non-specific ST-T abnormality" (synonyms
  include flat T, T wave flattening, NSSTTA).

## training-1 round 11: testers' round 1 (75 ECGs)

- Screen: keys 56 px (were 46); the suggestions take the chip row while typing (no row of their own, the
  "Add every abnormality…" hint removed), so the keyboard grows without shrinking the ECG. Result chips are
  buttons: tapping one shows that finding's leads only (the rhythm: the caliper) and its own line (or "not
  present", or "also true: secondary"). Speed on the radar: 15 s = edge, 60 s = centre.
- Scoring: "LVH with strain" counts as LVH (and bifascicular block as RBBB/LAFB); Mobitz II counts for 2:1
  AV block (the more serious reading).
- Generator mix: the rhythm is drawn first by its weight; the number of abnormalities follows the target
  (one per ~300 rating points); abnormalities are drawn by weight. Best-of-many selection had favoured the
  abnormalities with the largest rating bonus (hypertrophy, Brugada, 2:1 block). Weights lowered for
  hypertrophy, Brugada, atrial enlargement, Mobitz II, 2:1 block, LAFB/LPFB, first-degree block; raised
  for narrowing, recent infarct, non-specific ST-T, hyperacute T, WPW.
- New rhythms: VF; SA exit block (3:2); sinus pause (2.6 s, at 3 s into the strip; link `b=SAN.pause`).
  New abnormalities (sinus rhythm only): two PVCs, two PACs, or a ventricular couplet, timed from the
  engine's own beats (PVC ≥ 0.6 RR after the last QRS; PAC 0.35 RR before the next sinus discharge);
  verified from the engine's timing (fired, premature; PVC ≥ 110 ms wide, PAC narrow) and left out of the
  median beat; P waves beside an ectopic beat not counted as hidden. QTc not shown and "long QT" not read
  across pauses (the QT after a pause is longer).
- Rules: no hypertrophy with STEMI (the hypertrophy source gain also amplifies the injury current: ST
  elevation far too tall); no fascicular block with hyperacute T (the territory repolarises in two waves:
  an M-shaped T); Q waves named with an acute STEMI are true (optional).
- Audit (30 scenarios, seed 21): 22 passed, no errors (VF, couplets, PACs, AVRT/AVNRT and narrowings
  among them). From the rejections: no WPW with a circumflex infarct (the left-lateral pathway's insertion
  dies: pre-excitation lost) or with ectopy; flutter's ST/T reads ignored (flutter waves on the ST segment,
  no ischemia in flutter).

## claude/magical-keller-whbpj7 round 1: logo

- Mark: a 9-wide voxel heart in isometric view, two voxels thick, coloured by a wavefront spreading from
  the upper-left lobe (the sinus node's side): green repolarising behind, light blue depolarised, bright
  blue front (raised one voxel), pink resting ahead (the tissue colours of `src/app.js`, a little more
  saturated).
- `tools/logo/iso.js` renders it (unit cubes, hidden faces dropped, painted back to front) into
  `icons/logo/`: `logo.svg` (no tile, no outlines: header and favicon), `app-icon.svg` (rounded tile),
  `app-icon-square.svg` (full bleed: Apple touch icon, Play Store) and `app-icon-maskable.svg` (art inside
  the 80 % safe circle). `tools/logo/gen.js` holds the flat 2D concepts and the shared palette and masks.
- `tools/build.py` inlines `icons/logo/logo.svg` as the header mark and as the favicon data URI of the app
  and of Training. PNGs (`icons/icon-*.png`, `icons/apple-touch-icon.png`, `icons/logo/play-store-512.png`,
  512×512 RGBA for Google Play) are screenshots of the SVGs in Chromium.

## Round 44: non-specific ST-T clearer; RAE P wave noted

- Non-specific ST-T (testers: highlighted leads still showed upright T): `nssttGrad` 1.0, `nssttPatch` 0.4.
  Over seeds 1–8 every heart has T within ±0.5 mm in V3–V6 (often minimal inferior inversion); 2 of 8 go
  past 1 mm of T inversion in II/aVF (the training checker rejects those). Panel: flat = within ±0.5 mm.
- Open (testers): RAE reads like P mitrale in lead I. The model's P axis is ~90° even in the normal heart
  (lead I P ≈ 0 mV; normal ~50–60°): with RAE the early right-atrial part is slightly negative in I and
  the left-atrial part a late positive hump, so lead I shows a dip then a hump. RAE also has a large
  atrial repolarisation wave in II (−0.19 mV after the P). Needs atrial activation / torso work.
- Checks: `evalecg` identical.

## training-1 round 12: testers' round 2 (50 ECGs)

- Screen: the bottom area keeps the typing view's height (chips, field, keyboard) in every phase, so the ECG
  never changes size; the region view puts Cancel/Done under the instruction (they had fallen below the
  screen on phones) and scrolls its buttons; the result view scrolls its chips and line, actions pinned.
  Keyboard: bottom row 123/abc (numbers: 1–0, : / -), a shorter space bar, Clear; 16 px more below it.
  Explanation lines condensed to ≤ ~130 characters (3 lines).
- Suggestions ranked by match: exact abbreviation; the name or a one-word abbreviation starts with the text;
  a whole word of the name is the text; a word of the name starts with it, across spaces ("tw" → T wave
  inversion, hyperacute T waves); a synonym; then commonness. Vocabulary: sinus pause is a finding; AV
  dissociation is a synonym of complete AV block (no longer a finding); non-specific ST-T moved up.
- Generator: sinus pause as a finding on sinus rhythm (timed like ectopy, checked from the engine: one RR
  ≥ 1.6× the usual); AF ventricular rate 60–150 and flutter 60–100 (`v=` in the link); LVH/RVH make T
  inversion true (strain), also in flutter; non-specific ST-T flat = within ±0.5 mm (Round 44 engine).
- Variety: a weight left undefined (sinus pause) made the draw pick the last entry every time (Brugada and
  the couplet: a third of all repeats); missing weights now count as 0.5. The page sends weight multipliers:
  what was in the last 8 ECGs ×0.15, in the last 20 ×0.6; missed or partly right in the last 40 up to ×2.5;
  right 3+ times and never missed ×0.6; a plain normal ECG only ~6% (it was the most repeated). In 200
  simulated 50-ECG sessions: the exact same interpretation within the last 20 fell from 38% to 7%, the same
  non-sinus rhythm within 20 from 33% to 16%, twice in a row from 4% to 0.5%.
- The home screen already prepares Train ECGs (first one ready in ~4–12 s in a desktop browser).


## training-1 round 13: escape rhythms, atrial couplet, SA exit block as a finding, AF pericarditis

- Rhythm weights: flutter 2.5, Mobitz II 1.2, complete AV block 0.9 (flutter above CHB, CHB below Mobitz II).
  Brugada 0.1. At target 1500–1700, the rhythm shares are: flutter 9.0%, Mobitz II 4.2%, CHB 3.0%; Brugada 0.4% of ECGs.
- New rhythms: sinus arrest for the whole strip (`b=SAN.arrest`) with a junctional escape (48/min, narrow).
  Also with a ventricular escape (`b=SAN.arrest,HIS.complete`, 32/min after Round 45, QRS ~124 ms).
  Gate: no atrial activation 60–300 ms before a QRS, and a rate of 40–60 for junctional or 20–40 for ventricular.
  "Sinus pause" is optional there: credited, not required. The wide escape QRS shape is not a finding,
  so the blind read is skipped and the axis is not shown. Simulator rhythm line: "Sinus arrest with junctional/ventricular escape rhythm".
- SA exit block (3:2) is now a finding on sinus rhythm (group ectopy). Check: at least two RRs of 1.7–2.3× the sinus cycle.
  The rhythm label and rate class come from the 25th-percentile RR (the sinus cycle) when a sinus pause or SA block is present.
  QTc is not shown. Not with WPW: the median beat across pauses misreads the PR.
- Atrial couplet (`acouplet`): two PACs, the second max(440 ms, 0.62 RR) after the first. Both must conduct narrow and premature.
  "PACs" is optional. Vocabulary: "Atrial couplet".
- Pericarditis in AF: no PR segment, so the check is diffuse ST elevation (≥ 4 leads, 2 territories) and aVR depression
  without reciprocal depression. The ST must also be concave upward in at least half the elevated leads (J+40 below the chord from J to J+80).
  The blind reader's STEMI read is ignored beside pericarditis. Still not with flutter or AV block.
- Junctional escape with other findings: everything that leaves the QRS narrow (ischemia, fascicular blocks,
  hypertrophy, pericarditis by the no-P check). Not LBBB or RBBB, because a wide QRS would pass for a ventricular escape.
  Not non-specific ST-T, because the inverted retrograde P sits on the inferior ST-T and reads as T inversion. The P-wave
  findings and ectopy are not combined with it (no sinus P waves).
## Round 45: ventricular escape at 32/min

`ventEscapeRate` 40 → 32, the middle of the textbook 20–40/min range for a ventricular escape. The rate was
at the top edge of the range. The pacemaker below a His block or bilateral bundle branch block now fires every 1875 ms.
That covers the escape after His-level complete AV block and after sinus arrest with His block. The junctional
escape is unchanged (48/min). `tools/rhythmscen.js` chbHis: 32/min, QRS 121 ms. The reader still reads
"complete AV block (ventricular escape)" there, and chbAVN still reads as a junctional escape.

## training-1 round 14: rating scale

A tester at 1900 gained 1–2 points per correct ECG, and Professor (2350) was out of reach. The hardest ECG was
rated about 2340, and at 1900 the median ECG offered was about 1700. Also, the rating deviation floor of 40 made each step small.
- Item difficulty above the base 1200 is stretched ×1.32 (`ITEM_SCALE`), so the hardest ECGs reach about 2705. `sample()`
  turns the target back to the unstretched scale before choosing the number of findings. The aim (rating − 168 ± 80)
  is unchanged, by the author's call (aiming closer would narrow the generation and repeat more).
- Glicko-2 RD floor 40 → 60: a perfect answer at 1900 against a 1700 ECG gives +5 (was +2.3).
- Titles compressed so Professor is at 2100. The bands: Nursing student 1300, Medical student 1450, Intern 1550, Resident 1650,
  Fellow 1750, Cardiologist 1850, Electrophysiologist 1975, Professor 2100.
- Simulated single skill from 1500 (rating settles where the average score meets the expected score):

  | Average score | Settles near |
  |---|---|
  | 95% | 2540 |
  | 90% | 2320 |
  | 85% | 2050 |
  | 80% | 1880 |
  | 70% | 1710 |

  Professor needs about 87% sustained. The title uses the mean of the four skills.

## Round 46: RAE without a standing offset; inferior STEMI height

- **RAE P wave.** Before, the enlarged RA's action potential was raised ×2.6 (`vAmp`). While the atria were depolarised,
  the step between that high RA plateau and the normal LA was a standing dipole, through the P wave and into the PR segment.
  In lead I it made a late hump of 1.2 mm (a notched, P-mitrale look), and in II it left a −1.6 mm dip after the P.
  Now the RA keeps the normal action potential, and the extra (`raeGain` − 1)× is summed through lead weights with zero mean
  over the RA (`_raWave`, `_raWbar`, `_raList` in `_ecg`). Like a closed region in the body, the moving wavefront shows
  but a fully depolarised RA adds nothing.

  | RAE | Before | After (`raeGain` 2.2) |
  |---|---|---|
  | P in II | 3.8 mm | 4.0 mm, peaked |
  | P duration | 134 ms | 105–134 ms |
  | Dip after P in II | −1.6 mm | −0.3 to −0.6 mm |
  | Lead I late hump | 1.2 mm | 0.6 mm (normal heart 0.4) |

  BAE: P in II 0.28 mV. LAE and the normal heart are unchanged. Lead I still has the normal heart's small double
  hump (atrial model limitation).
- **Inferior STEMI.** At full strength an RCA occlusion gave 12–15 mm in III (aVL −9 to −10) at 1 h. The inferior wall
  faces the inferior limb leads squarely in this torso. `occlusionInj` scales the early ST/T sources of an occlusion by
  artery family: the injury current (resting rise and plateau drop) and the K-ATP shortening. The LV uses RCA 0.33;
  RV muscle uses ×`occlusionInjRV` 1.8 (≈ 0.6), so RV involvement keeps V1 elevation.

  | 1 h, before → after (mm) | II | III | aVF | aVL |
  |---|---|---|---|---|
  | pRCA | 6.6 → 1.5 | 12.0 → 3.1 | 9.3 → 2.3 | −8.6 → −2.4 |
  | mRCA | 9.7 → 3.5 | 15.3 → 5.6 | 12.5 → 4.6 | −10.4 → −3.9 |
  | dRCA | 9.5 → 3.1 | 14.3 → 4.7 | 11.9 → 3.9 | −9.5 → −3.2 |

  pRCA also shows V1 1.7 mm. Necrosis, Q waves, late T inversion and the time course are unchanged. The fullcheck
  ischaemia lead groups are identical. The reader scores 47/57 (was 46): the acute marginal now reads as a clean inferior STEMI.
  Hyperacute T at pRCA stays under 5 mm, so the training generator no longer asks it there (mid RCA covers it).
  The normal ECG (evalecg) is unchanged.

## training-1 round 15: faster first ECG; vocabulary trimmed

The first ECG took 15–30 s on phones. Profile (Node, 14 scenarios): the main 10 s run was 62% of the time and the twin runs 35%.
The median beat and the blind read were under 3%. AF/flutter/induced tachycardias cost 5–11 s for the strip alone
(the engine: many atrial activations; in AF ~3,000 short-APD atrial cells are summed sample by sample).
- Fail fast: the blind read and every abnormality's criteria now run before any twin, so a rejected scenario costs no twin runs.
- Twins run a 6 s strip (`TWIN_STRIP`): only their median beat is read.
- Flutter and the induced tachycardias settle 1.5 s instead of 4 s (their start-up has already run 3–5 s).
- Two workers where the phone has ≥ 4 cores (`N_WORKERS`). The queued ECGs are made side by side, so the first one shown is
  whichever finishes first. Each worker builds its own heart (~100–150 MB).
- Result: generator time −20% on the same scenarios with the same pass/fail. First ECG in headless Chromium:
  2.9–5.5 s (8 runs), was 5.7–9.8 s.
- Vocabulary: 61 terms that no generated ECG asks or accepts were removed (paced rhythms, electrolytes, MAT, TdP,
  Wellens, Sgarbossa, ...). 51 remain. A term no ECG uses could only ever be marked "not present".
- MAT added back as a training rhythm (it is in the simulator): `mat` w1, rate 105–130, rating 170, link `a=mat`.
  Its four foci are placed in distinct parts of the atria (`matFoci`: high RA near the SVC, low RA near the IVC, LA appendage,
  left inferior pulmonary vein). Random foci often gave P shapes too alike: 1 in 6 strips read as MAT. With the placed foci,
  10 of 12 do. The blind rhythm read must call it MAT (`gateRead`), and the P waves must be visible (≤ 20% hidden).
  No P-wave findings, ectopy or pericarditis with it; QTc not shown. Vocabulary term restored.
  (The simulator's own MAT, opened from the Model link, still picks its foci at random.)

## training-1 round 16: artifacts (a difficulty layer above 1650)

- `artifactLeads(art, seed, n)`: potentials on single electrodes (RA, LA, LL, V1–V6), with the 12 leads formed from them
  as the machine forms them (Einthoven, Goldberger, Wilson's central terminal). RA → I, II, aVR full, aVL/aVF half, V leads a third, not III.
  A V electrode → only its lead. Added to the finished strip after every check: the checks read the clean ECG. The simulator
  never sees artifacts. Not an answer: no vocabulary term, no score.
  - Muscle tremor: 2–4 bursts of 0.6–2 s of a coarse 4–9 Hz shake (size and pace wandering) plus ~15 Hz low-passed muscle noise.
    Slower than mains, as the author asked: the first version, fine EMG noise, looked too much like interference.
  - Baseline wander: breathing (0.15–0.3 Hz) and slower drift on one electrode.
  - Electrical interference: 50 Hz on every electrode, of unequal size, so every lead shows some.
- Maximum strength (`ART_MAX`, level 1), set by the author from galleries of one ECG at rising strength:
  tremor 0.12 mV RMS, wander 1.2 mV peak, mains 0.18 mV peak.
- Who gets them: target ≥ 1482 (rating 1650 − 168). Chance 35% rising to 60% over 800 points. Level 0.25 → 1 over the same span (±0.15).
  One kind, a quarter of the time two (from level 0.5). Electrodes: limb 2 : chest 0.5 each. Not on VF.

  | Player rating | ECGs with artifacts | Mean level |
  |---|---|---|
  | 1650 | 18% (target jitter) | 0.29 |
  | 1950 | 43% | 0.53 |
  | 2300 | 54% | 0.86 |
- Ratings: the stretch drops to `ITEM_SCALE` 1.1 (hardest clean ECG ~2450). Artifacts add `ART_BONUS` 200 × level
  (× 1.25 with two kinds), and the generator takes that share off the target before choosing the number of findings.
  The hardest ECG is 2682 (four findings, tremor + mains at level 1). Simulated settling is unchanged:
  95% → 2600, 90% → 2320, 85% → 2080, 80% → 1860, 70% → 1675. Professor (2100) needs ~86%.

## training-1 round 17: testers' round 3

- Home bar over the keyboard (installed iOS web app, sometimes): `#app` was sized by `100dvh`, which an installed iOS web
  app sometimes reports taller than the screen on a cold start. Now it is pinned to the screen's edges (`position: fixed; inset: 0`).
  The bottom areas keep clear of the home bar themselves, so `#app` adds no bottom padding: when the app did fit, that padding
  had doubled the gap. The bottom area is re-measured on `pageshow` and `visualViewport` resize.
- Complete AV block: the atrial rate was always 72 against the 48/min junctional escape, exactly 3:2, so P waves fell in the
  same two places instead of marching through. The atrial rate is now 60–100, skipping rates within 4% of 1, 1.5, 2 or 2.5×
  the escape (70–74 and 93–99 are skipped).
- Two identical ECGs in a row: the queued ECGs are requested at the same time from the same history (two workers), so both
  could draw the same combination. Now the ECG on screen and the queued ones count as just seen in `adjustments()`, and an
  arriving ECG with the same rhythm family and abnormalities as the one on screen, one in the queue or one of the last two
  answered is dropped and made again (up to 3 times running).
- V6 vs V5 (not fixed; open): V6's chest-lead vector is 0.64 long against V5 1.14 and V4 1.67 (`leadDistExp` 1.5 over 80 → 118 mm),
  and V6 lies ~60° from the T vector. Normal T is V4 6.9, V5 3.8, V6 1.2 mm. After an LAD infarct (48 h) T is V4 −11.9,
  V5 −6.6, V6 −0.7 mm. The heart-vector share (`precordialDipoleW` 0.7–0.8) and `leadDistExp` 0.6–1.0 barely change V6.
  The bundled solved torso has limb fields only, so `chestTorso` falls back. A real fix needs the chest electrodes solved
  on the torso (`tools/torso_v2.py`), then the chest-lead ischaemia patterns revalidated.

## Round 47: post-infarct T inversion trimmed (BANDAGE, not a fix); the V6 problem

**This is a bandage.** Testers saw V6 unlike V5, and giant T inversion after anterior infarcts (V4 −12 to −16 mm at 2–30 days).

**Diagnosis.** Each chest lead is a heart-vector projection plus the electrode's near field. Over a scar it also includes the
cavity window. V3–V5 lie 19–39 mm from the ventricle and V6 77 mm, so V3–V5 follow the tissue under them and V6 follows the
heart vector. V6's dipole vector is short (0.64 against V5 1.14, V4 1.67) and sits ~60° from the T vector. Normal T is
V4/V5/V6 6.9/3.8/1.2 mm. Neither `precordialDipoleW` (0.55 → 0.8) nor `leadDistExp` (1.5 → 0.6) changes V6.

**Solved-torso test.** The chest field re-solved for heartRotation 17 (`export_heart_torso.js` + `ANISO=1 torso_v2.py`, 3 mm,
52 s; Burger triangle I −16°, II 72°, III 104°) and used as the local field (`chestTorso`). The anterior T at 2 days becomes
realistic (V4 −12 → −3 mm), and the normal ECG is unchanged. But V6 is still unlike V5, and the lateral (pLCx) infarct loses its
V5/V6 Q waves. Adopting it means re-tuning the infarct Q/T patterns and revalidating every chest-lead finding: a dedicated round.
The field is not bundled (it would add ~2.8 MB to each page).

**Bandage.**
- `cavityWindowT` 0.25: the cavity window keeps full strength during the QRS (the anterior Q waves) but 0.25 of it from 15 ms
  after the last ventricular activation (40 ms ramp) until the next QRS. Most of the deep anterior T came from the cavity's
  inverted T seen through the scar: without the window, pLAD at 48 h has V4 T −5.5 instead of −11.9.
- `occlusionLate` LAD 0.5: the late APD prolongation (in the infarct and its halo) of LAD occlusions at half strength.

| T at 48 h (mm, V4 / V5) | Before | After |
|---|---|---|
| pLAD | −11.9 / −6.6 | −3.5 / −1.1 |
| mLAD | −15.9 / −7.8 | −6.0 / −2.2 |

pLCx goes from V5/V6 −6.1/−10.9 to −3.7/−6.2. The acute patterns (1 h) and RCA are unchanged. Reader 47/57 as before;
old LAD infarcts no longer read a false "long QT". fullcheck is identical (iErr 4). Training recent/old infarcts pass at every site.

**Still open (the real fix):** V6 vs V5, and the upright giant T in V4–V5 of an inferior (mRCA) infarct at 2–30 days
(V4 +16 mm), both from the chest forward model.

## app-1 round 1: the app shell and module tabs (app phase 1)

The Android app (docs/APP_PLAN.md) starts as one shell page that holds each module in its own frame, so the simulator and
Training keep their phone layouts exactly and the website pages stay as they are.

- **`src/shell.html`** (built by `tools/build.py`): the module tabs and one frame per module. `app/index.html` is a preview that
  frames the website pages (`../index.html?app`, `../training/index.html?app`); `python3 tools/build.py --app` also writes
  `app/www/` (the shell, `simulator.html`, `training.html`) for Capacitor (not in git).
- **Tabs** (dark, Training's colours) sit over the left of the module's own header; the module keeps its buttons on the right.
  The active tab shows its icon and name and comes first; the others follow in a fixed order, icon only on phones and named
  at ≥ 600 px. On a switch each tab slides from where it was (280 ms; none with reduced motion). The app reopens on the
  last module (`localStorage` `ecgApp.module`); a module's frame loads the first time it is opened.
- **`src/inapp.js`** (inlined into both pages): with `?app` inside a frame it sets `html.inapp`, takes the tabs' width
  (`--tabs-w`, the header's left padding) and tells the shell whether the header is showing (whatever covers the top-left
  corner: full-screen views, help, Training's sub-pages hide the tabs; Training home's header is marked `.app-bar`).
- **Simulator in the app:** dark header without the brand, no Training or Install items, no manifest or service worker; while
  hidden it neither simulates nor draws (`ui.offstage`). Shared links point at ecgstudio.app.
- **Training in the app:** no back-to-simulator link or menu item, no page title on home; in the header the mode title
  shortens (ellipsis) and the rating shows without its label. **Model** switches to the Simulator tab on that scenario and
  the Training tab still holds the ECG. Full width on tablets (the tabs need the left edge) until phase 4.
- **Insets:** the frames are inset by the system bars in the shell, so the modules see none.

Checked in Playwright (390×844 and 800×1280): switching, the animation, Model, the tabs hiding over Help/Statistics,
the simulator stopped while hidden, the reopened module; the website pages unchanged (no `html.inapp`, no errors).
Not yet: Android back button, offline fonts, PNG export and sharing in the WebView (phase 7); locked tabs (phase 6).

## app-1 round 2: the author's review of the tabs and Training's header

- **Logo** at the far left of the app header, before the tabs (in the shell).
- **Dark only in the app:** `src/inapp.js` sets `data-theme="dark"` (the simulator's dark theme, whatever the phone's
  setting). The website still follows the phone.
- **Training** (website and app):
  - The header keeps only ‹ (back to Training home) and ⋯: no mode title ("Training", "Daily ECG", ...) and no rating.
  - The rating shows in the result, under the score percentage ("Rating 1518").
  - Home: "Prototype · all unlocked" gone; ⋯ on the home header too (menu without the items about an ECG there);
    "How it works" moved into ⋯ as **Help**; **Statistics** a full-width card under Reviews with a subheading.

## app-1 round 3: Training without a back button; the Android project (app phase 7, first part)

- **Training:** no ‹ button. In the app, tapping the Training tab while it shows returns to Training home; the ⋯ menu has
  Training home (website and app). The result row is as before (score, bar, then "1500+13": the rating before this ECG,
  the change coloured, then the time). The website's Training stays unlocked for testers until the app is published.
- **Android project** (`app/`, Capacitor 8): `com.ecgstudio.app`, "ECG Studio", version 0.1.0; `app/android/` generated by
  `npx cap add android`; icons and splash from `icons/logo` (app/assets, `@capacitor/assets`); dark system bars
  (SystemBars `insetsHandling: css`; the shell reads `--safe-area-inset-*`, falling back to `env()`).
- **Offline fonts:** `build.py --app` copies IBM Plex (from `@fontsource`, `npm install` in app/) to `app/www/fonts` and
  points the pages there instead of Google Fonts.
- **Back button:** the shell asks the showing module; the simulator closes its open layer (menu, sheet, full-screen view,
  help), Training closes its menu, page, full-screen ECG or region picker, else returns home; with nothing to close the app
  goes to the background (`App.minimizeApp`, state kept).
- **Build:** `.github/workflows/android.yml` builds a debug APK on pushes to app-1 (this container cannot download the
  Android SDK). Locally: `cd app && npm install && npm run sync`, then open `app/android` in Android Studio.
- **Sharing in the app:** the WebView has no Web Share, so `src/inapp.js` gives the pages a `navigator.share` that goes
  through the shell (`@capacitor/filesystem` writes image files to the cache, `@capacitor/share` opens the system sheet).
  Covers Save ECG image, Share this scenario, Training's report and daily result.
- **Release:** `app/android/app/build.gradle` signs with the upload key from the environment and takes `VERSION_CODE`;
  the workflow builds the signed AAB when run by hand with "release" (steps for the key: docs/APP_PLAN.md).

## app-1 round 4: Training help as a dialog

Training's help is now a dialog like the simulator's (dimmed page behind, Close at the top right, tap outside to close),
with pages **Train** (the introduction, The ECG, Answering), **Progress** (Scoring, Ratings) and **About** (Other, About
these ECGs). The author's text is unchanged, only regrouped. Opened from ⋯ → Help; Android back and the Training tab close it.
## Lead picker laid out like a 12-lead

The phone's live-lead picker (expanded heart view, tap the lead name) fills its 4×3 grid down the columns, so it reads like
a 12-lead ECG: I/II/III, aVR/aVL/aVF, V1–V3, V4–V6 (it went along the rows: I, II, III, aVR on the top row).
## Privacy policy page

`privacy/index.html` (https://ecgstudio.app/privacy/): the privacy policy for the website and the Android app, needed by
Google Play. No personal data is collected; progress stays on the device; sharing only when the user chooses; purchases
through Google Play; GitHub Pages and Google Fonts see visitors' technical data. Contact: tlioudevelop@gmail.com.

## Join the alpha (website)

The Android app is in closed testing, so the website now recruits testers instead of offering itself as an installable app:
- **Join the alpha** opens the testers' Google Group (https://groups.google.com/g/ecgstudio) in a new tab: in the phone's
  ⋯ menu (last item, in place of Install app) and in the desktop header (in place of Install app).
- The **Training** item is gone from the phone's ⋯ menu; ecgstudio.app/training stays online, unlinked.
- No web-app manifest or install prompts any more; the service worker stays, so the website still works offline once visited.

## Round 48: generator fixes (WAP/MAT, sinus pause, sinus tachycardia combinations)

From the audit of discarded training ECGs (docs/GEN_EXCLUSIONS.md on app-1).

- **WAP/MAT.** The rhythm is now "WAP/MAT" in the simulator (it starts at the current rate; the slider sets it; the
  interpretation says wandering atrial pacemaker below 100/min). Training draws 70–130/min: the key is `wap` below 100,
  `mat` above, both accepted at 95–105 (new vocabulary term "Wandering atrial pacemaker"). The gate is the engine's
  own record, not the blind rhythm read (which took some MAT strips for AF or irregular sinus tachycardia): at least three
  different atrial foci fired in the strip (the MAT driver now logs each firing in `fireLog`), P waves visible.
- **Sinus pause.** Not a timing bug: the junctional escape (48/min, 1.25 s) fired inside the 2.6 s pause, so in slower
  hearts the RR check failed, and the ECGs that passed had an unannounced escape beat. Now both kinds are generated
  (`rec.pauseEscape`): with the escape (a narrow beat without a P inside the pause; "Junctional escape beat" is a new,
  optional finding) or a pure pause (`setBlock('SAN', 'pause', { escape: false })` keeps the junctional pacemaker silent
  too). Checked on the sinus P–P interval; a retrograde P inside an escape QRS no longer counts as a hidden P.
- **Sinus tachycardia** may now carry first-degree AV block, WPW, LBBB or RBBB; SVT (and sinus rhythm) is accepted as the
  rhythm, P waves may be half hidden, and the PR for those findings comes from the engine (the reader's PR is unreliable
  with the P on the T). The blind read's RAE and long PR at sinus tachycardia, WPW's pseudo-infarct Q waves (optional) and
  LBBB's discordant ST elevation are no longer counted as extra findings.
- Audit (seeds 11–13, 60 each): 127/180 → 140/180 kept. WAP/MAT 6/8 (P hidden with infarcts the rest); sinus pause and
  the new sinus tachycardia combinations pass. Reader 47/57 as before.

## Round 49: chest-lead ST-T from the solved torso (V4–V6); Round 47's LAD bandage removed

The V6 problem (V6 unrelated to V5) and the post-infarct T depth, with a solved-torso chest field.

- **Solve.** `node tools/export_heart_torso.js heart.json` + `ANISO=1 python3 tools/torso_v2.py heart.json tv17.json 3` (needs
  `pip install scipy pyamg`; 61 s). Its LA/LL fields are identical to the bundled `src/torso_limb.json`; the V3–V6 fields are
  now bundled with them (plus `chestScale`, the V2-normalised chest scale of that solve, since V2 is not shipped).
  `torso_limb.json` 0.93 → 2.8 MB.
- **Every lead from the torso (`fullTorso`) was tried and not adopted:** V5–V6 alike (correlation 0.99) and a natural T
  progression, but a poor R progression (small R in V4, then a tall R in V5), small QRS, and the anterior and lateral infarct
  Q waves lost (the cavity-window electrode is skipped on that path). `chestTorso` (torso near field for the whole beat):
  iErr 4 → 11 for the same reason.
- **Adopted: `chestTorsoT`.** The QRS of every chest lead stays as it was (blend + cavity window: R progression and Q waves
  unchanged); the ST-T of **V4–V6** comes from the solved torso (electrode − Wilson terminal, without the cavity window),
  ramped in from 40 ms after the last ventricular activation over 80 ms. Separate torso electrodes (`torsoTE`), so the QRS
  path is untouched. V1–V3 keep the blend: with the torso T, Brugada's coved ST read as STEMI (V1–V2), and V3 turned
  upright after an LAD infarct (the solved field's V3 sits on that boundary).
- **Bandage removed:** `occlusionLate` LAD 0.5 → 1. (`cavityWindowT` 0.25 stays for the blend part, so V1–V3 only.)
- Results (normal; T V4/V5/V6, mm): 6.9/3.8/1.2 → 4.9/3.6/2.0; V5–V6 correlation 0.79 → 0.90. Mid LAD 48 h: T V4 −6.0 → −5.9
  with the bandage gone, V5 −2.2 → −2.1, now inverted V2–V5 in the ischaemia audit. Proximal LCx 48 h V6 T −6.2 → −3.0.
  Acute STE smaller in V4 (mid LAD 7.6 → 6.0 mm).
- Validation: reader 47/57 (pLCx 1 h partial → pass, acute marginal 1 h pass → partial), fullcheck iErr 4 (unchanged),
  Brugada passes. Training audit (seeds 11–13): 140 → 134/180, almost all hyperacute T now under 10 mm in V4 (Round 50
  reworks the hyperacute T).
- Still open: the tall upright T in V3–V5 after an inferior (RCA) infarct at 2–30 days (V4 11.6 mm) is unchanged by the
  torso field: it is in the repolarisation model, not the forward model.

## Round 50: ischaemia engine (the author's exclusion list)

- **Hyperacute T, single and broad (was biphasic).** The K-ATP effect of the first minutes is now a smaller APD shortening
  (`ischApdShort` 0.45 → 0.35) plus a sloping plateau in the ischaemic zone (`ischPlateauDrop` 0.25: the T rises from the
  ST), and the RCA's injury scale (0.33, Round 46, for ST height) no longer shrinks it below `ischKatpFloor` 0.7. At 15 min:
  mid RCA II/III/aVF 8.0/9.9/8.7 mm, single-peaked (III was a small down-up wave); mid LAD V3/V4 11.0/9.2. With LAFB the
  anterior T stays single (the "M"-shaped T that excluded fascicular blocks is gone). Inferior ST at 1 h: III 3.8 (proximal)
  and 5.7 mm (mid RCA), within Round 46's target.
- **V4 at half on the torso ST-T** (`chestTorsoTLead` [0, 0, 0, 0.5, 1, 1]): with V4 fully on the solved torso the hyperacute
  T in V4 was no taller than normal (the solved field sees the anterior wall's regional change weakly).
- **Narrowing (subendocardial ischaemia):** `stenosisGlobal` 0.3: the rest of the LV inner wall shares 0.3 of the culprit's
  severity (demand). Proximal LAD narrowing raised III/aVF (the mirror of its deep I/aVL depression); now diffuse ST
  depression with ST elevation in aVR (2.5–3.5 mm) and slightly V1, as taught ("ST depression does not localise"). Mid-LAD
  narrowing now reaches ≥ 1 mm and is used in Training.
- **Hypertrophy with acute ischaemia:** `ischHypComp` 1 divides the injury current by the hypertrophy source gain. LVH + mid
  LAD STEMI ST V3 9.4 → 6.5 mm (normal heart 6.3); LVH + mid RCA III 9.3 → 6.7 mm at J+20 (normal 5.0); the hyperacute floor is compensated too.
- **Inferior infarct T waves:** `occlusionLate` RCA 1 → 0.1. After an RCA infarct, III/aVF inverted by 17–23 mm and aVL/I
  rose 13–18 mm from 12 h to 30 days (live site too): the late APD prolongation over a wall that faces the limb leads squarely.
  Now III ≈ −10 (≈ −7 mm on paper), aVF −6. Still open: the dead region alone leaves aVL/I ≈ +9 mm and V3–V4 ≈ 10 mm (the
  normal T is a small residue of large opposing sources; removing a large territory unbalances it).
- **Training generator:** hyperacute T with fascicular blocks and at the proximal RCA; LVH/RVH with STEMI and narrowing
  (not with hyperacute T: LVH's tall right-precordial T mimics it); RBBB with old/recent infarcts and narrowing (not with
  hyperacute T or pericarditis); LAFB with acute STEMI anywhere and LPFB with LAD/circumflex infarcts (an old/recent inferior
  infarct with LAFB or LPFB stays out: its Q waves mask the block, as in real ECGs); Q waves and T inversion count lead III
  beside aVF or II (4th UDMI); new infarct sites LM, OM1, OM2, distal RCA, PDA (distal circumflex: old infarcts only).
  Not used: distal LAD (inferior ST elevation only), acute marginal (inferior pattern), distal circumflex STEMI (V6 only).
- Validation: reader 47/57 (unchanged per scenario except acute marginal 30 d reads differently, still pass), fullcheck iErr 4,
  hypertrophy presets unchanged. Training audit (seeds 11–13): 138/180 with the wider mix.

## Round 51: electrolytes and hypothermia

`Sim.setElectrolyte(key, level)`; Conditions panel: **Electrolytes** (Hyperkalemia mild/severe, Hypokalemia, Hypocalcemia,
Hypercalcemia) and **Temperature** (Hypothermia: the sinus rate drops to 45/min when it is turned on above 50). Each comes from
its cellular effect:

| Condition | Model | Result (normal: QRS 77, QT 313, PR 140, T II/V3 5.9/5.4 mm, 127 ms wide) |
|---|---|---|
| Hyperkalemia, mild | repolarisation width × 0.5, APD × 0.85, APD gradient × 1.3 | T II/V3 11.9/10.8 mm, 70 ms wide (peaked), QT 289 |
| Hyperkalemia, severe | + ventricular conduction / 2.6, atrial / 1.8, atrial AP amplitude 0.4 | QRS 127, PR 176, P in II 2.5 → 0.9 mm |
| Hypokalemia | repolarisation width × 1.2, 18% of it left to a slow terminal tail 230 ms later (reduced IK1/IKr), plateau sag +0.05 | flat T (V3 3.7 mm), U wave V3 1.6 mm (about 40% of the T; 32% made it as tall as the T: too tall, the author) |
| Hypocalcemia | APD × 1.45 (plateau) | QT 427, T unchanged |
| Hypercalcemia | APD × 0.75 | QT 250, short ST |
| Hypothermia | epicardial notch-and-dome (amplitude 0.5, delayed dome, as Brugada's but over the whole epicardium), APD × 1.3, conduction / 1.25 | J (Osborn) waves, QT 454 at 45/min, PR 165, QRS 83 |

- **The repolarisation kernel.** Most cells repolarise through one shared shape (the convolution kernel built from `repWVent`);
  per-cell `repW` only reached cells on the exact path. Electrolytes now rebuild the ventricular kernel (width, and the
  hypokalaemic tail). Fixed on the way: a plateau slope of 0.05 + 0.05 rounded to 0.1000000015 in Float32 and sent every cell
  down the exact path (threshold now 0.1 + 1e-6).
- **Simulator:** interpretation lines for each pattern, Learn text (features and pitfalls), links (`hyperK=mild|severe`,
  `s=hypoK,hypoCa,hyperCa,hypothermia`).
- **Training:** findings Hyperkalemia (mild and severe, one answer), Hypokalemia, Hypocalcemia (QTc ≥ 460), Hypercalcemia
  (QTc ≤ 370), Hypothermia (sinus bradycardia only); one per ECG, not with ischaemia, pericarditis, Brugada, non-specific ST-T,
  WPW, bundle branch block or hypertrophy. The blind read's LBBB/IVCD in severe hyperkalemia (optional IVCD) and STEMI in
  hypothermia (J waves) are not counted as extra findings. Audit: 8 of 10 electrolyte ECGs kept in a random mix.
- Validation: reader 47/57 and fullcheck iErr 4, unchanged.

## Round 52: Wellens and STEMI in LBBB (Sgarbossa); de Winter dropped (too rare, the author)

- **Wellens** (`Sim.setWellens('A'|'B')`; Conditions → **Ischemia patterns**). A critical proximal LAD lesion that reperfused
  before the muscle died: no necrosis, no Q waves, ST at baseline. The anterior wall (the mid-LAD territory; with the proximal
  LAD's territory the high lateral wall also inverted I/aVL and made II/aVF tall) keeps prolonged action potentials, most in
  the outer wall (`wellensEndo` 0.1 inner share): type A × (1 + 0.65·severity) gives the biphasic T (up, then down) in V2–V3;
  type B × (1 + 1.2·severity) deep symmetric T inversion V2–V5 with normal limb leads. A heart condition rather than an
  insult, so the occlusion tools (time slider, ischemia list) are untouched. Interpretation line, Learn text, link `wellens=A|B`.
- **STEMI in LBBB.** Training allows LBBB with an acute STEMI; its finding is "STEMI in LBBB (Sgarbossa)", checked by the
  Smith-modified criteria on the median beat: concordant ST elevation ≥ 1 mm, concordant ST depression ≥ 1 mm in V1–V3, or
  discordant ST elevation ≥ 1 mm and ≥ 25% of the S. LBBB alone meets none (largest discordant ratio 4%, V3); proximal and
  mid LAD meet the discordant criterion (27–65%), RCA the concordant elevation in II/III/aVF, circumflex the concordant
  V1–V3 depression. The simulator reads the same criteria when LBBB and an occlusion are both present (and no longer lists
  Q/QS waves, lost R waves or T inversion in LBBB). Learn text "STEMI in LBBB: Sgarbossa criteria".
- Training: Wellens types A and B (not with flutter, fascicular blocks, bundle branch blocks, hypertrophy, WPW, electrolytes).
- Validation: reader 47/57, fullcheck iErr 4. Audit (seeds 13–14): 91/120 kept, including LBBB + STEMI at the proximal LAD and OM1.

## Round 53: torsades de pointes; LBBB + STEMI answered separately; hypothermia under "Other"

- **Torsades de pointes** (`startArrhythmia('tdp')`; Rhythm list, Ventricular; link `a=tdp`). One ventricular focus at
  `tdpCl` 230 ms (±8%, about 260/min) whose site moves a step every beat along a loop over the LV epicardium: once around the
  ventricle (rotational UVC −π → π) while swinging between apex and base (apicobasal 0.12–0.72), `tdpSteps` 16 beats per
  turn. The activation direction turns through a full circle, so the QRS grows, shrinks and changes polarity in spindles in
  every lead. Sustained until a shock or another rhythm (AV node blocked as in VT/VF). Interpretation line (no axis or QT
  chip while the axis turns), Learn text (long QT causes, magnesium/pacing), Shock offered. Training rhythm "Torsades de
  pointes" (synonyms TdP, polymorphic VT).
- **LBBB + STEMI in Training** (the author): LBBB and ST elevation are two separate answers, as any other combination; the ST
  elevation's region is the artery's (any territory the criteria flag accepted). The Sgarbossa criteria (Round 52) stay the
  gate for whether the STEMI is visible; "Sgarbossa" is a synonym of ST elevation; the separate term is removed.
- **Hypothermia** moved from "Temperature" to the **Other** heading of the Conditions panel.
- Validation: reader 47/57, `tools/arrhythmia.js` identical.

## Round 54: touch and view fixes, report form, advanced findings in Training

Simulator (`src/app.js`, `src/template.html`):
- **Phone layout from the first paint**: a small script inside `#app` sets `body.m`/`body.ml` before the large scripts are
  parsed (the desktop layout no longer flashes first).
- **Coronary taps**: single tap/click narrows, double tap/click occludes; the same gesture again removes the marker, the
  other converts it. **One marker per region** (`regionNode`: left main, proximal/mid/distal LAD, LCx, RCA by
  `segmentName`, and each side branch); the marker sits at the region's start (distal LAD and RCA: the Training/validation
  site), so a tap anywhere in the region acts on it. On a busy page a late second tap turns the narrowing just made into
  what the double tap means (`ischPress`). On phones these taps work in the Ischemia tab (the hold gestures are removed).
- **Two-finger gestures**: pinch, pan (`enablePan`, screen-space) and twist (`initTwist`: the new `g3.world` group, heart
  and lead vectors, turns about the line of sight). Any view preset clears the twist and pan.
- **Tabs choose the view**: Ischemia → external, Blocks → four-chamber cut (desktop and phone).
- **Lead vectors** shorter (limb 72/64 mm, chest 70 mm, measured chest ×0.65) with the camera at 480 instead of 720.
- **Conduction system see-through**: a faint copy drawn over tissue, so the left bundle under the septum's cut face shows
  (the pick tubes already ignored tissue).
- Lead vectors are removed from the scene on a heart rebuild (an older set no longer stays behind).
- Resources: added Rautaharju 2009 (ST-T/QT), de Zwaan/Wellens 1982, Sgarbossa 1996, Wang 2003, Diercks 2004, Osborn 1953,
  Dessertenne 1966, Drew 2010, McCord 1998.

Training (`src/training_gen.js`, `src/training.js`):
- VT, TdP and VF carry no artifact (they never took abnormalities).
- Tremor duration varies: a quarter of strips shake throughout (slowly swelling), the rest 1–4 bursts of 0.4–3.5 s, each
  of its own strength.
- The electrolytes and Wellens are rarer (`ABN_W` 0.15–0.35; TdP w 0.3): in 20 000 sampled ECGs each now appears about as
  often as atrial enlargement or less.
- **Advanced findings** (`adv`, `ADV = 1700`): Wellens, hypothermia, and the STEMI in LBBB (Sgarbossa). Below 1700 in the
  finding's skill they appear but are not asked: shown as a dotted "advanced" chip, credited (+5%) when named.
- Problem reports: with `reportForm` set in `site.json` (a Google Form prefill link ending in `entry.<id>=`), the report
  opens that form filled in, so no address is shown; without it the share sheet/clipboard as before.
- Home: the Reviews subheading is "ECGs you missed"; the 1–35 day schedule is in Help (Other).
- Validation: engine unchanged; `tools/trainlive.js 40 3` runs, VT/TdP/VF alone in 20 000 samples.
- Follow-up (the author): the phone's first tip reads "Double tap the ECG to expand it, or double tap the empty space beside
  the model to expand the 3D view."; the ischemia stage description under "Time since onset" is hidden (`#ischStage`);
  VT, torsades and VF carry artifacts again; hypo- and hypercalcemia are advanced findings (1700); the report form is set.
- **What is on, outside its tab** (the author): on phones (site and app) a neutral count badge on the Blocks, Ischemia and
  Conditions tabs (`updateBadges`); on desktop a "Conditions" line under the view name lists the active conditions (up to
  three, then "+N"; most do not change the model) and opens the Conditions tab. Option names keep their abbreviations'
  capitals ("wide QRS, flat P (K > 7)", `lowFirst`).

## Round 55: phone taps by location again; one tap removes a marker; Help close button as Training's

- Bug (the author): Round 54 made phone taps act on the arteries only while Ischemia was the chosen tab; with the sheet
  closed that mode was invisible (taps meant for an artery made PVCs, taps meant for PVCs said "tap a coronary artery").
- Back to no mode, as before Round 54 (the author's call): what a tap does depends only on where it lands, from any tab.
  A tap on or within a fingertip of a coronary artery (`arteryAt`: a vessel hit on the visible side, or the nearest vessel
  on screen within 30 px on phones / 20 px with a mouse, among those within 30 mm of the tapped surface) acts on the
  artery: one tap narrows, a double tap occludes. Elsewhere on the muscle, taps stimulate (bursts as before). An artery
  tap no longer opens the Ischemia sheet (the time scrubber shows on the heart; opening the tab would move the view).
  Desktop works the same way (the author): a click on the sinus node (any view) or the conduction system (cut view) opens
  the block choice, on or near an artery narrows/occludes, elsewhere on the muscle stimulates, whatever tab is open; the
  Help sentence "The open tab also decides what a click on the heart does" is corrected to say so.
- A marker in the region: **one tap removes it**, narrowing or occlusion; a double tap turns a narrowing into an
  occlusion (and removes an occlusion).
- The Help dialog's Close button matches Training's (14 px, 8 px radius, raised background `--raised`); the control
  panel's ✕ is unchanged.
- Help → About (phones and app): limitations updated (marginal-branch pattern, apical infarct's inferior Q, deep
  post-infarct T in V3–V5, hyperkalemia T base, torsades).

## Round 56: the mobile website matches the app

- `app-1` merged into `milestone-1` (earlier than planned in docs/APP_PLAN.md, at the author's request), so the website's
  phone pages and /training run the same code as the app; the Android project (`app/`) comes along (no secrets in it).
- **Phones are dark only**, on the website as in the app (`data-theme="dark"` from the first paint, and in `setMode`);
  desktop still follows the system setting.
- **Training on the website**: the logo at the left of its headers, where the app shell puts it; the "Back to the ECG
  Studio simulator" card is gone (as in the app); the ⋯ menu keeps the link to the simulator. No module tabs on the
  website, so Training stays unlinked (ecgstudio.app/training).
- **ecgstudio.app/app/** is the app shell as a web page (module tabs, both modules; `noindex`, unlinked): the app's exact
  look on a phone browser, for trying changes without building an APK. A branch can be tried before it is merged at
  `https://raw.githack.com/quickcardboard/ecgstudio/<branch>/app/index.html`.

## Round 57: only what is drawn under the finger counts

- Bug (the author): in the four-chamber cut, taps on the LBB and RBB narrowed an artery on phones. Two causes: the phone
  checked arteries before the conduction system (Round 54 ordering), and the artery search accepted vessels out of
  sight (the posterior descending and distal RCA behind the cut face, within 30 px on screen).
- Fix: a tap acts on what is drawn where it lands, in either view (no view restriction). Order: the conduction system
  (cut view, drawn see-through over the tissue; the sinus node marker in both views), then a coronary artery or marker
  **in sight** (`inSight`: not cut away, and no tissue or cut face in front of it, with 3 mm slack; `arteryAt` takes the
  nearest in-sight vessel within 30 px on phones / 20 px with a mouse), then the muscle. Desktop and phones alike.
- Phones: the conduction segment is the one nearest the finger on screen (`conductionAt`), before the fat touch tubes,
  which overlap where the left bundle divides (an LBB tap could hit the anterior fascicle's tube first).
- Checked: in the four-chamber cut, taps along the LBB, RBB, fascicles and His block them (none reach an artery); in the
  outside view a tap on the LAD narrows it.

## Round 58: the interactive tutorial (app)

The author's answers to the open questions in docs/TUTORIAL_PLAN.md: Training's step walks through answering one ECG;
the app only for now (tried at ecgstudio.app/app/); keep both the artery and the conduction steps.

- **`src/tutorial.js`** (inlined into the simulator and Training by `tools/build.py`): a dim with a ringed cut-out over the
  target and a one-line card ("3 / 7", Skip; Next after 6 s on the same instruction, and Next does the step for the
  user). Steps watch for their result, not for a particular tap, so the user's own route counts.
- **Simulator (steps 1–6):** welcome; drag to turn the heart (≥ 25°); tap the ringed muscle (a spot in sight, away from the
  arteries and the sinus node) → PVC (or PAC) explained with the ECG ringed; double tap the ringed mid LAD (outside view,
  from the chest) → the strip moves to V1–V3, anterior STEMI; the four-chamber cut opens (ischemia cleared), tap the
  ringed left bundle → V4–V6, LBBB; double tap the ECG for all 12 leads and back.
- **Step 7 (app shell):** the simulator asks the shell to ring the Training tab (`tour` messages: `prep`, `ring`, `end`);
  tapping it hands over to Training, and the simulator goes back to the Reset state (sinus 72/min, no abnormalities) and
  the view it had. Training walks through one fixed ECG, prepared in the background from the start of the tour:
  sinus rhythm at 75/min with a mid-LAD STEMI (`TOUR_RECIPE`; key: Sinus rhythm + ST elevation, anterior). Typing "si",
  Sinus rhythm, "st", ST elevation, Anterior, Done, Submit, the result, then "Replay it any time: Simulator → Help →
  Tutorial". The `tutorial` mode is not rated and leaves no history, review or streak.
- **When:** the first open of the simulator in the app (and ecgstudio.app/app/) on a phone held upright, not opened on a
  scenario link; `localStorage` `ecgstudio.tour` is set when it starts. The first-open phone tip is not shown then.
  Afterwards: a **Tutorial** button beside Close in the simulator's Help (app, phone layout only). The website and
  desktop have no tutorial.
- Simulator hooks for it: `ECGStudioApp.tour` (events `ectopic`, `ischemia`, `blocks`, `layout`; target finders
  `muscleSpot`, `arterySpot`, `conductionSpot`; view, reset and the same actions as the gestures).
- Checked (Playwright, Pixel 7, `app/index.html` over http): the whole tour by touch, by Next alone, Skip mid-way (the heart
  resets), the Help replay, and the website on a phone (no tutorial; the tip still shows). Training history stays empty.
- Follow-up (the author): every card is numbered, 1–12 in the app (1–6 simulator, 7 the Training tab, 8 rhythm,
  9 finding, 10 leads, 11 submit, 12 result), instead of Training staying on "7 / 7". All the text is in `TEXT` at the top
  of `src/tutorial.js`.
- Follow-up (the author): left bundle taps often stepped the AV block instead (phones; also a mouse in the phone layout).
  The model's left bundle trunk is 3 points just below the AV node, and its tap area was a sliver under the AV node's.
  Now the AV node and His are one tap target (they already shared one AV-block cycle), with a smaller reach (×0.75 of the
  22 px fingertip), and the left bundle reaches ×1.7 (`CS_REACH` in `conductionAt`). In the four-chamber cut on a Pixel 7:
  left bundle area 57 → 182 grid cells, AV node + His 201 → 113; taps up to 12 px off the tutorial's ring never reach the
  AV node. Desktop (the block menu on the tube that is hit) is unchanged.
- Follow-up (the author): the tutorial text is the author's own (`TEXT`). Step 10 (lead groups): the card sits at the
  bottom, below the list (compact, its buttons on its header line), and the page is not dimmed, so the ECG stays clear to
  swipe and tap. Help (app): more room between the Tutorial and Close buttons and the page tabs.

## Round 59: the loading heart

- `src/loader.js` (inlined with `src/inapp.js` into the simulator and Training): the app's voxel heart (the 9-wide
  upright mark of `tools/logo/iso.js`, same colours, its wavefront one voxel thicker) drawn live on a canvas. Each cycle
  (2.1 s) the depolarisation wave flows down from the upper-left lobe and the heart returns to resting pink, then it
  spins once about its vertical axis with a small overshoot and hop. Reduced motion: the wave only. Any element with
  `data-ecg-loader="<px>"` gets it; it pauses while hidden.
- It replaces the spinner on the simulator's start-up screen (Building the heart) and on Training's ECG loading screen.
- Training's loading text: "Recording the ECG…" (was "Preparing the (next) ECG…"); the line "Simulating the heart and
  checking the reading" is removed.
- Follow-up (the author): the turn is one even 360° (ease in and out over 0.55 s, no overshoot), with a higher hop
  (2.2 voxels) and a small bounce on landing; one cycle is 2.04 s (wave 1.0 s, turn 0.55 s, landing 0.24 s, pause
  0.25 s). `ECGLoader.at` draws a fixed moment of the cycle (for recording frames).
- Follow-up (the author): the turn starts at 0.52 s, while the heart is still repolarising (frame 15 at 25 fps), and the
  next beat starts as soon as the landing bounce ends: one cycle is 1.31 s, with no pause.

## Round 60: the left atrial appendage cap in tissue colour

- The author asked about a fifth "pulmonary vein": it is the left atrial appendage, which the source mesh (Rodero et al.)
  trims and caps; `tools/build_anatomy.py` puts that cap with the vessel caps (label 11, lilac). In the 3D view
  (`buildSurfaces`) the cap's faces, those near the `LAA` landmark (within 4 mm of its plane and 1.6 × its radius), are
  now drawn as left atrial tissue: live activation colours, and a tap there stimulates the atrium. The four pulmonary
  veins, the SVC and the IVC stay lilac. Anatomy, model and ECG unchanged.
- Follow-up: a drawn appendage pouch was tried and dropped (it looked wrong). Instead, the ridge the trimmed appendage
  left is smoothed (`smoothLAA`, 3D view only): the left atrial wall and the cap within 1.9 cap radii of the opening relax
  into a smooth patch (full strength within 1.15 radii, fading to none at the edge, which is held); points shared with
  any other structure stay, and copies of a point in different meshes move together, so the cut view's caps stay
  closed. Tissue grid, model and ECG unchanged.
- Follow-up (the author): a lilac piece was left beside the smoothed opening: each opening is a disc and a short stub wall
  (separate pieces of the surface), and part of the appendage's stub lay outside the band taken as its cap. Now every
  piece whose centre is nearest the LAA landmark (of the openings' landmarks) is drawn as atrial tissue; only the
  in-plane faces are smoothed, and the rest of the stub (much of it inside the heart; smoothing pulled it out through
  the surface) stays where it is.

## Round 61: tester reports (Training)

From the problem-report form (7 reports, 2026-11-10; one "all good"):
- **PR shown at fast rates** (WPW at 122/min shown as PR 400; first-degree block at 125/min shown as PR 182, which
  contradicted the key): with sinus tachycardia and a block or pre-excitation the P sits on the previous T, so the gate
  already took the PR from the engine (76 and 242 ms), but the measurement chip and the PR caliper showed the reader's.
  Now both show the engine's PR whenever the gate uses it.
- **Findings present but not in the key** cost points: lateral ST depression (1.3–3.2 mm, LVH strain) with LVH and a
  recent inferior infarct; Q waves of 41–42 ms in III and aVF (qR of the right axis) with RVH. Now ST depression, Q waves
  and T inversion that meet the generator's own criteria on the median beat (`stdLeads`, `qLeads`, `twiLeads`) are
  accepted as also true, with a line naming the leads (the right-axis qR is called that, "not an infarct"). Not in
  LBBB or ventricular rhythms.
- **Infarct wall in words:** the Q-wave lines name the wall from the territories the Q waves reach (`wallName`): a second
  obtuse marginal infarct with Q waves in II, III, aVF, V5, V6 is an "old inferolateral infarct" (was "old lateral").
- Kept: atrial flutter with RVH, "inferior Q present": II, III and aVF have no Q (0 ms); the negative flutter wave
  before each QRS most likely looked like one. Old OM2 infarct, "no lateral Q in I": right (none in I); V5–V6 carry it.
  The tall T in V2–V4 there (up to 8 mm) is the known post-infarct T limitation.

## Round 62: premium, first step (behind a switch)

The author's model (docs/PREMIUM_PLAN.md): the simulator and a rated daily ECG free; Training $9.99 one-time; future
modules as add-ons. This round: the locked states, the unlock page and the rated daily ECG, behind a switch that is off
by default (`?premium=1` turns it on for a device), and a stand-in purchase that unlocks the device. Billing next.
- Follow-up (the author): the premium wording is the author's (unlock page: "Maximize your ECG training", …). Statistics is
  locked for free users (they see the rating and title on Training's home), the skill buttons show no ratings while
  locked, and the unlock page shows the logo. The Statistics card reads "Your ratings, statistics, and review recent
  ECGs". The last 5 ECGs in Statistics open their result page again (`openPast`: rebuilt from the recipe, with the
  answer given then and the rating change then; Done returns to Statistics). The history now keeps each ECG's recipe
  and answer; older entries are not linked.

## Round 63: Google Play billing

`@capgo/native-purchases` in the app; the shell owns purchases and tells the modules what the account owns (local
prices included); Training buys and restores through it; debug builds own everything (a debug-only marker file);
`site.json` `"premium"` turns the lock on for everyone. Tested with a stand-in for Google Play in the shell (buy,
cancel, owned elsewhere, debug build). Details and the Play Console steps: docs/PREMIUM_PLAN.md.
- Premium on for everyone (`site.json` `"premium": true`, the author's request), before the next release build. Fixed
  first: without Google Play (the website's /app copy) Training fell back to the preview's stand-in purchase, so one tap
  unlocked it there; now only `?premium=1` previews have the stand-in, and elsewhere the unlock button opens the store page.

## Round 64: tablets

- **Which layout:** phones and 7" tablets (narrower than 744 px when upright) keep the phone layouts. Tablets held upright
  (744 px and wider, the iPad mini up) get the tablet layouts below; tablets held sideways get the desktop simulator and
  the sideways Training layout.
- **Simulator, upright** (`MQ_TAB`, `body.t`, touch screens): the phone layout, with the full 12-lead sheet and a lead II
  rhythm strip in the ECG pane (the desktop canvas `#cecg`) instead of one lead group; no group swiping or 5 s button; the
  heart pane 50%. Double tap still opens the full screen view.
- **Training** (`tabletMode`, `body.tabp` upright / `body.tabl` sideways 900 × 560 and up): one 3 × 4 sheet with a lead II
  rhythm strip (no pages, no swiping; the author asked for no 6 × 2 format), lead groups tapped on the sheet. Upright:
  the ECG above, the answer and a keyboard at most 720 px wide below; the bottom area keeps the typing view's height so
  the ECG does not change size. Sideways: the ECG on the left, a panel (360–420 px) on the right with the answer and
  suggestions at the top and the keyboard at the bottom; the lead groups and the result use the whole panel. Chips and
  suggestions wrap on tablets. Home and the other pages: a 720 px column.
- **Tutorial on tablets** (upright): the three sentences about swiping or expanding the ECG have tablet versions
  (`fullEcgTablet`, `typeSinusTablet`, `anteriorTablet`). Its ring finder now retries at once while no spot is found
  (after a drag the heart can still be coasting).
- Checked (Playwright, touch): 600×960 (phone layout), 768×1024, 800×1280, 820×1180, 1024×768, 1180×820, 1280×800; the
  whole tutorial on a Pixel 7 and on 820×1180.
- Follow-up (the author: "not polished"): sideways, the answer panel is built from the bottom up with no gap: the keyboard
  (larger keys), the field and Submit above it, the suggestions as a list right above the field (the best six), and a
  "Your answer" card filling the top (with the four answering steps while it is empty; it shrinks to fit while the lead
  groups are chosen). Training home sideways is a two-column dashboard: the stats across the top; the daily ECG and a
  large Train card on the left; Reviews, Statistics and the skills on the right. The phase is on the body (`ph-answer`,
  `ph-region`, `ph-result`) for these layouts.
- Left-handed option (the author): ⋯ → "Keyboard on the left" / "Keyboard on the right" (shown only on a tablet held
  sideways) swaps the answer panel and the ECG (`body.lefty`), remembered on the device (`ecgTraining.hand`).

## Round 65: tablet polish, privacy page, small things

- **Tablets held sideways** (the desktop layout on a touch screen): finger taps on the heart follow the phone's rules (the
  conduction segment nearest the finger, blocks set at once, bursts); mouse clicks are unchanged. A double tap on the
  ECG gives it the whole width (`ecgmax`, the heart hidden; double tap or back to return). Controls are finger-sized
  (about 40 px) on touch screens. Upright tablets: the control sheet is centred, at most 680 px wide. Full screen on
  tablets stays the sideways ECG (the author: an upright one only adds empty space).
- **Tutorial on tablets held sideways:** it starts there too (touch, 900 px and wider), and Help → Tutorial is offered.
  Its card sits in the half away from what it points at; step 6 uses the whole-width ECG. Checked end to end at
  1180×820.
- **Privacy page** (11 November 2026): problem reports by Google Form; purchases through Google Play, restore, and what
  is remembered on the device; the app's only network use is Google Play's purchase service.
- **Small things:** the desktop Help's Conditions line and the website description name the newest findings (electrolyte
  disturbances, hypothermia, Wellens' pattern); the store listing draft (`docs/PLAY_LISTING.md`) covers the newest
  findings, the tutorial, the daily ECG and the Training purchase, tablets, and the forms for in-app purchases; tablet
  listing screenshots were made (2560×1600, 1600×2560). The simulator's view bar fades at its right edge when there is
  more to scroll.

## Round 66: tester reports (Training) and the author's list

Training reports (10, 11–12 November), each rebuilt from its recipe and measured:
- **Q waves that nobody sees** (second obtuse marginal and distal circumflex infarcts, "no significant Q in V5", "Q only
  in V6"): V5's q was 31–32 ms and 1.2–1.3 mm, the inferior ones 29 ms. A Q-wave lead now needs a QS, a Q of 40 ms or more,
  or one of 30 ms or more that is at least 2 mm deep (V2–V3 unchanged: 20 ms or QS). Those items are now rejected.
- **T inversion asked in the wrong territory** (recent left main infarct: T inversion in I, aVL, V5, V6 and only V4 of the
  anterior pair, asked as anterior): the territory asked is now one where the inversion shows in at least two of the
  territory's own leads (`terrStrong`), the site's own first, else the one with the most.
- **"This is not Mobitz I"** (Mobitz I with a proximal RCA STEMI read blind as sinus bradycardia with first-degree block):
  Mobitz I now needs the blind rhythm read (`gateRead`).
- Kept: "anterior/lateral ST depression too" with subendocardial ischemia from the proximal RCA (V4–V5 −0.5 mm, below the
  1 mm threshold); "inferior ST depression is true" with the left main infarct (J-point depression with an upsloping ST,
  ST at J+80 above baseline). "V5 to V6 transition looks odd" (recent mid LAD): the chest-lead model limitation.
- **Repeats** ("why so many duplicate ECGs?"): the history keeps each infarct's artery (`site:…`), and an artery seen
  recently is drawn less often (as for rhythms and findings).

The author's list:
- **New rhythms:** ectopic atrial rhythm (62–95/min) and atrial tachycardia (112–150/min), rare (weights 0.7, 0.6): a low
  right-atrial focus 38 mm from the AV node (`lowAtrialCell`; at 30 mm the short PR read as WPW, at 45 mm the P turned
  upright), PR ~145 ms, P inverted in II, III, aVF; gated on the blind read. Vocabulary: "Ectopic atrial rhythm" (EAR, low
  atrial rhythm, …), "Atrial tachycardia" (AT, focal atrial tachycardia, …). Note: the item's simulator link uses the
  simulator's own ectopic focus (25 mm), whose PR is shorter.
- **Less WPW:** the WPW pattern's weight 1.5 → 0.6, orthodromic AVRT 1.5 → 0.8 (missed findings still come back more).
- **2:1 AV block** is no chip of its own: answered as Mobitz II ("2:1 …" synonyms), its line saying why.
- **Extreme axis deviation** ("EAD", northwest axis, …): accepted as also true when the axis is beyond −90° (to ±180°).
- **Initials:** a term of several words is found by its initials ("sp" → Sinus pause; the name's own initials before a
  synonym's).
- **Blocks and Ischemia tabs** only change the cut (cut open / outside); the heart keeps its rotation. Help: "Blocks:
  opens the cut view".
- **Result chip cut off** (Pixel 8): the result's scrolling area clipped the selected chip's outline; it has 4 px room now.
- **⋯ off screen on narrow phones** (below ~370 px, or a large system font): the open module tab shows its icon only there.
- **A past ECG from Statistics** no longer shows the answer field and keyboard while it is rebuilt (phase `wait`).
- **LPFB voltages too large** (to do, engine): R in III 3.4 mV (34 mm) by `tools/fascsearch.js`; textbook about 1–2 mV.

## Round 67: engine round, part 1 (fascicles, post-infarct T): findings, nothing adopted yet

- **Fascicle search** (app config, solved torso). LPFB R III 34 mm / II 31 mm; LAFB S III 30 mm, R aVL 22.5 mm, QS V2–V4
  (read LVH + old anterior MI). Territory parameters barely move them. Voltage falls to ~18–19 mm only with `cvPurkinje` 2.5,
  `purkCrossSlow` 1.2, `fascConnectFrac` 0.9, but the axes go to −28° / +74° (criteria fail). `septalTerrHalf` 0.6 removes
  the LAFB V2–V3 QS but reader 47 → 44/57 (pericarditis read old inferior MI, old inferior MIs read LVH, distal LCx 30 d
  read LAFB; LAFB still read old anterior MI); fullcheck iErr 4 → 3. Not adopted. Root cause: the normal axis (~+12°) needs
  a very large late force to reach the LPFB axis.
- **Post-infarct T after a mid-RCA occlusion** (T mm, normal → 720 h): I 5.1 → 9.0, aVL 2.4 → 10.6, III 1.5 → −12.2,
  aVF 3.3 → −7.7, V3 5.4 → 11.2, V4 6.1 → 10.3. Regional decomposition (230–330 ms): the change is the loss of the dead
  inferior, septal, apical and inferior-RV T forces (III: inferior +0.43 → 0.04, apex +0.23 → 0.01, RV +0.18 → −0.10,
  septum +0.18 → −0.03 mV); anterior and lateral are unchanged and are left uncancelled. Not the cause: `occlusionLate`
  (RCA 0 gives −10.5), `scarWindow`, `cavityWindow`, `ischUncouple`, `ischFrontMax`, a torso with liver and spine
  (`ORGANS=1`: III −10.6). A weaker transmural gradient (`apdVentEndoExtra` 55) shrinks normal and infarct T alike.
- **Infarct size options (off):** `occlusionBorderMm` and `occlusionDeadS` per artery family. RCA border 25 mm / dead
  threshold 0.7 halves the infarct (8687 → 4729 cells), Q III −13 → −6.3 mm, but T III only −12.2 → −9.2, aVL 10.6 → 8.9.

## Round 67, part 2: chest-lead solve (ST-T share of the solved torso); cavityWindowT bandage removed

- A full torso solve (all nine electrodes, `export_heart_torso.js` + `ANISO=1 torso_v2.py`, 57 s) reproduces the bundled
  LA/LL/V3–V6 fields exactly, so V1/V2 could be tried.
- **V1–V2 from the torso: not adopted.** Brugada gets a hump at J+80 in V2 (st40 0.31 → st80 0.40 mV) and reads STEMI
  septal+anterior (reader 46/57, 2 wrong); at 0.3–0.5 of the torso it passes only on V1, by 0.01 mV. V1–V2 do not depend
  on `cavityWindowT` (mid LAD 48 h V2 −5.2 / −5.3 mm either way), so they stay on the blend.
- **V3 from the torso alone** stays upright after an LAD infarct (mid LAD 48 h +4.5 mm between −2.7 in V2 and −5.8 in V4);
  at half weight the progression is smooth (−5.3 / −6.8 / −8.3).
- **Adopted:** `chestTorsoTLead` [0, 0, 0.5, 0.75, 1, 1] (was [0, 0, 0, 0.5, 1, 1]) and `cavityWindowT` 1 (was 0.25, the
  Round 47 bandage). V4 at 0.5 without the bandage gave −10.9 mm at 48 h; at 1, the hyperacute T fell 9.6 → 6.4 mm.
- Results, T mm (before → after): normal V3/V4 5.4/6.1 → 5.3/5.6; mid LAD 1 h V3/V4 11.8/9.6 → 10.3/8.0; mid LAD 48 h
  V3/V4 −9.1/−8.0 → −6.8/−8.3; 30 d −8.0/−7.7 → −6.4/−8.6; distal LAD 48 h V3/V4 −5.8/−6.5 → −4.0/−6.6. QRS unchanged.
- Validation: reader 47/57 (proximal LCx 1 h partial → pass; acute marginal 1 h pass → partial on a borderline poor R
  progression); fullcheck iErr 4, axErr 5.13 (identical lead groups); stcheck unchanged; evalecg only T V4 0.59 → 0.49.
  Training audit (seeds 11–13, 60 each): 137 → 134/180: non-specific ST-T twice (V3 T no longer flat in some seeds), one
  mid-LAD hyperacute T under the "tall" criterion.

## Round 67, part 3: repolarisation refit; fascicles and heart orientation (investigation)

**Repolarisation refit (adopted).** New fit tool (scratch, described here): T height per lead for normal, mid RCA 48 h and
720 h, mid LAD 48 h and proximal LCx 48 h, scored against textbook ranges (normal T I 2–4.5, II 2–5.5, aVL 0.3–2.5,
V5 2.2–5.5, V6 1.5–4 mm …; old inferior MI III −0.5 to −5, I/aVL ≤ 5–5.5 mm; anterior and lateral inversion), plus QTc
380–440. ~6 s per candidate; grids of 192 + 200 + 108 over `apdVentEndoExtra`, `apdVentApexExtra`, `electrotonicK`,
`apdRVoffset` and `occlusionLate.RCA`.
- Adopted: `apdVentEndoExtra` 85 → **40**, `apdVentApexExtra` 20 → **−15** (base longer than apex, as measured),
  `electrotonicK` 1.4 → **1.0**. Score 178 → 0.2. A smaller transmural gradient shrinks each wall's T force, so the T no
  longer comes from the cancellation of large opposing forces, and an infarct no longer unmasks them.
- `occlusionLate` RCA 0.1 is still needed (0.5: score 75; 1: 637).
- Results, T mm (before → after): normal I/II/aVL/V5/V6 5.1/5.7/2.4/3.7/2.0 → 2.4/4.9/0.1/2.1/1.1; mid RCA 30 d I 9.0 → 4.7,
  aVL 10.6 → 4.9, III −12.2 → −5.0, aVF −7.7 → −2.7, V3 11.2 → 7.0; mid LAD 48 h V2–V4 −5.3/−6.8/−8.3 → about the same;
  proximal LCx 48 h V5/V6 −2.4/−3.1 → −2.6/−3.1. Normal T axis 26° → 56°, QTc 414 → 395.
- Validation: reader 47/57 (unchanged count; pLAD 30 d no longer "long QT"; old inferior MIs lose the "T inversion" read,
  their III T is −5 mm, aVF −2.7); fullcheck iErr 4, axErr 5.13 → 5.07; LVH strain T V6 −0.62 → −0.36 mV (still read LVH
  with T inversion), RVH V2 T −0.43 → −0.15 mV; VF faster (V rate 52 → 143 in the 4 s strip); Training audit (seeds 11–13)
  134 → **139/180**.
- `tools/rhythmread.js`: complete AV block also when the P waves march through at > 1.3× the QRS rate with no fixed PR
  and as many found as QRS complexes (sinus 72 against a 48/min escape is an exact 3:2: every third P hides in the T). The
  junctional-escape scenario had passed on a spurious extra P.

**Fascicles (investigation; nothing adopted).**
- Heart orientation, every combination of tilt (`heartRotation` 10–35), pitch (`heartPitch` −30…+5) and yaw (`heartYaw`
  −5…28), 54 orientations, each with its own solved torso (~1 min). Pitch and yaw move the normal axis far more than tilt
  (tilt 17→35 at pitch −10/yaw 8: 13° → 32°; pitch −22/yaw 20 at tilt 17: 66°). Tilt 17 / pitch −22 / yaw 12–20: normal
  52–66°, LAFB −46…−65° (S III 23–25, R aVL 15–18 mm at Kors-calibrated gain), LPFB 93–94°. The full reader there
  (gain scaled to the same calibration): 30–33/57, fullcheck iErr 6–8: inferior STEMI invisible at 1 h (the RCA injury
  scale was fitted for the inferior wall facing the leads squarely), poor R progression in most ECGs, old LAD infarcts read
  LPFB. Adopting an orientation needs the ischaemia scales, chest blend and R progression refitted with it.
- LPFB R III stays 37–55 mm (calibrated) at every orientation, at `sigmaRatio` 4 with `brody` 0 (which brings the RBBB
  axis from −60° to ~0° but takes LAFB's deviation away), with liver and spine in the torso (44 mm) and with arms and legs
  in the torso (lead III 3.2× lead I: worse). Slower Purkinje spread (`cvPurkinje` 0.9–1.2) worsens everything (normal
  axis −32…−66°).
- Mechanism (lead III, regional decomposition): in a normal beat the anterior wall gives −0.75 mV and the inferior wall
  +0.68 mV at 20–25 ms, cancelling; with LPFB the anterior force runs alone (q in III), then the inferior wall, septum and
  apex fire together unopposed (+1.7 mV at 40 ms and rising). QRS only 8 ms wider than normal. The voltage is the axis
  deviation itself; it falls only with the deviation.
- LAFB pseudo-infarct (QS V2–V4) at every orientation and fibre ratio tried.

## Round 67, part 4: heart-orientation round (candidate found, not adopted) and the fascicular blocks

Tools (scratch, described for reproduction): a parallel blind reader over the 40 single-beat scenarios (4 processes,
~25 s), a chest R/S scorer, and a fascicle scorer (normal/LAFB/LPFB at app gain: axes, q durations in I/aVL and
II/aVF, R aVL, S III, R III, r V2–V3, the blind read).

**Orientation candidate** (tilt 17, `heartPitch` −22, `heartYaw` 12; torso re-solved: `node tools/export_heart_torso.js
h.json '{"heartRotation":17,"heartPitch":-22,"heartYaw":12}'` + `ANISO=1 python3 tools/torso_v2.py h.json tv.json 3`,
packed as `src/torso_limb.json`, chestScale 1.8854): `ecgGain` 0.01108, `precordialGain` 0.8, `precordialDipoleW` 0.62,
`precordialDipoleGain` 2.2, `dowerChest` 0.8, `atrialFrontalRot` 45, `atrialLimbGain` 2.15, `occlusionInj` LCx 1.2 /
RCA 0.6, `chestTorsoTGain` 1.4, `occlusionBorderMm` { LAD: 18 }.
- Normal axis +48 to +54°, T axis +39° (concordant), LAFB −48°, LPFB 94°, RVH 148°, P in II 0.23 mV, LAE notched.
- Reader 46/57 (current 47), fullcheck iErr 4 (old apical infarct no longer shows inferior Q; new: PDA ST in V1–V2,
  proximal LCx without Q in aVL), chest R V1–V6 2.7/4.5/4.6/3.5/8.7/8.0 mm.
- **Training audit 113/180** (current 139): not adopted. The remaining misses are the fascicular ones below plus right-
  axis reads (LPFB/RVH) after large anterior and lateral infarcts.

**Fascicular blocks: not fixed by any parameter.** At the candidate orientation the axes and the LAFB limb voltages are
textbook (S III 16–19, R aVL 12–13 mm), but:
- the initial forces last too long: LAFB q in I/aVL 32–39 ms (read old high-lateral MI), LPFB and RBBB q in II/aVF
  30–33 ms (read old inferior MI). Even an LAFB with no axis shift (`purkCrossSlow` 1, `cvPurkinje` 2.8) keeps a 29 ms q
  in aVL: once the LAF is cut, the anterolateral wall is reached ~30–35 ms after QRS onset (real: ~15–20 ms).
- LPFB R III stays 31–35 mm (textbook ~10–20).
- Screened without effect on those: `purkCrossSlow` 1–3, `cvPurkinje` 1.8–2.8, `fascConnectFrac` 0.3–0.6,
  `purkCrossApexZ` 0/0.4, `purkLinkR` 3.2–6, fascicle terminals (`lafZ`, `lpfZ`, `lpfPhi`, `lsfZ`, `lsfPhi`),
  orientation (54 solved torsos), `sigmaRatio` 4, `brody` 0, a q measured against the PR segment.
- `septalTerrHalf` 0.3–0.6 (the left septal fascicle's own mid-septal territory) restores the early septal force in
  LAFB (r V2 0.7 → 2–3.7 mm: the anterior QS goes), but not the long q in I/aVL.
- Next step is structural: the Purkinje network's reach into a blocked division (anastomoses at the paraseptal
  break-through sites, so the blocked territory starts at ~15–20 ms and the deviation comes from the terminal forces).

## Round 68 (started): Purkinje anastomoses for the fascicular blocks

New options (defaults keep the old behaviour): `purkCrossFastPhi` ([[phi, halfWidth], …]: bands of rotational UVC where
links between fascicle territories are not slowed by `purkCrossSlow`) and `lsfTie` (the division whose block takes the
septal fascicle; 'LPF' as before, null: neither). First screen at the 48° candidate (`src/variants/48normalaxis.json`,
fascicle scorer at app gain):
- `septalTerrHalf` 0.3 + `lsfTie` null + fast bands at both territory boundaries ([[0.56, 0.3], [−1.54, 0.3]]):
  LPFB R III 35 → 18 mm, inferior q 31 → 28 ms, no old-MI read, but axis 94 → 78°; LAFB −49°, r V2 0.7 → 3.1 mm
  (no anterior QS), q I/aVL 33/39 → 30/33 ms (still read old high-lateral MI); normal axis 54 → 32°.
- Moving the LAF/LPF boundary (`lpfTerrHi` 0.56–1.2, `lpfTerrLo` −1.54…−2.3) changes little: the early r in aVL comes
  from the LAF's own breakthrough on the anterolateral wall, which LAFB removes, not from the paraseptal edge.
- **Fixed in the 48° variant** (`src/variants/48normalaxis.json`): `septalTerrHalf` 0.3, `purkCrossFastPhi`
  [[0.56, 0.3], [−1.8, 0.15]], `purkCrossSlow` 4.5, `cvPurkinje` 2.1, `lsfZ` 0.35, `lsfPhi` −0.2, `lpfApexZ` 0.35,
  `fascConnectFrac` 0.35, `lpfZ` 0.25, `rvCvMul` 0.8 (the septal fascicle stays tied to the LPF). Fascicle scorer at app
  gain: LAFB −49°, q I/aVL 28/32 ms, r V2 3 mm, read "LAFB, poor R progression" (no old MI, no LVH); LPFB 92°, q II 27 ms,
  read LPFB (R III still ~34 mm: untied or slowed septal fibres give 18–26 mm but an axis of 79–88°); RBBB QRS 122 ms, read
  RBBB; complete His block: ventricular escape 120 ms. Reader 44/57 (11 partial; live 47/57), fullcheck iErr 6 (LAFB −43°
  at fullcheck's calibrated gain), Training audit 113 → **126/180** (live 139). Remaining: inferior q read as old MI in
  pericarditis and RVH, "LVH" after old inferior MIs (aVL R ≥ 11 mm with the axis swung left), right-axis reads after large
  lateral infarcts.
- `pmjRetroRV` 55 widened RBBB but split the late RV activation off the QRS (a quiet gap): the readers measured 68–78 ms.
- **Reader fix** (`tools/reader.js`, `tools/rhythmread.js`, also used by Training's generator): the QRS goes on past a
  pause of up to 25 ms when activity at QRS speed (≥ 20% of peak spatial velocity) resumes; a slow late activation had
  been cut off (the His-block escape, 125 ms in the simulation, read 67 ms). Live model unchanged: reader 47/57, fullcheck
  iErr 4, Training audit 139/180.
- New options: `lsfTieDelay` (>0: the parent division's block slows the septal fascicle instead of cutting it),
  `ventEscapeFrac` (position of the ventricular escape along the LPF; null: the muscle under the idioventricular Purkinje
  node). The RVH preset's RV speed is now relative to the default (`rvCvMul` × 0.8).
- **LAFB precordial pattern** (the author: a small r in V1–V4, no septal q there; q in V5–V6 is lateral and fine).
  Variant now `septalTerrHalf` 0.45, `lsfPhi` 0.3, `purkCrossFastPhi` [[0.7, 0.3], [−1.8, 0.15]]: LAFB −47°, r V1–V4
  2.6/3.6/3.1/1.8 mm, q in aVL −1 mm, read "LAFB" alone (no MI, no LVH, no poor R progression); LPFB 93°; RBBB 123 ms;
  normal axis 34° (was 40–48°). Left: a small q in V4 (17 ms, −0.7 mm) in every setting tried. Brody 0 removes the V5–V6 q
  but also the r in V1–V3 (QS); the fascicles' apical extension (`fascApexZ`) adds no anterior initial force.
- **Reader:** Q measured against the level at QRS onset (the PR segment, as in the Minnesota code), not the TP baseline:
  RVH in the variant no longer reads old inferior MI. Live: Training audit 140/180 (139), single-beat reads unchanged.
- **Not fixed by** infarct size (`occlusionBorderMm` / `occlusionDeadS` for RCA and LCx: no change in the 30-day reads) or
  the fibre ratio (`sigmaRatio` < 10 removes the LAFB deviation; aVL R after a mid-RCA infarct stays 15–16 mm). The LPFB
  R III stays 32–34 mm with a correct read; pericarditis's inferior q is a reader onset effect (the smaller QRS moves the
  detected onset ~6 ms earlier; the normal inferior q is ~29 ms from the true onset).
- **"LVH" after old inferior MIs** (aVL R 13–16 mm at 30 days): infarct size is the lever, but no setting fixes it
  without losing inferior Q elsewhere. `occlusionBorderMm`/`occlusionDeadS` for the RCA also shrink the acute injury
  (proximal RCA loses its inferior STEMI at 1 h). New option `occlusionMarginMm` (per family; off): a rim of the
  territory, in mm from its edge, survives (scar only; the 1-hour injury is unchanged). RCA 5 mm: mid RCA aVL R 16 → 9.3 mm,
  Q III 46 ms / −9 mm, no LVH read; but proximal RCA's q in II falls to 28 ms and the thin PDA territory loses its Q at any
  rim (3 mm: q II 26 ms). RCA 4 mm on the 26 infarct scenarios: 20.5 → 20.5 (proximal RCA fixed, PDA lost).
- Small q waves below the infarct criteria are acceptable (the author): LAFB's V4 q (17 ms, −0.7 mm) stays.
- **Reader changes** (the author): LVH by **Sokolow-Lyon only** (S V1 + R V5/V6 ≥ 3.5 mV; Cornell and R aVL ≥ 1.1 mV
  dropped) in `tools/reader.js`, Training's criteria (`src/training_gen.js`) and the simulator's interpretation and LVH card
  (`src/app.js`); **LPFB and RVH are not called with an old lateral MI** (Q in I+aVL or V5+V6; lateral MI is a textbook cause
  of right axis deviation and its posterolateral tall R in V1 is not RVH); the QRS-pause bridge needs ≥ 20% of peak spatial
  velocity (12% swallowed AVNRT's retrograde P: QRS 122 ms, read VT). Live model: reader 50/57 (score 53), fullcheck iErr 4,
  Training audit 139/180.
- **LPFB R wave** (the author: the most noticeable). Orientation alone does not change it (R III 30–34 mm at every solved
  orientation, normal axis 22–75°): the LPFB axis and R III move together. Slowing the septal fascicle with the LPF block
  (`lsfTieDelay`) trades them: untied 82–87° / 19–24 mm, ×1.5 89–91° / 25–29 mm, ×2 ~92° / ~30 mm. Variant now tilt 24 /
  pitch −15 / yaw 20 (its own solved torso), `lsfTieDelay` 1.8, `ecgGain` 0.01176, `atrialLimbGain` 2.0, `occlusionInj`
  RCA 0.8 / LCx 2.0: LPFB 91°, R III ~28 mm (was 34), read LPFB; LAFB −57°; RBBB 126 ms. Reader 50/57 (score 52.5; live 53),
  but fullcheck iErr 10 (proximal LCx loses its lateral ST and Q, mid LAD adds high-lateral ST, PDA V1–V2 ST) and Training
  audit 116/180 (previous variant 126, live 139).

## Round 68, part 2: textbook scorecard (tools/scorecard.js)

66 fixed checks against textbook ranges (ACC/AHA/HRS 2009, 4th UDMI, Goldberger, Chou), read from the model's
measurements and not from the reader's verdicts; ~1 min per model. Generous ranges: a miss means clearly not textbook.

| | live | 48° preview |
|---|---|---|
| normal | 16/17 (R V4 = R V3) | 16/17 (R V5 6.8 mm) |
| LAFB | 3/8 (q aVL 34 ms −6.5 mm, S III 30, R aVL 22.5, QS V1–V3) | **8/8** |
| LPFB | 3/6 (R III 34, inferior q 30–32 ms) | 4/6 (R III 28, R II/aVF 26–27) |
| LBBB | 5/5 | 3/5 (axis 100°, small r in I) |
| RBBB | 3/5 (axis −57°, inferior q 27 ms) | 3/5 (axis −53°) |
| LVH, RVH | 8/8 | 8/8 |
| mid LAD 1 h / 30 d | 5/5 | 4/5 (axis 99° at 30 d) |
| mid RCA 1 h / 30 d | 6/8 (Q III −12.6, R aVL 11.7) | 6/8 (Q III −19, R aVL 15.9) |
| proximal LCx 1 h / 30 d | 4/4 | 4/4 |
| **total** | **53/66** | **56/66** |

The misses left in both: the fascicular block voltages (LPFB), the RBBB superior axis (a known limitation since
rebuild-1), and the size of the inferior infarct's Q and its aVL R.

## Round 68, part 3: scorecard-driven search (conduction system, orientation, infarct layer)

All steps judged by `tools/scorecard.js` (the 41 block/normal checks per candidate, ~15 s), then the full suites.
- RBBB's superior axis: weaker RV sources help steadily (`rvSourceGain` 1 → 0.75: −53 → −34°) but do not reach −30°;
  an earlier right-septal Purkinje (`rbbSeptalDelay` 10) fixes LBBB in the preview (5/5) but costs LAFB and LPFB.
- Joint random search (120 candidates: the solved orientations × RV source, right-septal delay, septal-fascicle slowing,
  septal territory, Purkinje speed and cross-territory slowing): plateau at 35/41 (preview 34). The same four misses in
  every candidate: LPFB R III 26–31 mm, RBBB axis −34 … −53°, LBBB swinging right (96–100°) wherever the fascicular
  blocks work, RBBB inferior q 30–33 ms. This is the limit of the present conduction system.
- Infarct layer on the best candidate: LCx injury 2.6 drops beats (discarded); an RCA rim (3–5 mm) gives the textbook
  Q III size (scorecard infarcts 14 → 16/17) but costs the reader 4 (the smaller inferior Q is no longer read).
- Best candidate in full: scorecard 56/66 (= preview), reader 44/57 (preview 50), fullcheck iErr 10, Training audit
  107/180 (preview 116): not adopted. Best scorecard: the deployed preview, 56/66; live 53/66.

## Round 68, part 4: ischaemia-first orientation (the 48° preview updated)

The author's priorities: ischaemia detection first; LAFB/LPFB acceptable; bundle-branch axes low priority. Quick checks:
the infarct lead groups of fullcheck alone (scratch copy, 13 s, reproduces fullcheck's iErr exactly) and the block
scorecard subset (15 s).
- Injury scales and the chest dipole weight at the yaw-20 preview: iErr 10 → 8 at best; its misses (mid-LAD high-lateral
  ST, proximal-LCx lateral Q, PDA V1–V2 ST) follow the orientation.
- All 55 solved orientations scored on both: the apex swung far left (yaw 20) costs infarct localisation; yaw ≤ 12
  restores it (tilt 10 / pitch −15 / yaw 12: iErr 3; tilt 17 / −15 / 12: iErr 4), but LPFB stops at 85–89°. Yaw 16
  (solved for tilt 10/17/24): iErr 5–8.
- Adopted for the preview: tilt 17 / pitch −15 / yaw 12, `ecgGain` 0.01167, `purkCrossSlow` 6, `purkCrossFastPhi`
  [[0.7, 0.3], [−1.8, 0.05]], `lsfTieDelay` 2.2 (the rest as part 3).

| | live | preview (yaw 20) | **preview (yaw 12)** |
|---|---|---|---|
| scorecard | 53/66 | 56/66 | **57/66** |
| blind reader | 50/57 | 50/57 | 47/57 |
| infarct lead groups (fullcheck iErr) | 4 | 10 | **4** |
| Training audit | 139/180 | 116/180 | 131/180 |

Its misses: LPFB 89° (reads normal, 1° short; R III 29.5 mm), LAFB's 30 ms q in V5–V6 (read old low-lateral MI, 1 ms
over), RBBB axis −51°, mid-RCA 30 d Q III −20.5 mm and R aVL 16 mm, distal-LCx 30 d lateral Q.
- Near-misses: `lsfTieDelay` 2.2 → 3.0 takes LPFB to 91° (reads LPFB; R III 31.8 mm). LAFB's V5–V6 q stays at 30 ms
  under every LAF-side setting (terminal, anterior band, Purkinje speed; the author accepts it as a lateral q).
  Preview scorecard 57 → **59/66** (live 53). Infarct lead groups unchanged (the setting acts only with an LPF block).
- Misses by distance from textbook: mid-RCA 30 d Q III −20.5 mm (limit −12: +71%), LPFB R III 31.8 mm (≤ 20: +59%;
  II/aVF 28–30), mid-RCA 30 d R aVL 16 mm (< 11: +45%), RBBB inferior q 40 ms in aVF (< 30) and axis −51° (21° outside;
  low priority), LAFB V5–V6 q 30 ms (1 ms; accepted). Not on the scorecard: PDA ST in V1–V2, distal-LCx 30 d lateral Q,
  distal-LAD Q in V2 (live too).
- **LPFB deviation beyond 91°** (the author: more than 90). Septal-fascicle slowing saturates at 92°. A wider LPF
  territory (`lpfTerrLo` −2.5 … −3.0) with cross-territory slowing 9–15 reaches 93–97° (R III 25–29 mm) but moves the
  normal axis to 14–20°, brings LAFB's q in aVL back to 31 ms and raises the infarct lead-group errors 4 → 6 (proximal
  LCx gains inferior Q): the territory decides which fascicle activates which wall in the normal beat too. With infarct
  localisation held at live's level, LPFB stops at 91–92° in this model. Not changed.
- **No infarct-criteria Q in the blocks** (the author: a small q is fine, one that meets the old-infarct criteria is
  not). LAFB's V5–V6 q (30 ms) went with `brody` 2 → 1 (gain recalibrated ×1.054 to keep the normal QRS, `atrialLimbGain`
  2.0 → 1.897 to keep the P wave): LAFB 8/8 on the scorecard, reads "LAFB, poor R progression"; LPFB 92°, reads LPFB.
- **Rhythm reader** (also Training's): complexes are aligned to the median beat (best match within ±30 ms) before the
  shape-consistency measure (a wide slurred escape had its fastest point land elsewhere in two of five beats: 0.21
  correlation, read VF); VF also needs little isoelectric time (iso < 0.4; VF ~0.1, a slow escape ~0.8). Live: rhythm
  reads 16/17 (unchanged), Training audit 139/180 (unchanged).
- Preview now: scorecard **59/66** (live 53), reader 47/57 (live 50), infarct lead groups iErr 4 (= live), Training audit
  131/180 (live 139). Remaining Q that meets infarct criteria: pericarditis's inferior q (the reader's onset effect), the
  RBBB QS in aVF.

## Round 68, part 5: reader work (the author: optimise the reader first)

- **Regular narrow tachycardia without visible P** (the author): SVT, atrial flutter and AVNRT are all correct answers.
  Training: AVNRT accepts SVT/flutter, AVRT accepts SVT/flutter/AVNRT; the flutter recipe's rate range is 60–150/min,
  so faster draws come out as **2:1 flutter** (~145–160/min, flutter waves hidden in the QRS/T), keyed as atrial flutter
  with SVT and AVNRT accepted and its own teaching line; a "T inversion" read is excused in flutter (the waves deform the
  T). Validation reader: the 2:1 flutter, AVNRT and AVRT scenarios accept any of these reads (`expect.rhythm` may be a
  list). Rhythm reads 17/17 in both models; Training audit unchanged (live 139/180, preview 131/180), flutter 4/4.
- Tried and reverted: Q duration from each lead's own departure (Minnesota per-lead onset) instead of the global QRS
  onset. It removes pericarditis's inferior "old MI" in the preview, but every old inferior infarct in the live model
  loses its Q read (single-beat 37 → 31: the inferior leads sit flat a few ms before the Q); standardisation statements
  measure from the global onset in simultaneous 12-lead recordings.

## Round 68, part 6: circumflex localisation in the preview; Mobitz I in the rhythm reader

- **Preview, circumflex.** `precordialDipoleW` 0.62 → 0.4 (less heart-vector spread into V3–V4: the marginal-branch
  1-hour ST no longer reads anterior for OM2 and AM); `cavityWindow` 0.45 → 0.8 and `scarWindow` 0.5 → 0.8 (the old
  distal-LCx and OM2 infarcts now show their lateral Q). The LCx injury scale (1.3–2.0) made no difference.
  Preview: reader 48 → **53/57** (live 51), infarct lead groups iErr 4 → **1** (live 4), scorecard 59 → 58/66 (normal R V5
  6.1 mm; mid-RCA 30 d Q III −23, R aVL 17.6 mm; LAFB's V1–V3 r 1.3–2 mm counted near-QS), Training audit 130/180.
- **Rhythm reader, Mobitz I read as AF** (Training rejections in both models): one hidden P left 12 P waves for 10 QRS,
  under the 1.25 dissociation ratio, and the irregular branch fell through to AF. P waves marching at a regular rate
  (P–P variation < 0.1) with more P than QRS and a P before ≥ 80% of the QRS now mean AV block. Training audit: live
  139 → **143/180**, preview 130 → **134/180**; rhythm reads 17/17.
- Non-specific ST-T (both models: 2–3 of 8 builds show the flat T): flattening the transmural gradient no longer
  flattens the T after the Round 67 refit; pulling the whole APD spread toward the mean in the patches made it worse
  (T inversion next to them, 0/8). Left open.

## Round 68, part 7: reader scoring for left main; old mid-RCA infarct size; normal R in V5 (preview)

- Reader scoring: poor R progression is allowed after a left-main infarct, as after the LAD (the whole LAD territory).
- New option `occlusionScarWindow` (per family; overrides `scarWindow` for that artery's scar). The preview's scar window
  0.8 (for the lateral Q of the circumflex scars) had made the old inferior infarcts larger (mid RCA 30 d Q III −23 mm,
  R aVL 17.6). RCA: scar window 0 (a silent scar) with a 2 mm salvaged rim (`occlusionMarginMm` RCA 2): Q III and R aVL
  within textbook, every RCA-family read kept (a 3 mm rim loses PDA's Q).
- Normal R V5 6.1 → ≥ 7 mm: `precordialGain` 0.8 → 1.0. That pushed PDA's V1–V2 ST over the line; `occlusionInj` RCA
  0.8 → 0.65 and `occlusionInjRV` 1.8 → 0.8 bring it back (and the acute marginal's anterior spill goes).
- Preview: scorecard **61/66** (live 53), reader **55/57** (live 51), infarct lead groups iErr **1** (live 4), Training
  audit 137/180 (live 143). Left: LPFB R III 31 mm, RBBB axis and aVF QS, mid-RCA 30 d T III −5.3 mm (limit −5), proximal
  LCx 30 d extra inferior Q, OM1 1 h anterior ST.

## Round 68, part 8: Training yield (both models)

Rejection reasons compared between the live model and the preview (the audit's own logs; note the 180-item audit has a
noise of about ±6 items, so the reasons, not small totals, are the signal).
- **Non-specific ST-T, no flat T**: since the Round 67 refit the T is less transmural, so the patch flattening was too
  weak. `nssttGrad` 1 → 1.5: 8/8 test builds in both models (live 3/8, preview 2/8 before; ≥ 2 overshoots into T
  inversion).
- **Left-main narrowing read as LPFB** (preview) / poor R progression (live): the subendocardial insult carried the
  occlusion's QRS effects (amplitude drop, slowing), swinging the QRS axis by 60–80° (preview 24 → 105°, live 13 → 75°).
  New `subendoQRS` 0.3 (share of those QRS effects in subendocardial ischaemia): axis 39° / 17°. The narrowings' ST
  depression partly came from that amplitude drop, so `stenosisSev` LCx 0.55 → 0.8 and RCA 0.17 → 0.45 restore it
  (8/8 narrowing builds over eight sites in both models).
- Result: Training audit live 143 → **144/180**, preview 137 → **148/180**; reader live 52/57, preview 55/57; infarct
  lead groups live iErr 4, preview 1; stcheck unchanged. Common to both and left: hyperacute mid-LAD T not tall enough,
  old distal-LCx/OM2 Q in the inferior leads, LAFB losing its axis beside a left-main infarct.

## Round 69: the Round 68 model becomes the live model

The 48° preview's settings are now the engine defaults and its solved torso (heartRotation 17, heartPitch −15,
heartYaw 12) is `src/torso_limb.json`. The previous defaults and torso are the variant `src/variants/oldmodel.json` +
`src/variants/torso_oldmodel.json`, built to `app-oldmodel/` (ecgstudio.app/app-oldmodel); `app-48normalaxis/`
redirects to /app.

Changed defaults (old → new): `heartPitch` −10 → −15, `heartYaw` 8 → 12, `ecgGain` 0.01348 → 0.0123,
`precordialGain` 0.66 → 1, `precordialDipoleW` 0.55 → 0.4, `precordialDipoleGain` 1.7 → 2.2, `dowerChest` 0.5 → 0.8,
`atrialFrontalRot` 30 → 45, `atrialLimbGain` 1.85 → 1.897, `chestTorsoTGain` 1 → 1.4, `occlusionInj` LCx 1 → 2,
RCA 0.33 → 0.65, `occlusionInjRV` 1.8 → 0.8, `occlusionBorderMm` { LAD: 18 }, `occlusionScarWindow` { RCA: 0 },
`occlusionMarginMm` { RCA: 2 }, `cavityWindow` 0.45 → 0.8, `scarWindow` 0.5 → 0.8, `brody` 2 → 1, `septalTerrHalf`
0 → 0.45, `purkCrossFastPhi` [[0.7, 0.3], [−1.8, 0.05]], `purkCrossSlow` 3 → 6, `cvPurkinje` 1.8 → 2.1, `lsfZ` 0.42 → 0.35,
`lsfPhi` 0.05 → 0.3, `lpfApexZ` 0.25 → 0.35, `fascConnectFrac` 0.45 → 0.35, `lpfZ` 0.3 → 0.25, `rvCvMul` 1 → 0.8,
`lsfTieDelay` 0 → 3 (with Round 68 part 8: `nssttGrad` 1.5, `subendoQRS` 0.3, `stenosisSev` LCx 0.8 / RCA 0.45).

Validation on the defaults (no overrides): reader **55/57** (rhythms 17/17; misses: proximal LCx 30 d extra inferior Q,
OM1 1 h anterior ST), fullcheck **iErr 1** (proximal LCx 30 d Q in aVL; axErr 5.67: normal 18°, LAFB −55°, LPFB 92°,
LBBB 84°, RVH 251° by fullcheck's measure), scorecard **61/66**, Training audit **148/180**; RVH preset axis 142°, LVH
Sokolow 5.19 with strain; evalecg QRS 84 ms, PR 136 ms, P II 0.22 mV, axis 12° (reader 26°), T axis 49°; blocks, WPW,
arrhythmias, AVNRT/AVRT, ST baseline run without errors. The old model as a variant: reader 51/57. Browser: index.html
(1440×900, 844×390), app, training and app-oldmodel load without page errors; the simulator reads "Normal sinus
rhythm, axis +26°".

## claude/loving-noether-jdkvjd round 1: ECG library, search and AI discoverability

No engine change. New crawlable content and metadata (plan and outreach drafts: `docs/MARKETING.md`):
- **ECG library** at `/ecg/`: 37 static pages (rhythms, blocks, ischemia, chambers and conditions, electrolytes), each
  with a summary, criteria, mechanism, differential, the simulator's own read, a 12-lead image and a share link that
  opens the scenario. Text in `src/learn/topics.json`; images and reads rendered from the live model by
  `tools/seo_shots.js` (Playwright, ~25 s per topic) into `ecg/<slug>/ecg.png` and `src/learn/shots.json`; pages,
  `sitemap.xml` and `llms.txt` written by `tools/learn_pages.py` from `tools/build.py`.
- `robots.txt` (AI crawlers named; old-model previews and the app shell excluded), WebApplication JSON-LD and Open Graph
  image (`icons/og-image.png`) in `src/template.html`, a link to the library under Help → About, and `site.json`
  `"verify"` for the Google/Bing ownership meta tags.
- `tools/promo_clips.js`: portrait 1080×1920, 60 fps clips of the phone layout for Shorts/TikTok/Reels, with the page's
  animation frames stepped by hand and captured over CDP (not in the build).
  Edited versions: `PROMO_CAM=1` zooms and pans at capture (the page drawn at 4x, each frame capturing the camera's
  rectangle), then `tools/promo_edit.js` adds captions, the shock flash and an end card from `tools/promo_story.json`.
- Contact page `/contact/`: the Google Form in `site.json` `"contactForm"` embedded (`?embedded=true`), linked from the
  library header, Help → About and `llms.txt`; nothing is built while `contactForm` is empty. Privacy policy: a
  "Contact form" section.

## claude/festive-goodall-6yao5r round 1: hypothermia no longer read as pericarditis and LAE

The blind reader in `src/app.js` (`structFindings`) added two false findings to every hypothermia ECG:
- **Pericarditis**: the Osborn waves raise the J point in most leads, which met the diffuse-ST-elevation rule. That rule now
  does not fire when hypothermia is set (the J waves are reported in the hypothermia finding instead).
- **Left atrial enlargement**: hypothermia slows atrial conduction as well (`elecHypothermiaCv` 1.25), so the P widens from
  118 to 145 ms. The P width is now divided by that factor before the 120 ms test. LAE with hypothermia still reads
  (188 ms, 150 after scaling), and LAE alone (153 ms) and pericarditis alone are read as before.

The `readKeep` filter on the hypothermia library page (`src/learn/topics.json`, `tools/seo_shots.js`) is removed;
`ecg/hypothermia/` was rebuilt and reads only the hypothermia pattern.

## claude/festive-goodall-6yao5r round 2: Contact in the menus

- **Contact** (the `/contact/` page, opened in a new tab) is now in the menus, below Help: in the simulator's header (desktop) and
  its ⋯ menu (phone), and in Training's ⋯ menu (kept in the app, where Training hides its other web links).
  The build hides it (`{{CONTACT_HIDDEN}}`) while `site.json` `contactForm` is empty.
- The "Questions or feedback: the contact form" line is gone from Help → About in the simulator.

## claude/trainer-variety round 1: rhythm mix, rate variety, repeating ectopy, sinus arrhythmia, ischaemia stages, multivessel

**Rhythm mix (the author):** AF weight 3 → 5, Mobitz II 1.2 → 0.4.
- **AF rate bands** (targets): slow 42–58 (15%), controlled 60–105 (50%), rapid 130–170 (35%). The engine's AF response was
  capped near 113/min (AV-node refractoriness tuned for sinus rhythm; shortest RR ~520 ms): new `afAvnRvrExp` 2 scales the
  node's extra refractoriness by (100 / rate)² above 100/min in AF only (sinus and slower AF unchanged). Response now
  ~110–183/min (targets 140–180); above ~175 the blind read sees V1–V3 ST depression (posterior STEMI), so the band stops at 170.
  The rhythm line names the response (slow / controlled / rapid, AF with RVR).
- **Fixed-ratio flutter**: the line now names the ratio (2:1 … 5:1, from the rate). **Irregular flutter** (`flutterVar`, w 0.8,
  rating 190): engine `setVentricularResponse(bpm, { variable: [2, 4] })` draws the conduction ratio beat by beat (RR ~410 /
  620 / 810 ms); patterns 2–4, 2–3–4, 2–3 (3–4 alone is too regular: RR CV ~0.15); gated on RR CV ≥ 0.15. Answered as
  flutter, AF partly correct (`alt`). Share links `fv=2-4` (app: parsed, kept with the rate slider, cleared by Reset and the
  rhythm menu).
- **Repeating ectopy and runs** (sinus rhythm, group ectopy): ventricular bigeminy/trigeminy (`vbigeminy`, `vtrigeminy`),
  atrial bigeminy/trigeminy (`abigeminy`, `atrigeminy`), non-sustained VT (3–6 PVCs, 360–400 ms apart; `nsvt`) and a short SVT
  run (4–7 PACs, 380–420 ms apart; `svtrun`). Bigeminy/trigeminy are scheduled beat by beat from the engine's own sinus
  beats (a PVC at a fixed coupling just after the T wave, Bazett QT + 40–80 ms, constant through the strip; a PAC 0.6 RR
  after the P; the generator checks for new beats every 20 ms and skips a beat it sees too late rather than firing late:
  the author saw the first PVCs of a strip coupled too late) and gated on every planned beat
  showing (wide or narrow), ≥ 3 of them, making up ½ or ⅓ of the beats (±0.12). New vocabulary terms with synonyms.
- **Sinus arrhythmia** (`sinusArr`, w 1.2): engine `setSinusArrhythmia({ amp, period })` modulates the sinus cycle with
  breathing (amp 0.15–0.22, one breath 4–6 s); gated on an RR span ≥ 120 ms; sinus rhythm partly correct. Share link
  `sar=amp-period`.
- **Ischaemia stages**: the evolving STEMI at the simulator's existing 4 h and 12 h stops (`evolving`, ST elevation required,
  Q waves and T inversion optional; line names the hours). No new time stops in the simulator (the author). **Narrowing
  severity**: engine `addStenosis(node, { sev })`; Training draws mild ×0.8 (30%, +60 rating), usual (40%), severe ×1.35
  (30%); ×0.7 was too faint to pass. Share link `ns=`.
- **Multivessel narrowing** (live model, blind reader; ST at J+80): aVR rises with the number of narrowed vessels (one
  1.3–2.0 mm, two 2.0–2.7, three 3.0 mm) while ST depression spreads (8 leads with three). New `multinarrow` (two or three of
  mid LAD, proximal LCx, proximal RCA; w 1.2, rating 160): gated on ST depression in ≥ 4 leads over ≥ 2 territories and aVR
  ST ≥ 1 mm; answer: ST depression and the new finding `avrste` (ST elevation in aVR). Two simultaneous occlusions read as a
  combined septal+anterior+inferior STEMI (rare clinically; not used). An old MI with a new STEMI needs a per-insult age in
  the engine (the ischaemia clock is global): not done.
- **Scoring (the author):** single ectopic beats named for a pattern of them earn half the finding's share (PVCs for
  ventricular bigeminy/trigeminy, NSVT or a couplet; PACs for atrial bigeminy/trigeminy, an SVT run or an atrial couplet:
  `PART_FINDING` in `src/training.js`; 70% with the rhythm right). The patterns are findings, not rhythms (the rhythm stays
  sinus). Multivessel narrowing asks only for ST depression; ST elevation in aVR is "also true" (+5%), named in the line.
  Flutter is not paired with multivessel narrowing (flutter waves on the ST segment, as for single narrowing).
- Audit (`node tools/trainlive.js 120 7`): 89/120 passed (rejections: criteria 22, rhythm 5, extra 4). New items: evolving
  STEMI 6/6, multivessel 5/8 (fails: flutter or junctional rhythm, aVR under 1 mm), irregular flutter 2/3, sinus arrhythmia
  3/6 (all three fails from another finding's criteria), ventricular trigeminy 2/2, atrial bigeminy 1/1, SVT run 1/1, NSVT
  0/1 (P waves hidden with a proximal LAD STEMI at 50/min). Engine checks unchanged: evalecg identical, reader 55/57.
## claude/sim-worker round 1: the simulation in a background thread

Phones ran the simulator at ~6 fps (less in VF): the engine stepped on the page's main thread, so keeping real time left
little time to draw. Engine cost per simulated ms (desktop, Node): sinus 0.13 ms, AF 0.51, VF 0.90 (`_activate` 34%,
`_setPiece` 15%, `_ecgEnter` 12% in VF); a mid-range phone is several times slower.
- **`src/simworker.js`**: the engine runs in a Web Worker started from a blob URL with the engine's own source (the page's
  `engine-js` script, so variants carry their parameters) and the worker text (`simworker-js`, `tools/build.py`). It keeps
  a model per structural configuration (hypertrophy), steps the time each frame owes (30 ms budget, at most 250 ms owed)
  and posts a snapshot: time, `tAct` and `apd` as Float32 (buffers handed back and reused), the ECG samples, the beat logs
  with `beatEnds` precomputed (no `ts`/`rs` arrays), fire/stim/AP/retro logs, adenosine, the dipole, the flutter cycle and
  the rhythm.
- **`src/app.js`**: a replica Sim that never steps. Every `set…/add…/remove…/clear…/start…/stop…/shock/give…/stimulate…`
  call runs on the replica (so lists, menus and the interpretation see it at once) and is forwarded (outermost call only).
  Snapshots are written into the replica; the replica follows the worker's rhythm (an R-on-T beat starting VF). `run` (a
  share link's healthy stretch) runs on both, so the reference beat is there at once. The refractory check of a tap uses
  the snapshot's activation. The frame loop asks the worker for the time owed (two requests in flight at most).
  `?noworker`, no Worker support, or a worker error: the page steps the engine as before.
- **Checks**: 14 share-link scenarios read identically with and without the worker (blocks, fascicular blocks, Mobitz I,
  complete block, anterior STEMI 1 h, old inferior MI, AVNRT, VT, WPW, LVH); AF and flutter differ by 1–2 bpm (random
  timing). Live: rhythm menu (VF, AF, sinus), shock, adenosine, pause, ischaemia (occlusion, 30 days, clear), rate slider,
  Reset and an LVH rebuild work, no page errors; the app shell and Training load. Main-thread simulation time (Pixel 7
  profile, CPU ×4): sinus 399 → 4 ms per second, VF 804 → 4 ms; the simulation keeps more of real time (sinus 0.60 →
  0.81, VF 0.24 → 0.49 in the headless browser, where software WebGL shares the cores). Frame rate cannot be judged
  headless (software WebGL); to be checked on a phone.

## Moderator band position (the author asked; not changed)

The model's moderator band runs from the mid-septum (torso frame 18, 12, 41 mm) to the RV wall beside the anterior
interventricular groove at mid height (58, 19, 77; rotational UVC 75°, zuvc 0.42): 40 mm left, 7 mm up, 36 mm forward,
instead of forward and down to the anterior papillary muscle on the free wall. The default rule picks the mid-height RV
free-wall point farthest from the band's septal start. Anatomical insertions with `mbPhi`/`mbZ` (30–60°, zuvc 0.3–0.4:
the band then runs forward and 11–37 mm down) on the live model:

| insertion | scorecard | fullcheck iErr | normal axis | RBBB axis |
|---|---|---|---|---|
| default (75°, 0.42) | 61/66 | 1 | +18° | −51° |
| 60°, 0.35 | 53/66 | 4 | −23° | −51° |
| 50°, 0.4 | 52/66 | 6 | −27° | −51° |
| 40°, 0.3–0.4 | 48–50/66 | 7–9 | −33° to −43° | −51° |
| 30°, 0.3–0.4 | 49–50/66 | 8–9 | −37° to −45° | −51° |

As in rebuild-1 round 10, the anatomical band swings the normal axis into left axis deviation and costs R progression
and infarct localisation: the high paraseptal insertion is one of the compensations holding the normal axis (with the v2
torso's inferior gain and the thickened normal LV). It cannot be the RBBB axis's cause: in RBBB the band, the end of the
right bundle, carries nothing (−51° throughout). Kept in the physics. **Drawing only** (the author): the 3D view draws
the band on the anatomical path, from the right bundle's septal end forward and down to the RV free wall at the anterior
papillary muscle (rotational UVC ~45°, zuvc ~0.33; `bandDisplay` in `src/app.js`, `Model.rbbBand` in the engine). Each
drawn point keeps the colour of the matching band node, so the timing shown is the model's; the label and the tap points
follow the drawing.

## Four-chamber view: Septum label and lead I level (display only)

- The cut-view Septum label was placed at the centroid of LV-labelled cells with |phi| < 0.4, which in the four-chamber
  cut sat in the LV cavity. It is now found geometrically: parallel lines from the RV cavity centre to the LV cavity
  centre (in the cut plane, stepped along the long axis), keeping those that run RV cavity → one wall → LV cavity, and
  the label goes at the wall midpoint of the middle such line. The same rule places it in the short-axis (Apex) view.
- The 4-chamber camera preset is rolled about its view axis so lead I (the patient's right → left line, world +x) runs
  level across the screen, with the head side kept up (`leadIUp` on the preset), for teaching the hexaxial reference
  against the anatomy. Other presets are unchanged. No engine or ECG change.

## claude/relaxed-mccarthy round 1: Training feedback (2026-11-18 problem reports)

Generator (`src/training_gen.js`):
- **Flutter**: no electrolyte change with flutter or variable flutter (U waves and flat or peaked T waves blurred the
  sawtooth; a flutter + hypokalemia strip read blind as sinus rhythm). Both now need the blind rhythm read to say atrial
  flutter (`gateRead`); variable flutter no longer passes on an AF read (the RBBB case read "fine AF"). A probe of 8 flutter
  strips: the 5 clean ones read flutter; the hypokalemia, LVH and LAFB ones read sinus, sinus tachycardia or AF.
- **PVCs and couplets**: a PVC was fired up to 100 ms after the next sinus P (or after a P already on its way), so the first
  beat of a couplet fused with the conducted beat (QRS 111 ms). It now fires only before the next P and never after a P
  that has not yet conducted, else it waits a cycle; a couplet needs both beats premature.
- **Sinus arrhythmia**: the sinus rhythm of its rate (sinus bradycardia at 59/min) is full credit (`key.same`); the other
  sinus names partly. **WAP/MAT**: each other's half credit at any rate; full credit at 95–105/min (it was half there).
- **Recent infarct** (2 days) whose ST still meets the STEMI criteria (the mid-RCA case read "STEMI inferior"): ST elevation
  counts for its T-inversion slot (`finding.alts`), and its line says so.
- **ST depression** regions: any lead group with ≥ 0.5 mm depression in a lead is accepted (V4 −0.5 mm in the proximal-LCx
  case cost "anterior").
- **Neutral answers** (`key.neutral`: shown, no credit, no penalty, tag "cannot be judged here"): first-degree AV block in
  sinus tachycardia (the P sits on the T; the measured PR was 139 ms), and LAFB or bifascicular block with RBBB alone.
- **RBBB + LAFB** is out of Training for now: on Training's own ECGs RBBB alone reads −51° and RBBB + LAFB −63° (normal
  +25°, LAFB −60°), so they cannot be told apart. RBBB + LPFB stays allowed but fails its gate (read as RVH).

Training page: an ECG a fully right answer would raise the overall rating by less than 1 point is dropped and the next
ones asked for 80 points harder, up to 6 times running (`gainIfRight`, `gen.lift`). Measurement chips left-justified on
tablets. Simulator: the white first-use tips are gone (the phone "Double tap…" toast, "Tip: press and hold ⏯ to reset",
and the "Double-tap for 12 leads" label on the phone ECG); the Help text is unchanged.

Review text: `node tools/training_text.js` writes `docs/TRAINING_TEXT.md` (answer names, explanation lines, Learn text).

## claude/relaxed-mccarthy round 2: lenient lead groups; RBBB axis and the RV outflow tract (tested, not changed)

**No +0 ECGs (from round 1, restated):** Training no longer offers an ECG whose fully right answer would add less than one
point to the overall rating (`gainIfRight` in `src/training.js`): it is dropped and the next ones are asked 80 points
harder, up to six times running.

**Lead groups (the author: err on the side of caution):** a region-specific finding now also accepts any lead group where
one lead shows it, so a group is not marked wrong because its second lead falls short: ST depression ≥ 0.5 mm (round 1),
ST elevation ≥ 0.5 mm at J (acute and evolving STEMI, Sgarbossa), T inversion ≥ 0.5 mm (not V1; the recent infarct, and
its ST-elevation stand-in), hyperacute T (a lead whose T grew ≥ 0.5 mm over the heart's own), and Q waves (any group with
a lead in a contiguous pair that meets the Q-wave criteria, `qGroups`). The required group is unchanged.

**RBBB axis (the author asked: measure the RV, test faster outflow-tract conduction):**
- Area by RV region (`REG=rv AREA=1 BLOCK=RBB TMAX=140 tools/regiondecomp.js`): RBBB moves the QRS area axis from −5° to
  −87°; every RV region adds negative aVF (mid anterior −8.7, apex −6.6, mid posterior −5.9, base −3.7/−3.1 mV·ms), the LV
  −8.4; lead I changes little (−6.8 in all).
- Activation (RBBB): the RV apex fills first through the LV apex (mean 59 ms after QRS onset), then a slow wave climbs the
  free wall to the mid RV (81 ms) and the base/outflow (84 ms). The last 15% sit right, level and anterior (−36, −5, 36 mm),
  as in the textbook; the superior axis comes from the climb, not from the last region. In the normal heart the RV is done
  by 81 ms. The RBBB aVF is nearly flat (R 0, S 0 mm), so the axis rests on small numbers.
- Test option (upper-RV speed ×1.5/2/3 above zuvc 0.6, also from 0.45 and 0.3; removed again): RBBB −47°/−37°/−21°, but
  its QRS shortens to 114/112/104 ms (read as IVCD, then normal), the normal axis swings to +34°/+41°/+47° and LAFB weakens
  to −52°/−47°/−38° (no longer LAFB at ×3). Not adopted: the outflow tract's speed mostly shortens the RBBB, it does not
  turn its late forces right.

## claude/relaxed-mccarthy round 3: lead groups by the two-contiguous-lead rule; RBBB axis is the RV's position (tested)

**Lead groups (the author: the textbook rule):** the extra groups accepted for a region-specific finding are now those with a
lead in a pair of contiguous leads that meets the finding's own criteria (`groupsOf` in `src/training_gen.js`): ST
depression ≥ 0.5 mm, ST elevation by `steLeads` (1 mm; 2 mm in V2–V3), T inversion by `twiLeads` (≥ 1 mm with a prominent
R), hyperacute T (contiguous leads whose T grew ≥ 0.5 mm), Q waves by `qLeads`. This replaces round 2's one-lead rule. A
pair may span two groups (V4–V5 accepts anterior and lateral): the proximal-LCx report's V4 still accepts "anterior".

**RBBB axis, the RV route (test options, removed again):**
- Slowing the LV↔RV free-wall links below zuvc 0.35 (×0.3, ×0.1; the junction is the septal insertion lines, few contacts
  below zuvc 0.7): RBBB −48° (from −51°), the normal axis +35°; ×0.02 stalls the simulation.
- The RV Purkinje network is activated backwards in RBBB (first at 60 ms, median 76 ms after QRS onset) and fills the RV.
  Cutting it (RBBB + all RV Purkinje blocked): QRS 182 ms, axis still −48°.
- With round 2 (faster outflow tract: narrower RBBB, same direction), every route into the RV gives about the same late
  force: from the LV toward the RV, which in this anatomy lies up and right of the LV (centroid frontal −147°, rebuild-1
  round 17). The RBBB axis follows the RV's position, not its activation route; conduction changes cannot fix it. Training
  keeps the round 1 workaround (RBBB + LAFB paused; LAFB/bifascicular neutral with RBBB alone).

## claude/relaxed-mccarthy round 4: hyperacute T shape; AVRT text; AF→other rhythms; desktop badges

**Hyperacute T waves (Meyers et al., JACC Adv 2025;4:102120):** `tShape` in `src/training_gen.js` measures per lead the
T's magnitude (upright T area from J+20 ms / QRS peak-to-peak, in ms) and symmetry (falling / rising half-width at half
the T's height). The hyperacute gate now also needs two contiguous leads with magnitude ≥ 60 ms and ≥ 1.5× the heart's
own, and symmetry ≥ 0.9. This model's normal T is already about symmetric (1.08–1.15; a real normal T is about 0.6–0.8),
so symmetry only rules out narrow, peaked T waves. Hyperacute leads measured 72–297 ms against the heart's own 20–52.
Pass rate over 24 random hyperacute Training scenarios: 6/24 without the gate, 5/24 with it (one mid-LAD case with
symmetry 0.57/0.61 dropped); 11 LAD scenarios fail the older textbook height rule ("T not tall") first, 4 RCA ones with a
fascicular block "ST elevation already". Learn text and the chip line name both features.

**Simulator:** the AVRT rhythm line is "Orthodromic AVRT" alone (the direction is in the Learn tab). The diagnosis text for
review: `docs/SIMULATOR_TEXT.md`.

**AF → another rhythm (bug):** the fibrillatory wavelets lived on in the left atrium under flutter (LA appendage cycles
71–134 ms while the high RA flutters at ~200 ms). Choosing any other rhythm from AF now removes the atrial fibrosis that AF
added and ends every atrial wave (`Sim.resetAtria`, forwarded to the simulation worker: `reset` joins `SIM_CMD`). After
the fix both atria flutter at 199–215 ms; AF → sinus is a clean 72/min. A shock still keeps the fibrosis (the toast says so).

**Desktop:** the Blocks, Ischemia and Conditions tabs show the same count badges as the phone tabs (inverted on the open
tab). A phone tab's label no longer keeps "N active" after its count returns to zero.

## claude/relaxed-mccarthy round 5: simulator analysis trimmed to findings; pop-out ECG (website)

**Analysis text (the author: the findings only; mechanism and criteria belong in the Learn tab):** the rhythm line names
the rhythm (no rate, mechanism or advice: "Atrial fibrillation with rapid ventricular response", "Torsades de pointes",
"AVNRT", "Complete AV block with junctional escape rhythm", "Ventricular fibrillation"); structural findings name the
condition ("Left atrial enlargement", "WPW pattern", "Hyperkalemia pattern", "Acute pericarditis"); ischaemia keeps its
leads ("Acute inferior STEMI: ST elevation in II, III, aVF", "Possible posterior extension"); the sinus/AV-node artery
notes are gone. Values stay in the chips. Shared by the website and the app. The ECG library pages keep their stored
reads until `node tools/seo_shots.js` is rerun. Full list: `docs/SIMULATOR_TEXT.md`.

**Pop-out ECG (website simulator, desktop only):** "Pop out" in the ECG header opens a second window with the live 12-lead
paper at that window's size and the analysis above it; "Measurements only" hides the rhythm and findings and neutralises
the chips (no highlighted values, no axis wording), for showing students an ECG while the heart is driven on another
screen. It draws with the page's own ECG code (the drawing state swapped in each frame, as for the PNG sheet). The button
is hidden in the app and its /app copy (`INAPP`); phones never show the ECG header; Training is unchanged. The window
closes with the page; the choice of mode is remembered in this browser.

## claude/relaxed-mccarthy round 6: Training escape rhythms and a left-atrial focus

Training only (the simulator is unchanged; "Show me why" opens the simulator's own focus and escape):
- **Ectopic atrial rhythm**: a left-atrial focus in a third of them (the LA appendage, `leftAtrialCell`). In this heart a
  left-atrial focus anywhere gives the high left-atrial pattern: P inverted in I (−0.7 mm) and aVL (−1.3), upright in V1
  (+0.7) and in II/III/aVF (+1.4); PR ~190 ms. The blind reader calls it sinus (it looks only at P in II), so the gate for
  it is its own: P ≤ −0.5 mm in I and aVL and upright in V1 on the median beat. Atrial tachycardia keeps the low-RA focus
  only (at 120/min the left-atrial P sits on the T: it failed its check).
- **Escape rates**: junctional 41–59/min, ventricular 22–38/min (`escRate`; the engine's 48 and 32 were fixed), set on the
  escape pacemaker itself (`rec.esc`).
- **Ventricular escape sites** (`escapeCell`, mid-wall for the muscle sites), measured at 30/min:

  | site | QRS | axis | shape |
  |---|---|---|---|
  | left posterior fascicle (the engine's) | 135 ms | −82° | left, superior axis |
  | left anterior fascicle | 131 ms | +118° | right axis |
  | RV free wall | 135 ms | +112° | LBBB-like, QS in V1 |
  | LV lateral wall | 190 ms | −158° | dominant R in V1, extreme axis |
  | LV apex | 149 ms | −86° | QS inferiorly, superior axis |

  The rhythm line names the site and its shape. Naming the escape beat's own shape (axis deviation, LBBB, RBBB, IVCD) is
  neutral: neither credited nor counted against.
- Sampled check: 11/12 random ectopic-atrial, junctional and ventricular-escape scenarios passed (the other on an
  unrelated infarct criterion).

## claude/relaxed-mccarthy round 7: finer coronary sites (prototype, option off)

The author asked for a septal perforator site and, in general, finer regions to show and quiz regional ischaemia. The tree
already builds D1, D2 and PLV but folds their territories into the parent vessel (`MAIN` in `_buildCoronaries`), and the
septum is split into four perforator bands (`septalPerf` 0.14/0.3/0.45/0.6 along the LAD). Test option `extraBranches`
(default null: the live model is unchanged) offers ['S1', 'D1', 'D2', 'PLV']:
- **S1** is a new node (appended after every other node, so share-link numbers do not move) in the mid septum below the
  first perforator's LAD origin. Its territory is not a subtree but a list (`covers`): the septum (rotational UVC
  0.1–1.7, zuvc ≥ 0.2) of the first `s1Bands` (3) perforator bands. LAD occlusions keep taking those bands exactly as
  before (proximal and mid LAD audits identical with the option on). With one band (the basal septum only) S1 gave no ST
  elevation in V1–V2 (ST depression II, V3–V5); with three bands it gives the septal pattern.
- `_family` counts S\d as LAD.

`MP='{"extraBranches":["S1","D1","D2","PLV"]}' node tools/ischaudit.js S1,D1,D2,PLV <h>` (sites added to the tool):

| site | 1 h | 4 h | 2 days | 30 days |
|---|---|---|---|---|
| S1 | ST↑ aVR V1–V3; ST↓ I II III aVF V4–V6 | ST↑ aVR V1 V3; Q aVL V1–V3 | Q aVL V1–V3, R loss V1–V3, TWI aVL V2 | Q aVL V1–V3, R loss V1–V3, TWI V2 |
| D1 | ST↑ aVL; ST↓ III aVF | ST↑ I aVL | Q V5 V6, TWI I aVL V5 | Q V5 V6, TWI I aVL V5 |
| D2 | ST↑ V5 only; ST↓ III | same | Q V5 V6, TWI I aVL V5 V6 | same |
| PLV | ST↑ II III aVF; ST↓ I aVL V1–V5 | same, Q II | Q II V6 | Q II V6 |

S1 and D1 add distinct teachable patterns (septal; high lateral, ~1 mm in aVL); D2 has one acute lead; PLV repeats the
RCA sites. Not yet wired into the simulator (drawing, taps, share links) or Training (MI_SITES), and not yet run through
the reader, scorecard and fullcheck with the option on.

## claude/relaxed-mccarthy round 8: S1 and D1 as occlusion sites (Training, share links)

- Engine: `siteBranches` (default ['S1', 'D1']): occludable side branches that are **not drawn or offered** in the
  simulator. S1 is always built (one node appended after all others; its territory is the `covers` list: the septum of the
  first three perforator bands) and D1 keeps its own territory instead of being folded into the LAD
  (D1 is downstream of the LAD at its origin, so every LAD site takes it as before). `coronary.sites` lists them;
  `coronary.branches` (what the simulator draws and offers) is unchanged.
- Simulator: share links accept site-branch nodes (Training's "Show me why"); the ischemia list names them ("first septal
  perforator", "first diagonal"); a STEMI whose ST elevation stops at V3 is named anteroseptal.
- Training (`MI_SITES`): S1 as an acute STEMI (septal required, anterior accepted) and an old infarct (Q V2–V3); D1 as an
  evolving STEMI (lateral: ST↑ I and aVL at 4 h and 12 h). The other stages failed their criteria and are not used.
- Checks with the new defaults: scorecard 61/66, fullcheck iErr 1, reader 55/57 (the live code's reader also 55/57);
  proximal and mid LAD and left main audits identical at every stop. Links checked in the browser (S1 → "Acute
  anteroseptal STEMI: ST elevation in V1–V3"; D1 → "Acute lateral STEMI: ST elevation in I, aVL").

## claude/relaxed-mccarthy round 9: S1 and D1 drawn and tappable; Learn text for RV and posterior involvement

- `extraBranches` default ['S1', 'D1']: both are drawn and offered in the simulator (and so in the app). S1 is now three
  nodes from its LAD origin (LAD node 4, behind the pulmonary trunk from the front) into the mid septum; the first carries
  the septal territory, and a tap anywhere on it acts on that node (regionNode). S1 lies inside the muscle, so it is drawn
  see-through over the tissue like the conduction system (`SEE_THROUGH`, a depth-test-off ghost of its tube) and tapped
  through it; its occlusion/narrowing marker is drawn and tapped through the tissue too.
- Taps (double click occludes): S1 from the anterior and apex views at all three points; D1 from the anterior, lateral and
  apex views. From the lateral view S1 lies behind D1 (D1 wins); in the four-chamber cut the deeper S1 points go to the
  bundle branches first (the tap order). The marker taps off.
- Learn (ISCH_TEACH): the STEMI territory line names septal (V1–V2 with V3, aVR: septal perforator) and high lateral (I,
  aVL: first diagonal); new entries "Right ventricular involvement" (every inferior or inferolateral STEMI, or "possible
  right ventricular involvement") and "Posterior involvement" (any posterior reading), each closing on the 15-lead ECG (V4R;
  V7–V9) that confirms it.
- Audits of S1, D1 and the LAD sites unchanged from round 8; pages load without errors.

## claude/relaxed-mccarthy round 10: S1 drawn along its course, with its LAD junction

The author: S1 floated in the cut view (no visible origin or direction). Now:
- S1 runs from its LAD origin into the mid septum and down through the three bands it feeds (zuvc 0.76 → 0.39), five
  nodes; the first (and so share links and Training) is unchanged, and so is its territory (audit identical).
- S1 is no longer clipped by the cut plane: solid where nothing hides it, see-through behind tissue, as the bundle
  branches are.
- A short stretch of the LAD around S1's origin (two nodes either side) is drawn the same way, so the branch point shows
  behind the pulmonary trunk and when the cut removes that part of the LAD; it greys with the LAD's own occlusions.
- Taps: every S1 point from the anterior, four-chamber (but its second point, where the bundle branches come first) and
  apex views; from the lateral view the two points nearest the origin lie behind D1.

## claude/relaxed-mccarthy round 11: coronary arteries hidden in the full cut

The author: all coronary arteries (with their markers, S1's see-through drawing and its LAD junction) hide when the cut
slider is at full (`corVisible`, from setView, setCut and after a heart rebuild), as the conduction system hides in the
outside view. Hidden, they take no taps (the 3D picking still hits invisible meshes, so `arteryAt` and `clotAt` check);
taps there go to the conduction system and the muscle. Any partial cut still shows them.

## claude/relaxed-mccarthy round 12: view rotation (the heart tipped about the apex)

OrbitControls takes the camera's up when it is created (world +y) and orbits about it. The four-chamber preset rolled the
camera's up so lead I lies level (2026-11-17), and the Apex (short-axis) preset has always set up to world +z, so after
those presets a sideways drag orbited about one axis while the camera was rolled about another: the heart tipped about the
apex instead of turning. `cutPreset` now keeps the camera upright and gives the roll to the heart: the world group (the
two-finger twist's) turns about the view axis by the angle between the wanted up and world +y. The presets look the same
(screenshots compared, old and new); a sideways drag now turns the heart about the screen's vertical. The next preset
resets the twist as before.

## claude/relaxed-mccarthy round 13: four-chamber drag turns about the body's vertical

Round 12 turned the heart about the screen's vertical after the four-chamber preset; the author found the anterior and
lateral views right and the four-chamber still wrong (the heart's long axis is diagonal there, so a turn about the
screen's vertical tilts it). Now every view orbits about the body's vertical (world +y), as anterior and lateral always
did, and a preset's roll (lead I level in the four-chamber view; the Apex view's) is a fixed turn of the camera about its
own view axis (`g3.viewRoll`, `rollView()` after each controls update and saved with a view), so it no longer drifts as
the heart turns (the original rolled camera.up did). The heart is no longer rolled. Presets look as before; taps
unchanged.

## claude/relaxed-mccarthy round 14: trackball rotation about the screen's axes, no polar lock

The author: a sideways drag must turn the heart about the screen's vertical in every view, and up-down drags must turn it
freely about the screen's horizontal (OrbitControls stops at the poles and orbits about one fixed axis, which tilted the
heart in the rolled four-chamber and Apex views). OrbitControls' rotation is off (`enableRotate = false`; zoom and pan
stay); `initTrackball` turns the world group about the camera's up (sideways drag) and right (up-down drag) axes through
the view centre, 2π per canvas height, for a one-finger touch or the left mouse button (right button and modifier keys:
pan; two fingers: pinch, pan and twist as before). Presets give their roll to the heart again (round 12's way) with the
camera upright; `g3.viewRoll` stays 0. Checks: a 60 px sideways drag moves the apex and base 19–118 px sideways and ≤ 5 px
vertically (perspective) in the anterior, four-chamber, lateral and Apex views; four long up-down drags turn the heart
over continuously; a phone one-finger drag turns it without tapping; artery taps unchanged. Applies to the app too.

## claude/relaxed-mccarthy round 15: blocks and ischemia open their tab (website)

On the website (not phones or the app: `autoTab`), adding a block (the block menu, a single-choice bundle or fascicle,
or a finger on a tablet held sideways) opens the Blocks panel, and adding an occlusion or narrowing (click, double click)
opens the Ischemia panel, so the time since onset can be set at once. The view and cut stay as they are (`setTab`'s new
keepView; a tab click still opens its tab's view). Removing one does not switch. Checked: occluding the LAD from the
Rhythm tab opened Ischemia with the outside view kept; clicking the right bundle in a 70% cut opened Blocks at 70%.

## claude/relaxed-mccarthy round 16: AV conduction sliders (graded AV node and His–Purkinje disease)

The author: replace picking AV blocks from a list (desktop) or cycling them by taps (phones) with two sliders in one
place, for desktop and phones; the degree of block should follow from the physiology (and give Training more variety).
- Engine: `setBlock('AVN' | 'HIS', 'severity', { s })`, s 0–1. AV node: the existing Wenckebach recovery curve with AH_min
  (`avnSevAH` 85→240 ms), its rise (`avnSevAlpha` × s) and the effective recovery time (`avnSevReff` 200→1100 ms over s²)
  growing with s; s ≥ 0.97 complete. His–Purkinje (`his-safety` gate on the His bundle): all-or-none, an effective
  recovery time (`hisSevReff` 300→1300 ms over s²) and below it a per-beat failure chance (`hisSevDrop` 0.35 × s, seeded);
  s ≥ 0.97 complete. The named blocks are unchanged (`tools/blocks.js` output identical to the live code's).
- Emergent at 72/min: AV node 15% normal (PR 182), 30% 1st degree (PR 215), 45% PR 266, 60% Wenckebach (PR 259→353→422,
  drop), 70–90% 2:1, 97% complete with junctional escape; faster rates worsen it (45%: Wenckebach at 100, 2:1 at 130),
  slower ease it. His 40–70%: intermittent drops with a constant PR (Mobitz II), 85% at 72 high grade, 97% complete with
  a ventricular escape.
- Simulator: the Blocks panel has the AV node and His–Purkinje sliders (with a severity word and %). A click or tap on
  the AV node or His bundle opens them (Blocks panel; phones: the sheet) and highlights them, instead of the block menu
  or the tap cycle; three taps still start AVNRT. The analysis reads the degree from the beats when a slider is set
  (2:1 alternate P's blocked; high grade two in a row; Mobitz I the PR before a blocked P > 25 ms longer than after it;
  else Mobitz II; PR > 200 with all conducted: 1st degree); Learn follows the reading. The Active blocks list names the
  block each slider is producing ("AV node: Mobitz I (Wenckebach) · 60%"), updated as the reading changes, and × removes
  it (the slider returns to Normal). Share links: `b=AVN.s60,HIS.s50`; old named blocks (Training links) show on the
  sliders at a matching place. Tab instructions (phones) and the Help's Blocks line: one clause added each for the sliders.
- Not yet: Training still uses the named blocks.

## claude/relaxed-mccarthy round 17: AV conduction as named levels and one block entry

The author: the sliders step through named levels (Normal, Mild, Moderate, Severe, Complete; `LEVEL_SEV` AV node 0 /
0.3 / 0.6 / 0.8 / 1, His–Purkinje 0 / 0.45 / 0.7 / 0.85 / 1), and the AV node and His–Purkinje make one entry in Active
blocks, "AV block: <degree>" from the reading (1st-degree; 2nd-degree, Mobitz I (Wenckebach); 2nd-degree, Mobitz II;
2nd-degree, 2:1; high-grade; 3rd-degree (complete)), without percentages; its × clears both. Checked at 72/min: AV node
mild/moderate/severe/complete → 1st degree / Wenckebach / 2:1 / complete with junctional escape; His mild and moderate →
Mobitz II (more drops at moderate), severe → high grade, complete → complete with ventricular escape.

## claude/relaxed-mccarthy round 18: Training's AV blocks from the AV conduction severities

Training's AV blocks now come from the same graded AV node / His–Purkinje disease as the simulator's sliders, with a
random sinus rate (`avSev`: sites and severity range; `rec.avs`; share links `AVN.s58`, `HIS.s100`):
- Mobitz I: AV node, rate 62–98, severity on the measured Wenckebach diagonal (`avSevAt`: 0.66 − 0.0053 × (rate − 65),
  ± 0.03; it passed at ~0.66 at 65/min, 0.58 at 75, 0.50 at 95).
- Mobitz II: His–Purkinje 0.35–0.72, rate 60–95 (random drops, constant PR).
- 2:1 (answered as Mobitz II, as before): AV node 0.76–0.88 or His–Purkinje 0.82–0.9, rate 60–85 (faster gave high grade).
- Complete block: AV node (narrow junctional escape, 48/min) or His (wide ventricular escape, 32/min; its QRS shape is
  not a finding, like the idioventricular rhythm's); the rate exclusions use the escape's own rate.
- First-degree block (a finding): AV node 0.22–0.42, so the PR varies.
- Gate: these rhythms are gated on the engine's own beats (`avPattern`, the simulator analysis's rules) with P waves
  visible in ≥ 80% of beats, not on the blind rhythm read, which took grouped Wenckebach beating for AF when P's sat on the
  T. Sampled: 12/18 AV items passed (the rest on unrelated criteria or hidden P's); `tools/trainlive.js 40 7` 29/40 as
  before.

## claude/hopeful-brahmagupta-ahil2p round 1: Training on the course's block presets; RVH inferior Q; problem reports; heart centred

- **Block presets in Training** (`LH.BLOCK_PRESETS` in `src/engine.js`: the course's lesson presets, `docs/COURSE_PLAN.md` on
  `claude/relaxed-goodall-p59d4n`). `sample()` sets `rec.pre` (`preOf`): RBBB alone or with LAFB → `rbbb`; LPFB alone or with
  RBBB → `lpfb`; everything else the live model. Old recipes (no `pre`) build as before. Measured (sinus, single beat):
  | | live | preset |
  |---|---|---|
  | RBBB | −51°, QS in aVF, V1 r 2.7 / R′ 4.9 | −19°, V1 r 4.1 / R′ 6.2, QRS 138 |
  | RBBB + LAFB | −64° (RBBB alone −51°: not told apart) | −60° (RBBB alone −19°) |
  | LPFB | 92°, R III 31 mm | 100°, R III 20 mm, rS in I |
  RBBB + LAFB is back in Training (`BIFASC`), and the "cannot be judged" LAFB/bifascicular answer with RBBB applies to old
  recipes only. RBBB with infarcts on the preset: mid LAD and proximal RCA STEMI, old mid LAD and mid RCA MI and mid LAD
  narrowing all pass with the right lead groups. Still discarded: RBBB + LPFB (live and preset: the reader calls an old
  inferior MI and RVH), LPFB + mid LAD STEMI on the preset (reader: RVH; passes on the live model, which is no longer used for
  it), RBBB + proximal LCx STEMI (both). Share links carry `lp=rbbb|lpfb`; the simulator builds that heart (`ui.preset`,
  `heartParams`), and Reset returns to the live model.
- **RVH**: the thickening's centre on the RV free wall 0.4 → 0.0 rad (`hypertrophyOptions`: simulator and Training). The 0.4
  heart had an inferior Q of 41 ms / 10.7 mm in III and 41 ms / 5.1 mm in aVF (an old inferior MI look); now III q 36 ms / 3.2
  mm, aVF 24 ms / 2.6 mm, axis 146° → 128°, R V1 16.1 → 10.3 mm (R/S > 1), T inverted V1–V2. Scorecard RVH 4/4 (normal
  17/17, LVH 4/4), reader 55/57, RVH read as RVH. ECG library image rebuilt (`seo_shots.js right-ventricular-hypertrophy`).
- **Problem reports**:
  - Mobitz I at 93/min (AVN 0.54) conducted 3:2, 2:1, 3:2 …: read by eye as 2:1. `avPattern` returns "mixed 2:1" when a
    blocked P is followed by one conducted beat and another blocked P among longer cycles; Mobitz I/II gates reject it
    (mobitz1 14/14 still passed in a sample).
  - NSVT whose first PVC fired as the sinus beat conducted (fusion, on time): read as a couplet. The run's first PVC now
    waits, like a single PVC, for a cycle where it comes before the next sinus P, and the gate needs the first beat premature.
  - Non-specific ST-T vs ST depression (the author): under 1 mm is non-specific, from 1 mm ST depression (round 2). The ST
    depression finding is only asked at ≥ 1 mm in two contiguous leads, so naming it non-specific earns nothing there.
- **Heart centred** in every view preset (`centreHeart` in `src/app.js`): the camera aimed at the anatomy's centre, which
  includes the great vessels and hidden posterior parts; on a phone the four-chamber view showed the heart ~45 px left of
  centre. The world group is panned so the heart's outline is centred (the view's downward shift and desktop panel shift kept).
- `node tools/trainlive.js 40 7`: 28/40 (29/40 before; the misses are rhythm reads and hidden P's, not the presets).

## claude/hopeful-brahmagupta-ahil2p round 2: the author's review of the rejected combinations

Each item tried on the live model and the block presets first (scratch builds, seeds 4242 and 5219):
- **Non-specific ST-T threshold 1 mm** (the author): round 1's half credit for ST depression under 2 mm removed. A narrowing
  whose ST depression stays under 1 mm (≥ 0.5 mm in two contiguous leads, or flat T) is no longer thrown away: it is asked
  as non-specific ST-T (`nonspecific` on the narrowing's criteria; ST depression named instead earns half, `part`), only
  when no lead (aVR, V1 aside) reaches 1 mm: an OM1 narrowing with 1.1–1.3 mm in I, II and V5 (no contiguous pair) read by
  eye as ST depression and is discarded, as before. 25 new-pass ECGs rendered for the author's check by eye.
- **Now allowed** (all passed in the trials): flutter with an acute or evolving STEMI (mid and proximal LAD, proximal RCA,
  proximal LCx; the ST elevation is read through the flutter waves); first-degree AV block with a proximal or mid RCA infarct
  (acute and old: the P stays visible); WPW with ectopic beats (pauses and SA block still not); PVCs, couplets and NSVT in AF
  and flutter (fired at a fixed coupling after the last QRS when the cycle is caught early; rate capped at 105/min so the
  pause is seen; the premature-beat test is not applied to an irregular rhythm); Wellens with LAFB or LPFB; LAFB + Brugada.
- **RBBB + LPFB** now passes (live and lpfb preset): with a QRS ≥ 120 ms and RBBB the reader's RVH is not counted, and in
  LPFB a q under 40 ms before a tall R in II, III, aVF is the fascicular qR, not an old inferior MI (lpfb preset: q III
  33 ms / 4 mm).
- **Preset fallback**: a scenario that fails on its block preset is built again on the live model (LPFB + mid LAD STEMI reads
  RVH on the lpfb preset and passes live).
- **Still out or discarded**: LPFB + Brugada (reads RVH); junctional + non-specific ST-T (the retrograde P inverts the T in
  II and aVF; no flat T); LPFB + proximal LCx STEMI (axis 89–93°, all models); RBBB + proximal LCx STEMI (fails the RBBB
  check on all models). Old MI and recent infarcts pass at the proximal and mid RCA and mid LAD on every model; the recent
  mid RCA infarct fails on its missing T inversion, not the Q waves, on every model.

## claude/hopeful-brahmagupta-ahil2p round 3: the author's eye check of the 25 new passes

- 22 fine as drawn. LAFB + Brugada out again (by eye too much like pericarditis or an acute MI). A narrowing under 1 mm:
  non-specific ST-T is optional (credited if named, not required); naming ST depression there counts as not present.

## claude/hopeful-brahmagupta-ahil2p round 4: Training ECGs made faster (no engine change)

- Profile (Node, 20–24 random scenarios): 97% of the time is `Sim.run`; a build simulates ~24 s of heart time at ~2× real
  time (a plain sinus heart ~4.5×; inside the step, `_activate` ~90%, of which the lead entry `_ecgEnter` ~40%). The main
  14 s strip (4 s settle + 10 s) is ~90% of it; 30–45% of recipes fail their checks, each costing a full strip.
- **Screening before simulating**: the page drops ECGs that repeat a recent combination (up to 3 running) or that a fully
  right answer would raise the rating by less than 1 (up to 6 running), each after a full build. The page now sends the
  worker the recent combinations and a per-skill gain table (`screenFor`: Glicko gain against ratings 400–3200, step 25),
  and `make` passes such recipes over before simulating them (`screened`; up to 400 per request). The page's drops stay as
  a backstop. The table gives the page's own keep/drop decision in 1116/1116 checked cases.
- **Twin strips** follow the rate (about four beats, 3–6 s; 6 s for irregular rhythms and pauses): the same answer keys in
  60/60 scenarios, ~3% faster.

## claude/hopeful-brahmagupta-ahil2p round 5: fewer discarded Training recipes (300-scenario audit)

Audit (6 × 50 random recipes, ratings 1100–2100): 230/300 passed (77%); failures took 23% of the time. Adopted (free
filters before simulating):
- Hyperacute T out of the random mix (`ABN_W.hyper` 0): 1/12 passed (mid and proximal LAD 0/8: T not tall enough).
- Mobitz I 62–90/min (was 98): at 92 and above the P hid in the T or the pattern came out 2:1 or first degree.
- No recent (2-day) infarct at the PDA, distal or proximal RCA (no T inversion yet); no old infarct at OM2 or distal LCx
  (Q only in III and aVF).
- Atrial tachycardia: the reader's RAE/LAE/biatrial enlargement is not an extra finding (the P on the previous T).
Not adopted after a closer look at the passes as well as the failures: fast AF (130–170) with infarcts or narrowing passed
4/8, and by eye an inferior STEMI at 149/min is plain where the gate's ST measurement missed it (to the author); narrowing
above 100/min passed 11/16. The flutter and atrial tachycardia strips the blind rhythm read rejected (16) rendered for the
author.

## claude/training-as-is round 1: answer keys read from the ECG as it came out (no discards)

The author's direction (2026-11-23): Training discarded about a quarter of its builds (and the variety with them) because
an ECG did not show what was put in. On this branch the key is what the ECG shows (`AS_IS` in `src/training_gen.js`;
`opts.strict` or `setAsIs(false)` restores the gate):
- Rhythm from the engine's beats, not the blind rhythm read (its disagreement is noted in the checks). A graded AV block
  is keyed from the conduction that happened (`AV_KEY`): 2:1, high grade and Wenckebach with 2:1 stretches → Mobitz II
  (the author: 2:1 is always Mobitz II; Mobitz I half for the mixed pattern), complete → complete AV block, first degree →
  sinus with first-degree AV block asked. Hidden P waves, a slight sinus arrhythmia (→ the sinus rhythm of its rate) and a
  regular variable flutter (→ flutter) no longer discard.
- An abnormality whose criteria are not met, that barely changes the tracing (twin), whose ectopic beats did not show
  as planned, or whose pauses did not show is not asked but credited if named (`dropOr`; optional), and leaves the rating
  and the skills. A recent infarct with Q waves but no T inversion yet is asked as Q waves (`asQ`).
- A finding the blind read sees that was not put in is credited if named (optional, `DX_ID`), not a discard.
- Kept discards: not induced, too few beats, the sinus-arrest P check and escape rate, too few atrial foci (WAP/MAT), a
  left-atrial focus whose P is not inverted.
- Round 5's audit exclusions undone (hyperacute T weight 2, Mobitz I to 98/min, recent/old infarct sites): nothing is
  discarded for them now.
- First 20-ECG reading batch for the author (keys in `tools/data/reading/batch1_keys.json`): 20/20 kept on their first
  build, 1.4–21 s each.

## claude/training-as-is round 2: reading batch 1 (the author's reads, `tools/data/reading/batch1_review.md`)

9/20 agreed fully. Four keys were wrong and are fixed: a PVC that set off VF halfway through the strip (a ventricular
arrhythmia the scenario did not ask for now discards), atrial tachycardia with a first-degree block conducting in groups
(a P-wave rhythm dropping beats without an AV block asked for now discards), RBBB read in WPW (RBBB, LBBB and IVCD neutral
with pre-excitation), right axis in WPW not credited (LAD/RAD now optional from the measured axis). AVRT earns half for
AVNRT, as AVNRT did for AVRT. The author's misses were mostly first-degree block and LAFB (not measured by eye) and a subtle
inferior ST depression (−1.2 mm at J+80; to watch). Batch 2 made with the fixes: 20/20 on their first build.

## claude/training-as-is round 3: reading batch 2 (`tools/data/reading/batch2_review.md`); hypokalaemia U wave; reading page

- Keys fixed: AF that turned into a regular tachycardia the engine did not log as a ventricular rhythm (no ventricular beat
  logged for over 2.5 s and twice the usual RR, with no pause or block asked for, now discards; AF must stay irregular in
  both halves of the strip, which also discards AF that came out perfectly regular at 62/min; a regular rhythm whose rate
  changes by over 30% between the halves discards); high-grade AV block keyed Mobitz II with complete AV block half; the ST
  depression region of a multivessel narrowing is where it is deepest; a recent infarct with the ST still up accepts STEMI
  for its Q waves (`alts`).
- Hypokalaemia U wave (the author: too like a P wave): `elecHypoKTail` 0.18 → 0.13, `elecHypoKTailW` 90 → 130 ms: a low,
  broad U running off the end of the T in V2–V3 instead of a separate rounded hump (simulator and Training; ECG library
  image rebuilt).
- Reading batches move to a page (claude.ai artifact "ECG Reading Batches", free-text reads saved per ECG in its store,
  collection `reads`, documents `<batch>-<nn>`; `batches/<batch>` marks one done). Batch 3: 20/20 kept, one on its second
  build.

## claude/training-as-is round 4: reading batch 3 (`tools/data/reading/batch3_review.md`, 14/20)

- Diffuse (multivessel) ST depression: any lead group that shows it is fully right (`anyRegion` on the finding; `score()`
  in `src/training.js` takes any allowed group instead of the deepest one).
- Non-specific ST-T loosened (the author): ST depression under 2 mm at its deepest accepts non-specific ST-T as an equal
  answer (`alts`), after 1.1–1.5 mm inferior depressions were read as non-specific by eye in 3 of 3 cases. From 2 mm ST
  depression is required. `score()` gives full credit for an equal answer without lead groups. Checked with Training's own
  `score()` on the batch 3 reads: ECG 07 (lateral) and 12 (non-specific) 100%; ST depression in a wrong group still half.
- Still to check: whether the J+80 measurement against its baseline overstates the depression the eye sees.

## claude/training-as-is round 5: ST depression measured at the J point

The author: ST depression is judged at the J point (4th UDMI), not J+80. `stdLeads`, `dipped`, the narrowing checks and
regions, the non-specific allowance (`mildStd`) and the simulator's analysis (`src/app.js`) now read `stJ`; horizontal or
downsloping still means the ST at J+80 not 0.5 mm or more above the J point. In this model the depression at the J point is
about the same as at J+80 or slightly deeper (single narrowings 1.0–2.5 mm; 24 site and severity checks: all but one asked,
OM1 at 0.8 not), so the J+80 point did not explain the shallower look by eye; the baseline is the TP segment as it should
be. Most single narrowings stay under 2 mm, where non-specific ST-T is an equal answer.

## claude/training-as-is round 6: "simulated, not asked" on the result screen; checks before replacing the live generator

- What was simulated but did not come out is listed on the result screen (`key.notAsked`: id, site, a plain name such as
  "a recent mid RCA infarct (2 days old)", why): a grey "simulated, not asked" chip, or a note on the student's credited
  chip when they named it; tapping it says why it was not asked, that naming it is credited and that the simulator link
  shows it as simulated (`rowLine`; exposed on `window.ECGTraining` for tests).
- Torsades and VT are excluded from the "no beats logged" and "rate changed partway" checks (their rate swings by nature;
  a torsades strip was discarded by them).
- Checks: 100-recipe audit 97/102 kept (95%; discards: AF turning regular ×2, VF started by itself, too few beats, the
  torsades case, now kept), no errors, median build 5.6 s with the cores shared; blind reader 55/57 (none wrong);
  scorecard 61/66 (as Round 69); Training in app mode on a Pixel 7 profile: first ECG in 5 s, the next in 7 s, scoring
  and the result screen working, no console errors.

## claude/training-as-is round 7: reading batch 4 (`tools/data/reading/batch4_review.md`, 11/20, no wrong keys)

A single narrowing's ST depression now accepts any lead group showing it (`anyRegion`, as for diffuse depression): it does
not localise the artery, and V4 and V5 equally deep were asked as anterior. The other differences were reading calls
(LAFB, RVH read as LPFB, small normal inferior q read as Q, trigeminy named as single ectopics).

## claude/training-as-is round 8: Q waves deeper than 25% of the QRS

The author: a Q wave also counts when deeper than 25% of the QRS height (R plus the deepest negative deflection), with the
existing 30 ms floor (`qBig` in `qLeads`). Without the floor every normal ECG would show inferior Q waves: this model's
normal inferior q is III 31 ms / 3.7 mm (~60% of its QRS), aVF 26 ms / 3.2 mm (~37%), II 23 ms / 2.9 mm (~24%). Normal
ECGs stay clean, and the rule changed none of the 80 reading-batch keys (each batch re-keyed with and without it): every
Q of 30 ms or more there was already at least 2 mm deep, or had no contiguous partner.

## claude/training-as-is round 9: reading batch 5 (`tools/data/reading/batch5_review.md`, 11/20, no wrong keys)

Electrolytes and hypothermia keyed correctly (hypercalcemia ×4, hypocalcemia ×2, hyperkalemia, hypokalemia, hypothermia).
Second batch in a row with no wrong key. Model traits the author's reads exposed (not key errors): small flutter waves in
II (read as sinus with first-degree block), J (Osborn) waves that look like diffuse ST elevation, and tall broad inferior T
waves after an old anterior infarct (read as hyperkalemia).

## claude/osborn-pericarditis round 1: Osborn wave as a notch; pericarditis tried

- Hypothermia's J (Osborn) wave: the outer wall's action potential gets an early notch (new per-cell `notchN`,
  `notchMin`, `notchMs`; `vm()` and two new ECG pieces, `NOTCH` and `NOTCH + 2`, with events at the notch's lowest point
  and its end), deepest `elecOsbornMinMs` 25 ms after the upstroke and back to the dome by `elecOsbornMs` 90 ms. Before, it
  was a lowered plateau climbing back over the whole APD, which drew a downsloping ST like pericarditis (the author read
  it as pericarditis). Now a hump right after the QRS in II and V3–V6 with the ST at baseline. Depth `elecOsbornNotch`
  0.25 (the author: at 0.4 and 0.6 the V3–V4 hump merged into the QRS and looked like an RBBB R′). J hump vs R (mm), II
  1.6/9.9, V3 0.6/5.1, V4 1.2/7.7, V5 1.0/7.9; at 0.4 the V3 R grew 5.1 → 6.1 (hump merging), at 0.6 to 10.3.
- Pericarditis: a late notch option (`pericardNotch`, off) kept the QRS but gave almost no ST elevation; a deeper plateau
  sag pulled the mid-ST below baseline; a larger plateau drop shrinks the R waves and the blind read then calls an
  inferior Q. Proposed (not yet applied): resting shift 14, plateau drop 0.35, atrial injury 20, the strongest setting
  with a clean blind read on three seeds. Awaiting the author's choice.
- Pericarditis's delayed repolarisation (the author's question): `pericardApd` (off) lengthens the inflamed layer's APD by
  that share × outer. With the proposed setting, +8% flattens the T and +18% flattens it further, with the ST still
  raised: the stage 2–3 picture (T flattening, then inversion), not stage 1, whose T stays upright.

- Adopted: Osborn notch 0.25; pericarditis `pericardDv` 10 → 14, `pericardAmpDrop` 0.3 → 0.35, `pericardAtrialDv` 12 → 20
  (a little more ST elevation, ST depression in aVR and PR depression; R waves kept, blind read clean on three seeds). The
  ST is still not concave (the author): every cell's plateau is a straight line, so their sum is straight until the T. A
  wider, earlier repolarisation of the inflamed layer (`pericardRepW`, off) bends the ST into the T but adds a dip after the
  T (the outer layer then finishes before the inner wall); not adopted. A concave ST would need a curved plateau for the
  inflamed layer (a fast early fall then a slower one, built from more straight pieces as the Osborn notch is).
- PR depression with a first-degree block or LAE (the author): the reader's PR level (10–20 ms before the QRS) missed it
  (atria already repolarised with a long PR; a broad P leaves no PR segment). New `prDeep`: the deepest 10-ms level from 90
  ms after the P onset to the QRS (anchored on the P onset: in pericarditis the depressed PR segment can be the last atrial
  peak the P finder takes, which also inflated its P durations); used by the reader's pericarditis read and Training's
  criterion, which also waives PR depression where the PR segment cannot be judged (PR over 200 ms, or under 40 ms from P end
  to QRS). Pericarditis with a first-degree block now measures PR II −0.9, aVR +1.1 mm and is asked; with LAE aVR +0.8 mm.
- Checks: reader 55/57 (pericarditis and Brugada read right), scorecard 61/66; Training builds hypothermia (4 rates) and
  pericarditis (alone, with a first-degree block, LAE, RAE) as asked; the simulator with each condition (worker and
  `?noworker`) without errors; ECG library images rebuilt (hypothermia, pericarditis).

## claude/peri-curve round 1 (experiment, not adopted): a curved plateau for pericarditis

- The notch's end and lowest point are now capped to fit the action potential (`_nEnd`: at most 55% of the APD; `_nMin`: at
  most 40% of that), so a notch is always drawn in the ECG; before, a notch ending after repolarisation began was skipped
  by the ECG pieces (why the round-1 "late notch" showed almost nothing). Hypothermia's output is unchanged (checked equal).
- Pericarditis's curved plateau (`pericardNotch`, off; the plateau drop and sag now apply alongside it): a dip at
  activation recovering by `pericardNotchMs` on a smaller plateau drop (drop 0.2, dip 0.2, 80 ms, sag −0.4) gives a
  saddle-shaped ST in I, II, V5 that passes the reader and every case tried (80, 100, 62/min, first-degree block, LAE, AF,
  where the concavity check passes and the current setting fails). The author: the J point standing out before the dip
  looks like an Osborn wave. Slower recovery (130, 160 ms) deepens the dip (an "M" in V3); gentler dips (0.1, 0.06) keep a
  small knob. Not adopted: with the injury strongest right after the QRS the J point always leads. A concave ST that builds
  into the T would need the inflamed layer's repolarisation reshaped instead (the `pericardRepW` test showed a dip after
  the T; untried: an accelerating plateau decline).
- The author's question (repolarisation timing of the epicardium): yes, but earlier and more gradual with the end kept
  (`pericardKeepEnd` with `pericardRepW`, off): the inflamed layer's repolarisation window widens towards its start only (the
  APD moves earlier by half the widening). The dip after the T goes (it came from the widened window ending late), and the
  ST ramps into the T with no J knob. The T grows (earlier outer-layer repolarisation widens the gradient that makes it):
  II / V3 / V5 T 4.5 / 5.5 / 2.3 mm now, ×1.4 6.1 / 7.9 / 2.9, ×1.6 6.7 / 8.9 / 3.2, ×1.8 7.2 / 9.8 / 3.4; the J point and
  ST elevation unchanged; reader clean to ×1.8, at ×2.5 an inferior Q is read. Awaiting the author.
- Adopted (the author): `pericardRepW` 1.4 with `pericardKeepEnd` (×1.2 and ×1.0 compared; ×1.0 is the old setting): the ST
  ramps into the T with no J knob; T II / V3 / V5 6.1 / 7.9 / 2.9 mm (was 4.5 / 5.5 / 2.3); ST elevation unchanged. AF
  pericarditis now passes the concavity check in every raised lead (the old setting failed it). Reader 55/57 (pericarditis
  read right), scorecard 61/66; Training: pericarditis at 62, 80, 100/min, with a first-degree block, LAE, RAE and in AF all
  asked; hypothermia and Brugada unchanged. ECG library image rebuilt. The curved-plateau dip (`pericardNotch`) stays off.

## claude/loving-noether-jdkvjd round 2: Google Play launch (1.0.0)

- Paywall on (`site.json` `premium: true`); release 1.0.0 (version code 25) built from milestone-1 at PR #26 plus:
  purchases completed outside the purchase sheet (Play Store promo codes, payments confirmed late) are acknowledged on
  every entitlement check (`src/shell.html` `refreshEnts`; the plugin only acknowledges after its own sheet and in
  `restorePurchases`, and Google refunds unacknowledged purchases after 3 days), and Training leaves the unlock page when
  the entitlement arrives there (`src/training.js`).
- `ecgstudio.app/training` is now the app's page (`tools/learn_pages.py` `app_page`: one screen on phones; two Training
  screenshots beside the text on wide screens, from `tools/app_shots.js`); the Training page builds to `app/training.html`
  (the /app preview frames it; `--app` copies it into the Android app). The simulator's "Join the alpha" is "Get the app"
  (to /training); library pages link it too.
- Promo tools: `tools/promo_store.js` (the 30 s Play Store video, `--music`), `tools/music_loop.py`.


## claude/website-fixes round 1: PNG export, arrhythmia gestures, AVNRT/AVRT at fast sinus rates

- **Save PNG** draws the last 10 s as one continuous sheet (the ring buffer rotated to start just after the sweep
  cursor), offscreen at the on-screen size, with no cursor or erase bar.
- **Gestures**: one tap counter for the heart (`countTap`): 3 quick taps on the ventricles start VT (atria: flutter),
  4 start VF (atria: AF), also when the taps land near an artery (the artery's single/double tap is cancelled). An
  artery double tap now waits `DOUBLE_MS` before occluding, so a third tap can still turn it into a burst. Artery touch
  zones are smaller (`arteryAt` reach 12 px; pick tubes 1.8, LM 2.6): on a phone the arteries took 69% of the heart's
  taps, now 35%.
- **AVNRT/AVRT**: induction success is read from the engine's logs (slow-pathway echoes; retrograde-only pathway
  conduction), not RR < 450 ms (sinus tachycardia above 133/min passed that, so induction stopped as if it had
  worked). Both retry 20 ms earlier down to 140 ms. Above 80/min AVRT can't be induced (no window where the pathway is
  refractory and the node conducts), so the sinus drive slows to 60 for 2.5 s first and stays there while AVRT runs
  (the sinus rate sets the AV node's tone; a faster node ends the circuit). The rate slider during AVNRT/AVRT is held
  and applied when the rhythm is sinus again. Browser check at sinus 60/100/130/150: AVNRT 165–216/min and AVRT
  201/min sustained for 20 s at every rate (before: AVRT ended within 3 s above 80/min).

## claude/sinus-escape round 1: SA node slider, escape rate sliders

For making teaching ECGs (the author): a faster junctional or ventricular escape, or none at all (sinus arrest), and
graded sinus node disease.

- Blocks tab: an SA node slider above the AV node and His–Purkinje sliders, its stops named by severity as theirs are
  (Normal, Mild, Moderate, Severe, Complete): mild 2nd-degree SA exit block 4:3, moderate 3:2, severe recurrent sinus
  pauses, complete sinus arrest. The Active blocks list and the reading name what it produces. A tap on the SA node
  opens the sliders (as the AV node's does) instead of a menu (desktop) or cycling (phones).
- Engine: SAN `'pauses'`: the node stops at random moments for 2–3 s (`sinusPauseMin/Max`), the next 2–4 s after
  (`sinusPauseGapMin/Max`): every 10 s window holds a whole pause (checked over 2 min at sinus 60, 72, 100). The
  junctional escape breaks a pause after its cycle (48/min: ~1.25 s), as in life; with it off the whole pause shows.
- Rhythm tab: junctional and ventricular escape rate sliders (`Sim.setEscapeRates`; the ventricular one sets both
  ventricular foci), far left Off, shown once an escape can come on (severe or complete SA node, severe or complete AV
  block, both bundles blocked, an escape beat in the last 10 s, or rates changed). The escape still takes over only when
  conduction from above is lost. The reading names the rhythm at the rate: junctional escape (≤ 60), accelerated
  junctional (61–100), junctional tachycardia (> 100); ventricular escape (≤ 40), accelerated idioventricular (> 40);
  no QRS for 6 s: asystole, or ventricular standstill with P waves (the reading needed two beats and stayed on
  "Acquiring…").
- Share links: `SAN.sa-exit4`, `SAN.pauses`, `je=`/`ve=` (0: off); Reset restores the defaults; a heart rebuilt for a
  condition keeps the rates.

## claude/sinus-escape round 2: one escape slider; the new rhythms in Training

- One escape slider (the author): ventricular when conduction is lost below the AV node (His–Purkinje severe or
  complete, both bundle branches), junctional when lost at the SA or AV node (severe or complete); otherwise the escape
  that fired in the last 10 s; nothing: hidden.
- Training (`training_gen.js`, `training_vocab.txt`): accelerated junctional rhythm (`accelJunctional`: sinus arrest, the
  junctional focus at 65–100/min, measured 60–105; junctional rhythm partly right), accelerated idioventricular rhythm
  (`aivr`: 50–100/min from the five escape sites, measured 45–105; idioventricular partly right), asystole (`asystole`:
  sinus arrest, escapes off) and ventricular standstill (`standstill`: complete His block, escapes off, P waves at
  60–90/min; asystole or complete AV block partly right). The no-QRS strips take VF's path (no measurements). Escape
  rhythms take their limits from `escLim`; `escOff` turns the escapes off (`Sim.setEscapeRates`). Built on the Training
  page through its worker: all four, no errors.
## claude/r-on-t round 1: no QRS on the T wave in AF or after Training's premature beats

The author saw R on T in AF and with PACs. Measured on the ECG (V3: is the previous T still rising when the next QRS
starts?): plain AF and PACs with a normal QT almost never did it; with a long QT they did. AF's ventricular response
draws each RR from 0.55–1.45 of the target, knowing nothing of the QT, so with hypocalcaemia, hypothermia or hypokalaemia
the short cycles put the QRS on (even before the peak of) the T. AF 110 with hypocalcaemia: 4 of 22 beats before the T
peak, and beats dropped; AF 140 with hypothermia: an R on T set off polymorphic VT. Training's PACs and PVCs were timed
from a fixed share of the RR or a Bazett QT, also blind to a long QT.

- `Sim.qtEnd()`: the last beat's T end (90% of the ventricular myocardium it activated repolarised: APD + repW/2),
  cached per beat; 380 ms at 72/min (measured QT 373), 475 with hypocalcaemia.
- AF: an impulse reaching the lower AV node whose QRS would come before that T end − 100 ms − random 0–80 ms (drawn once
  per beat) is not conducted (`_afOnT`, `afQtGap`, `afQtJitter`, `afJoinToQrs`). Checked against the beat that has just
  ended, at the node: a floor set at the previous conduction used the QT of the beat before (too short after a long
  pause), and each wave it blocked re-armed the node and slowed the response; one fixed limit lined the early beats up at
  it and the AF looked regular. Normal-QT AF unchanged (mean rate over 3 seeds: 104 vs 106 at 110, 120 vs 118 at 140);
  long QT: no QRS before the T peak, the response slower (AF 110 with hypocalcaemia: 91/min).
- Training (`training_gen.js`): PVCs (single, bigeminy, AF/flutter, the first of a run) at least `qtEnd() + 40` after the
  QRS; PACs (single, bigeminy, couplet, the first of a run) so that their QRS comes after the T (P' ≥ QRS + qtEnd − 120;
  bigeminy coupling ≥ qtEnd + 10).
- Checks: 33 Training strips with long-QT conditions and premature beats: QRS before the previous T peak 4 → 0. Reader
  55/57, scorecard 61/66, `arrhythmia.js` AF 107 → 100/min (one 10-beat sample; rand stream).
## claude/svt-switch round 1: AVNRT ↔ AVRT directly

Choosing AVRT while AVNRT ran left AVNRT running (the author): `stopArrhythmia` stops drivers, and a re-entry circuit has
none, so the new extrastimulus fell into the running circuit. `startRhythm` now ends a running AVNRT/AVRT first with
`S.shock()` (as choosing sinus already did) when another rhythm is chosen, and AVRT turns the dual AV-nodal pathways off
(as AVNRT turns the accessory pathway off: one circuit at a time). Browser, sinus 72 and 120: AVNRT → AVRT, AVRT → AVNRT,
AVNRT → flutter and AVRT → sinus all switch.

## claude/festive-cori round 1: iOS app safe areas (first run in the iOS Simulator)

- In the iOS WebView a frame gets the whole screen's `env(safe-area-inset-*)` (Android's gives a frame zero). The shell
  already keeps its frames clear of the status bar and home bar, so on iOS the simulator and Training padded themselves a
  second time: a gap at the top and bottom, and, since the padding then covered the header's top-left corner,
  `src/inapp.js` reported the header as covered and the shell hid the module tabs.
- The pages now read the insets through `--sa-t/-b/-l/-r` (`src/template.html`, `src/training.html`; `src/tutorial.js`
  with an `env()` fallback): the screen's insets on the website, zero under `html.inapp`. Website and Android unchanged.
- Checked in the app preview at 402×874: `--sa-t` 0 in both frames, the corner on the header, the tabs showing. Still to
  check in the iOS Simulator; the tutorial card sits 58 px under the frame's top, so it moves up by the status bar's height.
- The tutorial's ring stays on the screen (`src/tutorial.js` `place`): around a full-width panel at the bottom (Training's
  keyboard and result) it was drawn 2–4 px past the left, right and bottom edges and cut off. Checked at 402×874: the
  ring 2 px inside the edges on steps 8 and 12.

## claude/festive-cori round 2: iOS purchases, and an app-only build

- Purchases on iOS (`src/shell.html`): the plugin has no `purchaseState` there, so the shell asks for StoreKit's current
  entitlements (`onlyCurrentEntitlements`: verified, this Apple ID's only) and drops any revoked (refunded) one; Android
  keeps `purchaseState === '1'`. A "Transaction pending" error (Ask to Buy) is a pending purchase. The shell sends the
  store's name with `ents` (`the App Store`/`Apple ID`, `Google Play`/`Google account`) for Training's messages (the
  button while the store opens, payment pending, nothing to restore). The App Store Connect product id is `training`, as
  on Play.
- Checked with a stand-in Capacitor in the built `app/www` (402×874): iOS owned → unlocked, refunded or none → locked,
  pending purchase and empty restore toast the App Store / Apple ID; Android purchased → unlocked, pending → locked.
- `python3 tools/build.py --app-only` (app/'s `npm run build`; `npm run sync:ios` adds the iOS sync) writes `app/www/`
  from memory and nothing else, so building the app on the Mac leaves git clean. Checked: the same `app/www/` as
  `--app`, and no tracked file changed.

## claude/festive-cori round 3: one version number for Android and iOS

- `app/package.json` `"version"` (now 1.0.0, the version on Google Play) is the app's one version number: Android's
  `versionName` reads it in `app/android/app/build.gradle` (Groovy's JsonSlurper), and `tools/ios_version.js` (run by
  `npm run sync:ios`) writes it to the Xcode project's `MARKETING_VERSION` with a build number from the UTC date and time
  (`CURRENT_PROJECT_VERSION`, YYMMDD.HHMM, always higher). Checked on a freshly generated Capacitor iOS project: both
  settings in both build configurations. The release routine for the website and both apps: docs/APP_PLAN.md.
- The build number is set only for a build going to Apple: `npm run release:ios` (sync, then `tools/ios_version.js`);
  `npm run sync:ios` leaves the committed Xcode project (`app/ios`, on `milestone-1` since its first commit from the Mac)
  unchanged, so day-to-day Simulator builds leave git clean.

## claude/festive-cori round 4: iOS icon, splash and export compliance

- The iOS icon and launch screen were Capacitor's placeholders (Apple rejects a placeholder icon). Generated from the
  Android app's sources in `app/assets` (`npx @capacitor/assets generate --ios`, background `#0b131a`): the 1024 px icon
  and light/dark splash images in `app/ios/App/App/Assets.xcassets`; the three placeholder splash files removed.
- `ITSAppUsesNonExemptEncryption` false in `app/ios/App/App/Info.plist` (the app uses only the system's HTTPS), so App
  Store Connect does not ask about export compliance for each build.

## claude/round-3 round 1: tutorial LAD view, touch Blocks sheet, fixed heart on desktop, Training reports

- Tutorial, "tap the LAD": a new camera preset `lad` (world direction [0.75, 0.17, 0.63]: 50° toward the patient's left,
  10° from above). From the front of the chest the LAD runs down the heart's left border at a glancing angle (68% of it
  tappable); in this view it runs down the middle (97%). A scan of yaw −40…65° and pitch 0/20° chose it.
- Phones and tablets: the Blocks sheet hides the SA/AV/His sliders until the SA or AV node is tapped, or while an SA, AV
  or His block is on (`syncAvVisible`, `ui.avShown`, cleared when the sheet closes); the desktop panel always shows them.
- Larger screens: the heart no longer shifts aside when the control panel opens or closes (`resize3D`: no horizontal view
  offset); the panel covers it. Checked at 1280×720, 1440×900, 1920×1080: the heart stays put.
- Training (problem reports 2026-11-27): a posterior STEMI in the blind read also accepts ST depression and posterior MI
  (seen as ST depression in V1–V3); a recent infarct always accepts ST elevation (residual at 2 days); an infarct of a day or
  more with R > S in V1 accepts a dominant R in V1 (not RVH); no hypokalaemia with AF (the U wave is lost); flutter and
  variable flutter must pass the blind rhythm read also in "as is" mode (`strictRead`: rebuilt otherwise; measured 4 of 14
  flutter and 4 of 6 variable flutter strips read as AF, sinus or SVT).
- Seen on the way: fast AF (150–170/min) fell into an unlogged ventricular re-entry in 5–8 of 12 ten-second runs before
  the R-on-T fix and 0–2 of 12 after; Training rejects those strips and rebuilds.

## claude/round-3 round 2: VF that does not look like torsades; SA node wording; Q-wave credit; PNG of a short page

- VF (the author: "looks very similar to torsades"). The 12 fixed foci (140–240 ms) each swept most of the ventricles: large,
  repeating complexes with a turning axis, as torsades. Now (`vfScatter`): 6 random spots of ventricular muscle every
  10–30 ms, only recovered patches responding, so wavelets are many, small and colliding; a fixed patchwork of refractoriness
  for each episode (`vfApdHet` 0.2: each cell's APD 0–20% longer) keeps them from settling into one rotor (without it, one of
  four 20 s runs became a regular wave at 0.99 organisation); an APD floor in VF (`vfApdMin` 120 ms) stops a degenerate state
  in which patches re-fired the moment they recovered (~600/min, ~3 mm, twice the computing). Measured on the app's heart
  (hypertrophyOptions anatomy: the plain Anatomy that most tools use behaves differently) over 20 s, four runs: 297–339/min,
  16–20 mm in II, organisation (share of power at the dominant frequency, per 4 s) ≤ 0.85, ~880 ms of computing per simulated
  second (old VF ~800). A lower rate (a wait after recovery, ~300/min) brought back large organised waves: the difference from
  torsades is organisation, not rate. `tools/rhythmread.js`: VF also when the strip has no baseline (iso < 0.06), no separable
  complexes (width ≥ 250 ms) and an irregular cycle (CV > 0.15): the new VF's smooth waves can correlate up to ~0.9. Reader
  55/57, scorecard 61/66, Training VF read as VF (4 of 4); the shock ends it. (Testing note: parameters set with
  `Object.assign(S.P, …)` change the shared model's P for every later Sim in the process: one setting per process.)
- `tools/seo_shots.js` waits for a full 10 s page since the scenario loaded (VF is read at once and its image had ~1 s of
  trace); the VF library image is redone.
- Save PNG: a page not yet full (under 10 s since a reset or a new scenario) is drawn from the left, as on screen.
- The Blocks note and the phone help name the SA node with the AV node and His bundle as opening the sliders.
- Tablet tutorial: the heart was off centre because of the panel shift removed in round 1 (the sheet counted as the panel);
  now centred in every tutorial view (iPad mini, iPad 7th gen).
- Training: ST elevation named for a recent infarct's Q waves counts fully when the ST is still up in those leads, half
  ("more exactly: Q waves") otherwise (the author: losing all the marks was unfair); both recent-infarct branches.

## claude/round-3 round 3: heart centred between the bars; smaller VF

- The heart is centred in the space between the tab row and the view bar, measured in `resize3D` (it was shifted down by 6%
  of the pane's height: in the tall, narrow pane of a tablet held sideways it sat ~40–50 px low; the author). Measured over
  the outside, LAD and four-chamber views: within 5 px of the usable centre on desktop (1440×900, 1280×720), tablets
  sideways (iPad mini, iPad 7th gen, Galaxy Tab S4), iPads upright and an iPhone both ways.
- VF amplitude (the author: "much lower"): the leads are scaled by `vfEcgGain` 0.35 while VF runs, easing in and out over
  ~0.5 s. Lead II and V3 (5th–95th percentile): 16–20 mm → 5.5–7 mm, coarse VF as usually seen (3–10 mm); rate and
  disorder unchanged. Reader 55/57; Training VF read as VF; the library image redone.

## claude/round-3 round 4: touch layout for tablets held sideways

The desktop layout on an iPad mini held sideways (1024–1133 px) wrapped and scrolled (the author): the tagline on two
lines and Get the app on three, the rhythm-strip buttons and the measurement chips on two rows, the view bar cut off at
Apex, the floating panel over a third of a narrow heart pane; the same in the app. Touch tablets held sideways
(`MQ_TABL`: coarse pointer, landscape, 900–1400 px wide, over 500 px tall: iPad mini to the 12.9" iPad Pro, website and
app) now take the touch layout of tablets held upright (body `m t tl`): the compact header (speed, pause, ⋯ menu), the
full 12-lead sheet, the sheets and the Blocks sliders as on an upright tablet; heart (40%) and ECG (60%) side by side; the
tab bar under the heart pane only and its sheets over the heart (`--heartR`, set in `sizeSheet`); the full-screen ECG
without rotation. The first-paint script knows tablets too (no desktop flash). Checked: iPad mini (website and app),
1180×820, 1366×1024: no sideways scroll, no wrapping; upright iPads, desktops (a 1024 px window with a mouse included) and
phones unchanged.
- (round 4) The rhythm reading sits above the ECG on phones and tablets too, as on the desktop (the author); tapping it opens
  it downward. The full-screen ECG keeps it as its side column.
- (round 4) The opened rhythm reading (phones and tablets) drops down over the ECG as a panel (shadow, its own scrolling,
  up to 75% of the pane) instead of growing into it: the pane keeps the closed reading's height at its top (`--interpH`),
  so the ECG keeps its size and place (it squeezed a phone's lead strips to a sliver; the author). A tap outside closes it.

## claude/cleanup round 1: documents and code tidied for handoff (2026-11-28)

A review of what a new session reads and of unused code; no behaviour changes (every validation output identical, below).
- **Documents.** `CLAUDE.md` rewritten: current build, a code map, the validation set with today's baselines (reader 55/57,
  scorecard 61/66, fullcheck iErr 1 / axErr 5.67), two traps found this month (the app's heart is `hypertrophyOptions({})`,
  not the plain anatomy most quick tools use; `Object.assign(S.P, …)` changes the shared model), how to work with the
  author. `docs/HANDOFF.md` rewritten for 2026-11-28 (it still described 2026-11-10: Training "as is" unmerged, reader
  47/57, app 0.1.0). New: `docs/APP.md` (the app's state, releases, signing, billing, testing purchases: the current parts of
  the app and premium plans), `docs/VIDEO_TOOLS.md` (the video commands and lessons, from the handoff), `tools/README.md`.
  Finished plans (`APP_PLAN`, `PREMIUM_PLAN`, `TUTORIAL_PLAN`, `PLAY_LISTING`, `GEN_EXCLUSIONS`) and unreferenced images
  moved to `docs/archive/`. `docs/TRAINING_TEXT.md` regenerated (the new rhythms); `docs/SIMULATOR_TEXT.md`'s rhythm table
  brought up to date (escape rhythms, the SA node slider, asystole, ventricular standstill); this file's opening "Status"
  section marked historical, with a note on how to use the file. README: the facts brought up to date.
- **Code.** Removed: `Sim.clearBlocks`, the unused `fascs` (engine), `voxCentroid`, `avStep` and the old AV tap-cycle table
  (app; `setAV(0)` became `clearAV()`), and the unused parameters `matClMin`/`matClMax`. The engine no longer loads the old
  cylinder torso field in Node: with `limbTorso2` it had no effect (largest difference in any lead, any sample: 0); its file
  was an identical duplicate of `tools/data/torso_leadfield.json` and is removed from `src/`.
- **Tools.** 16 one-off research tools nothing referred to moved to `tools/research/` (paths rewritten and checked; one,
  `fibresearch.js`, was broken and now resolves). The batch 6 reading key saved to `tools/data/reading/batch6_keys.json`.

## claude/adoring-faraday-b281vx round 1: app version 1.0.1 (2026-11-30)

The app's version goes from 1.0.0 to 1.0.1 (`app/package.json` and its lock file) for a new Google Play release with the
fixes merged since 1.0.0. Android's `versionName` reads it; the version code stays the workflow's run number. After the merge
into `milestone-1`, the release AAB is built by the Android app workflow on `milestone-1` ("release" ticked).

## claude/adoring-faraday-b281vx round 2: Claude may merge its own pull requests (2026-11-30)

At the author's request, Claude merges its own finished pull requests into `milestone-1` without asking (CLAUDE.md,
Conventions), then brings `app-1` up to it. `.claude/settings.json` allows the merge command so it runs without a prompt.

## claude/adoring-faraday-b281vx round 3: 1.0.1 live on Google Play (2026-11-30)

The 1.0.1 release bundle (Android app workflow run 32 on `milestone-1`, version code 32) was uploaded and rolled out on
Google Play. Measured on the app's heart, no change made: occluding an obtuse marginal further down (40% and 70% of its
length) gives the same lead groups as at its origin, only smaller (OM1 ST in I 4.7 → 3.4 → 2.1 mm at 1 h; OM2 ST in III
7.1 → 7.3 → 5.5 mm), so the one marker per marginal stays. A first-septal occlusion gives T inversion in V1–V3 from 12 h on,
but with QS complexes there (R 4.6 → 0.4 mm in V2), an evolved septal infarct rather than Wellens (R waves kept, no Q),
which the Wellens control models.

## claude/adoring-faraday-b281vx round 4: Wellens type B, higher up the LAD (tried, not kept) (2026-11-30)

The author asked to move Wellens type B higher up the LAD (its deepest T is in V4, textbooks centre it on V2–V3). On the
app's heart: `wellensAt` 0.14, 0.1, 0.05 and 0 (the area from further up the LAD) kept V4 deepest (−10 to −11 mm) and added
the first diagonal's area (T inversion in I and aVL to −8.8 mm, taller inferior T). V4's T comes from the lower anterior
wall: leaving out the apex (apicobasal UVC < 0.3) with `wellensB` 2.2 moved the deepest T to V3 on one beat (V1 −1.6,
V2 −3.6, V3 −5.2, V4 −2.6 mm), but the 10 s library page showed an upright V4 T and biphasic V2–V3 (type A's look), worse
than the current deep symmetric inversion over V2–V5. Not kept; recorded in the handoff's settled questions.

## claude/adoring-faraday-b281vx round 5: reading batch 7, ischaemia (2026-11-30)

Twenty ischaemia ECGs for the author on the "ECG Reading Batches" page (batch 7, images `b7/`), made with the live
generator in "as is" mode (`G.make({ focus: 'ischemia', target: 1250–1850, adjust })` with the rhythms that take no
findings weighted 0, items without an ischaemia finding skipped) and picked from 39 for spread: anterior, inferior and
lateral STEMI (pLAD, mLAD, dRCA, PDA, OM1, pLCx, LM evolving), hyperacute T (pRCA, mRCA), recent and old infarcts
(pRCA, mRCA, PDA, OM1 with LPFB), narrowing (mLAD, pLCx, pRCA + pLCx) and Wellens type B, on sinus, AF, MAT, Mobitz I,
junctional and wandering-pacemaker rhythms. The sheets are drawn (PIL) from each item's own recorded 12 leads, so the
images are the traces the keys were read from. Key: `tools/data/reading/batch7_keys.json`.

## claude/adoring-faraday-b281vx round 6: reading batch 7 scored (`tools/data/reading/batch7_review.md`, 16/20)

The author's reads (no calipers): 16 of 20 fully right, the best batch so far (batches 1–5: 9–14). Misses: a hyperacute
inferior T (08), accelerated junctional read as flutter under a right-arm tremor artifact (09), the aVR / multivessel
pattern not named (16), a 3:2 Wenckebach read as Mobitz II (18). No wrong keys. New open item: LBBB in AF at ~136 widened
to 205 ms, not asked by the generator and read as RBBB by the reader (ECG 20).

## claude/adoring-faraday-b281vx round 7: no tremor on junctional rhythms; LBBB at fast rates (2026-11-30)

From reading batch 7:
- **Tremor artifact on rhythms read by their missing P waves** (ECG 09: accelerated junctional under a right-arm tremor read
  as flutter): `sampleArt` gives junctional, accelerated junctional, idioventricular and AIVR only baseline wander or mains
  hum (20,000 samples at target 2300: no tremor on them; other rhythms unchanged).
- **LBBB at 130/min and faster** (ECG 20: AF with LBBB and an inferior STEMI): the ECG was right (QS in V1, notched R in V6),
  but the reader's QRS end needs 8 ms of quiet and the discordant ST-T starts at once at fast rates, so the search ran on to
  on + 220 ms: QRS 204–205 ms, the LBBB check failed (positive share in I/V6 under 60% over that window) and the reader called
  RBBB with a STEMI. The engine's end of ventricular activation was only a floor for the QRS end (`minOff`); it is now also a
  ceiling (`maxOff` = that end + 20 ms) in the generator's reads. LBBB at 72: 124 ms, unchanged; at 130 and 145 (sinus
  tachycardia): 143 ms, read and asked as LBBB; ECG 20's recipe: 151 ms, asks the STEMI and the LBBB. The reader's own
  validation (`node tools/reader.js`) passes no `maxOff` and is unchanged.
- Re-keyed batches 6 and 7 (40 recipes): 38 identical keys and QRS widths; batch 7 ECG 20 as above; batch 6 ECG 06 (AF,
  hypocalcaemia, PVC) now leaves the PVC unasked (1 of 2 PVCs wide and premature), the same with the code before this round:
  an earlier engine change, not this one.

## claude/adoring-faraday-b281vx round 8: aVR ST elevation stays optional (2026-11-30)

Asked whether diffuse ST depression with ST elevation in aVR (reading batch 7, ECG 16) should require "ST elevation in aVR":
the author said no. ST depression in any lead group that shows it stays fully right; aVR elevation stays a bonus. Recorded in
the handoff's settled questions. No code change.

## claude/adoring-faraday-b281vx round 9: answer-key self-test and the key errors it found (2026-12-01)

Two problem reports from the live Training (2026-11-30):
- AF with an old proximal circumflex infarct: the key named and highlighted Q waves in II and aVF ("Q waves in II, aVF,
  V5, V6: old lateral infarct"); on paper they are 3 mm, 31–33 ms q's in front of a 1–2 mm r and a 7–9 mm S, which pass the
  generator's Q rule (30 ms and 2 mm) but are not infarct Q waves to a reader.
- Sinus arrhythmia with a 12 h evolving proximal circumflex infarct: the ST elevation missed its criteria (V6 1.4 mm, V5 0.9),
  so "as is" left the infarct unasked and the key was the rhythm alone, while V1–V4 showed 2.2–2.7 mm of ST depression. The
  "also true" net for ST depression took horizontal or downsloping only; V3 sloped up (2.2 mm at J, 1.6 at J+80), so V2 and
  V4 were not contiguous and naming the depression was marked wrong.

A self-test (`tools/keyaudit_gen.js` + `tools/keyaudit_check.js`): 240 items from the live generator (half with the ischaemia
focus, targets 900–2300), each key checked against the median-beat measurements it was read from, by the checker's own
criteria. Old code, 220 readable items: 3 unlisted visible changes (reciprocal inferior ST depression of recent anterior
infarcts), 12 weak named leads (10 the old pLCx infarct's inferior q, two 30–38 ms q's before a larger R), 16 unasked
ischaemic findings with changes still visible (hyperacute T with the ST already up, narrowing with T inversion, STEMI
under its criteria, recent infarct without its Q). The fixes, all in `src/training_gen.js`:
- Q waves named in a line or highlighted only where clear (`qClear`: V2–V3 any q; elsewhere QS, 40 ms, or 30 ms at least half
  the QRS's largest deflection); the old and recent infarct criteria need such a Q in the asked region. The others stay
  accepted through the regions allowed.
- ST depression accepted as also true when 1 mm at J and horizontal or downsloping, or upsloping but still 0.5 mm down at
  J+80 (`stdSeen`).
- Not kept ("as is" no longer drops these): an ischaemic finding under its criteria with ischaemic changes still on the
  ECG (`ischSeen`); ectopic beats that fired but not as planned (an atrial run conducted wide looks like VT); LBBB, RBBB or
  WPW under its criteria with a QRS of 120 ms or more (the Sgarbossa line said "despite the LBBB" with the LBBB unasked).
Rebuilt, the same 240 recipes: 26 rejected (the generator samples another), 0 errors in 196 readable items (one
wide-escape complete block: secondary ST-T, skipped as the key leaves the bundle branch blocks neutral).

## claude/adoring-faraday-b281vx round 10: app version 1.0.2 (2026-12-01)

The app's version goes from 1.0.1 to 1.0.2 for a Google Play release carrying the answer-key fixes of round 9 (and the
tremor and fast-LBBB fixes of round 7): paying users read Training from the app's own copy of the pages.

## claude/adoring-faraday-b281vx round 11: hyperacute T saved as an open item (2026-12-01)

From the self-test's frequency breakdown (214 kept, 26 rejected of 240): hyperacute T was asked in 0 of 9 planned ECGs.
The author: an engine fix, saved for later (handoff, open items). Also measured for the author, no change: a narrowing's
time course on the app's heart (pLAD, pRCA; 0.25 h to 30 days): ST depression and T change plateau from 1 to 4 h (pLAD:
V4 −1.3 mm at 1 h, II −1.5 at 4 h; pRCA: II −1.9 at 1 h, −1.8 at 4 h; at 12 h about two thirds of that; at 15 min about
half), the inner wall past the death threshold has died by 4 h (pLAD 1935 cells, pRCA 222: a subendocardial infarct, no Q
waves), and by 24–48 h the ST is within about 0.5 mm of baseline and the T back to normal, staying so to 30 days.
(Corrected the same day: first written as "peak at about 1 h, dies by 6 h", from too few time points.)

## claude/adoring-faraday-b281vx round 12: unasked ischaemia that still shows is asked as it is (2026-12-01)

The author chose the alternative to round 9's rejection: "we need to teach students to notice these abnormalities; things
that are borderline are cases where non-specific ST-T abnormalities are accepted, but the student should realise that they
are not normal". When a planned ischaemic finding misses its own criteria (`criteria()`) but `ischSeen` finds ischaemic
changes on the median beat, and no other ischaemic finding is asked, the key now asks what is visible (`seenIsch`):
- ST elevation (the steLeads rule) when present, the lead group where it is highest required, the others accepted;
- otherwise ST depression as seen (`stdSeen`), any group that shows it fully right (as for a narrowing);
- Q waves where clear (`qNamed`), the deepest group required;
- T inversion (the twiLeads rule), the deepest group required; with ST depression in the same lead groups it is the same
  change (ST-T changes) and only also true;
- under 2 mm (ST depression or T inversion), a non-specific ST-T abnormality is an equal answer (the mildStd rule).
Each line says the change is not a normal ECG and where it comes from ("Here it comes from a narrowing of the proximal
circumflex."); the planned finding stays "simulated, not asked" with its criteria and is credited if named. Of the 26
recipes round 9 rejected, the 20 rejected for this are kept with such keys (the checker: 0 errors; its droppedVisible
check now passes when an ischaemic finding is asked in place); the other 6 (ectopy not as planned, LBBB/WPW unasked with
a wide QRS) are still rejected. The author's problem report 2 (12 h proximal circumflex infarct) now asks ST depression in
V1–V4 (any group showing it), Q waves in V5–V6 and T inversion in I, aVL (under 2 mm: non-specific ST-T also right).

## claude/adoring-faraday-b281vx round 13: ischaemia key lines give the cause, short (2026-12-01)

The author: Training's explanations should say what caused the finding, short ("Acute inferior STEMI: proximal RCA 1 hour
post infarct. Reciprocal changes in I and aVL"); why ST rises or Q waves form stays in the Learn section. Every ischaemia
line is now "the finding: its cause on this ECG" (`causeOf`: the artery and the time since occlusion, "1 hour after
occlusion" rather than "post infarct" since the muscle is still dying at 1 h; "old … infarct"; "… narrowing"), then a short
note where it applies (`recipNote`: reciprocal ST depression in the facing-away limb leads, I/aVL for an inferior STEMI,
II/III/aVF for an anterior or lateral one; ST depression in V1–V3 with an inferior or lateral STEMI, "posterior wall
involved"; the evolving stage; ST up in aVR; a recent infarct's raised ST). Covered: acute, evolving, recent and old
infarcts, hyperacute T, narrowing, multivessel narrowing, STEMI in LBBB (Sgarbossa), Wellens A and B, and the visible
changes asked in place of an unasked ischaemic finding (round 12). Examples: "Inferior Q waves: Old distal RCA infarct.";
"Evolving inferior STEMI: Distal RCA, 4 hours after occlusion. Past its peak, Q waves forming. Reciprocal changes in I and
aVL. ST depression in V2 and V3: posterior wall involved." Non-ischaemic lines and "also true" lines unchanged. Twelve
rebuilt items: key self-test 0 errors.

## claude/adoring-faraday-b281vx round 14: the author's edits to the ischaemia lines (2026-12-01)

The author edited round 13's lines (handoff: "Training explanation style"): evolving "Evolving inferior STEMI with Q waves
(and early T inversion at 12 h): Distal RCA, 4 hours after occlusion."; recent "Recent inferior infarct: Mid RCA, 2 days
after occlusion."; narrowing "Subendocardial ischemia: First obtuse marginal narrowing."; multivessel "Diffuse
subendocardial ischemia: Proximal RCA, proximal circumflex and mid LAD narrowed."; Sgarbossa "Acute inferior STEMI in LBBB
(Sgarbossa criteria): Distal RCA, 1 hour after occlusion."; the visible changes asked in place of an unasked ischaemic
finding without "not a normal ECG" ("Septal and anterior ST depression: Proximal circumflex, 12 hours after occlusion.");
hyperacute and Wellens to match. "ST depression does not localise the artery", the aVR, management and scoring asides are
gone. The ST depression chips (ST depression, reciprocal, posterior MI) beside an asked STEMI now carry the depression
(`depressionNote`): the reciprocal leads, "ST depression in V2 and V3: consider posterior wall involvement" with an inferior
or lateral STEMI, "Consider right sided involvement" (ST elevation of 1 mm or more in V1 with an inferior STEMI; also on the
STEMI chip; III above II was dropped as a trigger: it points to the RCA, not the right ventricle), and any other depressed
leads. Not with LBBB (Sgarbossa). Checked on 12 rebuilt items and two proximal RCA STEMIs (V1 +2.1 mm: right sided shown).

## claude/adoring-faraday-b281vx round 15: the other findings' lines: finding, criterion, measurement (2026-12-01)

The author: outside ischaemia, show the finding, then the criterion, then this ECG's measurement ("First degree AV block:
PR >200 ms (240 ms)"; "Left anterior fascicular block: Axis −30 to −90 (−60)"); a PVC names its beat and ventricle; the
cause matters less than the criteria. `criteriaLine` (avb1, LAFB, LPFB, LBBB, RBBB, WPW, LVH, RVH, RAE, LAE, BAE, hypo- and
hypercalcaemia with the QTc) states the threshold the key checks (LAFB −45 to −90°, the ACC/AHA cut-off the key uses, not
−30) with the measured value; `ectopyLine` gives the beat numbers on the 10 s strip and, for ventricular beats, the chamber
of the simulation's ectopic focus (`sim.ectCell`, left or right ventricle; one focus per ECG); runs give their rate.
Static lines in the same style: pericarditis "Diffuse concave ST elevation", Brugada "Coved pattern in V1 and V2", hyper-
and hypokalaemia, hypothermia, SA exit block, sinus pause. Checked on one built item per finding (31). Rhythm lines unchanged.

## claude/adoring-faraday-b281vx round 16: 1.0.2 on hold (2026-12-01)

The 1.0.2 release AAB (Android workflow run 37) was not uploaded and is out of date (it predates rounds 12–15). The author
is still refining Training: build a fresh release AAB from `milestone-1` when asked. Handoff updated.

## claude/adoring-faraday-b281vx round 17: tips, the conduction sliders on desktop, a white AV node (2026-12-01)

- **Tips (the author's text):** desktop Rhythm "Click on the heart to stimulate an ectopic beat. Multiple clicks can trigger
  fibrillation." (measured: six clicks 180–250 ms apart on the ventricle start VF); Ischemia "Click a coronary artery to
  narrow it, double-click to occlude it. Click a marker again to remove it."; the drag hint "Drag to rotate · Two fingers to
  pan and zoom" on devices with a touch screen (with a mouse or a trackpad two fingers do not pan: "Drag to rotate · scroll to
  zoom" stays there). The hint shows on the desktop layout only. Phone notes unchanged.
- **SA/AV sliders:** the desktop Blocks panel always showed them (by design since 2026-11-27, touch only hid them); now every
  layout hides them until the SA node, AV node or His bundle is clicked, or while an SA, AV or His block is on, and the
  desktop hides them again on leaving the Blocks tab (`#avCtl` starts hidden). Checked: desktop 1440×900, iPhone 13
  (both orientations), iPad Mini (both).
- **AV node and His bundle:** thicker (AV node 1.5 → 2.4, His 1.4 → 2.0; touch 3.0 and 2.6) and white at rest like the sinus
  node (`C.node`), so they read as the parts that open sliders; activation still lights them blue and a block still colours
  them; the slow pathway (dual AV node) keeps its own size and yellow. A sphere marker was tried and removed (the author:
  it would cover the conduction animation and the dual pathway).

## claude/adoring-faraday-b281vx round 18: orthodromic AVRT starts at any sinus rate (2026-12-01)

The author: orthodromic AVRT could not be started at some sinus rates. Measured with the app's induction (LAA
extrastimulus 270 ms after a sinus beat, 20 ms earlier per failure down to 140; app's heart, left lateral pathway): sinus
55–150 start at 270 ms (above 80 the drive already moved to 60 first), sinus 40 and 50 fail at every coupling. The drive now
moves to 60/min for 2.5 s whenever the rate is outside 60–80 (was only above 80), as before held while AVRT runs and
restored when the rhythm is sinus again. Node: sinus 30, 40, 50, 58 start AVRT (201/min); page (desktop): sinus 40, 50, 72
and 120 read "Orthodromic AVRT" after choosing it.

## claude/adoring-faraday-b281vx round 19: antidromic AVRT; every rhythm from every rhythm (2026-12-01)

**Antidromic AVRT** (simulator only; the author: not in Training, where it would read as VT). Feasibility, measured on the
app's heart: an early left-atrial beat never started it (the AV node conducted it too, so nothing came back up); a
right-ventricular extrastimulus went up the pathway before the AV node (one shared refractory period both ways). The
engine's accessory pathway takes options: `setAccessoryPathway(loc, { antegradeOnly, delay, erp })` (off by default). With
an antegrade-only pathway the circuit ran one lap and the AV node blocked the second (recovering ~190 ms after its first
retrograde conduction); a pathway delay of 40 ms (or a sinus rate of 90) gives it time. The scenario: antegrade-only,
delay 40 ms, ERP 240 ms, sinus held at 60/min for 2.5 s, an RV apical extrastimulus 300, 340, 380 or 420 ms after the next
QRS (the sinus beat reaches the ventricles ~110 ms after it fires): antidromic AVRT at ~178/min, fully pre-excited QRS
~171 ms (left lateral pathway: positive in II, III, aVF, V1–V4), the rhythm reader reads VT. App: menu entry under
orthodromic AVRT; `antidromicNow` (the antegrade-only pathway down and the AV node up, four times in 3 s) for the menu,
the readout ("Antidromic AVRT") and the Learn entry (features; pitfalls: indistinguishable from VT on one ECG); the
adenosine button, the held sinus rate and share links (`a=antidromic`) as for the other circuits. The pathway goes back to
normal (`setAntidromicPath(false)`) on any other rhythm, a shock, and whenever the circuit has ended (adenosine, a failed
induction).

**Every rhythm from every rhythm** (the author asked for it): a browser test (desktop) starts each of the 11 menu rhythms from
every other, the 110 ordered pairs once each (an Eulerian circuit, four browsers), checking the menu and the readout (sinus:
"sinus rhythm" at the set rate) and that the antidromic pathway is only on in antidromic AVRT; plus a shock out of
antidromic AVRT. First run: AVNRT, orthodromic and antidromic AVRT failed after flutter: stopping flutter left its wave
circling the atria (read as sinus tachycardia) and the inductions are timed from the sinus node. Leaving flutter now ends
the circuit in the atria as leaving AF does (`leaveFlutter`: stop, `resetAtria`). Second run: 110 of 110 pairs and the
shock pass, no page errors.

## claude/adoring-faraday-b281vx round 20: 1.0.2 release bundle (2026-12-01)

The author asked for the 1.0.2 Play Store file: Android workflow run 45 on `milestone-1` (65647d3, after rounds 7–19),
release AAB `ecgstudio-release-aab`, version code 45. Handoff updated (the run 37 AAB is out of date).

## claude/beautiful-hypatia-kf0tl9 round 1: the course prototype, units 1–3 (2026-12-03)

The author asked for a prototype of the lessons from their storyboard (Google Doc, units 1–3 edited), on a branch, not
merged into `milestone-1` until all lessons are complete and ready for testing.

**Where:** the simulator page with `?learn` (home: the lessons and tests), `?learn&lesson=1.2`, `?learn&test=1`. With
`?learn` the page steps the engine itself (no worker, as `?noworker`), so a beat can be frozen at an exact moment.
- `src/learn.js`: the player. The storyboard's five layouts are body classes (`lay-A` heart above the lesson sheet,
  `lay-B` large heart for a tap with one lead below, `lay-C` choices under a small dimmed heart, `lay-D` a graph in the
  sheet under a smaller heart, `lay-E` no heart: tests); on wide landscape screens the heart sits on the left. Steps carry
  `kind` (Set-up, Teach, Predict, Watch, Explain), `layout`, `heart` (view, tint, valves, fibrous rings, arteries, leads,
  speed, pause, quiet heart, pacing, a beat and a freeze `stop` timed from the sinus node, the QRS or a cell), text, parts
  (shown one after another), strips, graphs (a cell's action potential, live or fixed; pacemaker curves), tap tasks and
  questions. Tests: tap, choice (with strips or small graphs), order (tap in sequence) and graph (tap the plateau), a
  score with the lessons to revisit. Progress in localStorage (`ecgstudio.learn`). Handle for tests: `window.ECGLearn`.
- `src/app.js`, `learnApi()` (`window.ECGStudioApp.learn`): views, tints by region (`LV`, `SEPTUM`, `ANTERIOR`, the
  artery territories, …), valve and fibrous-ring highlights, artery highlights, a lead subset, page points for rings,
  picking (lead, conduction system, valve, artery, tissue), a quiet heart (sinus arrest, escapes off) with `stimulate`,
  live strips. The lessons' strips fit their rows (at most 10 mm/mV; less where 3 mV would not fit) except the paper
  lesson (3.6), which keeps 10 mm/mV; the lessons draw the heart vector in the frontal plane (what the limb leads see).
- `src/learn/lessons.json`: the text, word for word from the storyboard where it is in quotation marks.
- `src/learn/strips.json` from `node tools/learn_strips.js` (the app's heart): 14 strips the choices show, the stimulation
  sites, and the beat's timing (atria, AV node, His, bundles, QRS; heart vector moments). The tool checks each strip shows
  what the lesson says (up, down, small; aVF small beside lead I for the right-ventricular beat), that the septal forces
  point right, the main forces left and down, the late forces up, and that the outer wall recovers first; it refuses to
  write otherwise.

**Checked** (Playwright, iPhone 13, iPad Mini, desktop 1440×900): every step of lessons 1.1–3.6 and the three tests, no
page errors. Fixes found doing so: layout D (the action potential lessons) had no heart height of its own and the graph
was cut off under the buttons; lesson 3.3's question ("what is lead II drawing?") froze the beat 32 ms into the QRS,
when lead II was 0.2 mV of its 0.86 mV R: the freeze is now at the largest heart vector (42 ms, lead II 0.89 mV), and the
3D arrow (whose largest part points backward in this model) is drawn in the frontal plane, where it points to +21°;
tests showed the heart frozen mid-beat (blue/green, which looked like a hint): tests use a quiet, pink heart; the
choice strips for ventricular-wall beats ran off the strip on desktop: one shared gain per question. Taps checked as
graded: right ventricle, mitral and aortic valves, RCA (and the circumflex marked wrong), sinus node, AV node, aVF, V1.

Deviations from the storyboard to confirm with the author: 3.6.2 "1mV" written 0.1 mV; the 1.3.4 wrong-tap replies, the
3.1.2 and 3.2.8 captions and the 3.1.3 note are new wording; the drag-to-order question is tap-to-order; slow motion is
1/20× as written. Not built yet: Lesson 0, the course as a tab of the app shell.

## claude/beautiful-hypatia-kf0tl9 round 2: the author's edits to units 1–3

The author's edits of 2026-12-03 (storyboard comments and a list), all applied.

**Throughout.** "Correct." replaces "Yes."; depolarization and repolarization replace firing and recovery; anterior,
posterior, inferior and lateral replace front and back. Strips are only shown where a step uses them (layout B shows none
unless set). Strips and graphs sit at the bottom of the sheet (`.l-media`, `margin-top:auto`), so they stay in place
whatever the text above them. The heart's share of the screen (`fitHeart`) shrinks only when a step's text would not fit,
and within a step never grows back. Tap questions (lessons and tests): no tip text, no separate "Correct" screen: a right
tap says "Correct." and moves on; a wrong tap or "I don't know" rings the answer and adds Next.

**Heart view (`src/app.js`, `learnApi`).** New views: `four` (external four-chamber), `ostia` (above and in front, the
pulmonary trunk hidden, both coronary origins visible), `lmsplit` (the left main's split), `rightpost` (right and posterior,
for the RCA), `fronthigh`. Valve and short-axis views roll so the pulmonary valve is on top (`top: ['PUV','MV']`).
`focus` zooms to a point (the action potential cell in 2.1). The fibrous skeleton is a plate in the valve plane around all
four valves with holes for them (`buildRing`). `translucent` and `vessels` (venae cavae, pulmonary veins, aorta and
pulmonary artery glow) for the 1.2.5 blood path. Lead views refit (zoom out only) so every label is on screen; highlighted
leads are thicker and longer, the others more opaque than before. In lessons the arrows (leads and the heart vector) are
shaded 3D cylinders with cones, lit by a light at the camera; the heart vector keeps the frontal projection, its length
capped so it stays on screen, its tag hidden when short or near the screen edge.

**Graphs (`src/learn.js`).** Phase labels depolarization, plateau, repolarization. The 2.1 predict cuts the curve just
after the upstroke (choices: climbs, plateaus, falls at once). The pacemaker graph (2.2.3) draws the AV node on its own
(about 1.5 s per beat) next to the sinus node (0.8 s). The 3.6 large square is drawn on the paper's thick lines.

**Lessons and tests (`src/learn/lessons.json`).** All the requested texts, views and speeds: 1.2.5 walks the blood path on
the translucent four-chamber view; 1.4.2 is split (bundle branches, then the fascicles, ringed); 1.4.3 shows several
beats; 2.2.5 at 1/5; 2.3.3 free taps on the ventricles and atria with lead II; 3.2.2–3.2.4 at 1/10, 3.2.5–3.2.8 live at 1/5;
3.4.2–3.4.5 live at 1/10 with V5; 3.5.2 turns to the lateral wall; 3.1.4 and the unit 3 test accept V1 or V2. Wording to
confirm: the unit 2 distractor "During repolarization", the 2.1 title "A cell at rest and depolarizing", the 3.1.2
captions, the AV node label "(on its own)", the 3.4.3 captions shown as a note, and a new line for 3.4.5 (Watch: "Watch
V5: the QRS points up, and the T wave points up too.").

**Checked** (Playwright: iPhone 13 every step and the three tests; desktop 1440×900 and iPad Mini spot checks): no page
errors; the pulmonary valve on top; labels on screen in 3.1, 3.5 and the unit 3 test; tap flow as described; the 2.1
curve question grades a tap on the plateau.

## claude/beautiful-hypatia-kf0tl9 round 3: missed items (the author's check of round 2)

- **1.1.1 external four-chamber view**: `four` is now the four-chamber cut's own camera (`cutPreset('anterior')`) with
  nothing cut: the outside of the heart from the angle of the four-chamber view (also 1.2.5).
- **Fibrous skeleton**: the flat plate in the mean valve plane (rings floating off it) is replaced by a 3D skeleton: a
  flat band round each valve in its own plane, joined by bridges that narrow between the rings (aortic-mitral and
  aortic-tricuspid: the trigones; mitral-tricuspid: the central fibrous body; aortic-pulmonary: the conus tendon).
- **Pulmonary valve on top**: the valve and short-axis views turned the pulmonary valve straight above the mitral valve,
  which left it at the top left. They now turn it above the midpoint of the mitral and tricuspid valves: pulmonary top
  centre, aortic in the middle, mitral and tricuspid below (from above: mitral left, tricuspid right; the short axis is
  seen from the apex, so mirrored).
- **Hearts cut off** (the unit 1 test's valve questions): the course's views refit whenever the heart's pane changes size
  (the refit ran before the pane had its final size), and every view keeps the heart's outline within 60–90% of the pane
  (the lifted-off atria no longer count in the valve view's outline).
- **2.1**: steps 2.1.3 and 2.1.4 carried on the beat started in 2.1.2, so after Back they showed a still heart and an empty
  graph; they now carry it on only when their freeze frame is still ahead (`beat: "SAN?"`), and any step that fires a
  beat starts it from a heart at rest (`restart()`). The zoom on the cell is 1.6× (was 2.2×: the heart was hard to
  recognise). 2.1.5 (refractory period) has the cell ringed and a drawn action potential with the shading.
- 1.3.5: a stray closing quotation mark removed.

Checked on iPhone 13: every step of 1.1–1.4, 2.1–2.3 and 3.1, the unit 1 test; 2.1 played with Next and Back; valve
positions measured in every valve view; no page errors.

## claude/beautiful-hypatia-kf0tl9 round 4: the half-screen rule, faster beats

The author's rule (2026-12-04): with the heart shown, on phones and upright tablets, the heart has exactly the top half
and the text the bottom half; text never takes more than half the screen (if it would, ask the author to shorten or
split it).
- Layouts A, C and D: the heart pane is 50% of the screen below the title bar (it was 48%, 25% and 34%, shrunk further
  for long text). Layout B (tap on the heart) and wide landscape screens are unchanged.
- Strips and graphs fill the space the text leaves (no gap between text and graph), at least 64 px (34 px a lead for
  several leads), at most 300 px.
- Choices with a strip or a graph are one row: the answer on the left, the picture (36 px) on the right; the
  button bar and spacing are a little tighter. 2.1.6 no longer shows the cut curve above the question (it did not
  fit; the choices' curves carry the dot at the same moment).
- The limb-lead list of 3.1.2 is in two columns, its captions shortened ("II: inferior, left").
- 2.1.2 and 2.1.5 split into two screens each (the author's choice), the heart frozen between them.
- A measuring script walks every step, part and test question and reports any that scroll: none on iPhone 13
  (390×664), Pixel 7 or iPad Mini.

Beats: every paced example is at 80 bpm (`every` 750 ms; it was 800–1400), every sinus rhythm 80 bpm (was 60 or 72);
1.4.2 runs at half speed (was 1/5); 1.4.3 at 1/5 (was 1/10). 1.4.2's Purkinje part no longer rings the fascicles.

## claude/beautiful-hypatia-kf0tl9 round 5: the author's camera angles

- New views from the author's screenshots: `lcx` (left and above: the circumflex and the lateral wall; 1.3.2's
  circumflex part), `rcapost` (the heart upright, from the right and below: the RCA in the AV groove and down to the
  crux; 1.3.3 and the RCA question of 1.3.4), `sanright` (from the right, turned so the top of the heart points right:
  the sinus node; 2.2.1 and 2.2.2). A view can keep the long axis upright on the screen (`axisUp`).
- Rings no longer carry over between 1.3.2's parts (the left main's ring stayed on the LAD and circumflex parts).
- Checked: every step, part and test question fits the bottom half on iPhone 13 and Pixel 7; no page errors.

## claude/beautiful-hypatia-kf0tl9 round 6: tests move on by themselves

The unit tests' choice, order and curve questions now behave like the tap-on-the-heart ones (the author's request): a
right answer says "Correct." and moves to the next question after 1 s; a wrong one shows the answer and waits for Next.

## claude/beautiful-hypatia-kf0tl9 round 7: unit 4, paper on top

Unit 4 (the cardiac cycle and normal sinus rhythm: lessons 4.1–4.4 and the unit test) from the storyboard, with the
author's edits and conventions. The author's rule for it: a half-and-half screen that needs a strip rather than the heart
puts the strips in the top half (layout `S` in `src/learn.js`: the heart hidden, `top` lists fixed strips or a 12-lead).
- `tools/learn_strips.js` also writes the unit's strips: sinus at set rates (lead II, V1–V6 at 80), a junctional rhythm at
  120, sinus arrhythmia, each beat's waves marked from the engine's own log (atrial and ventricular activation, end of
  repolarization; the T's start from the trace), the first whole beat's R on a big-square line; and four 12-leads for the
  test (sinus 80, 48, 118, sinus arrhythmia). The 21 older strips, the sites and the timing are unchanged.
- Strips can shade one part of a beat (P, PR, Q, R, S, QRS, ST, T, QT, after) and count the big squares between two R
  waves; 4.1.2 and 4.2.2 stop the beat at each stage with the matching part shaded on a strip at the bottom of the sheet.
- A question with strips on top letters them A, B, C and its choices are words (4.2.4, 4.3.4, 4.4.4); test questions take
  `top` too. End cards (`card`: name, why it matters, what to do next).
- Not built: the blood-flow arrows and valve movement of 4.1.2 (the chambers are tinted instead); the test's part credit
  for sinus rhythm on question 10; question 9 asks rhythm and first step in one. The junctional strip of 4.4.4 shows a
  small retrograde P after each QRS, so its choice reads "No P before the QRS".
- Checks: every unit 4 step, part and test question on an iPhone 13, a Pixel 7 and an iPad Mini fits the bottom half
  except the end card 4.4.5 on the iPhone 13 (29 px; with the author); units 1–3 unchanged; no page errors.

## claude/beautiful-hypatia-kf0tl9 round 8: unit 4 from the author's latest storyboard

Round 7 was built from a storyboard read earlier in the day; the author had since edited unit 4. Now from the latest:
new text in 4.1.4, 4.2.2 (PR, S), 4.2.5, 4.3.1, 4.3.2, 4.3.5, 4.4.1, 4.4.2 (with lead I added on top: the P upright in I
and II), the end card 4.4.5 (one sentence, shown at text size: it now fits), test question 2; 4.2.1 and 4.2.2 at 1/5×;
4.3.4's strips at 75, 100 and 120/min and 4.4.4's at sinus 90, sinus 110 and atrial fibrillation (about 100); their
choices are the strips' letters only, side by side; test question 9 a 12-lead of atrial fibrillation at 72. 4.4.4's
feedback A reads "Rate 90" (the storyboard's "Rate 60" was for the old strip). The parts of 4.1.2 and 4.2.2 wait for Next.
The strips no longer used (50, 60/min, junctional 120, sinus 118 12-lead) are gone. Every unit 4 screen fits on an
iPhone 13.

## claude/beautiful-hypatia-kf0tl9 round 9: strip answers on a full-text screen

The author: a question whose answers are strips, and that needs no heart, uses the full text layout (E): 4.2.4, 4.3.4 and
4.4.4 show the question at the top and the strips as the answer rows (no letter-only rows, no strips on top). 4.2.4's
strips carry no lead name (it was the answer); a wrong answer without text names the right one by its letter.

## claude/beautiful-hypatia-kf0tl9 round 10: course unit 4, T-wave ends, the V1–V6 screen, Training's 12-lead viewer

The author's notes on unit 4: 4.2.2's arrow and shading did not agree; on the V1–V6 screen the baseline was not centred; the
QT highlight in 4.3.3 ended at the T peak; the test's 12-leads should look and move as Training's.

- **T-wave end (all unit 4 strips).** `tools/learn_strips.js` took the T end from the model's `repEnd`, which falls near the T
  peak. It now reads it from the trace as `tools/reader.js` does: the magnitude over I, II and V1–V6 against the baseline
  before the P; the T ends where it falls under 10% of its peak (searched before the next P, which rides on the T at fast
  rates), and the ST segment ends where it first passes 25%. QT at 80 bpm 356 ms (was ~270), 150 bpm 261 ms, 45 bpm 402 ms.
  The reader, rhythmread and the app's `interpret()` already find the T end from the trace: they were not affected.
- **4.2.2 pauses.** T now pauses at the T peak (QRS + 330 ms). S paused at QRS + 78 ms, where the frontal heart vector is too
  small to draw (no arrow); it now pauses at QRS + 53 ms, where the last forces point up and to the right (arrow shown). A
  pause measured from the QRS is now set at once when the QRS has already been seen (a near pause was overrun by ~8 ms
  before the next frame set it).
- **4.2.3 (V1–V6)** is a full-text screen (E): the strips fill the sheet under the text, all at one gain with the baseline
  centred, adding one lead at a time into six kept places (`slots`), so each is drawn the same size throughout.
- **12-leads in lessons and tests** are drawn as in Training (`twelveView`, `drawTwelve`, `fullTwelve` in `src/learn.js`):
  25 mm/s, 10 mm/mV, lead labels and column ticks; on phones two pages (limb leads, chest leads, each with its half of the
  lead II rhythm strip) to swipe between with dots, a double-tap opens the whole sheet full screen (turned sideways on an
  upright phone; ✕ or a double-tap closes it); where the paper is 600 px or wider (tablets, desktops) the whole sheet.
- **Version on top.** The course's top bar shows the prototype's version in its top-right corner (`version` in
  `src/learn/lessons.json`, now "Course v11 (2026-12-04)"): raise it with each round, so a preview shows which one is loaded.

## claude/beautiful-hypatia-kf0tl9 round 11: Back rewinds a paused beat

The author: in 4.2.2, Back played the beat on instead of going back to the earlier pause (and the screens after it then
showed the wrong arrow: none at T, a large one at ST).

- **Cause.** Back re-applies the step's parts up to the one asked for; the first fires the sinus beat. Fired into the beat
  still running (or one just over) it did not conduct, or came early and was drawn differently; no pause came, and the
  heart played on.
- **Fix.** A step whose parts fire a beat now starts from a fresh heart each time it is entered (Back, or Next from a live
  heart), then replays to the part's pause. Checked in every lesson with pauses (1.4, 3.3, 4.1, 4.2): after Back each pause
  lands at the same moment, to the millisecond, as going forward.
- **Exact pauses.** A pause "after the QRS" is found by the simulation at each step (`stopAfterQrs` in `src/app.js`), and a
  pause is reached before the heart is paused, so a slow frame no longer pauses short of it or carries past it.
- 4.1.2's PR pause (89 ms after the sinus node) came before its P pause (95 ms), so Next did not move the heart: now 110 ms
  (the wave held in the AV node, before the His bundle). 4.2.2's S pause: QRS + 55 ms (the small up-and-right arrow).
- Version: Course v12.

## claude/beautiful-hypatia-kf0tl9 round 12: rates in BPM

The author: rates are written in BPM, not /min. The storyboard (Google Doc) was changed throughout (20 places); in the
built course, 4.4.3's strip labels ("II · 45 BPM", "II · 125 BPM"). Version: Course v13. The storyboard also gained lesson
5.4 (ectopic atrial rhythm, after flutter; wandering pacemaker is now 5.5, the AV-node loops 5.6), a draft for the author
to edit before unit 5 is built.

## claude/beautiful-hypatia-kf0tl9 round 13: unit 5, supraventricular rhythms

Built from the author's storyboard (unit 5 as edited on 2026-12-04): 5.1 PAC, 5.2 atrial fibrillation, 5.3 atrial flutter,
5.4 ectopic atrial rhythm (low right atrium, then left atrium), 5.5 wandering pacemaker / MAT, 5.6 AVNRT, orthodromic and
antidromic AVRT, and the 10-question test. Version: Course v14.

- **End cards** from unit 5 on: "Name. Criteria." (`card: { name, criteria }`, or `items` for several findings): the name
  large, the ECG criteria under it, no "why it matters" or "what to do next" (the author: beyond the course, and health
  advice). The storyboard's end cards for units 6–14 were rewritten the same way, and its Conventions say so.
- **Live rhythms.** A step's heart can run a rhythm: `rhythm: { type, cell, cells, rate, vr, variable, after }` (af,
  flutter, ectopic, mat, avnrt, avrt, antidromic, sinus; `after`: sinus first, the rhythm taking over that many ms later)
  and premature atrial beats `pac: { cell, every }`. The lesson API (`src/app.js`) gained `rhythm()` (the re-entry rhythms
  started as the simulator starts them, antidromic AVRT included) and `pac()` (a PAC 65% of the cycle after the sinus P:
  after the T, so it conducts); `fresh()` now also clears the dual pathways, the accessory pathway and fibrosis. Rings:
  `AP` (the accessory pathway). A tap task can start a PAC (`do.action: 'pac'`, with `hint` and `said`), and
  `afterHeart` sets the heart for the screen after it (5.1.4: 1/5×, a PAC every fourth beat). A test question can run on
  the live heart (`heart` on a choice question: test Q5, flutter).
- **AF without fibrosis.** On the app's heart AF on fibrosed atria conducts at near-whole multiples of one cycle (RR about
  530 or 1060 ms at a set rate of 100, seeds 1-5): regular-looking, not irregularly irregular. The lessons' AF (live and
  strips) runs without the fibrosis (RR 600-1030 ms, irregular). The simulator and Training still add fibrosis: an open
  item for the engine.
- **Strips** (`tools/learn_strips.js`): unit 5 sites (LA appendage, low right atrium, three MAT foci, a VT focus), lead II
  strips for the choices (AF, flutter 4:1, sinus 85, ectopic, AVNRT, VT, a PAC strip for the test) and seven 12-leads
  (AF 100, flutter 4:1, AVNRT 174, sinus 120, ectopic 85, MAT 125, sinus 80 with two PACs). Each run is checked for what
  the lessons say: rate, regularity, QRS width, P in II and I (ectopic low RA: P −0.25 mV in II and aVF; left atrial:
  +0.14 in II, −0.07 in I), at least three P shapes for WAP/MAT. Flutter is started with the sinus setting at 72 (a fast
  sinus setting tightens the AV node and 2:1 flutter then conducted nothing).
- Checked on iPhone 13, Pixel 7 and iPad Mini: every unit 5 screen fits (5.1.3 by 4 px on iPhone 13); every screen of
  units 1–5 opens without an error.
- Words not from the storyboard (for the author to edit): 5.1.4's text after the tap ("The early P has a different shape;
  the QRS stays narrow."), the captions "1×" and "1/5×" (5.2.5), "85 BPM" and "120 BPM" (5.5.4), "AVNRT, about 175 BPM"
  and "AVRT, about 200 BPM" (5.6.6). Test Q5 shows the heart without lead II (the choices do not fit under it on a phone).

## claude/beautiful-hypatia-kf0tl9 round 14: typed answers for the tests' 12-leads

The author: from unit 4, a test's 12-lead is answered as in Training (typed, picked from suggestions), with the answers
limited to what the course has taught, a hint that makes the answer fairly obvious, and a result screen of the course's
own; no partial credit, no percentages, hints not counted; the first time, a walk-through of entering the rhythm.

- **Question type `read`** (`src/learn/lessons.json`): `key { rhythm, findings, alt }` (ids of Training's vocabulary),
  `hint`, `explain`. Right only when the rhythm (or an `alt`) and the findings are exactly the key's.
- **Limited answers.** The terms are Training's (`src/training_vocab.txt`, now built into `index.html` too: names,
  synonyms, its matching), offered only when taught: each unit's `vocab` lists the terms it adds (unit 4: the four sinus
  rhythms; unit 5: AF, flutter, ectopic atrial rhythm, atrial tachycardia, WAP, MAT, AVNRT, AVRT, PACs). A typed text
  matching nothing taught says so. Findings are asked for only once a unit has taught one (unit 5: PACs).
- **Screen** (layout `K`): the 12-lead on top (swipe, double-tap), then the question with a Hint button, the chips or the
  suggestions, the field and Submit, and Training's keyboard (a hardware keyboard works too). The sheet takes the height
  the answer needs; the ECG the rest. After Submit: Correct / Not quite, your answer (green or struck out), the answer
  when wrong, and what this ECG shows; Next. The keyboard uses the theme's colours (desktop's light theme).
- **Walk-through** (the first typed answer, until one is submitted; `readIntro` in the course's progress): 1. type the
  first letters (the keyboard outlined), 2. tap the rhythm in the list, 3. Submit (and how to remove a chip). A hint,
  once opened, takes the walk-through's place.
- **Converted:** unit 4 Q7–Q10 and unit 5 Q2, Q4, Q6–Q10. Unit 4 Q9 is now sinus rhythm with LBBB at 75 BPM (answer:
  sinus rhythm; the hint and the result say to read the rhythm from the P waves, not the wide QRS); a new 12-lead
  `lbbb75` (QRS 125 ms, P upright in II, checked by `tools/learn_strips.js`). Unit 5 Q8 also accepts atrial
  tachycardia (5.4 teaches them as one). Q10: sinus rhythm + premature atrial complexes. The hints and explanations are
  new text for the author to edit.
- Training's PAC term gained the synonyms "premature atrial contraction(s)" (the course's name for it).
- Checked on iPhone 13, Pixel 7, iPad Mini and desktop 1440 × 900 (walk-through, suggestions, a term not taught, hint,
  right and wrong results, a finding); all 176 screens of units 1–5 open without an error. Version: Course v15.

## claude/beautiful-hypatia-kf0tl9 round 15: AF as scattered wavelets, no atrial fibrosis; pop-ups for typed answers; rings

The author (2026-12-04): the typed answers' walk-through and hints as pop-ups that close, so the keyboard and the ECG keep
their size; unit 5 view changes; check the atrial engine (AF starting from a few spots, looking like flutter); then, AF
looking like AF without fibrosis, remove the fibrosis condition from the whole application; and from now on, what lies
under a ring must be what it rings.

- **AF, measured** (`afprobe`: 8 s of AF on the app's heart; a breakthrough is an atrial activation no neighbour led into;
  fronts are separate groups of cells activated in the last 8 ms; local CL cv is each sampled cell's cycle-length spread):
  - before, no fibrosis: every breakthrough at the 11 fixed foci (11 sites in 8 s), 1.7 fronts;
  - before, fibrosis (fibHet 0.45): 1.5 breakthroughs/s from 6 sites, ~10 fronts but every cell at a near-constant 123 ms
    (cv 0.05): one re-entry loop running the atria, as flutter; fibHet 0.3 settled into the same loop on two of three seeds;
  - after (`afScatter`: 4 random atrial spots every 10–30 ms, only recovered ones responding): 45 breakthroughs/s from
    210–235 sites, cv 0.11–0.15.
- **Ventricular response.** The RR intervals were near-whole multiples of ~340 ms (352, 688, 718…): the top of the AV node
  recovered on its own clock and fired on the next wave. Each impulse entering it now leaves it refractory up to
  `afAvnTopJitter` 150 ms longer (also the slow pathway's entry); `afRrScale` 0.85 brings the mean rate back to the setting
  (40 s runs, two seeds: 50 → 48–55, 75 → 73–75, 110 → 101–111, 150 → 138–150; RR cv 0.20–0.31).
- **Atrial fibrosis removed** (`Sim.setAtrialFibrosis`, `fibCv`, `fibHet`, the condition, its colour and legend, the
  "AF needs a substrate" message, Training's `struct: 'fib'`; old links with `s=fib` ignore it).
- Checks: `tools/reader.js` 55/57 (baseline); Training's AF items at 55, 90, 150 keyed AF; `tools/learn_strips.js` all ok
  (the AF 12-lead: 115 BPM, RR cv 0.33, irregular).
- **Typed answers:** the walk-through is one pop-up the first time ("Start typing the first letters of the rhythm or
  finding, then select it from the list. Double tap the tracing to expand the ECG.", the author's words); Hint opens a
  pop-up (again whenever tapped). OK, a tap outside, Enter or Escape closes them. The sheet no longer changes height.
- **Unit 5:** 5.1.1, 5.1.3, 5.1.4 the outside four-chamber view (the LA in sight); 5.4.1, 5.4.2, 5.4.4, 5.5.1–5.5.3 the
  four-chamber cut; 5.4.5 the four-chamber view (the LA appendage); 5.3.1–5.3.2 the tricuspid valve highlighted; 5.6.1
  starts AVNRT, so 5.6.2 opens with it running; a loop being started runs at 1× until its extrastimulus is in, then at the
  step's speed (AVRT running 1.4 s after 5.6.3 opens, antidromic 2.0 s after 5.6.4, at 60 BPM: the simulator's 2.5 s
  hold at 60 is skipped when already at 60; before, at 1/5× and 1/2×, much longer); 5.6.3–5.6.4 no fibrous skeleton;
  test Q5 at 1/5×.
- **Rings.** A ring on a region (LA, RV…) goes where a tap lands on that region at its centre and a fingertip all round
  (the region's middle could be hidden: 5.1.1's LA ring sat on nothing); a ringed spot that is hidden gets its ring on the
  same chamber nearest it in sight (src/app.js `regionInSight`). New spots: the three wandering-pacemaker spots are cells
  the cut view shows (low RA, LA by the septum, lateral LA, 84 px apart on a phone; 3 P shapes at 85 BPM, 11 at 120);
  3.2's base spot is the upper right ventricle in sight (II 2.5 mm up, aVR down; the old LV one was hidden, its ring 59 mm
  away). A browser audit (`ringaudit`) takes every lesson step with a ring and picks at its centre and around it: all now
  land on what they ring (AVN rings touch the left bundle at one edge; the AP ring the AV groove's LA and LV; 3.2's RV
  ring is on the right ventricle in sight, its spot behind).
- Version: Course v16.

## claude/beautiful-hypatia-kf0tl9 round 16: default views

The author (2026-12-04): apart from teach slides with their own views and the lead lessons (the anterior view), the
four-chamber cut is the default for explaining and predicting rhythms and conduction, and the four-chamber outside view
for the coronary arteries; e.g. the artery taps start there and the student turns the heart to find the artery.

- Units 4–5: every slide still on the plain front view (`outside`) is now the cut (29 slides, including those that show
  strips instead of the heart, so the heart does not swing round between slides); 5.1.1 the cut (5.1.3–5.1.4 keep the
  four-chamber view the author asked for; 5.4.5 keeps it, the LA appendage ringed is in sight only there).
- 1.3.4's three artery taps and the unit 1 test's artery tap start from the four-chamber view (before: each turned the
  heart to its answer); 1.3.5's end card too. Unit 3 (leads) and the teach slides with set views are unchanged.
- Rings on the changed slides audited (all on what they ring); in 1.3.4's view a tap finds the LAD, the circumflex,
  the RCA and the left main. Version: Course v17.


## claude/beautiful-hypatia-kf0tl9 round 17

The author compared the simulator's AF at 2026-12-01 (milestone-1, 3e728e3: fine baseline, speckled fibrosed atria) with
the course's and Training's (coarse) and asked for the simulator's AF everywhere. Measured (lead II and V1, mean
peak-to-peak of 200 ms windows between T end and the next QRS, ventricular response 40, 0–60 s after onset): on fibrosed
atria II 0.04–0.05 mV, V1 0.015 mV, steady from the first seconds; without fibrosis II 0.13–0.18, V1 0.04–0.05 (3×). The
course had run AF without fibrosis since unit 5 was built (to avoid the quasi-regular response on fibrosed atria), hence its
coarse waves; Training's AF strips with fibrosis read the same as the simulator's (II ~0.02–0.03 mV at 250 Hz, no
artifact), so a rough Training AF baseline was the deliberate artifact (mains or wander on part of the harder items) or,
on this branch after round 15, the wavelet AF.

- `src/engine.js`, `src/template.html`, `src/training_gen.js`: back to 4d378a9 (the 11 foci, `fibCv`/`fibHet`,
  `setAtrialFibrosis`, Training's `struct: 'fib'`); round 15's `afScatter`, `afAvnTopJitter`, `afRrScale` are gone.
- `src/app.js`: the atrial fibrosis condition back (colour, tint, legend, toast, leaveAF); the course API's
  `rhythm('af')` adds it (and any other rhythm removes it). Round 15/16's other changes (rings, `inducing`) kept.
- `tools/learn_strips.js`: the AF runs on fibrosed atria; strips regenerated.
- 3.5.6 starts from the four-chamber view ('four'; it was 'lad'). Course v18.
- The fibrosed AF's ventricular response runs about 20% under its setting (as in the simulator: 100 → 72–78/min, 115 →
  91–96, 125 → 108–110; 30 s, three seeds), so unit 5's live AF (5.2) asks 120 for ~100/min, and the strips ask 120
  (af100) and 88 (af72). The engine is left as the simulator has it.

## claude/beautiful-hypatia-kf0tl9 round 18

The author asked for the AV-node fix (round 15's, against near-whole-multiple RR on fibrosed atria) and the AF rate to meet
the simulator's setting. Measured on the app's heart, fibrosed atria, 30–40 s runs, three to eight seeds.

- `src/engine.js`: `afAvnTopJitter` 150 back (each impulse entering the top of the AV node, fast or slow pathway, leaves it
  refractory a random 0–150 ms longer during AF; scaled down below a 600 ms target RR so fast rates stay reachable). The
  gate's wait is `target × _afS`; `_afS` starts at `afRrScale` 0.8 and after each conducted beat moves toward the setting
  (× (target / measured RR)^`afRrGain` 0.06, held to 0.3–1.3), because the wait for the next wave after the gate reopens
  differs with the rate and the atria (one fixed scale ran 50 → 60 but 150 → 132). New `afLongShort` 0.55: the next beat no
  sooner than 0.55 of the last RR. Without it a long-short pair at 130–150 (683 → 290 ms) started a ventricular re-entry
  that never ended (2 of 12 runs; the old engine, never above ~130, 0 of 12); a T-end limit (`afQtGap` −40 or 0) stopped
  it too but capped the rate at ~120–135 and halved the RR variation.
- Results (setting → mean rate, RR cv): 50 → 52–54 (0.24–0.28); 75 → 74–76 (0.18–0.29); 100 → 96–97 (0.23–0.25); 120 →
  117–120 (0.20–0.23); 130 → 118–133 (0.12–0.20); 150 → 140–146 (0.10–0.18); 170 → 153–160 (0.12–0.16). The first 10 s are
  within ~10%. No 20 ms RR bin holds more than 20% of beats (before: RR near multiples of ~530/340 ms). 0 runaways in 36.
- The course asks 100 again (round 17 asked 120); strips af100 and af72 at their names. Training's rate-band note updated.
- Course v19.

## claude/beautiful-hypatia-kf0tl9 round 19

Unit 6, ventricular rhythms, from the storyboard. The author had moved idioventricular rhythm out of unit 6 (it was in
unit 7 already); the storyboard (Google Doc) was edited to match: unit 6 is 6.1 PVC, 6.2 VT, 6.3 torsades, 6.4 VF, its
test rewritten in the typed (Training) format, lesson 7.3 split into 7.3 junctional rhythm and 7.4 idioventricular rhythm
(later lessons renumbered), and the later units' tests checked for the typed format (a vocabulary line, Answer / Hint /
Result for each whole 12-lead; their management questions kept as "Then, on the same ECG: Next step?" choices).

- `src/app.js` (the course API): `rhythm('vt' {cell, rate} | 'tdp' | 'vf')`, started as the simulator starts them;
  leaving one shocks the ventricles (the waves end with it). `pvc(c)`: a PVC from cell c max(400 ms, 55% of the cycle,
  QT + 40) after the last QRS (Training's timing), or after the next one.
- `src/learn.js`: heart `pvc {cell, every}` (one after every n-th conducted beat: the PVCs' own QRS not counted);
  `do.action 'pvc'` with `then {ask, said}` (lesson 6.1.5: tap once, then "tap it after every normal beat" as often as
  the student likes; Next ends it, bigeminy carries on); typed answers: `given` (the rhythm filled in, not removable: the
  student types the findings) and `key.optional` (Training's: PVCs beside bigeminy, a couplet beside NSVT).
- `tools/learn_strips.js`: PVC runs from the lessons' ringed spot (`lvfree`), each checked for its pattern of wide and
  narrow beats (bigeminy, trigeminy, couplet, a 4-beat run, one PVC, AF ~100 with two PVCs, sinus with RBBB), torsades and
  VF; strips II-pvc, II-vbig, II-vtrig, II-coup, II-run, II-tdp, II-tdp6, II-vf, II-vf6; 12-leads vt180, vbig80,
  vtrig80, coup80, nsvt80, rbbb80, afpvc.
- Test: the storyboard's 12 questions; Q4 (couplet), Q8 (AF with PVCs) and Q12 (trigeminy) were filled in for the gaps;
  the sinus-with-RBBB item asks only the rhythm.
- Course v20.

## claude/beautiful-hypatia-kf0tl9 round 20

The author's edits and a report: on a Pixel 8 (Brave, Chrome) the lessons' heart turned into the browser's sad face partway
through the unit 1 test, and reloading did not help (the simulator on ecgstudio.app still worked; incognito worked).

- Text: 1.4.1 "Inside the heart runs a fast conduction pathway that tells each part when to contract."; 1.4.2 the AV node
  "delays the stimulus, allowing the ventricles to fill", the bundle of His "carries the stimulus into the septum". The
  author's rule: contract, not squeeze (5.1 feedback and the unit 4 test changed too).
- 1.4.3 (the short-axis cut): its paced beats start at once when the step's second part starts (a part's pacing no
  longer waits 250 ms of simulation, 1.25 s at 1/5×; a step's still does), every 600 ms (100 BPM; was 750).
- WebGL context loss (`src/app.js`): the 3D canvas's `webglcontextlost` is caught (default prevented) and the loading panel
  says the 3D view stopped, with Reload; `webglcontextrestored` reloads at once. The reload resumes where the student was:
  the course at the same step or test question (score and misses kept; `ECGLearn.where()`, sessionStorage
  `learnResume`), the simulator with its scenario link. Checked in Chromium with WEBGL_lose_context. Measured first: no
  GPU memory growth through units 1–2 and their tests (geometries 61, programs 11, steady). Chrome blocks 3D for a site
  after GPU resets until the browser restarts (the sad face that reload did not clear); the cause of the resets on the
  phone is not found yet. `ECGStudioApp.gl` (the renderer's info) added for tests.
- Course v21.

## claude/beautiful-hypatia-kf0tl9 round 21

The Pixel 8 report again, with Brave's `brave://gpu` log: "GL_CONTEXT_LOST_KHR … Context reset detected … Restarting GPU
process due to unrecoverable error", and "The GPU process was protected from out of memory kill". The losses came as the
four-chamber cut opened: unit 1 at lesson 1.4 (and in its test), unit 4 at its start (from unit 3). Measured (Chromium,
Pixel 7 emulation): the cut view draws 236k triangles in 60 calls (the external view 68k in 38) and sends 1.5 MB of
vertex colours to the GPU each frame (the cap grid, 37k vertices, 447 kB; the tissue meshes drawn twice); the external
view 0.4 MB. The draw ran every animation frame, paused or not: on a 120 Hz screen ~180 MB/s, in a freeze frame too.

- `src/app.js`: the 3D view is drawn at most every 14 ms (~60 fps; a 120 Hz screen drew it 120 times a second), every
  30 ms on touch screens (`DRAW_GAP`, pointer: coarse). Paused, the colours are recomputed and sent only when the
  simulated time or the cut moved, a lesson's tint changed, or every 250 ms; the camera still turns at the frame rate.
- Not confirmed on the phone yet: the cause is inferred (GPU memory and bandwidth in the cut view); the native app has
  not lost the view (it has no course yet).
- `ECGStudioApp.scene` added for tests. Course v22.


## claude/beautiful-hypatia-kf0tl9 round 22

The Pixel 8 lost the 3D view again in the course (from unit 3 into unit 4), never in the simulator or the app, even in VF
with the cut view turning. Measured: the simulator's canvas keeps one size; the course resized it at almost every step
(the heart's area changes with the layout: full heart, half and half, text only; e.g. 618×591 ↔ 618×1063 on a Pixel 7),
and each resize makes the browser throw away its drawing surfaces and allocate new ones. The author's choice: keep the
layouts as they look, with one fixed canvas.

- `src/learn.js`: the course's 3D pane is fixed from the top bar to the bottom of the screen, whatever the layout; the
  lesson's sheet covers its lower part.
- `src/app.js` (`resize3D`): the renderer is resized only when the pane's size changes (turning the device, a window
  resize). The heart is framed in the visible part above the sheet (`--lh`, measured by a hidden probe element):
  the camera's aspect and field of view come from that part, and `setViewOffset` draws the frame at the top with the
  view continuing below it. The learn API's checks of what is in sight (regions, the lead tags, ring points) use the
  visible part.
- Checked (Chromium, Pixel 7, iPad Mini, Pixel 7 sideways): one canvas size per device across the steps and the unit 1
  test; the 6.1.5 ring tap works; the heart's framing matches v22. Headless full-page screenshots of the larger canvas can
  show empty areas; the canvas's own frames read back correct, and frames the loop skips make no WebGL calls.
- Course v23.

## claude/beautiful-hypatia-kf0tl9 round 23

The author: the lessons and Training are not available on a phone held sideways; landscape is for tablets and desktops.

- `src/learn.js`, `src/training.html`, `src/training.js`: on a phone held sideways (landscape, at most 500 px tall, a
  touch screen) a full screen says "Turn your phone upright", with a line that tablets and computers also work
  sideways. The one exception is an open full-screen 12-lead (it is drawn turned for reading sideways): it stays.
  Training no longer opens the full 12-lead by itself on a sideways phone (a short desktop window still does). The
  simulator is unchanged.

## claude/beautiful-hypatia-kf0tl9 round 24

The author: remove the full-model view (layout B); it did not make the heart larger than half and half. Its text goes in
the bottom half.

- `src/learn.js`: a tap on the heart (lessons' `tap`/`do` steps and the tests' tap questions) keeps the layout name B for
  its behaviour but is laid out as half and half: the heart in the top half, the ask ("Tap the left ventricle.", "1 of 4")
  and what the tap said, then the step's lead, at the top of the sheet (the floating banner over the heart is gone;
  `--lstrip` removed). Wide screens: B takes A's split (58%; was 68%).
- Fix: a lesson's delayed follow-ups (6.1.5's "Tap it after every normal beat", a tap item's next ask, a `do` step's
  end) no longer land on a test or another mode started in the meantime (seen as unit 1 test question 1 showing 6.1.5's
  ask with Back/Next).
- Checked: Pixel 7, iPad Mini, desktop 1440×900 (1.1.4, 6.1.5 and its tap, unit 1 test); the ring audit unchanged
  except 3.2.3's lateral-LV marker, which picks the septum at its centre in the build before rounds 22–24 too (a marker,
  not a tap). Course v24.

## claude/beautiful-hypatia-kf0tl9 round 25

The Pixel 8 lost the 3D view on the course's lesson list, before any lesson (Brave freshly started; the page was a cached
v22, so without rounds 22–24). Measured: the course drew the hidden heart at the full rate on every screen without it.

- `src/app.js`: the course's screens that hide the heart (the lesson list, full text, paper on top, a typed answer:
  `lay-home/E/S/K`) do not draw it (Chromium, Pixel 7: 0 frames in 2 s on the list; heart steps unchanged). Course v25.

## claude/beautiful-hypatia-kf0tl9 round 26

The author's list on Course v25 (their step numbers count the old five kind-dots: set-up 1, teach 2, predict 3, watch 4,
explain 5).

- Player (`src/learn.js`):
  - The header dots now show one dot per screen of the lesson (no five-dot limit). When they do not fit beside the
    title, they become a "2 / 11" counter.
  - The tap screens laid out half and half show their kind heading (Predict, Watch…) in the sheet.
  - A small speed word sits at the heart's lower right (½×, ⅕×, 1×). It is not tappable, and it is hidden while paused
    and on the screens without the heart.
  - Guard: if a tap sets off fibrillation, flutter or VT (or a fast run) that the screen is not teaching, the heart is
    shocked and the screen's rhythm restarts after 1 s, with a short note. Checked: VF started behind 6.1.2 is shocked.
- `src/app.js`: the lead-tag fit uses the tags' base positions, so highlighting leads no longer moves the camera. On
  3.1.2 the sinus node stays at the same screen point through all six parts (before, it moved once by 4–6 px).
  `inducing()` stays true while a re-entry run is being started.
- `src/learn/lessons.json` (Course v26):
  - Unit 2: the SA/AV teach curves use AV 45/min (not a multiple of the SA rate). Test: Q4 A "It is refractory", Q5
    "Which part of the heart normally sets the rate?", Q7 "Tap the location of a back-up pacemaker."
  - Unit 3:
    - 3.2's teach speed is ⅕, and its asks read "The same beat: what will aVR show?"
    - A new Watch screen after 3.2's Watch: the quiet heart; tapping the muscle starts a beat and leads I, aVF and aVR
      draw it.
    - 3.3's septum text was rewritten.
    - 3.5's regions are on separate lines, and the anterior answer is V3–V4.
    - 3.6.2: "Five small squares make up a big square…".
    - Test Q2: "Tap the chest lead over the right ventricle."
  - Unit 4: full wave names throughout the course (P wave, QRS complex, T wave, ST segment, QT interval…; about 70
    strings). 4.1.2 and 4.1.3 use "QRS complex".
  - Unit 5: 5.2's ⅕-speed watch screen was dropped.
  - Unit 6:
    - The four-chamber cut is the default view (the course note says so for later units).
    - 6.1's PVCs come every third beat, so the strip shows them; the manual bigeminy screen was dropped.
    - The VT focus moved from `site:vt` (it often did not capture: the strip showed sinus beats) to `site:spot`
      (left-ventricular muscle on the cut). It gives wide, alike complexes with a discordant T wave.
    - 6.4.3 asks "What can lead II look like for ventricular fibrillation?"
    - Test Q2, Q7 and Q9 are typed 12-lead reads (PVC with sinus given, torsades, VF), each with a hint and an
      explanation.
- `tools/learn_strips.js`: the 12-lead list adds `pvc80`, `tdp` and `vf` (from 2 s); `src/learn/strips.json` was
  regenerated (other strips unchanged).
- Checked: Pixel 7 (the dots and the counter, the speed word, 3.2's new screen, 3.5.2, unit 6 in the cut view, 6.2.2's
  strip, the unit 6 test 12-leads).

## claude/beautiful-hypatia-kf0tl9 round 27

The author: instead of the "10 / 11" counter, the screen's number alone ("10"), with a progress bar in the accent red
across the whole header. Also asked to fix spelling and grammar (with the storyboard update).

- `src/learn.js`: where the dots do not fit, the header shows the screen's number and a 3 px red bar along its lower edge,
  as long as the share of the lesson done. Lessons whose dots fit keep the dots.
- `src/learn/lessons.json` (Course v27): a grammar and spelling pass:
  - full stops added, agreement fixed ("two below that pump"), US spellings (depolarization, organized, analyze,
    Purkinje fibers);
  - "Q:/R:/S:" became "Q wave/R wave/S wave";
  - 3.4.6 now compares the T wave with the QRS complex (ventricular depolarization), not with contraction.
- Storyboard (Google Doc "ECG course storyboard") rewritten to match:
  - units 1–6 are generated from `lessons.json` (word for word), with a new "How to read" section (screen types, the
    number and red bar, the speed word, the guard, typed answers with the rhythm given);
  - units 7–14 follow the same conventions: half and half with the ask in the sheet (no full-model screens), end cards
    as Explain screens, full wave names, US spelling, and test questions on a strip turned into whole 12-leads, typed;
  - "travelled" in 2.3.4 became "traveled" (lessons and doc).

## claude/beautiful-hypatia-kf0tl9 round 28

The author: the header shows the screen number on every screen. `src/learn.js`: the dots are gone; every lesson screen
shows its number ("10") and the red progress bar across the header (Course v28). Storyboard's "How to read" updated.

## claude/beautiful-hypatia-kf0tl9 round 29

The author: make units 7, 8 and 9 from the updated storyboard; fix grammar and spelling; replace the "next steps"
questions (a purely ECG-reading course, not medical advice; noted in the storyboard's conventions).

- Measured first on the app's heart (`LH.hypertrophyOptions({})`):
  - pauses: a sinus pause timed 300 ms after a beat (gap 3.3× the P–P), SA exit block 4:3 (gaps exactly 2.0×);
  - escapes: junctional 50 (narrow, no P before the QRS), idioventricular 35 (sinus arrest with His block, junctional
    silent: QRS 135 ms);
  - AV blocks: first degree (PR 246 ms), Wenckebach at 72/min (6:5, PR 192 → 438 ms; at 80/min only 3:2), Mobitz II in
    the His bundle (4:3, PR 134 ms), 2:1, complete block (junctional 45, or His block with a ventricular escape at 35);
  - WPW (left lateral): PR 76 ms, QRS 140 ms.
  - Bundle branches: the live model draws RBBB (rSR′ in V1), LBBB (QS in V1, broad R in V6), LAFB (I up, II down) and
    RBBB with LAFB (II down) well enough for the lessons. LPFB is weaker on it (I an rS, net about zero).
  - RBBB alone on the live model reads −35° by net deflections, so the unit 9 test 12-leads with RBBB (RBBB, RBBB with
    LAFB, AF with RBBB) and LPFB use Training's presets (`LH.BLOCK_PRESETS`): RBBB −12°, RBBB+LAFB −54°, LPFB 100° (net deflections).
  - The lesson player does not rebuild the heart for a preset.
- `src/app.js` (`learnApi`): `block(map)` (the blocks per site; sites not named are cleared), `escape({ j, v })`,
  `ap(on)`; `pick` takes `'ap'` (the accessory pathway's marker, any view); the names list adds AP.
- `src/learn.js`:
  - heart keys `block`, `escape` and `ap`; a `do` tap with `action: 'cut'` cuts a branch (`cut`: a block map);
  - a test tap question's own `heart` (the pathway for unit 8's tap);
  - a read key's `altFindings` (other sets also right: bifascicular block for RBBB with LAFB).
- `tools/learn_strips.js`:
  - `rhythm()` takes `blk`, `esc`, `ap`, `pauseAt` and `pre`;
  - 19 checked runs (`U7RUN`): rate, P waves, pause ratios, PR groups, drops, QRS width, V1 and the axis by net
    deflection;
  - 18 strips (lead II for the cards, V1/V6/I for unit 9) and 19 12-leads.
- `src/learn/lessons.json` (Course v29): units 7 (4 lessons), 8 (5) and 9 (6), each with a 10-question test and its vocab.
  Changes from the storyboard:
  - the three next-step questions were replaced with reading questions: U7 Q6 (wide QRS at 30/min, no P: where do the
    beats start?), U8 Q6 (what tells Mobitz I from II: the PR intervals before the drop), U9 Q4 (the T wave in V1 in
    LBBB: discordant, up);
  - 8.2.2 shows the Wenckebach live on lead II instead of a shaded fixed strip;
  - SA exit block drops every fifth beat (two or more pauses on the test ECG);
  - grammar: "PR interval" (not segment) longer than a big square; −30° to +90°; the stray ",;" in the LPFB card;
    9.2.3 asks about V1 throughout.
- `src/app.js` (`drawLeads`, fit mode): a lesson strip that draws past the usual range (−1.2 to +1.8 mV) widens it, so
  the idioventricular QRS is no longer clipped.
- Storyboard (Google Doc): units 7–9 rewritten from `lessons.json` to match the course word for word (Course v29); a new
  Conventions bullet, "Next steps": the course does not, as a rule, ask what to do next or teach treatment; it is a
  course in reading the ECG, not medical advice. Units 11, 13 and 14 (still a plan) keep next-step questions to replace
  when they are built, and lesson 0.4's "and what to do about it" is the author's text, left as is.

## claude/beautiful-hypatia-kf0tl9 round 30

The author's edits to units 4 and 7–9 (2026-12-06). Course v30.

- `src/learn.js`:
  - the close button (and every return to the lesson list) scrolls the list to the lesson or test just left (`P.at`,
    the rows' `data-at`), instead of the top;
  - `do.stay`: after a right tap the screen waits, with Next, instead of moving on by itself (the cut branches of unit 9);
  - a tap screen's strip may be a list;
  - on a full-text screen, `top[].group` puts a heading over a group of strips; the room of groups still to come is kept
    (headings hidden), so the strips do not move as parts are added.
- `src/learn/lessons.json` (edited in place, only the changed steps rewritten):
  - Set-up screens at 1× (the author's rule: a set-up is normal sinus rhythm unless stated): 2.3.1, 4.1.1, 4.2.1, 8.1.1,
    8.2.1, 9.1.1, 9.2.1, 9.3.1; also 7.3.2, 7.4.2, 9.3.4 at 1×;
  - 7.1.2 shows the sinus pauses; 7.3.4's second part stops the sinus node again (a part's heart carries over, so the
    first part's cleared block had stayed);
  - 8.3.1 rings the His bundle only; 8.5.5 ½×; 9.1.2, 9.1.3, 9.1.6 ⅕×; 9.2.4 ½×; 9.4.4 and 9.5.4 ⅕×;
  - 9.2.1: sinus 100, lead V1, new text (a small r and a large S in V1); 9.2.2: lead V1, ⅕×;
  - 9.1.4, 9.2.2, 9.4.2, 9.5.2 wait for Next; 9.4.1–9.4.2 show lead II, 9.5.1–9.5.2 lead I;
  - 9.3.2: three groups (Normal axis, Left axis deviation, Right axis deviation), each with lead I and II;
  - 9.6.1 shows V1 and II; a new 9.6.2 (Teach, tap): cut the anterior fascicle, lead II turns mostly down; the predict
    (now 9.6.3) shows both branches cut. The author's notes said "9.5.1" for the last two; read as 9.6.1 (lesson 9.6 had
    no tap).
- Checked on an iPhone 13: speeds, the pause in 7.1.2 (a 2 s gap), 7.3.4's junctional escape (1200 ms), the five taps
  (each waits with Next), 9.3.2, the list position after closing a lesson (9.4) and a test (8). No page errors.
- Storyboard: the changed screens edited in place and the new 9.6.2 added; checked against the generated text.

## claude/beautiful-hypatia-kf0tl9 round 31: course v31 (typed answers, U9 Q4, Back from a cut, list title)

The author's notes on v30:
- Typed 12-lead answers (course tests): the "Rhythm?"/"Finding?" line is gone. Its instruction ("Name the rhythm, then each
  finding you see.", or "Add each finding you see." once the rhythm is in) sits in the chips' line; the keyboard's Clear
  key is now Hint (yellow; opens the hint), as in Training. One line saved. (The key's class is `khint`: a global `.hint`
  rule hid it.)
- Unit 9 test Q4: a 12-lead of atrial fibrillation with LBBB to read (`aflbbb80`, `tools/learn_strips.js` U7RUN, checked:
  RR CV > 0.12, QRS >= 120 ms, deep QS in V1). Only that 12-lead was added to `strips.json`; the rest is unchanged.
- Back from a cut (9.1.4, 9.2.2, 9.4.2, 9.5.2, 9.6.2): the simulation did take the cut away, but the strip kept the
  wide beats drawn before. `applyHeart` now starts a fresh heart when a step drops a cut site, so the strip starts again
  clean. Checked on all five (9.6.1 keeps its right-bundle cut, as it should).
- 9.2.6: lead V1 (was V6). 9.4.1, 9.5.1: no tint (the ring stays on the fascicle).
- Lesson list: the subtitle is gone; the title reads "Learn the ECG from the heart" with ECG in yellow and heart in the
  accent pink.
- Checked on an iPhone 13: the list, Back after the 9.1.4 cut (narrow V1 again), U9 Q4 typing and Hint. No page errors.

## claude/beautiful-hypatia-kf0tl9 round 32: course v32 (lesson list progress, keyboard, units 3-5)

The author's notes on v31:
- Lesson list: a Continue card at the top (`.l-cont`): the lesson left part-way at its screen ("screen 3 of 6", a bar),
  or else the first lesson not done ("Up next", or "Start here" before any). `prog.last` keeps the lesson and screen
  (set on every screen, dropped when the lesson is finished). Each unit heading has a ring (lessons done plus the test,
  out of all; green with a tick when full); a finished unit folds to its heading and opens with a tap (and opens by itself
  when the list comes back to a lesson in it).
- Typed answers: the keyboard's keys are Training's (56 px, its colours) where the phone is tall enough:
  `clamp(44px, (100vh - 440px) / 4, 56px)`, so a short phone keeps the 12-lead readable (iPhone 13 and Pixel 7: 56 px).
- 3.4.2: was already paced at 80 BPM (every 750 ms; it only looks slow at 1/10 speed); now plain sinus at 80.
- 3.4.6, 3.6.1-3.6.3: the four-chamber view from outside (`four`). 3.5.3 and 3.5.5: C "V3, V4."; 3.5.4: C "V1, V2.".
- 4.1.2 at 1/20 speed. 4.1.4: a live lead II at 80 BPM (was a fixed strip).
- 4.2.4: the three strips without words (the author's rule: three strips to choose from need no descriptions); C is now
  V1 in idioventricular rhythm (`V1-idio`, new in `tools/learn_strips.js`), with feedback.
- 5.1.4: the new text ("Try triggering the early beat in different parts of the atria"); the screen after the tap now
  takes taps on either atrium, each an early beat where it lands (`afterTap`).
- Follow-up (same round): the typed answers' sheet now matches Training's line for line (the chips line 42 px, 6 px,
  the field row 42 px, 6 px, the keyboard with 16 px under it), and `fitK` sizes the sheet to exactly those rows (it
  added 9 px of empty space under the keyboard). On an iPhone 13 every edge sits where Training's does (answer line
  300-342, field 348-390, keyboard 396-664). It is Training's split, not half and half: the 12-lead about 227 px, the
  answer area and keyboard 369 px.

## claude/beautiful-hypatia-kf0tl9 round 33: course v33 (strips instead of words)

The author's rules: three strips to choose from need no words, and an ECG beats a description wherever one can be shown.
- Words taken off the strip and graph choices of 2.1.6, 2.3.4, 3.2.5-3.2.8, 5.2.4, 5.3.4, 5.4.3, 5.6.5, 6.2.3, 6.3.3,
  6.4.3, 7.1.3-7.4.3, 8.1.3-8.5.3, 9.1.5 and the unit 2 test Q8 (feedback kept).
- Word choices turned into strips: 3.4.4 (V5-80 and aVR-80, both labelled V5), 5.1.3 (PAC, PVC, normal), 5.5.3 (normal,
  MAT, AF), 6.1.4 (PAC, PVC, pause), 9.2.3 (V6-80, V1-lbbb, V3-80, all labelled V1; now full text, its three strips did not
  fit under the heart), unit 3 test Q3 (three strips labelled II: upward, downward, flat), Q4 (the same three labelled
  aVR), Q5 (II, aVR, III unlabelled: tall, deep, small up-and-down) and Q7 (II and aVR unlabelled). Test questions take
  `labels` for their strips.
- New strips (`tools/learn_strips.js`): aVR-80, aVL-80, III-80 and II-mat; nothing else changed.
- Checked every strip question on an iPhone 13 (none cut off) and an iPhone SE (the three-strip screens with a long
  question scroll a little there, as 2.1.6 and 3.2.5-3.2.7 already did).
- Follow-up (the author): every question whose choices are two or three strips (or graphs) is full text now, no heart:
  2.1.6, 2.3.4, 3.2.5-3.2.8, 3.4.4, 5.1.3, 5.5.3, 6.1.4 joined 9.2.3 and the rest (the strips at full size). Checked
  on an iPhone 13 (all fit) and an iPhone SE (only 9.2.3 scrolls, 23 px).

## claude/beautiful-hypatia-kf0tl9 round 34: Units 11–12 rewritten in the storyboard; no "does not localize" in explanations

- Storyboard (Google Doc): the old Unit 11 is now two units. **Unit 11 · Ischemia** covers hyperacute T waves, ST
  depression and T wave inversion, with localization and the time course. **Unit 12 · ST elevation and reciprocal
  changes** covers the injury current, how much elevation counts, its shapes (concave, straight, convex, tombstone),
  territories, reciprocal changes, the posterior wall, the RV and STEMI in LBBB. Each unit has a 12-question test, and
  Unit 12's test uses several ST elevation shapes and sizes. Later units are renumbered 13–15.
- The author asked to remove every "cannot localize the artery"-type sentence from result explanations. Training's
  non-specific ST-T result (`lines.nsstt`) no longer says "no territory". In the storyboard, the ST depression teach
  screen and its end card, pericarditis ("follows no single artery"), non-specific ST-T changes and the Unit 14 test's
  hint and result were rewritten without it. Grading is unchanged: ST depression in any lead group that shows it is still
  fully right.
- The simulator's interpretation panel (subendocardial ischemia, `ISCH_TEACH.subendo` in `src/app.js`) no longer says
  "ST depression does not localise the ischemic region well"; the aVR / left main sentence stays.

## claude/beautiful-hypatia-kf0tl9 round 35: course v34 (Units 10 and 11)

- Storyboard: lesson 10.1 split in two, as the author described: 10.1 a big right atrium, 10.2 a big left atrium (the
  thick LV and RV are now 10.3 and 10.4).
- **Unit 10 · Hypertrophy and enlargement** (4 lessons, 10-question test) and **Unit 11 · Ischemia** (6 lessons,
  11-question test: the storyboard lists 10 questions, plus Q5's follow-up) built from the storyboard.
- Player (`src/learn.js`) and its heart API (`learnApi` in `src/app.js`):
  - New heart settings: `atria {ra, la}`, `hyp` ('lvh', 'rvh'; the heart is rebuilt as the Conditions tab does, then
    every setting is applied again), `isch {occl, narrow, sev, h}` at Training's sites (pLAD, mLAD, pRCA, mRCA, pLCx),
    `wellens` ('A', 'B') and `timebar`.
  - The time bar: `{max, log, stops, labels, drag}`, the hours since the artery blocked, under the heart. It runs by
    itself after a block (`do.run`) or the student drags it from stop to stop (11.6), with a label at each stop.
  - Blocking an artery: `do.action 'occlude'` takes a double tap. `do.sites` maps LAD, LCX and RCA to a site, `do.show`
    puts that artery's 12-lead in the sheet with its leads highlighted, and `do.free` lets the student block and unblock
    one artery after another (11.3.5).
  - A 12-lead can be drawn with its lead groups in colour (`groups`) or with some leads highlighted (`hl`); a tap step can
    show one in the sheet (`step.twelve`).
  - Pick the leads: a 12-lead grid of buttons, in lessons (`question.leads {need, ok}`) and tests (`type 'leads'`).
  - A wall tap (`pick 'wall'`: septum, anterior, lateral, inferior) for 11.5.4.
  - Typed answers: findings with the `region` flag ask for their lead groups after they are picked. A key finding can be
    `{id, regions, ok, any}`.
- Strips (`tools/learn_strips.js`): the Unit 10 12-leads (RAE, LAE, LVH, RVH, flutter with RVH, LAE with LVH) on the
  app's hypertrophied hearts, and the Unit 11 strips and 12-leads (hyperacute at 15 min for each artery, narrowings,
  three-vessel narrowing, the injury at 1 h, 48 h and 30 days, the old RCA infarct, Wellens A and B, high potassium). Each
  is checked against its lesson.
- Following the model rather than the storyboard's words:
  - The slope strips (11.4.4, 11.4.5, test Q4) are V4, not V5: the slope shows there.
  - The model's fast rate alone gives no J-point dip (measured against the PR segment). The "up-sloping at a fast rate"
    strip is sinus 150 with a mild mid-LAD narrowing: J −1.0 mm, back to the baseline 60 ms later.
  - The inferior T wave inversion (11.5.4) is the mid-RCA infarct at 30 days (at 48 h the RCA's ST is still raised).
  - The model's normal V1 T wave is upright, so the Unit 11 test's normal ECG names aVR only.
  - LAE's terminal negative P in V1 is 0.5 mm, half the textbook 1 mm.

## claude/beautiful-hypatia-kf0tl9 round 36: course v35 (the author's edits to Units 5, 10 and 11)

- **Convention: every set-up screen is normal sinus rhythm** on the normal heart (5.6.1 and 11.4.1 had a rhythm or a
  narrowed artery from the storyboard's wording). Exceptions kept as the storyboard asks: 10.3 and 10.4 set up on the
  LVH and RVH hearts (still sinus); 8.4 (complete heart block) and 9.6 (RBBB) to be confirmed by the author.
- **T wave inversion without Q waves or ST change.** `Sim.setWellens(type, node, k)` (engine): the reperfused
  T-inversion pattern below any coronary node, at strength k; QRS and ST unchanged, defaults unchanged. Learn API
  `wellens({type, site, k})`. New strip runs: `twiLAD` (B at mLAD, k 0.7: T V3 −3.4, V4 −8.4 mm) and `twiRCA` (B at mRCA,
  k 0.2: III −5 to −7, aVF −3 to −4.5, II about −2), each checked for normal ST and R. Unit 11 uses these instead of the
  old infarct at 30 days (no Q waves before Unit 12).
- Player:
  - AVRT (5.6.3): starting AVRT or antidromic keeps the accessory pathway (the `ap` key had removed it).
  - The time bar sits in the sheet, above the strip or 12-lead (11.2.2, 11.3.6).
  - A 12-lead in the sheet is Training's swipeable page (limb leads, chest leads) on every phone, not the 9-lead page;
    it is never squeezed under the question (the sheet scrolls).
  - No green line after an artery block that shows its 12-lead (11.3.6).
  - Lead buttons are more compact on short phones (iPhone SE: all three rows fit).
  - Course tests pick lead groups with Training's region panel (title, Cancel/Done, buttons with their leads; tap the
    ECG to toggle a group, tinted and outlined).
  - Hearts can stay undimmed in question layouts (`dim: false`); ischaemia shading shows when no tint is set.
  - New view `frontlow` (front, left and a little below): 11.5.4's wall tap. The four-chamber outside view the author
    asked for shows the inferior wall on 1 of ~900 sampled points, so the inferior answer could not be tapped.
- Lessons: the author's edits to 5.6.1, 10.1.1–10.4.3 (V1 strips removed, texts), 11.1.3 (subendocardial then
  transmural shading), 11.2.4 (V3 before and 15 min after), 11.3.1/3–5 (outside view, centred on the blocked artery,
  undimmed), 11.4.1–3, 11.5.1/2/4/6, 11.5.7 split in two Explains (TWI, Wellens). Lesson 11.6 (the time course with Q
  waves) is parked as 12.9 for the end of Unit 12. Unit 11 test: 10 questions (the duplicate Wellens question removed).
- Not changed: the up-sloping ST depression strip (11.4.4) still looks nearly flat. The model has no atrial
  repolarization (Ta) wave, the cause of the J-point dip at fast rates; every lead and rate keeps the ST flat ~40 ms
  after J.

## claude/beautiful-hypatia-kf0tl9 round 37: up-sloping ST in sinus tachycardia (engine); 8.4, 11.5.4

- **Engine: the J-point dip and up-sloping ST of sinus tachycardia.** Measured first: the model already had a Ta wave
  (atrial repolarisation, −0.5 to −0.7 mm in II), but at every rate it lay over the PR segment and the QRS: no dip at the
  J point against the PQ junction, and the PR did not shorten with rate (QRS onset 146 ms after the sinus firing at 80/min,
  144 at 150/min: the AV node's decremental slowing cancelled `avnToneExp`). Two changes, both only at fast sinus rates:
  - `avnToneExpTachy` 0.9 (capped at `avnToneTachyMax` 150/min): above 72/min the fast pathway conducts faster (its
    refractoriness unchanged): PR ~145 → ~125 ms at 150/min. Without the cap, sinus 180/min turned into a wide-complex
    tachycardia.
  - The Ta wave grows compact: a share of the atrial cells (none at an atrial APD of 150 ms, all at 137, i.e. ~110 →
    150/min) repolarise over 120 ms instead of 220 (`taSyncApd`, `repWAtrialFast`, a third convolution kernel). Only in
    sinus beats (atria activated within 250 ms of a sinus firing): not in AF, flutter, MAT, atrial ectopy, AVNRT/AVRT
    (a compact retrograde Ta read as a P wave: AVNRT read as sinus tachycardia), nor pericarditis' inflamed atria.
  - Result, lead II against the PQ junction at 150/min: J −0.9 mm, J+20 −0.6, J+40 +0.1, then the T. At 60–100/min the
    ECG is unchanged.
  - Tried and dropped: a longer ECG-only atrial APD with its own restitution (Ta later): any delay that dipped the J at
    150/min sagged the resting ST in II by 0.3–0.6 mm and cost 5 reader items (pericarditis, two 30-day lateral infarcts,
    2:1 vs complete AV block).
  - Checks against the previous engine: reader 55/57 (same two partials), scorecard 61/66, fullcheck iErr 1 axErr 5.67,
    arrhythmia, stcheck, pwave, blocks, avnrt, avrt, wpw identical. Sinus 200/min degenerates into a wide-complex
    rhythm in both the old and new engine (not addressed here).
- Course: the up-sloping strip (11.4.4, 11.4.5, Unit 11 test Q4) is sinus 150/min alone in lead II (`II-up`), no
  narrowing; 11.4.5 asks "Which strip…" (the choices are II and V4).
- 8.4.1 set up in sinus rhythm; 8.4.1 and 8.4.2 texts by the author. 11.5.4 back on the four-chamber outside view: the
  student turns the heart to reach the inferior wall (checked: after a turn, a tap on it is right).

## claude/beautiful-hypatia-kf0tl9 round 38: Unit 12 (ST elevation and reciprocal changes); tablets upright only

- **Unit 12 built** from the storyboard (the author's update of 2026-12-07): lessons 12.1–12.7 and a 15-screen test
  (12 questions, three with a follow-up on the same ECG). The storyboard's 12.6, 12.7 and 12.8 (screens 12.9.x) are
  numbered 12.5 (posterior wall), 12.6 (right ventricle) and 12.7 (over time, the lesson parked from Unit 11); Unit 11's
  pointer "(lesson 12.9)" now reads 12.7. Vocabulary added: ST elevation, Reciprocal ST depression, Posterior MI, Q waves.
- **Scenarios measured first** (the app's heart, 80/min, at the J point against the PR segment; `tools/learn_strips.js`
  U12RUN, each checked):
  - Sizes in V3 from the mid LAD as the injury current grows: 1 mm at 0.2 h, 3 mm at 0.4 h, 4 mm at 0.5 h; 1 mm in III
    from the mid RCA at 0.25 h. (The early strips carry the hyperacute T: the ST still climbs after J.)
  - Shapes in V3: concave (mid LAD 0.3 h), straight (0.5 h), convex (4 h: a flat-topped dome over a QS), tombstone. The
    model's own LAD injury draws no tombstone (the R stays apart from the dome): the tombstone strips and the test's
    extensive anterior STEMI double the LAD's injury current (`occlusionInj.LAD` 2, strips only; 2.5 stops conduction).
  - Reciprocal: mid RCA 1 h (aVL −4.5 mm); the first obtuse marginal 1 h (high lateral: I, aVL +4.5, III −4.3).
  - Posterior wall: the distal circumflex 1 h (V1–V3 −5 to −6.5 mm). The storyboard's PDA raises V1–V2 in the model
    (+1 mm): the Watch blocks the circumflex instead. The proximal circumflex (lateral STE with V1–V3 −8 to −10 mm) is the
    test's posterior question.
  - Right ventricle: the proximal RCA 1 h (V1 +2 mm, III 5 > II 3, I, aVL, V5, V6 depressed; the sinus node's artery
    too: 64/min).
  - LBBB with the mid LAD blocked: concordant ST elevation in I and aVL (1–2.5 mm), discordant V2–V4 very large.
  - `src/app.js` siteNode adds `dLCx` and `OM1` (tools/ischaudit.js's sites); a `POSTERIOR` tint region (the basal
    back of the left ventricle).
- **Player** (`src/learn.js`): a strip's `mark: 'J'` draws the baseline (PR level) dashed and the J point dotted with
  the ST height between (12.2.1–12.2.2); several 12-leads in `top` show one at a time under tabs (12.4.4: inferior vs
  high lateral STEMI; 12.6.2: ECG A vs ECG B). A strip's `zoom` crops to one beat (12.2.1). A sheet strip that names a stored strip
  (e.g. `"strip": "V2-80"`) is drawn from its tracing, for a paused heart whose live trace would be flat (12.5.1: the
  posterior wall tinted violet; a beating heart's activation colours hide a tint).
- **Tablets held sideways** show "Turn your device upright" like phones (the author: lessons portrait only; a sideways
  tablet layout may come later). The wide side-by-side layout stays for computers (fine pointer).
- **Home:** a finished unit's ring is the green circle alone (no ✓); lessons keep their ✓.

## claude/beautiful-hypatia-kf0tl9 round 39: the whole 12-lead on every tablet

The author: tablets have room for the full 12-lead on one screen, as in Training. Measured first (lessons held upright):
iPad Mini (768 px) and Galaxy Tab S4 (712 px) already showed the whole 3 × 4 sheet; a small 7–8" tablet (600 px) split it
into limb-lead and chest-lead pages, its 12-lead box being 568–580 px (the rule was a box of 600 px). `wide12` in
`src/learn.js` now also takes the whole sheet on any screen whose short side is 600 px or more (a box of at least 480 px);
phones (short side under 600) keep the two pages and the double-tap full view.

## claude/beautiful-hypatia-kf0tl9 round 40: lesson 12.6 teaches V1 for the right ventricle

The author asked for the right-ventricle signs in the lesson. Measured (ST at J, mm, 1 h): mid RCA II 4.4, III 6.7, V1 0.8,
V2 −0.8; proximal RCA II 2.9, III 5.0, V1 2.0, V2 +1.3. III > II comes with both (it points to the RCA); V1 elevation
separates the right ventricle. 12.6 is now four screens: the RCA and right ventricle (V1 is the closest lead); a Teach on
the proximal-RCA 12-lead (V1, II, III highlighted; lateral depression comes with any inferior STEMI); a Predict between the
mid RCA (ECG A) and the proximal RCA (ECG B); the card "Suspect it in an inferior STEMI with ST elevation in V1" with the
author's V4R sentence. Test 11's explanation names V1. A 12-lead's `page: 1` opens on the chest leads on a phone.

## claude/beautiful-hypatia-kf0tl9 round 41: Unit 12 edits (the author, 2026-12-07)

- Text: 12.1.1, 12.1.2 ("Health" read as "Healthy"), 12.4.5, the 12.5.3 green line, 12.6.1 (the author's "V1 sits closest
  to it and lead III sits closest to it" written as "V1 … among the chest leads, and lead III among the limb leads"), 12.6.2,
  the 12.6.4 card.
- 12.2.1 and 12.2.2 are one screen ("ST elevation is measured at the J point…" + the criteria); 12.2 has five screens.
- 12.4.1 shows the inferior wall tinted violet, from behind and below (`rcapost`), paused, with the stored aVL of the same
  heart (`aVL-rec`).
- 12.7.6 is full text: the card, then V3 at every stage (minutes, 1 hour, 12 hours, 2 days, weeks). New strips `V3-12h`
  (mid LAD 12 h: J +4.2 mm, T −4.2) and `V3-48h` (48 h: J +2.5, T −8.3) in `tools/learn_strips.js` (no other strip changed).
- Test: Q2 "Which artery is most likely affected?"; Q6 blocks the artery with a double tap (`occlude` on a tap question:
  the first tap says "Tap it twice, quickly, to block it", the second blocks it at 1 hour and shows its territory); every
  STEMI read requires the ST elevation only, reciprocal change and ST depression optional (Q11 and Q13 no longer require
  the reciprocal change; Q13 posterior MI optional); Q14 is a plain LBBB (the LBBB STEMI criteria are out of the course).

## claude/beautiful-hypatia-kf0tl9 round 42: colons and semicolons (course v39)

The author asked for fewer colons and semicolons in the course text: keep a colon only after a named item (a label, then
what it is), never in the middle of a sentence. All 332 strings of `src/learn/lessons.json` with ':' or ';' were read; 261
were rewritten (feedback "Correct: …" → "Correct. …"; explains "…: sinus rhythm." → "… This is sinus rhythm."; semicolons
→ periods, commas or "and"). Kept: lines that name an item first (valves, chambers, "P wave: …", "Rate: …", lead groups
"Inferior wall: II, III, aVF.", captions "I: left (lateral)", timebar labels, shape names "Concave: …", card criteria,
titles such as "The ECG: what a lead sees"), the ratios 4:1 and 2:1, and the developer notes. The storyboard doc got the
same rewrites, plus 35 more in its lesson text for units 13 and up (not built yet).

## claude/beautiful-hypatia-kf0tl9 round 43: Units 13 and 14, the end of the course (course v40)

The author's storyboard units 13 (electrolytes) and 14 (other causes of ST-T changes) are one unit, **Unit 13 · Electrolytes
and other causes of ST-T changes** (lessons 13.1–13.7, the storyboard's 14.x numbered 13.4–13.7), and storyboard unit 15
is **Unit 14 · Final test**. The author's answers (2026-12-08): hypothermia and STEMI in LBBB are not taught and not tested
(not in the final test either); the final test's answer chips are all of Training's; the final test is a fixed, checked set
of 20; 14.1.2 is a multiple choice; long QT is a course-only model setting.

- Engine: `Sim.setElectrolyte('longQT', 1)`, the course's own long QT (`elecLongQTApd` 1.6, `elecLongQTRepW` 1.2: QT 448 ms
  at 80/min, QTc 517). Not offered in Training or the simulator.
- `tools/learn_strips.js`: `rhythm()` takes `peri`, `brugada`, `nsstt`; `U13RUN` (severe high potassium, low potassium, low
  and high calcium, long QT, pericarditis, Brugada, non-specific changes at 80 and 110/min, and `full`, lesson 14.1's AF
  with left anterior fascicular block and T wave inversion in V3–V4), each with a check; their strips and 12-leads.
- Player (`src/learn.js`):
  - Action potential graphs compare a condition with the normal curve (`graph.compare`: hyperK, hypoK, hypoCa, hyperCa;
    the normal curve dashed).
  - A step's heart can carry a condition (`cond`: electrolytes, pericarditis, Brugada, non-specific changes; `app.js`
    `api.disease`). New tint regions `ALL` (the whole heart, the inflamed lining) and `RVOT` (Brugada).
  - A 12-lead's `hl` can name `rhythm` (the rhythm strip), for 14.1.1.
  - Typed answers accept Training's key extras (`same`, `neutral`, `notAsked`).
  - The final test (`test: "final"`): 20 12-leads from `src/learn/final.json` (new placeholder `/*__LEARNFINAL__*/`, script
    `learn-final`); every term of Training's vocabulary offered; the score by Training's four skills; a missed question
    links the units that teach its terms; "Go to Training" (the app's module, or `app/training.html` on the website).
- The final test's ECGs: `tools/learn_final.js` makes candidates with Training's generator, read "as is" (no artifacts, no
  hypothermia, no LBBB with ischaemia; `ADJ` weights fill gaps in the mix); `tools/learn_final_pick.js` writes the chosen 20
  with the course's form of each key, a hint and an explanation written in the course's words. The 20, every unit from 4 on:
  RAE; flutter 4:1 + RBBB; recent anterior infarct (Q waves, T inversion); high potassium; sinus arrhythmia + first-degree
  block; VT; WPW; inferior ST depression (RCA narrowing); AIVR; sinus tachycardia + LVH; AVNRT; anterior STEMI; LPFB;
  pericarditis; Mobitz II + LAFB; low potassium; AF + non-specific changes; complete block + LBBB; evolving lateral STEMI;
  torsades. Each was looked at, drawn as the course draws it.
- Unit 13's test: 10 of the storyboard's two lists (high and low potassium, low and high calcium, pericarditis, pericarditis
  or STEMI or LBBB, Brugada, long QT, inferior STEMI, non-specific changes at 110/min).
- Unit 13's Explain screens (and 13.6.1, 13.7.1) show the stored, checked strips (`V3-hyperK`, `V2-hypoK`, `II-peri`,
  `V1-brug`, `II-lqt`, `V5-nsstt`) beside the live heart: a live strip showed the switch from the previous screen's
  heart at its left edge. The comparison graphs' legend sits on one line under the resting level (it covered the
  calcium curves' plateaus).
- The storyboard doc: units 13 and 14 under one Unit 13 (the 14.x lessons renumbered 13.4–13.7), unit 15 renumbered 14,
  the built test selections, 14.1.2 and the decisions above; two open questions closed (the severe high-potassium strip,
  the test 12-leads).

## claude/beautiful-hypatia-kf0tl9 round 44: course edits after reading Units 13–14 (course v41)

The author's notes, 2026-12-08:
- **13.4.3** (Pericarditis explain) shows the 12-lead on top, Training style.
- **14.1.1 part 2** reads "Then the axis (I and II) and bundle branch blocks (V1)," and highlights I, II and V1.
- **Hint key** opened on pointerdown, so the release landed on the popup's backdrop and closed it (it looked as if it had to be
  held down). It now opens on click. This affected every typed 12-lead question in every unit test and the final.
- **How to answer popup:** "Start typing the first letters of the rhythm, then the findings. Double tap the ECG to expand it."
- **Result screen** after a typed question now follows Training: rhythm right or "not this rhythm" plus "missed"; findings
  correct, partly correct (orange, with the leads tag when the region is wrong), missed (dashed) or not present (red, struck
  through); extra findings that are also true are credited ("also true"), and neutral ones say "cannot be judged here". A
  legend sits under the chips. The best-matching accepted set (key or alternative findings) is used.
- **Idioventricular rhythm and AIVR** in Training's generator now use only the right ventricle and the apex as foci
  (`escFoci`): the fascicular foci gave a narrow-looking QRS with an rsR′ in V1 and the lateral LV wall an M-shaped V1, both
  reading as RBBB. **This changes Training too.**
- **Final test:** Q8 AF with inferior ST depression; Q9 AIVR from the right ventricle (QS in V1, wide); Q10 atrial
  tachycardia with LVH; Q17 wandering atrial pacemaker with non-specific ST-T changes. Checked visually.

## claude/beautiful-hypatia-kf0tl9 round 45: Lesson 0, the teaser (course v42)

The author's Lesson 0 ("A heart that writes its own ECG"), with the wording agreed on 2026-12-08, built as unit 0 (one lesson,
`0.1`, five screens) ahead of unit 1. The list shows it as "Introduction" (row "0"), the top bar as "Lesson 0 · Introduction".
1. Set-up: the outside view at 1/2×, wavefront colours, lead II.
2. Watch: tap the ringed left ventricle (`site:lvfree`) for an early beat; then the text, with an early beat every third beat
   so the wide beat stays on the strip while the student reads (a single one was gone when the strip restarted).
3. Watch: double-tap the ringed LAD; mid-LAD occlusion run to 1 h over 8 s, the territory tinted violet (`do.tint`), V3.
4. Explain (full text): "What you'll get out of this course" (every ECG made by this heart, not drawn).
5. Explain (full text): "What this course is not" (no advice, treatment or triage; not recording; a model, cleaner than real
   tracings; not covered: pacemakers, children's ECGs, drug effects, hypothermia, ischemia in LBBB). Button: Start unit 1.

## claude/beautiful-hypatia-kf0tl9 round 46: Lesson 0 edits (course v43)

The author, 2026-12-08: 0.1 in the four-chamber cut; 0.2 at 1/2× (the early beat given 6 s before the text); 0.3 in the
four-chamber outside view (`four`); 0.5's text ("…so practice on real ECGs as well. This course does not cover pacemakers,
children's ECGs, or drug effects."). Also: the final's explanations say BPM, not /min (Q9, Q10, Q17); 14.1.1 part 2 starts
with a small "then" (it continues the sentence); 14.1.2's feedback names the axis leads as I and II, as the course teaches.

## claude/beautiful-hypatia-kf0tl9 round 47: phone fit, from the full course walk (course v44)

A scripted walk of every screen (each task done, each question answered, Back to the start, every unit test and score) on
an iPhone 13 (390×664) and an iPhone SE (375×667). About 20 screens scrolled a little on those phones (the heart, a strip
and two or three lines of text; or a Check verdict). No text was cut: the sheet now tightens when it would scroll
(`fitHeart`): first `.tight` (15 px text, smaller margins, strips 54 px), then `.tighter` (14.5 px, strips 46 px); it is
measured again after a Check verdict and after a task's text. On the SE all listed screens fit (5.1.4 within 1 px).
- Stacked strips in a lesson (10.3.5 V1 over V5) are drawn at 86% of the fitted gain, so a deep S no longer meets the next
  row's tall R.
- A sheet 12-lead whose highlighted leads are all chest leads opens on the chest page (11.3.6 after the LAD block).
- A long finding chip on a test result (Unit 11 Q5, "ST depression, any of septal, anterior, lateral, inferior") wraps
  instead of running off the right edge.

## claude/beautiful-hypatia-kf0tl9 round 48: the course in the app, one purchase for both (course v45)

The author, 2026-12-08: the course goes into the app behind Training's purchase (same product, same price); Lesson 0 and
Units 1–4 free; 2 free Train ECGs a day; the course opened from a button on Training's home that looks like the course's
Continue card once it is started; no "prototype" or work-in-progress text in the course.
- **Shell** (`src/shell.html`): a `course` module with no tab (`tab: false`), loaded on demand; `go` carries a `cmd` for it
  (queued until it is ready); the app never reopens on the course (it remembers Training).
- **Course** (`src/learn.js`): units 5 on locked (a lock on their rows and tests, an "Unlock units 5–14" row at the end of
  the list, the unlock page in the course's own sheet: buy, restore, not now; after buying, the lesson asked for opens).
  The build writes site.json's `premium` into it (`/*__PREMIUM__*/`). In the app: the store's answer, Android back (a
  lesson → the list → Training), Training's `continue`. The × on the list goes to Training (website and app). Gone: the
  "prototype" subtitle and footer; the version stamp shows on preview links only.
- **Training:** the course card first on the home screen; Train free twice a day when locked (the card says how many are
  left); the unlock page is "Unlock everything" and lists the full course; the toasts say "Course and Training unlocked".
- **ecgstudio.app/training** (the app's page, `tools/learn_pages.py`) and `llms.txt`: the course, what is free, one payment
  for the full course and unlimited Training.
- **Text** (the author's report answers): 12.1.5 "often means"; 12.4.5 "makes … unlikely"; 8.4.1, 8.4.2, 10.1.2, 10.2.2,
  11.1.3, 11.3.1, 11.3.2, 12.1.2, 12.6.2, 12.6.4, 13.1.3 (and 13.3.2's "A short QT interval"), 13.3.2, 13.7.1, 5.1.4, the unit
  12 test's "double-tapping"; rSR′ everywhere; 11.3.6's ask "Double-tap to block an artery." (its hint "Double-tap …"). The
  player's verdicts without colons ("The answer is …", "The leads are …", "Nothing there. Try again."); a result chip
  naming all four regions reads "Widespread ST depression".

## claude/beautiful-hypatia-kf0tl9 round 49: "contraction" for PAC and PVC (course v46)

The author, 2026-12-08: the course's cards already said "premature atrial/ventricular contraction"; the typed answers now
say it too. Training's vocabulary names are "Premature atrial contractions" and "Premature ventricular contractions" (the
old "complex" names stay as synonyms, so typing them still works); the generator's explanations and the course's test hints
follow. **This changes Training's wording as well.** The store product keeps its name. Docs: the website never carried
Training or the course (only the simulator and the app's page); a note on memory (APP.md).

## Round 70: the course in the app (app 1.1.0)

`claude/beautiful-hypatia-kf0tl9` (rounds 1–49) merged into `milestone-1` at the author's request (2026-12-08), for an app
release: the ECG course (Lesson 0 and units 1–14 with their tests and the final) in the app, opened from Training's home;
units 5 on and unlimited Training on the one purchase (`training`, same price); free: the simulator, Lesson 0 and units
1–4, the daily ECG, 2 Train ECGs a day. App version 1.1.0. The website still links only the simulator and the app's page
(ecgstudio.app/training, now describing the course); the course on the website (`index.html?learn`) stays unlinked.

Validation on the merged defaults: reader **55/57**, scorecard **61/66**, fullcheck **iErr 1**, **axErr 5.67** (N 18°, LAFB
−55°, LPFB 92°, LBBB 84°), all as the baselines. Browser: index.html (1440×900, Pixel 7), app/index.html (Pixel 7),
app/training.html (iPad Mini) load without page errors; the course walked screen by screen on an iPhone 13 and an iPhone SE
(rounds 47–48). The /ecg/ library images were not re-rendered (`node tools/seo_shots.js`, after engine changes).

## claude/adoring-faraday-b281vx round 21: escapes with partial AV blocks (simulator); faster complete-block escapes (Training) (2026-12-12)

The author's report: `#r=72&ve=82&b=HIS.s85` showed "junctional at 24" instead of a ventricular escape at 82. Measured: the
ventricular escape was armed only by complete His block (`blocked[]`, His slider ≥ 97%); at 85% the His gate conducted some
sinus beats 2:1–3:1 (RR 1668–2502 ms) and the escape never fired; the page read "Sinus rhythm with high-grade AV block,
ventricular 32 bpm" (a run with more 3:1 gives ~24/min). An escape pacemaker fires whenever nothing reaches it for its cycle.
- Engine: `setEscapeArming(partial)` (off by default) arms the junctional escape with a gated AV node and the ventricular
  escape with a gated AV node or His bundle (`armedPartial`), besides complete block. Armed that way only, a focus slower
  than the sinus node and last activated by a conducted beat waits `escapeSuppression` (1.5) × its cycle (overdrive
  suppression); firing on its own, or faster than the sinus node, its own cycle. Without the suppression a junctional
  escape fell in every Mobitz I pause at 72–80/min and a ventricular escape after every Mobitz II / 2:1 drop at 60/min;
  with it, none at 60, 72 and 80 (AV node Wenckebach, slider 50–75%; His Mobitz II 4:3 and 2:1, slider 70%).
- Simulator: `newSim` calls `setEscapeArming(true)` (the course too). The reading names a partial block's escape as complete
  block does: half the beats or more from the escape, "High-grade AV block with <escape rhythm>"; fewer, "<block pattern>
  and <kind> escape beats". The author's link: "High-grade AV block with accelerated idioventricular rhythm", ~88/min, QRS
  ~100 ms (the escape focus is in the left posterior fascicle: with the His only partly blocked it reaches the right bundle
  through the distal His, 98 ms; with complete block 135 ms), occasional narrow capture beats.
- Training: escapes stay armed by complete block only (no `setEscapeArming`). Complete AV block (`chb`) draws its escape
  rate by site (`escRateBy`: AV node → junctional 40–60, His → ventricular 25–40; it was always 48 or 32); the atrial-rate
  check against escape multiples uses the drawn rate. Built: AVN 40/77, 52/95, 60/90; HIS 25/70, 40/85: key and blind read
  complete AV block.

## claude/gracious-knuth-iadqwl round 1: pacemaker and ICD module plan (2026-12-12)

- The author's scope for a device module (pacemakers, CRT, ICD, S-ICD; 3D leads and generators; a full generic programmer
  with EGMs; interrogation scenarios) written up as a plan: `docs/PACEMAKER_PLAN.md` (interface, what the engine computes
  and what is set, phases, and the author's checklist of clinical content). Plan only: nothing built, by the author's
  request.
## claude/adoring-faraday-b281vx round 22: the pacemaker work's branch (2026-12-14)

The author: the pacemaker module is built on a branch of its own, `claude/pacemaker` (cut from `milestone-1`, with the plan
`docs/PACEMAKER_PLAN.md` from `claude/gracious-knuth-iadqwl`), and is merged only when finished; usual Training and engine
fixes continue on `milestone-1` meanwhile. Handoff updated.

## claude/pacemaker round 1: phase 1, step 1: lead sites, pacing pulses and spikes (2026-12-14)

The pacemaker module starts with paced morphology, for the author's review before any timing or programmer work.
- Engine: `M.leadSites()` finds the lead tips and rings: RA appendage (the most anterior part of the upper right atrium,
  ~45 mm in front of the SVC, 39 mm from the sinus node), RV apex (the most apical RV endocardial cell), RV mid septum (an RV
  endocardial cell on the septal surface at mid level, 37 mm from the apex); the ring 10 mm back along the lead (toward the
  tricuspid valve, or the SVC for the RA lead), the nearest cell of the same chamber standing in for it. `S.pace(site,
  { unipolar })` stimulates at the tip and records the pulse.
- The spike: the pulse as a current dipole in the torso frame, from the tip (cathode) toward the ring (bipolar) or the can
  (unipolar; `paceCan`, the left infraclavicular pocket), projected as the heart vector is (Einthoven for the limb leads,
  each chest lead's direction for V1–V6), 4 ms wide so a 250 Hz strip shows it. A first try through the cells' lead weights
  gave nothing visible and then unphysical sizes (they describe a cell's own sources, not a point potential). Gains: bipolar
  1–3 mm, unipolar 15–21 mm (negative in II, III, aVF from the RV).
- `tools/pacedecg.js`: six review ECGs (VVI 60 RV apex bipolar and unipolar, VVI 60 RV septum, AAI 60 RA appendage, DDD 60 AV
  paced, DDD tracking sinus 80), timing by a simple loop. RV apex: LBBB-like, QS V1–V4, deep negative inferior leads
  (superior axis), discordant T; RV septum: inferior leads no longer deeply negative, V5–V6 positive, notched I.

## claude/pacemaker round 2: spike size; the author's nominal values (2026-12-14)

The author's review of round 1: good, except the ventricular spike in ECG 06 (RV apex, bipolar) was barely visible (the
tip–ring dipole lies almost across the lead axes there: ~1 mm). The spike's direction still comes from the geometry (each
lead's polarity), but its size is now set: the largest lead shows `paceSpikeBiMm` 3 mm bipolar, `paceSpikeUniMm` 15 mm
unipolar, at `paceRefV` 2.0 V, in proportion to the output (`S.pace(site, { volts })`). The author's nominal values (paced/
sensed AV delay 180/150 ms, output 2.0 V at 0.4 ms in both chambers; the rest as proposed) are in `docs/PACEMAKER_PLAN.md`;
`tools/pacedecg.js` uses them. The six review ECGs regenerated.

## claude/pacemaker round 3: spikes on every beat; apex wider than septum (2026-12-14)

The author's review of round 2: the ventricular spikes in ECG 06 showed on every other beat, and the apical paced QRS looked
too narrow beside the septal one.
- Spikes: the ECG is output after each step (at t + 1), so the pulse's first millisecond was never output: 3 of the 4 ms
  showed, which a 250 Hz strip catches on three beats in four (alternate beats at 80/min, a 750 ms cycle). The window is now
  the 4 ms after the pulse.
- Paced QRS width (engine activation, complete His block): the old apex site (the most apical RV cell) is the thin apical
  septum: the LV is reached in 5 ms, QRS 128 ms; the old mid-septal site 163 ms. Over 10 RV apical sites: at least 8 mm from
  LV muscle, QRS ~150 ms, axis about −55° (12 mm sat higher on the wall: 160 ms but −31°, the inferior leads lost the
  apical pattern). Over 30 anterior high-septal sites (zuvc 0.55–0.85, under 30 mm from the pulmonary valve): 122–137 ms,
  axis 80–100° for most; single cells nearby up to 150 ms. Sites now (`leadSites`): RV apex, the most apical RV endocardial
  cell at least `leadApexGapMm` (8) from LV muscle: QRS 149 ms, superior axis, QS V1–V4; RV septum, the cell nearest the
  middle of the anterior high septum (zuvc `leadSeptumZ` 0.76 ± 0.03, 15–25 mm below the pulmonary valve), where septal
  leads are aimed and kept when the paced QRS is narrow: QRS 128 ms, inferior axis (tall II, III, aVF ~25 mm), negative
  aVL. A global slower muscle-to-Purkinje entry (`pmjRetroRV` 80) also widened the apex but would change every PVC and VT:
  not used.

## claude/pacemaker round 4: the RV septal lead in the mid septum (2026-12-14)

The author: the high-septal paced complexes were too big (II, III, aVF 31–33 mm). Measured over 20 septal sites: every
septal site gives a tall inferior R, taller the narrower the QRS (high septum 122–148 ms, 27–37 mm; mid septum 142–163 ms,
18–25 mm): a wave from the top of the septum sweeps the whole heart one way and little cancels, the engine's character
(normal beats small, ectopic beats large; settled questions). The author chose the lead position only (not an engine-wide
change to ectopic beats): `leadSeptumZ` 0.55 and 28–36 mm below the pulmonary valve (`leadSeptumPvMm`), the cell nearest the
middle of that region: QRS 144 ms, axis 108°, II/III/aVF R 20/23/21 mm, QS V1–V3. RV apex unchanged (149 ms, −58°).

## claude/pacemaker round 5: the device timing module (2026-12-14)

`src/device.js` (`Device(sim, settings)`; Node `require`, browser `window.ECGDevice`; not yet in the build): the pacemaker's
timing, run from the Sim's step (`sim.device.tick(t)` at the start of `step()`). Modes AOO, VOO, DOO, AAI, VVI, VDD, DDI, DDD,
each with R (rate response from `setActivity(0–1)`, lower rate up to the upper sensor rate). Nominal settings
(`docs/PACEMAKER_PLAN.md`): lower rate 60, upper tracking 130, upper sensor 120, paced/sensed AV delay 180/150 ms, PVARP and
ventricular refractory 250 ms, post-ventricular atrial blanking 150 ms, ventricular blanking 30 ms after an atrial pulse,
output 2.0 V at 0.4 ms, sensitivity atrium 0.5 mV, ventricle 2.5 mV. Leads: threshold 0.75 V at 0.4 ms (strength–duration,
chronaxie 0.3 ms), sensed P 3 mV and R 12 mV. Sensing for now: a new activation at the tip cell (not yet an electrogram).
Dual-chamber timing is ventricular-based (VA interval = lower rate interval − paced AV delay); a sensed P during the AV delay
or PVARP is refractory (AR), so the total atrial refractory period (AV delay + PVARP) gives 2:1 block above 150/min, and the
AV delay stretches to the upper rate interval below that (upper-rate Wenckebach). Mode switch: mean of the last 8 atrial
intervals above 175/min, DDD → DDI, VDD → VVI (MS marker), back below. Markers AS AP AR VS VP MS. `S.pace(site, { capture:
false })` gives a spike without a beat (loss of capture).

`tools/devicecheck.js`: 11 textbook cases on the app's heart, each with an expected result: **11 of 11 pass** (DDD with sinus
50 and complete block paces both at 60; sinus 80 tracked, AS–VP 150 ms; sinus 140 gives 3:2 upper-rate Wenckebach; sinus 165
2:1; normal conduction inhibits; VVI inhibited and pacing; AAI at 60; DDDR at full activity 120; AF with complete block
switches to DDI at 60; VVI at 0.5 V loses capture). Three first expectations were wrong, not the device (Wenckebach is 3:2 at
93/min; escape beats reset VVI). One device fix: a P during the AV delay restarted it; it is now refractory.

## claude/pacemaker round 6: electrograms; the device senses its own EGM (2026-12-14)

The author (round 5 review): mode switch counts refractory-sensed atrial events (AR), as devices do (unchanged; only blanked
events are not seen); rate response: the R modes stay in the device, no activity control in the programmer, an activity
control later in the simulator and Training (`docs/PACEMAKER_PLAN.md`).

- Electrograms (`Model.egmPoint`, `egmLeadPoints`, `egmWeights`; `Sim.egmSample`): the potential at the lead's tip minus at its
  ring (bipolar) or the tip alone (unipolar: the can far away), from every cell within 40 mm, in an infinite homogeneous
  medium (−Σ pairs (Vm_w − Vm_c)·∂(1/r)/∂x, the engine's atrial and ventricular source strengths). The tip sits `egmTipMm`
  (1.0) off its cell toward its own chamber's cavity, the ring 10 mm up the lead in the blood (toward the tricuspid valve, or
  the SVC). Weights under 1e-4 of the largest are dropped (half the cells, < 0.5% change). `egmGain` 0.0327 makes the RV
  apical R 12 mV after the sense filter.
- RA lead site: the most anterior endocardial cell of the upper RA. The old site, the appendage's outer tip, had no RA cavity
  beside it (the lead was outside the heart).
- Measured in sinus rhythm after the sense filter: P 2.65 mV, R 12.0 mV (RV apex), 13.7 mV (septum); far-field R on the atrial
  lead 0.7 mV, 24 ms after a sensed R and ~105 ms after a ventricular pulse (inside the 150 ms PVAB); ventricular T 0.02–0.12 mV
  (T-wave oversensing needs a very sensitive setting: phase 3).
- Device sensing (`src/device.js`): each implanted lead's EGM every ms through the sense amplifier's band-pass (two high-pass
  poles at 30 Hz, low-pass 120 Hz), compared with the sensitivity, outside blanking: the amplifier's own after a sensed event
  (atrium 100 ms, ventricle 120 ms) and after a pulse (120, 200 ms; proposed), PVAB, ventricular blanking after an atrial
  pulse. The leads' fixed sensed amplitudes are gone.
- `tools/devicecheck.js`: a 12th case, PVAB shortened to 60 ms at sinus 95 with complete block: the far-field R is sensed in
  PVARP after every pulse (AR), the device counts two atrial events per cycle and switches mode (on and off: in DDI the paced
  rate falls to 60, so does the count). Items carry the EGMs (500 Hz). **12 of 12 pass.**
- Cost: the device's two EGMs add ~70% to the simulation's time (Node: 220 → 380 ms per simulated second).

## claude/pacemaker round 7: atrial lead positions; far-field R follows the lead's position (2026-12-14)

The author: blanking values fine; far-field sensing is not in every patient: should it be a toggle or random? Measured (sinus
rhythm, after the sense filter): the far-field R on the atrial lead is set by the tip's distance from ventricular muscle
(appendage 11 mm 0.71 mV; high lateral wall 30 mm 0.05 mV; high septum 13 mm 0.85 mV; low septum 4 mm 2 mV). The author chose
lead position, not a toggle:
- RA appendage (default `ra`): the most anterior upper RA cell at least `leadRaGapMm` (15) from ventricular muscle: P 3.0 mV,
  far-field R 0.39 mV (below the nominal 0.5 mV: not sensed). Paced P: II 1.5, aVF 1.2 mm.
- RA high lateral wall (`raLateral`): the rightmost cell at 90% of the RA's height: far-field R 0.03 mV; paced P upright
  inferiorly (II 2.2, aVF 1.1 mm). Lower on the lateral wall (50–65%) the paced P was negative inferiorly: not used.
- RA low septum near the tricuspid annulus (`raLowSeptal`): at 10% of the RA's height: P 0.94 mV, far-field R 0.58 mV; paced
  P negative in II, III, aVF (−3.0, −1.9, −2.4 mm; at 40% it was positive).
- `tools/devicecheck.js`, 15 cases, **15 of 15 pass**: the far-field case now uses the low septal lead (PVAB 60 ms: AR after
  every pulse, inappropriate mode switch); the same settings with the appendage lead give no oversensing; AAI from the lateral
  wall and from the low septum (its far-field R sensed in the atrial refractory period, AR). AAI from the appendage no longer
  marks AR.
- Seen on the low septal lead's EGM (display, unfiltered): a large far-field T (the ventricle 4 mm away); the sense filter
  removes it.

## claude/pacemaker round 8: a lightly filtered EGM display (2026-12-14)

The author: lightly filter the EGM display. `dev.egm.A.d` / `.V.d`: the EGM through one high-pass pole at 8 Hz and one low-pass
pole at 150 Hz (sensing keeps its own 30 Hz × 2 band-pass). The low septal lead's broad far-field T becomes a small biphasic
wave. The review images draw `d`. 15 of 15 pass.

## claude/pacemaker round 9: clean atrial EGMs, no AR at typical settings (2026-12-14)

The author: the low septal lead's EGM (AAI) looked odd; a clean atrial EGM at the pulse; no AR under typical circumstances.
- Low septal site: searched 43 lower-RA cells (P, far-field R after the sense filter, paced P polarity). 4–6 mm from the
  ventricle the far-field R was 0.4–2.5 mV; at least 10 mm (`leadRaLowGapMm`) it is 0.27–0.4 mV. `raLowSeptal`: 5–20% of
  the RA's height, at least 10 mm from ventricular muscle, nearest the tricuspid annulus toward the septum: P 2.46 mV,
  far-field R 0.28 mV; paced P II −2.3, III −1.3, aVF −1.8 mm.
- The EGM display (`dev.egm.X.shown`) draws each pulse's artifact: a sharp spike (atrium 10 mV, ventricle 30 mV at 2 V,
  clipped on screen) and a small recharge; sensing is blanked then, as before.
- `tools/devicecheck.js`: typical cases (AV pacing, tracking, sensed and conducted, AAI from each position) now require no AR;
  the far-field case uses atrial sensitivity 0.25 mV (as for sensing AF) with PVAB 60 ms; the same at the nominal 0.5 mV gives
  none. EGMs recorded at 1 kHz. AR only in upper-rate Wenckebach, 2:1, AF and the oversensing case. **15 of 15 pass.**

## claude/pacemaker round 10: the interface mock-up, second version (2026-12-14)

The clickable mock-up (scratchpad, published as an artifact, not in the repository) was rebuilt to the author's review:
Devices in the phone's ••• menu and as a desktop tab after Conditions; lead tips dragged on the heart; the programmer with
the full EGM (lead II no longer cut off), markers under their own EGM, tap-for-gain and removable channels; tabs Summary,
Diagnostics, Episodes, Parameters; a two-column Summary whose rows open the tests; Parameters in tables with sliding
pickers. The programmer is app only; the desktop adds devices at nominal settings. Decisions recorded in
`docs/PACEMAKER_PLAN.md` ("Decided after the mock-up").

## claude/pacemaker round 11: mock-up, third version (2026-12-14)

From the author's review: drum pickers instead of the sliding ruler; the summary's header shrunk to two lines; the
Episodes tab removed (a badge on Summary counts new episodes, and the summary lists VHR, AHR and mode switch episodes);
tests set up manually before they start (mode, rate, starting output, step); under Parameters, Pacing comes before Rates
and the rate-responsive modes join the mode list (the rate-response line removed). Recorded in `docs/PACEMAKER_PLAN.md`.

## claude/pacemaker round 12: the generator and leads in 3D; mock-up, fourth version (2026-12-14)

- `Model.leadPath(site)` (engine): the course of a transvenous lead from the SVC to the tip through the blood of the RA and
  RV cavities and the tricuspid valve, a Dijkstra path whose step cost grows near the wall, smoothed; 6–140 ms per site,
  cached.
- `src/app.js`: `setDevice`, `buildDevice3D`, `buildLead`, `initLeadDrag`. The generator in the left infraclavicular pocket
  (drawn lower and more lateral than `paceCan` to stay in view), the leads through the veins into the heart, ring and tip
  electrodes; tips dragged between `leadSites()` with rings on the candidate sites and a label. Preview only for now:
  `?dev=single` or `?dev=dual` (no Devices tab yet, no pacing on the page). `ECGStudioApp.device(d)`,
  `deviceState`, `deviceTip(ch)`, `leadSiteScreen(k)` for tests.
- Open question for the author: in the default 4-chamber view (and the phone's), the generator, being anterior, lies in
  front of the heart.
- Mock-up: Rates as one value (60/130) and AF burden (time in mode switch) in the summary's header; no badge on the tabs;
  the drum picker drags with a mouse; parameter sections fold, each with a line naming its contents.

## claude/pacemaker round 13: the generator as a fixed icon, leads fading above the SVC (2026-12-14)

The author's review of round 12: the generator in the chest lay in front of the heart in most views. Now a small fixed icon
at the top right of the 3D view (`genIcon`, `#genIcon`; a generic rounded can, no brand), one lead stub per lead, clickable
(for now a note with the device and lead sites; the programmer later). The leads start 30 mm up the SVC and fade out over
their first 26 mm; the veins and the 3D generator are gone. The leads seen through the wall at 60% (40% was faint).

## claude/pacemaker round 14: the generator as a 3D model (2026-12-14)

The author: the icon should be 3D, to match the heart, with the leads out of the side as on a real pacemaker. `buildGen`:
an extruded can (flat top, half-ellipse bottom, bevelled; its faces' normals leaning outward so they shade as a shallow
dome), a clear header, a connector pin per lead with a coloured seal at the bore, the leads out of the header's left side
curving down and fading. A child of the camera, placed each frame under the button `#genIcon` (`placeGen`: 160 mm in
front, scaled to the button's height). Shaded by matcaps drawn on a canvas (`matcap`): under the scene's lights it went
from white to grey as the camera presets moved round the heart.

## claude/pacemaker round 15: the generator turns with the heart; previews by commit (2026-12-14)

- The author: the generator stays at its place on the screen but turns with the heart, oriented as implanted under the left
  clavicle; the header's edge flush with the can's. `placeGen` sets its orientation each frame from the world group's
  (the torso frame) as the camera sees it; the implanted pose is the torso frame's (face anterior, turned 0.3 rad about
  the vertical to follow the chest wall, 0.22 rad so the header leans toward the midline). The can's top corner on the
  header's side is square and the header ends flush with it; the leads leave the header's medial end, curving down and back.
- The branch preview at raw.githack did not load for the author (the branch name has a slash, which raw.githack reads as
  part of the path). Preview links now name the commit: `https://raw.githack.com/quickcardboard/ecgstudio/<commit>/index.html`.

## claude/pacemaker round 16: lead slack; the Devices tab with a working pacemaker (2026-12-14)

- `Model.leadPath`: way points for the slack an implanter leaves (the author): atrial leads route through the low RA (the
  appendage lead at 62% of the way SVC→IVC, a quarter toward the valve: the J); RV leads through the RA floor before the
  valve; the septal lead through a point 72% of the way from the valve to the apex. Each leg a wall-shy shortest path.
  Lengths: appendage 70 mm (was 41), septal 162 mm (121).
- `Sim.setDevice(cfg)` / `_makeDevice` (engine): the Device is made at the first step, so the page's replica (which never
  steps) never computes lead weights; the command reaches the worker through the bridge. `src/device.js` is built into
  the page (`#device-js`) and the worker's source.
- The Devices tab (desktop; hidden on phones): `renderDevices`, `applyDevice`, `devCfg`. Reset removes the device.
- `interpret()`: paced pulses (`stimLog` records with `paced`) are not PACs or PVCs; paced rhythms named from the pulses
  before each QRS over the window; a mostly ventricular-paced QRS skips the bundle-branch reading; DDD tracking shows an
  AV chip instead of "PR dissociated".
- Checks: sinus 45 + DDD: "Atrial paced rhythm (DDD 60)"; + VVI: "Ventricular paced rhythm (VVI 60)"; sinus 80 + VVI:
  "Normal sinus rhythm" (inhibited); complete AV block + DDD: "Atrial-sensed ventricular paced rhythm", apex QRS 153 ms
  axis −59°, septum 148 ms +108°. `tools/devicecheck.js` 15 of 15.
- Not yet: share links do not carry the device; the course and the tutorial ignore it.

## claude/pacemaker round 17: the pacemaker button on phones and tablets; Learn in the ••• menu (2026-12-14)

The author's choice: on touch layouts the header keeps two buttons, a **pacemaker button** and •••.
- The pacemaker button (`#mDev`) is an outline icon with no device; once implanted it fills in the accent colour and
  shows the mode (DDD or VVI). It opens the Devices sheet (cards, leads, Remove); tapping it again closes it.
- Speed (1×) and pause moved from the header to the lower right of the heart view (`#mFloat`, a row under Shock /
  Adenosine when those show). Hold-to-reset on pause and the speed chip behave as before.
- Learn moved from the button on the heart into the ••• menu ("Learn: read this ECG", first item). The desktop keeps
  its Learn tab (the desktop has no ••• menu); the desktop is otherwise unchanged (Devices tab beside Conditions).
- On phones the 3D generator sits higher (top 10 px), clear of the header.
- Help guide: one sentence the change made untrue was changed: "Learn button: top right of the heart; …" now reads
  "Learn: in the ••• menu; …".
- Sideways phones show the full 12-lead only (as before), so the button is not shown there.
- Checked: iPhone 13 upright, iPad Mini both ways, desktop 1280×720 and 1440×900; `tools/devicecheck.js` 15/15; built
  scripts parse.


## claude/pacemaker round 18: generator ports, atrial on top (2026-12-15)

The author: the atrial port (blue seal) goes in the top bore of the header, the ventricular port (red) below it
(`buildGen` in `src/app.js`). The leads leaving the header are unchanged.

## claude/pacemaker round 19: the programmer in the app, first version (2026-12-15)

The author: "Start on the programmer in the app." Built from the approved mock-up (docs/PACEMAKER_PLAN.md, "The programmer,
first version").
- `src/programmer.js` (new; `tools/build.py` puts it in the simulator page): a full-screen overlay. EGM panel at the top;
  Summary, Diagnostics, Parameters at the bottom; Program / Undo.
- `src/device.js`: `drain()` (the programmer's feed), the sensed P and R amplitudes (the filtered peak over 40 ms after a
  sense; median of 8), time in mode switch, separate pacing polarity; programming a new mode clears the mode switch state.
- `src/engine.js`: `Sim.setDeviceProgram(changes)` (forwarded to the worker like the other `set…` commands).
- `src/simworker.js`: each snapshot carries `dev` (the device's feed).
- `src/app.js`: the programmer is made at start-up in the app (or with `?prog`); the generator and the Devices sheet open
  it; programmed settings stay with the device (`ui.device.set`); the reading names the programmed mode and lower rate
  ("Atrial paced rhythm (DDD 80)"); "Atrial-sensed ventricular paced" only in tracking modes; the 3D view is not drawn
  under the programmer.
- Checked: iPhone 13 in the app shell (Devices sheet → Open programmer; the generator), desktop with `?prog`; lower rate
  60 → 80 paces at 80 and the reading follows; atrial fibrillation with DDD: AR/AS markers, mode switch, AHR and mode
  switch episodes with their EGMs, AF burden. `tools/devicecheck.js` 15/15; built scripts parse.
- The page has no doctype (quirks mode): tables do not inherit colour or font, so the programmer's tables set them.


## claude/pacemaker round 20: the programmer, second version (2026-12-15)

The author's list after round 19. Details in docs/PACEMAKER_PLAN.md, "The programmer, second version".
- `src/programmer.js`: over the heart's pane on desktop and tablets, full screen on phones; minimise (keeps waiting
  changes); Export report and end session (PNG); EGM buffer 32 s (markers dropped out on wide screens) and the rate at the
  top; Summary without counts or AS/VS %, battery without "OK", Test now badges, Pacing row (opens Diagnostics), longest
  episode; Diagnostics with rate histograms and 12-month trends (simulated before today, labelled); manual threshold,
  sensing and impedance tests.
- `src/device.js`: AAI-DDD and AAIR-DDDR (switch to DDD on one unconducted P, backup V pulse 80 ms later; conduction
  checks at 1 min doubling to 16 h); sensed P/R amplitudes in the feed for the sensing test.
- `src/engine.js`: `Sim.setDeviceTemp(changes|null)`, temporary test settings, restored with null.
- Checked: desktop 1440×900 `?prog&dev=dual` (V threshold test: loss of capture visible, result shown; A sensing 2.1 mV;
  impedance; report PNG); iPhone 13; iPad Mini both ways; AAI-DDD with a complete His block switches to DDD and back
  when the block is removed (Node). `tools/devicecheck.js` 15/15; built scripts parse.

## claude/pacemaker round 21: programmer review fixes (2026-12-15)

The author's review of round 20 (details in docs/PACEMAKER_PLAN.md, "The programmer, round 21").
- `src/programmer.js`: Pacing moved into the leads table above Sensing; whole rows tappable with the arrow; no "Test now"
  badges; Export report and End session as two buttons; sensing and impedance test both leads together; threshold test
  rate 90/min, each pulse's output beside its marker, Capture lost → the last 5 s to pick the first pulse that lost capture
  (threshold = one step above); battery impedance in Ω; the leads table no longer overflows on phones.
- `src/device.js`: the programmer's EGM feed is the display-filtered signal without the pacing artifacts.
- Checked: desktop 1440×900 `?prog&dev=dual` (sensing P 2.1 / R 12.0 mV together; impedance 553 / 647 Ω; V threshold:
  loss at 0.50 V picked → 0.75 V, the lead's set threshold); iPhone 13, iPad Mini both ways; `tools/devicecheck.js`
  15/15; built scripts parse.

## claude/pacemaker round 22: programmer review, Detection settings (2026-12-15)

The author's review of round 21 (details in docs/PACEMAKER_PLAN.md, "The programmer, round 22").
- `src/programmer.js`: "RV" labels; all EGM channels shown during tests; threshold test without Stop, the "Select where
  capture is lost" strip with markers below each EGM, "Back"; sensing test modes DDD/DDI/VVI/AAI, 3 waves or 5 s per
  chamber; Detection section (AHR 170, VHR 160, mode switch 170); red End session; no "Programmed" pop-up.
- `src/device.js`: the EGM feed samples every channel (display only for one the mode does not sense); nominal
  `modeSwitchRate` 170, `ahrRate` 170, `vhrRate` 160 (the last two used by the programmer only).
- `src/template.html`: the controls' drop-down lists readable (light options on dark).
- Checked: sinus arrest, no escape, normal conduction: sensing in VVI, DDD, AAI in the browser and VVI/DDD/DDI/AAI in Node
  (as listed in the plan); the programmed DDD 60 is restored after each test; threshold pick strip; Detection section;
  `tools/devicecheck.js` 15/15; built scripts parse.

## claude/pacemaker round 23: EGM pause button, reviewed episodes, threshold start values (2026-12-15)

- `src/programmer.js`: a pause/resume button at the lower right of the EGMs (`api.pause`, `api.paused` from `src/app.js`:
  the page's `setPaused`); episodes carry `seen` (set when their type's list is opened, or at the end of the session)
  instead of a count; with a 0.1 V step the threshold test's starting amplitudes are whole half volts; the threshold
  set-up note removed.
- Checked: desktop `?prog&dev=dual`, atrial fibrillation: AHR "1 new" goes after its list is opened; pause stops the
  simulation clock and the page's Pause button reads Resume; step 0.1 offers 0.5 … 5 V and moves a 2.75 V start to 3.0 V.
  `tools/devicecheck.js` 15/15.
## claude/pacemaker round 24: Device clinic, step 1 (2026-12-15)

The author's flow: Training → Device clinic → New patient (history, device, implant date, today's complaint) → Interrogate →
a full check with free programming → End session → choose Findings and Next steps (multi-select, built for each case) →
End visit → score with the reasons → Next patient or back.
- `src/clinic.js` (new; built into `index.html`, active on `?clinic`, like the course on `?learn`): the clinic home (rating =
  average of the last 10 visits, patients seen, recent visits; kept in `localStorage` `ecgstudio.clinic`), the patient
  card, the visit and the end screens. During a visit the simulator's controls are hidden (`body.clinic-visit`) and a bar
  shows Leave, Patient and Programmer; the programmer's header has a **Patient** button that reopens the card.
- Three level-1 cases, each with fresh variations (seeded; `?clinic&case=routine|rvThr|rvPace` forces one):
  - **routine**: complete heart block, normal leads; a third of variations pacing dependent (no escape).
  - **rvThr**: complete heart block 2–5 months after implant (2 months from round 25), RV threshold up from 0.5–1.0 V to 1.5–2.25 V, so the 2.5 V
    output is under a 2× margin.
  - **rvPace**: sinus node disease at 40–52/min with intact (sometimes first-degree) conduction, DDD with short AV delays:
    nearly 100% avoidable RV pacing; AAI-DDD or long AV delays fix it.
- Grading on the final device state (out of 100): tests done 25; thresholds found within one step 10; output margin ≥ 2× in
  each paced chamber 20; the case's goal 15; findings 15; next steps 15 (wrong picks subtract); −5 for changes left
  unprogrammed; a patient-safety deduction (up to 30) for outputs below threshold or a mode that loses ventricular pacing in
  heart block.
- `src/device.js`: `settings.leadProps` sets a case's lead thresholds and impedances; `src/programmer.js`: `results()` (tests
  done, measured values, the programmed settings, event counts since the last Program), `api.patient`, `api.onEnd`; last-visit
  values from `set.history`; a sensing test in DDD with no R waves explains that the ventricle was paced after each P wave.
  Threshold sublabels wrap as "0.4 ms / last visit".
- Training: a "Device clinic" card (shown in the app and on the website with `?prog`); the app shell opens it as a hidden
  module (`index.html?clinic&app`).
- Checked: desktop 1440×900 and iPhone 13, each case played through by a script (tests, threshold picks, reprogramming,
  answers): a correct visit scores 100; the rising-threshold case left unchanged with "normal" answers scores 45. Training
  card → clinic on the website and inside the app shell. `tools/devicecheck.js` 15/15; built scripts parse.
- Not yet: paid lock; seeded diagnostics history (episodes, trends); the sensing, rate-response and battery cases.
## claude/pacemaker round 25: clinic review (2026-12-15)

The author:
- The sensing test gives no hints: with no R waves it says only "no R waves sensed in 5 s at DDD 30/min, AV delay 300 ms"
  (no "test in VVI or DDI", no "pacing dependent"); finding the escape rhythm is the learner's job.
- The clinic home's instruction paragraph removed.
- The rising-threshold case is the first check, 2 months after implant (the author: the usual first check); the previous
  values are labelled "at implant" (`set.history.label`) in the leads table and the report.
- Checked: iPhone 13, the rising-threshold case played through (100); `tools/devicecheck.js` 15/15; built scripts parse.
## claude/pacemaker round 26: patient status, varied outputs and battery, the high-output case (2026-12-15)

The author:
- Safety margin: 2× in voltage at the programmed pulse width (as before; a pulse-width margin is not accepted).
- Programmed outputs vary: atrial 1.5–3.5 V, RV 2.0–3.5 V at 0.4 ms (implant values). Outside the new case they sit 2–4×
  the threshold; above 4× is "more than needed".
- New level-1 case **highOut** ("Outputs higher than needed"): the first check at 2 months, thresholds 0.5–0.75 V,
  outputs still at implant values (A 3.0–3.5, RV 3.5 V); the goal is every paced chamber at 2–4×. Finding "Outputs higher
  than needed".
- Battery: each case has its own years left and voltage (`set.battery`), and the voltage at the last visit
  (`set.history.batt`): Summary, the report and the battery voltage trend (implant → last visit, today as a dot). A normal,
  small fall for now; a large drop is the ERI case to come.
- **Patient status** (`src/clinic.js` `monitor`): from the heart itself, the time since the last ventricular activation
  (`sim.log.vent`): 3 s lightheaded, 6 s about to faint, 10 s fainted; a rate under 35/min for 15 s lightheaded. After an
  episode: "Recovering" / "Coming round" for 12–45 s. Each change is logged with the visit time and the test running.
- The programmer's Patient button is now a full-width bar under its header: the patient and the status now (coloured dot;
  red background when about to faint or fainted). A tap shows the card, the status now and the log ("During this visit").
  The clinic's top bar shows the status too.
- Grading: a "Patient symptoms" item: lightheaded −5, about to faint −15, fainted −40, with the cause (e.g. "Fainted after
  15 s without a heartbeat, during the RV threshold test").
- Checked: desktop and iPhone 13, a pacing-dependent patient with an RV threshold test left running (6 pulses per 0.1 V
  step): lightheaded at 3 s, about to faint at 6 s, fainted at 10 s, coming round when pacing resumed; score 10–17.
  highOut played through (100). `tools/devicecheck.js` 15/15; built scripts parse.
## claude/pacemaker round 27: clinic bar trimmed (2026-12-15)

The author:
- The patient status bar shows only the patient (age, sex) and the status, not the indication.
- The clinic's top bar loses its Patient and Programmer buttons (the status bar opens the patient; closing returns to the
  programmer). The programmer's minimize button is hidden during a clinic visit (it stays open); the app's back button
  during a visit closes an open dialog, else asks to leave the patient.
- Checked: desktop, iPhone 13 both orientations (the status bar sits above the EGMs in both); devicecheck 15/15; scripts
  parse. The top bar across Training's modules: a proposal to the author first.
## claude/pacemaker round 28: one bar layout for Training's screens; phones upright (2026-12-15)

The author: Training's main menu and the simulator keep the app's tabs, unchanged. The screens under them have their own bar:
**logo** (back to Training's main menu) · **name** · **⋯** (their other functions, Training home among them). Lesson slides
keep the lesson bar. Phones are used upright everywhere, the simulator included.
- `src/template.html`: `window.ECGModBar({ name, home, items })` builds the bar (`.mbar`), used by the course menu
  (`src/learn.js`: "ECG course", ⋯ Training home; the lesson bar (×, title, progress) only inside a lesson) and the Device
  clinic (`src/clinic.js`: "Device clinic" on every clinic screen; ⋯ Clinic home or, during a visit, Leave this patient,
  and Training home; leaving a visit asks first). The clinic's in-page back links and its Leave bar are gone; on phones the
  programmer sits under the bar.
- Training's practice screen (`src/training.html` `header.mbar`): logo (Training home) · "ECG training" · its ⋯ menu.
  `src/inapp.js`: a `header.mbar` does not count as the shell's header, so the tabs stay off over these bars.
- Phones held sideways: the simulator (and the clinic) show "Turn your phone upright" (`body.upr`, `.upright-sim`), as
  Training does; a full 12-lead opened upright may still be read sideways (not in the clinic). The course keeps its own note.
  The phone's sideways layout (it opened the full 12-lead by itself) is no longer reached.
- Help (simulator): the sentence "Mobile (landscape only): the Heart | ECG switch at the top shows one pane at a time."
  became "Mobile (held upright): the heart above, the ECG below; double-tap the ECG for the full 12-lead." (no longer true).
- Checked: the app on iPhone 13, iPad Mini upright and sideways (Training home with tabs; practice, course menu, clinic
  home, new patient, visit with their bars and menus; the logo returns to Training home); iPhone 13 sideways: the note;
  website desktop: practice, course and clinic bars. Built scripts parse; devicecheck 15/15.
## claude/pacemaker round 29: Training's main menu as three cards (2026-12-16)

The author: Training's main menu was crowded with buttons. It is now one card per module, and ECG training has its own screen.
- Main menu (`#home`, the app's tabs unchanged): **ECG course** (the course's next lesson and progress, as before);
  **ECG training** (rating · title · streak, with Train and Daily ECG buttons on the card; Daily ECG drops off once
  today's is done; a lock while Training is not bought, and the free ECGs left today; tapping the card opens ECG training);
  **Device clinic** ("Rating – · N patients seen", from the clinic's visits, its last 10 as in the clinic; app and `?prog`
  only, as before).
- ECG training (`#etrain`, a page with the module bar: logo → main menu · "ECG training" · ⋯): rating, streak and title;
  Train; Daily ECG; Reviews; Practice by skill. The Statistics card is gone: Statistics stays in ⋯ (which on this screen
  also has Training home, and not "Report a problem"). Starting an ECG closes it; the practice screen's logo and Android
  back from practice return to the main menu, as before; back on this screen returns to the main menu.
- Tablets held sideways: the three cards side by side; ECG training in two columns (Train on the left; the daily ECG,
  reviews and the skills on the right). Upright and on phones: stacked.
- `tools/app_shots.js`, `tools/promo_store.js` start Train from the main menu's card (`#hubTrain`).
- Checked: iPhone 13, iPad Mini upright and sideways (app), the website at 1440×900 (`?prog`); the bars, the menu items,
  logo and Training home back to the main menu, Train from the card. Parse check 0; devicecheck 15/15.

## claude/pacemaker round 30: threshold test dropped ventricular pulses; Report a problem in the clinic (2026-12-16)

The author (phone, debug APK): an atrial threshold test at DDD 110/min showed an atrial pulse with no ventricular pulse after
it, then a pause until the next sinus P.
- Cause (`src/device.js` `program`): at every output step the programmer re-sends the whole temporary program, mode
  included, and any `mode` in a program was taken as a new mode: it cancelled the ventricular pulse already scheduled at the
  end of the AV delay and restarted the timing. A step falling inside an AV delay (every third pulse, with 3 beats per step)
  lost that VP and gave a pause. Now only a mode that differs from the current one clears the schedule.
- Measured (engine, sinus 70 with complete heart block, DDD 110/min, PAV 200, a step every 3 AP): before, 13 AP / 14 VP in
  12 s, each step "AP, no VP, AS 960 ms later"; after, 22 AP / 22 VP, every AP followed by its VP 200 ms later. In the page
  (iPhone 13, routine case, atrial test at DDD 110): 25 AP / 25 VP, none missing.
- **Report a problem** in the clinic's ⋯ menu (every screen): opens Training's report form (site.json `reportForm`) filled
  with the screen, the case and its seed, a replay link (`?clinic&case=<id>&seed=<n>`: the same patient again), the
  patient's status log, the test running and its settings, changes programmed this visit and those not yet programmed, the
  last 10 s of markers, the device's settings now, and the version. `?seed=` is new: the case pick now always draws first,
  so a seed gives the same patient with or without `case=`. `src/template.html` gains the `report-form` and `version` metas
  (`tools/build.py`).
- Checked: devicecheck 15/15; scripted visits routine and rvThr 100/100 (phone); parse check 0.

## claude/pacemaker round 31: the author's clinic test notes (2026-12-16)

From a report (routine case, seed 1451270296: complete heart block, junctional escape 46/min, atrial threshold 0.50 V,
atrial output 2.0 V): an atrial threshold test in AAI gave no symptoms and no penalty, and "Outputs higher than needed" was
marked wrong though the atrial output could come down to 1.5 V.
- Symptoms (`src/clinic.js` monitor): a slow rate is now under 40/min over the last 10 s (was under 35/min over 15 s);
  pauses unchanged (3 s lightheaded, 6 s about to faint, 10 s fainted). A 46/min escape stays symptom-free, as seated.
- Grading: an atrial threshold test run in AAI or AOO in complete heart block costs 10 ("Threshold test mode": it stops
  ventricular pacing; test the atrium in DDD), with or without symptoms. "Outputs higher than needed" is accepted (neutral)
  whenever an output as found could come down 0.25 V and keep a 2× margin and the implant minimum (A 1.5, RV 2.0 V).
- Programmer (`src/programmer.js`): a threshold test starts at the programmed output and pulse width, in the programmed
  mode (rate response and AAI-DDD dropped: DDDR → DDD; a mode not offered → DDD where it applies, else the first); the
  rate stays 90. A new session opens at the top of the Summary. "Tap a value to begin testing" under the leads table.
  Rate histograms stack paced (solid) and sensed (faded) beats, with the paced and sensed percentages.
- Checked: the report's patient replayed (status log empty at 46/min, the AAI test recorded); scripted visits routine,
  rvThr, rvPace, highOut 100/100; devicecheck 15/15; parse check 0.

## claude/pacemaker round 32: Device clinic step 2, the device's memory since the last visit (2026-12-16)

The author: build step 2 (diagnostics history) before the setting scenarios.
- `src/clinic.js` `diagFor(r, o)`: each case's `set.history.diag`, what the device counted since the last visit: days,
  pacing % (A, RV), rate histograms (paced and sensed, by events: time × rate; the ventricles tracked, conducted or paced at
  the lower rate; AF at the top bin, in mode switch paced at the lower rate in complete heart block), AF burden, and the stored
  episodes (AHR, and a mode switch for each one 8 s or longer: one long, the rest 20 s–30 min). Added to the four cases
  (routine and highOut/rvThr ~99.8% RV paced; rvPace 72–88% A, 86–96% RV paced).
- New cases (level 1): **ahre** "Atrial high-rate episodes" (complete heart block, 4–9 AF episodes, the longest 3–16 h; key:
  the finding, discuss anticoagulation; mode switch must stay on); **eri** "Battery at replacement" (2.58–2.63 V, 0.10–0.16 V
  down since the last visit, about 3 months left, Summary shows ERI; key: book a replacement, plus pacing dependent when
  there is no escape); **battDrop** "Battery draining fast" (2.78–2.84 V, 0.12–0.18 V down in a year; RV output left at
  5.0 V at 1.0 ms from an old high threshold; key: the finding and outputs higher than needed, recheck in 3 months; goal: the
  RV output at 2–4× the threshold). New finding `battDrop`.
- Stored episode EGMs: `tools/clinic_episodes.js` records them on the app's heart with `src/device.js` (DDD 60/130, mode
  switch on; AF onset, with intact AV conduction and in complete heart block, two seeds each; the AHR onset window and the
  mode switch window, 6 s with the onset at 2 s) → `src/clinic_episodes.json` (378 KB), inlined by the build
  (`/*__EPISODES__*/`, `#clinic-episodes`). Recording one live would take about 6 s of simulation on a desktop.
- `src/programmer.js`: the stored episodes join today's (dated, "N days ago", their EGM); the Summary shows pacing % and AF
  burden since the last visit; Diagnostics opens with "Since last visit · N days" (pacing, histograms) above today's; a
  battery at ERI shows "ERI" (Summary, report).
- Checked: scripted visits ahre, eri, battDrop, routine, rvPace 100/100; screenshots (Pixel 7) of the AHR list and EGM,
  the mode switch EGM, Diagnostics; devicecheck 15/15; parse check 0.

## claude/pacemaker round 33: trends since implant, episode EGM review (2026-12-16)

The author asked for the trends to cover the whole time since implant, battery impedance tied to the voltage, and a score
for reviewing the stored EGMs: only three EGMs per episode type (longest, fastest, most recent), the rest a list, and the
tech ticks the ones that go in the report.

- Trends (`getTrend()`, src/programmer.js): the x axis runs from implant (the case's `history.months`, labelled with the
  implant month) to today. Battery, lead impedance and P/R waves are daily device measurements and run to yesterday
  (battery from the last visit's voltage on to today's); capture thresholds are visit measurements, implant to the last
  visit. Battery impedance follows the voltage (`bimpAt`: ~165 Ω at 3.1 V, ~740 Ω at 2.8 V, ~1800 Ω at ERI). Lead
  maturation: impedance 1.35x at implant settling within weeks, threshold 0.7x at implant with a rise peaking about
  4 weeks after. A minimum axis span keeps a flat battery line flat (it was all noise on a new implant).
- Episode lists: the three featured episodes (tags Longest / Fastest / Most recent, "not reviewed" until opened, a Report
  tick box, EGM ›), then "Other episodes · no EGM shown" (date, length, max rate). The EGM view repeats the tags and the
  tick box. Each featured past episode takes a different recorded strip. Lists open at the top.
- Report PNG: an "Episode EGMs" section with each ticked strip.
- Grading (src/clinic.js): "Episode EGMs reviewed" 6 points (share of featured EGMs opened) and "Episode EGMs in the
  report" 4 (share of episode types with one ticked), only when the device has stored EGMs; the total is now scaled to 100.
- Checks: scripted visits (cl1, phone) 100/100 on ahre (6 of 6 EGMs opened, 4/4 report), eri and routine; devicecheck
  15/15.

## claude/pacemaker round 34: six new clinic cases, new episode EGMs, episode list, threshold test layout (2026-12-16)

The author asked for varied cases that each need one setting changed, new EGMs, an episode list with the EGMs closed at
first (a small tracing icon; tap to open in place), and a threshold test screen that fits without scrolling.

- New cases (src/clinic.js), all level 1:
  - lowRate "Lower rate set too high": sinus node dysfunction, own rate 52-60, lower rate left at 75 or 80 -> 50-65.
  - raThr "Atrial loss of capture": the atrial threshold rose above the programmed output (non-capture) -> atrial
    output at least 2x. On this heart a paced beat conducts back to the atria about 270 ms later; with the default PVARP
    250 a non-captured atrial pulse started a pacemaker-mediated tachycardia (~122/min), so the sinus-node cases with
    intact conduction program PVARP 300 (a possible PMT case later).
  - aUnder "Small P waves": the atrial lead's signal scaled down (`leadProps.atrium.gain`, src/device.js `sample()`),
    P 0.5-0.7 mV against an atrial sensitivity of 0.75 or 1.0 -> 0.3 or 0.25 (half the P wave). The P-wave trend falls
    from implant (`history.amp`). The sensing test now measures at the most sensitive setting (A 0.15 mV), as a
    programmer measures the wave whatever the programmed sensitivity.
  - msOff "Fast pacing in AF": paroxysmal AF with mode switch off, tracked at the upper rate; stored EGMs of a new kind
    'af-chb-nos' -> mode switch on, anticoagulation. Finding "Mode switch turned off".
  - permAF "Permanent AF": live AF in complete heart block, the device in mode switch all the time (burden 100%), paced
    at 60 -> VVIR or DDIR. The atrial threshold test is not required (`spec.skip`).
  - msRate "Tracked atrial tachycardia": a live ectopic atrial rhythm at 145-160/min below the mode switch and AHR rate
    (170): tracked at 130 with pacemaker Wenckebach (3:2), nothing detected -> mode switch rate below the tachycardia.
- Variety: a new patient is never one of the last two cases seen (when the case is not fixed by the link).
- EGMs (tools/clinic_episodes.js): three recordings per kind (af-av, af-chb, af-chb-nos), so the three featured episodes
  show different strips; lead II kept at 250 Hz. src/clinic_episodes.json 534 KB.
- Episode list: one list per type, newest first, every EGM closed; the longest, fastest and most recent have a tracing
  icon (grey once opened) and open their EGM in place, with the Report tick. Only EGMs stored before the first change
  programmed are graded; a device stores no new episode while a test runs (temporary programming).
- Threshold test: one header line (back, test name, "Tap where capture is lost" when picking), the settings as a
  two-column grid of tiles, a shorter pick strip. Setup, run and pick each fit a Pixel 7 without scrolling (an iPhone SE
  still scrolls: the live EGM takes most of its height).
- A CSS clash fixed: the episode list's `.egm` label reused the live EGM panel's class name.
- Checks: scripted visits (cl1) 100/100 on lowRate, raThr, aUnder, msOff, ahre, eri, routine; permAF and msRate 100 on
  everything but EGM review timing in the script (episodes stored after it looked); devicecheck 15/15; parse check clean.

## claude/pacemaker round 35: PMT, lead fracture, myopotentials, dislodged atrial lead, combination cases (2026-12-16)

The author asked for the pacemaker-mediated tachycardia as its own case, the remaining sensing and capture cases (lead
fracture, polarity), an atrial lead dislodged into the ventricle, and combinations of the easier cases.

- Measured first (Node, the app's heart): a premature ventricular beat conducts back to the atria 233 ms later, a paced
  beat about 260-270 ms later. With PVARP 200-225 one premature beat starts an endless loop (AS 256 ms after each VP,
  SAV 220: ~125/min); PVARP 275 or more stops it. T-wave oversensing does not happen on this heart even at an RV
  sensitivity of 0.45 mV, so the oversensing cases use lead noise.
- src/device.js: `noise(ch, t)`, added to the EGM before the sense filter (shown and sensed): a broken ring conductor
  (`leadProps.ventricle.ringFx = { imp, every }`: 140 ms make-break bursts at irregular times, only with bipolar sensing)
  and myopotentials (`myo = { every, len, mv }`: longer muscle bursts, only with unipolar sensing). Both are hashed from
  the time, so a seed replays them. A broken ring conductor also loses about half the bipolar pulses (`captures`).
- src/programmer.js: the impedance test reads `ringFx.imp` when pacing bipolar (normal unipolar); the impedance trend
  jumps to it partway since the last visit.
- New cases (src/clinic.js):
  - pmt "Pacemaker-mediated tachycardia": sinus node dysfunction, intact AV conduction, PVARP 200 or 225, a premature
    beat every 15-25 s (`heart.pvcEvery`, injected from the RV apex during the visit) -> PVARP 280-400 (DDI or AAI also
    accepted). Finding "Pacemaker-mediated tachycardia". A PMT running at 125/min also blocks an atrial threshold test
    at 90/min (no atrial pulses): fixing the PVARP first is part of the case.
  - rvFx "RV lead fracture": bipolar impedance 2400-3800 Ohm, pulses lost on and off, noise oversensed (pauses to the
    escape) -> RV pacing and sensing unipolar, refer for revision.
  - myo "Oversensing with arm use": RV sensing unipolar, muscle bursts every 6-9 s oversensed -> RV sensing bipolar.
  - aDislodge "Atrial lead dislodged": 2 months after implant, the atrial lead on the RV septum (`spec.leads`, passed to
    the app's device so the EGM, pacing and the 3D lead follow it): "P waves" 8-14 mV, atrial pulses capture the
    ventricles without AV synchrony -> VVI, chest X-ray, revision. The RV threshold test has to run in VVI (in DDD the
    misplaced lead paces the ventricles first and no RV pulse is given).
- Combinations (level 2): `OWN` says what each combinable case owns (settings, a lead, the battery, the device's memory,
  the heart); `combo(a, b)` puts the second case's parts onto the first's patient, joins the findings and steps (the
  sooner follow-up wins; a replacement or revision replaces the follow-up), the truths and the goals (both must be met).
  18 pairs (`PAIRS`) among eri, battDrop, ahre, aUnder, msOff, msRate, rvFx, myo. One patient in four is a combination
  once three visits are done; `?case=eri+ahre` picks one (a '+' in a link arrives as a space: both work).
- Checks: scripted visits (cl1) 100/100 on pmt, rvFx, myo, aDislodge, eri+ahre, battDrop+aUnder, aUnder+myo; msRate+rvFx
  90 (the script reviewed the EGMs before the last ones were stored); routine, ahre, raThr unchanged; devicecheck 15/15.

## claude/pacemaker round 36: no histogram bins below the lower rate, test screens open at the top (2026-12-16)

The author: a histogram showing sensed or paced beats below the lower rate limit would mean pacemaker failure, and the
test screens should open at the top of the page.

- Histograms (`src/clinic.js` `diagFor`): an own atrial or ventricular rate below the lower rate is counted as paced at
  the lower rate (the device paces whenever the own rate falls under it). Beats counted while a test runs (a threshold or
  sensing test changes the programming for seconds) are no longer added to the histogram (`src/programmer.js` `histo()`).
  Checked across every case, 30 seeds each: no bin below the lower rate.
- Test screens (`src/programmer.js` `render()`): opening a test, starting it, and its result or pick step now reset the
  programmer's scroll to the top. Checked on a phone: threshold setup, run and pick, sensing setup, run and result all
  at the top after scrolling the Summary down.

## claude/pacemaker round 37: a second pause while recovering is a new episode (2026-12-17)

The author: after fainting, while the patient was coming round, stopping the ventricular pacing again left them 'Coming
round'; they did not faint again.

- Cause (`src/clinic.js` `monitor()`): a new episode was logged only when its level rose above the episode's level, and the
  recovering patient kept the faint's level (3), so a second pause never rose above it. The slow-rate check was also off
  during recovery.
- Fix: a pause (3 s or more) or a slow rate (under 40/min over 10 s, counted from the heartbeat's return) while recovering
  ends the recovery and starts a new episode, logged from Lightheaded up; the recovery after it is at least as long as
  the one it interrupted ('Coming round', 45 s, after a faint). A slow-rate episode now lasts while the rate stays slow
  (it used to recover, feel well, then turn lightheaded again every ~22 s), and its end reads 'Heart rate back up,
  recovering'.
- Scenarios (pacing-dependent and escape-rhythm patients, scripted in the browser): stop V pacing to a faint, restore,
  stop again while coming round (faints again, comes round again); a 4 s stop while coming round (lightheaded, then 45 s
  recovery); junctional escape 36/min (lightheaded for as long as it lasts, recovers 12 s after pacing returns); escape
  46/min (no symptoms); VVI 35 in a dependent patient (lightheaded throughout); DDD with lower rate 35 and sinus tracked
  (no symptoms). Scripted rvThr visit 100/100; devicecheck 15/15.
- Measured for the author (no change): an occlusion over the lead tip (proximal or distal LAD, mid RCA, 1 h and 30 days)
  changes the sensed R wave by at most 0.8 mV of 12 and does not change capture: the capture threshold is a fixed number
  per lead, not read from the tissue.

## claude/pacemaker round 38: tips trimmed, no test beats in the histogram, damaged tissue raises the threshold, varied P and R (2026-12-17)

- Programmer tips (the author): the Summary's second note is now 'Tap an episode type to see its episodes.'; the sensing
  test's note and the Parameters note (with its AAI-DDD explanation) are gone; the episode list reads 'Tap an episode with
  EGM to review, check the box to print'.
- Histogram (`src/programmer.js`): the author still saw test rates. The markers arrive in batches, so a test's beats were
  counted after the test had ended on screen. Each test's temporary settings now record the device time they ran
  (`setTemp()`: from the drained time when set to 2.5 s after it when cleared), and beats in that window are left out;
  so is the device's first 2 s (a stray short interval as its timers start). Checked: a sensing test at 30/min and a
  threshold test at 100/min leave no bins at either rate.
- Damaged tissue and the threshold (`src/device.js` `tissue()`), the author: linked in the simulator; the clinic keeps its
  case thresholds (no ischaemia there: factor 1). The muscle within 3 mm of the tip: acutely ischaemic muscle up to 2×,
  dead muscle up to 6×, atrial fibrosis 1.5× (atrial lead). A dead tip cell: the pulse excites the nearest living muscle
  within 6 mm, none: no capture at any output. Correction to round 37's note: the LAD and mid-RCA occlusions do not reach
  the RV lead sites, the proximal RCA and the acute marginal do. Measured (threshold 0.75 V, CHB, VVI 60): pRCA 1 h
  1.5 V (R 12 to 9 mV); pRCA 12 h on: RV apex no capture at any output (everything within 6 mm dead, R about 3 mV), RV
  septum 4.3–4.4 V (captured at 5 V, not 2.5 V); AM 12 h on: RV apex 4.5 V, septum untouched; distal LAD: none. Before
  this the device thought it captured while the dead tip did not respond.
- Sensing (`src/clinic.js`), the author: P 1.5–4 mV and R 5–15 mV from patient to patient (lead gain; its own random
  numbers, so the rest of a seed's patient is unchanged), except a case that sets its own gain or lead site, and the
  atria in AF and atrial tachycardia (their waves must stay sensed as planned). Small P waves (aUnder): 0.5–1.2 mV with
  the sensitivity just above it (0.75–2.0 mV). Scripted visits: routine, lowRate, aDislodge, pmt, myo, aUnder, rvFx 100;
  msRate 90 (the script's episode timing, as before). In the myo and rvFx cases the sensing test can report the noise as
  the R wave (2.6, 3.3 mV), as a device would.

## claude/pacemaker round 39: patient actions and the wound check (2026-12-17)

The author: the patient actions as proposed, with a wound check for the first visit after implant.

- The patient sheet (`src/clinic.js`, opened from the programmer's patient button) has five actions under the status: Ask
  about symptoms, Arm exercise, Deep breath and cough, Walk in the corridor, Check the wound. Each goes into "During this
  visit" (newest first, a blue dot) with the patient's reply in italics; the sheet follows the visit while open (every
  second, keeping its scroll).
- Ask: a reply per case (`SAY`; a combination joins both). Wound: the case's finding, else healing (up to 3 months) or
  healed.
- Arm exercise (6 s) and cough (5 s): `Sim.setDeviceProvoke(kind, ms)` (engine, forwarded to the worker); `src/device.js`
  adds myopotential bursts every 1.5 s (myo lead, unipolar sensing) or conductor make-break noise every 0.7 s (ring
  fracture, bipolar). The pauses stay under 3 s, so the provocation itself costs no points. Checked: myo arm exercise 12
  ventricular senses of noise, 'That made me feel dizzy'; rvFx cough 8; other patients 'Nothing unusual.'
- Walk (40 s): the sinus rate rises by 38/min (to at most 118), by 6 with sick sinus syndrome, not in AF or an atrial
  tachycardia; `Sim.setDeviceActivity(1)` drives the rate-responsive sensor. The reply gives the peak pulse; below
  85/min, breathless. Checked: routine 118/min; raThr (sick sinus, DDD) 60/min, breathless.
- New cases: haematoma (3 weeks after implant, on apixaban: soft bruised swelling; review the wound in 1–2 weeks) and
  pocketInf (2 months: red, hot, discharging; refer urgently to the implanting centre). Device normal in both. New
  findings 'Pocket haematoma', 'Device pocket infection'; steps 'Review the wound in 1–2 weeks', 'Refer urgently to the
  implanting centre'. 19 single cases.
- Grading: 'Wound check' (5) at visits up to 3 months after implant and in the wound cases. Scripted: haematoma and
  pocketInf 100; aDislodge without the wound check 95.

## claude/pacemaker round 40: CRT-P models, step 1 (LV lead sites, biventricular pacing) (2026-12-17)

The author: build the CRT-P models.

- LV lead sites (`src/engine.js` `leadSites()`, chamber 'lv'): on the LV epicardium at the coronary-sinus branches, by
  rotational UVC (anterior groove ~1.7, lateral ±π, posterior groove ~−1.7) and zuvc: lvAnterior (1.95, 0.5),
  lvAnterolateral (2.45), lvLateral (3.05), lvPosterolateral (−2.5), lvInferior (middle cardiac vein, −1.9, 0.45),
  lvLateralApical (0.25) and lvLateralBasal (0.75); the ring 0.12 up the vein toward the base. Checked in torso
  coordinates: anterior to posterior in order, the middle cardiac vein lowest. Not offered in the simulator's lead lists
  yet (DEV_SITES).
- Device (`src/device.js`): lvLead, lvOutput (2.5 V, 0.4 ms), lvPacePolarity, crtPace ('BiV', 'RV', 'LV'), vvDelay (LV
  first, ms; negative RV first); an LV lead (threshold 1.0 V, impedance 750 Ω); a channel helper (leadOf, siteKey,
  outputOf, pacePolarity) so tissue() and captures() work for the LV too. devicecheck: a CRT case (LBBB with first-degree
  AV block, DDD sensed AV 100, LV lateral vein): every beat biventricular, LV free wall in step with the septum. 16/16.
- `tools/crtecg.js`: a CRT candidate (sinus 70, LBBB, first-degree AV block: PR ~260 ms; the model's PR in LBBB alone is
  146 ms, and the RA lead sees the P 50 ms after it starts, so a 100 ms sensed AV delay came after the own conduction)
  and 14 pacing arrangements; muscle activation time, LV free wall − septum activation, R/S in I, V1, V6.
- Measured: resynchronisation works (LV free wall − septum: LBBB +43 ms, biventricular −5 to +6 at any vein, LV first by
  30 ms −21, a 230 ms AV delay +38 as the own conduction takes over). Morphology as in the textbooks: RV pacing QS in V1;
  LV pacing alone RBBB-like (V1 R 1.0 mV), lead I negative; biventricular: superior axis, aVR positive, I small and
  negative, LV first a dominant R in V1. Not as in the textbooks: the QRS does not narrow (muscle activation LBBB 125 ms,
  biventricular 122–129, RV apex 149, LV alone 184): the last region in biventricular pacing is the base near the valve
  rings, far from both leads, and the model's LBBB is fast (125 ms; CRT candidates ≥ 150). Slowing the LV muscle 25–40%
  (heart-failure substrate, a test only) widened LBBB to 139–148 ms and biventricular pacing equally. Not changed: a
  question for the author.

## claude/pacemaker round 41: Device clinic developer console (2026-12-17)

A console to run any clinic case on demand, without the random draw. Opened with `?clinic&dev` (also in the debug app
build, through `ents.dev`): a "Developer console" button on the clinic home screen and in the bar menu.
- It lists every single case (19) and every combination (18). Tapping one starts that case with a new random seed each
  time, so the values (thresholds, impedances, P and R waves, sensitivity) vary but the scenario is the one picked.
- An answer key shows under Interrogate and in the patient sheet ("Answer key (developer)", closed by default): the truth,
  expected findings and steps, thresholds, outputs, impedances, P/R amplitudes, the heart and the programmed settings.
- Developer visits are not stored in the visit history; the result screen offers "Console" and "Same case, new values".
  Back from a developer visit returns to the console.

## claude/pacemaker round 42: CRT heart-failure substrate, measured (2026-12-17)

The question from round 40: biventricular pacing resynchronised the LV but did not narrow the QRS. The reason is the
model's LBBB: once the septum is crossed, the wave enters the LV Purkinje network backwards (20 ms muscle-to-Purkinje
junction delay, `pmjRetro`) and spreads fast, so LBBB is only 125 ms. In a failing heart, that entry is poor. Measured with
`tools/crtecg.js` (now takes `MP='{...}'` model overrides) and scratchpad sweeps, muscle activation on the app's heart
(total ms, LV free wall minus septum ms):

| | today (pmjRetro 20) | pmjRetro 60 | no retrograde entry |
|---|---|---|---|
| LBBB | 125 (43) | 159 (55) | 164 (56) |
| RV apex | 149 | 189 | 214 |
| BiV, lateral vein | 125 (−4) | 154 (3) | 159 (3) |
| BiV, posterolateral | 123 | 150 (2) | 159 |
| BiV, basal lateral | | 145 (2) | |
| BiV, apical lateral | | 169 (18) | |
| BiV, RV septum + posterolateral | | 144 (−11) | |

Slowing all LV muscle (cvMul ×1.25) widens LBBB and BiV equally, so it is not the substrate. With `pmjRetro: 60` the
LBBB is a textbook heart-failure width (≥150 ms, latest region inferolateral, mid to base), biventricular pacing narrows
it by 5–15 ms and removes the dyssynchrony, and an apical LV lead is worse than LBBB (169 ms): the clinical teaching.
Nothing changed in the engine yet; proposed as a heart-failure option for CRT cases only.

## claude/pacemaker round 43: Heart failure condition; developer console on previews (2026-12-17)

- **Heart failure (dilated LV)**, a new condition (Conditions, Chambers), the CRT substrate of round 42, to add before
  implanting a CRT. `Sim.setHeartFailure(on)`: the muscle-to-LV-Purkinje (retrograde junction) delay grows by
  `hfPmjRetroExtra` (40 ms: 20 → 60), a per-simulation switch in the propagation loop, so no second heart model is built
  and the condition is instant. It shows only where the LV is reached through its muscle: LBBB 125 → 159 ms (the
  inferolateral wall last), RV pacing 149 → 189 ms, left-sided ectopy; normal beats, RBBB and LAFB are unchanged (81, 129,
  81 ms with and without). Same numbers as the rebuilt model with `pmjRetro: 60`; checked through the worker in the
  browser (LBBB 125 → 159). The simulator's CRT device (an LV lead through the coronary sinus) is the next step.
- **Developer console:** also on the branch previews (raw.githack) and a local file, without `&dev`; never on
  ecgstudio.app or in a Play build (the debug app still turns it on through the shell's dev marker).

## claude/pacemaker round 44: CRT-P in the simulator; developer heart controls (2026-12-17)

**CRT-P device** (Devices tab: the CRT-P card is live; leads A RA appendage, V RV apex, L LV lateral vein by default; DDD
with SAV 100 / PAV 130 so pacing comes before the patient's own conduction).
- **The LV lead**: a quadripolar lead in a coronary-sinus branch. `Model.leadSites()` lv sites now carry `poles` (D1 the
  tip, M2, M3, P4 up the vein: zuvc +0.17, +0.25, +0.38), `phi`, `z`. Drawn (`Model._lvLeadPath`) down the RA to the
  coronary sinus ostium, around the left AV groove from the crux through the lateral wall, and down the vein; the middle
  cardiac vein straight down from the crux. Three ring electrodes, the programmed cathode in the lead's colour (green).
  `egmPoint` of an epicardial cell now points outward. Drag or pick among the seven veins as for the other leads.
- **Device**: `lvPacePolarity` is the pacing vector (`D1-M2` nominal; D1–P4, M2–P4, M3–P4, D1–RV, M2–RV, M3–RV, P4–RV:
  `Device.LV_VECTORS` [cathode, threshold factor, impedance offset]). The cathode's pole is the pacing site (more proximal
  = more basal); proximal cathodes have higher thresholds (×1.15–1.5), vectors to the RV ring ×0.9–1.5 and lower impedance.
  On the heart-failure LBBB, BiV QRS (muscle activation) with the lateral vein: D1–M2 149, M2–P4 143, M3–P4 141, P4–RV 140.
- **Programmer**: an LV column (amplitude, pulse width, pacing vector in the polarity row, the LV–RV delay in the row below,
  as the author asked: LV 80 … 0 … RV 80 ms); "Ventricular pacing" (Biventricular, LV only, RV only) under Mode; Summary
  with LV pacing, impedance (with the vector's offset), threshold, and LV sensing "– paces only"; Diagnostics' LV pacing
  bar and trends; the LV threshold test paces the LV only (the RV test the RV only) so each lead's capture shows; the
  impedance test includes the LV; the report lists the LV. Compact three-column table (fits an iPhone 13).
- **Interpretation**: "biventricular paced rhythm" when the CRT paces both ventricles.
- Checked: devicecheck 16/16; browser (desktop and iPhone 13): device, 3D lead (lateral view), Summary, Parameters, the
  vector picker, the LV threshold test stepping 2.5 → 0.75 V with LV-only pacing; heart failure + LBBB + CRT-P reads
  "Atrial-sensed biventricular paced rhythm", QRS 158 ms.

**Developer console, underlying rhythm** (the author): in a developer visit the patient sheet has "Underlying rhythm
(developer)": rhythm (sinus, AF, flutter, atrial tachycardia), AV conduction (normal, first degree, Wenckebach, Mobitz II,
complete), bundle branch (none, LBBB, RBBB), heart failure, and steppers for the sinus/atrial rate and the junctional and
ventricular escape rates. Applied live (`A.learn` rhythm/block/escape, `setHeartFailure`); the case's answer key is
unchanged. Checked: complete block, escape −5, AF (the device mode-switched), LBBB, heart failure on a routine case.

## claude/pacemaker round 45: test fixes, episodes, ten new clinic cases (2026-12-17)

The author's review of round 44.

- **Simulator link.** The programmer is enabled on raw.githack previews too (`src/app.js`), so a device implanted in the
  simulator can be interrogated from a preview link.
- **Diagnostics.** The live "today" histogram boxes are gone (not needed for the diagnosis).
- **Episodes during tests.** No episode starts inside a test window or while a test runs. Only episodes stored before the
  visit are graded (`results()`: `!!e.strip && !!e.past`).
- **No overlap.** AMS, AHR and VHR are one event, one episode. There is no AHR during a mode switch, and no VHR during a
  mode switch or an AHR. A mode switch takes over the AHR episode it grew from, and drops a VHR that started within 10 s.
  `diagFor` stores each AF run once: `ms` when it is at least 8 s long (with mode switch on), `ahr` otherwise.
- **Threshold test.** The step is fixed at 0.25 V. A polarity setting has been added: bipolar or unipolar for A/RV, and the
  eight vectors for the LV. It defaults to the programmed value; the run caption and the Summary cell show it.
- **Sensing test.** A polarity setting for each sensed chamber.
- **Episode EGMs** (`tools/clinic_episodes.js`, json now 1.27 MB). New kinds, each recorded on the app's heart with
  `src/device.js`:
  - `svt`: atrial tachycardia at about 190/min for 2.3 s, conducted (AHR);
  - `nsvt`: VT from the RV septum, about 3.5 s (true VHR);
  - `myo`: myopotential noise on unipolar RV sensing (false VHR);
  - `afx`: atrial ring-conductor fracture noise (false AHR and mode switch, both windows);
  - `ffr`: far-field R on the atrial lead, with PVAB 60 ms and atrial sensitivity 0.3 mV at a sinus rate of about 100
    (AS VP AR, false AHR and mode switch).
  - `ringFx.len` sets the noise burst length (default 140 ms).
- **Engine.** New lead site `lvSeptum`: an RV lead screwed through the septum, its tip on the LV endocardium nearest
  `rvSeptum`. It is not in the simulator's lead lists. Paced QRS on the app's heart, mV R/S:

  | Pacing site | V1 | V2 | QRS |
  |---|---|---|---|
  | RV septum | 0.0/1.0 (negative) | 0.1/1.5 | 144 ms |
  | LV septum | 0.6/0.3 (positive) | | 140 ms |

- **New cases** (`src/clinic.js`, each with findings, steps, a goal, a truth and the patient's own words). A `std()` helper
  supplies the normal leads and outputs.
  - `vUnder`: own conduction, small R (1.6–2.4 mV) with RV sensitivity 2.8–4 mV. VP falls after every own QRS (checked in
    the browser). Goal: RV sensitivity at R/2 or below.
  - `aFx`: atrial ring fracture. Bipolar atrial impedance 2.4–3.8 kΩ; the noise is sensed, so about half the episodes are
    false mode switches and the rest false AHR. Goal: atrial pacing and sensing unipolar. Turning mode switch off with
    sensing still bipolar is graded harm (the noise is tracked).
  - `perf`: RV lead through the septum (`lvSeptum`). Paced QRS positive in V1; a transient visual loss. Steps: echo and
    revise (anticoagulation neutral).
  - `vDislodge`: RV lead back in the RA (`raLowSeptal`). It captures the atrium only; ventricular rate 44/min (escape).
    Steps: CXR and revise.
  - `swap`: leads swapped at a generator replacement (`{A: 'rvApex', V: 'ra'}`). Goal: AAI (VVI through the atrial
    port). VVI/VDD/VOO are graded harm.
  - `chrono`: sick sinus without rate response; the walk peaks at 63/min. Goal: an R mode with max sensor rate 100 or
    more.
  - `svt`: tachy-brady with 6–24 short AHR runs (EGM `svt`). Nothing to change; no anticoagulation.
  - `ffr`: far-field R oversensing, with PVAB 60–80 ms and atrial sensitivity 0.25–0.3 mV.
    - Stored: 15–60 false mode switches.
    - Walk: 18 mode switches in 40 s, and the pulse stops at 83/min.
    - Goal: PVAB 120 ms or more, or atrial sensitivity 0.5–1.0 mV. Turning mode switch off is wrong.
  - `nsvt`: 2–7 VHR episodes of NSVT, after an old MI. Step: tell the cardiologist (LV function, ICD).
  - `raThr` renamed "Rising atrial threshold".
  - `myo` stores 4–12 false VHR episodes (EGM `myo`).
- Checks: parse ok; devicecheck 16/16. Each new case was run in the browser: markers and episodes as planned.

## claude/pacemaker round 46: LV vector test, phrenic nerve, patient statuses, CRT-P cases (2026-12-17)

The author asked for an automatic LV vector test and more patient statuses.

### Phrenic nerve (`src/device.js`)

- The nerve runs down the lateral pericardium. A pole's phrenic threshold at 0.4 ms is `3 + 8·(π − |phi|) + 8·|z − 0.35|` V,
  with none above 10 V.
- Measured per pole (D1, M2, M3, P4), in V:

  | Vein | D1 | M2 | M3 | P4 |
  |---|---|---|---|---|
  | Lateral | 4.75 | 6 | 7.25 | 8.5 |
  | Lateral, apical | 5 | 4.5 | 4.75 | 5.75 |
  | Lateral, basal | 7.25 | 8.25 | 8.75 | 8.75 |
  | Posterolateral | 9.25 | none | none | none |
  | Anterior, inferior | none | none | none | none |

- A case sets its own with `leads.lv.pns = [D1, M2, M3, P4]`. `leads.lv.poleK` adds a per-pole threshold factor (scar
  under some poles).
- Each LV pulse at or above the threshold (strength–duration scaled) counts in `counters.PNS`.
- `drain()` now also gives `qrs` (the last complete beat's activation time) and `lv` (each vector's threshold with its
  tissue, and each pole's phrenic threshold).

### LV vector test (`src/programmer.js`)

- An "LV vectors" row in the Summary of a CRT-P opens it. It runs live, about 30 s at 90/min, DDD with AV 100 ms. For each
  of the 8 vectors:
  - threshold (rounded up to 0.25 V) and impedance, from the device;
  - 3 biventricular beats at twice the threshold (at least the programmed output); the paced QRS is the median activation
    time of the last two;
  - 2 LV-only pulses at the phrenic check output (7.5 V). A patient with phrenic stimulation at that vector hiccups during
    the test.
- Vectors that do not capture at the check output are skipped.
- Ranking: a vector is safe when it has no phrenic stimulation, or 2 V or more between the phrenic and capture thresholds.
  Among the safe ones the lowest QRS ms + 8 × threshold V wins ("best").
- "Use" sets the vector and twice its threshold as pending changes.
- A V-V timing sweep on the chosen vector (LV 40, LV 20, 0, RV 20, RV 40 ms) gives the QRS at each delay; "Use" sets the
  delay.
- The programmed vector's threshold counts as today's LV threshold.
- `tools/lvqrs.js` writes `src/lv_qrs.json`, a reference table of the paced QRS on the heart-failure + LBBB heart (not
  loaded by the app):
  - own LBBB 159 ms; RV pacing only 189 ms; LV only 171 ms (anterior vein) or 184 ms (the other veins);
  - biventricular, simultaneous: 137–150 ms on the lateral and posterolateral veins, 151–162 ms on the anterior vein;
    LV 40 ms first or RV 40 ms first are wider.

### Patient statuses (`src/clinic.js`)

Shown as the status while they last, and logged once in 30 s. "Ask about symptoms" gives the current one.
- **Hiccups:** phrenic stimulation within the last 2.5 s.
- **Pounding in the neck:** pacemaker syndrome, for patients with `spec.pmSyn`. It starts after 10 s of AV dissociation
  (most ventricular beats without an atrial activation 60–300 ms before them) and clears 5 s after synchrony returns.
  - About 35% of patients have it; always in the dislodged-lead and swapped-lead cases. Not with AF.
  - Checked: 15 s after programming VVI over sinus rhythm.
- **Short of breath on the walk:** when the rate is below 85/min after 15 s. Checked in the chronotropic incompetence
  case: 63/min.
- **Sensitive to slow rates** (`spec.slowSens`): lightheaded under 50/min after 6 s, about to faint under 40/min.
  - About 25% of patients (45% from 80 years), all CRT patients, and the dislodged RV lead case.
  - Checked at VVI 30 over an escape of 38/min: a sensitive patient is about to faint; an ordinary one is lightheaded.
- The developer answer key lists each patient's traits.

### CRT-P in the Device clinic

- `spec.type 'crtp'`, the heart with heart failure and LBBB (`heart.hf`), DDD with SAV 100 / PAV 130.
- Grading:
  - tests: sense, impedance, and the A, RV and LV thresholds;
  - LV threshold accuracy at the tested vector;
  - LV output margin at the programmed vector;
  - a "Phrenic nerve" item: the output must stay below the phrenic threshold, or 5 points are lost.
- Cases:
  - `crt`: a normal check.
  - `crtPns`: phrenic stimulation from D1 below the programmed 3.5–4 V.
    - Checked: hiccups; the vector test shows phrenic stimulation on D1/M2 and picks M3–RV; after programming, "Feels well".
    - Goal: no phrenic stimulation, 1 V or more below its threshold, LV margin 2×.
  - `crtLoc`: the distal poles' threshold rose 3–3.6× (`poleK`), above the 2.5 V output.
    - The device still counts 98% biventricular pacing, but only the RV is captured.
    - Checked: the vector test picks M3–P4 at 1.0 V; QRS 159 → 124 ms.
- Checks: parse ok; devicecheck 16/16; the vector table fits an iPhone 13.

## claude/pacemaker round 47: CRT display and timing, sensing hold, more case variety (2026-12-18)

The author's list after round 46.

Device (`src/device.js`)
- An LV EGM channel (`egm.L`, bipolar on the LV lead, gain 0.3: the computed epicardial EGM is 30–40 mV, shown 10–12 mV);
  `drain()` returns `L`.
- Marker labels: a ventricular pace on a CRT device is marked `VP` with `lab` 'BP' (both ventricles) or 'LVP' (LV only).
- Modes ODO and OVO (sense only, no pacing) for the programmer's hold to suppress pacing.

Programmer (`src/programmer.js`)
- During the LV threshold test and the LV vector test the top row is the LV EGM (green) in place of the atrial EGM, with
  the LVP markers under it (the live EGM and the capture-loss strip). Labels show `m.lab` (BP, LVP) everywhere.
- Checked: during the LV threshold test only the LV is paced (`crtPace: 'LV'`). The RV activity after LV capture is lost is
  the patient's own conducted (LBBB) beat: the CRT patients have intact AV conduction. The LV row now makes that visible.
- LV–RV timing: the values are +80 to −80 ms in 10 ms steps (+: the LV first), with a hint under the name ("RV 40 ms after
  LV", "LV and RV together"). A Summary row "LV–RV timing" runs the QRS sweep on its own, on the programmed vector; the
  sweep is +80, +40, +20, 0, −20, −40, −80 ms. Use no longer shows a toast.
- The vector test's threshold column shows the pulse width ("1.00 V @ 0.40 ms").
- Sensing test: "Hold to suppress pacing" (press and hold: ODO, or OVO without an atrial lead; release: the test settings
  again), to see the patient's own rhythm; also on the results screen (the test itself takes only a few beats).
- Fixed: the LV vector test and the V-V sweep ran every step after the first in VVI (the feed's data has no `leads`): a
  patient with a sinus rate above the test rate then showed only own beats.
- Episode dates with the year, without "N days ago". Battery under 2 years shown in months.
- The trends are not cached before the device's lead data arrive (a race that left the LV "last visit" threshold
  undefined and broke the Summary).
- The patient bar: the status text may shrink with an ellipsis.

Clinic (`src/clinic.js`)
- "Ask about symptoms" removed; the patient's own words are on the card ("Says"), when the case has any.
- A patient action (arm exercise, cough, walk) closes the patient card at once so the EGM is visible; the patient bar shows
  what they are doing ("Walking · 32 s"), then their answer for 8 s. The wound check keeps the card open (its finding is
  read there).
- Indications (`avInd`): complete heart block, complete heart block after TAVI, Mobitz II, 2:1 AV block, syncope with
  bifascicular block; with sick sinus (bradycardia, pauses, tachy-brady), heart failure with LBBB (CRT) and permanent AF
  with slow ventricular rates (VVI). Mobitz II and 2:1 patients are never pacing dependent.
- One patient in four (routine, the plain cases, CRT) has a sinus rate of 90–104/min: the threshold test must pace faster.
- New findings (low BiV pacing, AV delays too long for CRT, upper tracking rate too low, frequent PVCs, mode left over,
  pacemaker syndrome, battery nearing replacement) and steps (recheck in 6 months, upgrade to dual chamber, refer to the
  cardiologist). The follow-up interval: the soonest wins in a combination.
- New cases: crtAv (AV delays 170–200 ms: the own LBBB conduction comes first), crtUtr (upper tracking rate 100–110: lost
  on the walk), crtPvc, crtAf (AF conducted fast, mode switch on), ddiBack (DDI left from AF, now sinus: back to DDD with
  mode switch), sssMvp (AAI-DDD, normal), vviAf (single chamber, VVI/VVIR in permanent AF), vviPms (VVI 70 in a patient with
  sinus 54–62: lower the rate, refer for an upgrade), battYear (about a year: recheck in 6 months), batt6 (about 6 months:
  recheck in 3 months).
- Checked in the browser: crtAv all VS at rest; crtUtr BP at rest, VS on the walk (118/min); crtPvc BP with VS; crtAf VS
  about 107/min; ddiBack AS VP with "Pounding in the neck"; vviPms VP throughout with "Pounding in the neck"; vviAf VP 70.

## claude/pacemaker round 48: more episode recordings, incidental episodes, bipolar muscle noise (2026-12-18)

The author: muscle noise also on bipolar leads (raise the sensitivity value and test); more SVT variety; NSVT in VVI;
crtAf's own recording; normal high-rate episodes attached to scenarios more often, most needing no action.

- `tools/clinic_episodes.js` records, three takes each: svt (160, 190, 220/min, about 6.5 beats: no mode switch), afs
  (AF for 3.5–5.5 s), flt (flutter for 4–6 s), nsvt (cycle 300–380 ms, 2.5–4.5 s), each also `-chb` (complete heart block,
  DDD tracking); nsvt-vvi (a VVI device); af-crt (AF onset in a CRT-P patient with LBBB and heart failure: conducted fast,
  BP markers); myob (bipolar RV at 1.0 mV, noise of 3.5/4/4.5 mV). Markers keep their label (BP) as a third element.
  `src/clinic_episodes.json` grows accordingly.
- Device: `lead.myo.bip` (mV) is the muscle noise that reaches a bipolar lead. Measured (Node, complete heart block,
  noise every 3 s): it is sensed up to about 0.6–0.7 × bip (bip 3: sensed at 2.0 mV, not at 2.5; bip 4: a few at 2.5, none
  at 3.0; bip 5: none at 3.5).
- Clinic: `incidental()`: half the patients whose case has no episodes of its own and no arrhythmia during the visit get
  one or two kinds of brief true episodes (1–4 each), chosen to match the patient (intact conduction, complete heart
  block, VVI, CRT). Their findings (atrial tachycardia, AHRE, NSVT) and steps (Holter, cardiologist, anticoagulation) are
  neutral; the answer key says they need no change.
- New cases: myoBip (bipolar, RV sensitivity 0.9 or 1.2 mV: dizzy with arm use; the fix is a value of at least 2.8–3.5 mV
  and no more than half the R wave of 9–13 mV, checked with the arm exercise); vviNsvt (VVIR in permanent AF after a heart
  attack: refer). crtAf uses the af-crt recording.
- Programmer: a single chamber device's episode strips have no atrial rows.
- The patient's answer to the arm exercise follows the bipolar noise too (dizzy while the RV sensitivity value is under
  0.7 × the noise).
- Checked in the browser: myoBip arm exercise at 0.9 mV: VS 13, VR 11 (noise, pauses); at 3.5 mV: VP only. vviNsvt and
  crtAf strips; incidental episodes on 4 of 6 routine patients (svt-chb, nsvt-chb, afs-chb).

## claude/pacemaker round 49: audit fixes (2026-12-18)

From a scripted run through every case and combination (load, interrogate, patient actions, sensing, impedance,
threshold, vector test, episodes, every drum, end and grade):
- Threshold test at the lowest output (0.1 V): the test no longer finishes on its own as "below the lowest output". It
  waits and asks "The lowest output. Capture lost, or kept down to here?", with a button "Capture kept at X V".
- The patient's symptom after a slow-rate episode (slow-sensing patients) now says "with a heart rate under 40/min",
  not "after 1 s without a heartbeat".
- Single-chamber (VVI) patients: the arm exercise and the cough threw an error (the check for a broken atrial lead
  looked for an atrial lead that is not there), so the patient never answered.
- Audit result: 93 scripted visits (all 43 cases, 38 combinations, 12 re-runs). After the fixes, no page errors, no NaN
  or undefined text, every drum shows the programmed value, the thresholds found match the true ones. Not tested by the
  script: the fixes themselves (it ends each visit without correcting the problem, so only the "left unfixed" grades run).
- **More combinations** (the author: "add more combinations"): 18 hand-picked pairs among 8 cases become 144 pairs among
  39 cases (all but the four "nothing wrong" ones), generated from `OWN`. Each combinable case says which patients it fits (`fam`: `chb` dual chamber in AV block,
  `sss` dual chamber with the patient's own conduction, `*` any patient: the battery and wound cases, whose own goal is only
  "keep pacing" and is left to the other case; `own`: CRT, VVI, permanent AF, a dislodged atrial lead, swapped leads, only
  with a `*` case) and when (`phase` `early`: the first weeks after implant; `late`: years in). A pair is made when the
  families match, the phases do not clash (an early problem only with an early patient, and then not with a year of
  counters), and they own different parts: settings, a lead's properties or position, the battery, the wound, the counters
  (`diag`), premature beats, the own rate, how the atrium is sensed. Stored episodes (`eps`: muscle noise, atrial noise,
  far-field mode switches, short atrial runs, NSVT) are added to the other case's, spread over its days. The patient
  takes the earlier problem's months when one is early, the later otherwise. A battery or wound case's "pacing dependent"
  and "leads normal, nothing to reprogram" are dropped (they were about its own patient). Pairs with a battery or wound
  case are drawn at half weight. Left out on purpose: a tracked atrial tachycardia with an atrial sensing problem; two
  problems on one lead or one setting; anything early with a battery near replacement or a lead fracture.
  The developer console groups them: AV block (72), sinus node disease (42), CRT/VVI/AF/early lead problems (30).

## claude/pacemaker round 50: a reentrant VT circuit for ATP (2026-12-18)

First engine step of the ICD (the author: "Build the circuit"; plan in `docs/PACEMAKER_PLAN.md`, "ICD programmer").
Anti-tachycardia pacing only means something if the VT is a loop that paced beats can get into, so the engine has a new
VT kind next to the old one (the simulator's VT is unchanged: `node tools/arrhythmia.js` gives the same results).
- `startArrhythmia('vt', { circuit: true, cl, erpO, erpA, accP, cell })`: a reentrant circuit. It is abstract (not drawn
  in the voxels): it exits at one ventricular cell every cycle length. A wave from outside (a paced or conducted beat)
  that reaches the exit cell:
  - earlier than `vtcErpA` (0.62) × CL: the entrance is refractory, nothing happens;
  - from `erpO` × CL on: it enters the excitable gap and resets the circuit (entrainment: the VT goes on, one CL after);
  - between the two: it collides with the circuit's own wave and blocks: the VT ends;
  - in that window with the last ventricular pulse faster than `vtcAccFrac` (0.70) × CL: a share `vtcAccP` (25%) speeds
    the circuit up instead (× 0.8; under 230 ms it becomes VF). The rest of that train then only entrains the faster VT,
    which outlasts the train.
  - `erpO` is drawn per episode between 0.78 and 0.94 (patients differ; a case can set its own) and varies ±3% beat to
    beat (`vtcJitter`). Events are logged in `sim.vtcLog`.
- `shock({ energy })`: an ICD shock can fail. Success follows a logistic curve on energy − `dft` (12 J; VT at a third),
  width 3 J: 20 J works about 94% of the time for VF, 40 J almost always. Returns true when it worked. A shock with no
  energy (the simulator's button) always works, as before.
- `pace()` records the last ventricular pulse interval (`lastPaceIv`) for the acceleration rule.
- `tools/atpcheck.js`: Burst, Ramp and Scan (8 pulses from the RV apex, first at 84% of the CL, 10 ms steps, minimum
  200 ms) on the app's heart, 3 sequences, against circuit VTs. With 12 episodes per scheme (gap drawn per episode):
  - VT 167/min and 200/min: Burst ended 9/12 on the first sequence and 3 never; Ramp 12/12 on the first; Scan 12/12
    (9 on the first, others on the second or third). None sped up.
  - An aggressive burst at 62%: 9/12 ended, 3 sped up (to 288 ms).
  Close to what ICD trials report (a burst ends roughly 70–75% of fast VTs, acceleration a few per cent with usual
  settings, more with aggressive ones).
- Not yet: the device's detection, zones and therapies, the Tachy tab, the clinic's ICD cases (next rounds).

## claude/pacemaker round 51: ATP and shocks less reliable; the simulator's VT and torsades (2026-12-18)

The author: "Our ramp, burst, and shock work too well. We also need ... this random gap and re-entry VT, and torsades in
the simulator". Round 50's circuit ended almost every VT with a ramp, and every shock worked.
- The circuit's window is now narrow and drawn per episode: the excitable gap 15–30% of the cycle (from `vtcErpOMin`
  0.82–`vtcErpOMax` 0.96 minus a window `vtcWinMin` 0.08–0.16; 2% lower at 240/min), and a paced wave in the window
  ends the VT only with the episode's chance `pEnd` (0.2–0.5), otherwise it resets it. A burst puts many pulses at one
  timing (many tries when the timing fits); a ramp sweeps past the window in one or two pulses. A conducted (not paced)
  wave only resets the circuit. Acceleration: a non-ending paced entry speeds the VT up with the chance
  0.004 + (0.72 − pulse interval / CL) when positive.
- `tools/atpcheck.js` now times the first pulse from the VT beat at the RV lead and reports the first sequence and
  within three. 40 episodes each:

  | VT | Burst 1st / ≤3 | Ramp 1st / ≤3 | Scan 1st / ≤3 |
  |---|---|---|---|
  | 167/min | 80% / 85% | 75% / 90% | 80% / 90% |
  | 214/min | 75% / 80% | 60% / 80% | 75% / 95% |

  (Before the acceleration base was lowered from 0.01: sped up 1–4 of 40. Trials: PainFREE Rx II, one burst ends 72% of
  fast VTs; PITAGORA, burst 75% vs ramp 54%; acceleration a few per cent.)
- Shocks: the patient's defibrillation threshold is drawn once (10–26 J, `sim.dftJ` to set it), logistic width 7 J. First
  shocks that work, averaged over patients: 20 J 57%, 30 J 83%, 35 J 91%, 40 J 95% (trials: 83–93% at the maximum). VT at
  a third of the threshold. The simulator's Shock button (no energy) still always works.
- The simulator's VT (Rhythm menu, links, the course's unit 6) is the circuit VT: the same ECG, but pacing can now reset
  or end it, and a conducted capture beat resets it.
- Torsades in runs (`startArrhythmia('tdp', { runs: true })`, the simulator and unit 6): each run lasts 3–12 s and stops by
  itself; after 2.5–6 s of the patient's own rhythm the next run starts, until a shock or another rhythm. 3% of runs turn
  into VF (the simulator's description already said "runs often stop on their own and recur; it can degenerate into
  VF"). Paced beats do not stop torsades or VF. Training's torsades strips are unchanged (no runs).
- Checks: `node tools/arrhythmia.js` unchanged; devicecheck 16/16; simulator with `#a=tdp` and `#a=vt`, no errors.

## claude/pacemaker round 52: ICD detection and therapies in the device (2026-12-18)

The author: "Yes, start" (the ICD's detection and therapies, after the circuit). `src/device.js`, no programmer screens yet.
- A device with `icd` in its settings is an ICD (`Device.ICD_NOMINAL`, the author's defaults: VT-1 from 160/min, 30
  intervals, Burst ×3, Ramp ×2, 30/40/40 J; VT-2 from 185/min, 24, Burst ×1, Scan ×2, 35/40/40 J; VF from 220/min, 18 of
  24, ATP while charging, 6 × 40 J; ATP pulses 8, Burst 84%, Ramp and Scan 81%, 10 ms steps, minimum 220/200 ms; SVT limit
  200/min stored for the discriminators, not used yet). `tachy`: on / monitor / off; each zone on / monitor / off.
- Sensing: the ventricular channel's threshold adjusts itself (half the last R wave after blanking, decaying with 400 ms
  to the 0.3 mV floor; after a pulse from 6 mV), as ICDs do: VF is sensed, T waves are not (sinus 70 and 150: nothing
  detected). Each sensed beat is labelled TS (a VT zone interval) or FS (the VF zone).
- Detection: VT zones, consecutive intervals faster than the lowest active zone (the zone from the mean of the last 4)
  reaching its count; VF, x of the last y. After a therapy, redetection on new beats only: 12 intervals (VT), 12 of 16
  (VF). An episode ends after 8 slow intervals (sensed or paced).
- Therapies: the zone's list in order; no ATP after a shock in the same episode. ATP: the pulses timed from the VT's
  cycle (mean of the last 4), the first that long after the last sensed beat, at the ATP output (8 V, 1.5 ms, the RV
  lead), marked TP. Shocks: charge 1.5 s + 150 ms per J (40 J 7.5 s); at the end of the charge the tachycardia must still
  be there (at least 3 beats in the last 1.5 s, all but one fast): then the shock goes on the next sensed beat (2 s at
  most), `sim.shock({ energy })`, marked CD; otherwise the charge is aborted (CE "aborted"). VF zone: one burst at 88%
  while charging when the cycle is 240 ms or longer.
- Markers TD/FD (detection, with the zone), TP, CE, CD, END, RX-END (therapies used up). Episodes in
  `dev.icdEpisodes` (zone, cycle, each therapy with its result and charge time) and in `drain().icd`.
- `tools/icdcheck.js`: 10 scenarios, 10 pass (sinus; sinus tachycardia; VT-1 ended by the first burst, detected at
  10.5 s; VT-1 where ATP never works: 3 bursts, 2 ramps, 30 J; VT-2 at 6.5 s; VF shocked after 7.5 s; VF with a high
  threshold, shocks repeated; monitor only; VT that stops while charging, shock aborted; torsades in runs: runs that stop
  while charging abort the shock, no charge started between runs). Found and fixed on the way: the confirmation read
  the VT's old beats and shocked a rhythm that had stopped; redetection after an aborted charge read old VF intervals
  and charged again in sinus rhythm; ATP while charging was given at sinus intervals; a burst while charging took the
  shock's result in the episode.
- devicecheck 16/16 (pacemakers unchanged).

## claude/pacemaker round 53: the programmer's Tachy tab; an ICD in the Devices tab (2026-12-18)

The author: "Build Tachy tab" (the mock-up of 2026-12-18, docs/PACEMAKER_PLAN.md "ICD programmer").
- Devices tab: the ICD card is live (single chamber, RV apex, VVI 40, the zones and therapies of `ICD_NOMINAL`); it is
  called "ICD", not "ICD pacemaker", in the programmer's header, the generator's label and its popup.
- Programmer, Parameters: for an ICD a Brady | Tachy switch at the top. Brady is the pacemaker's screen as before.
  Tachy, as in the mock-up:
  - Therapies on / Monitor only / Off; when not on, a badge in the programmer header on every screen ("Monitor only",
    "Tachy therapies off").
  - The zone graph (100–300/min, ms below): drag an edge (5/min steps, at least 10/min between zones, VT-1 120–280),
    arrow keys on a focused edge; tap a zone for its panel. A handle is grabbed at its number or a narrow strip along its
    line, so a narrow zone can still be tapped (found in the browser check: a 33 px zone was covered by the handles).
    Drawn on it: the discriminators' reach, the patient's fastest own rate counted this session and the device's
    upper tracking or sensor rate (dashed), the stored episodes as dots (treated / not treated). Warnings when those
    rates reach VT-1, or the SVT limit is below VT-2.
  - Zone panel: On / Monitor only / Off; starts at, intervals to detect and to redetect (VF: x of y, ATP while
    charging); therapies in order: an ATP line opens in a darker block with the zone's colour at its edge (Burst / Ramp
    / Scan, pulses, coupling %, decrement except Burst, sequences, minimum interval), a shock's energy is tapped (20–40
    J); x removes a therapy with Undo; + ATP (VT zones), + Shock (up to 6). Every value is set by the scroll wheel.
  - Discriminators: SVT limit, Sudden onset, R-R stability, A>V count (devices with an atrial lead), Morphology,
    Sustained rate time-out, each on/off with its value. Stored in `icd.disc`; a note says they are not yet used by
    detection.
  - Changes wait in amber with the usual Program / Undo bar (the count is the number of changed values; a removed or
    added therapy counts once); Program sends the whole ICD setting. The session report logs them as `tachy: [paths]`.
- Checks: browser, desktop 1440×900 (add the ICD, open the programmer, Tachy, drag VT-1 160→175, open VT-1, expand
  ATP, remove a shock, Monitor only, Program: the device's feed then reports monitor only; no page errors); iPhone 13
  (Tachy screen and the VT-2 panel, no horizontal overflow). devicecheck 16/16; icdcheck unchanged.

## claude/pacemaker round 54: close zone edges readable and tappable (2026-12-18)

The author: "With the lines close to each other, it becomes very difficult to tap, and the numbers are covering each
other." Measured: the 100–300/min axis gave about 1.5 px per /min on a phone (3 px on desktop), so two edges at the
10/min minimum were 15 px apart under 42 px number pills. The four agreed changes:
1. The axis is 120–280/min (the zones' own range): about 25% more width per zone.
2. The number pills drop to a second (or third) row when they would overlap, with the edge's line running down to them.
3. The pill is the only drag handle (a 48 × 34 target); the lines no longer take touches.
4. A zone narrower than 44 px has its name as a tag above the graph (spread so tags do not overlap, a short line to the
   zone), and tapping it opens the zone.
Also: the patient's rates are drawn only when on the axis (a fastest own rate of 80 had its label run off the left
edge); the legend still names them. Browser check, desktop and iPhone 13: VT-1 dragged to 175, VF to 195 (edges
175/185/195): no pills overlap, the VT-2 tag opens the VT-2 panel, no page errors.

## claude/pacemaker round 55: ICD Summary and Episodes (2026-12-18)

The author asked for the ICD's Summary and Episodes, as planned in docs/PACEMAKER_PLAN.md "ICD programmer".

- **Summary order for an ICD:** tachy episodes, then leads, then device (battery, last charge, mode, rates). A pacemaker's Summary is unchanged.
- **Tachy episodes:** one row per zone (VF, VT-2, VT-1) with its count and "n treated · n monitored · n ended before therapy". Zones with no episodes are hidden. A "Non-sustained (VHR)" row counts the high-rate runs below detection; a VHR run that overlaps an ICD episode (from 15 s before its detection) is counted only as the ICD episode.
- **Therapies box:** ATP given and successful, shocks given and successful, lifetime shocks (`set.history.shocks` plus today's). Lines with zero are hidden. A therapy is successful when it is the last one given before the episode ends (device.js `endEpisode`).
- **Shock impedance:** a row in the leads table, tapped to run a painless test pulse (1.5 s, the result with "normal (20–100 Ω)"). The value is `set.hvImp` from a case, else 40–75 Ω per device; the last visit's is `history.hv` or the same ± 4.
- **Last charge:** the last charge today (time and energy), else `history.charge`, else a capacitor reform at 40 J (7.6 s).
- **Episodes screen (per zone):** newest first. Each episode shows its therapies as chips (the successful one green and ticked, an aborted charge dimmed), its cycle length and rate, its duration and the outcome ("Terminated by Scan", "Monitored: therapy withheld", "Ended before a therapy", "Ongoing"). Tapping it opens 6 s EGM clips: the detection (4 s before), each ATP sequence (from 1.5 s before), each shock and each aborted charge (3 s either side). A dashed line marks each event, and a shock also has a solid line through the strip. Clips are taken from the programmer's 32 s buffer as they pass (`icdFeed`, `st.clips`, keyed by the episode's start).
- **Markers:** the ICD's markers (TP, TD/FD, CE, CD, END, RX-END) now sit under the RV EGM. Before, they went in the atrial marker row. Detection, charge end, shock and end are amber and named at the top of the RV EGM ("TD VT-2", "CD 40 J"), stacked when close, so they no longer cover the beat's own TS/FS label. This applies to the live EGM and the clips.
- **Report:** titled ICD follow-up, with the shock impedance, each zone's episodes, ATP and shocks, and the last charge.

**Checks**
- Browser (desktop 1440×900 and iPhone 13): a VT at 320 ms gave a VT-2 episode, Burst 1 failed and Scan 1 terminated it, with clips for detection, Burst and Scan. VF gave one 40 J shock and its clip. The HV test reads 40 Ω (normal). No overflow, no errors.
- devicecheck 16/16, icdcheck 10/10, parse check clean.

## claude/pacemaker round 56: the discriminators in detection; Summary rows on one line (2026-12-18)

The author asked for each tachy episode row on one line (same colours and font), "No tachy episodes monitored" when every row
is hidden, and then the discriminators.

- **Summary:** a zone row reads "● VT-1   1 treated · 1 withheld   1" on one line (`tr.one`). The VHR row is "Non-sustained (VHR)" alone. With no rows: "No tachy episodes monitored". The Therapies box adds "Withheld (SVT)".
- **Discriminators (device.js `discVerdict`, `discriminate`, `icdMorph`; constants `DISC`):**
  - When they apply: in a VT zone below the SVT limit, at the first detection (not at redetection after a therapy). Therapy is withheld when any one that is on says SVT.
  - **Onset:** the mean of the first 4 fast intervals as a % of the 4 before them. Above the setting (75%) means a gradual rise.
  - **Stability:** the mean change between successive intervals over the last 12. Above the setting (40 ms) means unstable.
  - **Morphology:** each sensed beat's RV EGM (30 ms before to 50 ms after its peak, shifted ±8 ms for the best fit), scaled to its own peak, is compared with a template. The template is averaged from beats slower than 100/min outside episodes and needs 3 beats. Match = 100 × (1 − Σ|beat − template| / Σ|template|). SVT when 6 of the last 8 beats match the setting (70%) or more.
  - **A>V:** not used. It needs an atrial lead, and its row stays hidden on this single-chamber ICD.
  - **Withheld:** the episode is stored as an SVT (`svt`, `disc` with each reading, marker "SVT withheld"). The discriminators are re-checked each beat, so a VT that starts during it is treated. The time-out (off by default), when on, ends the withholding after its minutes (`timeout`, `td`). The episode ends after 8 slow intervals with the result "withheld".
  - A treated episode keeps the readings at its detection too.
- **Programmer:**
  - The episodes list shows an SVT chip, "SVT: therapy withheld", and the readings ("Onset 40% · Stability 2 ms · Morphology 8/8 match"), with the ones that said SVT in amber.
  - The clips start with "SVT: therapy withheld", plus "VT detected" when it was treated later.
  - The Tachy tab's note now says how the discriminators are used.
- **What they read on the app's heart** (`node tools/disccheck.js`, 7 of 7):

| Rhythm | Onset | Stability | Morphology | Result |
|---|---|---|---|---|
| Sinus rising gradually to 180/min | 96% (gradual) | 0 ms | 8/8, 88% | withheld |
| Atrial tachycardia, sudden 180/min | 42% | 0 ms | 8/8, 90% | withheld (morphology) |
| AF, fast response ~175/min (VT-1 from 150) | 88% (gradual) | 20 ms | 8/8, 93% | withheld |
| Flutter 2:1 145/min (VT-1 from 140) | 60% | 2 ms | 8/8, 92% | withheld (morphology) |
| Same flutter, morphology off | 60% | 4 ms | – | treated: repeated bursts (inappropriate) |
| VT 167/min and 188/min | 47%, 42% | 0 ms | 0/8, 0% | treated |
| AF with a 1 min time-out | | | | withheld, then treated |

  - Fast AF in this model is not very irregular (20 ms), so stability alone would miss it; morphology catches it.
  - Flutter 2:1 (145/min) and the AF setting's default response stay below the nominal VT-1 zone (160), so they need a lower VT-1 edge to be detected at all.

**Checks**
- disccheck 7/7, icdcheck 10/10, devicecheck 16/16.
- Browser: a sudden sinus rate of 180/min was withheld, with no errors and no overflow (desktop and iPhone 13).

## claude/pacemaker round 57: Summary layout, End session in the tab bar, one VHR episode for a hovering rate (2026-12-18)

The author's notes on round 56:
- **The Therapies box:** not needed; removed from the Summary. Every attempt stays saved in its episode: failed ATP and shocks as plain chips, the successful one green and ticked, aborted charges dimmed. The report keeps the ATP and shock totals.
- **Device information on top:** the ICD's Summary is again device, then tachy episodes, then leads. The charge time sits beside the battery ("10.5 y  charge 7.6 s"), and the AF burden slot is kept as before.
- **End session:** a small button at the right of the tab bar (Summary, Diagnostics, Parameters), for every device. It opens a sheet with "Export report and end", "End session" and "Cancel". Changes not yet programmed still ask first (`endSession`). The Export report / End session row at the foot of the Summary is gone.
- **"A continuous AF at 180 recorded a few VHR events; I expected a single episode, withheld by the SVT discriminators."** Measured on the app's heart (60 s each):

  | AF setting | Mean ventricular rate | Intervals faster than 160/min | Longest run (detection needs 30) |
  |---|---|---|---|
  | 150 | 144/min | 58% | 7 |
  | 180 | 160/min | 66% | 13 |
  | 210 | 169/min | 75% | 22 |

  - So the AF never met VT detection: the counter restarts at each interval slower than the zone, as in real ICDs. No ICD episode was stored, and the discriminators never ran; that part was correct.
  - The VHR log split the run because its 8-beat mean kept dipping under 160/min.
  - Fix (programmer `episodes`): a high-rate episode (VHR or AHR) ends only after 8 beats in a row below the rate, timed from the first of them. A run starting within 20 s of the last one's end continues it. The same AF is now one VHR episode (45 s in the browser: 1, before: 3).
  - The ICD's VHR row is named "High ventricular rate (VHR)", and the note reads "Tap a row".
  - Also seen: the simulator's AF ventricular-rate setting runs about 20/min under its number at fast settings (180 gives a mean of 160). Not changed here.

**Checks**
- devicecheck 16/16, icdcheck 10/10.
- Browser (desktop 1440×900, iPhone 13): AF set to 180 for 45 s gave one VHR episode; the End session sheet works; no overflow, no errors.

## claude/pacemaker round 58: AF's ventricular rate meets its setting; withheld rhythms re-checked each beat (2026-12-18)

The author asked whether the new VT start is in the simulator and whether it gives more VT shapes, and to fix the AF rate gap.

- **VT:** the simulator's VT (Rhythm menu, tutorial unit 6) has used the re-entry circuit since round 51 (`circuit: true`). That circuit changes how VT answers pacing and shocks, not its shape. The QRS shape comes from the exit site, and the Rhythm menu always starts from the same one: the first LV lateral epicardial cell at mid height (app.js, `phi < −2.2`, `zuvc` 0.35–0.45). So it gives no new shapes. A choice of exit sites is proposed to the author.
- **AF rate:** measured by counting every beat for 60 s on the app's heart. My first measure averaged only the last seconds of the engine's beat log, which is capped; it was replaced.
  - Before:
    - 150 wandered from 129 to 152/min with the correction still drifting after a minute;
    - 180 gave 160–168;
    - above that the correction hit its floor of 0.3, so the AV node's random extra delay (`afAvnTopJitter`) capped the rate.
  - Changes (engine.js, the AF gate at the AV node):
    - the correction follows the running mean of the intervals (`afRrAvg` 0.15) and steers the arithmetic mean to the setting;
    - stronger correction (`afRrGain` 0.06 → 0.15);
    - floor `afSMin` 0.05;
    - the node's refractoriness falls faster at fast settings (`afAvnRvrExp` 2 → 2.5);
    - its random extra delay falls faster above 100/min (`afJitterExp` 1.5).
  - After (whole minute, seeds 3 and 4):

    | Setting | Result | Beat-to-beat spread |
    |---|---|---|
    | 50 | 47–56/min | |
    | 80 | ~78 | |
    | 100 | ~98 | |
    | 120 | ~118 | ±32% |
    | 140 | ~139 | ±31% |
    | 160 | ~162 | ±18% |
    | 170 | ~170 | ±14% |
    | 180 | 174–177 | ±10% |

    The default AF (no setting, 110/min) is unchanged: 100–117, ±30%. The response is less irregular at the fastest settings, as in real AF with a rapid response.
  - Before/after lead II strips, 10 s after 30 s of AF: 180 gave 168/min before and 180/min after.
- **The withheld state** (device.js `icdBeat`): while a rhythm is withheld as SVT, the discriminators are now re-checked at every beat whose last-4 mean is in a VT zone. Before, they waited for another 30 fast beats in a row, which irregular AF rarely gives, so the time-out was hardly ever checked.
- **disccheck:** the AF cases now use the setting of 180 with the nominal zones. AF at 180 reaches detection (30 fast beats in a row) at 32 s and is withheld by morphology (8/8 match, 91%). With a 1 min time-out it is treated after the minute (test lengthened to 120 s).

**Checks**
- arrhythmia.js: only AF's 6 s default-rate line changed (103 → 91/min on 9–10 beats; over 60 s the default is unchanged).
- reader 55/57 (unchanged).
- disccheck 8/8, icdcheck 10/10, devicecheck 16/16, parse check clean.
- Browser: AF at 180 with the ICD for 60 s gave one VHR episode, no detection yet (detection depends on a run of 30), no errors.

## claude/pacemaker round 59

VT exit sites and scar-related VT (the author: "do they all look the same? consider more VT exit sites"; "use the new VT
model in training").
- Before: every VT exited from one LV lateral mid epicardial cell (one shape); R on T only started VF (acute ischaemia,
  0.1–48 h); a healed infarct started nothing.
- Engine: `VT_EXITS` (exported), eight named endocardial exit sites measured on the app's heart with `tools/vtsites.js`:
  inferior-basal LV (RBBB-like, ~−90°, positive concordance), lateral LV (RBBB-like, ~−125°), anterolateral LV (RBBB-like,
  ~+150°), LV apex (RBBB-like, ~−105°, negative V3–V6), LV septum (LBBB-like, ~−35°), anterior-basal septum / LV outflow
  (LBBB-like, ~+80°), RVOT (LBBB-like, ~+95°, transition V4), RV apex (LBBB-like, ~−70°). `vtExitCell(key)`.
- Scar VT: `scarSubstrate()` (an occlusion, ischaemia time > `scarVtH` 48 h, scar present); a ventricular stimulus in the
  T-wave window then starts a reentrant (circuit) VT at a scar-border cell (`scarBorderCells`, `scarExitCell(u)`: LV
  endocardial cells next to the scar, off the septum and the very apex), CL `scarVtClMin–Max` 300–400 ms;
  `arrhythmia.exit` 'scar', trigger 'scar'. Acute ischaemia keeps R-on-T → VF. `tools/scarvt.js [sites] [hours]` checks it:
  mLAD, dLAD, pRCA, dRCA, pLCx and OM1 at 720 h all start VT whose shape follows the scar (anterior: LBBB-like inferior
  axis or apical superior; inferior: superior axis; lateral: RBBB-like); at 1 h, VF.
- Simulator: a "VT exit site" menu under the rhythm while VT runs (Auto: the scar border after a healed infarct,
  otherwise a named site at random; Scar border; the eight sites); the site in use is shown; share links `vx=`; Reset
  returns it to Auto. The VT info card adds one line on reading the exit site.
- Training: each VT item draws a named exit site (`rec.vx`), started as the same circuit VT; its link carries `vx=`. VT
  items carry no other findings, so no scar exit there. All eight sites build, key "VT". (The blind rhythm reader, a
  development read shown only in dev mode, reads some of them as SVT; the key comes from the engine.)
- Limitation: a proximal-RCA scar's inferior exits can give a QRS of 110–120 ms (the large scar leaves less muscle to
  activate).
- Checks: devicecheck 16/16, icdcheck 10/10, disccheck 8/8, parse check clean.

## claude/pacemaker round 60

S-ICD dropped from the device list (the author, 2026-12-18): its card is gone from the Devices tab and the plan; the
torso computation it needed is no longer planned.

## claude/pacemaker round 61

ICD clinic cases, batch 2: inappropriate shocks (the author: "start with batch 2").

**Stored ICD episodes.** A real ICD keeps, for every tachycardia since the last visit, the episode and the EGMs around the
detection and each therapy. `tools/clinic_icd.js` records them by running the real ICD (`src/device.js`) on the app's heart
and writes `src/clinic_icd.json` (shipped in the page as `#clinic-icd`, `/*__ICDEPS__*/`): at most four 6 s windows an
episode (detection, the first ATP sequence, the last two therapies), the EGMs at 1 kHz and lead II at 250 Hz, with the
device's markers. Six kinds: `af-shock`, `st-shock`, `fx-shock`, `myo-shock` (the inappropriate ones) and `vt-atp`,
`vf-shock` (appropriate, for batches 1 and 3). A clinic case asks for them with `diagFor(r, { icdEps: { kind, n, base } })`;
the programmer (`icdStored`, `icdPastClips`, `icdAll`) shows them beside today's own, dated, with their EGMs.

**The four cases** (single chamber ICD, `type: 'icd'`):
- `icdAf` — AF with a fast ventricular response, every discriminator off: ATP then a shock. Fix: morphology back on.
- `icdSinus` — the first VT zone at 140–145/min, inside the patient's exertional sinus rates: ATP then shocks on the
  stairs. Fix: the zone above 170/min.
- `icdFx` — an RV conductor fracture: make-break noise at intervals no heart can reach, pacing impedance up from ~600 Ω to
  2–3 kΩ. Fix: therapy off (or monitor) and an urgent lead replacement.
- `icdMyo` — pectoral myopotentials on unipolar RV sensing, shocked while lifting; the arm provocation reproduces it. Fix:
  bipolar RV sensing (therapy must stay on).
New findings (`inapp`, `discOff`, `vtSlow`, `afFast`, `sinusTachy`, `rxOk`) and steps (`rateMeds`, `referIcd`, `reassure`).

Also: `icdCfg` in `src/app.js` merges a case's partial ICD settings into the nominal ones (zones by position, the
discriminators key by key), the clinic knows the `icd` type (patient card, incidental episodes), and the ICD cases skip the
atrial threshold.

**Not built:** T-wave oversensing. The device's auto-adjusting threshold never falls below the T wave in this model (tried
with a small R wave, a lower sensitivity floor and hyperkalaemia's tall T), so that case needs a device change first.

Checks: devicecheck 16/16, icdcheck 10/10, disccheck 8/8, parse check clean; a full visit of each case played through in
Chromium (stored episodes, EGMs, findings, grading).

## claude/pacemaker round 62

ICD clinic cases, batches 1 and 3: appropriate therapy, the dual chamber ICD and the CRT-D, and the A>V discriminator.

**Two new device types.** `icdDual` (Dual chamber ICD: atrial and RV defibrillation leads) and `crtd` (CRT-D: atrial, RV
and LV leads) join the Devices tab (`DEV_TYPES`, `DEV_CARDS`, `isIcd`); the programmer no longer calls any of them a
"pacemaker", and `devCfg` gives every ICD type the nominal zones through `icdCfg`.

**The A>V discriminator** (`src/device.js`): with an atrial lead the device can compare the two chambers. `icdS.aT` keeps
every atrial event (refractory ones too); at detection, with at least nine atrial events in the last 6 s, `discVerdict`
reports `av = { a, v }` (both as rates) and calls it supraventricular when the atria lead by more than 20%, ventricular
when the ventricles do. V faster than A overrules every other discriminator (`out.svt = false`), which is what makes a VT
with dissociated atria treatable even when its beats are stable and look narrow. The episode line in the programmer now
prints `A 52 : V 171 /min` beside the other discriminators (italic when it was the one that said SVT).
`tools/disccheck.js` gained three dual chamber cases (fast AF withheld, VT with V>A treated, 1:1 flutter) — 11 of 11 pass.

**Batch 1 — appropriate therapy** (single chamber ICD). The device did its job; the commonest mistake is to change
something because a shock happened.
- `icdVt` — VT at 165–175/min ended by the first ATP burst, no shock. Nothing to reprogram.
- `icdVf` — one VF shocked at 40 J after a normal 7.5 s charge. Nothing to reprogram; the cardiologist for the cause.
- `icdAtp` — every ATP sequence failed, the shock ended it: the therapy order was right, more ATP only delays the shock.
- `icdMon` — a symptomatic slow VT in a monitor-only VT-1 zone: turn therapy on in that zone, ATP first.

**Batch 3 — the dual chamber ICD and the CRT-D** (the author: "cases for VT zones set too high and no therapy delivered
for dual chamber and biventricular devices").
- `icdDualVt` — VT at about 175/min, ATP ends it; the atrial channel shows A 52 : V 171, dissociated. Change nothing.
- `icdDualAf` — fast AF reaching the VT zones and correctly withheld (A faster than V, stable, matching morphology).
  Nothing was missed: treat the AF, leave the discriminators on.
- `icdDualZone` — VT zones programmed from 200–215/min in a patient whose VT runs at 165–185: no detected episodes at
  all, only high ventricular rate (VHR) counters with VT on their EGMs. Fix: VT-1 down to 160–170/min with ATP first.
- `crtdZone` — the same mistake on a CRT-D, with the resynchronisation side working normally and biventricular pacing
  lost while the VT runs. Fix: the zone down, the CRT settings unchanged.
New findings: `rxHeld`, `vtHigh`, `vtDiss`. Two more recorded episode kinds (`dvt-atp`, `daf-ok`) in
`src/clinic_icd.json`; the zone cases need no recording, because the device stored nothing — their evidence is the VHR
episodes (`vhr: { kind: 'nsvt' }`) and the rate histogram.

Checks: devicecheck 16/16, icdcheck 10/10, disccheck 11/11, parse check clean; every new case played through in Chromium
(episodes, EGMs, discriminator lines, grading).

## claude/pacemaker round 63

Pacing dependence at about 40%, and separate Brady and Tachy clinics (the author, 2026-12-18: "I would like pacing
dependency (escape < 30) in brady devices to be about 40%, which is what I'm experiencing in clinic. Separate the Tachy
clinic and the Brady clinic.").

**Before.** Only six cases could make a patient dependent (each with its own odds, 20–53%), so 2.8% of all clinic patients
were; four of those cases never credited the "pacing dependent" finding.

**Pacing dependence.** One rule for every pacemaker patient, `dependence()` in `newPatient`: a patient in complete AV block
(sinus or AF) is dependent with `DEP_P` = 0.8 — no junctional escape, and either no ventricular escape (half) or a slow one
at 20–28/min. Only complete block can be dependent (a patient with their own conduction never is), and those are about half
of the brady clinic, hence 80% of them. The finding `depend` ("no escape rhythm above 30/min") is credited, and the case's
explanation is corrected where it relied on an escape ("pauses until the escape rhythm" etc.) and ends with a sentence on
dependence. `routine` and `eri` decide it themselves with the same odds (`depSet`); `rvFx` and `vDislodge` keep their escape
(`noDep`): measured idle for 45 s, a dependent patient fainted from the fault itself in both, before the learner could do
anything (every other complete-block case was symptom-free when dependent, the arm and cough provocations included).
Measured: 39.7% of 1500 brady patients, 42.8% with combinations; the tachy clinic none.

**Two clinics.** The clinic's home has two buttons: Brady clinic (pacemakers: single, dual chamber, CRT-P) and Tachy clinic
(defibrillators: ICD, dual chamber ICD, CRT-D), each with its own rating (last 10 visits there) and its own "not one of the
last two cases". The 12 ICD cases carry `tachy: true`; combinations are all pacemaker patients, so only the brady clinic
offers them. Each visit is stored with its clinic (an older one counts as brady); the developer console lists the cases by
clinic. `ECGClinic.next(kind)` gives a new patient from one clinic (for checks).

Checks: devicecheck 16/16, parse check clean; 1500 patients per clinic sampled in Chromium (no page errors, no case in the
wrong clinic, every dependent patient with the finding and the sentence).

## claude/pacemaker round 64

Programmer fixes (the author, 2026-12-18).

- **Report box on tachy episodes.** An opened ICD episode has the same Report tick as the pacemaker episodes; the report
  prints each ticked episode with all its clips (detection and each therapy, the markers and the onset line), and is named
  "ICD report" on an ICD. Stored episodes from the same day now get distinct times, so ticking one does not tick another.
- **Hold to suppress pacing** is on the sensing test's set-up page only (ODO/OVO while held, the programmed mode back on
  release), no longer on the running test or its result.
- **Capture lost on any pulse of the step, not always the first.** Measured first: from the programmed output the test
  already reached the threshold after several steps, but the capture model was a hard cut-off, so capture was always lost on
  the very first pulse at the output below the threshold. Now near threshold capture is intermittent: during a threshold test
  (`set.capGrace`, `Device.captures`) the first 0–2 pulses at the first output below the threshold may still capture,
  always fewer than the pulses per step, so the step and the threshold found are unchanged (the grading accepts the true
  threshold up to one step above). Only coming down from capture; a lower output after that never captures. Normal pacing is
  unchanged (the setting exists only in the test's temporary program). Checked: routine seed 21 lost on the 2nd pulse at
  0.25 V (threshold 0.5), seed 4 on the 2nd pulse at 0.5 V (threshold 0.75).
- **Shock impedance** sits right under the pacing impedances in the Summary, in the RV column.
- **No atrial EGM row on a device without an atrial lead** (single chamber ICD and single chamber pacemaker): the live EGM
  panel drew an empty "A EGM off" row; the RV EGM and lead II now share the height. The stored episodes already had none.

Checks: devicecheck 16/16, icdcheck 10/10, disccheck 11/11, parse check clean; each change seen in Chromium (screenshots,
the report image).

## claude/pacemaker round 65

ICD episode lists, the patient's replies, and an audit of every stored EGM (the author, 2026-12-19).

- **Two ICD episode lists.** The summary's "Tachy episodes" is now "Therapies delivered" (by zone: the episodes with ATP or
  a shock given, "n by ATP · n with a shock") and "Monitored" (by what happened: SVT therapy withheld, charge aborted with
  no therapy, monitor zone, ended before therapy, in progress, and the VHR counts). Each row opens its episodes
  (`icdCat`, `ICDCAT`, `icdEpsRender` filtered by `st.sub.cat`); a monitored episode's line names its zone.
- **icdAtp showed no stored episodes.** `st.icdPast` (the stored ICD episodes) was never cleared for a new patient: after a
  case whose diagnostics had an empty `icdEps` (the VT-zone cases), every later ICD patient showed none, and after another
  ICD case it showed that patient's. Cleared in `checkRev` and keyed to the patient's diagnostics; checked with eight tachy
  patients in a row.
- **Arm exercise and cough replies follow the heart.** The reply was "dizzy" or "skipped beats" whenever the lead picked up
  noise, even with the patient's own rhythm underneath. Now it is measured: the longest gap between ventricular beats during
  the action and 1.5 s after it; 3 s or more is dizzy, a light-headed spell (the slow-rate status) says so, a gap over 1.5 s
  and 1.6 times the patient's usual interval is a skipped beat, otherwise "Nothing unusual." Audited on all 55 cases before
  and after (icdMyo, icdFx, aFx, rvFx, myoBip and myo changed).
- **daf-ok re-recorded** (same signals): the device keeps its last 400 markers, and 70 s of AF lost the atrial markers of
  the first 1.5–4 s of the strip. `tools/clinic_icd.js` now keeps every marker.
- The report note under an episode reads "Tick to print these EGMs in the report" until it is ticked.
- **Audit for review** (published as a review page with every strip): 30 ICD and 50 pacemaker episodes, 153 strips. To
  decide: the VT-below-zones runs are 3–4 s and two of three show 1:1 VA conduction (the case says A<V); myo-shock is
  bursty noise and #0 lacks its shock window; fx-shock #0/#2 and af-shock #1 have no delivered shock, so icdFx and icdAf
  can show no shock; "terminated by" a therapy for sinus tachycardia and AF; dvt-atp recorded in complete heart block with
  P waves lost in blanking; the three myo and three afx clips are one strip each; the eight shock-adjudication cases are
  single chamber (no atrial EGM). Combinations to drop: atrial undersensing with AHRE or mode switch off, two lead fractures.

## claude/pacemaker round 66

The author's decisions on the EGM review (2026-12-19).

- **Re-recorded ICD episodes** (`tools/clinic_icd.js`):
  - myo-shock: one continuous burst of muscle noise (`myoOn`, 11.8–12.5 s), one 40 J shock into it, the noise ending about
    a second later; the 4-window cap now keeps every delivered shock's window first.
  - af-shock and st-shock: no abrupt rate fall after the therapies (it read as a shock that worked). `ramp`: the rate drifts
    down out of the zone over 35–40 s; for AF it starts 5 s after the first shock, and a shock no longer ends the AF in the
    recording (it is restarted at once at the same rate), so several shocks per episode.
  - dvt-atp: the patient's own AV conduction before and after the VT, no VA conduction while it runs (`vaBlock`), PVAB 80 ms
    so every P wave is marked (A 66–78/min against V 171–182).
- **VT below the zones**: new VHR recordings (`tools/clinic_episodes.js`) of a VT at 164–176/min that stops by itself
  after 20–45 s, long enough that a correct VT-1 zone would have treated it: `vtl` (atria dissociated), `vtl-va` (1:1
  retrograde conduction, half the icdDualZone patients), `vtl-crt` (crtdZone). The symptoms ("up to half a minute") and the
  truth texts match; the finding is the new `vtSelf`, with `nsvt` neutral. The 1:1 AR markers are real retrograde atrial
  activations (one per VT beat in the heart), not oversensing.
- myo and afx: three different strips each (they were one strip three times).
- icdFx always includes its shock episode (`icdEps.must`).
- Pacing dependence: `DEP_P` 0.4, 20.1% of brady patients (1,500 generated).
- ICD combinations (`ICD_PAIRS`): an ICD scenario with one pacemaker problem, never two ICD scenarios: the battery cases
  with any ICD; a rising atrial threshold or small P waves with icdDualVt and icdDualZone; a rising atrial threshold with
  crtdZone. One tachy patient in four once three tachy visits are done, as for brady.
- Dropped from the combinations (the author): two lead fractures in one patient (rvFx + aFx, contrived) and small P waves
  with AHRE or mode switch off (a lead that misses the P waves would miss the AF too; `OWN.no`); 182 left.
- Measured for the author: the far-field R on the atrial channel is about 0.4 mV in every dual chamber patient (P 2.1 mV),
  inside the 150 ms PVAB and below the 0.5 mV sensitivity, so sensed only in the ffr case. Recording an episode live costs
  0.2 (sinus) to 1.1 s (VF) of computing per simulated second on this machine, more on a phone: left as stored recordings.

## claude/pacemaker round 67

The Devices purchase, and the biventricular QRS (2026-12-19).

- **Devices** (the author): a second store product, `devices` (`PRODUCTS` in `src/shell.html`). Free: the simulator and its
  programmer in the app, one Brady clinic visit a day (`FREE_BRADY`, counted when the visit starts, `store.free`). Locked:
  the Tachy clinic and further Brady visits; a "Devices" page in the clinic (`paywall()`), buy and restore through the shell
  as Training does. `site.json` "premium" switches it (the build writes `PREMIUM_LIVE` into `src/clinic.js`). The website
  shows no clinic and no programmer: `?prog`/`?clinic` only in the app, on raw.githack previews, local files, or with the
  author's preview `?devices=1` (a stand-in purchase on that browser; `?devices=0` off). The developer console and
  `?case=` links are not counted. Checked in Chromium (phone size): the free visit, the wall for Tachy and the second Brady
  visit, the stand-in unlock, and a website host with and without the preview.
- **Rhythm Devices Module** (the author, 2026-12-19): the purchase page laid out as Training's (logo, headline, the
  features as cards, price, buy, restore, Not now, what stays free), named "Rhythm Devices Module" and promoting the
  scenarios of each clinic, the visit itself, the grading and the simulator's programmer. The programmer is part of the
  purchase: in the simulator the Devices card's button reads "Programmer · Rhythm Devices" and opens the page
  (`openProgrammer`, `PROG_PREMIUM` written by the build; `?clinic#pay`, or the clinic module with `cmd: 'pay'`), and Back
  or "Not now" returns to the simulator. The clinic's own page keeps the programmer, since the free daily visit needs it.
  Then shortened (the author): no headline, five one-line cards, Restore and Not now as links; it fits an iPhone 13
  screen without scrolling, Safari's bars included (390×664).
- **Biventricular QRS** (measured, no change): on the CRT patient's heart (heart failure, LBBB, first-degree AV block,
  sinus 70, LV lead lateral vein), the ventricles' activation time: own LBBB 159 ms, RV only 189, LV only 183, BiV D1–M2
  simultaneous 154, LV first by 40 ms 165, RV first by 40 ms 183, BiV M3–P4 145, P4–RV 144. The same numbers in the
  app (Chromium, the programmer's settings applied live). The 12-lead changes with each: V1 turns positive with the LV
  first or LV only, negative with the RV first; lead I flips between the distal and proximal LV poles. The narrowing
  from the patient's own LBBB is small (5–15 ms; clinically often 20–40).

## claude/pacemaker round 68

Two ICD cases (T-wave oversensing; far-field R waves on the atrial channel), and the clinic play-through (2026-12-19).

- **ICD RV sensitivity** is now a setting: the ICD's sensing floor reads `vSens` (nominal 0.3 mV, the old fixed floor),
  so the programmer can raise it (0.3, 0.45, 0.6 … mV). The auto-adjusting threshold (half the last R, decaying) is
  unchanged. The simulator's ICD starts at 0.3. PVAB can now be programmed down to 20 ms.
- **T waves on the RV lead** (`leads.ventricle.twave {mv, w, from}`, `Device.tWave`): a bump 300 ms × √(RR/850) after
  each ventricular beat, grown with the heart rate from `from` (/min) to full 30/min higher, so a patient with small R
  waves counts the T only on exertion. Measured: at rest and walking (100–118/min) one count per beat; at 130–136/min
  each beat twice (85 events for 44 beats at 0.3 or 0.45 mV), 1:1 at 0.6 mV.
- **`icdTwos`** "ICD: shocked for T-wave oversensing" (Tachy clinic): VVI ICD, HCM, a shock on the rehab bike. R waves
  1.1–1.2 mV, RV sensitivity 0.3. The stored episode (`tw-shock`, recorded 3 seeds): sinus 130–136 counted double into
  the VF zone, one 40 J shock and an aborted charge, then the rate falls slowly. Findings: inappropriate therapy, T-wave
  oversensing. The fix: RV sensitivity 0.6 mV; 0.3–0.45 fails, ≥ 0.9 mV is harm (VF may be missed), tachy or VF therapy
  off is harm.
- **`icdFfrVt`** "Dual chamber ICD: VT treated late (far-field R)": atrial sensitivity 0.25 mV with PVAB 20 ms counts the
  far-field R (0.4–0.6 mV, 0–40 ms after the V sense), so in VT A ≥ V and the A>V discriminator calls it SVT
  (`dvt-ffr`, 3 seeds: ATP after 8.6 s and 12.7 s, or withheld until the VT stopped by itself). Finding: far-field R
  made VT look like SVT. The fix: PVAB 60–150 ms or atrial sensitivity 0.75–1.0 mV; turning the discriminator off fails,
  tachy therapy off is harm.
- Recorder (`tools/clinic_icd.js`): runs take `tw` (lead gain and T wave) and `aSens`; the slow rate fall after a shock
  works for any run with `ramp.afterShock`.
- **Play-through** (`tools/clinicplay.js`, the author: "run play-through, judge fairness of grading"): every case (2 seeds)
  and all 182 combinations (1 seed), 302 visits, in Chromium (10 min). For each: the case's goal on the settings as
  found, on each single programmable change (mode, rates, AV delays, PVARP, PVAB, sensitivities, polarities, outputs, LV
  vector and timing, ICD zones, discriminators) and on pairs of changes, and the best grade a perfect visit can reach.
  Every visit can reach 100 (the ddiBack pairs need three changes: DDD, mode switch on, the other fix). Cases with
  nothing to reprogram pass as found and mark harm only for unsafe changes (AAI in heart block, therapy off). Six goals
  judged unfair and changed: icdAf now also accepts stability on (the classic AF discriminator in a single chamber ICD);
  icdSinus accepts onset or morphology on (raising the zone stays the cleaner fix, said in the reason); icdDualZone and
  crtdZone fail VT-1 below 140/min (exertional sinus enters it); vviPms fails a lower rate under 40/min (the pauses come
  back); msOff fails AAI-DDD with mode switch still off (its DDD phase tracks AF); ffr (pacemaker) fails a PVAB over
  200 ms and icdFfrVt over 150 ms (real atrial beats blanked, AF undercounted). Test handles: `ECGClinic.open(id)`,
  `ECGClinic.pairs()`.

## claude/pacemaker round 69

The author's notes from testing the debug app (2026-12-19).

- **Hold to suppress pacing** acted as a plain button on the phone. In Chromium (desktop and a touch Pixel 7) it held; the
  likely cause on the phone: the button was redrawn under the finger and a long press can send a pointercancel. Now the
  button changes in place, and only lifting the finger or mouse (pointerup, touchend, touchcancel, mouseup, blur)
  releases it; a pointercancel no longer does.
- **End session:** "Export report" only exports (the session stays); End session is its own button.
- **Tachy parameters:** no master "Therapies on / Monitor only / Off"; each zone's own switch. The badge on every screen
  reads Tachy therapies off (every zone off), Monitor only (none treating) or VF therapy off. The grading: `vfOff` (the
  VF zone not treating: harm, as therapy off was) and `txOff` (no zone treating: icdFx's fix), both still reading an
  older setting's `tachy`.
- **Clinic home:** no "Patients seen" card (each clinic's card has its count).
- **Scroll:** Summary, Diagnostics and each Parameters page (Brady, Tachy) come back where they were left (`st.scr`,
  kept as the page scrolls; restored on a tab, a Back, the end of a test, reopening); a new interrogation opens them at
  the top. Checked: Summary at 300 px, Parameters, Summary again at 300.
- **Atrial episodes on ICDs:** a dual chamber ICD or CRT-D lists High atrial rate (AHR) and Mode switch under Monitored
  (they were detected but the ICD Summary never showed them). icdDualAf's memory now holds its AF (8–15 episodes, one of
  2–6 days: burden about 1–5%; it had none, 0%). An event both AHR and VHR is now a VHR episode only: no AHR during a
  VHR, and a VHR starting during an AHR replaces it (it was the other way round).
- **Programmer mode:** the dual chamber ICD and the CRT-D had no mode list, so their mode could not be changed (in the
  simulator and the clinic). Now: DDD(R), AAI(R)-DDD(R) (dual ICD only), DDI(R), VDD, VVI(R); no asynchronous modes.
- **Shock coil:** an ICD's RV lead shows its coil in yellow (about 5 cm, from 14 mm behind the tip) and a yellow band
  where it leaves the header (a high-voltage lead).
- **EGM slowing in capture tests** (measured, no change yet): the simulation's cost grows with the heart rate, and a paced
  beat costs about 1.5 times a sinus beat: per simulated second on this machine, sinus 72 0.08–0.1 s, sinus 120 0.24 s,
  paced 120 0.36 s, paced 150 0.39–0.49 s. A phone 3–4 times slower falls behind real time at test rates. The page
  itself stays light (60 frames a second, a quarter of the main thread). Where the time goes (paced 150): activating cells
  30%, the EGM channels 13%, the 12-lead sums 24%, the step 10%.

## claude/pacemaker round 70

A private preview address (the author, 2026-12-19).

- `?key=<the author's word>` on any page (the simulator, Training, `/app/`) unlocks Training, the course and the Rhythm
  Devices Module on that browser, as if bought; `?key=0` turns it off (`src/previewkey.js`, put by the build at the top of
  both pages' first script and of the app shell's). Only the word's SHA-256 is in the code (salted `ecgstudio:`): reading
  the page's source does not give it away. It replaced `?premium=1` and `?devices=1`, which were easy to guess (both
  now do nothing). Checked in Chromium on a stand-in website address: the old switches, a wrong word and `?key=0` leave
  the website without the clinic; the word opens it, unlocked.

## claude/adoring-faraday-b281vx round 23: legend off, a short fibrosis message, middle-button pan (2026-12-15)

The author:
- The 3D view's **Legend** is off by default on every layout (was on for desktop); the toggle still turns it on.
- Choosing atrial fibrillation without fibrosis says only "Condition: Atrial fibrosis added".
- Desktop: the **middle mouse button** pans the heart, as the right button does (`OrbitControls.mouseButtons`); the wheel
  still zooms.
- Checked: desktop 1440×900 (legend hidden; middle drag pans; the AF message), iPhone 13 (legend hidden); built scripts
  parse.

## Round 71: the pacemaker and ICD module merged; stray screenshots removed (2026-12-19)

- `claude/pacemaker` merged (pull request 63; its rounds are the `claude/pacemaker round N` sections above).
- 18 test screenshots committed to the repository root on that branch (`dev_*.png`, `c_routine_phone_*.png`,
  `c_rvThr_phone_*.png`) removed; `.gitignore` now ignores `/*.png` so new ones at the root are not committed.

## Round 72: the old model retired; Training's answer-key self-test rerun (2026-12-21)

- `/app-oldmodel/` (the model live until Round 69) retired at the author's request: its pages and `src/variants/`
  (`oldmodel.json`, `torso_oldmodel.json`) removed; the address redirects to `/app/`, as `/app-48normalaxis/` does. The
  build's variant step stays, with no variants.
- The answer-key self-test (`tools/keyaudit_gen.js`, 4 × 60 items, seeds 62000–65000, two runs with the ischaemia focus;
  `tools/keyaudit_check.js`), the first since 2026-12-01 (escapes with partial AV blocks, the VT exit sites and the device
  module changed the engine since): 223 readable items of 240; 0 unlisted visible changes, 0 weak named leads, 1 unasked
  ischaemic finding with changes still visible. That one: AF with a planned proximal RCA hyperacute T that failed the
  T-shape test (magnitude and symmetry, `HYPER_SHAPE`), leaving T inversion in I, aVL, V5, V6 (to −3.8 mm in aVL) accepted
  as also true but nothing asked. The two hyperacute drops (T not taller than the heart's own; T not broad and symmetric)
  bypassed the "as is" rule; they now add the finding to `seenIsch` when ischaemic changes still show, so that ECG asks
  lateral T wave inversion. The 24 hyperacute items of the test rebuilt: only that key changed; the checker finds 0 of each
  kind. Hyperacute T asked in 7 of the 24 planned (0 of 9 on 2026-12-01).

## Round 73: leftover engine work (2026-12-22)

- **AVNRT rate**: the simulator's AVNRT followed the slider (156/min at a sinus 50, 207 at 130). The sinus drive now moves to 72
  while AVNRT runs (`startRhythm`, `rateHeld`, as for AVRT): 174/min at 50, 72 and 130 (browser), as in Training.
- **Flutter waves**: ~1 mm with no sawtooth. Each atrium alone: the left atrium draws the sawtooth (slowly down, sharply up in
  II, III, aVF); the right atrium's wave filled its notches. While flutter runs each atrial activation is weighted on the
  surface ECG only (`flutterRaGain` 0.2, `flutterLaGain` 2.5; `_ecgG`): II 1.4 → 2.4 mm, III 1.1 → 1.8, aVF 0.9 → 2.0; V1 stays
  0.8; I 1.1 → 1.7. The EGMs and the 3D view keep the cells' own voltage. Blind rhythm read of 12 variable-block strips:
  flutter in 8 (was 7), every one with a 4:1 pause; the 2:1/3:1 strips have no T–Q gap long enough for the reader
  (Training rebuilds those, `strictRead`).
- **Ventricular re-entry after a start from standstill**: 24 plain AF runs at 150–170/min: none. The remaining cause was an old
  LAD infarct (mid or proximal) started at 130/min or more, sinus or AF: the first beat out of standstill has the longest
  refractoriness, and the second broke up at the scar into a lasting VF-like rhythm (share links opening at a fast rate; Training
  rejected such strips). The first sinus cycles are now at least 600 ms (`sinusWarmN` 3, `sinusWarmCl`). Moving the slider to
  120–150 never did it.
- **Fast AF was misread in Training** (found on the way): at 130–170/min the reader took the rounded top of the previous T wave
  for the baseline: Q waves, ST depression and T inversion that are not there. 11 of 12 test items measured wrong; five wrong
  keys, e.g. an acute anterior STEMI keyed as Q waves and T inversion. `medianBeat` now takes the beats after a longer cycle in
  irregular fast rhythms, and `tools/reader.js` looks for the baseline after the previous T's known end (`baseGap`). The
  answer-key self-test cannot see this kind of error: it trusts the same measurement.
- **Hyperacute T**: the mid-LAD T is twice this heart's own (V3 10.5 mm, V4 9.0) but the key wanted 10 mm in two neighbouring chest
  leads. Now one at 10 mm and its neighbour at 8; the other conditions stay (1.4× the heart's own, broad, symmetric, no ST
  elevation). Asked in 13 of the 24 planned (was 7). A stronger K-ATP effect was tried and dropped: V4 +0.8 mm, and the ST rose.
- **Speed**: ~20% less time per simulated second paced at 150/min (408 → 329 ms), 14% at 90: no recovery formula for a
  neighbour already due sooner (`_activate`), a plateau shortcut in `egmSample`. Every sample of the 12 leads and the EGMs
  identical (checksums, also fast AF with an old infarct, fibrosis and a pathway). Lead II only while the programmer covers the
  screen was tried and dropped: 12% more, at the price of blank leads on return.
- **LBBB keyed as an infarct** (read by hand in the self-test's fast rhythms): an ischaemic finding under its criteria with LBBB
  still asked the visible ST elevation, LBBB's own in V1–V3 (the "as is" rule of 2026-12-01). Not with LBBB or WPW now. The 11
  LBBB combinations of both self-tests rebuilt: 2 keys changed (both wrong before), the STEMIs that meet Sgarbossa still asked.
- Checks: reader 55/57, scorecard 61/66, fullcheck iErr 1 / axErr 5.67 (unchanged), devicecheck 16/16, icdcheck 10/10, disccheck
  11/11; the answer-key self-test, 160 new items (seeds 72000–75000): 150 readable, 0 of each kind; pages at every size, no errors.

## Round 74: acute right heart strain (S1Q3T3) and pacemaker ECGs in Training (2026-12-22)

The author: "Build both into training, build the Acute right heart strain (S1Q3T3) into conditions as well. Accept answers such
as variations of pulmonary embolism and RV strain or cor pulmonale."

- **Engine**, `hypertrophyOptions({ rvs: true })`: RV wall 4 layers centred 0.6 rad (`rvThickPhiC`, width 0.8), `rvStrain` 3,
  `rvSourceGain` 0.7, RV action potential −40 ms. Read at 112/min: S in I 7.6 mm, Q in III 4.2 mm, T in III −3.4 mm, T inversion
  in V1–V3, axis +53°, QRS 78 ms, QTc 474 (Bazett). The model has no dilated RV, so its wall is thicker instead (visible in 3D).
  RVH takes precedence. The normal heart is untouched: reader 55/57, scorecard 61/66, fullcheck (iErr 1, axErr 5.67) identical.
- **Simulator**: Conditions → Chambers → "Acute right heart strain (S1Q3T3)" (`rvs`; found by PE, pulmonary embolism, cor
  pulmonale; links `s=rvs`); choosing it turns RVH off and the reverse. Learn entry and interpretation line.
- **Training, `rvs`** (id `rvstrain`): with sinus rhythm (four in five sinus tachycardia) or AF; asked when S in I ≥ 1.5 mm, Q in
  III ≥ 1.5 mm, inverted T in III and T inversion in two of V1–V3. Synonyms: PE and its variants, RV strain, cor pulmonale. The
  explanation says that it suggests PE and does not prove it. An RVH item accepts it as also true.
- **Training, pacemakers**: rhythms `paceA`, `paceV`, `paceAV`, `paceTrack` (P waves sensed, ventricle paced: V paced or dual chamber,
  both right), and the failures `paceNoCap`/`paceNoCapD`, `paceUnder` (sinus rhythm or V paced, both right), `paceOver`. Settings and
  lead faults are `Device.STRIPS` (`src/device.js`, now in Training's worker too): unipolar pulses for tall spikes;
  `leadProps.ventricle.capFx` = stretches without capture. The key is checked on the engine's own pulses and beats (`paceRead`);
  the paced QRS and its ST-T are neutral; no other abnormality is added. The Model button opens the same pacemaker
  (`pm=<strip>.<lower rate>`).
- **Fixed on the way** (`src/app.js`): the QT chip took the next P wave for the T at fast rates when the T in II is small (normal
  heart at 130/min: QTcF 549 → 411 ms; RVH at 110: 622 → 423); 13 other settings unchanged. A paced P wave is no longer
  read as left atrial enlargement.
- **Checked**: 24 pacemaker recipes (23 accepted; one oversensing recipe rejected by its own check), answer-key self-test on 70
  readable items (13 with S1Q3T3): 0 errors; devicecheck 16/16, icdcheck 10/10, disccheck 11/11; Training play-through of five new ECGs in the browser, desktop,
  phone and tablet views, 0 page errors.

## Round 75: audit of the Device clinic's cases and stored EGMs (2026-12-22)

The author: "I'd like to run another audit of the devices scenarios and egms." Every case, pair, answer and stored strip (86
pacemaker strips, 91 ICD windows) read against each other; the engine and the device are untouched.

- **VT zones graded too leniently** (`icdDualZone`, `crtdZone`): the stored VTs run at 164–177/min, but a first zone at up to 180
  passed. Now it must be 160 or lower, and the text says 150–155. The cases that need no change (`icdVt`, `icdAtp`, `icdDualVt`)
  now fail when VT-1 is raised above 165 (was 180–185), as their VT is at 167–182.
- **Lists match their strips**: a stored episode's listed rate and duration are now those of the strip it opens (`CLIPS`,
  `fitClips` in `src/clinic.js`, `clip.i`); before they were drawn at random (a "9 s, 224/min" run opened a 2 s strip at 180). The
  longest, the fastest and the most recent open different recordings. `tools/clinic_strips.js` checks the table.
- **Re-recorded** (`tools/clinic_episodes.js`, `tools/clinic_icd.js`): `nsvt-vvi` (patients in permanent AF showed P waves in lead
  II; now fibrillation), `flt`/`flt-chb` (the flutter broke up in the last second or the mode switch dropped out after 0.4 s; now
  regular to the end, PVAB 100 with 2:1 conduction), `afx` (the short noise bursts have their own strips, without a mode switch),
  `ffr` (the mode switch at the onset line), `myo`/`myob` (the onset at the noise, not a beat before it), `svt-chb` and `af-shock`
  (one patient "shocked for AF, not VT" had a real ventricular flutter at 412/min before the last shock; another patient, seed 12).
- **Incidental episodes only where that device could have stored them** (`noIncidental`, `benign`): none with a displaced, swapped,
  perforated or undersensing lead, with rate or pacing-delay cases whose strips use other settings, or in sinus rhythm with a VVI
  pacemaker; no atrial ones where the P waves are missed. Dropped pairs: small P waves or DDI with muscle noise; RV pacing, low rate
  or R wave undersensing with the SVT/NSVT cases; small P waves with the dual chamber ICD cases.
- **Seen, not changed**: a shock in fast AF can start a real ventricular flutter in the engine (one of five recordings).
- **Words**: ages that fit the story (`patient.ages`: weightlifting, stairs, lifting boxes, exercise bike), no "he/him" (sex is
  random), the VT "slow and well tolerated" yet "nearly killed them", several descriptions that did not match their EGMs, and a rising atrial
  threshold with an ICD, whose patient has no symptom of it (`inIcd`).
- **Checked**: 3688 generated patients (every case × 40, every pair × 8): ages, texts, and each episode's rate and duration
  against its strip, 0 problems; the play-through of 290 visits: every one can reach 100 except
  three pairs with a DDI pacemaker, which need three changes (the player tries two); devicecheck 16/16, icdcheck 10/10, disccheck
  11/11; the episode lists on a desktop and a phone, 0 page errors.

## Round 76: the isolated right ventricular infarct (2026-12-22)

The author: "Try the right ventricular infarct first." The proximal RCA already read right (1 h: V1 2.2, V2 1.5 mm, III > II). An
acute marginal (RV branch) occlusion did not: V1 0.8, V3 1.6, V4 1.8, III 1.6 mm, read as an inferior STEMI.

- **Cause**: by region, the RV strip beside the septum (which the LAD's RV branches supply in life) gave the V3–V4 and inferior
  elevation; the right-hand half alone gives V1 ≥ V2 > V3 > V4.
- **Tried, not used**: handing the strip to the LAD (`ladRvMm` 15–30): mid-LAD V4 6.4 → 12–15 mm. V1–V2 from the solved torso: V1
  smaller (0.8 → 0.5), V4 still the highest. A stronger RV injury alone: V4 grows with V1.
- **Used** (`occlusionAM`, this branch only; every other artery is untouched): RV within 40 mm of the LAD spared, the injury current ×1.8.
  At 1 h V1 1.9, V2 2.2, V3 1.6, V4 −0.3, III 1.1, I −0.9 mm; 24 h V1 1.1, V2 1.3; back to normal at 30 days, no Q waves.
- **Limit**: from ×2.3 the sinus beats stop at 130/min (×2.8 at rest). At ×1.8 every beat conducts at 72–175/min (normal heart), to 150 with
  RVH; in the acutely strained RV ×1.8 stopped them at 130, so it stays at ×1 there.
- **Reading**: V1–V2 elevation alone is called anteroseptal, the real-life trap. With ST up in III and down in I, "Possible right
  ventricular involvement" is added; III goes the other way in the septal perforator, left main and proximal to mid LAD occlusions
  (measured), and V4 is up from the mid LAD down. One sentence added to its Learn entry.
- **Checked**: reader 55/57 (acute marginal passes on V1–V2), scorecard 61/66, fullcheck iErr 1 / axErr 5.67, all as before.
- **Help**: the limitation about the acute marginal was no longer true; it now says there is no V4R lead.
- **The vessel redrawn** (the author: "redraw the acute marginal longer"): the engine's branch is a 2.5 cm stub beside the RCA, taken for
  part of it in Anterior. It is now drawn along the RV's acute margin towards the apex (`acuteMarginalCourse`, app.js), with its marker, label
  and tap points (`g3.corTap`). Drawing only: nodes, share links and territory are the engine's. Checked: a double-click or double-tap
  at five points along it occludes the same 1320 cells (desktop, phone); LAD and RCA taps as before; RVH, RV strain and LVH hearts.
  In the opening view (from above) it is still out of sight; with RVH a few mm near its start dip under the thicker wall.
- **Not done**: a V4R lead; the acute marginal in Training.

## Round 77: biventricular pacing narrows the QRS (2026-12-22)

The author: "Try the biventricular pacing QRS next." On the CRT patient's heart (heart failure, LBBB, first-degree AV block) biventricular
pacing narrowed the QRS by only 5–15 ms. Measured: the reported QRS matches the width visible on the 12 leads.

- **Cause** (the route to the last cell, traced): the LBBB wave reached the LV too early, 26 ms after the QRS onset, so the patient's own QRS
  was short. Biventricular pacing does not cross the septum, so a slow crossing widens LBBB alone.
- **Change**, heart failure only: `hfSeptalDelay` 15 ms where the wave passes from the right side (the RV and the right half of the septum) to
  the rest of the LV, right to left, above the apex (`hfSeptalApexZ` 0.3).
- **Tried**: a delay inside the septum only: no effect (the wave went round its edges). The apex included: RV pacing 193 → 208 ms and the
  inferior leads of a biventricular beat turned from negative to mixed; with the apex left out RV pacing stays 193 and they stay negative.
- **Result** (ventricular activation, `src/lv_qrs.json`): own LBBB 159 → 174 ms (178 as shown), RV pacing 189, LV only 170–184. Narrowing by
  simultaneous biventricular pacing, poles D1/M2/M3/P4: lateral 5/12/14/15 → 15/19/26/28; posterolateral 9/14/22/15 → 23/28/36/30; basal
  lateral 14–20 → 26–36; anterior −3–8 → 9–18; apical lateral −10–10 → 5–18.
- **Checked**: ECGs without heart failure are identical sample for sample (normal, LBBB); with it, normal, RBBB and LAFB keep their QRS widths.
  devicecheck 16/16; the eight CRT clinic cases can all reach 100. icdcheck and disccheck do not use heart failure.
- **App** (Chromium, PR 264 ms, lateral vein, tip): own 163 → 178 ms, CRT-P 158 → 163. The QTc of the own LBBB grows with it, 458 → 510 ms.
- **Not changed**: with a normal PR the own beat fuses with the pacing and the heading still reads left bundle branch block (as before); lead I
  stays small in LBBB.
- **CRT episodes re-recorded** (the author): `af-crt` and `vtl-crt` (`ONLY=af-crt,vtl-crt node tools/clinic_episodes.js`), three strips each;
  the episodes and mode switches are detected as before, the other 18 kinds are untouched, `tools/clinic_strips.js` matches.

## Round 78: hyperacute T of a proximal LAD occlusion (2026-12-22)

The author chose "early tall T waves in a proximal LAD blockage: they're still mostly too small".

- **Measured** (app's heart, 72/min, 15 min): T in V3/V4 9.3/7.5 mm proximal, 8.5/9.3 mid LAD (this heart's own 5.4/5.1). The key wants one
  chest lead at 10 mm and its neighbour at 8. V3 follows the septum, V4 the outer free wall.
- **Engine** (`ischEarlyLAD`, `_ischemicState`): LAD family only, full to 0.4 h and gone by 0.8 h: K-ATP shortening × 1.43, plateau fall × 0.4 (keeps
  the ST down), and in the free wall more shortening outside than inside (× 0.1 endocardium to × 1.1 epicardium). Now 11.2/10.0 proximal,
  9.8/11.4 mid; ST at J+40 about 2 mm in V3 (1.7 before). The mirror image grows too: T in III -2.8 → -4.8 mm. At 1 h every sampled lead
  equals the old engine's; the circumflex, RCA and left main are identical at 15 min too.
- **Tried and dropped**: the same gradient in the septum (V3 falls: its far side is the RV's); all arteries (circumflex ST at 15 min above
  its 1 h value, left main T 13 mm in III).
- **Reading** (`ischFindings`): one T inversion or small q ruled out "hyperacute", so 15 min of proximal LAD read "ST depression in II, III, aVF",
  and left main and proximal RCA "Infarct ..., age undetermined". In the first half hour (`early`, no muscle has died) Q waves and lost R
  waves are not read, and T inversion beside hyperacute T waves is called reciprocal. 1 h reads as before (LAD, RCA).
- **Library**: the hyperacute page's image and read redone (it read as an anterior STEMI; now "Hyperacute T waves in V2-V5").
- **Training**: the same planned ECGs, asked: proximal LAD 0 of 20 → 19 of 28, mid LAD 6 of 12 → 9 of 12 (the old engine's run was cut short).
  Misses: AF and other fast or irregular rhythms, two sinus ECGs just under the shape rule.
- Checks: reader 55/57, scorecard 61/66, fullcheck iErr 1 / axErr 5.67; answer-key self-test, 42 new ischaemia items: 0 of each kind; sinus at
  130-160/min (also LVH, RVH) and AF at 150 with an LAD occlusion at 15 min: no extra beats or re-entry.

## claude/festive-cori round 5: the App Store link on the website (2026-12-22)

- iOS 1.1.0 is on the App Store. The website's "get the app" places now know both stores. The unlock pages of Training, the
  course and the Device clinic use `ECGInApp.store()` (`src/inapp.js`): an iPhone or iPad gets the App Store, Android gets
  Google Play, a computer gets `/training`. `/training` has both buttons and is worded for iPhone and Android ("iOS app in
  development" removed); `llms.txt` and the header button's tooltip likewise.
- Checked on the built `app/training.html` with iPhone 13, Pixel 7 and desktop: the unlock button's label and address.
  The App Store build (261218.0430) has the course and Training, not the Rhythm Devices Module.
- `/training` shows the stores' official badges (`tools/promo_assets/badge-*.svg`, unaltered, copied to `training/img/` by
  `tools/learn_pages.py`), both 48 px high, Apple's first, with the trademark line in the footer.

## claude/festive-cori round 6: app version 1.2.0

- `app/package.json` (and the lock file) 1.1.0 → 1.2.0, the first release with the Rhythm Devices Module: 1.1.0 is already
  on the App Store. Android and iOS both take the number from there. Still needed before it is submitted: the `devices`
  purchase in App Store Connect, sent with the version, and a try on a real phone.

## claude/gracious-knuth-iadqwl round 2: the pacemaker plan's status line (2026-12-22)

- `docs/PACEMAKER_PLAN.md`: the status line said "phase 1 under way"; it now says the module is built and live (Round 71),
  what the website and the app each have, and that the S-ICD was dropped. The interface section no longer lists the S-ICD.

## claude/gracious-knuth-iadqwl round 3: the tutorial on the website's desktop layout (2026-12-22)

- The interactive tutorial (`src/tutorial.js`) is now offered on the website too, with a mouse in the desktop layout
  (`webDesktop()`: not in the app, `!isM()`, `pointer: fine`), on the first visit to the plain simulator (no query, no
  scenario hash); the app's phone tour is unchanged. Help → Tutorial shows on the desktop website (`src/template.html`).
- Seven steps: a welcome that offers the tour ("Not now" / "Take the tour"), turn the heart (drag, scroll), click for an
  ectopic beat, double-click the LAD, click the left bundle branch, **implant a pacemaker** (the author: complete heart
  block is set first so the dual chamber pacemaker visibly paces: "Atrial-sensed ventricular paced rhythm (DDD 60)"),
  the full-screen ECG; the end card points to the ECG library and the app. Mouse wording in `TEXT.*Web`.
- New tour hooks in `tourApi()` (`src/app.js`): `device`, `devicesOpen`, `devicesTab`, `devCard`, `openDevices`,
  `addDevice`.
- Checked in Chromium at 1440×900 and 1280×720 (every step by its Next button, no page errors).

## claude/gracious-knuth-iadqwl round 4: the app page shows the course, Training and the Rhythm Devices Module (2026-12-22)

- `/training` (`app_page()` in `tools/learn_pages.py`) rewritten: a hero and three feature sections (ECG course, Training,
  Rhythm Devices Module) and a closing call with the store badges. The author asked for images "more dynamic and eye
  catching, not just boring phones": each section has a "stage", the app's screens without phone frames, tilted in
  perspective and overlapping over a coloured glow, with two floating labels (a slow float; none with reduced motion).
  Phones: the stages stack under their text instead of being hidden.
- New screenshots (`tools/app_shots.js [training,course,devices]`): `course-teach` and `course-stemi` (lesson 12.1: the
  injury current; the occluded LAD's territory and the ST in V3), `devices-phone` (the programmer, dual chamber, complete
  heart block: AS → VP) and `devices-tablet` (a tablet held sideways, CRT-D, the programmer beside the 12-lead).
- `DEVICES_IN_STORES = False` in `tools/learn_pages.py` labels the module "In the next update" until app 1.2.0 is out;
  set it to True then and rebuild.
- Title, description and the structured data mention the Rhythm Devices Module. The page CSS is shared by every library
  page; the `/ecg/` pages were not rewritten here (dates only), so they keep the old app rules until their next rebuild.

## claude/gracious-knuth-iadqwl round 5: the pages' header links as the simulator's buttons; the clinic's count (2026-12-22)

- The author: the links at the top of the app page did not match the rest of the site. The shared header of the generated
  pages (`shell()` in `tools/learn_pages.py`: the ECG library, the app page, the contact and privacy pages) now draws its
  links as the simulator's header buttons (bordered, 13 px, 6 px corners), "Get the app" in the accent colour with the
  same arrow icon as the simulator's button. All `/ecg/` pages rebuilt for it.
- The app page: "more than 50 patient visits" → "more than 200 patient scenarios" (the author: more than 144
  combinations): 54 single cases and 182 combinations (the play-through of Round 75), each visit a newly generated patient.

## claude/gracious-knuth-iadqwl round 6: a mouse double-click on the ECG gives it full width (2026-12-22)

- The author: "Double click on ECG to go full screen isn't a function on desktop" (the desktop tour's last step asks for
  it). Only a finger's double tap did it (tablets held sideways); a mouse had only the Expand button. `initEcgTouch()` in
  `src/app.js` now takes a mouse double-click on the ECG (not on its buttons) as Expand, and another as back; a finger's
  dblclick is ignored there (its own double tap already toggles). Checked at 1440×900: on, then off, no page errors.

## Round 79: the right mouse button turns the heart (2026-12-22)

The author: "add right click to rotate heart on the website".

- A right-button drag turns the heart as the left does (`initTrackball`); it used to pan, which the middle button still does (also Ctrl, Cmd
  or Shift with a drag). The wheel zooms.
- A press of the right or middle button no longer acts on the heart: a still right-click used to stimulate a beat or act on an artery (`initPicking`).
- Checked in the browser at 1440×900 and 1280×720: right and left drags give the same turn, middle pans, a right-click stimulates nothing, a left one
  does, the browser's menu stays closed. Touch is unchanged. The Help text and the hint ("Drag to rotate") are still true.

## claude/gracious-knuth-iadqwl round 7: reminders in the app (2026-12-23)

The author: Play Console shows 61 installs in 28 days, 37 first opens and a 7-day retention of 2 devices; "build the daily
ECG reminder, and if they have opened the course, an option to remind them to come back to the course as well".

- `@capacitor/local-notifications` added to the app (`app/package.json`, synced into the Android and iOS projects). The
  shell (`src/shell.html`, "Reminders") keeps the settings (`ecgApp.remind`: daily, course, hour, minute, what was offered)
  and schedules the next 8 days one by one (ids 100–107) at every start, resume and pause: one a day at most, the course's
  next lesson (from `ecgstudio.learn.card`) every other day when asked, the daily ECG otherwise; none for today when today's
  daily ECG is done (`ecgTraining.v1` days), the streak named when it is 2 days or more. Tapping one opens Training's daily
  ECG (`cmd` 'daily', new in `src/training.js`) or the course where it was left (`cmd` 'continue').
- Training (`src/training.html`, `src/training.js`): offered once on the result of a daily ECG ("Get a reminder for each
  day's ECG?") and once under the course's card on Training's home after the course has been opened ("Remind you to come
  back to the course?"); Remind me asks the phone's notification permission and confirms the time; ⋯ → Reminders (a page:
  Daily ECG, ECG course, Time). Only in the app: the website shows none of it.
- Android: the plugin's `SCHEDULE_EXACT_ALARM` is removed from the manifest (`tools:node="remove"`): inexact alarms, no
  "Alarms & reminders" request, no Play declaration. A one-colour status-bar icon (`ic_stat_ecg`, an ECG trace) and the
  accent colour in `capacitor.config.json`. The privacy policy stays true (nothing leaves the phone).
- Checked in the browser with a stand-in for the phone's notification plugin (phone size): the offer after a daily ECG,
  Remind me → 7 reminders from tomorrow at 7 pm; the course offer once the course has a card → course and daily alternate;
  the time changed to 08:30 → all moved; a tapped reminder opens the daily ECG or the course; the website's Training shows
  no reminder controls; no page errors. Not yet tried on a real phone (the debug APK of `app-1` builds it).

## Round 80: the tutorials, Help and About (2026-12-24)

The author: people get stuck with the cut and external views, resetting, and other basics; Help and About need an update.
Then: Training's tutorial can just appear when Training is first opened, and be more extensive; many people do not realize
the rhythm has to be named first; the 4-chamber view as the default, its button on the left.

- **What was wrong** (measured on a phone): opening Blocks cuts the heart open and nothing said how to close it; the view
  buttons do not close it; Reset is a long press on pause, said only in Help, and keeps the view; the old tutorial cut the
  heart silently and never named the View tab.
- **Simulator tutorial** (`src/tutorial.js`, 9 cards in the app, 10 on the website): turn the heart, 4-chamber puts it back,
  Cut and External, an early beat, the LAD, Blocks opened by the user, hold pause (Reset) and close the cut, swipe and
  double-tap the ECG. It ends in the simulator; the hand-over to Training through the shell is gone.
- **Training's own tutorial** (15 cards; 14 on tablets): in the app, the first time Training is opened with no ECG answered
  yet (`ecgstudio.tour.training`), and from its Help. The chest leads, the 12-lead, the measurements, rhythm first, findings,
  the lead group, the answer, the score, a finding's explanation, Model, then Training home's cards. Not rated.
- **Rhythm first** on the answer screen: the box is tagged "1 Rhythm", then "2 Findings"; a finding typed first answers
  "Name the rhythm first, then Left bundle branch block" instead of "No rhythm starts with…".
- **4-chamber** is the first view button and the one the tutorial and Help send people back to. The heart already opened at
  that angle, whole; that is unchanged.
- **Help:** "Show me" buttons replay one part (`ECGTour.start('views' | 'heart' | 'reset' | 'ecg')`); phone Getting started
  reorganized; Devices, the mouse buttons and the ECG's double-click added. **About:** outdated facts corrected (the normal
  axis, the distal circumflex, the limb leads' field, the wall thickness), one list of known limits for both layouts.
- **Fixes found on the way:** with a mouse, a click on the left bundle's trunk always blocked the anterior fascicle (its tube
  is hit first; live since the fascicles were drawn): `pickBlock` now takes the part nearest the click, as taps do.
  `conductionSpot` rings the point with most room. In the tutorial a tap in the refractory period is tried again until it
  gives a beat (1 of 8 gave none before, 0 of 8 after).
- Checked in Chromium, by doing the steps and by pressing Next: iPhone 13, iPad Mini, desktop 1440×900 and 1280×720; the
  tutorials end at Reset, uncut; the rating and history stay untouched; LBB, LAF, LPF and RBB each block and unblock by mouse.
- **After the author tried it:** the LAD ring sat at the first diagonal's origin, where half of the taps inside it hit a
  branch; `arterySpot` now takes the mid-LAD point with the most LAD around it (within 8 px every tap gives the LAD), and a
  branch hit instead is undone and named ("That was the first diagonal…"; before, any blocked artery was called an anterior
  STEMI). No text box along the bottom edge: at the top, or just under what it speaks of (`place`).
- **Control panel (Help on phones) and Control tabs (Help on the website):** rewritten from what each tab offers now, with
  the pacemakers and ICDs and the programmer (the author: outdated, and both were missing).
- **Shorter first tutorials, the rest at first use** (the author, for completion and recall):
  - First open (`startSim('quick')`, 6 steps): turn the heart, block the LAD, open it again (a tap on its marker), then two challenges with no ring: cause an
    inferior infarct (a wrong artery is named and undone) and get back to normal. Hint, or 20 s, brings the ring.
  - A section's first tap (Rhythm, Blocks, View, Ischemia, Conditions, Devices; `emit('tab')` in `app.js`) opens its own
    lesson of 1–3 cards (`startSim('tip:…')`; shown ones in `ecgstudio.tips`); Help → Control panel replays each (Show me).
    The first panel opened also asks the user to close it (once; `close` in the same key).
  - Rhythm: three quick taps start VT, Shock stops it; in the lesson, the full tutorial and Help.
  - Training: 6 steps at first opening (`trainTour()`, steps marked `short`), the full 15 from its Help.
  - The full simulator tutorial (13 steps) stays in Help → Tutorial.
  - Played through by touch or mouse: iPhone 13, iPad Mini (both ways), desktop 1440×900. Not on a real phone.
- **The ring slowed the heart** (the author): the search for the ringed spot tested the heart's mesh with hundreds of rays
  (0.3–0.9 s of blocked page) and ran again at every small turn, and every 1.5 s when still. While turning, on the test
  machine (iPhone 13 screen): 35 frames/s without a ring, 6 with one. Now the places are chosen from the arteries' screen
  positions and confirmed with a few rays (~20–70 ms), once per view at rest (`viewKey()`, `run.ver`); while the heart turns
  the ring and its dimming are hidden (`run.turning`). Frame rate with and without the ring: equal (closed 32–34, cut 17–18).
- **Help → Full tutorial** (the author did not find it): the button was hidden on the website on phones and tablets (it
  dated from the app-only tutorial). Now on every device, outlined in the accent color and named "Full tutorial", also in
  Training's Help.
- **The ring's dimming** (the author: still slow on the device): its 200vmax box-shadow made one layer of 2705×2705 css px
  (27 iPhone screens; 32 screens of layers in all), blended over the beating heart at every frame; a software-rendered test
  browser does not show that cost. Now one screen-sized layer with a hole (`.t-shade`): 4.8 screens in all, 2.5 without a
  ring. The ring no longer slides between places. Without a tutorial the page costs the same as before Round 80.

## Round 81: the view controls on the heart, a Learn tab (2026-12-24)

The author: move the view controls to the main screen and put a Learn area in the middle of the tab bar; drop the cut slider
from the app and keep it on the desktop; "Cut" and "Close" as pictures (line hearts), as the words were confusing.

- **On the heart (phones and tablets, `.mview`):** a two-picture switch, the whole and the cut heart (`#mExt`, `#mCut`; symbols
  `ihWhole`, `ihCut`), and View. View swaps the row of buttons for the four angles (`.mcams`, `body.cams`, layer `cams`); ✕, a
  tap on the heart, opening a tab or back closes it. The View tab, its sheet and the slider are gone there; the "Heart ·
  external view" label too. `--hb` places the row above the ischemia time and the live lead.
- **Desktop:** the slider stays; the same two pictures replace the words External and Cut at its ends.
- **Labels, Leads, Color legend:** switches in the ••• menu (they press the desktop's own check boxes).
- **Learn** is the middle tab: Explain this ECG (`renderLearn`), Tutorial, Help. Learn and Help left the ••• menu.
- **Reset** (`#mReset`) beside pause, one tap, with Undo for 7 s (`phoneReset`, `undoReset`: the share link's scenario and the
  device are put back; the beat restarts). Holding pause no longer resets. Hidden during a Device clinic visit.
- **The closed reading above the ECG** names the main finding before the rhythm (`#mFind`: "Acute anterior STEMI  Normal sinus
  rhythm"); it said only the rhythm during a STEMI.
- **Tutorials and Help** follow: the full tutorial has 13 steps on phones (14 on the desktop); first-tap lessons for the cut
  heart and View; the panel-closing card stays with the first panel opened.
- **Fixed on the way:** the invisible box around the buttons at the lower right took taps meant for the heart (and for
  Lateral); only its buttons take them now.
- Checked with real taps in Chromium: iPhone 13, 320×568, iPad Mini both ways, desktop 1440×900; quick and full tutorials, the
  lessons; Undo of a paced heart with an LAD occlusion and AV block, of AF with LVH and RBBB, and of VT with pericarditis. The
  engine is unchanged. Not on a real phone.
- **After the author tried it:** no Shock button on the heart in WAP, MAT or an ectopic atrial rhythm (a shock does not treat them;
  it stays for AF, flutter, VT, torsades and VF); no subtitles under Tutorial and Help in Learn.
- **A lesson for the speed** (the author): the first tap on the speed (desktop: the first use of the slider) opens three cards:
  down to 1/5×, what blue and green show, and back to 1× (the button wraps round after 1/20×, which nothing said). Also a
  step of the full tutorial and "Show me" in Help (`tip:speed`, `speed`). The full tutorial starts and ends at 1×.
- **Test tools kept** (docs and tools only): `tools/tourplay.js`, `tools/phonecheck.js`, `tools/parsecheck.js`; HANDOFF has a
  "Now, and next" section for a new session.

## claude/peaceful-bohr-yoxzgr round 1: first visits on phones, the laptop view bar, a bar beside "Acquiring…" (2026-12-24)

From a usability check of the website (first visits at 1440×900, 1280×720, iPhone 13, iPad Mini). The author approved these three.

- **The short first tour on phones and tablets:** the website offered it only with a mouse; now a first visit to the plain
  simulator on a touch screen gets the app's (`startSim('quick')`). Not on a scenario link (the ECG library's) or a later visit.
- **The view bar on laptops:** Legend was cut off at 1366 px and nearly hidden at 1280 px. Under 1420 px wide the buttons, gaps
  and cut slider are tighter and the whole bar fits (slider 55 px at 1280, 98 at 1366; 103 at 1440 as before).
- **"Acquiring…" has a bar** that fills over the strip's ten seconds (`syncAcq()`; simulated time, so it stops when paused).
- **Set aside by the author:** links to and pictures or search in the ECG library (it is mostly for SEO).
- Checked in Chromium: the tour played by touch on iPhone 13 and iPad Mini, `phonecheck.js` a and b, no page errors. The engine
  is unchanged. Not on a real phone.

## claude/peaceful-bohr-yoxzgr round 2: speed, pause and Reset on the heart on the desktop (2026-12-24)

The author: move speed and pause to the bottom of the model, above the view controls; remove the clock; the views in a pop-up
when they do not fit.

- `#simctl` (speed, pause, Reset; the phone's icons) floats at the lower right of the heart instead of the header. While the ECG
  has the full width (`ecgmax`, the heart hidden) it moves back into the header.
- The clock ("t 5.651 s · 1×") is gone.
- **A narrow heart pane** (`#pane3d.narrow`, set when the view bar would overflow: Expand on the ECG, the divider): the angles and
  Labels, Leads, Legend are in a pop-up behind View (`#btnViews`, `#vMore`); a click outside or Esc closes it. It replaces the
  sideways scroll with a fade. The tutorial rings View first there.
- Checked in Chromium: 1280×720 and 1440×900, the full desktop tutorial, the speed lesson, the course and the clinic (both
  still hide these controls), phone and tablet (`phonecheck.js`). Phones and tablets are unchanged.

## claude/peaceful-bohr-yoxzgr round 3: no view label; all the tabs in a narrow heart pane (2026-12-24)

- The label "Heart · external view" (or "cutaway · …") is gone from the desktop, as from phones in Round 81 (the author: not sure
  it is needed; it sat on a third row when the ECG was expanded). The whole and cut heart pictures say the same.
- **Tabs in a narrow heart pane:** the row wrapped and Conditions, Devices and Learn were hidden behind the panel. Now one row of
  smaller tabs, the counts on their corners; the heart's Expand and the drag hint are hidden there (the ECG's Expand or the
  divider gives the room back). Narrower still (the divider), the row scrolls sideways.
- Checked in Chromium at 1280×720, 1366×768 and 1440×900 with the ECG expanded, a block and an occlusion; iPhone 13.

## claude/peaceful-bohr-yoxzgr round 4: no Undo and no message after Reset (2026-12-24)

- The author does not like the pop-up messages: Reset on phones and tablets no longer shows "Heart reset · Undo" or "Reset: sinus
  rhythm at 72 bpm", and its Undo (Round 81) is gone (`undoReset` removed). The Help sentence about Undo is gone too. Do not add
  an Undo on the desktop.
- `tools/phonecheck.js` part b now checks that Reset clears the heart and shows no message.
- Starting AF no longer shows "Condition: Atrial fibrosis added" (the count on Conditions says it). The author keeps the others: link
  copied, a rhythm that could not be started, a blocked pop-out window.

## claude/redesign-1 round 1: the app opens on Training home (2026-12-25)

A test branch for a redesign, cut from `claude/peaceful-bohr-yoxzgr` (not live). The author worries about the app's retention (61
installs, 37 first opens, 2 back after 7 days).

- **Where the app opens:** the first open is the simulator with its short tour, as before; every later one is Training home (it was
  the last module shown). `src/shell.html`.
- **Training home** has a large button with the beating heart's picture, "Open the simulator" (`#btnSim`, `src/heart_card.webp`:
  the simulator's own heart during ventricular activation). Tablets held sideways: the cards two by two.
- **The first time that button is used**, once the tabs are in sight (after the simulator's own tour, if that is still to come), a
  ring marks the Training tab with "Switch between the heart and Training up here, any time." Once only (`ecgApp.coach`); not for
  someone who switched with the tabs already.
- **Training's own tutorial** starts at the first tap on ECG training, Train or Daily ECG, not when Training home appears: over the
  screen the app opens on, its card hid the choices.
- Checked with taps in Chromium: iPhone 13, 320×568, iPad Mini sideways; Training's short tutorial played through. Not on a real phone.

## claude/redesign-1 round 2: the tutorials and Help for the new first screen; no conditions keyboard (2026-12-25)

- The first tour's last card says the app opens on Training next time; Training's full tutorial has a card for the simulator button;
  Training's Help says where the app opens and how to reach the 3D heart.
- **Conditions on phones and tablets** (the touch layout): no search box, only the list, so the on-screen keyboard never covers the
  heart and ECG. The desktop keeps it.

## claude/redesign-1 round 3: the text bar, the strip, and the tabs behind Controls (website on a computer; 2026-12-25)

The author: the tabs piled up at the top; minimise them, type instead, and show what is on the heart in one place, a click to
change or remove it. Only the website's desktop layout (`body.qbar`, `QBAR` in `src/app.js`): not the app, phones and tablets, the
course or the clinic.
- **Text bar** (`#qIn`): `src/quickparse.js` reads a line ("AF 140, LBBB, distal LAD occlusion 4 h, DDDR 70") into items, corrects
  slips of the keys, and gives suggestions (arrows, Enter; Tab completes the word). With nothing typed: what usually comes next on
  this heart (Shock in VT, a pacemaker in complete block), then everything by group. What is not understood stays in the bar, named.
- **Causes, not readings** (the author): arteries by segment, occluded or narrowed; "inferior MI", "ST elevation" and the like are
  refused with a request for the cause, which is not named. A plain "LAD" or "RCA" is its proximal segment.
- Named AV blocks set the engine's named blocks (Wenckebach is Wenckebach at any rate); the slider then moves by severity.
  A number after complete block (under 60) or an escape rhythm is the escape's rate; after a device, its lower rate.
- **Strip** (`#qChips`), under the bar: rhythm and rate, blocks, arteries with the time, conditions, device. A click opens its
  settings (`#qPop`; the sliders drive the ones in the tabs), ✕ removes. An artery clicked on the heart opens its own; the SA node,
  AV node and His bundle open their slider there. At the top because speed, pause, Reset and the views are at the bottom. The atrial
  fibrosis that comes with AF is not listed while AF runs.
- **Controls** opens the tabs and panel as before; closed at first.
- **Devices on the website**: type, every mode of the programmer's list, lower rate, and patient activity for the R modes
  (`setDeviceActivity`). Measured in the page: DDD, DDDR (120 when running), VVI, VVIR, AAI, AAIR, VDD, DDI, VOO, AAIR-DDDR, ICD.
- **CRT never captured at nominal settings**: the atrial lead senses 52 ms after the sinus node fires, the heart's own QRS starts
  at 146 ms, and the pulse came at 152. Sensed AV delay 60 ms on the website (QRS onset at 112 ms, biventricular). **The app still
  has 100 ms** (no app changes asked for): open item.
- Desktop tutorial: steps for the bar and the strip; the pacemaker is typed. Help → Control tabs: two paragraphs on the bar and
  strip, and the sentences on tabs and devices completed.
- Checks: `node tools/quickcheck.js` (the parser); `tools/tourplay.js` opens Controls for the tab lessons on the desktop.

## claude/redesign-1 round 4: the escape rhythm in the strip (website on a computer; 2026-12-26)

The author: show the escape rhythm by name, and the blocks behind it. The strip lists "Junctional escape rhythm · 48" (named by
its rate, as the interpretation does; "escape beats" while some beats still conduct; "No escape rhythm" with both off) next to
"Sinus arrest" or the AV block. A click opens its rate; ✕ only with sinus arrest: the sinus node returns. The
rates left the blocks' own settings.
The engine fires the ventricular escape only with conduction lost below the AV node, so typed "ventricular escape" and "AIVR" gave
a flat line (round 3): they now add a complete His bundle block to the sinus arrest, as Training does. Typed with complete AV block,
or onto it, an escape rhythm adds no sinus arrest (the P waves go on), and the block sits in the AV node (junctional) or the His
bundle (ventricular). Each checked in the page to its ECG.

## claude/redesign-1 round 5: the escape rhythm's own panel (website on a computer; 2026-12-26)

Tried and taken back the same day: an escape rhythm typed alone waiting in the strip until its cause was chosen (the author: too
finicky). It works at once again (round 4), and is customised in one place: a click on it opens **Comes from** (junction, ventricle),
**Sinus node** (stopped, working) and its rate; the sinus arrest, AV node and His blocks follow and stay listed (`setEscape`). With both
bundle branches blocked only the rate shows. A rhythm typed beside it keeps going ("sinus 90, ventricular escape 40", "AF, junctional
rhythm 45"): complete block instead of sinus arrest.

**Short items.** The author: the pills were too long. `SHORT` and `shorten` in `src/app.js`: AF, VT, LBBB, "Complete His block",
"Ventricular escape · 32", "AIVR · 80", "Pacemaker · DDD 60"; the full name is the tooltip and the ECG's title.

**Audit of the text bar** (about 420 lines typed: abbreviations, spellings, sentences, half words). Before: "atrial tachycardia" gave
sinus tachycardia, "right ventricular infarct" a CRT-P, "LAD 100%" a rate of 100, "70 year old" an infarct of 1 month, "K 7.5" a rate of
75; a slip in a name of two words or more ("atrial fibrilation") was not understood. Now (`src/quickparse.js`):
- each word is corrected against every word known (`VOC`, `fix`); two as near ("hypekalemia"): both offered, neither taken;
- `SEE`: what has no single answer gives a list with nothing chosen: "heart block" the degrees, "inferior MI" and the other ECG
  findings the arteries or conditions behind them (a neutral line, "An ECG finding. Its causes"), what is not in the simulator the
  closest thing in it, PVCs how to add them by hand;
- new entries: slow AF, junctional tachycardia, high-grade AV block, trifascicular block, both bundles, complete His bundle block;
  "flutter 4:1" is a rate of 75; "90% LAD" a narrowing; ages, seconds and "show me" are passed over.
`tools/quickcheck.js` keeps it: 97 checks, and one slip in each word of every name (1028 of 1032 corrected, none taken for another).

## claude/redesign-1 round 6: atrial tachycardia in the simulator, PVCs and PACs typed (2026-12-26)

- **Atrial tachycardia** is in the Rhythm list (website and app). It is the ectopic atrial focus above 100/min: one Atrial rate slider
  for both, the name changing at 100 (`currentRhythm`: 'at'; it starts at 150). The ECG's title said "Ectopic atrial tachycardia". The
  sinus rate set before comes back afterwards. Training had it already (`atrialTach`, 112–150/min, 7 of 7 items built); its
  simulator link now opens under the same name.
- **PVCs, PACs, bigeminy, trigeminy** (quadrigeminy too) from the text bar: engine `setEctopy({ chamber, every })`, off by default (the
  normal ECG's numbers are identical). One early beat after every n-th beat, a fixed coupling after the T wave, dropped if a beat
  of the rhythm comes first; PVCs also in AF, flutter and MAT. One item in the strip; its panel: PVC or PAC, Single, Bigeminy, Trigeminy.
  The rate, PR, QRS, QT and axis are those of the rhythm's own beats. Share links: `ec=v1`.
- The tutorial no longer says to shock an ectopic atrial rhythm or MAT.

## claude/redesign-1 round 7: more findings in the text bar (2026-12-26)

Asked for by the author after round 6 ("what else are we missing"), all six items of the list agreed. Done and checked:

- **Repeating extra beats, longer patterns**: the engine's `setEctopy` takes `burst` (beats in a row) and `cyc`, so the strip
  item now offers Single, Bigeminy, Trigeminy, Couplets and Runs for both chambers (`ECT` keys `vc`, `vr`, `ac`, `ar`; a run is
  4 wide beats at 360 ms or 5 narrow ones at 390 ms). Measured: no beat lands on the T, and the rhythm resumes after each group.
- **Sinus arrhythmia**: a condition (`sinarr`, `setSinusArrhythmia` amp 0.18, period 5 s; RR 694–976 ms at 72). `startRhythm`
  keeps it while the rhythm is sinus and drops it for any other. The reading says "Sinus arrhythmia".
- **Flutter with variable block**: Fixed/Variable in the rhythm item's panel and typable; `ui.fVar = [2, 3, 4]` with a mean
  ratio of 3:1 when no rate is set (a ratio must exist for it to vary). The reading already said "variable AV conduction".
- **Pacemaker faults**: No capture, Undersensing, Oversensing in the device panel and typable (`DEV_FX`, the lead settings of
  Training's strips). The first and third block the His bundle so the device drives the ventricle (as a typed escape rhythm
  adds its block); undersensing needs none. A pulse that does not capture is never logged in `stimLog`, so the reading names
  the fault from the setting once pulses are there.
- **Long QT**: a condition (`longqt`, the engine's `elecLongQT`): QT 473 ms, QTcF 502 at 72/min.
- **Incomplete RBBB**: the right bundle under a `delay` block, `mul: 3`: QRS 106–110 ms with a growing R in V1. Item and
  reading say "incomplete". **Incomplete LBBB is not possible**: the same delay on the left bundle does not widen the QRS at
  all (73–79 ms), it only turns the axis, so it was left out.

### Engine settings added for the rest, not yet wired to the page or tuned

`src/engine.js` has four new settings and their parameters; **only the fluid one is finished**. Measured on the app's heart at
72/min against `tools/evalecg.js` normals (QRS 81, QT 380):

- `setEffusion(on)` — **done**: every lead × `effusionGain` 0.45 with ±`effusionAlt` 0.12 alternating beat to beat
  (I: 2.5 then 3.3 mm). Needs only a condition and a list entry.
- `setEarlyRepol(on)` — **needs tuning**: at `erNotch` 0.2 the J point is +1.4 II, +2.7 III, +2.1 aVF, but V4–V6 stay flat and
  aVL (−1.9) and V2–V3 (−1.1, −1.4) go negative, and `erDv` 4 gives no ST elevation at J+80. Next: `erNotch` ~0.12 with
  `erDv` ~8, and check V5–V6 (their ST-T comes from the solved torso, `chestTorsoTLead`, which may not carry the notch).
- `setElectrolyte('digoxin', 1)` — **needs tuning**: QT 380 → 325 (right), but `elecDigSag` 0.13 applied across the wall
  *raises* ST in V2–V4 (+1.2 to +1.8) instead of the scooped depression wanted in I, II, V5–V6. Next: weight the sag by the
  outer layer as pericarditis does (`outer`), and try the other sign.
- `setSeptalThickening(on)` — **needs tuning**: `septThickGain` 2.2 is far too strong (R 40–46 mm, ST ±30 mm), because the
  amplitude scales the plateau too. Next: try 1.15–1.3 and compare the q waves in I, aVL, V5, V6 against the thick-wall LV
  alone (q −1.4, −0.2, −1.5, −2.0 mm there). `hypertrophyOptions({ septth: true })` already builds it on the thick-walled LV.

To finish each: a `CONDITIONS` entry in `src/app.js` (as `longqt` and `sinarr`), a `LIST` entry in `src/quickparse.js` with the
`SEE` entry removed, a line in `tools/quickcheck.js`, and the browser check.

## claude/redesign-1 round 8: the J point pattern, the drug effect and fluid around the heart (2026-12-26)

Round 7 left four engine settings in the engine, one finished and three to tune. Three are now tuned, wired to the page and
checked; the fourth cannot be built from the sources and is taken out again.

**Early repolarization** (`setEarlyRepol`, condition `erepol`). The first attempt lifted the J point in nearly every lead and
the author read it as pericarditis or an Osborn wave. Measured against both and corrected: the front and side walls and the
apex carry the notch, the lower wall only `erInf` 0.35 of it (`erPhi`, `erInfPhi`, `erApexZ`, `erZ`; `erRV` 0.4 of the RV's
outer layer), and the notch is shallower and recovers more slowly (`erNotch` 0.12, `erMs` 220) so it slurs into the ST
instead of standing out as a hump. At 72/min the J point is up 2.5 mm in V3, 2.4 V4, 1.3 V2, 1.1 V5, 0.9 I, 0.8 II, aVR
−0.9, III and V6 flat; from there the ST falls away (V4 2.4 → 0.9 mm by J+80) into a tall T (5.2 mm), the PR segment is
unchanged (−0.19 mm against TP) and V6 ST/T is 0.09. Beside it, pericarditis keeps the ST up (V4 3.5 → 3.6 mm), depresses
the PR by 0.90 mm and gives a V6 ST/T of 0.47; hypothermia's Osborn wave is over by J+40 (V4 1.7 → −0.7). The simulator's
pericarditis reading does not fire on it (checked in the page).

**Digoxin effect** (`setElectrolyte('digoxin')`, condition `digoxin`). Round 7's uniform sag raised the ST in V2–V4. Three
weightings measured: a uniform sag cancels out (nothing in the limb leads); the whole outer layer depressed V3 by 3.1 mm and
V4 by 2.5, which digoxin does not do; so the sag follows a cosine lobe over the postero-lateral wall (`elecDigPhi0` −2.85,
`elecDigFloor` 0.23, `elecDigRV` 0.3) with the sign that depresses the leads with tall R waves (`elecDigSag` −0.40 × outer).
At 72/min: a scoop to −1.7 mm at J+60 in I, −1.6 II, −1.1 V5 and V6, aVR +1.4, V1–V3 flat to slightly up, QT 265 ms against
307 normal, QRS and PR unchanged.

**Pericardial effusion** (`setEffusion`, condition `effusion`). `effusionGain` 0.45 → 0.36, so the ECG meets both textbook
criteria: every limb lead under 5 mm peak to peak (1.9–4.9) and V2 under 10 (8.6 then 6.7), with the beat-to-beat
alternation (`effusionAlt` 0.12) about 1 mm in II.

**The thickened septum is taken out** (`setSeptalThickening`, `hypertrophyOptions({ septth })` and the `septThick…`
parameters). It cannot be built from the sources. The deep narrow q of a thick septum did not move for anything tried: the
septal source gain from 1 to 2.2 (q in I stayed −0.9 mm, aVL −0.1, V5 −1.5, V6 −1.9, while R grew from 30 to 40 mm and the
axis turned 23° → 43°), conduction slowed by 15–100% (QRS 91 → 105 ms for 0.1 mm of q), the boost confined to the left or
the right half of the septum, and the two halves driven to extremes (gain 2.5 on one side, 90% off the other: q in I still
−0.9). The initial q is set by the geometry, and `lvThickenWeight` is zero for |phi| < 0.5, so LVH deliberately spares the
septum: a thick septum needs a septum-centred thickening map and a rebuilt heart, a round of its own with the full
revalidation. Put to the author.

**On the page** (the website's desktop layout and the app, all three): a Conditions entry; a line in the reading ("Early
repolarization", "Digoxin effect", and for the effusion the measured "Low voltage in the limb leads with electrical
alternans" — every limb lead under 0.5 mV, so small complexes from another cause read the same); a Learn entry with the
criteria and the pitfalls against pericarditis, the Osborn wave and toxicity; and text-bar entries. The findings behind them
now offer their causes instead of being refused as not in the simulator: "low voltage" and "electrical alternans" → the
effusion, "j wave" and "j point elevation" → early repolarization and hypothermia, "scooped ST" and "sagging ST" → the drug
effect, and "short QT" and "ST depression" gain it.

**Not in Training** (the author, 2026-12-26): the three are too subtle to be asked for, so they stay in the simulator only
(Conditions tab, text bar, Learn). No `ABN` entry in `src/training_gen.js`, no answer-key term and no vocabulary word for
any of them; do not add them to the generator without asking.

Checks: `tools/quickcheck.js` 130/130 (18 new) and 1232/1236 typos corrected, none taken for another; `tools/parsecheck.js`
clean; each of the three typed into the bar in Chromium at 1440×900, reaching the strip and the reading, with pericarditis
still reading as pericarditis and no page errors; the engine unchanged where it should be — `tools/scorecard.js` 61/66 and
`tools/reader.js` 55/57 (2 partial, 0 wrong), both the baseline.

## claude/redesign-1 round 9: the heart, not the reading — AV sliders, the parser's findings, the acute marginal in RVH (2026-12-26)

The author's list after trying round 8, in their order, plus the acute marginal they reported separately.

**The acute marginal merged with the right ventricle in RVH.** Two faults, found by measuring rather than by eye. First,
`ECGStudioApp.model` was a snapshot taken at start-up, so every measurement after a rebuilt heart (hypertrophy, heart
failure) was made against the old anatomy: it is now a getter, as `sim` is. Second, the artery was drawn a fixed 7 mm in
from the margin and lifted 2.6 mm off the model's cells. A hypertrophied right ventricle has a thick, round margin, so
that put the artery on its silhouette; and the wall as *drawn* is the source surface pushed out along its normals by
`thickenLV` (up to `rvWallLayers × h` = 12 mm), further than the cells grow, so the artery ended up under the skin the
viewer sees. Now the inset grows with the wall that was added (`IN_T = 7 + 0.9 h × rvWallLayers`, kept within 45% of each
slice's own width so it never falls off the wall), the smoothing runs before the lift instead of after it, and the line is
finally lifted clear of the drawn surface, not of the cells. On an unthickened right ventricle every point is where it was,
to the millimetre. `tools/amcheck.js` measures this: it now reports each branch's stand-off from the drawn surface (its
earlier yardstick, the distance to the nearest cell centre, could not see the fault at all). Acute marginal, stand-off
min/mean: plain 3.1/3.3 mm before and after; RVH 2.3/2.4 mm (it was buried); LVH 2.6/3.3. The same measurement shows other
arteries dipping under a thickened wall — OM1 and OM2 in LVH (16 and 17 of their points), the LAD, RCA and PDA in RVH —
left as they are for now, since lifting every vessel would change the look of the normal heart the author has approved.

**The AV node and His sliders, finer** (the author: "I like the old sliders better, they seem more physiological… make it
finer to adjust 1AVB PR intervals and how often a beat drops"). The five named settings stay, and land on exactly the
severities they always had, so shared links, Training and the course presets are unchanged; between them there are now four
steps each (`AV_STEP` 5, 21 positions, `sevAt`/`slotOf`). The value beside the slider names what it is producing, in the
reading's own words: the measured PR while every beat conducts, else the degree read off the trace. Measured at 72/min — AV
node: slot 2 PR 177 ms, slot 5 (Mild) 215, slot 8 284, slot 11 Wenckebach, slot 14 and 17 2:1 (PR 279, 310), slot 20
complete; His–Purkinje: Mild already drops beats (65 bpm), Moderate 56, slot 14 high grade, 20 complete.

**The parser sets the heart, not the reading.** The named AV patterns (1st degree, Wenckebach, Mobitz II, 2:1, high grade,
complete, complete His) were LIST entries that applied a block: they are now findings that offer their causes, as
"inferior MI" offers its arteries. What the list holds instead is the disease: *AV node: mild/moderate/severe/complete* and
*His–Purkinje: mild/moderate/severe/complete* (`{ k: 'level', site, v }`). So "2AVB2" offers His–Purkinje mild or moderate,
"CAVB" offers AV node or His–Purkinje complete, and "moderate AV block" is set straight away. A finding can still be taken
off — "no AV block" removes every cause behind it.

**More shorthand** (about 70 words, from an audit of ~190): VER, JER, JR, JT, SB, RSA, SSS, SND, SAB, SAEB, LAR, AFLUT,
RVR, SVR, ORT, MMVT, SMVT, PMVT, VEB, VES, AEB, SVE, SVEB, BFB, TFB, CLBBB, CRBBB, LAA, BRS, ER, ERP, LQT, LQT1–3, DIG,
PCE, periC, PM, PCM, DCCV, asys, DIAG, AM, RVMB, RPDA, RPL, PL, and the AV block spellings 1AVB, 1°AVB, FDAVB, 2AVB, 2AVB1,
2AVB2, AVB2, AVB II, mob 2, MII, HGAVB, HAVB, CAVB, TAVB, AVD, 3:1, 4:1. `tools/quickcheck.js`: 168/168 (38 new), 1235/1242
typos corrected, none taken for something else. HK and ART were left out as genuinely ambiguous.

**The escape rhythm's ✕.** It had one only with sinus arrest. It now always has one, and it gives the heart its conduction
back, whatever is leaving the escape in charge: the sinus node stopped, complete block at the AV node or in the His bundle,
or both bundle branches (the right one goes, so the heart conducts with the left-sided block it had).

**Time since onset, for a narrowing.** A narrowing's ST depression peaks within the hour and is back to baseline by two
days (measured, four arteries), so the last two stops showed nothing. With narrowings alone the slider, the phone's
scrubber (two ticks hidden) and the suggestions end at 12 h; add an occlusion and the full range comes back.

**Controls opens on the text bar's line.** The tabs move up beside the bar and the bar steps back to a small box with a
pencil, so the mouse controls have the room; a click on it, or text still in it, opens it again (`body.qbar.qopen`). The
heart keeps the two rows it had.

**The digoxin text and the QT numbers.** Learn said the digoxin QT was "265 ms at 72/min, against 307 normal", which is
what round 8 measured in the engine, not what the page reads: it is 338 ms against 373 (QTcF 359 against 396). Corrected,
and the long-QT note with it (QT 473, QTcF ~500 at 72/min, not "QTc ~570"). For the record, at 72/min the page reads QT/QTcF
normal 373/396, digoxin 338/359, hypercalcaemia 318/338, hyperkalaemia 298/317, hypokalaemia 391/415, hypocalcaemia 463/492,
long QT 473/502.

Checked: `tools/parsecheck.js` clean, `tools/quickcheck.js` 168/168, `tools/amcheck.js` on the plain, RVH and LVH hearts,
the full tutorial at 1440×900 and the quick one on an iPhone 13, `tools/phonecheck.js` a and b, and the four behaviours in
the page (the escape ✕, the narrowing range, the finer slider in the strip's pop-up, the tabs on the bar's line). No engine
change, so the reader and the scorecard were not re-run.

## claude/redesign-1 round 10: the other arteries on a thickened heart (2026-12-26)

Round 9 fixed the acute marginal and left the rest: OM1 and OM2 sank into the wall of an LVH heart (16 and 17 of their
points under the drawn surface, mean −0.4 and −1.6 mm), and the author asked for the same treatment, on LVH and RVH only
— the normal heart to stay exactly as it is.

The lift round 9 wrote for the acute marginal is now a helper, `skinLift`, and every artery goes through it when the heart's
walls have been thickened beyond the ones every heart here starts with (`wallThickened`: `lvWallLayers` over 2,
`rvWallLayers` over 0, `raWallLayers` over 1, read from `LH.hypertrophyOptions({})`, so LVH, RVH and right heart strain
qualify and nothing else does). A point already standing proud of the drawn surface is left alone, which is why a heart
with its ordinary walls is drawn to the millimetre as before — measured: `tools/amcheck.js` on the plain heart gives the
same numbers as it did before the change, branch by branch. The septal perforator is skipped (it is meant to run inside
the septum).

One trap, found by measuring: in a groove — the anterior interventricular one, the atrioventricular one — the nearest
piece of surface can be the *far* side of the groove, facing back at the vessel, and lifting along that normal buries it
(a first attempt made the LVH LAD worse, min −0.09 → −1.55 mm). The lift now only applies where the surface faces the way
the muscle under the vessel faces (`outwardOf` · normal ≥ 0.5), so a vessel lying in a groove is left where it is. The
groove vessels read as slightly "under" on this measure even on the normal heart (LAD −0.12 mm), and they are drawn
plainly visible, so that reading is the measure's limit, not a fault. (**Wrong for RVH**: the LAD there was
broken into pieces by the wall; see round 11.)

Stand-off from the drawn surface, min/mean mm, before → after: OM1 on LVH −4.3/−0.4 → 2.4/2.6; OM2 on LVH −4.8/−1.6 →
2.4/2.4; OM1 and OM2 on RVH 0.6/1.6 and 0.2/1.2 → 2.4/2.5 and 2.4/2.4; the plain heart unchanged throughout. Seen on the
heart, OM1 and OM2 on LVH went from broken dashes half inside the wall to whole vessels running down the lateral wall.

Checked: `tools/parsecheck.js` clean, `tools/quickcheck.js` 168/168, `tools/amcheck.js` on the plain, LVH, RVH and right
heart strain hearts, and seven rebuilds in a row in the page (LVH, RVH, both together, with an occlusion) with no errors.

## claude/redesign-1 round 11: the LAD in RVH; what the scorecard's five misses would take (2026-12-25)

**The LAD on an RVH heart.** Round 10 took the LAD's readings in RVH for a limit of the measure. Turned to the left side,
the heart showed it broken into dashes: both walls grow over the groove and close it. `grooveLift` now steps the LAD and
the PDA out along the two sides' normals together (they face each other across the groove and cancel, leaving the way out)
until they stand clear of every chamber's surface, evened out along the vessel. Thickened hearts only; not the RCA or the
circumflex, which did not need it (tried: it pushed two circumflex points 5 mm into an LVH wall).
`tools/amcheck.js` measures against each chamber's surface separately, half-way between the points too, and skips surface
points with no normal. Points under the surface: RVH LAD 36 → 0, PDA 14 → 0; LVH LAD 9 → 3; right heart strain 0 and 0. The
normal heart's 195 artery points are identical. Rebuild time unchanged (1.5 s). Parsecheck, quickcheck 168/168, seven
rebuilds without errors.

**Scorecard 61/66, looked into; nothing changed in the engine.** Two misses are LPFB, two RBBB, one the old mid-RCA T in III.
- *RBBB and LPFB*: Training's `BLOCK_PRESETS` already score 4/5 and 5/6 (live 3/5 and 4/6). Nudged they pass all:
  `rbbb` with `rvSourceGain` 0.8, `lsfPhi` 1.2, `cvVentTrans` 0.38 → 5/5 (axis 0°, aVF q 29 ms); `lpfb` with `purkCrossSlow`
  12, `lvSourceGain` 0.58 → 6/6 (axis 101°, R III 18.9 mm). The inferior q is at the limit (30 ms fails). If the simulator
  used them for those blocks: 65/66. RBBB + LAFB −59° against RBBB alone 0° (live −64° and −51°).
- Infarcts on top (mid LAD, mid RCA, proximal LCx at 1 h; mid LAD, mid RCA at 30 days) keep their lead groups with `rbbb`.
  With `lpfb` the 1 h mid LAD and mid RCA do; **a proximal LCx occlusion at 1 h stops conduction after one beat** (also the
  preset as shipped, also without the LPFB; the live model conducts), so that combination must stay on the live model.
- Cost: RBBB's S waves in V2–V4 get deeper; a rebuild (~0.8 s for the model) when the block is set.
- *Old mid-RCA T in III* (−5.3 mm, limit −5): only `ischApdLate` 0.9 → 0.8 moves it, to exactly −5.0, and it changes the T
  of every infarct. Not worth it.

## claude/redesign-1 round 12: a better live heart — scorecard 62/66 (2026-12-25)

A search for one set of engine settings better everywhere, not a block-by-block fix. Four settings changed in `DEFAULTS`;
the simulator keeps one heart for everything, as before.

| | live | round 12 |
|---|---|---|
| `tools/reader.js` blind read | 55/57, 0 wrong | **55/57, 0 wrong** (same two partials) |
| `tools/scorecard.js` | 61/66 | **62/66** |
| `fullcheck` ischaemia lead groups (iErr) | 1 | **1** (the same single miss: no Q in aVL for pLCx) |
| `fullcheck` axes (axErr) | 5.67 | **4.60** |
| axes: normal / LAFB / LPFB / LBBB | 18° / −55° / 92° / 84° | **29°** / −52° / **93°** / 84° |
| Training answer-key audit | 0 errors | **0 errors** (43 items) |

**What changed**

- `fascConnectFrac` 0.35 → 0.25 — the fascicles hand over to the Purkinje network nearer their ends. The normal axis moves
  from +18° to +29° on the app's heart (+26° → +36° as the page reads it), into the middle of the textbook band instead of
  its lower edge. Most of the axErr gain is this one axis (0.73 of 1.07; RVH 0.27, LPFB 0.07; LAFB and LBBB none).
- `lsfTieDelay` 3 → 4 — with the posterior fascicle blocked the septal fascicle is slowed a little more. LPFB's axis goes
  +92° → +93° (+90° → +91° as the page reads it: one degree, but it crosses the page's line for "right axis deviation"), and its R waves come
  down (III 31.1 → 29.5 mm, II/aVF 27.7/29.3 → 25.7/27.3).
- `ischApdLate` 0.9 → 0.8 — the ischaemic action potential lengthens slightly less in the late phase. The old mid-RCA
  infarct's T in III is −5.0 mm instead of −5.3 (the textbook limit is −5), which is the one check gained, with no margin. Everything else
  moves by a tenth of a millimetre or two; the hyperacute T at 1 h is unchanged (V3 11.4 mm either way).
- `occlusionScarWindow.LCx` 0.8 → 1 — an old circumflex scar is a full electrical window, like the RCA's. Without it the
  conduction changes above drop the posterior tall R in V2 to R/S 0.97 and lose that check.

**The search.** Three stages. A separable CMA-ES over 40 settings against a hand-made graded score drove that score from
32.7 to 8.1 — and the real checks got *worse*: scorecard 58/66, the blind reader **47/57 with 8 outright wrong** (LBBB, LVH,
RVH, four infarcts), iErr 4, normal axis −13°. The search had found the holes in the score, not a better heart. Both runs
were thrown away and the loss rebuilt on the real tools (`tools/research/realloss.js`: the reader's 40 single-beat
scenarios, `fullcheck`'s iErr and axErr, and the graded score as a tie-breaker, ~50 s a candidate). Then about 90
one-at-a-time moves, of which only two improved anything without breaking a read; then combinations, a focused CMA-ES
(stopped after 36 candidates, far too few to conclude anything) and targeted tries at the remaining misses. In all about
190 hearts were scored on the real checks, and that loss did not include the scorecard. The lesson is in a comment in
`tools/research/heartsearch.js`: **a proxy measure can only be trusted as far as the real one is checked against it.**
The one-at-a-time stage is also a map of the model — `pmjRetroRV`, the second Purkinje band and `lpfTerrHi` change nothing
at all at their current values.

**What is left.** Four misses, all in the blocks: LPFB's R in III (29.5 mm against a textbook ≤ 20) and in II/aVF, RBBB's
axis (−53°, textbook ≥ −30°) and its inferior q (textbook < 30 ms). RBBB's aVF still looks like a notched QS: the 120 → 38 ms
is the measure catching a 0.3 mm crossing of the baseline between two negative deflections, not a change of shape.

**The ceiling is not established** (corrected the same day; this section first said only a block model of its own closes these
four). Single hearts that close them exist among the discarded ones, each at the cost of other reads:

| one heart, no block presets | LPFB R III | LPFB II/aVF | RBBB axis | RBBB q | scorecard | reader |
|---|---|---|---|---|---|---|
| proxy run B, best | pass | pass | pass | pass | 58/66 | 41/57 |
| proxy run A, best | 21 mm | 19.8/20.2 | −31° | pass | 58/66 | 47/57 |
| this round's heart + `lbbSplitPhi` 0.4 alone | 30 mm | 25.5/27.4 | pass | pass | 59/66 | 51/57 |

What is not known is whether one heart can do that and keep the reads. `lbbSplitPhi` was not among the 40 settings searched.
A next search should score the scorecard, the reader and the lead groups together, start from the live heart, and refuse any
candidate that loses a read or a check.

**Checked:** reader 55/57, scorecard 62/66, fullcheck, the answer-key audit (43 items, a short run: the baseline is 240; 0 unlisted / 0 weakNamed /
0 droppedVisible), `evalecg`, `blocks` (every AV and His pattern, PR and QRS unchanged), `wpw`, `pwave`, `hyper`,
`stcheck`, parsecheck, and the pages on desktop 1440×900 and 1280×720, iPhone 13 upright and sideways, iPad Mini, the app
shell and Training — no page errors. The 37 ECG library pages were re-rendered (`tools/seo_shots.js`), since their images
and reads come from the live model.

## Round 82: Training's VT questions were missing (2026-12-26)

- **The fault:** no ventricular tachycardia question had appeared in Training since VT got its exit sites (2002d25, 2026-12-18).
  `sample()` in `src/training_gen.js` is outside `TrainGen` and used the engine (`LH.VT_EXITS`), which it cannot see: each draw of
  VT threw, the page logged `training generator` to the console and asked for another ECG (83 of 3000 draws). The daily ECG is one
  draw per date, so on a date that draws VT it said "Could not prepare that ECG" (first ones: 2027-01-10 and 2027-01-24).
- **The fix:** `TrainGen` hands the exit sites to `sample()` (`VT_SITES`). VT is drawn at its weight again (173 of 6000).
- **One site left out of Training:** the outflow tract (`lvot`). Its activation takes 131 ms but the QRS looks about 90 ms wide on
  paper, so "SVT" would be a fair answer. The other seven stay (rvapex, rvot, septal, lateral, antlat, infbasal, apical); the
  simulator still offers all eight.
- Checked: one question per site builds with the key VT and nothing else; the page itself with the clock on 2027-01-10 (before: the
  message; after: a VT question, marked right, console clean); parse check clean. The heart and the other questions are unchanged.

## claude/redesign-1: occlusions with different onsets — tested, not built (2026-12-26)

The author asked whether giving each occlusion its own time since onset would affect accuracy. Today the engine has one clock
(`ischemiaHours`; the slider on an occlusion's chip says "all"). Tried on scratch copies of today's heart and of the search's
66/66 heart (heart G): `tools/research/onsets.patch` (`setOnset(id, h)`), pairs with `tools/research/onsets_combo.js`.

- **Nothing changes for what is checked now:** one occlusion, or two with the same onset, gives the same tracing to 0.00 µV.
- **Old (30 days, one at 2 days) + new (1 h), eight pairs:** the reader finds the new ST elevation and the old Q waves where
  each belongs in 8/8 on heart G and 7/8 on today's heart (an old PDA infarct's Q is hidden under a new proximal RCA one).
- **The trap:** with only the times separated, a new occlusion upstream of an old infarct in the same artery brings the scar
  back to life (dLAD 30 d + pLAD 1 h: the Q waves in V2–V6 vanish). The patch keeps dead muscle dead.
- **Still to do if it is built:** the reading and its texts use one time (`ui.ischH`, `S.ischemiaHours`), as do the VF and scar-VT
  rules (`vulnerable`, `scarSubstrate`), the necrosis colours and the share link (`h=`); an old anterior + new inferior infarct
  reads a false RVH; the pairs should join the regular checks.

## claude/redesign-1: the search's best heart, "heart H" — checked (adopted in round 13) (2026-12-26)

The extra search round (wider margins, S in V2–V3 held near today's; `modelsearch-state5.json`) gave 50 hearts at 66/66. Heart H
(`tools/research/heartH.json`) is the pick: among the steadiest to small errors (1.25 checks lost per random draw; today's heart
7.75) and the closest to today's chest leads (S V3 21.2 mm, today 20.7; heart G had 23.7). Validated in a separate checkout
(`tools/research/adopt.js`), one heart for everything:

| | today | heart H |
|---|---|---|
| scorecard | 62/66 | **66/66** |
| blind reader | 55/57 | **57/57** |
| fullcheck | iErr 1, axErr 4.60 | iErr 1, axErr 5.87 |
| axes as the page reads them (N, LAFB, LPFB, RBBB) | 33, −58, 93, **−53** | 33, −55, 91, **−28** |
| LPFB R in III | 29.5 mm | 19.3 mm |
| old + new infarct pairs (own clocks) | 7/8 | 8/8 |
| devicecheck, ICD, scar VT, ATP, CRT clinic | pass | pass (one ICD case: six 1-in-3 shocks failed by chance; passes with two other seeds) |

- Training: 240 items, 182 with ST to read, 0 key errors (2 flags looked at: flutter waves, the same today; ST depression inside an
  LBBB, credited if named). VT drawn 9 times. **The RBBB block setting is no longer needed** (RBBB alone −28°, with LAFB −64°);
  **LPFB keeps its setting**: on the plain heart the axis sits at 89–91° and only 3 of 7 LPFB questions were asked, with it 19 of 20.
- The page's reading needs two changes with it: a new Q wave must be 5 ms longer or 1 mm deeper than the healthy
  beat's (else "Q in aVF" at 1 h of an RCA occlusion: 32 ms against 30), and hypertrophy is called after an infarct only if the
  healthy beat had it (old proximal RCA read LVH, 35.1 mm at a 35 mm limit, today 34.6; the RVH read with an old proximal LCx is
  on the live site already and goes too).
- Costs: limb-lead QRS about 20% smaller (R II 9.8 → 7.9 mm); LBBB R in I 3.3 mm (4.0) and a 0.6 mm q in V5; a very distal LAD infarct's
  old Q waves are at the threshold in V4 and V6.
- If adopted: DEFAULTS, `hypertrophyOptions` (`rvSourceGain` times the default), the patch, `seo_shots`, CLAUDE.md's baselines, old
  `lp=rbbb` links ignored, the ICD test's seed.

## claude/redesign-1 round 13: the new live heart is in the simulator — scorecard 66/66, reader 57/57 (2026-12-26)

Heart H (the section above) adopted, as the author approved ("Yes", after the before/after ECGs). On `claude/redesign-1` only; the
live site keeps its heart until the redesign goes live. The VT fix (Round 82) went live by itself in pull request 85.

- **Engine:** 55 values in `DEFAULTS` (conduction speeds, the fascicles' territories and slow links, the chest-lead blend, the sizes
  and borders of the ischaemic zones); `hypertrophyOptions` scales the RV's source by the default (`rvSourceGain` is no longer 1).
- **Training:** RBBB is drawn on the live heart (the `rbbb` preset is gone; old `lp=rbbb` links open on the live heart). LPFB keeps
  its preset. Naming LAFB on an RBBB alone is wrong, as before, unless its axis reads past −30° (then neither right nor wrong).
- **The page's reading:** a new Q wave must be 5 ms longer or 1 mm deeper than the healthy beat's; after an occlusion, LVH and RVH
  are called only if the healthy beat had them (an old proximal LCx infarct read RVH before, on the live site too).
- **ICD check:** the 45 J case has seed 2 (each 40 J shock works 1 time in 3; the first seed now misses six times running).
- **Found while adopting:** 15 min of an LAD occlusion read as an anterior STEMI (V3 at J+40 2.3 mm in a proximal LAD, 1.3 before), not
  as the hyperacute T waves of Round 78. `ischEarlyLAD` short 1.43 → 1.3, drop 0.4 → 0.1: V3 ST 1.4, T 10.3 mm (10.3 before), V4 T
  8.7 (9.1). 15 and 30 min read "Hyperacute T waves" (proximal, mid, distal LAD), 45 min and 1 h a STEMI; it has no effect after 0.8 h,
  so `heartH.json` and its checks at 1 h and later stand.
- **Redrawn:** the 37 ECG library pictures and their readings (`seo_shots`).
- **Not redrawn:** the course's lesson strips and final test and the device clinic's stored episodes keep the tracings of the
  heart they were recorded on. `tools/learn_strips.js` on the new heart fails 6 of its checks, so it writes nothing (they pass
  on the live site's heart): see "the course's strips" below.
- **Checked** on the final engine: reader 57/57, scorecard 66/66, fullcheck iErr 1 / axErr 5.87. Before the `ischEarlyLAD` change:
  devicecheck 16/16, the ICD case, 168 text bar checks, 18 RBBB Training items (0 key errors), phonecheck on iPhone 13 (22 ok), the
  tutorials on the desktop, iPad Mini and in Training. The 240-item answer-key audit was run on heart H before it was adopted.

## claude/redesign-1: the course's strips on the new heart, and a 2° tilt for the LPFB axis — tested, not adopted (2026-12-26)

**The course's strips** (redrawn in a copy, against the stored ones). Six checks fail; one label would be untrue:

- u12 ste05 (`V3-4mm`): "V3 · 4 mm" (12.2) would show 5.6 mm at the J point. The same strip is "V3 · straight" (12.3), still so.
- Still what the lesson says: u6 tdp (it twists as before; the check merges several beats into one 2.6 s "QRS"), u10 narLAD (V4 still slopes
  down, T upright), u12 ste04 (`V3-3mm`, 3.6 mm: still the right answer, the size is not written), u13 hypoK (T 2.0 mm, U 0.5 mm in V2).
- u10 oldRCA is in no lesson (T in aVF −0.7 mm; the check wants −2). u12 ste02 passes since `ischEarlyLAD` was re-tuned.

**`heartRotation` 17 → 19 for the whole heart**, the torso re-solved (3 mm, `ANISO=1`; the same solve at 17 gives today's fullcheck exactly;
`chestScale` 1.8780, today's convention):

| | 17° (now) | 18° | 19° |
|---|---|---|---|
| scorecard / blind reader | 66/66, 57/57 | 66/66, 57/57 | 66/66, 57/57 |
| fullcheck iErr / axErr | 1 / 5.87 | 4 / 6.47 | 2 / 6.47 |
| LPFB axis, fullcheck | 91° | 91° | 92° |
| Training's LPFB without its preset, asked | 4 of 6 | 5 of 6 | 18 of 20 |

- 19° loses one lead: V2's Q in an old distal LAD infarct (its r is 1.2 mm, 0.9 now; the limit is 1 mm). 18° loses that and gains Q waves in II and
  aVF in an old proximal LCx infarct: these Q waves sit at the threshold, so a small move either way can flip them.
- The page's reading of 30 scenarios at 19°: right in all; V2 missing from that infarct's list, and T inversion no longer named in I (old proximal
  LCx) and V3 (old left main). Reader: LPFB 91 → 93°, normal 32 → 36°, LAFB −55 → −54°, RBBB −28 → −27°. Training: 20 readable items, 0 key errors.
- Not done at 19°: how steady it is to small errors, the ICD and device checks, the 240-item audit, the library pictures.

## claude/redesign-1 round 14: the heart tilted 2°, no block presets, and the page's axis read as on paper (2026-12-26)

The author asked whether a 2° tilt would do for LPFB; tested (section above), then adopted ("Yes").

- **The tilt:** `heartRotation` 17 → 19 for everything; `src/torso_limb.json` re-solved for it (`export_heart_torso.js`, `ANISO=1 torso_v2.py`, 3 mm).
- **No block presets:** `LH.BLOCK_PRESETS`, the recipes' `pre` and the links' `lp=` are gone. Training's LPFB comes from the one live heart: 18 of
  20 asked (19 of 20 with the preset). Old `lp=` links and stored recipes open on the live heart.
- **The page's axis (chips, PNG header):** R minus S in I and aVF from the QRS onset level, aVF × 2/√3, as Training and the blind reader read it. It
  was the ratio of the QRS areas, unscaled, on the live site too. The page had said "+90° · normal axis" for LPFB even after the tilt.

| page's axis, tilted heart | normal | LPFB | LAFB | RBBB + LPFB | RBBB + LAFB | LBBB | RVH | LVH |
|---|---|---|---|---|---|---|---|---|
| by areas (before) | 33 | 90 | −34 | 80 | −51 | 85 | 129 | 27 |
| R minus S (now) | 40 | **92** | **−50** | **93** | −59 | 80 | 133 | 18 |

  LPFB and RBBB + LPFB now read as right axis deviation; no other scenario changed category (also old RCA, LCx and LAD infarcts, right
  heart strain, sinus at 150). "As the page reads it" in the sections above (rounds 12 and 13) means the blind reader's axis, not the page's own.
- **Hyperacute T, again:** 15 min of a mid-LAD occlusion read as a STEMI on the tilted heart (V3's ST at 1.5 mm, the line itself). `ischEarlyLAD` short
  1.3, drop 0.1 → 0, endo 0.1 → 0: V3 ST 1.2–1.3 mm, T 11–12 mm. 15 and 30 min read hyperacute (proximal, mid; distal at 15), 45 min and
  1 h a STEMI. Smaller `short` (1.22–1.25) lost a Training question at 114/min (T area against the QRS, V3 59 ms, limit 60).
- **Steadiness** (200 draws of small random errors on every measure): 1.9 checks lost per draw, 1.25 before the tilt, 7.75 on the round 12
  heart. Most often LBBB's R in I (30%), pericarditis and an old PDA infarct (25%); LPFB itself no longer fails (12% before).
- **Checks:** reader 57/57, scorecard 66/66, fullcheck iErr 2 (V2's Q in an old distal LAD infarct, r 1.2 mm; aVL's in an old proximal LCx, as
  before) / axErr 6.47; ICD check 10/10; devicecheck 16/16; 168 text bar checks; blocks, WPW, P waves, ST, hypertrophy practically
  unchanged; phonecheck (16 ok), the desktop and Training tutorials. Training's answer keys: 240 items (160 of them ischaemia), 223
  readable, 0 errors; 1 flag that is not one (ST depression of a multivessel narrowing inside an LBBB: not asked, credited if named).
- **Redrawn:** the 37 ECG library pictures and readings.
- **The course's strips:** on this heart 5 of the round 13 list still fail their check (u12 ste04 passes now); the one untrue label is still "V3 · 4 mm"
  (5.5 mm).

## The redesign live for half an hour, and taken back (2026-12-26)

Merged into `milestone-1` as pull request 86, then stopped by the author: the top bar first. Pull request 87 put the version before it back
(the files of e115114, Round 82 included). `app-1` and the Android build were not touched. The branch then took `milestone-1` in with the
`ours` strategy, so that its next pull request brings the whole redesign again (without that, git would leave out all that was reverted).

## claude/redesign-1 round 15: one bar, Type | Controls (website on a computer; 2026-12-26)

The author: "I want the top bar redesigned, the control button doesn't look that great, and it isn't obvious that it minimizes and expands
the smart input bar. Check for conflicts and updates to the tutorial and course. Check phone and tablet sizes", then "Check performance".

- **What was wrong:** Controls jumped from the bar's right end to its left when opened; red Controls beside the red open tab; the text bar
  shrunk to a box with a pencil; Expand changed rows, at 1280 px in among the heart's items.
- **One bar** (`.qline`, 42 px) with a switch at its right end, **Type | Controls** (`.qswitch`: `#btnType`, `#btnCtl`; the chosen half light, the
  accent left to the open tab). Type shows the text box, Controls the six tabs in its place. The switch does not move, so a second click
  in the same place goes back; Type also puts the cursor in the box. Expand sits under it, at the right, always. Elsewhere (the app,
  the clinic, the course) `.qline` is `display: contents` and nothing changed.
- **Widths** (container queries): under 676 px the counts sit on the tabs' corners; under 590 Controls keeps only its picture while open;
  under 480 (the ECG expanded) the tabs are the phone's pictures, the open one by its name.
- "av b" half typed no longer says "Not understood: av" over its own suggestions.
- **Tutorial:** a card for the switch, there and back (full tutorial, and Show me in Help); the first panel's card says to click Type; the
  steps that ring the text box bring it back first. Help: the sentence on Controls.
- **Course:** about 150 steps draw a **live** lead from the running heart (only the others are stored strips; the round 13 notes missed this). All 55
  hearts they use were run on the live site's heart and on the new one, 73 tracings compared: same shapes, limb leads a little smaller. One did not fit
  its text: 12.2, "1 mm" in III, aVF and II with the RCA blocked for 15 min (J point 0.8, 0.6 and 0.4 mm); now 18 min (1.4, 1.1, 0.9).
- **Training:** a paced rhythm had no explanation ("undefined" in the result, on the live site too): `lines.rhythm` falls back on the
  recipe's own line, the same line as in pull request 79.
- **Performance** (against the live version, in pairs): loading, frames on phone, tablet and computer, the engine, memory, a question's
  preparation all equal; opening an RVH heart 0.2 s slower (its arteries are lifted). "Acquiring…" had a gliding bar that repainted at
  every frame (a tablet about 13% more work): it now moves in steps.
- **Checks:** `barcheck.js` (new) at 1920, 1440, 1366, 1280, 1100, 1024 and with the ECG expanded, and with touch at 1600; `coursecheck.js`
  (new), 338 steps on iPhone 13 and iPad Mini both ways, no problems; `phonecheck.js` on iPhone SE, iPhone 13, Pixel 7; the app and the
  website on 12 phones and tablets (nothing cut or overlapping; phones sideways show "Turn your phone upright"); tutorials on iPhone SE,
  iPhone 13, Pixel 7, iPad Mini both ways, 1440×900, 1280×720; the clinic's play-through, 290 visits: as before the new heart (three
  ddiBack pairs need three changes; some phrenic nerve patients stop at 94 on the live version too); 168 text bar checks. The engine is
  unchanged since round 14 (66/66, 57/57). Not on a real phone.
- **Pull request 79** (another branch: store pictures, a first ECG after the tour, the review prompt, the unlock page) is not in this. It
  conflicts with the redesign in `src/tutorial.js`, to be settled by hand if it is wanted.

## Round 83: the redesign and the new heart go live (2026-12-26)

`claude/redesign-1` rounds 1–15, after the author saw the new bar on the preview: "Go live without the CRT fix". Then `app-1` and the
Android release build (version 1.2.0).

- **The finer AV node and His sliders are in the app too** (asked for; the code is shared, nothing to add). They open with a tap on the AV
  node or His bundle, as before (2026-11-27). Checked with real taps on iPhone 13 and iPad Mini: 21 positions, the PR beside the name.
- **CRT at the app's nominal 100/130** (AV delay sensed/paced): with normal conduction the pulse (152 ms after the sinus node fires) comes
  after the heart's own QRS (136–146 ms): "sinus rhythm with intermittent ventricular pacing". One step of the AV slider is enough for "atrial-sensed
  biventricular paced rhythm" (QRS 103 ms, still fused; 124 ms at step 3, 134 at Mild). The website keeps 60/130 for now.
- **Proposed, not built: another atrial site** (the author would rather keep nominal values). Today's appendage tip is 34 mm from the sinus
  node and senses the P 52 ms after it fires. Measured, sinus 72, DDD 100/130 (tips between the node and today's site):

  | Tip | From the node | Senses at | Pulse at | P wave | QRS seen by the atrial lead |
  |---|---|---|---|---|---|
  | appendage (today) | 34 mm | 52 ms | 152 ms | 2.1 mV | 0.42 mV |
  | lateral wall (on the list) | 22 mm | 41 ms | 141 ms | – | 0.02 mV |
  | low septum (on the list) | 45 mm | 46 ms | 146 ms | – | 0.25 mV |
  | base of the appendage | 13–15 mm | 5–6 ms | 105–106 ms | 2.1 mV | 0.21–0.27 mV |

  The base of the appendage captures every beat, with and without LBBB. To check if it is built: the lead as drawn, the paced P wave, the
  clinic's 290 visits and Training's pacemaker strips, which all use the same site; then the website's 60 goes back to 100.

## claude/redesign-1 round 16: the atrial lead higher on the appendage; CRT scenarios (2026-12-26)

The author: "a different implant atrial implant site so it sits closer to the sinus node to reduce detection delay? I would rather keep
nominal values", then "Move the atrial lead and test crt scenarios".

- **The spot proposed in Round 83 was wrong for ordinary pacemakers.** At 13 mm from the sinus node the lead senses the P at 5 ms, so a DDD
  at its nominal 150 ms paced a healthy heart on every beat (the RV lead feels the own beat at 165 ms); `devicecheck.js` caught it. The P
  has to be sensed after 15 ms (165 − 150) and before 36 ms (the own QRS at 136 − 100).
- **The site** (`leadRaOffMm` [8, 16, 23] mm from the sinus node, in `leadSites()`): the high front of the appendage, by the band to the
  left atrium; found by measuring 64 cells of the upper right atrium, then 32 around the best ones. Senses at **22 ms** (was 52), P 2.7 mV
  (2.1), far-field R 0.32 mV (0.42). The same spot on the normal, LVH, RVH and enlarged-atrium hearts. It is still "RA appendage": old
  links, the clinic and Training use it as they are.
- **Nominal 100/130 on the website too** (it had 60 since 2026-12-25). Read in the pages: "Atrial-sensed biventricular paced rhythm" with LBBB on
  the website and with normal conduction in the app.
- **`tools/crtcheck.js` (new)**, 31 scenarios at nominal settings: normal conduction, LBBB (72, 100, 125 and 145/min, heart failure, first-degree AV
  block, LVH), RVH, RBBB, complete block, atrial pacing, AF conducted and with the His bundle blocked, PVC bigeminy, long AV delays, no LV capture,
  LV or RV first, the seven veins, an enlarged right atrium, and an ordinary DDD with and without block. **31/31**. The old site captured
  only when the own conduction was slowed, blocked or preceded by atrial pacing: 14 of the first 30.
  LV free wall − septum in LBBB: 45 ms without the device, 20 with it (the own septal beat still joins in), 0 with first-degree AV block.
- Known: `stimLog` marks only the second of two pulses given in the same ms as captured (`_pendingStim` holds one), so the RV pulse of a simultaneous
  pair reads "not captured" there. The page's reading is right; the check looks at the tissue under the tips.
- **Checked:** `devicecheck.js` 16/16, `icdcheck.js` 10/10, `disccheck.js` identical, the clinic's 290 visits (the same three pairs under 100 as before, and
  one phrenic nerve patient at 94, which depends on the patient drawn), Training's pacemaker questions (six kinds, three each), scorecard
  66/66, reader 57/57. The clinic's stored episode strips were recorded with the old site and were not recorded again.

## Round 84: the atrial lead and CRT go live (2026-12-26)

`claude/redesign-1` round 16 (the atrial lead higher on the appendage, CRT at the nominal 100/130, `tools/crtcheck.js`), after the author saw the
result: "Go live and build". Then `app-1` and a new Android release build (1.2.0, run 90), which replaces run 88.

## claude/redesign-1 round 17: app version 1.3.0; the app page says the devices are on Android (2026-12-26)

- The author: 1.2.0, with the Rhythm Devices Module, is live on Google Play and has waited for Apple's approval since Wednesday (2026-12-23). The notes
  still had it as not submitted, so the Android runs 88 and 90 were built as 1.2.0. The next release is **1.3.0** (`app/package.json`).
- The app page (`/training`): the module's label says "On Android, iOS soon" instead of "In the next update"
  (`DEVICES_ANDROID`, `DEVICES_IOS` in `tools/learn_pages.py`); no label once both are True.

## claude/redesign-1 round 18: the smart input bar first in Help and the tutorials; the known limits measured again; 1.2.1 (2026-12-26)

The author: "Let's call it 1.2.1 and build the new package for Android and live site. Update the desktop site help pages and tutorial to show the
smart input bar", then "Do we need to update our limitations description?".

- **The name** is "smart input bar" everywhere a user reads it (it was "text bar").
- **Help on a computer:** a page of its own, second in the row: a picture of the bar in use with its three parts numbered, what each does, and a table
  of examples (each one parsed by `quickparse.js`). Getting started has a line on it, with links. The two paragraphs left Control tabs. The page and
  the line are hidden where there is no bar (`.qb`: phones, tablets, the clinic).
- **Tutorials on a computer:** the bar comes right after turning the heart (step 3 of 8; 4 of 17 in the full one), was 7 and 13. The strip's step now also has
  the ✕ clicked, so the tour goes on from a normal heart (anything else typed is reset on the way out). The cards stay clear of the bar.
  The hint of the inferior STEMI challenge says it can be typed too. `tourplay.js` types in the bar instead of waiting for Next.
- **Known limits** (Help → About, computer and phone), each measured on the new heart (the old one in brackets):
  - gone: LPFB's R in III 19 mm (31; textbook 20 at most); RBBB's axis −27° (−51°), −6° over the first 60 ms;
  - wrong: hyperkalemia's T "broader than the classic tent": half as wide as normal (65 against 129 ms at half height), 10 mm in V3;
  - narrowed to LBBB: R in I 3.1 mm, axis +80°; reworded: an old infarct at the apex inverts T in II and aVF (no new Q there now);
  - new: an old proximal circumflex infarct turns the axis to −166° (−138°). The page calls that "left axis deviation": it has no word for an extreme axis.
- **Checks:** quick and full tutorials at 1440×900 and 1280×720; Show me from both pages, the ✕ clicked at once, several items typed, VT shocked from its settings; the tab
  lessons; `phonecheck.js` a and b and the first tour on iPhone 13; `barcheck.js`; 168 text bar checks. The engine is unchanged.

## Round 85: app 1.2.1, the smart input bar in Help and the tutorials (2026-12-26)

`claude/redesign-1` rounds 17 and 18 live, then `app-1` and the Android release build (1.2.1, run 92). The app page says the devices are "On Android, iOS soon".

## claude/redesign-1 round 19: the page names an extreme axis (2026-12-26)

The author: "Yes, fix the axis label and show me on the preview". An axis beyond −90° (to ±180°) reads "extreme axis deviation" in the axis chip and the
saved picture's header, not "left axis deviation" (old proximal LCx infarct, −166°): the limit and the words Training already uses (`ead`).
Only the label changed. Read again on the page, as before: normal +40°, LAFB −50°, LPFB +92°, LBBB +80°, RBBB + LAFB −59°, RVH +133°, VT −80°, CRT-P +119°.

## Round 86: the extreme axis label goes live; Android 1.2.1 rebuilt (2026-12-26)

`claude/redesign-1` round 19, after the author saw it on the preview: "Go live and rebuild the Android package". Then the Android release build
(1.2.1, run 94, instead of run 92) and `app-1`.

## Round 87: 1.2.0 is on the App Store (2026-12-27)

- The app page (`/training`) no longer says "On Android, iOS soon" beside the Rhythm Devices Module (`DEVICES_IOS` in
  `tools/learn_pages.py`): 1.2.0 is live in both stores.

## Round 88: the cell count in Help and the README (2026-12-28)

- Help (Getting started, and About on phones) and the README say **about 45,600 cells**, not 37,000. The old number was the voxelized
  anatomy's (36,993); the heart the site builds (`hypertrophyOptions`, layered left ventricular wall) has 45,607 muscle cells
  (`ECGStudioApp.model.nVox`; 46,820 with the conduction system). Text only: the engine is unchanged.

## claude/redesign-1 round 20: Compare with normal; the saved picture in 16:9; no Learn tab on computers (2026-12-27)

The author: "let's build a compare with normal toggle in the ECG view, where it overlays the current ecg onto a rhythm matched normal", then "Can we just
pre-record the normal PQRST and overlay it on the ECG? then are not simulating 2 hearts".

- **Compare with normal** (the ECG's header, computers): a normal heart's trace in blue under the black one, so blue shows only where the two part. A
  recording, not a second heart (`tools/normalbeats.js` → `src/normal_beats.json`, 117 KB): the P wave at 14 rates and the QRS-T at 14 cycle lengths, apart,
  from the app's healthy heart; `src/normalbeat.js` lays them on the page from the simulation's beat logs.
  - Rhythms led by P waves (sinus, atrial, AV and SA block, PVCs): a normal P at each P, its QRS a normal PR later. A long PR, a dropped beat, the
    beat hidden in a PVC and a delta wave show. QRS onsets within 20 ms are put together.
  - No P, or beats from below (AF, flutter, AVNRT, AVRT, VT, escape in sinus arrest, ventricular pacing): a normal beat at each QRS, onsets together.
  - VF and torsades: none, and the key says so. The QT follows the rest before each beat; the baseline follows the ECG's own (its 0.05 Hz filter).
  - Kept all the time (0.03 ms a frame), so the button fills the page at once, also when paused. Also in the pop-out and the saved picture, with its key.
  - Not on phones and tablets, nor in share links.
- **`tools/normalcheck.js`:** on the healthy heart, sinus 40–170/min, a rate change and sinus arrhythmia, the blue lies on the black: typically 0.04–0.16 mm, 0.6 at most;
  PACs, AF, flutter and atrial tachycardia 0.2–0.6 mm over the QRS-T (their own P, f and F waves).
- **The saved picture** ("too square", the author): always 16:9, 2560 × 1440, on phones too, with larger type; findings run on in lines instead of one each. It took the
  shape of the ECG pane (1376 × 1562 at 1440×900). The library's images change shape when `tools/seo_shots.js` is next run.
- **No Learn tab on the website on a computer** (the author: "it is meant for educators anyways"), and its line in Help → Control tabs. The app keeps it;
  phones and tablets too, where it holds the tutorial and Help. The explanations stay in the code.
- **The pacemaker's box** (the author's screenshot): its row Working / No capture / Undersensing / Oversensing ran out of the box and is gone. The faults are typed, and
  each has its own chip with a ✕.
- **The ECG's line** had gaps a pixel wide at the seams between frames (the live site too): each frame now starts two pixels earlier.
- **Checked:** pop-out, paused, Reset, the heart rebuilt (LVH), VF and after the shock, `?noworker`, `?learn`, `?clinic`, the app's page; `phonecheck.js` a and b,
  `barcheck.js` (three sizes), quick and full tutorials at 1440×900; the boxes of 23 chips. The engine is unchanged.

## Round 89: Compare with normal goes live, as an icon; saved pictures in 16:9 (2026-12-27)

`claude/redesign-1` round 20, after the author saw it on the preview: "The changes can go on the live site, but make the compare with normal button smaller, with
icon only". The button is an icon now (two traces, one in blue; 40 px wide, it was 159), its name on hover and for screen readers; the header keeps its
"25 mm/s · 10 mm/mV" at 1280×720 again. No new app build.

## claude/zealous-volta-oms8gc round 1: five more conditions in Training (2026-12-28)

The author asked for "the five conditions" in the generator. Early repolarization, the
digoxin effect and the pericardial effusion were kept out of Training on 2026-12-26 as too subtle; this request reverses that. They are advanced findings: asked from a
rating of 1700 in Conditions, before that credited when named and free to leave out.

| Finding | Id | Asked when the ECG shows | With |
|---|---|---|---|
| Long QT | `longqt` | QTc ≥ 480 ms | sinus rhythm 52–100/min (slower, Bazett's QTc falls under 480) |
| Early repolarization | `earlyRepol` | J point ≥ 1 mm in two neighbours of V2–V5, the ST falling from it, V6 ST/T < 0.25, no PR depression | sinus rhythm, bradycardia, sinus arrhythmia |
| Digoxin effect | `digoxin` | ST at J+40 ≥ 0.5 mm down and no higher than the J point in two neighbours of I, II, aVF, V5, V6; QTc < 400 | sinus rhythm, bradycardia, AF to 100/min |
| Pericardial effusion | `effusion` | every limb lead under 5 mm, QRS height alternating all along the strip by ≥ 10% (24% here) | sinus rhythm; six in ten with sinus tachycardia |
| LBBB with heart failure | `lbbb` (`a.hf`) | QRS ≥ 150 ms (170–190 here, 126 without) | three in ten LBBBs without ischemia, to 105/min |

- **Heart failure is not asked by itself:** its ECG is the normal heart's (0.3 mm apart at most). It shows as a very wide LBBB, so LBBB is the answer and naming heart
  failure earns the bonus; with an ordinary LBBB naming it is neither right nor wrong. In these the R's first hump is the taller, so the R-peak time falls under the 60 ms
  of the LBBB rule; at ≥ 150 ms the rest of the rule decides.
- **ST elevation** named for early repolarization is neither right nor wrong (it is there, but is no STEMI). ST depression, T inversion and non-specific ST-T are accepted with
  digoxin, poor R progression with an effusion.
- `src/training_vocab.txt`: effusion, early repolarization, digoxin effect, heart failure. Help → Scoring's list of advanced findings names the three.
- **Checked:** the five made one by one and looked at as 12-lead pictures (long QT 5 of 6, digoxin 8 of 9, early repolarization 6 of 6, effusion 6 of 6, LBBB with heart failure 7
  of 7; the two others are drawn again: QTc 469 at 46/min, since kept above 52/min, and an AF too regular in half the strip); the answer-key audit, 90 items, 84 readable, two
  parts of it on these conditions: 0 errors, 0 flags (`keyaudit_check.js` now takes digoxin's ST depression as asked); the words found in Training's list, no page errors.
  The engine is unchanged.

## Round 90: five more conditions in Training go live (2026-12-28)

`claude/zealous-volta-oms8gc` round 1, after the author's go-ahead. No change since that round. On the website's Training; no new app build.

## Round 91: "bifascicular block" is the whole answer in Training (2026-12-28)

For an RBBB with an LAFB, "bifascicular block" scored 70%: it was taken for the RBBB only and the LAFB was listed as missed. It now answers both blocks (`score` in
`src/training.js`: `two`, `both`), also with an LPFB, and the result names the two. An RBBB alone is as before (a bifascicular block is accepted for it, its axis being left).
Checked: 13 answers to RBBB with LAFB, with LPFB and alone; one played on the page (`bifascicular` typed: 100%, both blocks in green); parse check 0 errors. No new app build.

## Round 92: Training and the course off the website (2026-12-28)

The author: Training stays off the website, in the app and in testing only; the course too. Neither was linked, but `ecgstudio.app/app/`, `/app/training.html` and `/?learn` opened for anyone
who had the address. They now go to the app's page (`/training`) unless the browser has the author's preview `?key=` (`src/webgate.js`; the build puts it in the website's pages only). A change to
Training or the course still goes through `milestone-1`: the app is built from it.
Checked on a stand-in website address, 20 cases: both Training addresses and the course (alone, a lesson, `www.`, a phone, a wrong key) go to `/training`; with the preview on, on a branch preview,
from a local file and in the app's own package they open; the simulator, also from a scenario link, is as before. Parse check 0 errors.

## Round 93: fewer buttons (2026-12-28)

The author asked what to take away before more features are added; these are the ones they chose. The website on a computer shows 26 controls (38 before).

- **No lesson over a tab on a computer:** the first click on Rhythm, Blocks, Ischemia, Conditions or Devices no longer opens its short lesson (`initTips` in `src/tutorial.js`, `webDesktop()`).
  Phones, tablets and the app keep them; so does the speed slider. Help's "Show me" still plays each.
- **Rhythm strips** are chosen at the strip itself: its lead name is a button on the paper (`stripTags`), which opens the twelve leads laid out as on the paper (`#stripMenu`); it stays open to
  choose several, up to three (a fourth takes the oldest one's place). The row of twelve buttons is gone. Phones, saved pictures and the pop-out have the names drawn as before.
- **No colour legend** (never used, the author): the button, the ••• switch and the panel are gone, on phones and in the app too; Help lists the colours (View controls; Control panel on phones). The switch
  between textbook axes and the model's lead vectors sat in that panel and went with it: the textbook axes stay.
- **"Drag to rotate · scroll to zoom"** goes after the first drag, for good on that browser (`initDragHint`, `ecgstudio.dragged`).
- **ECG training:** the rating, title and streak on one line, as on Training's home (the points to the next title and "provisional" are gone); without the purchase one line, "Unlock practice by skill
  and reviews", instead of Reviews and the four skills with a lock each. Owners see them as before.
- Contact stays in the header. Checks: a mouse at 1440×900 and 1280×720, phones and tablets by taps, `phonecheck`, `tourplay`, `barcheck`, `coursecheck` 0/3 (113 steps, 0 problems), parse check 0 errors.

## Round 94: two VT sites that look narrow, out of Training (2026-12-28)

The author asked for the task "Fix missing VT questions in Training" again. The fault it describes was fixed in Round 82 and still is: 0 errors in 9,000 draws, VT 83 of 3,000 from the built page's own generator.

- **What the recheck found:** VT from the RV apex and the septum also looks narrow on paper: the reader measures 91 and 107 ms and reads "SVT, no visible P". They were under 120 ms at Round 82 too (92 and
  119), which was missed then; the new heart did not cause it. A student answering SVT was marked wrong. They are left out of Training by the rule that already left out the LV outflow tract (103 ms). The simulator keeps all eight sites.
- **Left in Training:** RV outflow 123 ms, anterolateral 168, inferobasal 192, apical 192, lateral 198. VT comes as often as before, and every other question is unchanged (the same random draws).
- Checked: 15 VT items, three per site, all with the key VT, no other finding, and read as VT; the daily ECG of 2027-01-10 (a VT) on the built page, answered and marked 100%, console clean; parse check 0 errors.
- After a change to the heart, measure the VT widths again (`Sim.vtExitCell`, `tools/reader.js`; the note at `VT_SITES`).

## Round 95: one engine, every product (2026-12-28)

The author wants every engine change in every product without updating each by hand. No page changed in this round.

- The simulator, Training's generator, the course, the clinic and the programmer already share `src/engine.js`: one build is all they need. What did not follow were the recordings made from the engine.
- **`tools/recorded.py`** (new): each recording is stamped with the engine it was made from (`src/recorded.json`; engine, anatomy and torso, for the programmer's episodes also the device; comments do
  not count). It lists the older ones with how to record them again and what to check, and every build names them. The first stamps come from git: the engine at each recording's last commit.
- **Up to date:** the normal beat of "Compare with normal", and the ECG library (the engine's one later change moved the pacemaker's atrial lead; no library page has a pacemaker).
- **Older than the heart of Round 83:** the course's strips and final test (2026-12-08), the programmer's stored episodes, ICD episodes and paced QRS table (2026-12-22). Recording them again can change
  what a lesson or a case says (`learn_strips.js` stopped at six strips on 2026-12-26, one with wrong wording), so it waits for the author.
- CLAUDE.md has the rule: what to do after an engine change, for every product.

## Round 96: extra beats with a bundle branch block, and two kinds of them on one ECG (2026-12-28)

The author, on early atrial beats with a bundle branch block: compare them with the sinus beats to tell them from PVCs. In the generator (`src/training_gen.js`), so in Training (the app's next build).

- **PACs, atrial couplets, bigeminy, trigeminy and runs of SVT now come with LBBB, RBBB and WPW.** The rules allowed them, but the check wanted a narrow QRS, so every such ECG was thrown away. An early beat now
  counts as atrial when its QRS is the sinus beats' own (`likeSinus`: the 12 leads over the QRS against the mean sinus beat, and no more than 30 ms wider). Its line then says "with the same QRS as the sinus beats".
- `compatible(…, mix)` and two kinds of extra beats in `simulate`: atrial and ventricular ones on one ECG, each at its own times. Not drawn in Training.
- `build(rec, { loose: true })`: for ECGs with several findings whose key a person looks at. A rhythm the blind reader takes for another behind them is kept, and the twins are not made (a third of the time). Training does not use it.
- Checked: 12 items with extra beats that Training could make before are the same to the sample, key and lines; 24 new mixes, up to five findings, read as planned.


## Round 97: a link that opens Training in the app (2026-12-29)

- `https://ecgstudio.app/practice/` opens Training in the iPhone app (a universal link: `.well-known/apple-app-site-association`, the entitlement `app/ios/App/App/App.entitlements`); without the app the page
  `practice/index.html` goes on to the App Store, Google Play or, on a computer, `/training/`. Android: `ecgstudio://practice` (an intent filter in the manifest); a page links to it as `intent://practice#Intent;scheme=ecgstudio;
  package=com.ecgstudio.app;S.browser_fallback_url=<Google Play>;end`, which goes to Google Play by itself without the app.
- `src/shell.html`, "Links": both open Training, also when the link starts the app; Training that is already open stays as it is. Other addresses are ignored.
- App versions built before this round don't take the link: the button ends at the store page, which has Open. Before the first iPhone release with it: `docs/APP.md`, "Links into the app".
- Checked with a stand-in for the phone's side (Capacitor's App plugin), not yet on a phone.

## Round 98: Training's simulator links carry extra beats and escape rates (2026-12-29)

- `linkOf` (`src/training_gen.js`) left out the extra beats: an ECG with PVCs, PACs, bigeminy, couplets or runs opened in the simulator as plain sinus rhythm. It now writes `ec=` (the simulator repeats one kind; of two on
  the same ECG, the first), and the escape rhythm's rate (`je=`, `ve=`; both 0 for asystole and ventricular standstill, which opened with an escape rhythm). ECGs and answer keys are unchanged.
- Checked by opening the simulator from 31 links and reading its interpretation.

## Round 99: the page for educators

`ecgstudio.app/educators/` (the author: "a promo page or link to edu page … from ecgstudio.app"): what the classroom at edu.ecgstudio.app does, in the classroom's colours, with "Ask for an invite" (the
contact page) and "Sign in". Source `src/educators.html`, written by `tools/learn_pages.py` (logo, year, author; also in `sitemap.xml` and `llms.txt`); its pictures, `educators/img/`, are screenshots of the
classroom with made-up students. "For educators" links to it from the simulator's header (computers) and menu (phones), and from the header of the ECG library, `/training` and the contact page; not in the app
(`html.inapp`).

On the author's word, the header on computers has only two buttons, each in its own colour, "For Educators" (blue) and "Get the app" (red); Help and Contact are behind the menu button at its end; Share, an icon, is beside Save PNG
(`#topMenu`; `body.m`, phones and tablets, keep their own menu). The page's banner is pink (it ran into the blue bar above it), and no shape is as yellow as the buttons.

## Round 100: the app's light and dark look (2026-12-29)

The author: a friendlier, more colourful app, with dark mode still there. In the app only (`html.lk`, with `lt` or `dk`); the website is unchanged.

- `src/look.css`, put after each page's own style by the build: each part has its colour (simulator yellow, Training blue, course pink, Device clinic green), the main button is yellow, the heart and the programmer's tracings stay
  on dark. In dark, the bars are dark with a line in the part's colour. The heart and the ECG go edge to edge, square; the panel over the ECG keeps its margin and rounded top, so it is seen to be something to put away. The
  open tab has a line on its top edge. The buttons on the heart are white, black when chosen. In dark the reading's row (#304152) stands apart from the heart's background (#13202b).
- `src/theme.js`: follows the phone's setting until "Dark mode" in a ⋯ menu (simulator, Training, course, clinic) says otherwise (`ecgstudio.theme`); switched back to what the phone has, it follows the phone again. The shell passes
  a switch on to the other modules. The strips behind the phone's status bar and home bar take the colour of the page's edge, and the clock turns dark on a light one (Capacitor's SystemBars; not yet seen on a phone).
- `#mFull`, on phones: a button in the ECG's corner opens the full ECG, as the double tap does.
- Checked: phonecheck a and b, the quick and Training tutorials, coursecheck (338 steps), barcheck 1440x900, tablets both ways; the website's elements, colours and places the same as before.
- In a clinic visit the device and its settings ("ICD", "VVI · 40 /min") are in the bar beside "Device clinic" instead of a bar of their own; the "Tachy therapies off" badge is in the patient's row.
- Open: in the headless browser the heart of course step 2.1 (3) is black while its ring pulses, though the canvas is drawn; the version before this round does the same. To look at on a phone.

## Round 101: the lower rate follows the slider (2026-12-29)

In the device's settings over the heart (its chip), the lower rate's number stayed at the old value while the slider moved (the author): it was redrawn from the device's settings, which changed only when the slider was let go.
The device is now programmed at each step, as the rate slider does it (`setLower`, `src/app.js`). Checked with a real mouse and the arrow keys, DDD in sinus rhythm and VVI in complete AV block.

## Round 102: how fast the breathing is, in sinus arrhythmia (2026-12-30)

The author: one slider on the sinus arrhythmia chip, most pronounced with slow breathing, as in people. 8 to 24 breaths a minute, 12 as before (±18%); ±21% at 8, ±10% at 24.
At 72/min the longest and shortest RR are about 342 ms apart at 8, 275 at 12, 139 at 24.

- `breathing(b)` and `BREATHS` in `src/quickparse.js`, so that the classroom's generator has the same; the engine is unchanged (`setSinusArrhythmia`). Training still draws its own (10–15 breaths, ±15–22%).
- The slider is under the chip over the heart (computers) and under the active condition in the Conditions tab (phones too). Typed: "sinus arrhythmia 20 breaths/min".
- Share links carry it (`sar=`); a sinus arrhythmia opened from Training now has its chip too (it had none).

## Round 103: any rhythm under an escape, and what a rhythm cannot show (2026-12-30)

The author: "sinus rhythm, complete AV block, ventricular escape rhythm" on one typed line, each rate set by itself, and any underlying rhythm (flutter, AF…) under an escape; in Training, the classroom and the simulator.

- Simulator (`src/quickparse.js`, `src/app.js`): that line is understood; an escape typed alone still stops the sinus node, and that is now a "Sinus arrest" chip whose list offers every rhythm: choosing one keeps the escape and
  puts a complete AV block between them. The rhythm always has its chip; chips with settings have an arrow. AF and flutter over a complete block show no ventricular rate of their own. Read as text too: "AV node 45%", "activity 50%".
- What a rhythm cannot show is said and left out when both are typed together: extra atrial beats in AF or flutter, any extra beat in AVNRT, AVRT or VT, SA block when the sinus node does not lead. Before, the line was taken and the rhythm quietly
  became sinus.
- Training: `afChb` and `flutterChb` (`src/training_gen.js`), complete AV block over AF and flutter with a junctional (40–58) or ventricular (28–40) escape; rare (weights 0.2 and 0.15). The key is complete AV block; the atrial
  rhythm or the escape named alone is half. 16 of 16 built.
- (Training took one rhythm in an answer; two since Round 104.)
- Checked: quickcheck 181/181, parsecheck, barcheck 1440x900 and 1280x720, a small key audit (4 items, no flags). Phones have no chips over the heart; the Rhythm tab was not checked under an escape.

## Round 104: answers with two rhythms, in any order (2026-12-30)

The author: an audit of the rhythm and finding combinations, scored correctly in Training and the classroom; then "the student can enter anything they want at any time, one finding/rhythm at a time", with at least one rhythm before Submit and a small
hint while there is none.

- Training, the classroom and the course's typed questions: no steps "1 Rhythm" and "2 Findings". One box takes rhythms and findings in any order, by the best match; Submit is dimmed and the box says "add a rhythm to submit" until there is one.
  Help and the tutorial's cards say so.
- An answer key may have a second rhythm, `under`: the atria's own under an AV block or a pacemaker (AF under a complete block). Each is half of the rhythm's 40%. `also`: rhythms true of the ECG but not asked (sinus rhythm under a block, the escape, SVT
  for AVNRT): neither credited nor counted. Any other rhythm costs what a wrong finding does, unless it only stands in for one that was missed. `alsoOf` in `src/training_gen.js`; `score` in `src/training.js`. The classroom's scorer is proven equal
  by its own test (19,000 random answers).
- Over AF or flutter the escape and the complete block are equal answers (the author, after trying the test ECGs): AF with junctional rhythm is 100%, and naming all three too (`same`). In sinus rhythm the escape alone is still half.
- New in Training: ectopic atrial rhythm with Mobitz I (`ectMobitz1`) and atrial tachycardia with 2:1 block (`atBlock`), weight 0.35 each.
- `app/training.html?test`: five fixed ECGs with two rhythms, one after the other, not rated and not kept (`TEST`), to try them without waiting for one.

## Round 105 — every rhythm with every finding (2026-12-30)

The author asked for an audit of the combinations: what is overwritten, what cannot be asked or marked. Every rhythm was put together with every finding (1,617 pairs) as typed ECGs, and pairs typed one after the other on the simulator's page.

- Engine: the ventricular escape sits in the left posterior fascicle, so LPFB beside a complete block silenced it (standstill). With that fascicle blocked it fires from the Purkinje focus under it (`_step`, `at`).
- Simulator: hypertrophy, RV strain and heart failure rebuild the heart, which lost the rhythm, the blocks and the occlusions. `heartNow`/`heartBack` (app.js) carry them over (arteries by branch and how far along: the hearts' vessels have other node numbers).
- Simulator: what is typed is checked against what is on the heart already (`qNow`, `fit` in quickparse.js), by the same rules as a whole line. PACs typed onto AF no longer end the AF: they are named as not visible. An escape typed onto AF, flutter or another atrial rhythm keeps it and adds the complete block. Not visible either: an AV block in AVNRT and AVRT, a partial AV or SA block under an escape with the sinus node stopped.
- Training: PVCs, couplets and non-sustained VT also with an ectopic atrial rhythm; PVCs also with junctional and accelerated junctional rhythm (`LOW`). After a couplet in a junctional rhythm a P wave returns, so not there.
- Readable (the author: "ensure that new combinations remain readable"): every new combination drawn on Training's page and with the classroom's drawing and looked at. AF with a complete block shows coarser f waves (`afBlockGain`; ordinary AF is unchanged): II 0.6 → 1.5 mm, V1 0.2 → 0.55 mm. Flutter with a complete block avoids escape rates at a whole ratio to its 290/min (Training; the classroom's usual escape there is 45 or 34). An ectopic atrial rhythm with extra beats has the low right focus. The classroom's keys name a dropped beat only where one shows (Mobitz I in ventricular bigeminy hides them all: a long PR), and no bundle branch block behind a ventricular escape. Training's measurements were cut on a short phone screen (`#meas`).
- WPW with an AV block (the author: "it should just say sinus with WPW, as CHB cannot be seen"): the simulator read the block's setting and said "Complete AV block with junctional escape". With beats coming down the pathway (`byPath`, app.js) no AV block is named; the classroom's key too.
- Engine (device.js, `noBeat`): in a heart that has only just started, the pacemaker counted the upper rate limit from a beat that had not happened: first tracked beat late (462 ms), second early (544 ms later), which began VT over an old infarct. Now 172 ms and then regular.
- Text bar and classroom: early atrial beats cannot be seen in a ventricular escape rhythm or AIVR (silent atria) or a junctional rhythm of 110/min or more; named so. The classroom's keys ask an extra beat only if it came, no Q waves beside a narrowing alone, failure to capture when the lead lies in scar (proximal RCA); antidromic AVRT is started first and the condition added after.
- Classroom, from the last audit: a pause behind a pacemaker is asked only where it shows; a slow sinus node's pause waits for a later escape (30/min), as the junction at 48/min covered it. Checks: reader 57/57, scorecard 66/66, devicecheck 16/16, crtcheck 31/31, icdcheck 10/10, disccheck 11/11, the clinic play-through.
- `rhythmLine` crashed when an ECG was read as a rhythm that is not in `RHYTHMS` (since Round 104; found by the classroom's topic check before it was published). Run its `test/topics.js` after a change to the generator.

## Round 106: sinus arrest, a finding of its own (2026-12-31)

The author: "Why is sinus arrest not a finding I could add for typed answers?" It was only another name of "Sinus pause". Now a term of its own (`sinusArrest`, `src/training_vocab.txt`), in Training, the course and the classroom.

- On an ECG with a pause, "sinus arrest" is fully right, as before (`SAME_FINDING`). With the sinus node silent for the whole strip (junctional, accelerated junctional, idioventricular, AIVR, now also asystole) it is true and never needed; "sinus pause" still counts there too (`TWIN`), so ECGs whose key was made before are marked as they were.
- Where a teacher asks sinus arrest and "sinus pause" is typed: half. Over AF, flutter or conducted sinus rhythm without a pause it is wrong.
- The simulator already said "Sinus arrest"; nothing changed there. No engine change: the recordings stay.

## Round 107: a visible escape rhythm has to be named, and rightly (2026-12-31)

The author: "A visible escape rhythm should be required", "differentiating between junctional and ventricular escape should also be needed". Behind a complete AV block it was only "also true".

- Complete AV block in sinus rhythm: the block and its escape are half of the rhythm each. Only one of them, or the block with the wrong escape: half. Sinus rhythm stays "also true".
- Over AF or flutter the escape is the second rhythm and says the block as well (Round 104 stays: AF with junctional rhythm is complete). AF with the block alone: three quarters, the escape listed as missed.
- `escOf` (`src/training.js`; the same in the classroom, proven equal by its random answers) finds the escape in the key as it always was, so ECGs made before follow the rule too. A key that does not know the escape (a teacher's own picture named only "complete AV block") does not ask it.
- They can be told apart on the ECGs (measured): junctional 84-86 ms at 44-56/min, ventricular 131-161 ms at 28-38/min. Junctional with a bundle branch block is wide (127-133 ms at 46/min): the rate and the typical block shape tell.
- The course: its "complete AV block" question now takes the escape named besides (it was marked wrong); the block alone stays right there, as the question only teaches the block.

## Round 108: pacing dependent patients in the Tachy clinic (2026-12-31)

The author: "I went through about 10 scenarios and not a single patient was dependent"; "use the same dependency ratio for tachy patients. Allow for no escape rhythms on dependent patients." None could be: `dependence()` covers pacemakers only, and every ICD patient had their own conduction.

- About 20% of the Tachy clinic's patients are now pacing dependent, as in the Brady clinic (20% of 3,000 generated; `ICD_DEP_P` 0.31 of the nine cases that can be). Half have no escape rhythm at all, half a ventricular one at 20-28/min (both clinics).
- Single chamber ICD: permanent AF in complete AV block (or the AV node ablated), VVIR 60. Dual chamber ICD and CRT-D: sinus rhythm in complete AV block, tracked. The counters show about 99% ventricular pacing; "Pacing dependent" is in the answer key; a mode without ventricular pacing is harm, a lower rate under 50 is not accepted.
- Not in the fast AF and sinus tachycardia cases (they need the patient's own conduction), T-wave oversensing and the far-field R case (their stories are about own beats on exertion; paced, the far-field recordings came out treated each time).
- Stored episodes with paced beats: seven kinds `-dep` (`tools/clinic_icd.js`) and `vtl-chb` (`tools/clinic_episodes.js`), three each. Muscle noise and lead noise stop the pacing, so lead II shows no beat until the noise ends or the shock comes: those patients fainted, and their stories and answer keys say so. During the visit both cause short pauses (3-4 s, light-headed), not a faint; `ringFx.lose` (device.js) sets the share of pulses lost at a break.
- `?clinic&dep=1` (or 0) makes every patient who can be dependent so, for previews; `DEP=1 node tools/clinicplay.js`.
- Checks: clinicplay 100 for the nine cases and six combinations dependent, and for all tachy cases as before; devicecheck 16/16, icdcheck 10/10, disccheck 11/11, clinic_strips. The older recordings were not made again.

## Round 109: the audit of Training's rhythm answers (2027-01-01)

The author: "can we run an audit of training's reader and answers? Since the changes to how rhythms can be simulated there's a lot more variety now". The answer-key self-test (`keyaudit_*.js`) looks at ST, Q and T only and leaves out the wide rhythms; nothing checked the rhythm answers.

- New: `tools/rhythmaudit_gen.js` (N ECGs of every rhythm Training can draw, with the engine's own atrial and ventricular beats; about 4 s each; `SEED=`, `AGAIN=`) and `tools/rhythmaudit_check.js` (the key, the numbers shown and the explanation against those beats by its own rules; `V=1` lists all, `T=1` the blind reader's names). First run: 30 of each of the 37 rhythms, 1,110 ECGs, samples of each rhythm looked at. About one ECG in ten, as Training draws them, had something wrong, mostly a number or an explanation.
- Fixed (`src/training_gen.js`):
  - Sinus rhythm beside extra beats was named by the average rate: a sinus bradycardia of 55/min with a run of VT was "sinus rhythm", 92/min with atrial bigeminy "sinus tachycardia". Now by the sinus beats; the name by the average is right too.
  - Torsades showed 100-130/min; it is about 260 (the engine logs every second or third beat of it). No RR interval is marked on it.
  - Irregular flutter was explained as "3:1 block", and with a run of VT the ratio came from the average rate. Flutter waves are no longer taken into the QRS (128 ms for 86), nor read as WPW, IVCD or a QTc; the ST and T on them are neither right nor wrong.
  - The PR of an atrial tachycardia showed 400 ms for 145, and first-degree block was credited for it. Where the reader is more than 25 ms from the engine, the engine's PR is shown.
  - Naming first-degree block where the conducted beats have a long PR (most 2:1 blocks) cost points: now also true.
  - Long QT: with a QTc shown of 480 or more behind a wide QRS neither right nor wrong; not credited under 450.
  - Beats dropped only at the very end of the strip: another ECG is made.
- No engine change: the recordings stay. The blind rhythm reader names another rhythm in about one ECG in eight (extra beats, coarse AF, low P waves); it does not decide the answers, except that a flutter it cannot see is made again.
- Checked after: the flagged ECGs made again and 555 new ones (15 of each rhythm) have none of these left; `keyaudit_check` on them 0 flags in 327 readable; reader 57/57, scorecard 66/66.
- The author: "Make it Mobitz 1. Do we need to update our standard checks?" Wenckebach with 2:1 pairs between (PR 240, 400, drop): Mobitz I, Mobitz II half, where the PR lengthens before the dropped beat in two cycles or more and in most of them; 2:1 throughout stays Mobitz II, and so does a mix with a fixed PR (the ruling of 2026-11-22).
- The standard checks missed all this: the reader and the scorecard read the engine, not the answers, and the answer-key self-test looks at ST, Q and T only. `tools/trainingcheck.js` runs both audits over 32 saved ECGs that had a wrong answer and 2 new ones of every rhythm, and ends with exit code 1 when something is wrong.

## Round 110: the audit of the simulator's own reading (2027-01-02)

The author: "Audit the simulator". The reading over the ECG (rhythm line, numbers, findings) was written for sinus rhythm first; combinations came later and nothing checked them.

- New: `tools/readingaudit_gen.js` (types a line into the built page, runs 18 s on a clock driven by hand, keeps what the page says beside the engine's own beats; 3-6 s a line) and `tools/readingaudit_check.js` (what is said against those beats, by its own rules; `V=1` lists all, `T=1` every reading). First run: 40 rhythms with 28 partners, 66 settings of the AV sliders, 143 of the arteries: 1,324 hearts.
- Fixed (`readEcg()`, `structFindings()`, `ischFindings()`, `qtTangent()`, `learnHTML()` in `src/app.js`; no engine change):
  - Complete AV block in AF, flutter, ectopic atrial rhythm, WAP/MAT and atrial tachycardia is named, with its escape rhythm; the lesser blocks too, in rhythms with P waves.
  - Findings (infarct, hypertrophy, pericarditis, hyperkalaemia, WPW...) are read in AF, ectopic atrial rhythm, WAP/MAT and atrial tachycardia too; in AF, MAT and complete block on the mean of the last six beats. Flutter and the re-entry rhythms: only hypertrophy and hyperkalaemia, as their waves lie on the ST.
  - A bundle branch block is named behind a junctional escape, and no longer on VT, antidromic AVRT or a ventricular escape. Infarcts are not read on ventricular beats.
  - No PR interval and no first-degree block on junctional beats; "PR dissociated" only where there are P waves; a junctional or ventricular focus running back up a pathway is no AVRT.
  - Names by the rhythm's own beats without extra beats, held within 4/min of a limit (AF at 60 changed its name every second). Blocked PACs and P waves behind PVCs are no AV block.
  - LBBB: no Q waves, lost R waves or T inversion read as an infarct. LBBB and LVH: only ST elevation above 25% of the S counts. RBBB: its T inversion in V1-V3 is its own. R waves are not "lost" in leads with reciprocal depression. Old distal LAD infarct (Q in V3-V5): anterior too. No Brugada beside an infarct, no atrial enlargement from severe hyperkalaemia, a P on the T or a retrograde P.
  - Flutter with WPW: pre-excited. Torsades: no QRS width. The QT does not take the next P for the T.
  - WAP/MAT with enlarged atria can turn into a circuit of 285/min with 2:1 conduction in the engine: read as the flutter it is.
  - Second diagonal and posterolateral branch could be typed but did nothing (not drawn): the nearest artery is offered.
- Left as they are: pericarditis is not read in a junctional rhythm (the P in the ST hides it); LVH is not read where an old infarct took the R waves.
- Checked after: the whole set again, then the 158 hearts touched by the last fixes; what remains marked is right when looked at (the rate crosses a limit, a tachycardia that does not start in an inferior infarct).
- Standard check: `tools/readingcheck.js`, 49 hearts, ~1.5 min.

## claude/zealous-volta-oms8gc round 111: a copy of the simulator for signed-in instructors (2027-01-02)

The author: "I want to give edu instructors their own copy of the model, devices and programmer", then "Build it". `window.ECGEdu`, set before the page's scripts by whoever makes that copy, switches on the programmer
(`PG`, `progOwned()`), and switches off the course, the Device clinic, For Educators, Get the app and the service worker; its share links lead to ecgstudio.app. The course's and the clinic's scripts have ids
(`learn-js`, `clinic-js`) so that the copy can leave them out. The public website and the app are as they were: the programmer is still not on ecgstudio.app.

## claude/zealous-volta-oms8gc round 112: the instructors' copy says what is on the heart (2027-01-02)

`ECGStudioApp.link()` gives the link of the present scenario (`scenarioLink()`), so that the page around the instructors' copy can open the heart again as it was. Nothing changes on the website. Checked: parsecheck 0 errors,
phonecheck a, barcheck 1440x900 0 failures.
