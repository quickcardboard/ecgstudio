# Tools

Run from the repository root. Each file's first lines say how to run it. The validation set and its baselines are in
`CLAUDE.md`.

## Build and pages

| Tool | What |
|---|---|
| `build.py` | builds every page (`--app`, `--app-only` for the native app) |
| `learn_pages.py` | the ECG library `/ecg/` and the app's page `/training` (run by `build.py`) |
| `seo_shots.js` | the ECG library's images and reads (`[slug,…]`; rerun after engine changes) |
| `app_shots.js` | phone screenshots for the app's page |
| `training_text.js` | writes `docs/TRAINING_TEXT.md` |
| `ios_version.js` | the iOS version and build number (`npm run release:ios` in `app/`) |

## Validation

| Tool | What |
|---|---|
| `clinic_strips.js` | the Device clinic's stored episodes: listed rate and duration against the strip (after re-recording) |
| `reader.js` | blind read of 57 scenarios (beats and, through `rhythmscen.js` + `rhythmread.js`, 10 s rhythm strips) |
| `scorecard.js` | 66 textbook checks |
| `fullcheck.js` | ischaemia lead groups, axes, QRS shape for a parameter set (`cstune.js`, `acttune.js` used by it and `refit.js`) |
| `ischaudit.js`, `ischemia.js`, `stcheck.js` | ST/Q/T per lead for occlusions; the time course; ST levels |
| `evalecg.js`, `fascsearch.js`, `blocks.js`, `wpw.js`, `pwave.js`, `hyper.js`, `atria.js` | quick checks (plain heart: see the trap in CLAUDE.md) |
| `arrhythmia.js`, `avnrt.js`, `avrt.js` | the arrhythmia drivers, AVNRT and AVRT induction |
| `trainlive.js` | builds random Training items and reports what was kept or rejected |
| `sim.js`, `measure.py`, `plot_ecg.py`, `plot_strip.py`, `plot_ischemia.py`, `regions.js`, `sectors.js`, `regiondecomp.js` | a headless run to a JSON dump, and measuring or plotting it |

## Model fitting and anatomy

| Tool | What |
|---|---|
| `physfit.js`, `refit.js`, `sweep.js` | parameter refits and sweeps (ask the author before long runs) |
| `export_heart_torso.js`, `torso_v2.py`, `torso_leadfield.py` | the solved torso fields (`src/torso_limb.json`; the old cylinder field is `data/torso_leadfield.json`) |
| `parse_vtk.py`, `build_anatomy.py` | the anatomy from the Rodero et al. mesh (`src/anatomy.json`) |

## The pages (Playwright)

- `parsecheck.js`: the built pages' scripts parse; before every push.
- `phonecheck.js`: the phone and tablet controls with real taps (heart switch, View, Learn, Reset and Undo).
- `tourplay.js`: plays the tutorials and the first-use lessons with real taps, on phones, tablets and the desktop.

## Marketing videos

`promo_clips.js`, `promo_edit.js`, `promo_store.js`, `promo_vf.js`, `promo_logo.js`, `promo_purple.py`, `music_loop.py`:
see `docs/VIDEO_TOOLS.md`.

## `research/` and `data/`

- `research/`: one-off studies from earlier rounds (activation geometry and maps, fascicle and fibre searches, Purkinje
  breakthrough, source splits, chest-lead experiments, ...), kept for reference; named in `docs/DEVELOPMENT.md` where they
  were used. They run from the repository root like the others.
- `data/`: saved search and fit results named in `docs/DEVELOPMENT.md`, the old cylinder torso field, and the reading
  batches' answer keys and reviews (`data/reading/`).
