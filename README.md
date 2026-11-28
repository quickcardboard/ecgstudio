# ECG Studio

**See the ECG come from the heart.** [ECG Studio](https://ecgstudio.app) is an interactive 3D heart and 12-lead ECG
simulator for students and teachers of electrocardiography. Every complex on the tracing is
computed live from a CT-derived four-chamber heart: block a fascicle, occlude a coronary
artery or start a tachycardia, and watch the wavefront change in 3D while the 12 leads
redraw on standard ECG paper.

It runs entirely in the browser as a single self-contained file, offline too. No install, no account,
no data leaves the device.

## What you can do

- **Rhythms:** sinus rhythm at any rate, PACs and PVCs (click anywhere on the
  heart to pace an ectopic beat), atrial fibrillation and flutter, ectopic atrial rhythm, MAT,
  junctional and ventricular escape (at any rate, or none), AVNRT, AVRT and WPW pre-excitation,
  ventricular tachycardia, torsades de pointes and fibrillation.
- **Conduction blocks:** sinus node disease (SA exit block, pauses, arrest), first-, second- (Wenckebach and Mobitz II)
  and third-degree AV block,
  right and left bundle branch block, left anterior and posterior fascicular block. Click the
  conduction system in 3D to cut it anywhere.
- **Ischemia and infarction:** occlude the LAD, LCx or RCA at proximal, mid or distal sites (or
  click an artery), then scrub through time to follow hyperacute T waves, ST elevation and
  reciprocal depression, Q-wave formation and T-wave inversion. Subendocardial ischemia,
  posterior and right-ventricular involvement are included.
- **Structure and conditions:** left and right ventricular hypertrophy, atrial enlargement, pericarditis,
  the Brugada type 1 pattern, electrolyte disorders, hypothermia and Wellens' pattern.
- **Learn:** a live interpretation banner with rate, intervals, axis and QTc, plus a Learn tab
  that explains the key features and common pitfalls of whatever is on screen.
- **Explore the anatomy:** rotate the heart, cut it open in four-chamber, lateral or short-axis
  views, show lead vectors and the live heart vector, and colour cells by their electrical state.

- **Share and save:** the Share button copies a link that reopens the exact scenario; Save PNG
  downloads the ECG with its interpretation.

Works on desktop, tablets and phones. **Training** (graded ECG practice with a rating per skill) is in the Android app
on Google Play, which also carries the simulator.

## How it works

A cellular automaton spreads activation through about 37,000 tissue cells (2 mm voxels) of an
average adult heart, with fibre anisotropy, restitution, a decremental AV node and a full His–Purkinje
system. Each cell carries its own action potential, and the 12 leads are computed from the
resulting electrical field through torso and chest lead fields. Nothing is drawn from templates,
so combinations (say, an inferior infarct with LAFB in atrial fibrillation) produce their own
ECG. Model choices and validation against textbook values are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Running it

Open `index.html` in a modern browser. It is one self-contained file (≈5.5 MB): Three.js r128 and
OrbitControls are inlined too (`vendor/`), so it works offline.

## Layout

```
src/engine.js      engine (browser + Node): anatomy, model, simulation, lead fields
src/app.js         Three.js view, ECG paper, interpretation, controls
src/template.html  page shell and styles
src/training*.js   Training: the ECG generator and the page (built to app/training.html)
src/anatomy.json   generated voxel grid + surfaces + landmarks
src/torso_limb.json  lead fields of the solved torso (tools/torso_v2.py)
app/               the Android/iOS app (Capacitor) and its shell
tools/             build + validation scripts (tools/README.md)
vendor/            Three.js r128 + OrbitControls (MIT), inlined by the build
site.json          author, contact and year shown in Help → About and the page metadata
index.html         built single-file app (python3 tools/build.py)
```

Rebuild the anatomy (needs `average.tar.gz` from the Zenodo record below):

```
python3 tools/parse_vtk.py average.vtk mesh.npz
python3 tools/build_anatomy.py mesh.npz out/ 2.0
```

Headless checks: `node tools/evalecg.js` (intervals and axes), `node tools/sim.js 3000 72 out.json`
plus `python3 tools/plot_ecg.py out.json plot.png 1600 1100`.

## Attribution

Anatomy: Rodero C, Strocchi M, Marciniak M, et al. *Virtual cohort of extreme and average
four-chamber heart meshes from statistical shape model.* Zenodo (2021),
doi:10.5281/zenodo.4593739, licensed CC BY 4.0. The mesh was voxelized, decimated and
re-oriented; the conduction system and electrophysiology are ECG Studio's own.

ECG Studio is an educational model, not a diagnostic device.

## Licence

Copyright (c) 2026 Thomas Liou. All rights reserved. See [LICENSE](LICENSE). Three.js (MIT) and the
anatomy (CC BY 4.0) remain under their own licences.
