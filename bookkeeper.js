/* Bookkeeper screen (makeover phase 1, Dec 20).
   A login listed in cc_bookkeepers (Ruth) gets only this: snap a receipt, type an expense, and see the
   expense log. Everything else in the Command Center stays owner-only, and the database enforces that
   (every other table checks admin_users). Expenses saved here wait for the owner's "Looks right". */
(() => {
'use strict';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n) => '$' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const bound = new WeakSet();
let active = null; // the bookkeeper screen now showing (one at a time)

async function onClick(ev) {
  const a = active, b = ev.target.closest('[data-bk]');
  if (!a || !b || !a.root.contains(b)) return;
  const PA = window.PA, R = window.PersenReceipts, act = b.dataset.bk;
  if (act === 'snap') R.open({ db: PA.db, mode: 'bookkeeper', expenses: a.list, onSaved: a.saved });
  if (act === 'type') R.typeIn({ db: PA.db, mode: 'bookkeeper', expenses: a.list, onSaved: a.saved });
  if (act === 'receipt') { const e = a.list().find((x) => x.id === b.dataset.id); if (e?.receipt_path) R.view(PA.db, e.receipt_path); }
  if (act === 'signout') { active = null; await PA.signOut(); a.onSignOut?.(); }
}

function start(root, { onSignOut } = {}) {
  const PA = window.PA, R = window.PersenReceipts;
  const label = Object.fromEntries(R.CATEGORIES);
  let expenses = [], problem = '';

  function draw(status) {
    const waiting = expenses.filter((e) => e.checked === false).length;
    root.innerHTML = `<div class="bk-wrap">
      <header class="bk-head"><div><span class="eyebrow">SOUNDSIDE PRINT CO. · BOOKS</span><h1>Expenses</h1></div><div style="display:flex;gap:10px;align-items:center"><img src="assets/brand/soundside-mark.svg" alt="Soundside Print Co. logo" width="44" height="44"><button type="button" class="btn ghost sm" data-bk="signout">Sign out</button></div></header>
      <div class="bk-actions"><button type="button" class="btn primary rs-snap" data-bk="snap">📸 Snap receipt</button><button type="button" class="btn ghost" data-bk="type">+ Type an expense</button></div>
      <p class="bk-status" aria-live="polite">${esc(status || problem || (waiting ? waiting + ' waiting for the owner to check.' : ''))}</p>
      <div class="bk-list">${expenses.length ? expenses.slice(0, 200).map((e) => `<div class="bk-row"><div><strong>${usd(e.amount)}</strong> · ${esc(label[e.category] || e.category)}${e.vendor ? ' · ' + esc(e.vendor) : ''}${e.checked === false ? '<span class="rs-check">Waiting for check</span>' : ''}<small>${esc(e.spent_on)}${R.extras(e) ? ' · ' + esc(R.extras(e)) : ''}${e.note ? ' · ' + esc(e.note) : ''}</small></div>${e.receipt_path ? `<button type="button" class="btn ghost sm" data-bk="receipt" data-id="${esc(e.id)}">🧾 Receipt</button>` : ''}</div>`).join('') : '<p class="owner-mini">No expenses yet. Snap the first receipt.</p>'}</div>
    </div>`;
  }
  async function load() {
    const { data, error } = await PA.db.from('cc_expenses').select('*').order('spent_on', { ascending: false }).limit(1000);
    problem = error ? 'Couldn\'t load the expense log: ' + error.message : '';
    expenses = data || [];
    draw();
  }
  const saved = (row) => { if (expenses.some((x) => x.id === row.id)) return; expenses = [row, ...expenses].sort((a, b) => String(b.spent_on).localeCompare(String(a.spent_on))); draw('Saved. The owner will check it.'); };

  root.dataset.view = 'books';
  active = { root, onSignOut, saved, list: () => expenses };
  if (!bound.has(root)) { bound.add(root); root.addEventListener('click', onClick); }
  draw('Loading…'); load();
}
window.PersenBooks = Object.freeze({ start });
})();
