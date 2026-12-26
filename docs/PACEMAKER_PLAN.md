# Pacemaker and ICD module: plan

Status: **built and live** (merged into `milestone-1` on 2026-12-19, Round 71; built on `claude/pacemaker`, plan 2026-12-12). The website has devices at nominal settings with lead positions only; the app has the programmer and the Device clinic, sold as the Rhythm Devices Module (`docs/APP.md`, Billing). S-ICD dropped by the author (2026-12-18). The sections below are the original plan and the build log.

## Scope the author wants before release

- Devices: single chamber, dual chamber, CRT-P, ICD (single and dual chamber), CRT-D. (S-ICD dropped by the author, 2026-12-18.)
- A generic 3D model of the generators and leads, including LV leads on the coronary sinus and multiple pacing
  configurations on quadripolar leads.
- Pacing sites: apical, septal, and conduction system (His, left bundle branch area).
- Tap the generator to interrogate it.
- A full generic programmer with EGMs: all typical settings, including LV vectors and timing, ICD programming, monitoring
  and therapy zones; modes AAI to DDD.
- Put the heart in a chosen condition and watch the device work at the programmed settings.
- Interrogation scenarios: lead dislodgement, rising and falling thresholds and other problems.

## Interface: three places, each with one job

### 1. The 3D view: implant

- A new **Device** tab beside the existing control tabs, with one job: choosing the device (single chamber, dual chamber,
  CRT-P, ICD, CRT-D; S-ICD dropped).
- The generator appears in the left chest and the leads thread in.
- Lead tips move by tapping marked sites: RA appendage, RV apex, RV septum, His, left bundle branch area, coronary sinus
  branches (lateral, posterolateral, anterior).
- With no device the simulator looks exactly as it does today.

### 2. The programmer: a full-screen overlay

- Tapping the generator interrogates it and opens the programmer over the app (a programmer is a tablet beside the
  patient; this suits tablets best).
- Layout:
  - top bar: device, battery, lead status;
  - side tabs: Summary, Parameters (Brady, Tachy, CRT), Tests (threshold, sensing, impedance), Episodes, Diagnostics
    (counters, % paced, histograms);
  - bottom, always visible: live EGM channels, event markers and surface lead II.
- Two rules against clutter:
  - **only what the mode uses** (AAI hides AV delays and ventricular settings); common settings shown, the rest under
    "More";
  - **changes wait for Program**: changed values are highlighted and apply only on **Program**, as on a real programmer.
- Phones: the programmer fills the screen, the EGM at the top, the tabs at the bottom.
- Generic look: no manufacturer's layouts, marker names, colours or names (trademarks).

### Decided after the mock-up (the author, 2026-12-14; mock-up https://claude.ai/artifact/4a4jUDuDMZWvQvXJqduHg6)

- Where Devices lives: on phones and tablets, a **pacemaker button** beside the ••• menu (outline with no device; the
  mode, e.g. DDD, in the accent colour once implanted) opens the Devices sheet (round 17; it replaced the ••• menu item
  first planned); on the desktop, a **Devices** tab after Conditions (Rhythm, Blocks, Ischemia, Conditions,
  Devices, Learn).
- Lead tips are **dragged** on the heart and snap to the nearest site (RA appendage, high lateral RA, low septal RA; RV
  apex, RV septum; CS branches). The programmer does not show lead position.
- **The programmer is app only (possibly paid).** The desktop adds a device at nominal settings only; tapping the
  generator there points to the app.
