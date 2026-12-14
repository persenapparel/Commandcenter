'use strict';
/* Command Center work pages (Dec 14, 2026):
   - Production line: approved (fully signed) invoices/estimates plus website and manual orders, by stage.
   - Waiting for approval: documents not signed yet, open quote requests.
   - All transactions: every payment, expense, order and document in one list, with Edit and Delete.
     Delete moves it to the Recycle bin (cc_trash); Restore puts it back (cc_restore). Both need the owner PIN,
     which the database checks; the PIN is never stored in the browser.
   - Expense breakdown: list what is on a receipt (how many, cost each), say which orders used how many;
     tax/shipping/fees are shared by value, leftovers stay as stock, and every cent adds up to the receipt.
   Data: window.PersenCC.data() plus cc_expenses, cc_expense_links and cc_recycle_bin read here.
   All text is escaped before it reaches the page. */
window.PersenWorkflow = (() => {
  const CC = () => window.PersenCC;
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[k]));
  const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  const usd = (n) => (n < 0 ? '−$' : '$') + Math.abs(num(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = (d) => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const STAGES = [['approved', '✅ Approved'], ['printing', '🖨️ Printing'], ['ready', '📦 Ready'], ['done', '🎉 Done']];
  const STAGE_LABEL = Object.fromEntries(STAGES);
  const METHODS = ['Cash', 'Check', 'Bank transfer', 'Card (external)', 'Other'];
  const ITEM_TYPES = [['blanks', 'Blanks'], ['transfers', 'Transfers / DTF'], ['supplies', 'Supplies'], ['shipping', 'Shipping'], ['other', 'Other']];
  const CLOSED_QUOTE = ['Closed', 'Won', 'Lost', 'Converted', 'Declined', 'Cancelled', 'Completed', 'Archived'];
  let extra = { expenses: [], links: [], items: [], itemsReady: false, bin: [], ready: false, problem: '' };
  let filter = 'all', search = '', busy = false;

  const data = () => CC()?.data?.() || {};
  const agreementFor = (inv) => (data().agreements || []).find((a) => a.invoice_id === inv.id && a.status !== 'Voided') || null;
  const signed = (inv) => agreementFor(inv)?.status === 'Fully Signed';
  const paidOnInvoice = (inv) => r2((data().payments || []).filter((p) => p.invoice_id === inv.id).reduce((n, p) => n + num(p.amount), 0));
  const paidOnOrder = (o) => r2((data().orderPayments || []).filter((p) => p.order_id === o.id).reduce((n, p) => n + num(p.amount), 0));
  const items = (inv) => (Array.isArray(inv.line_items) ? inv.line_items : []).map((l) => [l.description || l.name || l.item, l.size, num(l.quantity || l.qty) ? '×' + num(l.quantity || l.qty) : ''].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  const manualPrice = (o) => { const m = /(?:^|\n)Price:\s*\$?([0-9.,]+)/i.exec(o.internal_notes || ''); const v = m ? Number(m[1].replace(/,/g, '')) : NaN; return Number.isFinite(v) ? v : null; };

  async function loadExtra() {
    const db = window.PA?.db; if (!db) { extra.problem = 'Not connected.'; return; }
    const [ex, ln, it, bin] = await Promise.allSettled([
      db.from('cc_expenses').select('*').order('spent_on', { ascending: false }).limit(2000),
      db.from('cc_expense_links').select('*').limit(5000),
      db.from('cc_expense_items').select('*').limit(10000),
      db.from('cc_recycle_bin').select('id,kind,record_id,label,amount,deleted_at,restored_at').is('restored_at', null).order('deleted_at', { ascending: false }).limit(300)
    ]);
    const ok = (r) => r.status === 'fulfilled' && !r.value.error ? r.value.data || [] : null;
    extra = { expenses: ok(ex) || [], links: ok(ln) || [], items: ok(it) || [], itemsReady: !!ok(it), bin: ok(bin) || [], ready: true,
      problem: [ok(ex) ? '' : 'expenses', ok(ln) ? '' : 'expense links', ok(bin) ? '' : 'Recycle bin'].filter(Boolean).join(', ') };
  }

  // ---------- production items ----------
  function orderStage(status) {
    if (status === 'In production') return 'printing';
    if (status === 'Ready for pickup') return 'ready';
    if (status === 'Shipped' || status === 'Completed') return 'done';
    return 'approved';
  }
  function production() {
    const d = data(), out = [];
    for (const inv of d.invoices || []) {
      if (inv.status === 'Void' || !signed(inv)) continue;
      const st = inv.production_stage === 'picked_up' || inv.production_stage === 'shipped' ? 'done' : (inv.production_stage || 'approved');
      out.push({ kind: 'invoice', ref: inv.id, title: (inv.document_type || 'Invoice') + ' ' + (inv.invoice_number || ''), name: inv.customer_name || inv.customer_organization || '',
        what: items(inv), total: num(inv.total), paid: inv.document_type === 'Estimate' ? null : paidOnInvoice(inv), stage: st, doneHow: inv.production_stage,
        when: inv.updated_at || inv.created_at, raw: inv, open: inv.document_type === 'Estimate' ? 'estimates' : 'invoices' });
    }
    for (const o of d.orders || []) {
      if (o.status === 'Cancelled') continue;
      out.push({ kind: 'website', ref: o.id, title: 'Website order', name: o.customer_name || '', what: [o.limited_item_title || o.title, o.item_size && 'Size ' + o.item_size, o.item_quantity && '×' + o.item_quantity].filter(Boolean).join(' '),
        total: num(o.item_subtotal) || null, paid: num(o.item_subtotal) ? paidOnOrder(o) : null, stage: orderStage(o.status), when: o.updated_at || o.created_at, raw: o, open: 'orders' });
    }
    for (const o of d.manualOrders || []) {
      if (o.status === 'Cancelled') continue;
      out.push({ kind: 'manual', ref: o.id, title: 'Order', name: o.customer_name || '', what: o.title + (o.quantity > 1 ? ' ×' + o.quantity : ''),
        total: manualPrice(o), paid: null, stage: orderStage(o.status), when: o.updated_at || o.created_at, raw: o, open: 'all-orders' });
    }
    return out;
  }
  const costsFor = (kind, ref) => extra.links.filter((l) => l.order_kind === kind && l.order_ref === ref);
  function costLine(p) {
    const c = costsFor(p.kind, p.ref); if (!c.length) return '';
    const by = {}; for (const l of c) by[l.item_type] = r2((by[l.item_type] || 0) + num(l.cost));
    const cost = r2(c.reduce((n, l) => n + num(l.cost), 0));
    const parts = Object.entries(by).map(([k, v]) => (ITEM_TYPES.find((t) => t[0] === k)?.[1] || k) + ' ' + usd(v));
    const profit = p.total != null ? r2(p.total - cost) : null;
    return `<div class="wf-costs">${esc(parts.join(' · '))}${profit != null ? ` · <strong class="${profit >= 0 ? 'wf-good' : 'wf-bad'}">Profit ${usd(profit)}${p.total > 0 ? ' (' + Math.round(profit / p.total * 100) + '%)' : ''}</strong>` : ''}</div>`;
  }
  function card(p) {
    const i = STAGES.findIndex((s) => s[0] === p.stage);
    const bal = p.paid != null && p.total != null ? r2(p.total - p.paid) : null;
    const back = i > 0 ? `<button type="button" class="btn ghost sm" data-wf="move" data-kind="${p.kind}" data-ref="${esc(p.ref)}" data-to="${STAGES[i - 1][0]}" aria-label="Move back to ${esc(STAGES[i - 1][1])}">←</button>` : '';
    let fwd = '';
    if (p.stage === 'ready' && p.kind === 'invoice') fwd = `<button type="button" class="btn primary sm" data-wf="move" data-kind="invoice" data-ref="${esc(p.ref)}" data-to="picked_up">🎉 Picked up</button><button type="button" class="btn primary sm" data-wf="move" data-kind="invoice" data-ref="${esc(p.ref)}" data-to="shipped">🚚 Shipped</button>`;
    else if (i < STAGES.length - 1) fwd = `<button type="button" class="btn primary sm" data-wf="move" data-kind="${p.kind}" data-ref="${esc(p.ref)}" data-to="${STAGES[i + 1][0]}">${esc(STAGES[i + 1][1])} →</button>`;
    return `<article class="wf-card">
      <div class="wf-card-top"><strong>${esc(p.title)}</strong><span>${esc(day(p.when))}</span></div>
      <div class="wf-name">${esc(p.name || 'No name')}</div>
      ${p.what ? `<div class="wf-what">${esc(p.what)}</div>` : ''}
      <div class="wf-money">${p.total != null ? 'Total ' + usd(p.total) : 'No price saved'}${bal != null ? (bal > 0 ? ` · <span class="wf-bad">Owes ${usd(bal)}</span>` : ' · Paid ✓') : ''}${p.stage === 'done' && p.doneHow ? ' · ' + (p.doneHow === 'shipped' ? 'Shipped' : 'Picked up') : ''}</div>
      ${costLine(p)}
      <div class="wf-actions">${back}${fwd}<button type="button" class="btn ghost sm" data-wf="go" data-to="${p.open}">Open</button></div>
    </article>`;
  }
  function productionView() {
    const all = production(), recent = Date.now() - 30 * 864e5;
    const cols = STAGES.map(([k, label]) => {
      let list = all.filter((p) => p.stage === k);
      if (k === 'done') list = list.filter((p) => Date.parse(p.when) >= recent);
      list.sort((a, b) => String(a.when).localeCompare(String(b.when)));
      return `<section class="wf-col" aria-label="${esc(label)}"><h2>${esc(label)} <span class="wf-count">${list.length}</span></h2>${list.length ? list.map(card).join('') : '<p class="owner-mini">Nothing here.</p>'}${k === 'done' ? '<p class="owner-mini">Last 30 days.</p>' : ''}</section>`;
    }).join('');
    return `<p class="owner-mini">Approved means the customer signed. Invoices and estimates land here once both of you have signed; website and hand-entered orders are here too. Christmas and register orders stay on <button type="button" class="linklike" data-wf="go" data-to="all-orders">All orders</button>.</p><div class="wf-board">${cols}</div>`;
  }

  // ---------- waiting for approval ----------
  function approvalsView() {
    const d = data(), docs = (d.invoices || []).filter((inv) => inv.status !== 'Void' && !signed(inv));
    const needsYou = docs.filter((inv) => { const a = agreementFor(inv); return !a || !['Awaiting Customer Signature'].includes(a.status); });
    const needsCustomer = docs.filter((inv) => agreementFor(inv)?.status === 'Awaiting Customer Signature');
    const quotes = (d.quotes || []).filter((q) => !CLOSED_QUOTE.includes(q.status));
    const docRow = (inv) => `<div class="wf-row"><div><strong>${esc((inv.document_type || 'Invoice') + ' ' + (inv.invoice_number || ''))}</strong> · ${esc(inv.customer_name || '')}<div class="owner-mini">${esc(items(inv) || '')}</div></div><div class="wf-row-right"><span>${usd(inv.total)}</span><button type="button" class="btn primary sm" data-wf="go" data-to="${inv.document_type === 'Estimate' ? 'estimates' : 'invoices'}">Open</button><button type="button" class="btn ghost sm" data-wf="trash" data-kind="document" data-ref="${esc(inv.id)}" data-label="${esc((inv.document_type || 'Invoice') + ' ' + (inv.invoice_number || ''))}">🗑</button></div></div>`;
    const quoteRow = (q) => `<div class="wf-row"><div><strong>${esc(q.name || 'Quote request')}</strong> · ${esc(q.category || '')} · ${esc(q.quantity || '')} pcs<div class="owner-mini">${esc(day(q.created_at))} · ${esc(q.status || '')}</div></div><div class="wf-row-right"><button type="button" class="btn primary sm" data-wf="go" data-to="quotes">Open</button><button type="button" class="btn ghost sm" data-wf="trash" data-kind="quote_request" data-ref="${esc(q.id)}" data-label="${esc('Quote request from ' + (q.name || ''))}">🗑</button></div></div>`;
    const block = (title, hint, rows) => `<section class="wf-block"><h2>${esc(title)} <span class="wf-count">${rows.length}</span></h2><p class="owner-mini">${esc(hint)}</p>${rows.length ? rows.join('') : '<p class="owner-mini">Nothing waiting.</p>'}</section>`;
    return block('Needs your approval', 'Drafts: check them, then Approve & send with your PIN.', needsYou.map(docRow)) +
      block('Waiting for the customer to sign', 'Sent. They move to the Production line as soon as the customer signs.', needsCustomer.map(docRow)) +
      block('Quote requests', 'From the website. Turn them into an estimate on the Quotes page.', quotes.map(quoteRow));
  }

  // ---------- all transactions ----------
  function transactions() {
    const d = data(), out = [];
    const invById = Object.fromEntries((d.invoices || []).map((i) => [i.id, i]));
    const ordById = Object.fromEntries((d.orders || []).map((o) => [o.id, o]));
    for (const p of d.payments || []) { const inv = invById[p.invoice_id] || {};
      out.push({ type: 'payment', kind: 'invoice_payment', ref: p.id, date: p.received_on || p.created_at, label: 'Payment · ' + (inv.invoice_number || 'invoice') + ' · ' + (inv.customer_name || ''), sub: p.method + (p.notes ? ' · ' + p.notes : ''), amount: num(p.amount), raw: p }); }
    for (const p of d.orderPayments || []) { const o = ordById[p.order_id] || {};
      out.push({ type: 'payment', kind: 'order_payment', ref: p.id, date: p.received_on || p.created_at, label: 'Payment · website order · ' + (o.customer_name || ''), sub: p.method + (p.notes ? ' · ' + p.notes : ''), amount: num(p.amount), raw: p }); }
    for (const e of extra.expenses) { const n = extra.links.filter((l) => l.expense_id === e.id).length;
      out.push({ type: 'expense', kind: 'expense', ref: e.id, date: e.spent_on, label: 'Expense · ' + e.category + (e.vendor ? ' · ' + e.vendor : ''), sub: (e.note || '') + (n ? (e.note ? ' · ' : '') + 'Used for ' + n + ' order' + (n > 1 ? 's' : '') : ''), amount: -num(e.amount), raw: e }); }
    for (const i of d.invoices || []) out.push({ type: 'document', kind: 'document', ref: i.id, date: i.created_at, label: (i.document_type || 'Invoice') + ' ' + (i.invoice_number || '') + ' · ' + (i.customer_name || ''), sub: i.status + (signed(i) ? ' · signed' : ''), amount: null, total: num(i.total), raw: i });
    for (const o of d.orders || []) out.push({ type: 'order', kind: 'website_order', ref: o.id, date: o.created_at, label: 'Website order · ' + (o.customer_name || ''), sub: (o.title || '') + ' · ' + o.status, amount: null, total: num(o.item_subtotal) || null, raw: o });
    for (const o of d.manualOrders || []) out.push({ type: 'order', kind: 'manual_order', ref: o.id, date: o.created_at, label: 'Order · ' + (o.customer_name || ''), sub: o.title + ' · ' + o.status, amount: null, total: manualPrice(o), raw: o });
    for (const q of d.quotes || []) out.push({ type: 'quote', kind: 'quote_request', ref: q.id, date: q.created_at, label: 'Quote request · ' + (q.name || ''), sub: (q.category || '') + ' · ' + (q.status || ''), amount: null, raw: q });
    return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }
  const FILTERS = [['all', 'Everything'], ['payment', 'Payments in'], ['expense', 'Expenses'], ['document', 'Invoices & estimates'], ['order', 'Orders'], ['quote', 'Quote requests'], ['bin', '🗑 Recycle bin']];
  function txRow(t) {
    const edit = t.kind === 'invoice_payment' || t.kind === 'order_payment' ? `<button type="button" class="btn ghost sm" data-wf="edit-pay" data-kind="${t.kind}" data-ref="${esc(t.ref)}">✏️ Edit</button>`
      : t.kind === 'expense' ? `<button type="button" class="btn ghost sm" data-wf="link" data-ref="${esc(t.ref)}">🔗 Orders</button><button type="button" class="btn ghost sm" data-wf="go" data-to="money">✏️ Edit</button>`
      : t.kind === 'document' ? `<button type="button" class="btn ghost sm" data-wf="go" data-to="${t.raw.document_type === 'Estimate' ? 'estimates' : 'invoices'}">✏️ Edit</button>`
      : t.kind === 'manual_order' ? `<button type="button" class="btn ghost sm" data-wf="go" data-to="all-orders">✏️ Edit</button>`
      : t.kind === 'website_order' ? `<button type="button" class="btn ghost sm" data-wf="go" data-to="orders">Open</button>` : `<button type="button" class="btn ghost sm" data-wf="go" data-to="quotes">Open</button>`;
    const del = t.kind === 'expense' ? `<button type="button" class="btn ghost sm" data-wf="go" data-to="money" title="Delete expenses on the Money page">🗑</button>` : `<button type="button" class="btn ghost sm" data-wf="trash" data-kind="${t.kind}" data-ref="${esc(t.ref)}" data-label="${esc(t.label)}">🗑 Delete</button>`;
    const money = t.amount != null ? `<strong class="${t.amount < 0 ? 'wf-bad' : 'wf-good'}">${t.amount < 0 ? '−' : '+'}${usd(Math.abs(t.amount))}</strong>` : t.total != null ? `<span>${usd(t.total)}</span>` : '';
    return `<div class="wf-row"><div><strong>${esc(t.label)}</strong><div class="owner-mini">${esc(day(t.date))}${t.sub ? ' · ' + esc(t.sub) : ''}</div></div><div class="wf-row-right">${money}${edit}${del}</div></div>`;
  }
  function binView() {
    if (!extra.bin.length) return '<p class="owner-mini">The Recycle bin is empty. Anything you delete lands here and can be put back.</p>';
    return extra.bin.map((b) => `<div class="wf-row"><div><strong>${esc(b.label || b.kind)}</strong><div class="owner-mini">Deleted ${esc(day(b.deleted_at))}</div></div><div class="wf-row-right">${b.amount != null ? `<span>${usd(b.amount)}</span>` : ''}<button type="button" class="btn primary sm" data-wf="restore" data-ref="${esc(b.id)}" data-label="${esc(b.label)}">↩ Restore</button></div></div>`).join('');
  }
  function transactionsView() {
    const chips = FILTERS.map(([k, t]) => `<button type="button" class="wf-chip${filter === k ? ' active' : ''}" data-wf="filter" data-to="${k}" aria-pressed="${filter === k}">${esc(t)}</button>`).join('');
    let body;
    if (filter === 'bin') body = binView();
    else {
      const s = search.trim().toLowerCase();
      const rows = transactions().filter((t) => (filter === 'all' || t.type === filter) && (!s || (t.label + ' ' + t.sub).toLowerCase().includes(s)));
      const inSum = rows.filter((t) => t.amount > 0).reduce((n, t) => n + t.amount, 0), outSum = rows.filter((t) => t.amount < 0).reduce((n, t) => n - t.amount, 0);
      body = `<p class="owner-mini">${rows.length} shown${inSum || outSum ? ' · In ' + usd(inSum) + ' · Out ' + usd(outSum) : ''}. Register sales and Christmas orders are on <button type="button" class="linklike" data-wf="go" data-to="all-orders">All orders</button>.</p>` + (rows.slice(0, 400).map(txRow).join('') || '<p class="owner-mini">Nothing matches.</p>');
    }
    return `<div class="wf-chips" role="group" aria-label="Show">${chips}</div>${filter === 'bin' ? '' : `<label class="wf-search"><span class="sr-only">Search transactions</span><input class="field" type="search" data-wf-search placeholder="Search name, invoice #, note…" value="${esc(search)}"></label>`}<div class="wf-list">${body}</div>`;
  }

  // ---------- dashboard summary (top of the Dashboard page) ----------
  // ---------- Home: what needs you today (counts every order: register, Christmas, website, invoices, ones you added) ----------
  let home = null;
  function dashboardSummary() {
    const d = data();
    const waiting = (d.invoices || []).filter((inv) => inv.status !== 'Void' && !signed(inv)).length + (d.quotes || []).filter((q) => !CLOSED_QUOTE.includes(q.status)).length;
    const now = new Date(), month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const inMonth = (dt) => { const t = Date.parse(dt); return Number.isFinite(t) && t >= month; };
    const spent = r2(extra.expenses.filter((e) => inMonth(e.spent_on)).reduce((n, e) => n + num(e.amount), 0));
    const got = r2([...(d.payments || []), ...(d.orderPayments || [])].filter((x) => inMonth(x.received_on)).reduce((n, x) => n + num(x.amount), 0));
    const c = home?.counts, n = (v) => (c ? String(v) : '…');
    const todo = (icon, count, text, filter, tone, sub) => `<button type="button" class="wf-todo${tone && c && count ? ' ' + tone : ''}" data-wf="orders" data-to="${filter}"><span class="wf-todo-icon" aria-hidden="true">${icon}</span><span class="wf-todo-text"><strong>${esc(n(count))}</strong> ${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><span aria-hidden="true">›</span></button>`;
    const tile = (label, value, to) => `<button type="button" class="wf-tile" data-wf="go" data-to="${to}"><span>${esc(label)}</span><strong>${esc(value)}</strong></button>`;
    return `<div class="wf-home">
      <div class="wf-quick" aria-label="Quick actions">
        <button type="button" class="btn primary sm" data-wf="new-order">+ Create order</button>
        <button type="button" class="btn ghost sm" data-wf="go" data-to="invoices">+ Invoice</button>
        <button type="button" class="btn ghost sm" data-wf="go" data-to="estimates">+ Estimate</button>
        <button type="button" class="btn ghost sm" data-wf="go" data-to="money">+ Expense</button>
        <button type="button" class="btn ghost sm" data-wf="go" data-to="contacts">+ Customer</button>
      </div>
      <section class="wf-todos" aria-label="To do today"><h2>To do</h2>
        ${c?.rush ? todo('🔥', c.rush, 'rush orders', 'rush', 'bad', 'Do these first') : ''}
        ${c?.late ? todo('⚠', c.late, 'late or at risk', 'late', 'bad', 'Past the estimate or the needed-by date') : ''}
        ${todo('🧵', c?.make, 'orders to make', 'make', 'warn', 'Not started yet')}
        ${todo('🖨', c?.making, 'being made', 'making', '', 'Printing or pressing now')}
        ${todo('📦', c?.ship, 'packed, need shipping', 'ship', 'warn', 'Add tracking when shipped')}
        ${todo('🛍', c?.pickup, 'waiting for pickup', 'pickup', '', 'Text the customer it is ready')}
        ${todo('💵', c?.unpaid, 'unpaid orders', 'unpaid', 'bad', c ? usd(c.owed) + ' owed to you' : '')}
        <button type="button" class="wf-todo${waiting ? ' warn' : ''}" data-wf="go" data-to="approvals"><span class="wf-todo-icon" aria-hidden="true">✍️</span><span class="wf-todo-text"><strong>${waiting}</strong> waiting for approval<small>Invoices, estimates and quote requests</small></span><span aria-hidden="true">›</span></button>
        ${home?.problems?.length ? `<p class="owner-mini">⚠ Some orders could not load (${esc(home.problems.join(' · '))}), so these counts may be low.</p>` : ''}
      </section>
      <div class="wf-tiles" aria-label="Money">
        ${tile('Sales today', c ? usd(home.sales.today.amount) : '…', 'all-orders')}
        ${tile('Sales this month', c ? usd(home.sales.month.amount) : '…', 'all-orders')}
        ${tile('Invoice payments this month', usd(got), 'transactions')}
        ${tile('Spent this month', extra.ready ? usd(spent) : '…', 'money')}
      </div>
    </div>`;
  }
  async function loadHome() {
    const A = window.PersenAllOrders; if (!A?.loadAll) return;
    try { const r = await A.loadAll(false); home = { counts: A.workCounts(r.orders), sales: A.salesTotals(r.orders), problems: r.problems }; } catch (_) { /* counts stay "…" */ }
  }

  // ---------- dialogs ----------
  function dialog(html, onSubmit) {
    let dlg = document.getElementById('wf-dialog');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'wf-dialog'; dlg.className = 'wf-dialog'; document.body.append(dlg); }
    dlg.innerHTML = `<form method="dialog" class="wf-form" novalidate>${html}<p class="wf-error" role="alert"></p></form>`;
    const form = dlg.querySelector('form'), err = dlg.querySelector('.wf-error');
    form.addEventListener('click', (e) => { if (e.target.closest('[data-wf-cancel]')) { e.preventDefault(); dlg.close(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (busy) return; busy = true; err.textContent = '';
      const btn = form.querySelector('[type=submit]'); if (btn) btn.disabled = true;
      try { const m = await onSubmit(form); if (m === true) dlg.close(); else if (m) err.textContent = m; }
      catch (x) { err.textContent = x?.message || 'Something went wrong. Nothing was changed.'; }
      finally { busy = false; if (btn) btn.disabled = false; }
    });
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    form.querySelector('input:not([type=hidden]),select')?.focus();
    return dlg;
  }
  const pinField = '<label class="ao-field"><span class="form-label">Your approval PIN</span><input class="field" name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" required></label>';
  const pinOf = (f) => { const v = f.elements.pin.value.trim(); return /^[0-9]{4,8}$/.test(v) ? v : null; };
  const buttons = (label) => `<div class="wf-actions"><button type="submit" class="btn primary">${esc(label)}</button><button type="button" class="btn ghost" data-wf-cancel>Cancel</button></div>`;
  async function rpc(name, args) { const { data: out, error } = await window.PA.db.rpc(name, args); if (error) throw Error(error.message || 'Not saved.'); return out; }
  async function after(text) { CC().toast(text); await loadExtra(); await CC().refresh(); }

  function trashDialog(kind, ref, label) {
    const extraNote = kind === 'document' ? 'Its payments, receipts and signatures go with it.' : kind === 'website_order' ? 'Its payments and receipts go with it.' : kind === 'invoice_payment' || kind === 'order_payment' ? 'Its receipt goes with it, and the balance owed goes back up.' : '';
    dialog(`<h2>Delete this?</h2><p><strong>${esc(label)}</strong></p><p class="owner-mini">It moves to the Recycle bin (All transactions → Recycle bin), where you can put it back. ${esc(extraNote)}</p>${pinField}${buttons('🗑 Delete')}`, async (f) => {
      const pin = pinOf(f); if (!pin) return 'Enter your PIN (4 to 8 numbers).';
      const r = await rpc('cc_trash', { p_kind: kind, p_id: ref, p_pin: pin });
      if (!r?.ok) return r?.error || 'Not deleted.';
      await after('Moved to the Recycle bin.'); return true;
    });
  }
  function restoreDialog(id, label) {
    dialog(`<h2>Put this back?</h2><p><strong>${esc(label)}</strong></p>${pinField}${buttons('↩ Restore')}`, async (f) => {
      const pin = pinOf(f); if (!pin) return 'Enter your PIN (4 to 8 numbers).';
      const r = await rpc('cc_restore', { p_bin: Number(id), p_pin: pin });
      if (!r?.ok) return r?.error || 'Not restored.';
      await after('Restored.'); return true;
    });
  }
  function editPaymentDialog(kind, ref) {
    const list = kind === 'invoice_payment' ? data().payments : data().orderPayments;
    const p = (list || []).find((x) => x.id === ref); if (!p) return CC().toast('That payment is no longer here. Refresh.');
    dialog(`<h2>Edit payment</h2>
      <label class="ao-field"><span class="form-label">Amount ($)</span><input class="field" name="amount" type="number" min="0.01" step="0.01" required value="${esc(num(p.amount).toFixed(2))}"></label>
      <label class="ao-field"><span class="form-label">How they paid</span><select class="field" name="method">${METHODS.map((m) => `<option${m === p.method ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
      <label class="ao-field"><span class="form-label">Date paid</span><input class="field" name="date" type="date" required value="${esc(String(p.received_on || '').slice(0, 10))}"></label>
      <label class="ao-field"><span class="form-label">Note</span><input class="field" name="notes" maxlength="500" value="${esc(p.notes || '')}"></label>
      <p class="owner-mini">The customer's receipt is updated to match.</p>${pinField}${buttons('Save payment')}`, async (f) => {
      const amount = r2(f.elements.amount.value), date = f.elements.date.value, pin = pinOf(f);
      if (!(amount > 0)) return 'Enter an amount above $0.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Pick the date it was paid.';
      if (!pin) return 'Enter your PIN (4 to 8 numbers).';
      const r = await rpc('cc_edit_payment', { p_kind: kind, p_id: ref, p_amount: amount, p_method: f.elements.method.value, p_received_on: date, p_notes: f.elements.notes.value.trim(), p_pin: pin });
      if (!r?.ok) return r?.error || 'Not saved.';
      await after('Payment updated.'); return true;
    });
  }

  // Split an expense's cost across orders by quantity; a typed $ on a row is kept as typed.
  function splitCosts(total, rows) {
    const fixed = rows.filter((r) => r.manual), auto = rows.filter((r) => !r.manual);
    const left = r2(total - fixed.reduce((n, r) => n + num(r.cost), 0));
    const qty = auto.reduce((n, r) => n + Math.max(0, num(r.qty)), 0);
    let given = 0;
    auto.forEach((r, i) => {
      if (i === auto.length - 1) r.cost = r2(Math.max(0, left - given));
      else { r.cost = qty > 0 ? r2(left * Math.max(0, num(r.qty)) / qty) : r2(left / auto.length); given = r2(given + r.cost); }
    });
    return rows;
  }
  function linkDialog(expenseId) {
    const e = extra.expenses.find((x) => x.id === expenseId); if (!e) return CC().toast('That expense is no longer here. Refresh.');
    const defType = ['blanks', 'transfers', 'supplies', 'shipping'].includes(e.category) ? e.category : 'other';
    const recent = Date.now() - 90 * 864e5;
    const orders = production().filter((p) => p.stage !== 'done' || Date.parse(p.when) >= recent);
    const existing = extra.links.filter((l) => l.expense_id === e.id);
    const keyOf = (k, r) => k + ':' + r;
    const have = Object.fromEntries(existing.map((l) => [keyOf(l.order_kind, l.order_ref), l]));
    for (const l of existing) if (!orders.some((p) => keyOf(p.kind, p.ref) === keyOf(l.order_kind, l.order_ref))) orders.push({ kind: l.order_kind, ref: l.order_ref, title: l.order_label || 'Order', name: '', what: '', stage: 'done' });
    const rowHtml = (p, i) => { const l = have[keyOf(p.kind, p.ref)];
      return `<div class="wf-link-row" data-i="${i}"><label class="wf-link-pick"><input type="checkbox" data-l="on"${l ? ' checked' : ''}> <span><strong>${esc(p.title)}</strong> · ${esc(p.name || '')}<small>${esc(p.what || '')}</small></span></label>
        <select class="field" data-l="type" aria-label="What it was">${ITEM_TYPES.map(([k, t]) => `<option value="${k}"${(l ? l.item_type : defType) === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
        <input class="field" data-l="qty" type="number" min="0" max="100000" step="1" inputmode="numeric" aria-label="How many" placeholder="How many" value="${l ? esc(l.quantity) : ''}">
        <input class="field" data-l="cost" type="number" min="0" step="0.01" aria-label="Cost for this order ($)" placeholder="$" value="${l ? esc(num(l.cost).toFixed(2)) : ''}"></div>`; };
    const dlg = dialog(`<h2>What was this expense used for?</h2>
      <p><strong>${usd(e.amount)}</strong> · ${esc(e.category)}${e.vendor ? ' · ' + esc(e.vendor) : ''} · ${esc(day(e.spent_on))}</p>
      <p class="owner-mini">Tick the orders, choose blanks or transfers, and enter how many went to each. The cost splits by quantity; type a $ amount to set one yourself.</p>
      <div class="wf-link-head"><span>Order</span><span>What</span><span>How many</span><span>Cost</span></div>
      <div class="wf-link-list">${orders.length ? orders.map(rowHtml).join('') : '<p class="owner-mini">No open orders to link yet.</p>'}</div>
      <p class="wf-link-total" aria-live="polite"></p>${buttons('Save')}`, async (f) => {
      const rows = collect(f).filter((r) => r.on);
      for (const r of rows) if (!(r.qty >= 0) || !(r.cost >= 0)) return 'Check the numbers.';
      const sum = r2(rows.reduce((n, r) => n + r.cost, 0));
      if (sum > num(e.amount) + 0.01) return 'That adds up to ' + usd(sum) + ', more than the ' + usd(e.amount) + ' expense.';
      const fresh = rows.map((r) => ({ expense_id: e.id, order_kind: r.p.kind, order_ref: r.p.ref, order_label: String((r.p.title || '') + (r.p.name ? ' · ' + r.p.name : '')).slice(0, 200), item_type: r.type, quantity: Math.round(r.qty || 0), cost: r2(r.cost) }));
      if (fresh.length) { const { error } = await window.PA.db.from('cc_expense_links').insert(fresh); if (error) throw Error(error.message); }
      if (existing.length) { const { error } = await window.PA.db.from('cc_expense_links').delete().in('id', existing.map((l) => l.id)); if (error) throw Error('Saved, but the old links could not be cleared: ' + error.message); }
      await after(fresh.length ? 'Expense linked to ' + fresh.length + ' order' + (fresh.length > 1 ? 's' : '') + '.' : 'Expense links cleared.'); return true;
    });
    const form = dlg.querySelector('form');
    function collect(f) {
      return [...f.querySelectorAll('.wf-link-row')].map((el) => ({ el, p: orders[Number(el.dataset.i)], on: el.querySelector('[data-l=on]').checked, type: el.querySelector('[data-l=type]').value,
        qty: Math.max(0, Math.round(num(el.querySelector('[data-l=qty]').value))), cost: num(el.querySelector('[data-l=cost]').value), manual: el.querySelector('[data-l=cost]').dataset.manual === '1' }));
    }
    function resplit() {
      const rows = collect(form).filter((r) => r.on); splitCosts(num(e.amount), rows);
      for (const r of rows) if (!r.manual) r.el.querySelector('[data-l=cost]').value = r.cost.toFixed(2);
      const sum = r2(rows.reduce((n, r) => n + num(r.cost), 0)), qty = rows.reduce((n, r) => n + r.qty, 0);
      form.querySelector('.wf-link-total').textContent = rows.length ? `${qty} item${qty === 1 ? '' : 's'} · ${usd(sum)} of ${usd(e.amount)} assigned` : '';
    }
    form.addEventListener('input', (ev) => {
      const t = ev.target; if (t.dataset.l === 'cost') { t.dataset.manual = t.value === '' ? '' : '1'; }
      if (t.dataset.l === 'qty' || t.dataset.l === 'cost') { const box = t.closest('.wf-link-row').querySelector('[data-l=on]'); if (t.value !== '') box.checked = true; }
      resplit();
    });
    form.addEventListener('change', (ev) => { if (ev.target.dataset.l === 'on') resplit(); });
    resplit();
  }

  // ---------- exact expense breakdown ----------
  // What is on the receipt (each item: how many, cost each) and which orders used how many of each.
  // Tax, shipping and card fees = receipt total − items; they are shared by each item's value.
  // Every cent is accounted for: cost to orders + kept as stock = receipt total.
  function breakdown(total, list) {
    const T = r2(total);
    const vals = list.map((it) => r2(Math.max(0, num(it.qty)) * Math.max(0, num(it.unit))));
    const itemsTotal = r2(vals.reduce((a, b) => a + b, 0));
    const fees = r2(T - itemsTotal);
    const feeCents = Math.round(fees * 100);
    let fee = vals.map(() => 0);
    if (itemsTotal > 0 && feeCents > 0) {
      const raw = vals.map((v) => (feeCents * v) / itemsTotal);
      fee = raw.map(Math.floor);
      let left = feeCents - fee.reduce((a, b) => a + b, 0);
      raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { fee[i]++; left--; } });
    }
    const lines = list.map((it, i) => {
      const q = Math.max(0, Math.round(num(it.qty))), withFees = r2(vals[i] + fee[i] / 100);
      let given = 0; const usedQty = (it.uses || []).reduce((n, u) => n + Math.max(0, Math.round(num(u.qty))), 0);
      const uses = (it.uses || []).map((u) => { const c = q > 0 ? r2((withFees * Math.max(0, Math.round(num(u.qty)))) / q) : 0; given = r2(given + c); return { ...u, cost: c }; });
      if (q > 0 && usedQty === q && uses.length && given !== withFees) { const last = uses[uses.length - 1]; last.cost = r2(last.cost + withFees - given); given = withFees; }
      return { lineTotal: vals[i], withFees, unitWithFees: q > 0 ? withFees / q : 0, uses, usedQty, leftoverQty: q - usedQty, leftoverCost: r2(withFees - given), over: usedQty > q };
    });
    const toOrders = r2(lines.reduce((n, l) => n + l.uses.reduce((m, u) => m + u.cost, 0), 0));
    const perOrder = {};
    lines.forEach((l) => l.uses.forEach((u) => { if (u.ref) perOrder[u.ref] = r2((perOrder[u.ref] || 0) + u.cost); }));
    return { total: T, itemsTotal, fees, lines, toOrders, stock: r2(T - toOrders), perOrder, over: fees < 0 };
  }
  const itemsFor = (expenseId) => (extra.items || []).filter((x) => x.expense_id === expenseId).sort((a, b) => num(a.sort) - num(b.sort));
  async function breakdownDialog(expenseId) {
    const e = extra.expenses.find((x) => x.id === expenseId); if (!e) return CC().toast('That expense is no longer here. Refresh.');
    let orders = [];
    try { orders = (await window.PersenAllOrders?.loadAll(false))?.orders || []; } catch (_) { orders = []; }
    const recent = Date.now() - 120 * 864e5;
    const oldItems = itemsFor(e.id), oldLinks = extra.links.filter((l) => l.expense_id === e.id);
    const linkedRefs = new Set(oldLinks.map((l) => l.order_kind + ':' + l.order_ref));
    const choices = orders.filter((o) => o.kind !== 'register' && o.stage !== 'cancelled' && (o.stage !== 'done' || Date.parse(o.created) >= recent || linkedRefs.has(o.kind + ':' + o.id)))
      .map((o) => ({ ref: o.kind + ':' + o.id, label: [o.number, o.name, o.what].filter(Boolean).join(' · ').slice(0, 90) }));
    for (const l of oldLinks) { const r = l.order_kind + ':' + l.order_ref; if (!choices.some((c) => c.ref === r)) choices.push({ ref: r, label: l.order_label || 'Order' }); }
    const defType = ['blanks', 'transfers', 'supplies', 'shipping'].includes(e.category) ? e.category : 'other';
    let state = oldItems.length ? oldItems.map((it) => ({ name: it.name, type: it.item_type, qty: it.quantity, unit: num(it.unit_cost),
      uses: oldLinks.filter((l) => l.item_id === it.id).map((l) => ({ ref: l.order_kind + ':' + l.order_ref, qty: l.quantity })) }))
      : [{ name: '', type: defType, qty: '', unit: '', uses: [] }];
    const typeOpts = (sel) => ITEM_TYPES.map(([k, t]) => `<option value="${k}"${sel === k ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const orderOpts = (sel) => '<option value="">Choose an order…</option>' + choices.map((c) => `<option value="${esc(c.ref)}"${sel === c.ref ? ' selected' : ''}>${esc(c.label)}</option>`).join('');
    const itemHtml = (it, i) => `<div class="wf-item" data-i="${i}">
      <div class="wf-item-row">
        <input class="field" data-x="name" maxlength="200" placeholder="What, e.g. Gildan 5000 black L" aria-label="Item" value="${esc(it.name)}">
        <select class="field" data-x="type" aria-label="Type">${typeOpts(it.type)}</select>
        <input class="field" data-x="qty" type="number" min="1" max="100000" step="1" inputmode="numeric" placeholder="How many" aria-label="How many" value="${esc(it.qty)}">
        <input class="field" data-x="unit" type="number" min="0" step="0.0001" inputmode="decimal" placeholder="$ each" aria-label="Cost each ($)" value="${it.unit === '' ? '' : esc(+num(it.unit).toFixed(4))}">
        <input class="field" data-x="line" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$ total" aria-label="Line total ($)" value="${it.unit === '' || it.qty === '' ? '' : esc(r2(num(it.qty) * num(it.unit)).toFixed(2))}">
        <button type="button" class="btn ghost sm" data-x="del-item" aria-label="Remove this item">🗑</button>
      </div>
      <div class="wf-uses">${(it.uses || []).map((u, j) => `<div class="wf-use" data-j="${j}"><span aria-hidden="true">↳</span>
        <select class="field" data-x="ref" aria-label="Used for order">${orderOpts(u.ref)}</select>
        <input class="field" data-x="uqty" type="number" min="1" step="1" inputmode="numeric" placeholder="How many" aria-label="How many for this order" value="${esc(u.qty)}">
        <strong class="wf-use-cost" aria-live="polite"></strong>
        <button type="button" class="btn ghost sm" data-x="del-use" aria-label="Remove this order">✕</button></div>`).join('')}</div>
      <div class="wf-item-foot"><button type="button" class="btn ghost sm" data-x="add-use">+ Used for an order</button><span class="wf-item-sum owner-mini" aria-live="polite"></span></div>
    </div>`;
    const dlg = dialog(`<h2>Break down this expense</h2>
      <p><strong>${usd(e.amount)}</strong> receipt total · ${esc(e.category)}${e.vendor ? ' · ' + esc(e.vendor) : ''} · ${esc(day(e.spent_on))}</p>
      <p class="owner-mini">List what you bought (type the cost each <em>or</em> the line total). Then say which orders used how many. Tax, shipping and fees are shared out for you, and anything not used stays as stock. The app does all the math.</p>
      <div class="wf-items"></div>
      <button type="button" class="btn ghost sm" data-x="add-item">+ Add another item</button>
      <div class="wf-bd-sum" aria-live="polite"></div>${buttons('Save breakdown')}`, async (f) => {
      const st = gather(f), res = breakdown(e.amount, st);
      if (!st.length) return 'Add at least one item.';
      for (const it of st) {
        if (!(it.qty >= 1)) return 'Enter how many for every item.';
        if (!(it.unit >= 0) || it.unitRaw === '') return 'Enter the cost (each or total) for every item.';
        for (const u of it.uses) { if (!u.ref) return 'Choose the order on every "used for" line, or remove it.'; if (!(u.qty >= 1)) return 'Enter how many each order used.'; }
      }
      if (res.over) return 'The items add up to ' + usd(res.itemsTotal) + ', more than the ' + usd(e.amount) + ' receipt. Check the numbers (or fix the receipt total on the Money page).';
      const overItem = res.lines.findIndex((l) => l.over); if (overItem >= 0) return 'More pieces are given to orders than you bought for "' + (st[overItem].name || 'item ' + (overItem + 1)) + '".';
      const db = window.PA.db;
      const rowsIn = st.map((it, i) => ({ expense_id: e.id, name: (it.name || ITEM_TYPES.find((t) => t[0] === it.type)?.[1] || 'Item').slice(0, 200), item_type: it.type, quantity: it.qty, unit_cost: Math.round(it.unit * 10000) / 10000, sort: i }));
      const { data: made, error: e1 } = await db.from('cc_expense_items').insert(rowsIn).select('id');
      if (e1) throw Error(e1.message); if (!Array.isArray(made) || made.length !== rowsIn.length) throw Error('The items were not confirmed. Refresh and check.');
      const label = (ref) => (choices.find((c) => c.ref === ref)?.label || 'Order').slice(0, 200);
      const links = [];
      res.lines.forEach((l, i) => l.uses.forEach((u) => { const [kind, ...rest] = u.ref.split(':'); links.push({ expense_id: e.id, item_id: made[i].id, order_kind: kind, order_ref: rest.join(':'), order_label: label(u.ref), item_type: st[i].type, quantity: Math.round(u.qty), cost: u.cost }); }));
      if (links.length) { const { error: e2 } = await db.from('cc_expense_links').insert(links); if (e2) { await db.from('cc_expense_items').delete().in('id', made.map((m) => m.id)); throw Error(e2.message); } }
      if (oldLinks.length) { const { error } = await db.from('cc_expense_links').delete().in('id', oldLinks.map((l) => l.id)); if (error) throw Error('Saved, but the old links could not be cleared: ' + error.message); }
      if (oldItems.length) { const { error } = await db.from('cc_expense_items').delete().in('id', oldItems.map((x) => x.id)); if (error) throw Error('Saved, but the old items could not be cleared: ' + error.message); }
      await after('Expense saved: ' + usd(res.toOrders) + ' to ' + Object.keys(res.perOrder).length + ' order(s), ' + usd(res.stock) + ' kept as stock.'); return true;
    });
    const form = dlg.querySelector('form'), box = form.querySelector('.wf-items');
    function gather(f) {
      return [...f.querySelectorAll('.wf-item')].map((el) => {
        const v = (x) => el.querySelector(`[data-x="${x}"]`).value;
        return { name: v('name').trim(), type: v('type'), qty: v('qty') === '' ? '' : Math.round(num(v('qty'))), unit: v('unit') === '' ? '' : num(v('unit')), unitRaw: v('unit'),
          uses: [...el.querySelectorAll('.wf-use')].map((u) => ({ ref: u.querySelector('[data-x="ref"]').value, qty: u.querySelector('[data-x="uqty"]').value === '' ? '' : Math.round(num(u.querySelector('[data-x="uqty"]').value)) })) };
      });
    }
    function paint() {
      const st = gather(form), res = breakdown(e.amount, st);
      [...form.querySelectorAll('.wf-item')].forEach((el, i) => {
        const l = res.lines[i];
        [...el.querySelectorAll('.wf-use')].forEach((u, j) => { u.querySelector('.wf-use-cost').textContent = l.uses[j] ? usd(l.uses[j].cost) : ''; });
        el.querySelector('.wf-item-sum').textContent = st[i].qty && st[i].unit !== '' ? `${usd(l.lineTotal)}${res.fees > 0 ? ' + ' + usd(r2(l.withFees - l.lineTotal)) + ' fees = ' + usd(l.withFees) + ' (' + usd(l.unitWithFees) + ' each)' : ''} · ${l.over ? '⚠ more given out than bought' : l.leftoverQty > 0 ? l.leftoverQty + ' left as stock (' + usd(l.leftoverCost) + ')' : 'all used'}` : '';
        el.classList.toggle('wf-bad-item', l.over);
      });
      const per = Object.entries(res.perOrder).map(([ref, c]) => `<li>${esc((choices.find((x) => x.ref === ref)?.label || ref).slice(0, 60))} <strong>${usd(c)}</strong></li>`).join('');
      form.querySelector('.wf-bd-sum').innerHTML = `<div class="wf-bd-grid">
        <span>Items</span><strong>${usd(res.itemsTotal)}</strong>
        <span>Tax, shipping &amp; fees</span><strong class="${res.over ? 'wf-bad' : ''}">${res.over ? '⚠ items are ' + usd(-res.fees) + ' more than the receipt' : usd(res.fees)}</strong>
        <span>Receipt total</span><strong>${usd(res.total)}</strong>
        <span>Cost to orders</span><strong>${usd(res.toOrders)}</strong>
        <span>Kept as stock</span><strong>${usd(res.stock)}</strong></div>${per ? `<ul class="wf-bd-orders">${per}</ul>` : ''}`;
    }
    function redraw() { box.innerHTML = state.map(itemHtml).join(''); paint(); }
    form.addEventListener('input', (ev) => {
      const t = ev.target, el = t.closest('.wf-item'); if (!el) return;
      const qty = num(el.querySelector('[data-x="qty"]').value);
      if (t.dataset.x === 'line' && qty > 0) el.querySelector('[data-x="unit"]').value = t.value === '' ? '' : String(Math.round((num(t.value) / qty) * 10000) / 10000);
      if ((t.dataset.x === 'unit' || t.dataset.x === 'qty') && el.querySelector('[data-x="unit"]').value !== '' && qty > 0) el.querySelector('[data-x="line"]').value = r2(qty * num(el.querySelector('[data-x="unit"]').value)).toFixed(2);
      paint();
    });
    form.addEventListener('change', () => paint());
    form.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-x]'); if (!b || b.tagName !== 'BUTTON') return;
      state = gather(form); const i = Number(b.closest('.wf-item')?.dataset.i);
      if (b.dataset.x === 'add-item') state.push({ name: '', type: defType, qty: '', unit: '', uses: [] });
      if (b.dataset.x === 'del-item') state.splice(i, 1);
      if (b.dataset.x === 'add-use') { const used = state[i].uses.reduce((n, u) => n + num(u.qty), 0); state[i].uses.push({ ref: '', qty: num(state[i].qty) > used ? num(state[i].qty) - used : '' }); }
      if (b.dataset.x === 'del-use') state[i].uses.splice(Number(b.closest('.wf-use').dataset.j), 1);
      redraw();
    });
    redraw();
  }
  // Costs for one order, from expense breakdowns (used on the order screen).
  function orderCosts(kind, ref) {
    const list = extra.links.filter((l) => l.order_kind === kind && l.order_ref === String(ref));
    const items = new Map((extra.items || []).map((x) => [x.id, x]));
    const lines = list.map((l) => ({ name: items.get(l.item_id)?.name || (ITEM_TYPES.find((t) => t[0] === l.item_type)?.[1] || l.item_type), type: l.item_type, qty: num(l.quantity), cost: r2(l.cost), expenseId: l.expense_id }));
    return { lines, total: r2(lines.reduce((n, l) => n + l.cost, 0)) };
  }

  // ---------- stage moves ----------
  const ORDER_STATUS = { approved: 'Received', printing: 'In production', ready: 'Ready for pickup', done: 'Completed' };
  async function move(kind, ref, to) {
    if (busy || !uuid.test(ref)) return; busy = true;
    try {
      let q;
      if (kind === 'invoice') {
        if (!['approved', 'printing', 'ready', 'picked_up', 'shipped', 'done'].includes(to)) return;
        q = window.PA.db.from('business_invoices').update({ production_stage: to === 'done' ? 'picked_up' : to }).eq('id', ref).select('id');
      } else {
        const status = ORDER_STATUS[to]; if (!status) return;
        q = window.PA.db.from(kind === 'website' ? 'customer_orders' : 'manual_business_orders').update({ status, updated_at: new Date().toISOString() }).eq('id', ref).select('id');
      }
      const { data: rows, error } = await q;
      if (error) throw error; if (!rows || rows.length !== 1) throw Error('The change was not confirmed.');
      busy = false; await after('Moved to ' + (STAGE_LABEL[to] || (to === 'shipped' ? 'Shipped' : 'Picked up')).replace(/^\S+ /, '') + '.');
    } catch (e) { CC().toast('Not moved: ' + (e.message || 'error') + '. Refresh to check.'); }
    finally { busy = false; }
  }

  // ---------- mounting ----------
  const VIEWS = { production: productionView, approvals: approvalsView, transactions: transactionsView };
  function view(name) { return `<section class="owner-section wf-page"><div id="wf-root" data-view="${esc(name)}" role="region" aria-label="${esc(name)}">Loading…</div></section>`; }
  function draw() {
    const root = document.getElementById('wf-root'); if (!root) return;
    const fn = VIEWS[root.dataset.view]; if (!fn) return;
    const warn = extra.problem ? `<p class="owner-flag">Could not load ${esc(extra.problem)}. Refresh to try again.</p>` : '';
    const focusSearch = document.activeElement?.matches?.('[data-wf-search]');
    root.innerHTML = warn + fn();
    if (focusSearch) { const s = root.querySelector('[data-wf-search]'); s?.focus(); s?.setSelectionRange?.(s.value.length, s.value.length); }
  }
  async function mount() { draw(); await loadExtra(); draw(); }
  function drawSummary() { const el = document.getElementById('wf-summary'); if (el) el.innerHTML = dashboardSummary(); }
  async function mountSummary() { drawSummary(); await Promise.all([loadExtra(), loadHome()]); drawSummary(); }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-wf]'); if (!b) return;
    const a = b.dataset.wf;
    if (a === 'go') { e.preventDefault(); CC().go(b.dataset.to); }
    else if (a === 'orders') window.PersenAllOrders?.show(b.dataset.to);
    else if (a === 'new-order') window.PersenAllOrders?.show('active', 'any', true);
    else if (a === 'move') move(b.dataset.kind, b.dataset.ref, b.dataset.to);
    else if (a === 'trash') trashDialog(b.dataset.kind, b.dataset.ref, b.dataset.label || 'this');
    else if (a === 'restore') restoreDialog(b.dataset.ref, b.dataset.label || 'this');
    else if (a === 'edit-pay') editPaymentDialog(b.dataset.kind, b.dataset.ref);
    else if (a === 'link') linkExpense(b.dataset.ref);
    else if (a === 'filter') { filter = b.dataset.to; draw(); }
  });
  document.addEventListener('toggle', (e) => { if (e.target.matches?.('details.wf-more')) { try { sessionStorage.setItem('pa_home_more', e.target.open ? '1' : '0'); } catch (_) {} } }, true);
  document.addEventListener('input', (e) => { if (e.target.matches?.('[data-wf-search]')) { search = e.target.value.slice(0, 80); draw(); } });

  // Exact breakdown when the items table is there; otherwise the older quick split.
  async function linkExpense(id) { if (!extra.ready) await loadExtra(); return extra.itemsReady ? breakdownDialog(id) : linkDialog(id); }
  async function ensureExtra() { if (!extra.ready) await loadExtra(); return extra; }
  return Object.freeze({ view, mount, mountSummary, dashboardSummary, linkExpense, ensureExtra, orderCosts, reload: async () => { await loadExtra(); draw(); drawSummary(); },
    _test: { splitCosts, orderStage, STAGES, breakdown } });
})();
