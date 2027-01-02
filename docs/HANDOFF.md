# Handoff: state on 2026-12-28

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

## Now, and next

- **Round 82 (2026-12-26):** VT questions are back in Training (they had been missing since 2026-12-18); the outflow-tract VT is
  left out there because its QRS looks narrow. Round 94 (2026-12-28): the RV apex and septal VT too, for the same reason.
- Everything built is **live** (last: Round 94, two narrow VT sites out of Training, 2026-12-28; Round 95 is tools and notes only; Round 96, PACs with a bundle branch block in Training, is in the app's next build; app 1.2.1 has Round 86); nothing
  is half done. The author sees each change on a preview link first, and is asked before it goes live.
- **Round 97 (2026-12-29):** a link that opens Training in the app (`/practice`); it takes effect with the first app version built after it, and the iPhone needs one step at Apple first (`docs/APP.md`, "Links into the app").
- **Round 99 (2026-12-29), live:** the page for educators (`/educators/`) and the website's header on computers: For Educators and
  Get the app in colour, Help and Contact behind a menu, Share an icon beside Save PNG.
- **Round 100 (2026-12-29), in the code, not on phones yet:** the app's new look, light and dark (`src/look.css`, `src/theme.js`), with Dark mode in every ⋯ menu. App only; phones get it with the next app build.
- **Round 111 (2027-01-02), on `claude/zealous-volta-oms8gc`, not live yet:** `window.ECGEdu`, a copy of the simulator with the programmer for signed-in instructors (the public website: unchanged). Round 112: `ECGStudioApp.link()`, for the same copy.
- **Round 110 (2027-01-02), live 2027-01-02 (phones: the next app build):** the audit of the simulator's own reading (1,324 hearts): blocks named in every atrial rhythm, findings in AF and the other atrial rhythms, no false infarcts in LBBB. Standard check: `tools/readingcheck.js`.
- **Round 109 (2027-01-01), live 2027-01-01 (phones: the next app build):** the audit of Training's rhythm answers: wrong names, numbers and explanations put right; Wenckebach with 2:1 pairs between is Mobitz I (the author). One standard check for Training's answers: `tools/trainingcheck.js`.
- **Round 107 (2026-12-31), live 2026-12-31:** behind a complete AV block the escape rhythm has to be named too, junctional or ventricular (Training, classroom).
- **Round 108 (2026-12-31), live 2026-12-31:** about 20% of the Tachy clinic's patients are pacing dependent, half of them with no escape rhythm; stored episodes with paced beats.
- **Round 106 (2026-12-31), live 2026-12-31:** sinus arrest is a finding of its own (Training, course, classroom).
- **Round 102 (2026-12-30), live 2026-12-31:** a breathing slider for sinus arrhythmia, in the simulator and the classroom.
- **Round 105 (2026-12-30), live 2026-12-31:** the audit of every rhythm with every finding: LPFB no longer silences a ventricular escape, LVH keeps the rhythm, blocks and occlusions, what is typed never overwrites the rhythm.
- **Round 104 (2026-12-30), live 2026-12-31:** answers with two rhythms, rhythms and findings in any order (Training, classroom, course); five test ECGs at `app/training.html?test`.
- **Round 103 (2026-12-30), live 2026-12-31:** any rhythm under an escape with its own rate (simulator, classroom, Training).
- **One engine, every product** (the author, 2026-12-28; CLAUDE.md, Round 95): an engine change is done when all products have it. `python3 tools/recorded.py` lists the recordings older than the
  engine; on 2026-12-28 these are from before the new heart of Round 83: the programmer's stored episodes and its CRT vector test, the course's strips and final test. Recording them again waits for the author.
- **Live with Round 93** (2026-12-28, the author asked what to take away): no lesson over a tab on a computer, the rhythm strips chosen at the strip's lead name (up to three),
  no colour legend anywhere (the colours are in Help), "Drag to rotate" gone after the first drag; ECG training: the rating on one line, one Unlock line instead of the locks.
  Contact stays in the header (the author). The app gets these with its next build.
- **Live with Round 90** (2026-12-28): Training asks long QT, early repolarization, digoxin effect, pericardial effusion and LBBB with
  heart failure. On the website; the app gets them with its next build.
- **Live with Round 89** (2026-12-27): Compare with normal (a recorded normal beat in blue under the ECG; an icon button, computers only), saved pictures in
  16:9, no Learn tab on the website on a computer, no fault row in the pacemaker's box.
- **Quizzes for teachers are not for the free website** (the author, 2026-12-27): considered for a separate educator portal. Not decided; do not start
  either without asking.
- **Live with Round 83** (built 2026-12-24 on `claude/peaceful-bohr-yoxzgr`): the first tour on the website's phones and
  tablets, the view bar fitting on laptops, a bar beside "Acquiring…"; on the desktop, speed, pause and Reset on the heart, no clock or view label, the views in a pop-up and smaller tabs when the pane is narrow. The ECG library is mostly for SEO: no work on its links,
  pictures or search for now (the author).
- **The redesign** (`claude/redesign-1`, live since Round 83; rounds 1–15 in DEVELOPMENT.md): the app opens on Training home after
  the first open, with no search keyboard in Conditions; the website on a computer has a text bar, a strip of what is on the heart, and
  its tabs behind Controls. Round 8 adds three conditions: **early repolarization**, **digoxin effect** and
  **pericardial effusion** (each with a reading line, a Learn entry and text-bar words; the findings behind them — low voltage,
  electrical alternans, j wave, scooped ST — now offer their causes). They were kept out of Training as too subtle (2026-12-26); the author asked for them on 2026-12-28
  (live with Round 90). **A thickened septum (HCM) is not possible from the sources**
  — it needs a septum-centred thickening map and a rebuilt heart (round 8 measured why), a round of its own; **the author
  said not now (2026-12-26)**, so do not start it without being asked.
  For later: a letter-size PDF of the ECG.
- **Next idea, not approved yet:** challenges in the Learn tab (now only in the app and on phones and tablets) ("Cause complete heart block": the app checks the heart and says
  when it is done). Mock it up and ask first. Also raised, not decided: a link from Learn to the course.
- **The author's own steps:** try Round 81 on a real phone (only simulated taps so far); new store builds (1.2.1, Android run 94, `docs/APP.md`; 1.2.0 with the Rhythm
  Devices Module is live on Android and iOS since 2026-12-27), which bring the new heart, the reminders and the new layout; a
  capture test on a phone of the faster engine.
