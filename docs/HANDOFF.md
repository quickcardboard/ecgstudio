# Handoff: state on 2026-11-28

For a new session. `CLAUDE.md` (loaded automatically) has the build, the code map, validation and how to work with the
author; this file is the current state. Other documents, only when the task needs them:

| Document | For |
|---|---|
| `docs/APP.md` | the Android and iOS apps: releases, signing, billing, testing purchases |
| `docs/PACEMAKER_PLAN.md` | the pacemaker and ICD module: its plan and build log (built and live) |
| `docs/MARKETING.md`, `docs/VIDEO_TOOLS.md` | discoverability, outreach, and how the promo videos are made |
| `docs/SIMULATOR_TEXT.md`, `docs/TRAINING_TEXT.md` | every line of text the simulator's reading and Training show (TRAINING_TEXT is generated: `node tools/training_text.js`) |
| `docs/DEVELOPMENT.md` | the full history, per round (search it, do not read it through) |
| `tools/README.md` | what each tool is for |
| `docs/archive/` | finished plans (app, premium, tutorial, Play listing, generator exclusions) and old images |

## Where things are

- **`milestone-1`** is the live site (ecgstudio.app, GitHub Pages) and holds everything, app included. Feature work: a branch
  cut from it, a pull request into it. `app-1` is kept equal to it (merge `origin/milestone-1` into `app-1` after each
  merge; a fast-forward fails because of its old sync merges, an ordinary merge leaves the files identical).
- **Android 1.0.1 on Google Play** (rolled out 2026-11-30, build 32). **1.0.2** built 2026-12-01 (Android workflow run 45, version code 45, from `milestone-1` at
  65647d3): the AAB to upload; the earlier run 37 AAB is out of date and must not be used, Training a one-time purchase; **iOS 1.1.0 on the App Store** (approved
  December 2026; `app/ios`, `docs/APP.md`). The website's store links: `store()` in `src/inapp.js` (unlock pages: the visitor's
  store, or `/training` on a computer) and `tools/learn_pages.py` (`/training`: both).
- **Website:** the simulator; `/ecg/` the ECG library (37 pages); `/training` the app's page; `/app/` the app shell as a web
  page; `/app/training.html` Training (locked); `/app-oldmodel/` and `/app-48normalaxis/`
  redirect to `/app/` (the old model retired in Round 72).
- **Problem reports** from Training (⋯ → Report a problem) arrive in a Google Form the author reads (`site.json`
  `reportForm`); the author pastes them into the chat with the scenario link, answer key, reader notes and recipe.

## Recent changes (2026-11-23 to 28, all live)

- **Training reads the ECG "as is":** the answer key is what the strip shows, read blind (`tools/reader.js`,
  `tools/rhythmread.js` bundled into Training), not what was put in; ECGs are no longer discarded for that. Flutter is the
  exception: it must pass the blind rhythm read or is rebuilt (`strictRead`).