- Programmer (phones full screen): EGM panel at the top (A EGM with A markers directly below it, V EGM with V markers,
  lead II; tap a channel's name for its gain, × removes it, "+" adds it back); tabs at the bottom: **Summary, Diagnostics, Parameters**.
- Summary: Battery, Mode, Lower and Upper rate at the top; a table with one column per chamber (A, V; CRT: A, RV, LV)
  and rows Sensing, Impedance, Threshold; tapping a row opens that test.
- Summary is compact: two lines (Battery, Mode; Rates as lower/upper, e.g. 60/130, and AF burden as the percentage of time
  in mode switch) with no boxes, then the tests table, then an episode
  summary (VHR, AHR, mode switch; counts with "new"). There is no Episodes tab and no badge on the tabs; tapping an episode
  type lists its episodes.
- Tests are manual: each opens a setup (chamber, test mode, test rate; threshold also starting amplitude, pulse width,
  step, beats per step, AV delay in dual modes) before Start; the threshold test steps down until the user taps
  Capture lost.
- Parameters: sections of tables that fold (a heading with a short line naming what is in it; a dot marks a section with
  changes waiting), so that long CRT-D settings stay manageable; each value set in a pop-up **drum picker** (a wheel
  spun by a finger or dragged with a mouse); changed values wait (amber) for Program or Undo.
  - Pacing (first): mode, with the rate-responsive modes in the same list (AAI, AAIR, VVI, VVIR, DDD, DDDR, DDI, DDIR,
    VDD, AOO, VOO, DOO; no separate rate-response line), then amplitude, pulse width, sensitivity and polarities per
    chamber.
  - Rates: lower rate, max sensor rate (R modes), max tracking rate, mode switch and its rate.
  - Timing: AV delays, refractory periods, blanking periods.

### 3D hardware (claude/pacemaker rounds 12–15)

- The generator is a small 3D model fixed at the top right of the heart's view (the author, 2026-12-14): a rounded can (flat
  top, round bottom) with a clear header, the leads leaving the header's side (a coloured seal at each bore) and fading
  out. Its place on the screen is fixed (top right, by the left clavicle); its orientation is the implanted one (face to
  the skin, the header up and toward the midline, flush with the can's lateral edge, the leads leaving medially) and turns
  with the heart. Shaded with its own matcap; a tap opens the programmer. It is not joined to the leads in the heart.
- The leads are drawn in the heart only: from above the SVC, where they fade out, through the blood of the RA and RV
  (`Model.leadPath`: a shortest path through the cavities kept toward their middle, smoothed). Each has a ring electrode
  10 mm back and a coloured tip (A blue, V red), shown through the heart wall.
- Dragging a tip shows the chamber's sites as rings and snaps to the nearest, with its name.
- The leads have slack (round 16): the atrial lead drops into the low RA and hooks up into the appendage (the J); the RV
  lead sags toward the RA floor before the valve; a septal lead goes down toward the apex and curves up onto the septum.

### Devices tab (desktop, round 16)

- A tab after Conditions: device cards (Single chamber, Dual chamber; CRT-P, ICD, CRT-D, S-ICD later), the lead sites
  (also set by dragging the tips), "DDD 60, nominal" or "VVI 60, nominal", Remove, and a note that the programmer is in
  the app. Reset removes the device. Phones and tablets: the pacemaker button beside ••• (round 17).
- The device runs in the simulation worker (`Sim.setDevice`, built at the first step). The reading names paced rhythms
  (atrial paced, AV sequential, atrial-sensed ventricular paced, ventricular paced, intermittent pacing); pacing pulses are
  not counted as PACs or PVCs; a mostly paced QRS is not read for bundle branch block; with DDD tracking the PR chip
  becomes the AV delay (measured from the P's onset: the sensed AV delay plus the time for the P to reach the lead).

### The programmer, first version (round 19)

- `src/programmer.js` (built into the simulator page after `src/device.js`): the app's (and `?prog` on the website, for
  previews only). Opens from the 3D generator or **Open programmer** in the Devices sheet; **End session** closes it. The
  3D heart is not drawn while it is open.
- Live EGM panel at the top (A EGM and its markers, V EGM and its markers, lead II; a sweep at 100 px/s, ~4 s on a phone).
  The device's feed (`Device.drain()`: the displayed EGMs at 1 kHz, the markers, the counters, the sensed P and R, the time
  in mode switch) comes with each worker snapshot (`dev`), or from the page's own Sim with `?noworker`.
