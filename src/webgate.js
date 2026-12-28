// Training is in the app and on test addresses only (the author, 2026-12-28): on ecgstudio.app its page and the app shell
// go to the app's page, unless this browser has the author's preview (?key=, src/previewkey.js, which runs first).
// tools/build.py puts this in app/training.html and app/index.html only, never in the phone apps' copy (app/www/).
(() => {
  if (!/(^|\.)ecgstudio\.app$/.test(location.hostname)) return;
  let own = false; try { own = localStorage.getItem('ecgstudio.premiumPreview') === '1'; } catch (e) { /* no storage */ }
  if (own) return;
  window.stop(); location.replace('/training/');   // (stop: nothing more of this page is read)
})();