- **The author's rules for the main screen (2026-12-24):** nothing on it that is not part of the model; no text boxes at the
  bottom of a tutorial; pictures over words for the cut and whole heart; no subtitles under Tutorial and Help.
- **Set aside by the author:** a V4R lead; a thickened septum (HCM), which would need a rebuilt heart (2026-12-26). Not to be
  reopened: the tall R in III of the left posterior fascicular block (19 mm since `claude/redesign-1` round 13, 29 mm before).

## Where things are

- **`milestone-1`** is the live site (ecgstudio.app, GitHub Pages) and holds everything, app included. Feature work: a branch
  cut from it, a pull request into it. `app-1` is kept equal to it (merge `origin/milestone-1` into `app-1` after each
  merge; a fast-forward fails because of its old sync merges, an ordinary merge leaves the files identical).
- **Android 1.0.1 on Google Play** (rolled out 2026-11-30, build 32). **1.0.2** built 2026-12-01 (Android workflow run 45, version code 45, from `milestone-1` at
  65647d3): the AAB to upload; the earlier run 37 AAB is out of date and must not be used, Training a one-time purchase; **iOS 1.2.0 on the App Store** (live
  2026-12-27; `app/ios`, `docs/APP.md`). The website's store links: `store()` in `src/inapp.js` (unlock pages: the visitor's
  store, or `/training` on a computer) and `tools/learn_pages.py` (`/training`: both).