- **Rhythms:** no QRS on the T wave (AF waits for the T to end, `qtEnd`; Training's premature beats are timed from it);
  AVNRT ↔ AVRT switch directly; an SA node slider (Normal → SA exit 4:3 → 3:2 → recurrent pauses → arrest) and one escape
  rate slider (junctional or ventricular, Off at the far left); VF as scattered wavelets at ~6 mm (it looked like torsades);
  Training adds accelerated junctional rhythm, AIVR, asystole and ventricular standstill.
- **Scoring:** ST elevation named for a recent infarct's Q waves counts fully when the ST is still up, half otherwise;
  posterior STEMI accepts ST depression; a dominant R in V1 after an infarct is accepted (RVH is not).
- **Layouts:** touch tablets held sideways use the touch layout (heart and ECG side by side, the tab bar under the heart);
  the rhythm reading sits above the ECG everywhere and opens as a drop-down panel; the heart is centred between the tab
  row and the view bar; Save PNG saves the last 10 s; the Blocks sheet on touch screens shows the sliders after a tap on
  the SA or AV node; the tutorial's LAD step turns the heart so the LAD faces the user.

## Reading batches (the author validates the generator by reading)

- 20 unanswered ECGs at a time on the claude.ai artifact "ECG Reading Batches"
  (https://claude.ai/artifact/YEUQJ6NTdNy4Ut2Hr8mfgV): the author types free-text reads; they are saved in the page's store
  (collection `reads`, documents `<batch>-<nn>`; `batches/<batch>` marks a batch done) and scored against the keys.
- Keys and reviews: `tools/data/reading/batch*_keys.json`, `batch*_review.md`. Agreement: batches 1–5 9, 11, 14, 11, 11 of
  20; batches 4 and 5 had no wrong keys. Batch 6 (2026-11-25) is a test for the author's students (no infarcts or
  ischaemia): its key is saved, not yet scored.
- Batch 7 (2026-11-30): ischaemia only (STEMI, evolving, recent and old infarcts, narrowing, hyperacute T, Wellens type B;
  every territory), 20 ECGs drawn from each item's own recorded 10 s (`item.leads`): **16 of 20** (`batch7_review.md`).
- To make a batch: generate with the live generator in "as is" mode (`G.setAsIs(true)`, `G.make({ target, seed, tries,
  adjust })`), render the 12-lead with and without the key, and republish the page with the new `BATCH` and images.

## Open items

- **Pacemaker and ICD module** (merged into `milestone-1` on 2026-12-19, at the author's request; built on
  `claude/pacemaker`, its history in `docs/PACEMAKER_PLAN.md` and the `claude/pacemaker round N` sections of
  `docs/DEVELOPMENT.md`). The website: devices at nominal settings with lead positions only, no programmer or Device
  clinic. The app: the programmer and the Device clinic (Brady and Tachy clinics), sold as the Rhythm Devices Module
  (store product `devices`; one free Brady visit a day). The `devices` product exists in the Play Console; App Store
  Connect still to do, and the app versions with the module not yet released. The author's preview on the web:
  `?key=<word>` (`src/previewkey.js`). Open: the simulation slows on phones at fast heart rates (capture tests): the
  engine is ~20% faster at 150/min since Round 73 (identical output), to be tried on the phone; the biventricular QRS narrows
  15–36 ms on the lateral and posterolateral veins since Round 77 (`hfSeptalDelay`, heart failure only). Checks: `tools/devicecheck.js` 16/16, `tools/icdcheck.js` 10/10,
  `tools/disccheck.js` 11/11, the clinic play-through `tools/clinicplay.js` (every visit can reach 100),
  `tools/clinic_strips.js` (stored episodes against their strips). Cases and EGMs audited again in Round 75.
- **Escapes with partial AV blocks** (2026-12-12): in the simulator (and the course, which drives it) the junctional and
  ventricular escapes also fire with a partial AV node or His block (`setEscapeArming(true)`), with overdrive suppression
  (a focus slower than the sinus node first waits 1.5 × its cycle, `escapeSuppression`): single dropped beats (Mobitz I/II,
  2:1) bring none out; a fast escape takes over ("High-grade AV block with accelerated idioventricular rhythm"). Training
  keeps escapes for complete block only; its complete AV block escape is 40–60/min junctional, 25–40 ventricular (was 48, 32).
- **Desktop tutorial** (2026-12-22, branch `claude/gracious-knuth-iadqwl` round 3): the website offers the interactive tour to first-time desktop visitors, with a pacemaker step; not yet merged.
- **App page** (2026-12-22, branch `claude/gracious-knuth-iadqwl` round 4): `/training` covers the course, Training and the Rhythm Devices Module with new screenshots ("In the next update" until 1.2.0: `DEVICES_IN_STORES`); not yet merged.
- **WebGL context loss** (2026-12-05, round 20): the page says the 3D view stopped and reloads where the student was; a
  Pixel 8 lost the course's heart repeatedly (cause not found; Chrome then blocks 3D for the site until it restarts).
- **Course canvas fixed size** (2026-12-05, round 22): the course's 3D canvas no longer resizes with the layout (each resize reallocated GPU surfaces; suspected cause of the Pixel 8's lost 3D view); the heart is framed above the sheet with `setViewOffset`. Not yet confirmed on the phone.
- **Phones sideways** (2026-12-05, round 23): the lessons and Training show "Turn your phone upright" (the full-screen 12-lead excepted); the simulator still works sideways.
- **No full-model view** (2026-12-05, round 24): the course's tap steps and test taps are half and half, the ask in the sheet.
- **Hidden heart not drawn** (2026-12-05, round 25): the course does not draw the 3D view on screens that hide it (the lesson list among them, where the Pixel 8 lost it on v22). Phone test pending.
- **Course v26** (2026-12-05, round 26):
  - Dots: one per screen, or an "n / N" counter when they do not fit.
  - A speed word on heart screens.
  - The arrhythmia guard: shock, then restart the screen's rhythm.
  - Four-chamber cut by default from unit 6.
  - Full wave names.
  - 6.2's VT focus now captures.
  - Typed 12-leads in unit 6 test Q2/Q7/Q9.
