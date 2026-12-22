// App mode: this page runs as a module inside the app shell (app/index.html loads it in a frame with ?app).
// The shell draws the module tabs over the left of this page's header (html.inapp reserves --tabs-w there);
// this script tells the shell when that header is covered (full-screen views, help and other pages: a page's own
// header counts only when marked .app-bar), and passes the shell's show/hide and the other modules' requests on.
(function () {
  const active = /[?&]app(?:[=&]|$)/.test(location.search) && window.parent !== window;
  const listeners = {};
  const api = window.ECGInApp = {
    active,
    site: 'https://ecgstudio.app/',   // (links shared from the app point at the website)
    post(type, data) { if (active) parent.postMessage(Object.assign({ ecgApp: type }, data || {}), '*'); },
    listen(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    go(module, hash, cmd) { api.post('go', { module, hash: hash || '', cmd: cmd || '' }); },   // switch to another module (e.g. the simulator on a scenario)
    // where the website sends a visitor for the app (the unlock pages of Training, the course and the Device clinic): the
    // App Store on an iPhone or iPad (iPadOS reports itself as a Mac with a touch screen), Google Play on Android, and the
    // app's page with both stores (/training) anywhere else
    store() {
      const ua = navigator.userAgent || '';
      if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return { url: api.APP_STORE, label: 'Get ECG Studio on the App Store' };
      if (/Android/i.test(ua)) return { url: api.PLAY_STORE, label: 'Get ECG Studio on Google Play' };
      return { url: api.site + 'training/', label: 'Get the ECG Studio app' };
    },
    APP_STORE: 'https://apps.apple.com/us/app/ecg-studio/id6840268108',
    PLAY_STORE: 'https://play.google.com/store/apps/details?id=com.ecgstudio.app',
  };
  if (!active) return;
  document.documentElement.classList.add('inapp');
  document.documentElement.dataset.theme = 'dark';   // (the app is dark only; the website follows the phone's setting)
  addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== parent || !d || !d.ecgApp) return;
    if (d.ecgApp === 'tabs') { document.documentElement.style.setProperty('--tabs-w', `${d.w}px`); soon(); }
    if (d.ecgApp === 'caps' && d.share) nativeShare();
    if (d.ecgApp === 'shared' && shares[d.id]) {
      const p = shares[d.id]; delete shares[d.id];
      if (d.ok) p.res(); else p.rej(Object.assign(new Error(d.err || 'Share failed'), { name: d.abort ? 'AbortError' : 'Error' }));
    }
    for (const fn of listeners[d.ecgApp] || []) fn(d);
  });
  // In the Android app the WebView has no Web Share: the page's navigator.share (text, links and image files) goes
  // through the shell to the system share sheet (save to Photos, send, ...)
  const shares = {}; let shareSeq = 0;
  const asData = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
  function nativeShare() {
    const share = async (data) => {
      data = data || {};
      const files = await Promise.all([...(data.files || [])].map(async (f) => ({ name: f.name, data: await asData(f) })));
      return new Promise((res, rej) => {
        const id = ++shareSeq; shares[id] = { res, rej };
        api.post('share', { id, title: data.title || '', text: data.text || '', url: data.url || '', files });
      });
    };
    try {
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    } catch (e) { /* the browser's own share stays */ }
  }

  // is the header under the tabs showing? (whatever covers the top-left corner decides)
  let last = null, queued = false;
  function check() {
    queued = false;
    const el = document.elementFromPoint(4, 25);
    const on = !!(el && el.closest('header:not(.mbar), .app-bar'));   // (.mbar: a screen's own bar, no tabs over it)
    if (on !== last) { last = on; api.post('chrome', { on }); }
  }
  function soon() { if (!queued) { queued = true; requestAnimationFrame(check); } }
  function start() {
    new MutationObserver(soon).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'class', 'open'] });
    addEventListener('resize', soon);
    addEventListener('pointerup', () => { soon(); setTimeout(soon, 350); });
    addEventListener('transitionend', soon);
    api.post('ready'); soon();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
