/* Money: where the business money goes.
   Money in (every paid sale) − what you spent (expense log) − your pressing pay (per piece)
   = what's left, split into buckets (personal savings, business, you). Owner-only data:
   expenses in cc_expenses, split settings in cc_pricing key 'finance'. Text is always set safely. */
(() => {
'use strict';
const SEASONAL = '/api/seasonal-store';
const CATEGORIES = [['blanks', 'Blank shirts / S&S'], ['transfers', 'DTF / transfers'], ['supplies', 'Supplies (ink, film, tape)'], ['equipment', 'Equipment'], ['shipping', 'Shipping / postage'], ['fees', 'Fees (Square, Venmo, website)'], ['other', 'Other']];
const CAT_LABEL = Object.fromEntries(CATEGORIES);
const SOURCE_LABEL = { christmas: '🎄 Christmas shop', register: '🧾 In person (POS)', website: '🌐 Website', invoice: '📄 Invoices', manual: '✍️ Orders you added' };
const DEFAULTS = Object.freeze({
  perPiece: 1.5,
  buckets: [
    { id: 'personal', name: 'Personal savings', pct: 50, mine: true },
    { id: 'business', name: 'Business account', pct: 40, mine: false },
    { id: 'you', name: 'Spending money for you', pct: 10, mine: true },
  ],
});
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const usd = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(r2(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymd = (d) => { const x = new Date(d); return Number.isFinite(x.getTime()) ? x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') : ''; };
const dayOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ymd(v));

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const per = s.perPiece == null || s.perPiece === '' ? DEFAULTS.perPiece : Number(s.perPiece);
  const saved = Array.isArray(s.buckets) ? s.buckets : [];
  const buckets = DEFAULTS.buckets.map((d) => {
    const b = saved.find((x) => x && x.id === d.id) || {};
    const pct = num(b.pct ?? d.pct);
    return { id: d.id, name: String(b.name || d.name).slice(0, 60), pct: Math.min(100, Math.max(0, pct)), mine: d.mine };
  });
  return { perPiece: Number.isFinite(per) && per >= 0 && per <= 100 ? r2(per) : DEFAULTS.perPiece, buckets };
}
const pctTotal = (settings) => r2(settings.buckets.reduce((n, b) => n + b.pct, 0));

// The split. Pressing pay comes out first (after expenses); the rest is shared by the buckets.
function split({ income, expenses, pieces, settings }) {
  const s = normalize(settings);
  income = r2(income); expenses = r2(expenses); pieces = Math.max(0, num(pieces));
  const pressingOwed = r2(pieces * s.perPiece);
  const afterCosts = r2(income - expenses);
  const pressing = r2(Math.min(pressingOwed, Math.max(0, afterCosts)));
  const left = r2(Math.max(0, afterCosts - pressing));
  const short = r2(Math.max(0, pressingOwed - pressing) + Math.max(0, -afterCosts));
  const total = pctTotal(s) || 100;
  let given = 0;
  const buckets = s.buckets.map((b, i) => {
    const last = i === s.buckets.length - 1;
    const amount = last && total === 100 ? r2(left - given) : r2(left * b.pct / total);
    given = r2(given + amount);
    return { ...b, amount };
  });
  const mine = r2(buckets.filter((b) => b.mine).reduce((n, b) => n + b.amount, 0));
  return { income, expenses, pieces, perPiece: s.perPiece, pressingOwed, pressing, afterCosts, left, short, buckets,
    youKeep: r2(pressing + mine), businessKeeps: r2(buckets.filter((b) => !b.mine).reduce((n, b) => n + b.amount, 0)) };
}

const qtySum = (items, key) => (Array.isArray(items) ? items : []).reduce((n, l) => n + Math.max(0, num(l && l[key])), 0);
const share = (part, whole) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 1);

// Every payment that came in, as {day, amount, pieces, source, label}.
function incomeEntries({ christmas = [], register = [], website = [], websitePayments = [], invoices = [], invoicePayments = [], manual = [] }) {
  const out = [];
  for (const o of christmas) {
    const got = Math.max(0, num(o.paid) - num(o.refunded)) / 100; if (got <= 0) continue;
    out.push({ day: dayOf(o.created_at), amount: r2(got), pieces: qtySum(o.items, 'qty') * share(got, num(o.total) / 100), source: 'christmas', label: o.contact_name || 'Christmas order' });
  }
  for (const p of register) {
    const total = num(p.total) / 100;
    const got = Math.max(0, num(p.net ?? (num(p.total) - num(p.refund)))) / 100; if (got <= 0) continue;
    out.push({ day: dayOf(p.created_at), amount: r2(got), pieces: qtySum(p.items, 'qty') * share(got, total), source: 'register', label: 'In-person sale' });
  }
  const orders = new Map(website.map((o) => [o.id, o]));
  for (const pay of websitePayments) {
    const amt = num(pay.amount); if (amt <= 0) continue;
    const o = orders.get(pay.order_id) || {};
    out.push({ day: dayOf(pay.received_on || pay.created_at), amount: r2(amt), pieces: Math.max(0, num(o.item_quantity) || 1) * share(amt, num(o.item_subtotal)), source: 'website', label: o.customer_name || 'Website order' });
  }
  const docs = new Map(invoices.map((i) => [i.id, i]));
  for (const pay of invoicePayments) {
    const amt = num(pay.amount); if (amt <= 0) continue;
    const i = docs.get(pay.invoice_id) || {};
    out.push({ day: dayOf(pay.received_on || pay.created_at), amount: r2(amt), pieces: qtySum(i.line_items, 'quantity') * share(amt, num(i.total)), source: 'invoice', label: (i.invoice_number ? '#' + i.invoice_number + ' ' : '') + (i.customer_name || 'Invoice') });
  }
  for (const m of manual) {
    const n = /(?:^|\n)Paid:\s*Yes/i.test(m.internal_notes || '');
    const price = num(String((/(?:^|\n)Price:\s*([^\n]+)/i.exec(m.internal_notes || '') || [])[1] || '').replace(/[^0-9.]/g, ''));
    if (!n || price <= 0 || m.status === 'Cancelled') continue;
    out.push({ day: dayOf(m.created_at), amount: r2(price), pieces: Math.max(0, num(m.quantity) || 1), source: 'manual', label: m.customer_name || m.title || 'Order' });
  }
  return out.filter((e) => e.day);
}

function range(period, now = new Date()) {
  const today = ymd(now);
  const y = now.getFullYear(), m = now.getMonth();
  if (period === 'week') { const d = new Date(y, m, now.getDate() - 6); return { from: ymd(d), to: today, label: 'Last 7 days' }; }
  if (period === 'month') return { from: ymd(new Date(y, m, 1)), to: today, label: now.toLocaleString('en-US', { month: 'long' }) };
  if (period === 'last') return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)), label: new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long' }) };
  if (period === 'year') return { from: ymd(new Date(y, 0, 1)), to: today, label: String(y) };
  return { from: '0000-01-01', to: '9999-12-31', label: 'All time' };
}
const inRange = (day, r) => day >= r.from && day <= r.to;