- **Course v28** (2026-12-05, round 28): the header shows the screen number and a red progress bar on every screen.
- **Course v29** (2026-12-05, round 29): units 7–9 (pauses and escapes, AV blocks and WPW, bundle branch and fascicular blocks) with tests; no next-step questions (a reading course). Unit 9 test 12-leads with RBBB or LPFB use Training's presets.
- **Course v30** (2026-12-06, round 30): the close button returns to the lesson list at the lesson or test just left; Set-up screens at 1× (the author: they are normal sinus rhythm); the branch-cutting taps wait for Next (`do.stay`); 9.3.2 groups its strips (`top[].group`); 9.6 gains the anterior-fascicle tap (9.6.2). Storyboard updated to match.
- **Course v31** (2026-12-06, round 31): the typed 12-lead answers lose the "Rhythm?" line (the prompt sits where the chips go; Hint replaces Clear on the keyboard, as in Training); unit 9 test Q4 is a 12-lead to read (AF with LBBB, `aflbbb80`); Back from a bundle or fascicle cut starts a fresh heart and strip; 9.2.6 shows V1; 9.4.1 and 9.5.1 lose the tint; the lesson list loses its subtitle, its title colours ECG (yellow) and heart (pink). Storyboard updated to match.
- **Course v32** (2026-12-06, round 32): the lesson list has a Continue card (the lesson left part-way, at its screen, or the next one) and a progress ring on each unit (lessons and test done; a finished unit folds to one line); the typed answers' keyboard has Training's 56 px keys where the phone is tall enough; unit 3-5 edits (3.4.2 sinus 80, four-chamber outside view in 3.4.6 and 3.6, 3.5.3-3.5.5 choice C, 4.1.2 at 1/20, 4.1.4 live, 4.2.4 strips only with an idioventricular C, 5.1.4 new text and more atrial taps). Storyboard updated to match.
- **Course v33** (2026-12-06, round 33): strip choices carry no words (23 lesson screens and a unit 2 test question), and nine word-only questions are strips now (3.4.4, 5.1.3, 5.5.3, 6.1.4, 9.2.3, unit 3 test Q3-Q5, Q7); every two- or three-strip question is full text. Storyboard updated to match.
- **Course v34** (2026-12-07, round 35): Units 10 (hypertrophy and enlargement) and 11 (ischemia) built: the time bar, artery double-tap blocks, pick-the-leads, wall taps and lead groups in typed answers. Storyboard 10.1 split into RAE and LAE lessons.
- **Course v35** (2026-12-07, round 36): the author's edits to Units 5, 10 and 11. Set-up screens are always sinus rhythm. T wave inversion without Q or ST change (`setWellens` at any site); lesson 11.6 parked as 12.9. Up-sloping ST (11.4.4) still flat: no Ta wave in the model.
- **Sinus tachycardia's up-sloping ST** (2026-12-07, round 37): shorter PR above 72/min (`avnToneExpTachy`, capped at 150/min) and a compact Ta wave at fast sinus rates; II at 150/min: J −0.9 mm, back by J+40. Resting ECG unchanged; reader, scorecard, fullcheck unchanged. Open: sinus 200/min degenerates into a wide-complex rhythm (old engine too).
- **Course Unit 12** (2026-12-07, round 38): ST elevation, reciprocal changes, posterior wall (circumflex: the model's PDA does not depress V1–V3), right ventricle, over time; tombstone strips with the LAD injury current ×2. Lessons upright only on tablets too; finished units: green ring without ✓. Every tablet shows the whole 12-lead (short screen side ≥ 600 px); phones page between limb and chest leads. 12.6 teaches V1 elevation for the right ventricle (author, round 40). Round 41: the author's Unit 12 edits (12.2 five screens, 12.7.6 every stage in V3, test Q6 double-tap block, Q14 plain LBBB, reciprocal never required). Course v39: colons and semicolons rewritten in all lesson text (kept only after a named item; round 42).
- **Course v40, Units 13 and 14** (2026-12-08, round 43): the course is complete. Unit 13 combines the storyboard's units 13 and 14 (electrolytes, pericarditis, Brugada, long QT and torsades, non-specific changes; long QT is a course-only engine setting `setElectrolyte('longQT')`); Unit 14 is the full read and the final test, 20 fixed generator 12-leads (`src/learn/final.json`, `tools/learn_final.js` + `tools/learn_final_pick.js`), all of Training's answer terms, the score by skill and a link to Training. Hypothermia and STEMI in LBBB are not taught or tested.
- **Course v27** (2026-12-05, round 27):
  - Long lessons show the screen number and a red progress bar across the header.
  - A grammar pass over the lesson text.
- **Course prototype, units 1–6** (2026-12-03; unit 6, ventricular rhythms, 2026-12-04, round 19, branch `claude/beautiful-hypatia-kf0tl9`, not merged: the author asked for no
  merge into `milestone-1` until every lesson is done and ready for testing): `index.html?learn` (`&lesson=2.1`,
  `&test=1`), the player `src/learn.js`, the text `src/learn/lessons.json` from the author's storyboard (Google Doc), the
  engine's strips `src/learn/strips.json` (`node tools/learn_strips.js`, rerun after engine changes). Lesson 0 and the
  app shell's tab are not built yet. The author's first edits (units 1–3) are in; DEVELOPMENT.md,
  `claude/beautiful-hypatia-kf0tl9 round 1` to `round 5`. The author's layout rule: with the heart shown (phones, upright
  tablets) the heart has the top half and the text the bottom half; text that would not fit goes back to the author.
  Screen types (the author, 2026-12-04): half and half, full model, full text; a screen about the strip itself puts the
  paper (strips, a 12-lead) in the top half instead of the heart (layout `S`). Unit 4 built (round 7). Unit 5
  (supraventricular rhythms) built (round 13, Course v14): lessons run the rhythms live (`heart.rhythm`, `heart.pac`), end
  cards from unit 5 on are "Name. Criteria." (no advice or next steps: the author, 2026-12-04).
  From unit 4 the tests' 12-leads are typed as in Training, limited to the terms taught, with a hint and the course's own
  result screen (round 14); its walk-through and hints are pop-ups (round 15). Rings: what lies under a ring is what it
  names (round 15: rings on a region go on the part in sight; a hidden spot's ring on the same chamber nearest it in sight;
  `ringaudit` in round 15 checks every ring).
  Default views (the author, round 16): the four-chamber cut for rhythms and conduction, the four-chamber outside view
  for the coronary arteries; teach slides with their own views and the lead lessons (anterior view) keep theirs.
  The storyboard is the main Google Doc 'ECG course storyboard' (the '-edits' copy is older); read it again only when the
  author says it has changed (the author, 2026-12-04).
