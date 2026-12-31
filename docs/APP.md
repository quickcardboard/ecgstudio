# The app: state, releases, billing

The Android and iOS apps (Capacitor 8, package `com.ecgstudio.app`, project in `app/`). The history and the decisions that
shaped them are in `docs/archive/APP_PLAN.md`, `docs/archive/PREMIUM_PLAN.md`, `docs/archive/TUTORIAL_PLAN.md` and
`docs/archive/PLAY_LISTING.md`.

## State (2026-11-28)

- **Android:** 1.2.0 on Google Play; 1.1.0 (2026-12-08: the course, Round 70) and 1.0.0–1.0.2 before it. Training is a one-time purchase ($9.99, product id `training`); `"premium": true`
  in `site.json` locks it everywhere except where Google Play says it is owned.
- **iOS:** Xcode project in `app/ios` (Capacitor iOS, App Store purchases through the same plugin, the real icon and launch
  screen, App Store signing for Release). Built on the author's Mac;
  1.2.0 is on the App Store (1.1.0 before it): https://apps.apple.com/us/app/ecg-studio/id6840268108.
- **1.2.0 (the Rhythm Devices Module): live on Google Play and the App Store** (the author, 2026-12-27).
- **Next release: 1.2.1** (the author's number; set in `app/package.json`; Android run 94, version code 94, from Round 86; run 92 is the same but for the extreme axis label): the new heart, the new
  layout and tutorials, reminders, CRT at the nominal 100/130: everything since Android run 78 (2026-12-22, a9861a2), the 1.2.0 build. Runs 88
  and 90 (2026-12-26) say 1.2.0: do not upload them.
- **Then 1.2.2** (2026-12-31, set in `app/package.json`; the Android run on `milestone-1` with "release" ticked): Rounds 87 to 108. Compare with normal, light and dark
  look, two rhythms in one answer, sinus arrest, the escape rhythm named, breathing rate, pacing dependent tachy patients, links into Training
  (iPhone: the Associated Domains step below first).
- **Website:** the simulator is free at ecgstudio.app. `ecgstudio.app/training` is the app's page (what the app adds, the
  Google Play link). Training and the course are not on the website (the author, 2026-12-28): `ecgstudio.app/app/training.html`,
  `ecgstudio.app/app/` (the app shell as a web page, the app's exact look in a browser) and `ecgstudio.app/?learn` go to the app's page unless the
  browser has the author's preview `?key=` (`src/webgate.js`, put by the build in the website's pages only, never in `app/www/`). Branch previews and local files are open.

## How the app is put together

- **Shell** (`src/shell.html` → `app/index.html`): the module tabs (Simulator, Training) over the left of each module's
  header, one frame per module, billing, the back button.
- **Modules:** the simulator (`index.html?app`) and Training (`app/training.html?app`). `src/inapp.js` handles the app mode in
  each (light or dark: `src/theme.js`, `src/look.css`; no brand or Get the app, no safe-area insets inside the shell, messages to and from the shell).
- **Build:** `python3 tools/build.py --app` adds `app/www/` (not in git); `--app-only` (the app's `npm run build`) writes
  only `app/www/`, so a build on the Mac leaves git clean.
- **Offline:** local fonts in `app/www`; the Training workers come from Blob URLs; no service worker in the app.

## Releases

One version number: `"version"` in `app/package.json`. Android's `versionName` (`app/android/app/build.gradle`) and iOS's
version (`tools/ios_version.js`, run by `npm run release:ios`) both read it. Raise it for releases users will notice (1.0.1
fixes, 1.1.0 features). Build numbers count up by themselves: Android's is the workflow's run number, iOS's the UTC date and
time (YYMMDD.HHMM).

The apps carry a copy of the pages from when they were built; release both from the same `milestone-1` commit, a few fixes at
a time (the website updates on every merge). `app-1` is kept equal to `milestone-1` (merge `origin/milestone-1` into it);
its pushes build a debug APK.

1. **Website:** merge into `milestone-1` (live in minutes).
2. **Android:** Actions > Android app > Run workflow on `milestone-1`, "release" ticked; upload the run's AAB
   (`ecgstudio-release-aab`) in Play Console and roll it out.
3. **iOS, on the Mac:** `cd ~/ecgstudio && git checkout milestone-1 && git pull`, then `cd app && npm run release:ios` (sets
   the version and a new build number); in Xcode, Product > Archive > Distribute App > App Store Connect; commit the Xcode
   project's change (`git commit -am "iOS <version> (<build>)"`, the record of what went to Apple); in App Store Connect,
   the new version with that build, submitted for review. Day to day, `npm run sync:ios` for the Simulator changes no file
   in git.

### Android signing: the upload key

Google Play re-signs the app with its own key (Play App Signing); uploads are signed with an **upload key** that stays with
the author and in the repository's GitHub secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` = `upload`, `ANDROID_KEY_PASSWORD`), never in the repository. If it is lost, Play support can reset it.
How it was made: `docs/archive/APP_PLAN.md`, "Release signing".

## Reminders

Local notifications (`@capacitor/local-notifications`), scheduled on the phone by the shell (`src/shell.html`, "Reminders"):
no server, nothing sent anywhere, so the privacy policy and the stores' privacy forms are unchanged. At most one a day at the
chosen time (default 7 pm): today's daily ECG (with the streak once it is 2 days or more; none on a day the daily ECG is
done), and, when the user has opened the course and asked for it, the course's next lesson every other day instead. The
next 8 days are rescheduled at every start, return and leave of the app, so each says what is true then. Training offers
them once after a daily ECG and once under the course's card (Remind me / No thanks); ⋯ → Reminders turns them on or off
and sets the time. Tapping one opens today's ECG or the course where it was left. Android: the notification permission
(Android 13 on) is asked at Remind me; the plugin's exact-alarm permission is removed from the manifest (inexact alarms,
within minutes), so Play needs no exact-alarm declaration; the status-bar icon is `res/drawable/ic_stat_ecg.xml`.