// Tips on invoice payments (cc_invoice_tips, Dec 21): shown on their own, never in money in, sales or the split.
function tipTotals(tips, r) {
  const ins = (Array.isArray(tips) ? tips : []).filter((t) => num(t.amount) > 0 && inRange(dayOf(t.received_on), r));
  return { tips: r2(ins.reduce((n, t) => n + num(t.amount), 0)), tipCount: ins.length };
}

function summarize({ entries, expenses, settings, period, now, tips = [] }) {
  const r = range(period, now);
  const ins = entries.filter((e) => inRange(e.day, r));
  const outs = expenses.filter((e) => inRange(dayOf(e.spent_on), r));
  const income = ins.reduce((n, e) => n + e.amount, 0);
  const spent = outs.reduce((n, e) => n + num(e.amount), 0);
  const pieces = Math.round(ins.reduce((n, e) => n + e.pieces, 0));
  const bySource = {}; for (const e of ins) { bySource[e.source] = bySource[e.source] || { amount: 0, count: 0 }; bySource[e.source].amount = r2(bySource[e.source].amount + e.amount); bySource[e.source].count++; }
  const byCat = {}; for (const e of outs) byCat[e.category] = r2((byCat[e.category] || 0) + num(e.amount));
  return { range: r, sales: ins.length, bySource, byCat, expenseRows: outs, ...tipTotals(tips, r), ...split({ income, expenses: spent, pieces, settings }) };
}

