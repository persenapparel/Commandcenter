/* "Fix it" button: one tap when the Command Center seems stuck.
   It never deletes anything. It checks the connection, refreshes the sign-in, and reloads the
   app with fresh files. Orders, customers and payments live in the database and are untouched. */
(() => {
'use strict';
async function reachable() {
  try {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000);
    await fetch(location.pathname + '?ping=' + Date.now(), { method: 'HEAD', cache: 'no-store', redirect: 'manual', signal: ctl.signal });
    clearTimeout(timer); return true;
  } catch { return false; }
}
function say(m, ms = 7000) { const t = document.getElementById('owner-toast'); if (!t) return; t.textContent = m; t.style.display = 'block'; clearTimeout(window._ownerToastTimeout); window._ownerToastTimeout = setTimeout(() => { t.style.display = 'none'; }, ms); }
async function fixIt(button) {
  if (button.disabled) return;
  if (!window.confirm('Fix it will reload the Command Center with a fresh connection.\n\nYour orders, customers and payments are saved and will not change. Anything typed but not saved yet on this screen will be cleared.\n\nContinue?')) return;
  const label = button.textContent; button.disabled = true; button.textContent = 'Fixing…';
  if (!navigator.onLine || !(await reachable())) {
    button.disabled = false; button.textContent = label;
    say('No internet connection right now. Check Wi-Fi or cell signal, then tap Fix it again. Nothing was changed.');
    return;
  }
  try { await Promise.race([window.PA?.db?.auth?.refreshSession?.(), new Promise((r) => setTimeout(r, 5000))]); } catch { /* sign-in screen will show after reload if needed */ }
  const url = new URL(location.href); url.searchParams.set('fixed', String(Date.now()));
  location.replace(url.toString());
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-fix-it]'); if (b) { e.preventDefault(); e.stopPropagation(); fixIt(b); } }, true);
// After a fix, tidy the address bar and confirm.
if (new URLSearchParams(location.search).has('fixed')) {
  const url = new URL(location.href); url.searchParams.delete('fixed'); history.replaceState(null, '', url.pathname + url.search + url.hash);
  window.addEventListener('load', () => setTimeout(() => say('✅ Fixed: the Command Center reloaded with a fresh connection.', 4000), 1200));
}
window.PersenFixIt = { fixIt, reachable };
})();