- **AF is the simulator's 2026-12-01 AF everywhere** (2026-12-04, branch `claude/beautiful-hypatia-kf0tl9` rounds
  17–18): the 11 atrial foci on fibrosed atria (fibHet 0.45, the speckled atria), which the author prefers for its fine f
  waves (~0.04 mV in II; without fibrosis ~0.13 mV, coarse); the course's AF adds fibrosis too. Round 18: the ventricular
  response meets the setting (50 → ~53, 100 → ~97, 120 → ~118; it tops out near 155–160: 150 → ~142) and is no longer
  near-whole multiples of one cycle (the AV node's entry recovers irregularly, `afAvnTopJitter`; the gate's wait follows
  the measured rate, `afRrGain`); a beat at least `afLongShort` (0.55) of the interval before it (a long-short pair at
  fast rates started a ventricular re-entry: 2 of 12 runs at 130–150 before, 0 of 24 after).
- **Antidromic AVRT** (2026-12-01): in the simulator's rhythm menu only; Training never generates it (it reads as VT). Its
  pathway (antegrade-only, 40 ms, ERP 240) is set back to normal on any other rhythm, a shock, or the end of the circuit.
- **Hyperacute T in Training** (Round 78): a planned proximal-LAD one is asked in 19 of 28 ECGs (was 0 of 20), mid LAD 9 of 12; the
  misses are nearly all fast rates and AF (the T is lower, or not symmetric enough). Other arteries are unchanged. The
  simulator's reading names it in the first half hour of any occlusion.
- **Answer-key self-test** (`tools/keyaudit_gen.js`, `tools/keyaudit_check.js`; CLAUDE.md, Validation): rerun it after any
  generator or engine change that touches Training. 2026-12-01: 0 errors in 196 readable items (was 31 in 220);
  2026-12-21 (Round 72): 1 in 223 (a hyperacute T dropped by its shape test skipped the as-is rule; fixed), then 0.
- **Unasked ischaemia that still shows is asked as it is** (the author, 2026-12-01): when a planned ischaemic finding misses
  its criteria but the ECG still shows ST elevation, ST depression, Q waves or T inversion, those are required (T inversion
  with ST depression in the same lead groups: also true); under 2 mm, a non-specific ST-T abnormality is an equal answer.
- **Acute right heart strain (S1Q3T3)** and **pacemaker ECGs** (Round 74): the first in the simulator's Conditions tab and Training,
  the second in Training (atrial, ventricular and dual chamber pacing; failure to capture, undersensing, oversensing). The strained
  right ventricle is drawn with a thicker wall (the model has no dilated one). Paced ECGs carry no other abnormality.
- **Right ventricular infarct** (Round 76): an isolated acute marginal occlusion raises V1–V2 (`occlusionAM`). Not in Training yet;
  the model has no V4R lead.
- **AVNRT rate**: fixed in Round 73 (174/min whatever the slider).
- **Variable-block flutter**: a visible sawtooth since Round 73; 2:1/3:1 strips still read as other rhythms and are rebuilt.
- **Fast AF**: the ventricular re-entry (an old LAD infarct started fast from standstill) and the misread baseline at 130–170/min
  are fixed (Round 73). The self-test cannot catch a wrong baseline: it trusts the same measurement.
- **Generator:** with an `adjust` weight of 0 for every option left, `pickW` returns the first option instead of none (only
  with custom weights, as for reading batches; the live app never sets them).
- From 2026-11-10, not rechecked since: a solved-torso field for V1–V2 is the planned fix for the chest leads; distal LCx
  (V6 weak); the lead I P wave is a small double hump; after an infarct the V3–V5 T can be too deep; the desktop Help text
  and the store listing do not mention the newest findings.

## Training explanation style (the author, 2026-12-01)

