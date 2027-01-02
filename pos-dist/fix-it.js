/* POS "Fix it": one tap when the register seems stuck. It never deletes a sale, a payment or a checkout.
   Checkouts and recorded cash payments live on the server (and the pending cash payment id in this tab),
   so they come back after the reload. Only a cart that has not started checkout yet is cleared, and the
   cashier is told first. If the internet is down it does not reload, so the screen stays usable. */
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
function say(text) {
  let n = $('pos-fix-it-note');
  if (!n) { n = document.createElement('div'); n.id = 'pos-fix-it-note'; n.setAttribute('role', 'status'); document.body.append(n); }
  n.textContent = text; n.hidden = false; clearTimeout(say.t); say.t = setTimeout(() => { n.hidden = true; }, 8000);
}
async function reachable() {
  try {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000);
    await fetch(location.pathname + '?ping=' + Date.now(), { method: 'HEAD', cache: 'no-store', redirect: 'manual', signal: ctl.signal });
    clearTimeout(timer); return true;
  } catch (_) { return false; }
}
async function fixIt() {
  const btn = $('pos-fix-it'); if (!btn || btn.disabled) return;
  if (window.PersenPOSSwivel?.active?.()) { say('The customer has the iPad. Use the secure employee return first, then tap Fix it.'); return; }
  const s = (typeof window.PersenPOSRegisterState === 'function' && window.PersenPOSRegisterState()) || {};
  if (s.busy) { say('The register is saving something right now. Wait a few seconds, then tap Fix it again.'); return; }
  const lines = ['Fix it reloads the register with a fresh connection.', '', 'Completed sales, payments and drawer counts are saved and will not change.'];
  if (s.checkout) lines.push('The open checkout is saved and will come back after the reload.');
  if (s.cartItems > 0 && !s.checkout) lines.push('', 'The ' + s.cartItems + ' item(s) in the cart have NOT been paid and will be cleared. Scan them again after the reload.');
  lines.push('', 'You may need to sign in again with your badge and PIN.', '', 'Continue?');
  if (!window.confirm(lines.join('\n'))) return;
  const label = btn.textContent; btn.disabled = true; btn.textContent = 'Fixing…';
  if (!navigator.onLine || !(await reachable())) {
    btn.disabled = false; btn.textContent = label;
    say('No internet connection right now. Check the Wi-Fi, then tap Fix it again. Nothing was changed.');
    return;
  }
  try { await Promise.race([window.PA?.db?.auth?.refreshSession?.(), new Promise((r) => setTimeout(r, 5000))]); } catch (_) { /* the sign-in screen will show if needed */ }
  const url = new URL(location.href); url.searchParams.set('fixed', String(Date.now()));
  location.replace(url.toString());
}
function mount() {
  if ($('pos-fix-it')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'pos-fix-it'; b.className = 'pos-fix-it'; b.textContent = '🔧 Fix it';
  b.title = 'Reload the register with a fresh connection. Sales and payments are not changed.';
  b.addEventListener('click', fixIt);
  document.body.append(b);
  if (new URLSearchParams(location.search).has('fixed')) {
    const url = new URL(location.href); url.searchParams.delete('fixed'); history.replaceState(null, '', url.pathname + url.search + url.hash);
    say('✅ Fixed: the register reloaded with a fresh connection.');
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
window.PersenPOSFixIt = Object.freeze({ fixIt, reachable });
})();