- **Website:** the simulator; `/ecg/` the ECG library (37 pages); `/training` the app's page; `/app/` the app shell as a web
  page; `/app/training.html` Training: **both, and the course (`?learn`), only for the author's testing (the author, 2026-12-28: Training and the course are in the app and on test addresses only, never on the website)**: without the preview `?key=` they go to `/training` (`src/webgate.js`); `/app-oldmodel/` and `/app-48normalaxis/`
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
  (store product `devices`; one free Brady visit a day). Released with app 1.2.0: on Google Play, and waiting for Apple's
  approval since 2026-12-23. The author's preview on the web:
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
- **Tutorials, Help and About** (Round 80, 2026-12-24): a 6-step first tutorial with two challenges, a short lesson at the first tap on each section, a 6-step Training tutorial; the full ones in Help (the simulator's 13 steps on phones, 14 on the desktop; Training's); "Show me" buttons in Help, "1 Rhythm / 2 Findings" on the answer box, 4-chamber as the first view button.
- **View controls on the heart, Learn tab** (Round 81, 2026-12-24): phones and tablets have a whole/cut heart switch, View (angles) and Reset on the heart (its Undo removed the same day: no pop-up messages after Reset, the author), no cut slider; a three-card lesson at the first use of the speed; no Shock on the heart in WAP, MAT or an ectopic atrial rhythm; Learn is the middle tab; Labels, Leads and Legend in •••. Idea still open: challenges ("cause it yourself") in Learn.
- **Desktop tutorial** (2026-12-22, branch `claude/gracious-knuth-iadqwl` round 3): the website offers the interactive tour to first-time desktop visitors, with a pacemaker step; merged (PR #75).
- **App page** (2026-12-22, branch `claude/gracious-knuth-iadqwl` round 4): `/training` covers the course, Training and the Rhythm Devices Module with new screenshots ("On Android, iOS soon" until Apple approves 1.2.0: `DEVICES_IOS`); merged (PR #75).
- **Reminders** (2026-12-23, branch `claude/gracious-knuth-iadqwl` round 7): the app's local notifications (`@capacitor/local-notifications`): the daily ECG, and the course every other day, at a time the user picks; offered once after a daily ECG and once under the course's card; ⋯ → Reminders. Goes out with the next store builds (not on the website). Not yet tried on a real phone.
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
- **The simulator sets the heart, not the reading** (round 9): the text bar's named AV patterns (Mobitz II, 2:1, CHB…) are
  findings that offer their causes; what is set is the degree of disease at the AV node or in the His–Purkinje system,
  whose sliders keep their five named settings with four finer steps between each.
- **Arteries drawn on a thickened wall** (round 9): the wall as drawn is pushed out further than the model's cells
  (`thickenLV`), so a vessel can clear every cell and still be under the skin. `node tools/amcheck.js [condition]` measures
  each branch's stand-off from the drawn surface. Every artery is lifted back onto it when the walls are thickened (LVH,
  RVH, right heart strain) and only then (round 10); the LAD and PDA, in the groove between the ventricles, are stepped
  out of it (`grooveLift`, round 11).
- **One better live heart** (rounds 13–14 of `claude/redesign-1`, live since Round 83): scorecard **66/66**, blind
  reader **57/57** (62/66 and 55/57 before), RBBB −27°, LPFB +93° with R in III 19 mm. One heart for everything, in the simulator and in
  Training: no block presets left (round 14: the heart tilted 2°, the author's idea, put LPFB clear of +90°). The page's axis is read as Training
  reads it (R − S in I and aVF; LAFB −50°). If the course's strips are
  ever redrawn, the label "V3 · 4 mm" (12.2) becomes untrue (5.6 mm); the course shows its stored strips. Block presets are ruled
  out by the author. Search tools and the hearts found: `tools/research/`.
- **Different onsets per occlusion**: tested, not built (`tools/research/onsets.patch`); the author asked on 2026-12-26 whether it
  affects accuracy (it does not for what is checked now).

