// The app's light and dark (src/look.css): html.lk with lt or dk. It follows the phone's setting until the Dark mode switch in a
// ⋯ menu says otherwise; switched back to what the phone has, it follows the phone again. The shell and its modules each run this;
// a switch in one is passed to the others through the shell. Loaded in the app's shell and, by src/inapp.js, in its modules only.
window.ECGTheme = (function () {
  const KEY = 'ecgstudio.theme', phone = matchMedia('(prefers-color-scheme: dark)'), html = document.documentElement, on = [];
  let own = null, live = false; try { own = localStorage.getItem(KEY); } catch (e) { /* no storage: the phone's setting */ }
  const dark = () => (own === 'dark' || own === 'light' ? own === 'dark' : phone.matches);
  function apply() {
    if (!live) return;
    const d = dark(); html.classList.add('lk'); html.classList.toggle('dk', d); html.classList.toggle('lt', !d); html.dataset.theme = d ? 'dark' : 'light';
    for (const b of document.querySelectorAll('.theme')) b.setAttribute('aria-checked', String(d));
    for (const f of on) f(d);
  }
  phone.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', apply);
  return {
    dark, start() { live = true; apply(); }, listen(f) { on.push(f); },
    set(v) { own = v === 'dark' || v === 'light' ? v : null; try { if (own) localStorage.setItem(KEY, own); else localStorage.removeItem(KEY); } catch (e) { /* this time only */ } apply(); },
    flip() { const d = !dark(); this.set(d === phone.matches ? null : d ? 'dark' : 'light'); return own; },
  };
})();