- One line per chip: **the finding: its cause on this ECG**, e.g. "Acute inferior STEMI: Mid RCA, 1 hour after
  occlusion. Reciprocal changes in I and aVL." / "Inferior Q waves: Old distal RCA infarct." / "Subendocardial ischemia:
  First obtuse marginal narrowing." Why ST rises or Q waves form belongs in the simulator's Learn section, not here.
- ST depression notes go on the ST depression chips (ST depression, reciprocal, posterior MI), not on the STEMI chip:
  "consider posterior wall involvement" (V1–V3 with an inferior or lateral STEMI) and "consider right sided involvement"
  (ST elevation in V1 with an inferior STEMI; also on the STEMI chip). No "do a 15-lead ECG".
- Never write "ST depression does not localise the artery"; no management or scoring asides ("treat it as a STEMI",
  "urgent", "repeat the ECG").
- Outside ischaemia: **the finding, its criterion, then this ECG's measurement in brackets** ("First-degree AV block: PR >
  200 ms (242 ms)."; "Left anterior fascicular block: Axis −45 to −90° (−60°)."; the criteria are the ones the key checks).
  Ectopic beats: which beats, and a ventricular beat's ventricle ("Premature ventricular complexes: Beats 4 and 9, wide
  complex QRS from the left ventricle."). The cause matters less than the criteria. Rhythm lines unchanged.

## Marketing and video tools (2026-11-16 to 26)

The plan, post drafts and outreach templates are in `docs/MARKETING.md`. The ECG library (`/ecg/`), the app page
(`/training`), `sitemap.xml`, `llms.txt` and `robots.txt` are built by `tools/build.py` (see CLAUDE.md).

**Videos.** All record the real app with Playwright, write MP4 (H.264, 60 fps, silent AAC track) and need ffmpeg and
Python with PIL. Output goes to the folder given (use the scratchpad; the parts are reused with `--skip-take`).

