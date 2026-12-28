// Training and the course are in the app and on test addresses only (the author, 2026-12-28): on ecgstudio.app the app shell
// (/app/), Training's page and the course (?learn) go to the app's page, unless this browser has the author's preview
// (?key=, src/previewkey.js, which runs first). tools/build.py puts this in the website's pages, never in the phone apps' (app/www/).
(() => {
  if (!/(^|\.)ecgstudio\.app$/.test(location.hostname)) return;
  if (!/^\/app\//.test(location.pathname) && !/(^|[?&])learn\b/.test(location.search.slice(1))) return;   // (the simulator: open)
  let own = false; try { own = localStorage.getItem('ecgstudio.premiumPreview') === '1'; } catch (e) { /* no storage */ }
  if (own) return;
  window.stop(); location.replace('/training/');   // (stop: nothing more of this page is read)
})();
