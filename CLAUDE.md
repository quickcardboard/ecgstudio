# ECG Studio

Interactive 3D heart and 12-lead ECG simulator, with Training (graded ECG practice): ecgstudio.app (GitHub Pages, repo
quickcardboard/ecgstudio, deployed from `milestone-1`), and the Android/iOS app (Capacitor, `app/`). Author: Thomas Liou.
Proprietary, all rights reserved (LICENSE). **Current state, open items and settled questions: `docs/HANDOFF.md`** (read it
first); the full history is `docs/DEVELOPMENT.md` (search it, do not read it through).

## Build

- `python3 tools/build.py` assembles the self-contained pages; commit them with the source changes (they are what the site
  serves). It writes:
  - `index.html`: the simulator (`src/template.html` + `vendor/` Three.js r128 and OrbitControls + `src/engine.js`,
    `src/app.js`, `src/simworker.js`, `src/tutorial.js`, `src/inapp.js` + `src/anatomy.json` + `src/torso_limb.json`);
  - `app/training.html`: Training (`src/training.html`, `src/training.js`, `src/training_gen.js`, `src/training_vocab.txt`,
    the engine, and `tools/reader.js` + `tools/rhythmread.js` for the "as is" answer keys). Training and the course (`?learn`) are for
    the app and test previews only, never the website (the author, 2026-12-28): `src/webgate.js` sends ecgstudio.app's to `/training`;
  - `app/index.html`: the app shell (`src/shell.html`) framing both with `?app`;
  - the ECG library `/ecg/` (`src/learn/topics.json` via `tools/learn_pages.py`; images and reads: `node tools/seo_shots.js
    [slug,…]`, rerun after engine changes), the app's page `/training`, `sitemap.xml`, `llms.txt`;
  - variants (`src/variants/*.json`: other engine defaults and torso, built to their own folder); none at present (the
    model live until Round 69, `app-oldmodel/`, was retired in Round 72: that address redirects to `/app/`).
  - `--app` adds `app/www/` for the native app (not in git); `--app-only` (the app's `npm run build`) writes only that.
- A build also rewrites every `/ecg/` page and `sitemap.xml` with the date: `git checkout -- ecg sitemap.xml` unless the
  library changed.
- `site.json`: author, contact, year (Help → About; the build stamps date and commit); `premium: true` locks Training until
  bought; `contactForm` and `reportForm` (Google Forms; the contact page `/contact/` and Training's problem reports).

## Code map

- `src/engine.js`: anatomy, model, simulation, lead fields; browser (`window.ECGStudio`) and Node
  (`require('./src/engine.js')`). Parameters in `DEFAULTS`.
- `src/app.js`: the simulator page: Three.js view, ECG paper, interpretation (`interpret()`), controls, layouts (desktop;
  touch, with the view controls on the heart and Learn as the middle tab: `body.m`, phones held sideways `ml`, tablets `t`, tablets held sideways `t tl`), share links, PNG export, the
  tutorial's hooks (`tourApi`). `window.ECGStudioApp` is a handle for tests (`sim`, `model`, `screenOf`, `coronaryScreen`,
  `touchTarget`, `tour`).
- `src/simworker.js`: the engine steps in a worker; `app.js` keeps a replica Sim that never steps (commands named
  `set…/add…/start…/stop…/shock/give…/stimulate…` run on it and are forwarded; each snapshot is written back). `?noworker`
  steps on the page.
- `src/normalbeat.js`: the ECG's "Compare with normal": a recorded normal beat (`src/normal_beats.json`, made by `tools/normalbeats.js`)
  laid under each beat; no second heart. After a change to the normal ECG: `node tools/normalcheck.js 0/3` (1/3, 2/3), and record again
  if a healthy row is marked.
- `src/training_gen.js`: Training's generator (rhythms `RHYTHMS`, abnormalities `ABN`, answer keys read "as is");
  `src/training.js`: Training's page (`window.ECGTraining`: `st`, `score`, `startMode`, `gen`, `BY_ID`).
- `src/tutorial.js`: the interactive tutorial (both pages). `src/loader.js`: the loading heart. `src/shell.html`,
  `src/inapp.js`: the app (`docs/APP.md`).

## One engine, every product (the author, 2026-12-28)

"I want all engine changes to reflect" in every product; "I don't want to manually update each". An engine change is done only when all of them have it, in the same piece of work and without being
asked again:
1. Simulator, Training's generator, course, clinic and programmer: one `python3 tools/build.py`. Never tune one of them on its own, or give one its own copy of the engine or its settings.
2. What is recorded from the engine (the programmer's stored episodes, the course's strips, the library's pictures…): `python3 tools/recorded.py` lists what is older than the engine, how to record it
   again and what to check; then `python3 tools/recorded.py done <name>`. A build names them too. If a new recording changes what a lesson or a case says, show the author.
3. The author's private companion repository that uses the generator (`list_repos` shows it; `add_repo`): once the change is on `milestone-1`, run its `tools/follow.js`, commit and push. Without
   access to it, its nightly job does the same by itself. Its details stay out of this repository, which is public.
4. Say in the reply which products have the change, and which get it later (the phone app: its next build).

## Validation (headless, Node)

Run the relevant checks before and after an engine change and compare. Baselines on 2026-12-26:

- `node tools/reader.js`: blind cardiologist-style read of 57 scenarios (single beats: blocks, hypertrophy, WPW,
  pericarditis, Brugada, atrial enlargement, thirteen occlusion sites at 1 h and 30 days; 10 s rhythm strips from
  `tools/rhythmscen.js` read by `tools/rhythmread.js`). **57/57**.
- `node tools/scorecard.js ['{params}'] [scenarios]`: textbook scorecard, 66 checks over normal, the blocks, LVH/RVH and
  infarcts. **66/66**.
- `ISCH_MS=3600 node tools/fullcheck.js '{}'`: ischaemia lead groups (ST at 1 h, Q at 30 days) for seven occlusion sites,
  axes and QRS shape. **iErr 2** (lead groups off target), **axErr 6.47** (axes: N 24°, LAFB −47°, LPFB 92°, LBBB 85°).
- `node tools/ischaudit.js [sites] [hours]`: ST/Q/T per lead for every occlusion site and time (`MP='{...}'` overrides
  parameters; the marginal branches `OM1,OM2,AM` only when named).
- Quick checks: `node tools/evalecg.js` (intervals, axis, per-lead R/S/T/P), `node tools/fascsearch.js '[{}]'`,
  `node tools/blocks.js`, `node tools/wpw.js`, `node tools/pwave.js` (also `'{"atria":{"ra":true}}'`),
  `node tools/stcheck.js`, `node tools/arrhythmia.js`, `node tools/avnrt.js`, `node tools/avrt.js`, `node tools/hyper.js`
  (the LVH and RVH presets of `hypertrophyOptions`).
- Devices: `node tools/devicecheck.js` (pacemaker timing, 16/16) and `node tools/crtcheck.js 0/2` (and 1/2; CRT at nominal settings,
  31/31). After a change to a lead site or the device also `icdcheck.js`, `disccheck.js` and the clinic's `clinicplay.js` (~20 min).
- `node tools/keyaudit_gen.js out.json N seedBase ischemia|-` (four in parallel, ~1 min per item) then
  `node tools/keyaudit_check.js out*.json`: Training answer-key self-test. Flags clearly visible ST/Q/T changes a key would
  mark wrong, named leads that do not clearly show their change, and unasked ischaemia still on the ECG. Baseline on
  2026-12-26, 240 items: 0 errors in 223 readable items (paced, VT/VF and AVNRT items are not measured); 1 flag that is not an
  error (ST depression inside an LBBB; flutter waves can be flagged as ST elevation).
- **`node tools/trainingcheck.js`: Training's answers, ~3 min; "all ok" before any change to the engine, the generator (`src/training_gen.js`) or its readers goes live.** It makes again the ECGs that once had a
  wrong answer (`tools/data/rhythmaudit_saved.json`; add one for every new mistake found) and 2 new ones of each of the 37 rhythms, and checks rhythm, numbers and explanation against the engine's own beats
  (`rhythmaudit_gen.js`, `rhythmaudit_check.js`) and ST, Q and T (`keyaudit_check.js`). After a change to rhythms or blocks: `node tools/trainingcheck.js 15` (~12 min). The blind reader's own misreadings are listed, not counted.
- **`node tools/readingcheck.js`: the simulator's own reading (rhythm line, numbers, findings), ~2 min; "all ok" before a change to `interpret()`/`readEcg()` or to the engine goes live.** It types the hearts of
  `tools/data/reading_lines.json` (one for every mistake found; add to it) into the built page and checks each reading against the beats.
- Training: build items with the generator directly (`require('./src/training_gen.js')(LH, { read, readRhythm },
  anatomy)`, then `G.setAsIs(true)`, `G.make({...})` or `G.build(recipe)`).

Two traps:
- **The app's heart is not the plain one.** The app, Training, the reader, the scorecard and fullcheck build it with
  `LH.hypertrophyOptions({})` (`new LH.Anatomy(json, ho.anatomy)`, `new LH.Model(A, ho.params)`: layered LV wall); the
  quick checks above and most older tools use `new LH.Anatomy(json)`. Results can differ (VF did, badly): check what the
  app shows on the app's heart.
- **`Object.assign(S.P, …)` changes the shared model's parameters** for every later Sim in the process: one setting per
  process when comparing.

Browser checks: the preinstalled Playwright Chromium, launched with `--use-gl=angle --use-angle=swiftshader
--enable-unsafe-swiftshader`, loading `index.html` (or `app/index.html` for the app) from `file://`. Desktop 1440×900 and
1280×720, a phone (iPhone 13 or Pixel 7, both orientations), a tablet (iPad Mini, both orientations). Before every push,
parse-check the built scripts of `index.html`, `app/training.html` and `app/index.html` (`node tools/parsecheck.js`). After a
layout or tutorial change: `node tools/phonecheck.js "iPhone 13" x a` (and `b`), `node tools/tourplay.js "iPhone 13" x full`
(also `quick`, `tips:speed,cut`, and `1440x900` for the desktop); all with real taps, about a minute each, up to four at once. After a change to the bar over the
  heart: `node tools/barcheck.js 1440x900` (also `1280x720`, and `1280x720 x` with the ECG expanded). After a change to the course or the
  heart: `node tools/coursecheck.js "iPhone 13" 0/3` (and 1/3, 2/3).

## Accuracy goals and known limitations

Both are wanted: textbook-accurate axes and amplitudes, and accurate ischaemia lead localisation and time course. Check both
kinds of regression when tuning. Known limitations:
- Limb leads and the V3–V6 ST-T come from a solved torso (`src/torso_limb.json`, solved for heartRotation 19, heartPitch
  −15, heartYaw 12; `claude/redesign-1` round 14): changing the heart's orientation needs a re-solved field (`tools/export_heart_torso.js` +
  `ANISO=1 tools/torso_v2.py`, ~1 min).
- Chest leads: the QRS is a heart-vector + near-field blend (with a cavity window over a scar); the ST-T comes from the solved
  torso in V5–V6, 75% in V4, 50% in V3 (`chestTorsoTLead`). V1–V2 ST-T stay on the blend (the torso field breaks Brugada's
  coved ST). A torso QRS loses R progression and the infarct Q waves.
- Axes (page: R − S in I and aVF, as the reader and Training): normal +40° on the page (reader +36°); LAFB −50° (−54°) with a small r in
  V1–V4; RBBB −6° (first 60 ms; −27° whole QRS); LPFB +92° (+93°; 90–93° in Training, R III 19 mm). One heart for everything, in the simulator and in Training: no block presets (the author; old `lp=` links are ignored).
- LBBB: R in I only 3.3 mm and a 0.6 mm q in V5.
- Infarcts: an old apical (distal-LAD) infarct also inverts T in II and aVF (wrap-around LAD); there is no V4R lead (an
  acute marginal, RV branch, occlusion raises V1–V2 since Round 76); proximal LCx at 30 days adds inferior Q (II) and swings the axis to −166°; an old distal LAD infarct has no Q in V2 (r 1.2 mm; V3–V5 have it), a very distal one's Q waves in V4 and V6 are at the threshold; Training's hyperacute
  LAD T is often not tall enough at fast rates and in AF.
- VT and VF slow the simulation on slower machines.

## Conventions

- **Working with the author:** a UI designer, not a coder. Explain in plain clinical and visual terms; give a
  recommendation, not a survey. Keep each change small, with a preview link
  (`https://raw.githack.com/quickcardboard/ecgstudio/<branch>/index.html`, `.../app/index.html`). Show before/after ECG
  images for engine changes. Ask before large computations (searches, refits). When something is unclear in a report,
  measure it before changing anything.
- Keep the Help guide text written by the author (Getting started, View controls, Control tabs) and the short tab
  instructions as they are unless asked; when a feature makes a sentence untrue, change only that sentence and say so.
- Reset returns to sinus rhythm at 72 bpm with no abnormalities.
- Do not put model identifiers in commits, code or docs.
- Branches: `milestone-1` is the live site. Work on a branch cut from it and reach the site through a pull request (pushing
  to `milestone-1` directly is not allowed). Merge, never cherry-pick, between branches. After any merge, rebuild
  (`python3 tools/build.py`) to resolve the built pages. After a merge into `milestone-1`, bring `app-1` up to it.
- Merging: the author allows Claude to merge its own pull requests into `milestone-1` without asking, once the change is
  done, built and checked (`gh api -X PUT repos/quickcardboard/ecgstudio/pulls/<n>/merge -f merge_method=merge`), then bring
  `app-1` up to it. Say in the reply what was merged, with the link. Never merge someone else's pull request this way.
- Every change adds a section at the end of `docs/DEVELOPMENT.md` (`Round N` on `milestone-1`; `<branch> round N` on a
  feature branch) and, when the state changes, a line in `docs/HANDOFF.md`.