// A receipt snapped from the bottom bar, menu or Home while Money is open shows up here right away.
let onExternalSave = null;
if (typeof document !== 'undefined') document.addEventListener('cc:expense-saved', (ev) => onExternalSave?.(ev.detail));

function mount() {
  const root = document.getElementById('money-root');
  if (!root || root.dataset.mounted) return;
  root.dataset.mounted = 'true';
  const PA = window.PA;
  let settings = normalize(null), entries = [], expenses = [], tips = [], problems = [], period = 'month', busy = false, editing = null, expensesReady = true, settingsSaved = true;
  const rows = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
  async function token() {
    const { data, error } = await PA.db.auth.getSession();
    if (error || !data?.session?.access_token) throw Error('Sign in again.');
    return data.session.access_token;
  }
  async function christmasData() {
    const r = await fetch(SEASONAL + '/dashboard', { cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer ' + await token() } });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw Error(typeof d?.error === 'string' ? d.error : 'unavailable');
    return d || {};
  }

  async function load() {
    if (busy) return; busy = true; problems = [];
    root.querySelector('.mn-status')?.replaceChildren(document.createTextNode('Loading…'));
    const src = {};
    await Promise.all([
      christmasData().then((d) => { src.christmas = d.online || []; src.register = d.pos || []; }).catch((e) => problems.push('Christmas shop and in-person sales: ' + e.message)),
      Promise.all([rows(PA.db.from('customer_orders').select('id,customer_name,item_quantity,item_subtotal').limit(2000)), rows(PA.db.from('customer_order_payments').select('order_id,amount,received_on,created_at').limit(5000))])
        .then(([o, p]) => { src.website = o; src.websitePayments = p; }).catch((e) => problems.push('Website orders: ' + (e.message || 'unavailable'))),
      Promise.all([rows(PA.db.from('business_invoices').select('id,invoice_number,customer_name,line_items,total').limit(2000)), rows(PA.db.from('invoice_payments').select('invoice_id,amount,received_on,created_at').limit(5000))])
        .then(([i, p]) => { src.invoices = i; src.invoicePayments = p; }).catch((e) => problems.push('Invoices: ' + (e.message || 'unavailable'))),
      rows(PA.db.from('manual_business_orders').select('customer_name,title,quantity,status,internal_notes,created_at').limit(2000))
        .then((m) => { src.manual = m; }).catch((e) => problems.push('Orders you added: ' + (e.message || 'unavailable'))),
      rows(PA.db.from('cc_expenses').select('*').order('spent_on', { ascending: false }).limit(5000))
        .then((x) => { expenses = x; expensesReady = true; }).catch((e) => { expensesReady = false; problems.push('Expense log: ' + (/cc_expenses|schema cache|does not exist/i.test(e.message || '') ? 'not set up yet' : (e.message || 'unavailable'))); }),
      // Tips are optional: before the database update the table doesn't exist, and that is not a problem.
      rows(PA.db.from('cc_invoice_tips').select('amount,received_on').limit(5000)).then((x) => { tips = x; }).catch(() => { tips = []; }),
      rows(PA.db.from('cc_pricing').select('value').eq('key', 'finance'))
        .then((x) => { settings = normalize(x[0]?.value); }).catch(() => { settings = normalize(null); }),
    ]);
    entries = incomeEntries(src);
    busy = false; if (root.isConnected) draw();
  }

  function draw() {
    const s = summarize({ entries, expenses, settings, period, now: new Date(), tips });
    const max = Math.max(1, ...s.buckets.map((b) => b.amount), s.pressing);
    const bar = (amount, cls) => `<span class="mn-bar ${cls || ''}"><span style="width:${Math.round(Math.max(0, amount) / max * 100)}%"></span></span>`;
    const pct = pctTotal(settings);
    root.innerHTML = `
      <div class="mn-head"><h2>Money</h2><button type="button" class="btn ghost sm" data-mn="refresh">Refresh</button></div>
      <p class="owner-mini">Where your money goes: what came in, what you spent, your pressing pay, and how the rest is split. Only you can see this.</p>
      <div class="mn-chips" role="group" aria-label="Time period">${[['week', 'Last 7 days'], ['month', 'This month'], ['last', 'Last month'], ['year', 'This year'], ['all', 'All time']].map(([k, t]) => `<button type="button" class="ao-chip mn-chip" data-mn="period" data-id="${k}" aria-pressed="${k === period}">${t}</button>`).join('')}</div>
      <p class="mn-status owner-mini" role="status">${problems.length ? '' : esc(s.range.label)}</p>
      ${problems.length ? `<div class="owner-flag owner-load-issue" role="alert"><strong>Some numbers may be missing:</strong><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}

      <section class="mn-flow" aria-label="Money summary">
        <div class="mn-step"><span>Money in</span><strong>${usd(s.income)}</strong><small>${s.sales} payment${s.sales === 1 ? '' : 's'} · ${s.pieces} piece${s.pieces === 1 ? '' : 's'}</small></div>
        <div class="mn-step mn-minus"><span>− You spent</span><strong>${usd(s.expenses)}</strong><small>${s.expenseRows.length} expense${s.expenseRows.length === 1 ? '' : 's'} logged</small></div>
        <div class="mn-step mn-minus"><span>− Your pressing pay</span><strong>${usd(s.pressing)}</strong><small>${s.pieces} × ${usd(s.perPiece)}${s.pressing < s.pressingOwed ? ' · owed ' + usd(s.pressingOwed) : ''}</small></div>
        <div class="mn-step mn-total"><span>= Left to split</span><strong>${usd(s.left)}</strong><small>profit after costs and your pay</small></div>
      </section>
      ${s.tips > 0 ? `<p class="owner-mini mn-tips">💝 Tips: <strong>${usd(s.tips)}</strong> from ${s.tipCount} payment${s.tipCount === 1 ? '' : 's'}. Kept out of money in, sales and your split.</p>` : ''}
      ${s.short > 0 ? `<p class="owner-flag mn-short">⚠️ Spending is more than money in for ${esc(s.range.label.toLowerCase())}: you're ${usd(s.short)} short, so there's nothing to split yet.</p>` : ''}

      <section class="mn-keep" aria-label="What you keep">
        <div class="mn-big mn-you"><span>You get to keep</span><strong>${usd(s.youKeep)}</strong><small>pressing pay + ${esc(s.buckets.filter((b) => b.mine).map((b) => b.name.toLowerCase()).join(' + '))}</small></div>
        <div class="mn-big mn-biz"><span>Stays in the business</span><strong>${usd(s.businessKeeps)}</strong><small>for blanks, DTF, equipment and growing</small></div>
      </section>

      <section class="mn-card" aria-label="Where it goes">
        <h3>Where it goes</h3>
        <div class="mn-row"><span>👕 Your pressing pay <small>${usd(s.perPiece)} a piece</small></span>${bar(s.pressing, 'mn-mine')}<strong>${usd(s.pressing)}</strong></div>
        ${s.buckets.map((b) => `<div class="mn-row"><span>${b.mine ? '💵' : '🏦'} ${esc(b.name)} <small>${b.pct}% of profit${b.mine ? ' · yours' : ''}</small></span>${bar(b.amount, b.mine ? 'mn-mine' : '')}<strong>${usd(b.amount)}</strong></div>`).join('')}
      </section>

      <section class="mn-card" aria-label="Where the money came from">
        <h3>Where it came from</h3>
        ${Object.keys(s.bySource).length ? Object.entries(s.bySource).sort((a, b) => b[1].amount - a[1].amount).map(([k, v]) => `<div class="mn-line"><span>${SOURCE_LABEL[k] || esc(k)} <small>${v.count}</small></span><strong>${usd(v.amount)}</strong></div>`).join('') : '<p class="owner-mini">No paid sales in this period.</p>'}
      </section>

      <section class="mn-card" aria-label="Expenses">
        <div class="mn-head"><h3>What you spent</h3>${expensesReady ? `<span class="mn-head-btns">${window.PersenReceipts ? '<button type="button" class="btn primary sm" data-mn="snap">📸 Snap receipt</button>' : ''}<button type="button" class="btn ${window.PersenReceipts ? 'ghost' : 'primary'} sm" data-wf="supplies">🛒 Log supplies</button><button type="button" class="btn ghost sm" data-mn="add">+ Other expense</button></span>` : ''}</div>
        ${expensesReady ? '' : '<p class="owner-flag">The expense log isn\'t set up yet. Money in and your split still work.</p>'}
        <div class="mn-form-box"></div>
        ${Object.keys(s.byCat).length ? `<div class="mn-cats">${Object.entries(s.byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<span class="mn-cat">${esc(CAT_LABEL[k] || k)} <strong>${usd(v)}</strong></span>`).join('')}</div>` : ''}
        <div class="mn-list">${s.expenseRows.length ? s.expenseRows.map((e) => `<div class="mn-exp"><div><strong>${usd(num(e.amount))}</strong> · ${esc(CAT_LABEL[e.category] || e.category)}${e.vendor ? ' · ' + esc(e.vendor) : ''}${e.checked === false ? '<span class="rs-check">Check me · from the bookkeeper</span>' : ''}<small>${esc(e.spent_on)}${window.PersenReceipts?.extras(e) ? ' · ' + esc(window.PersenReceipts.extras(e)) : ''}${e.note ? ' · ' + esc(e.note) : ''}</small></div><div class="mn-exp-btns">${e.checked === false ? `<button type="button" class="btn primary sm" data-mn="ok" data-id="${esc(e.id)}">✓ Looks right</button>` : ''}${e.receipt_path ? `<button type="button" class="btn ghost sm" data-mn="receipt" data-id="${esc(e.id)}">🧾 Receipt</button>` : ''}<button type="button" class="btn ghost sm" data-wf="link" data-ref="${esc(e.id)}" title="Which orders was this used for?">🔗 Orders</button><button type="button" class="btn ghost sm" data-mn="edit" data-id="${esc(e.id)}">Edit</button><button type="button" class="btn ghost sm" data-mn="delete" data-id="${esc(e.id)}">Delete</button></div></div>`).join('') : (expensesReady ? '<p class="owner-mini">Nothing logged for this period. Add what you pay S&S, DTF, supplies and equipment so your profit is real.</p>' : '')}</div>
      </section>

      <div class="mn-card" data-wf-stock></div>

      <details class="mn-card mn-settings"${settingsSaved ? '' : ' open'}>
        <summary><strong>Change your split</strong> <small>pressing pay ${usd(settings.perPiece)} a piece · ${settings.buckets.map((b) => b.pct + '% ' + esc(b.name.toLowerCase())).join(' · ')}</small></summary>
        <form class="mn-set" data-mn-form="settings">
          <label class="ao-field"><span class="form-label">Your pressing pay, per piece ($)</span><input class="field" name="perPiece" type="number" inputmode="decimal" step="0.05" min="0" max="100" required value="${settings.perPiece}"></label>
          ${settings.buckets.map((b) => `<div class="mn-bucket"><label class="ao-field"><span class="form-label">Name</span><input class="field" name="name_${b.id}" maxlength="60" required value="${esc(b.name)}"></label><label class="ao-field"><span class="form-label">% of profit</span><input class="field" name="pct_${b.id}" type="number" inputmode="decimal" step="1" min="0" max="100" required value="${b.pct}"></label></div>`).join('')}
          <p class="owner-mini mn-pct" aria-live="polite">The three must add up to 100%. Now: <strong>${pct}%</strong></p>
          <button type="submit" class="btn primary">Save my split</button>
        </form>
      </details>`;
    window.PersenWorkflow?.paintStock?.(root.querySelector('[data-wf-stock]'));
  }

  function expenseForm(e) {
    const box = root.querySelector('.mn-form-box'); if (!box) return;
    editing = e ? e.id : null;
    box.innerHTML = `<form class="mn-card mn-expform ao-form" data-mn-form="expense">
      <h4>${e ? 'Edit expense' : 'Add an expense'}</h4>
      <label class="ao-field"><span class="form-label">Amount ($) *</span><input class="field" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="100000" required value="${e ? esc(e.amount) : ''}"></label>
      <label class="ao-field"><span class="form-label">What was it for? *</span><select class="field" name="category" required>${CATEGORIES.map(([k, t]) => `<option value="${k}"${(e ? e.category : 'blanks') === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label class="ao-field"><span class="form-label">Date *</span><input class="field" name="spent_on" type="date" required value="${esc(e ? e.spent_on : ymd(new Date()))}"></label>
      <label class="ao-field"><span class="form-label">Where (store or company)</span><input class="field" name="vendor" maxlength="120" value="${esc(e?.vendor || '')}" placeholder="S&S Activewear"></label>
      <label class="ao-field"><span class="form-label">Paid with</span><select class="field" name="paid_with"><option value="">Not sure</option>${(window.PersenReceipts?.PAID_WITH || []).map(([k, t]) => `<option value="${k}"${e?.paid_with === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label class="ao-field"><span class="form-label">Sales tax ($)</span><input class="field" name="tax" type="number" inputmode="decimal" step="0.01" min="0" max="100000" placeholder="0.00" value="${e && e.tax > 0 ? esc(e.tax) : ''}"></label>
      <label class="ao-field"><span class="form-label">Note</span><input class="field" name="note" maxlength="500" value="${esc(e?.note || '')}" placeholder="12 black hoodies for the Smith order"></label>
      <div class="ao-actions"><button type="submit" class="btn primary">${e ? 'Save' : 'Add expense'}</button><button type="button" class="btn ghost" data-mn="cancel">Cancel</button></div>
    </form>`;
    box.querySelector('input[name="amount"]').focus();
  }
  const say = (t) => { const s = root.querySelector('.mn-status'); if (s) s.textContent = t; };
  // After Snap receipt saves: show it, then (blanks / transfers) ask which orders it was for, as typed expenses do.
  function afterSnap(saved) {
    if (expenses.some((x) => x.id === saved.id)) return;
    expenses = [saved, ...expenses].sort((a, b) => String(b.spent_on).localeCompare(String(a.spent_on)));
    draw(); say('Expense saved from the receipt.');
    if (['blanks', 'transfers'].includes(saved.category) && window.PersenWorkflow) void window.PersenWorkflow.reload().then(() => window.PersenWorkflow.linkExpense(saved.id));
  }

  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-mn]'); if (!b || !root.contains(b)) return;
    const act = b.dataset.mn, id = b.dataset.id;
    if (act === 'refresh') return load();
    if (act === 'period') { period = id; return draw(); }
    if (act === 'add') return expenseForm(null);
    if (act === 'snap') return window.PersenReceipts?.open({ db: PA.db, mode: 'owner', expenses: () => expenses, onSaved: afterSnap });
    if (act === 'receipt') { const e = expenses.find((x) => x.id === id); if (e?.receipt_path) window.PersenReceipts?.view(PA.db, e.receipt_path); return; }
    if (act === 'ok') {
      const e = expenses.find((x) => x.id === id); if (!e || busy) return;
      busy = true; b.disabled = true;
      const { data, error } = await PA.db.from('cc_expenses').update({ checked: true, updated_at: new Date().toISOString() }).eq('id', id).select('*');
      busy = false;
      if (error || !data?.length) { b.disabled = false; return say('Could not mark it checked: ' + (error?.message || 'no change was made')); }
      expenses = expenses.map((x) => (x.id === id ? { ...x, ...data[0] } : x)); draw(); return say('Marked as checked.');
    }
    if (act === 'cancel') { editing = null; root.querySelector('.mn-form-box').innerHTML = ''; return; }
    if (act === 'edit') return expenseForm(expenses.find((x) => x.id === id));
    if (act === 'delete') {
      const e = expenses.find((x) => x.id === id); if (!e || busy) return;
      if (!confirm('Delete the ' + usd(num(e.amount)) + ' expense from ' + e.spent_on + '?')) return;
      busy = true; b.disabled = true;
      const { error } = await PA.db.from('cc_expenses').delete().eq('id', id);
      busy = false;
      if (error) { b.disabled = false; return say('Could not delete: ' + error.message); }
      expenses = expenses.filter((x) => x.id !== id); draw(); say('Expense deleted.');
    }
  });
  root.addEventListener('input', (ev) => {
    const f = ev.target.closest('[data-mn-form="settings"]'); if (!f) return;
    settingsSaved = false;
    const t = settings.buckets.reduce((n, b) => n + num(f.elements['pct_' + b.id].value), 0);
    const p = f.querySelector('.mn-pct strong'); if (p) p.textContent = r2(t) + '%';
  });
  root.addEventListener('submit', async (ev) => {
    const f = ev.target.closest('[data-mn-form]'); if (!f) return;
    ev.preventDefault(); if (busy || !f.reportValidity()) return;
    const btn = f.querySelector('[type="submit"]');
    if (f.dataset.mnForm === 'expense') {
      const row = { amount: r2(f.elements.amount.value), category: f.elements.category.value, spent_on: f.elements.spent_on.value,
        vendor: f.elements.vendor.value.trim() || null, note: f.elements.note.value.trim() || null,
        tax: f.elements.tax && f.elements.tax.value !== '' && r2(f.elements.tax.value) > 0 ? r2(f.elements.tax.value) : null,
        paid_with: f.elements.paid_with && f.elements.paid_with.value ? f.elements.paid_with.value : null };
      if (!(row.amount > 0) || !CAT_LABEL[row.category] || !/^\d{4}-\d{2}-\d{2}$/.test(row.spent_on)) return say('Check the amount, type and date.');
      if (row.tax != null && row.tax > row.amount) return say('The tax can\'t be more than the amount.');
      busy = true; btn.disabled = true;
      const R = window.PersenReceipts;
      const q = R ? R.saveRow(PA.db, editing ? { ...row, updated_at: new Date().toISOString() } : row, editing || undefined)
        : editing ? PA.db.from('cc_expenses').update({ ...row, updated_at: new Date().toISOString() }).eq('id', editing).select('*') : PA.db.from('cc_expenses').insert(row).select('*');
      const { data, error } = await q;
      busy = false; btn.disabled = false;
      if (error || !data?.length) return say('Could not save the expense: ' + (error?.message || 'no change was made'));
      const saved = { ...(editing ? expenses.find((x) => x.id === editing) : {}), ...row, ...data[0], id: editing || data[0].id };
      expenses = editing ? expenses.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...expenses];
      expenses.sort((a, b) => String(b.spent_on).localeCompare(String(a.spent_on)));
      const wasNew = !editing; editing = null; draw(); say('Expense saved.');
      // New blanks / transfers: ask right away which orders they were for (profit per order).
      if (wasNew && ['blanks', 'transfers'].includes(saved.category) && window.PersenWorkflow) void window.PersenWorkflow.reload().then(() => window.PersenWorkflow.linkExpense(saved.id));
      return;
    }
    const next = normalize({ perPiece: f.elements.perPiece.value, buckets: settings.buckets.map((b) => ({ id: b.id, name: f.elements['name_' + b.id].value.trim(), pct: f.elements['pct_' + b.id].value })) });
    if (pctTotal(next) !== 100) return say('Your split must add up to 100%. Right now it is ' + pctTotal(next) + '%.');
    busy = true; btn.disabled = true;
    const { error } = await PA.db.from('cc_pricing').upsert({ key: 'finance', value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    busy = false; btn.disabled = false;
    if (error) return say('Could not save your split: ' + error.message);
    settings = next; settingsSaved = true; draw(); say('Your split is saved.');
  });
  onExternalSave = (row) => { if (root.isConnected && row?.id && !expenses.some((x) => x.id === row.id)) { expenses = [row, ...expenses].sort((a, b) => String(b.spent_on).localeCompare(String(a.spent_on))); draw(); say('Expense saved from the receipt.'); } };
  draw(); load();
}
window.PersenMoney = { DEFAULTS, normalize, split, incomeEntries, summarize, tipTotals, range, mount };
})();