- Summary: Battery and Mode; Rates (lower/upper) and AF burden (time in mode switch); the leads table (sensing: the median
  of the last 8 sensed P or R waves; impedance; threshold, set values until the tests exist); episodes (VHR: 8 sensed V
  intervals faster than 180/min; AHR: 8 atrial intervals faster than 175/min; mode switch: the device's), "N new" until the
  session ends, each with a 6 s EGM (2 s before the onset).
- Diagnostics: AP/AS/VP/VS percentages and counts since implant, AR and VR, mode switch episodes and time.
- Parameters: Pacing, Rates, Timing; folding sections with a line naming their contents and an amber dot for waiting
  changes; drum pickers; Undo / Program (`Sim.setDeviceProgram`, kept on `ui.device.set`: a lead moved or the simulation
  restarted keeps the programmed settings). Only what the mode uses is shown. Pace and sense polarity are separate
  (`aPacePolarity`, `vPacePolarity` in the device). A single chamber device offers VVI, VVIR, VOO.
- Not yet: the threshold, sensing and impedance tests; channel gain and removing channels; diagnostics histograms; the
  website's Devices tab still says the programmer is in the app.

### The programmer, second version (round 20)

- Where it sits: over the heart's pane on the desktop and tablets (the 12-lead stays in view); full screen on phones
  (a sideways phone shows only the 12-lead, so the programmer takes the whole screen there too).
- Top right: minimise (a chevron). The session stays open and changes not yet programmed are kept. The foot of the
  Summary: **Export report and end session** (a PNG: device, leads, episodes, what changed this session, the programmed
  settings; shared or downloaded). Waiting changes must be programmed or discarded first.
- EGM: a 32 s buffer (the sweep spans up to 16 s on a wide pane; markers were dropping out when the sweep was longer than
  the old 8 s buffer); the rate ("A 72  V 72 /min", the last 5 intervals) at the top right.
- Summary: Battery shows the years left only (ERI when that exists; never "OK"); the leads table shows today's test or the
  last visit, a **Test now** badge on each row until it is tested this session, and each cell opens its test; **Pacing**
  (A %, V %) under the table opens Diagnostics; the episode rows show the longest episode.
- Diagnostics: AP and VP percentages only; the AAI-DDD box; atrial and ventricular rate histograms (10/min bins); the
  mode switch box; trends over 12 months (battery voltage and impedance, lead impedance, capture thresholds, P and R
  amplitudes). Trends before today are simulated and say so; today's tests are dots.
- Tests (manual): threshold (chamber, mode A: AAI, DDD, AOO / V: VVI, DDD, VOO, rate, starting volts, pulse width, step,
  beats per step, AV delay in DDD; the output steps down until the user taps **Capture lost**: the result is that step
  plus one); sensing (chamber, mode A: AAI, DDI / V: VVI, DDI, DDD, a low rate 30–60 so the heart's own beats show; the
  median of 5 sensed waves); impedance (1.5 s). Test settings are temporary (`Sim.setDeviceTemp`) and restored when the
  test ends or is left.
- Episode definitions: AHR is a diagnostic record made in any mode with an atrial lead, mode switch on or off: 5 atrial
  intervals faster than 170/min (the mean). VHR: 8 ventricular intervals faster than 160/min. Mode switch is a behaviour of
  the tracking modes (8 intervals, 170/min); short atrial runs count as AHR without a mode switch. Rates set by the author
  in round 22 (VHR 160, AHR and mode switch 170), adjustable under Parameters, Detection.
- **AAI-DDD** (and AAIR-DDDR): AAI timing with ventricular sensing. One atrial cycle with no ventricular event (an
  unconducted P) switches to DDD at the next atrial event, with a backup ventricular pulse 80 ms after it. Conduction
  checks: the first 1 min after the switch, then doubling after each failure up to 16 h; a check is one atrial cycle in
  AAI right after a ventricular event; if it conducts, the device stays in AAI, if not it costs one dropped beat and
  returns to DDD. Markers "→DDD", "→AAI".
- Not yet: channel gain and removing channels; the reading names the programmed mode during a test's temporary mode.

### The programmer, round 21 (the author's review of round 20)

- Summary: one leads table, Pacing (A %, V %) first, then Sensing, Impedance, Threshold; each whole row is tappable and
  has the small arrow (Pacing opens Diagnostics, the others their test). No "Test now" badges. Two buttons at the foot:
  **Export report** and **End session**.
- Sensing and impedance test both leads at once (sensing: DDI or DDD for a dual chamber device, VVI for a single; the
  median of 5 sensed P and 5 sensed R waves, or "no intrinsic …" for a chamber with fewer than 3 after 12 s).
- Threshold: the test rate defaults to 90/min. Each tested pulse's output is written beside its marker on the live EGM.
  **Capture lost** restores the programmed output at once and shows the last 5 s of EGM with the outputs; the user taps
  the first pulse that did not capture, and the threshold is one step above its output (**Save threshold**).
- The programmer's EGMs no longer show pacing spikes (`Device.drain()` sends the display-filtered EGM without the
  pulses' artifacts).
- Battery impedance in Ω.

### The programmer, round 22 (the author's review of round 21)

- Labels: the ventricular lead is "RV" everywhere (table columns, EGM "RV EGM", settings "RV amplitude" …, trends, the
  report), since an LV lead comes later. Marker codes (VS, VP) are unchanged.
- Every EGM channel the device has is shown whatever the mode or test (`Device.drain()` samples a channel the mode does not
  sense for the display only).
- Threshold test: no Stop (Capture lost does the same); "Select where capture is lost" screen with no subheading; the
  strip's markers and outputs sit below each EGM as on the live EGM, the chosen pulse ringed in amber without covering its
  value; "Back" instead of "Test again".
- Sensing test: modes DDD (default), DDI, VVI, AAI (single chamber: VVI); each chamber the mode senses ends at 3 sensed
  waves or 5 s without one; a chamber the mode does not sense is "not sensed in …"; a chamber paced throughout says so
  (pacing dependent at this rate). Checked on sinus arrest with no escape and normal AV conduction at 30/min: VVI gives
  neither (RV paced; atrium not sensed); DDD and DDI give R 12.0 mV, no P (atrium paced); AAI no P, RV not sensed.
- Parameters: a **Detection** section (AHR 170/min, VHR 160/min, mode switch on/off and rate 170/min); Rates keeps lower,
  tracking and sensor rates. Nominal mode switch rate 175 → 170.
- End session is red; no "Programmed" pop-up.
- The Devices panel's lead-site drop-down: its list was dark text on the dark list (the page's `color-scheme: dark`);
  options now light on dark (`#controls select option`, all the panel's drop-downs).

### The programmer, round 23

- A pause button at the lower right of the EGM panel pauses and resumes the whole simulation (the page's own pause).
- Episodes: opening an episode type's list marks its episodes reviewed; the Summary's "N new" goes (the list shows the
  "new" tags on that visit). Ending the session marks all reviewed.
- Threshold test: with a 0.1 V step the starting amplitude is offered in whole half volts (0.5, 1, 1.5 …; a 0.25 start is
  rounded up). The set-up screen's explanatory line is gone.

### 3. The live view: watching it work

- Closing the programmer returns to the heart and the 12-lead, with a small EGM strip under the ECG.
- The heart shows each paced beat starting at the lead tip (why RV apical pacing looks like LBBB; why conduction system
  pacing is narrow).

## Engine: what is computed and what is set

| Feature | How | Computed or set |
|---|---|---|
| EGMs | From the electrode positions (tip–ring, tip–can, coil–can), like the 12 leads; far-field R and T-wave oversensing then happen unscripted | computed |
| Sensing | The device reads its own EGM against sensitivity, blanking and refractory periods | computed |
| Capture | Output above the lead's threshold and the tissue not refractory (`stimulate` already ignores refractory tissue) | computed result, set threshold |
| Thresholds, impedances | Per lead from typical ranges (the author's); scenarios, hyperkalaemia and ischaemia at the tip change them; strength–duration curve for pulse width | set |
| Conduction system pacing | The model's His bundle and bundle branches: low output captures the His only (narrow QRS), higher output also the muscle around it (slurred onset) | computed |
| CRT | The quadripolar pole and vector choose the LV pacing site; the LV–RV offset changes the fusion and QRS width; phrenic capture as a marked zone of the lateral LV | computed ECG, set phrenic zone |
| ICD | Detection zones (rate, duration), SVT discriminators (onset, stability, morphology, AV relationship), therapies; ATP as real paced beats into the VT circuit (can end it, fail or speed it up); shocks with a set chance of success (`shock()` now always works) | mostly computed |
| S-ICD | Sensing under the skin: new torso solutions at its three sensing vectors (a torso computation; ask the author before running) | computed after the solve |

- The device is its own timing module (`src/device.js`), run in the simulation worker beside the heart.
- A check tool (`tools/devicecheck.js`) tests the timing against textbook cases (DDD upper-rate Wenckebach, 2:1 block at
  the total atrial refractory period, PMT, mode switch), as the reader checks the ECG.

### Gaps in the 3D model

- The heart model (Rodero et al.) has no coronary sinus or cardiac veins: draw a generic coronary sinus in the AV groove
  beside the circumflex, with typical branches. Generic, not anatomically exact.
- The superior vena cava is a landmark (`SVC`), so the path from the generator into the heart is straightforward.

## Scenarios

Like Training: the patient arrives, interrogate, find the problem, reprogram, graded. Each changes the lead, the patient or
the device:

- lead dislodgement: loss of capture, or the RV lead in the RA;
- threshold rise (exit block, hyperkalaemia) or fall;
- lead fracture: noise and high impedance, oversensing, inappropriate shocks;
- insulation breach: low impedance;
- oversensing and undersensing: T-wave, far-field R, myopotentials;
- crosstalk, PMT;
- CRT: loss of LV capture, low % biventricular pacing from AF or PVCs;
- ICD: VT below the detection rate, an inappropriate shock for fast AF;
- battery at the replacement indicator, phrenic stimulation.

## Device clinic (Training; started 2026-12-15)

For device technologists, clinical specialists and new fellows: technical steps first. New patient → card (age, device,
implant date, indication, today's reason) → Interrogate → a free check and reprogramming → End session → Findings and Next
steps (multi-select) → score with reasons. Rating: average of the last 10 visits. Paid with the programmer (not yet locked).
- Step 1 (done, round 24): the clinic page, the card, clinic mode, grading; cases routine, rising RV threshold, avoidable RV
  pacing. Preview a case with `index.html?clinic&case=<id>`.
- Round 26: patient status (symptoms from pauses, logged, graded), varied outputs and battery, case highOut.
- Round 28: one bar layout (logo · name · ⋯) on the course menu, ECG training and the clinic; phones upright.
- Round 29: Training's main menu is three cards (ECG course, ECG training, Device clinic); ECG training has its own screen.
- Round 30: a threshold test's output steps no longer drop a ventricular pulse; Report a problem in the clinic's ⋯ menu.
- Round 31: symptoms under 40/min over 10 s; AAI atrial test in CHB penalised; tests start at the programmed output and mode; paced/sensed histograms.
- Step 2 (done, round 32): the device's memory since the last visit (counters, paced/sensed histograms, AF burden, stored
  episodes with recorded EGMs); cases ahre, eri, battDrop.
- Round 33: trends from implant to today (battery impedance follows the voltage); episode review: three EGMs per type
  (longest, fastest, most recent), the rest a list, Report ticks, scored (10 points).
- Round 34: cases lowRate, raThr, aUnder, msOff, permAF, msRate (13 cases); never the last two cases again; three EGMs
  per kind; episode list with EGMs opening in place; threshold test fits a phone screen. Later: PMT (retrograde
  conduction, PVARP), upper rate and rate response (walk test), ventricular oversensing.
- Round 35: cases pmt, rvFx (ring conductor fracture -> unipolar), myo (myopotentials -> bipolar sensing), aDislodge
  (atrial lead in the RV -> VVI); 17 single cases; combinations of two easier cases (18 pairs, one patient in four).
  Later: upper rate and rate response (walk test), far-field R-wave oversensing, CRT.
- Round 36: no histogram bins below the lower rate (own rates under it count as paced; test beats excluded); test screens open at the top.
- Round 37: patient status: a pause or slow rate while recovering starts a new episode (faints again); a slow-rate episode lasts while the rate stays slow.
- Round 38: tips trimmed; test beats out of the histogram (by device time); damaged tissue at the tip raises the threshold (simulator); P 1.5–4 and R 5–15 mV vary by patient.
- Round 39: patient actions (ask, arm exercise, cough, walk, wound check); cases haematoma and pocketInf; wound check graded at first visits.
- Round 40: CRT-P step 1: LV lead sites (7 veins), biventricular pacing in the device (lvLead, lvOutput, crtPace, vvDelay), tools/crtecg.js; resynchronises but the QRS does not narrow (question open).
- Round 41: Developer console (`?clinic&dev`, debug app): pick any case or combination, new random values each time, answer key shown, visits not stored.
- Round 42: CRT heart-failure substrate measured: slower LV Purkinje entry (pmjRetro 60) gives LBBB 159 ms, BiV 145–154 ms, apical LV lead 169 ms. Not yet in the engine (awaiting the author).
- Round 43: Heart failure condition (Sim.setHeartFailure: LV Purkinje entry 20 → 60 ms; LBBB 159 ms); developer console also on previews.
- Round 44: CRT-P in the simulator (quadripolar LV lead through the coronary sinus, 8 pacing vectors, LV column in the programmer, LV–RV delay, BiV/LV/RV pacing, LV threshold test); developer console underlying-rhythm controls.
- Round 45: threshold test fixed 0.25 V step and polarity, sensing test polarity; no episodes from tests; AMS/AHR/VHR no overlap; EGMs for SVT, NSVT, myopotential, atrial fracture noise and far-field R; new cases: ventricular undersensing, atrial lead fracture, RV lead through the septum, RV lead dislodged, leads swapped, chronotropic incompetence, short atrial runs, false mode switches (far-field R), NSVT.
- Round 46: automatic LV vector test (threshold, impedance, phrenic nerve stimulation, paced QRS; V-V timing sweep); phrenic nerve model; patient statuses (hiccups, pacemaker syndrome, short of breath on the walk, sensitive to slow rates); CRT-P clinic cases (CRT check, phrenic nerve stimulation, loss of LV capture).
- Round 47: LV EGM row in LV tests; BP/LVP markers; LV–RV timing −80..+80 ms with a hint and its own Summary row; hold to suppress pacing (ODO/OVO) in the sensing test; episode dates with the year; patient actions close the card and show in the patient bar; no "Ask about symptoms" (the patient's words on the card); new indications and faster sinus rates; cases: CRT low BiV pacing (long AV delays, upper tracking rate, PVCs, AF), DDI back to DDD, AAI-DDD sick sinus, VVI in permanent AF, VVI pacemaker syndrome, battery about a year (recheck in 6 months) and about 6 months (recheck in 3 months).
- Round 48: more episode recordings (atrial tachycardia at 160/190/220, short AF and flutter runs, NSVT, each with intact conduction and in complete heart block; NSVT on a VVI device; AF in a CRT patient; bipolar muscle noise); incidental benign episodes on about half the patients (no action); cases: muscle noise on a bipolar lead (raise the RV sensitivity value, test with the arm exercise), VVI with NSVT; crtAf shows a CRT recording.
- Round 49: audit fixes: threshold test at the lowest output asks lost or kept; slow-rate symptom wording. Combinations: 144 pairs among 39 cases, generated from what each case owns, its patient type and its phase (was 18 hand-picked).
- Round 50: ICD step 1, a reentrant VT circuit in the engine (entrainment, termination, acceleration with fast trains, VF below 230 ms) and shocks that can fail (defibrillation threshold). Burst ends about 3 in 4 VTs, Ramp and Scan nearly all within 3 sequences (`tools/atpcheck.js`).
- Round 51: ATP and shocks less reliable (Burst first sequence 75–80%, Ramp 60–75%, 35 J first shock 91%); the simulator's VT is the circuit VT; torsades comes in self-ending runs (3% turn into VF).
- Round 52: ICD detection and therapies in the device (three zones, auto-adjusting sensing, ATP from the measured cycle, charge, confirmation, synchronised shock, aborted charges, episodes); `tools/icdcheck.js` 10/10. Next: the programmer's Tachy tab, Summary and Episodes, an ICD in the simulator's Devices tab, discriminators.
- Round 53: the programmer's Tachy tab (master switch and header badge, zone graph with dragging, zone panel with therapies, discriminators stored); the ICD card in the Devices tab. Next: Summary (HV impedance test, episodes first) and Episodes with the Therapies line; the discriminators in detection.
- Round 54: the zone graph with close edges: axis 120–280, number pills in rows when they would overlap (the pills are the handles), tags above the graph for narrow zones.
- Round 55: the ICD Summary and Episodes: tachy episodes first (per zone, treated and monitored; a VHR run inside an ICD episode counted once), Therapies (ATP and shocks given and successful, lifetime shocks), the leads with the shock impedance and its painless test, the battery with the last charge time; each zone's episodes with their therapies, outcome and EGM clips (detection, each ATP, shock or aborted charge).
- Round 56: the discriminators in detection (onset, stability, morphology, time-out; A>V waits for an atrial lead): SVT episodes withheld and stored with the readings; tools/disccheck.js. Summary: one line per zone; "No tachy episodes monitored" when none.
- Round 57: ICD Summary: device first (charge time beside the battery), the Therapies box removed (each episode keeps every attempt); End session in the tab bar (export and end, or end); a high-rate run that hovers at the rate kept as one episode.
- Round 58: AF's ventricular rate meets its setting up to 180 (engine: steadier rate control, faster AV node at fast settings); a withheld rhythm re-checked every beat (the time-out works for AF). VT shape: one fixed exit site in the simulator (a choice of sites proposed).
- Round 59: VT exit sites (eight named sites, a menu in the simulator, random in Training) and scar-related VT (a stimulus on the T wave after a healed infarct starts VT from the scar's border).
- Round 60: S-ICD dropped from the device list (the author); next: ICD, dual-chamber ICD and CRT-D clinic cases (brainstorm).
- Round 61: the ICD clinic's stored episodes (tools/clinic_icd.js, src/clinic_icd.json) and batch 2, the four inappropriate-shock cases (AF, sinus tachycardia, lead fracture, myopotentials). Next: batch 1 (appropriate therapy) and batch 3 (dual chamber ICD and CRT-D, including VT zones set too high with no therapy delivered).
- Round 62: the dual chamber ICD and CRT-D device types, the A>V discriminator (V faster than A overrules the others), batch 1 (appropriate therapy: VT ended by ATP, VF shocked, ATP failed, monitor-only zone) and batch 3 (dual chamber VT with dissociated atria, fast AF withheld, VT zones set above the patient's VT on a dual chamber ICD and on a CRT-D). Next: magnet and surgery handling, end of life, and the full case audit.
- Round 63: pacing dependence about 40% of brady clinic patients (80% of those in complete AV block; not the RV lead fracture or dislodgement cases), and the clinic split into a Brady clinic (pacemakers) and a Tachy clinic (defibrillators), each with its own rating.
- Round 64: programmer fixes: a Report box on tachy episodes (printed with all their clips), Hold to suppress pacing on the sensing test's set-up page only, capture lost on any pulse of the step below threshold (not always the first), shock impedance under the pacing impedances, no atrial EGM row on single chamber devices.
- Round 65: ICD episodes split into "Therapies delivered" and "Monitored"; stored ICD episodes rebuilt for every patient (icdAtp showed none); arm and cough replies measured from the heart; daf-ok atrial markers; an EGM audit published for review (re-recordings waiting for the author).
- Round 66: the author's EGM decisions: myo-shock one burst and one shock, AF/sinus tachycardia shocks without an abrupt rate fall (AF goes on after each shock), dvt-atp on normal conduction, long self-ending VT strips for VT below the zones, three distinct myo and afx strips; dependence about 20%; ICD combinations with one pacemaker problem.
- Round 67: the Rhythm Devices Module purchase (product `devices`, the programmer included, a purchase page like Training's: one free Brady clinic visit a day, the rest locked; no clinic or programmer on the website without `?devices=1`); the biventricular QRS measured (144–183 ms by vector and LV–RV timing).
- Round 68: two ICD cases: shocked for T-wave oversensing (RV sensitivity now programmable, T waves on the RV lead that grow with rate) and VT treated late because far-field R waves on the atrial channel made it look like SVT. The clinic play-through (302 visits, every case and combination): every visit can reach 100; six goals made fairer.
- Round 69: the author's test notes: hold-to-suppress made robust, Export report only, no master tachy switch (zone by zone), scroll positions kept, AHR and mode switch episodes on dual ICDs (VHR wins over AHR), the dual ICD and CRT-D mode lists, the yellow shock coil and HV band; the EGM slowing measured (the simulation's cost at fast rates).
- Round 70: a private preview address, ?key=<word> (only its hash in the code), replacing ?premium=1 and ?devices=1.
- Step 3: sensing problems (small P waves, myopotentials with an arm-exercise action, T-wave and far-field oversensing).
- Step 4: a walk test, rate response and chronotropic incompetence (needs the activity sensor).
- Then random patients across levels.

## ICD programmer (decided 2026-12-18; mock-up https://claude.ai/artifact/JLqX3tHihijDk7CRNi7ktG)

- Parameters: a Brady | Tachy switch. Tachy, top: the master switch Therapies on / Monitor only / Off (Off and Monitor
  only show a red or yellow badge in the programmer header on every screen).
- Zones: three, VT-1, VT-2, VF, on a heart-rate graph (/min, ms underneath). Drag a zone's edge by its number on the graph (5/min
  steps, kept in order, at least 10/min apart; axis 120–280; numbers in rows when close, narrow zones named above) or tap the zone and set it with the scroll wheel. Drawn on the graph: the
  patient's fastest sinus rate and the upper tracking rate (dashed), the stored episodes as dots (treated, withheld,
  below the zones), the discriminators' reach (VT-1 start to the SVT limit). A warning when the sinus or tracking rate
  reaches VT-1. No zone list on the main page.
- Zone panel (tap a zone): On / Monitor only / Off; detection (starts at, intervals to detect, to redetect; VF: x of y,
  ATP while charging). Therapies in order, one line each: ATP lines show a short summary (pulses, coupling %, decrement,
  sequences) and open on tap, in a darker block with the zone's colour at its edge (type Burst, Ramp or Scan; pulses,
  coupling interval %, decrement (not for Burst), sequences, minimum interval); shock lines show the energy as a value to
  tap (scroll wheel, 20–40 J). A small x at the right removes a therapy, with Undo. + ATP, + Shock (up to 6 shocks).
- Discriminators below the graph, no explanations: SVT limit, Sudden onset (%), R-R stability (ms), A>V count, Morphology
  (%), Sustained rate time-out (min); each on/off with its value.
- Defaults: VT-1 from 160/min (30 intervals; Burst ×3, Ramp ×2, shocks 30, 40, 40 J), VT-2 from 185/min (24; Burst ×1,
  Scan ×2, shocks 35, 40, 40 J), VF from 220/min (18 of 24; 6 shocks at 40 J); SVT limit 200/min.
- Summary: episodes first, then leads, then battery; lines with no events hidden. Leads: HV (shock) impedance with a Test
  button (a painless test pulse; normal 20–100 Ω). Battery: the last charge time.
- Episodes: Therapies on a line of its own (ATP given and successful, shocks given and successful, lifetime shocks);
  treated and withheld episodes; each EGM with the ATP pulses, charge and shock marked, then the outcome.

## Phases (release when all are done; a preview after each)

1. **Core:** single and dual chamber, AAI to DDD(R); RA, RV apex and RV septum leads; 3D generator and leads; EGM and
   markers; programmer basics (rates, AV delays, refractory periods, output, sensitivity); threshold, sensing and impedance
   tests.
2. **Conduction system pacing and CRT-P:** His and left bundle area pacing; the coronary sinus lead; quadripolar vectors;
   LV timing.
3. **ICD and CRT-D:** zones, discriminators, ATP, shocks, the episode log with stored EGMs.
4. ~~S-ICD~~: dropped (the author, 2026-12-18).
5. **Scenarios and grading.**

## Nominal values (the author, 2026-12-14; single and dual chamber)

| Setting | Nominal |
|---|---|
| Lower rate | 60/min |
| Upper tracking rate | 130/min |
| Upper sensor rate (DDDR) | 120/min |
| Paced AV delay / sensed AV delay | 180 ms / 150 ms |
| PVARP | 250 ms |
| Ventricular refractory period | 250 ms |
| Post-ventricular atrial blanking | 150 ms |
| Ventricular blanking after an atrial pulse | 30 ms |
| Output, both chambers | 2.0 V at 0.4 ms |
| Sensitivity | atrial 0.5 mV, ventricular 2.5 mV, bipolar |

Typical lead values: capture thresholds 0.5–1.0 V at 0.4 ms; pacing impedance 400–1000 Ω; sensed P 2–5 mV, sensed R
8–20 mV.

Rate response (the author, 2026-12-14): the R modes stay in the device code; the programmer has no activity control. An
activity control belongs to the simulator and Training (future work, with the simulator's controls), e.g. for a paced rate
above the lower rate with no P tracking. Mode switch counts refractory-sensed atrial events (AR), as devices do; only
blanked events are not seen.

Far-field R (the author, 2026-12-14: not every patient has it; no toggle and nothing random): it follows the atrial lead's
position, the settings and the heart. Atrial lead positions (`leadSites`): RA appendage (default; its high front since 2026-12-26: senses the P at 22 ms, far-field R 0.32 mV, below
the nominal 0.5 mV), RA high lateral wall (0.03 mV), RA low septum near the tricuspid annulus (0.28 mV, P 2.5 mV). No AR at typical settings (the author); far-field oversensing
needs an atypical setting (more sensitive atrium, shorter PVAB) or a condition. Sense
amplifier blanking (the author: fine): atrium 100 ms after a sensed event, 120 ms after a pulse; ventricle 120, 200 ms.
Review images: no pulse lines across the EGMs, a small line above the AP/VP marker.

## Checklist for the author (clinical content needed before building)

- [ ] Typical ranges: capture thresholds (atrial, RV, LV, His, left bundle area), pacing impedances, shock impedance,
      sensed P and R amplitudes. (Atrial and RV: above, 2026-12-14.)
- [ ] Default (nominal) settings for each device type. (Single and dual chamber: above, 2026-12-14.)
- [ ] The programmable settings expected for each device type, and which belong under "More".
- [ ] ICD: default zones, detection durations, discriminators and therapies.
- [ ] CRT: LV vectors to offer on a quadripolar lead; offset range.
- [ ] Event marker names (generic).
- [ ] The scenario list, with the expected finding and a good fix for each.