## Links into the app (Round 97)

`https://ecgstudio.app/practice/` (iPhone) and `ecgstudio://practice` (Android) open Training. Android needs nothing more. iPhone, **once, before the first release with it** (the Release build is signed with the
profile "ECG Studio App Store", which must know about it, or Archive fails):
1. developer.apple.com > Certificates, Identifiers & Profiles > Identifiers > `com.ecgstudio.app`: tick Associated Domains, Save.
2. Profiles > ECG Studio App Store > Edit > Save (it is made again), Download, and double-click the file on the Mac.
Then release as always. To try it on a phone: tap a link to the address in Notes or Messages (typing it in Safari's bar never opens an app).

## Billing

- Plugin `@capgo/native-purchases`. The shell owns it: on start and on every return to the app it lists the account's
  purchases (Android: purchase state 1 = owned, 2 = payment pending; iOS: current entitlements) and the local prices, keeps
  what is owned on the device (`ecgApp.ents`, for starts without a connection) and sends it to the modules (`ents`). The
  modules ask to `buy` or `restore`; the answers are `bought` and `restored`.
- Products by module: `PRODUCTS` in the shell (`training` → `training`). A new module adds a line.
- **One purchase unlocks everything** (2026-12-08, same product `training`, same price): unlimited Training and the course's
  units 5–14. Free: the simulator, the course's Lesson 0 and Units 1–4, Training's daily ECG and 2 Train ECGs a day
  (`FREE_TRAIN` in `src/training.js`, counted per day when one is shown).
- **Rhythm Devices Module** (2026-12-19, a second product, id `devices`): the Device clinic beyond one free Brady clinic
  visit a day (the Tachy clinic, further Brady visits) and the simulator's programmer (its purchase page: `paywall()` in
  `src/clinic.js`, opened from the simulator with `cmd: 'pay'`). Free: the simulator with devices at nominal settings, one Brady visit a day with its programmer (counted
  when it starts). Not on the website: `index.html` there has devices at nominal settings and lead positions only; `?prog`
  and `?clinic` work on the website only with the author's preview `?key=` (and always in the app, on raw.githack
  previews and local files). Created in the Play Console on 2026-12-19 (id
  `devices`, purchase option `buy`, $9.99); App Store Connect: a Non-Consumable, id `devices` (not confirmed in these notes that it was created and submitted with 1.2.0). The page shows
  $9.99 until the store's price arrives.
- **The course in the app:** a module without a tab (`course`, `simulator.html?learn&app`), opened from the course card on
  Training's home (`go` with `cmd: 'continue' | 'home'`); it covers the tabs; its × on its list, and Android back there,
  return to Training. The course reads the store's answer (`ents`) like Training and asks to `buy` the product `training`.
  Training's card is written by the course (`localStorage` `ecgstudio.learn.card`). On the website the card opens
  `index.html?learn` (`&go=continue`; the website never linked Training or the course: they reach users through the app).
  The store product keeps its name ("Training", the author: the course is an addition to it).
- Memory: a hidden module is paused (no simulation, no drawing: `ui.offstage`), but keeps its page in memory (about 60 MB
  of JavaScript for the simulator, 70 MB for the course, measured in Chromium 2026-12-08, plus the 3D buffers), so a switch
  back is instant. If a low-memory phone struggles, the shell could unload the simulator's frame while the course shows.
- No server-side receipt check (the store's own records are the check).
- Training (`src/training.js`, "premium"): in the app, what the store says decides; the price shown is the store's, in the
  local currency. On the website the unlock button opens the store page.

### Testing purchases without paying

- **Debug builds own everything:** `app/android/app/src/debug/assets/public/dev-unlock.json` exists only in debug APKs; the
  shell finds it and treats every product as owned. Release builds never have it.
- **Previews on the web** (2026-12-19): `?key=<the author's word>` on any page (the simulator, Training, `/app/`)
  unlocks Training, the course and the Rhythm Devices Module on that browser, as if bought; `?key=0` turns it off. Only
  the word's SHA-256 is in the code (`src/previewkey.js`, salted `ecgstudio:`); the word is the author's, kept outside
  the repository. To change it: put the new word's hash (`printf 'ecgstudio:<word>' | sha256sum`) in `HASH` and rebuild.
  It replaced `?premium=1` and `?devices=1`, which were easy to guess. Do not give the link to students.
- **License testing** (Play Console > Settings) was skipped: testers buying in a Play build pay for real.

## Play Console notes

- Privacy: the app collects no data (progress lives on the device); privacy page at ecgstudio.app/privacy/. Public contact:
  tlioudevelop@gmail.com.
- Medical content: an educational-use statement in the listing and in About (not a diagnostic device).
- Store listing text as submitted: `docs/archive/PLAY_LISTING.md`.