| Tool | Makes | Time | Edit |
|---|---|---|---|
| `node tools/promo_clips.js <out> [stemi,af,chb]` | raw portrait clips 1080×1920 of the phone layout | ~5 min each | `CLIPS` in the file |
| `PROMO_CAM=1 node tools/promo_clips.js <out>` then `node tools/promo_edit.js <out>` | the same with zooms (camera at capture), captions, flash, end card, and `-script.txt` voice-over scripts | ~20 + 1 min | `tools/promo_story.json` |
| `node tools/promo_store.js <out> [--skip-take] [--music song.mp3 [--music-start s]]` | the 30 s Google Play video, 1920×1080: one camera take through the heart, app reveal, Training phone, logo | ~25 min; overlays only ~3 min | tables at the top (`CAM`, `SPEED`, `EVENTS`, `CAPTIONS`) |
| `node tools/promo_vf.js <out> [--skip-take]` | "Recipe for disaster" 19.6 s, 1080×1920: VF cold open, click on the LAD, ischaemia, an R-on-T click that starts VF, logo | ~25 min; overlays ~3 min | `SHOTS`, `CAPTIONS`, `CLICK_*`, `LAD_AT` at the top |
| `node tools/promo_quiz.js <out> [--skip-take]` | "Name this rhythm" quiz 20.6 s, 1080×1920: atrial flutter at half speed, close on the right atrium then cut in to the four-chamber cut; the heart rises to the top half over three unlabelled lead II strips (A sinus 75, B AF ~75, C flutter 4:1, from the engine); captions; logo end screen with ecgstudio.app, a Google Play badge and "Search “ECG Studio” in the Play Store". No answer shown | ~25 min; overlays ~3 min; stills only: `QUIZ_PREVIEW=0.6,4.6,12` (~3 min) | `HEART` (camera, cut, lift, shift), `CAPTIONS`, `PANEL_IN`, `PEN` at the top |
| `node tools/promo_wellens.js <out> <voice.m4a> [--skip-take]` | "This one fooled me" 25.9 s, 1080×1920, cut to the author's voice-over: Training on a phone (a pointer taps Train, types, picks suggestions, submits a wrong answer to a fixed Wellens A ECG), the result boxing V2–V3, a cut to the 3D heart with the lesion's site ringed (a video annotation: the simulator does not draw the Wellens lesion), end screen. Training is filmed from a temporary copy with the purchase lock off and a seeded rating of ~1750 | ~10 min; overlays only ~2 min; stills: `WELLENS_PREVIEW=0.5,4.5,13` | `TAPS`, `CAM` (anchors measured in a rehearsal pass), `HEART`, `CAPTIONS`, voice cue times in the comment at the top |
| `node tools/promo_potassium.js <out> <voice-main.wav> <voice-end.wav> [--skip-take]` | "Potassium is rising" 28 s, 1080×1920, for nurses: the 3D heart (four-chamber cut) over a bedside-monitor lead II drawn live from the same simulation; K⁺ 4.2 → 6.5 → 7.8 with the simulator's two hyperkalemia stages; ghost of a normal beat, labels, a text card for the sine wave and arrest (not simulated); captions of the voice-over; end screen with its own voice line | ~10 min; overlays ~2 min; stills: `K_PREVIEW=1,8,12.5,19` | `LINES`, `STAGES`, `LABELS`, `CARD`, `CAM`, `HEART` at the top |
| `[SHOW_END=0] node tools/promo_showcase.js <out> [--skip-clips]` | "Showcase" 33 s (29.5 s with `SHOW_END=0`: no end screen, within the App Store's 30 s and without the Google Play badge), 1920×1080, silent; a course section (phone into lesson 4.1, an upright tablet on lesson 4.2) between the tablet simulator and Training; floating cell squares with square-wave transitions, the phone simulator (callouts: 3D heart, 12 Lead ECG, block an artery, ST change), the tablet simulator (four-chamber cut, LBBB on the left bundle), Training on tablet and phone, outro with ecgstudio.app and the official store badges (`tools/promo_assets/`). Layouts per format in `FORMATS` (landscape now; add `portrait` for a 9:16 cut, `SHOW_FORMAT=portrait`) | screens ~35 min (`SHOW_CLIPS=name,…` re-records some); stage ~12 min; stills `SHOW_PREVIEW=…` | `T`, `TEXT`, `CALLOUTS`, `FORMATS` at the top |
| `node tools/promo_adenosine.js <out> [--skip-take]` | "The drug that stops your heart on purpose" 12 s, 1080×1920, silent: AVNRT at 174 bpm (the app's share link), the app's Adenosine button, the AV node circled while blocked, a live lead II strip, a rate readout that turns into a pause stopwatch, sinus at 72; no end screen | ~15 min; stills `ADENO_PREVIEW=…` | `CAPTIONS`, `CAM`, `HEART`, `DOSE` at the top |
| `node tools/promo_wenck.js <out> [--skip-take]` | "Heart blocks" part 1 (Wenckebach) 18 s, 1080×1920, silent: course lesson 8.2 on a phone (unlocked copy), labels on each beat (longer / dropped! / reset, from the simulation's own times), the quiz answered with a pointer, the Explain card, a closing line; the AV-node ring is drawn by the tool (the lesson's own ring blacks out the headless 3D view). Parts 2–4: copy it for lessons 8.3, 8.4, 8.1 | ~15 min; stills `WENCK_PREVIEW=…` | `CAPTIONS`, `TAPS`, `CAM`, `FIRST_DROP` at the top |
| `node tools/promo_beat.js <out> [--v wpw] [--skip-take]` | (`--v wpw`: "WPW, slowed down 10×", the same layout with the shortcut labelled Δ and ringed on the heart, a faint dashed normal beat behind the strip, a taller strip at less gain for its ~1.9 mV R; the format that did best, 20+ likes, so the series to continue) "One heartbeat, slowed down 10×" 7.5 s, 1080×1920, silent, a seamless loop: the course's heart (four-chamber cut, lead II's axis and the heart vector) at 1/10 speed and 80 bpm (one beat = the 7.5 s), a one-beat sweep strip of lead II with each section shaded; five labels in plain words (P, PR, QRS, T and the hidden atrial recovery) stay on screen, light up as their wave is drawn and point to it with coloured lines; a rule card in the pause | ~8 min; stills `BEAT_PREVIEW=…` | `WAVES`, `RULE`, `TITLE`, `CAM` at the top |
| `node tools/promo_avnrt.js <out> [--skip-take]` | "AVNRT, slowed down 10×" 13.4 s (four laps of the 334 ms circuit), a seamless loop on the course's heart: laps 1–2 a close-up of the AV node, the camera turned ~58° to face the plane of the dual pathways (in the course's view the slow one points at the camera), a lens zoom (fov, ~10×, the camera stays outside); each pathway's tube traced with a contour (slow magenta, fast cyan) and a moving dashed arrow; then out to the course's view, lead II strip with the QRS and hidden retrograde P labelled and a rule card; back in for the last second. For the video only the AV-node, His and slow-pathway tubes are thinner and drawn over tissue; the cut plane is laid once at the course's view (one frame drawn there before turning: otherwise it follows the camera); its page copy draws the 3D every frame (`DRAW_GAP` 0: on touch the app draws at most every 30 ms, so the other promo tools' hearts move at 30 fps in a 60 fps video) | ~15 min; stills `AVNRT_PREVIEW=…` | `TITLE`, `MID`, `RULE` at the top |
| `node tools/promo_slow.js <out> --v lbbb\|pvc\|flutter\|afib [--skip-take]` | (`--v skip`: "Why does your heart skip a beat?", the PVC as a question, 7.4 s, stills made 2027-01-02) (`afib`: the Christmas edition, red and green, 13 s; rendered 2026-12-25) LBBB (7.5 s), PVC (14.9 s) and atrial flutter (7.7 s), "slowed down 10×", in the layout that keeps clear of TikTok's own controls (use this one for new episodes). `SLOW_PREVIEW=0.6,3` takes stills; `SLOW_SAFE=1` shades the covered areas. Rendered 2026-12-23, no call to action (the author) |
| `[TOUR_CUT=store] [TOUR_PREVIEW=1] node tools/promo_tour.js <out> [--skip-clips]` | Showcase, second version, 1920×1080, silent, in two cuts from the same recordings: 57.8 s (VF and a shock into the logo; LAD occlusion, an infarct evolving, LBBB, three rhythms, the AVNRT circuit broken by adenosine, LVH, lead directions; the course; Training; the Rhythm Devices Module last, tagged in-app purchase; end screen with the purchase note) and 29.5 s for the App Store (`TOUR_CUT=store`, no end screen). Screens from `tools/promo_tour_clips.js`. Hold the video until the app version with the module is in the stores |
| `node tools/promo_rounds.js <out>` | "Name the rhythm from the heart alone" 21.8 s, 1080×1920, silent: three rounds on the course's heart (four-chamber cut, no ECG): AF (½ speed), atrial flutter (⅕), complete heart block (atria 86, junctional escape 36, ½: under 87 bpm, or the tachycardia Ta-wave cells speckle the atria like AF); each a guess with a timer bar, then the answer card and a 4 s lead II strip (drawn once, then still) with coloured lines to the heart; a colour legend (blue depolarization, green repolarization, pink resting), a faint ecgstudio.app, "How many did you get?" at the end; no end screen | ~18 min; stills `ROUNDS_PREVIEW=…` (times in the whole video) | `ROUNDS` at the top |
| `node tools/promo_spot.js <out> [--ep N] [--skip-take]` | "Spot the difference #N" (#1 LBBB with V1, #2 WPW with lead II) 18.75 s, 1080×1920, silent, a seamless loop: two of the course's hearts stacked (four-chamber cut; top LBBB, bottom normal) beating in step at 1/5 speed, 80 bpm, five beats; three to spot it (conduction system hidden, "One of these hearts has a problem", a 3-2-1 countdown), two of reveal (the hearts zoom out, V1 strips, the conduction system fades in with the blocked left bundle circled, the answer card, "Try it yourself at ecgstudio.app"); the last second zooms back in and fades to the first frame. A series: `EPISODES` (the top heart's lesson-step settings, `ring`: a conduction segment or 'AP', its tag, the strip's lead, the answer) | ~25 min; stills `SPOT_PREVIEW=…` | `EPISODES`, `TEXT`, `SHRINK`, `ZOOM` at the top |
| `python3 tools/voice_tidy.py in.m4a out.wav '[[start, end, gap], ...]'` | a voice memo tidied for a promo: the phrases kept, the silences closed to set gaps (edges found from the sound), noise reduction, presence, compression, -14 LUFS; prints the phrases' new start times | seconds | |
| `python3 tools/music_loop.py song.mp3 out.wav --start s --length s` | loop part of a song in whole bars (crossfaded joins) | seconds | |

Shared: `tools/promo_end.js` (the end screen with ecgstudio.app and the Google Play badge; used by promo_wellens), `tools/promo_logo.js` (the animated logo: voxels drop in, the activation wave sweeps them), `tools/promo_purple.py`
(the ischaemic area's position in a screenshot). The Play Store video's music was "Unconditional" (YouTube Audio Library;
its licence suits YouTube, so the Play video only), the 4-bar drum intro looped: `--start 0.9516 --length 8.20513`, 117 BPM.
The song file is not in the repository; ask the author for it.

**Lessons (each cost a failed render):**
- Time is stepped by hand: `requestAnimationFrame` and `performance.now` are replaced in the page, one frame per capture,
  captured over CDP (`Page.captureScreenshot`; Playwright's own screenshot waits on animation frames and stalls). Load
  `index.html?noworker` so the engine steps on the page (the simulation worker would run on its own clock).
- `?noworker` colours the heart from the engine's own per-cell repolarization window (`repW`); the worker's snapshot
  sends only `tAct` and `apd`, so the app's heart uses the base window. They differ in sinus beats over ~87 bpm, where
  the engine gives a hashed mix of atrial cells a short window (`taSyncApd`, the tachycardia Ta wave): a recording shows
  the atria's recovery speckled, like AF, and the app does not. Keep sinus atria under 87 bpm in recordings.
- Pre-roll in steps under 34 ms (`1000 / 32`): bigger steps look like a slow machine to the app's adaptive quality
  (`ECGStudioApp.quality`), which then draws the 3D view only every 4th frame and at lower resolution.
- Zooms are done at capture: the page is drawn at 4× (a temporary copy of `index.html` with the canvas pixel-ratio caps,
  `Math.min(1.5|2, window.devicePixelRatio`, raised to 4) and each frame captures the zoom rectangle, so it stays sharp.
- ffmpeg: set `setsar=1` (zoomed captures' pixel aspect differs by a hair) and reset the timebase after `concat`
  (`settb=1/60,fps=60`) before `xfade`, or the filter graph fails ("Error reinitializing filters").
- Beat timing: `ECGStudioApp.sim.nextSinus()` gives the next sinus firing; spread the simulated time to it over the frames
  of an "align" segment, then slow down. Seen from outside, the ventricular wave reaches the surface 160–220 ms after the
  P wave, so a slow-motion window that ends earlier shows nothing.
- R-on-T VF (`stimulate` / `vulnerable` in `src/engine.js`): a ventricular stimulus between 60% of the beat's
  repolarisation and 20 ms after its end (`log.vent[...].on`, `.repEnd`), in a heart 0.1–48 h after an occlusion, on a
  cell no longer refractory. Aim at 85% of the way (not at `qtEnd()`, which comes later). Tap the purple area found in a
  screenshot: the median of the ischaemic cells' projections can fall on healthy muscle in front of them.
- Camera azimuth is about the screen's vertical, relative to the chest view (`tour.outside()`). The LAD faces the camera
  at +55°; at negative angles it shows through the heart from behind (hidden vessels are drawn see-through).
- Debug the timing with `TAKE_SECONDS=n node tools/promo_store.js …` (logs each speed segment); rehearse clicks on a small,
  1× page before a 25-minute render.

## Settled questions (check here before proposing a rebuild)

The author asked: remember what has been tried before suggesting full rebuilds. Each of these was tried and documented in
`docs/DEVELOPMENT.md`; do not propose it again without new evidence.
- **Another 3D heart / mesh**: earlier hearts (refine-2's CT heart and others) had the same weaknesses; the LPFB ceiling
  is the same in the hybrid and the solved-torso forward models (rebuild-1 round 8), so it is not the mesh or torso.
- **Conduction-system rebuild from the literature** (Durrer roots on a fast endocardial layer, Cardone-Noott 2016): done in
  rebuild-1 round 9; LPFB ~90° with lead I equiphasic, LPFB and LBBB trade within a degree of tilt. The published root-node
  model has the same LPFB.
- **Fibre ratio of the sources** (`sigmaRatio`): 10 is physiological for the intracellular (source) tensor (Clerc ~9,
  rebuild-1 round 8); the ~3 often quoted is the bulk tissue ratio, used in the torso. Lowering it removes the fascicular
  deviation.
- **Brody factor, torso organs, arms/legs, orientation alone**: none shrinks the LPFB R (Round 67 part 4, Round 68).
- **Over-cancellation** (large regional forces, small net normal QRS) is the model's character; the fascicular block R,
  inferior-MI unmasking and post-infarct T sizes follow from it. Round 67's repolarisation refit fixed the T part.
- **Priorities (the author, Round 68)**: ischaemia detection matters most; LBBB/RBBB axes are low priority; LAFB/LPFB look
  acceptable (more deviation welcome); small Q waves below the infarct criteria are fine; V5–V6 q in LAFB is lateral and
  fine; LVH by Sokolow-Lyon only.
- **VF:** its difference from torsades is organisation, not rate: slowing it (~300/min) brought back large organised waves
  (claude/round-3 round 2).
- **ST elevation in aVR stays optional** with diffuse ST depression (multivessel narrowing): ST depression in any lead group
  that shows it is fully right, aVR elevation is a bonus. The author, 2026-11-30, after reading batch 7 (ECG 16): do not require it.
- **Wellens type B's deepest T in V4** is fine (textbooks: V2–V3, often V1–V6). Moving its area up the LAD (`wellensAt`
  0.22 → 0) kept V4 deepest and added I/aVL inversion; sparing the apex (zuvc < 0.3) moved the peak to V3 on one beat but
  made V4 upright and V2–V3 biphasic (type A's look) on the 10 s page (claude/adoring-faraday-b281vx round 4).
- **Result explanations do not say a finding "does not localize the artery"** (the author, 2026-12-07): Training, the course and the simulator's interpretation panel leave that out; grading of ST depression by any lead group is unchanged (round 34).
- **Course v41** (round 44): result screen in Training's style, the hint key opens on a tap, AIVR/idioventricular foci RV and apex only (Training too), final has WAP and atrial tachycardia.
- **Course v42** (round 45): Lesson 0 (the teaser) built as unit 0, shown as Introduction in the list.
- **Course v43** (round 46): Lesson 0 edits (views, speed, 0.5 text).
- **Course v44** (round 47): the lesson sheet tightens instead of scrolling on small phones; stacked strips get a gap; a chest-lead highlight opens the 12-lead on the chest page.
- **Course v45** (round 48): the course in the app (opened from Training's home), units 5–14 and unlimited Training on one purchase (`training`); free: Lesson 0, Units 1–4, the daily ECG, 2 Train ECGs a day.
- **PAC and PVC are "contractions"** everywhere (course v46): the vocabulary's names (Training too; "complex" kept as a synonym), the generator's explanations, the course's test hints.
