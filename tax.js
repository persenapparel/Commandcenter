/* Taxes: what you owe and what to set aside.
   - NY sales tax per quarter (Mar–May, Jun–Aug, Sep–Nov, Dec–Feb) with each return's due date.
     Sales with tax recorded use what was recorded; sales with none are estimated at your rates.
   - Sales, expenses and profit by month; this year's profit against the $400 self-employment line;
     an income tax set-aside (25% of profit by default).
   - The Friday money-day split of last week's sales (sales tax taken off first).
   - "Leave out" any sale that didn't really happen (failed payment, refunded, cancelled, test), with a reason.
   - Expenses in deductible kinds, and business miles at the IRS rate.
   Owner-only data: settings in cc_pricing key 'tax', left-out sales in cc_sale_exclusions, expenses in cc_expenses.
   Rates checked Dec 19, 2026 on tax.ny.gov: Suffolk 8.75% since Mar 1, 2025 (notice ST-25-1); clothing and
   footwear under $110 an item 4.75% in Suffolk (Publication 718-C, effective Mar 1, 2025). Text is always set safely. */
(() => {
'use strict';
const SEASONAL = '/api/seasonal-store';
const REG = '/api/register-orders';
const CATEGORIES = [
  ['blanks', 'Blank shirts and hoodies'], ['transfers', 'DTF / transfers'], ['ink', 'Ink and film'], ['supplies', 'Supplies (tape, sheets, tools)'],
  ['packaging', 'Packaging (bags, mailers, boxes)'], ['shipping', 'Shipping / postage'], ['fees', 'Processor fees (Square, Venmo, Stripe, website)'],
  ['samples', 'Samples'], ['equipment', 'Equipment (press, printer, computer)'], ['mileage', 'Business miles'], ['other', 'Other'],
];
const CAT_LABEL = Object.fromEntries(CATEGORIES);
const REASONS = [['failed_payment', 'Payment failed'], ['refunded', 'Refunded'], ['cancelled', 'Cancelled'], ['test', 'Test order'], ['other', 'Other']];
const REASON_LABEL = Object.fromEntries(REASONS);
const SOURCE_LABEL = { christmas: '🎄 Christmas shop', register: '🧾 In person (POS)', website: '🌐 Website', invoice: '📄 Invoice', manual: '✍️ Order you added' };
const DEFAULTS = Object.freeze({
  clothingRate: 4.75, fullRate: 8.75, clothingLimit: 110,
  noTaxMethod: 'on_top', // sales with no tax recorded: 'on_top' = owe the rate on what you took in; 'included' = it was inside the price
  setAsidePct: 25, mileRate: 0.725,
  split: [
    { id: 'supplies', name: 'Supplies & blanks', pct: 40 },
    { id: 'reinvest', name: 'Reinvest in the business', pct: 20 },
    { id: 'tax', name: 'Tax savings', pct: 20 },
    { id: 'save', name: 'Your savings', pct: 10 },
    { id: 'spend', name: 'Your spending money', pct: 10 },
  ],
});
// Due dates from the Tax Department's 2026 and 2027 calendars (the 20th, moved past weekends and holidays).
const KNOWN_DUE = { '2026-03': '2026-03-20', '2026-06': '2026-06-22', '2026-09': '2026-09-21', '2026-12': '2026-12-21',
  '2027-03': '2027-03-22', '2027-06': '2027-06-21', '2027-09': '2027-09-20', '2027-12': '2027-12-20' };
const SE_LINE = 400, SE_FACTOR = 0.9235, SE_RATE = 0.153;
const NOT_CLOTHING = /\b(sticker|decal|mug|cup|tumbler|bottle|poster|print\b|banner|keychain|magnet|pin\b|button|tote|bag|towel|blanket|phone|case|gift ?card)\b/i;

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const usd = (n) => (n < 0 ? '−' : '') + '$' + Math.abs(r2(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymd = (d) => { const x = new Date(d); return Number.isFinite(x.getTime()) ? x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0') : ''; };
const dayOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : ymd(v));
const parseDay = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return ymd(d); };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDay = (s) => { const d = parseDay(s); return MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear(); };
const shortDay = (s) => { const d = parseDay(s); return MONTHS[d.getMonth()] + ' ' + d.getDate(); };

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const pct = (v, d, max = 100) => { const n = v == null || v === '' ? d : Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 1000) / 1000 : d; };
  const saved = Array.isArray(s.split) ? s.split : [];
  return {
    clothingRate: pct(s.clothingRate, DEFAULTS.clothingRate, 20),
    fullRate: pct(s.fullRate, DEFAULTS.fullRate, 20),
    clothingLimit: pct(s.clothingLimit, DEFAULTS.clothingLimit, 10000),
    noTaxMethod: s.noTaxMethod === 'included' ? 'included' : 'on_top',
    setAsidePct: pct(s.setAsidePct, DEFAULTS.setAsidePct),
    mileRate: pct(s.mileRate, DEFAULTS.mileRate, 5),
    split: DEFAULTS.split.map((d) => {
      const b = saved.find((x) => x && x.id === d.id) || {};
      return { id: d.id, name: String(b.name || d.name).slice(0, 60), pct: pct(b.pct, d.pct) };
    }),
  };
}
const splitTotal = (s) => r2(s.split.reduce((n, b) => n + b.pct, 0));

// Rate for one line: clothing under the limit gets the clothing rate; anything else the full rate.
function lineRate(line, s) {
  if (line && line.taxable === false) return 0;
  const name = String(line?.name || '');
  if (NOT_CLOTHING.test(name)) return s.fullRate;
  return num(line?.unit) >= s.clothingLimit ? s.fullRate : s.clothingRate;
}
// One rate for a sale, weighted by each line's value (shipping and fees follow the items).
function saleRate(lines, s) {
  const ls = (Array.isArray(lines) ? lines : []).filter((l) => num(l.qty) > 0 && num(l.unit) > 0);
  const value = ls.reduce((n, l) => n + num(l.qty) * num(l.unit), 0);
  if (!(value > 0)) return s.clothingRate;
  return ls.reduce((n, l) => n + lineRate(l, s) * num(l.qty) * num(l.unit), 0) / value;
}

const share = (part, whole) => (whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 1);
// Every sale that brought money in: {key, source, day, label, received, recordedTax, lines}.
function saleEntries({ christmas = [], register = [], website = [], websitePayments = [], invoices = [], invoicePayments = [], manual = [] }) {
  const out = [];
  for (const o of christmas) {
    const received = Math.max(0, num(o.paid) - num(o.refunded)) / 100; if (received <= 0) continue;
    out.push({ key: 'christmas:' + o.id, source: 'christmas', day: dayOf(o.created_at), label: o.contact_name || o.name || 'Christmas order', received: r2(received), recordedTax: 0,
      lines: (o.items || []).map((l) => ({ name: l.name, qty: num(l.qty) - num(l.returned), unit: num(l.unit_price) / 100 })) });
  }
  for (const p of register) {
    // Full POS list (total_cents etc.) or the Christmas dashboard's register list (total, net, refund).
    const full = p.total_cents != null;
    const total = (full ? num(p.total_cents) : num(p.total)) / 100;
    const refund = num(full ? p.refund_cents : p.refund) / 100;
    const received = full ? Math.max(0, total - refund) : Math.max(0, num(p.net ?? (num(p.total) - num(p.refund)))) / 100;
    if (received <= 0) continue;
    const tax = full ? num(p.tax_cents) / 100 : 0;
    out.push({ key: 'register:' + p.id, source: 'register', day: dayOf(p.created_at), label: 'In-person sale', received: r2(received), recordedTax: r2(tax * share(received, total)),
      lines: (p.items || []).map((l) => ({ name: l.name, qty: num(l.qty), unit: num(l.unit_cents ?? l.unit_price) / 100, taxable: l.taxable })) });
  }
  const orders = new Map(website.map((o) => [o.id, o]));
  for (const pay of websitePayments) {
    const amt = num(pay.amount); if (amt <= 0) continue;
    const o = orders.get(pay.order_id) || {};
    const qty = Math.max(1, num(o.item_quantity));
    out.push({ key: 'website:' + (pay.id || pay.order_id + '@' + dayOf(pay.received_on || pay.created_at)), source: 'website', day: dayOf(pay.received_on || pay.created_at), label: o.customer_name || 'Website order',
      received: r2(amt), recordedTax: 0, lines: [{ name: o.title || 'Order', qty, unit: num(o.item_subtotal) / qty }] });
  }
  const docs = new Map(invoices.map((i) => [i.id, i]));
  for (const pay of invoicePayments) {
    const amt = num(pay.amount); if (amt <= 0) continue;
    const i = docs.get(pay.invoice_id) || {};
    out.push({ key: 'invoice:' + (pay.id || pay.invoice_id + '@' + dayOf(pay.received_on || pay.created_at)), source: 'invoice', day: dayOf(pay.received_on || pay.created_at),
      label: (i.invoice_number ? '#' + i.invoice_number + ' ' : '') + (i.customer_name || 'Invoice'), received: r2(amt),
      recordedTax: r2(num(i.tax_amount) * share(amt, num(i.total))),
      lines: (i.line_items || []).filter((l) => !l.fee).map((l) => ({ name: l.name || l.description, qty: num(l.quantity), unit: num(l.unit_price) })) });
  }
  for (const m of manual) {
    const paid = /(?:^|\n)Paid:\s*Yes/i.test(m.internal_notes || '');
    const price = num(String((/(?:^|\n)Price:\s*([^\n]+)/i.exec(m.internal_notes || '') || [])[1] || '').replace(/[^0-9.]/g, ''));
    if (!paid || price <= 0 || m.status === 'Cancelled') continue;
    const qty = Math.max(1, num(m.quantity));
    out.push({ key: 'manual:' + m.id, source: 'manual', day: dayOf(m.created_at), label: m.customer_name || m.title || 'Order', received: r2(price), recordedTax: 0,
      lines: [{ name: m.title || 'Order', qty, unit: price / qty }] });
  }
  return out.filter((e) => e.day).sort((a, b) => b.day.localeCompare(a.day));
}

// Sales tax on one sale. Recorded tax wins; otherwise an estimate at your rates.
function withTax(e, s) {
  const rate = saleRate(e.lines, s);
  if (e.recordedTax > 0) return { ...e, rate, tax: e.recordedTax, estimated: false, net: r2(e.received - e.recordedTax) };
  const tax = s.noTaxMethod === 'included' ? r2(e.received * rate / (100 + rate)) : r2(e.received * rate / 100);
  return { ...e, rate, tax, estimated: tax > 0, net: r2(e.received - tax) };
}

// NY sales tax quarters: Mar–May, Jun–Aug, Sep–Nov, Dec–Feb.
function quarterOf(day) {
  const d = parseDay(day);
  let y = d.getFullYear(), m = d.getMonth(); // 0-based
  let start = m >= 2 && m <= 4 ? 2 : m >= 5 && m <= 7 ? 5 : m >= 8 && m <= 10 ? 8 : 11;
  if (m <= 1) { start = 11; y -= 1; }
  const from = ymd(new Date(y, start, 1)), to = ymd(new Date(y, start + 3, 0));
  const dueMonth = new Date(y, start + 3, 1);
  const dueKey = dueMonth.getFullYear() + '-' + String(dueMonth.getMonth() + 1).padStart(2, '0');
  let due = KNOWN_DUE[dueKey];
  if (!due) { const x = new Date(dueMonth.getFullYear(), dueMonth.getMonth(), 20); while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() + 1); due = ymd(x); }
  const a = parseDay(from), b = parseDay(to);
  const label = MONTHS[a.getMonth()] + (a.getFullYear() === b.getFullYear() ? '' : ' ' + a.getFullYear()) + ' – ' + MONTHS[b.getMonth()] + ' ' + b.getFullYear();
  return { key: from, from, to, due, label };
}

function quarters(sales, today) {
  const map = new Map();
  for (const e of sales) {
    const q = quarterOf(e.day);
    const row = map.get(q.key) || { ...q, count: 0, received: 0, net: 0, recorded: 0, estimated: 0, tax: 0 };
    row.count++; row.received = r2(row.received + e.received); row.net = r2(row.net + e.net);
    if (e.estimated) row.estimated = r2(row.estimated + e.tax); else row.recorded = r2(row.recorded + e.tax);
    row.tax = r2(row.tax + e.tax);
    map.set(q.key, row);
  }
  const now = quarterOf(today);
  if (!map.has(now.key)) map.set(now.key, { ...now, count: 0, received: 0, net: 0, recorded: 0, estimated: 0, tax: 0 });
  return [...map.values()].sort((a, b) => b.from.localeCompare(a.from)).map((q) => {
    const daysLeft = Math.round((parseDay(q.due) - parseDay(today)) / 864e5);
    const status = today <= q.to ? 'open' : daysLeft < 0 ? 'late' : daysLeft <= 30 ? 'soon' : 'ready';
    return { ...q, daysLeft, status };
  });
}

function months(sales, expenses) {
  const map = new Map();
  const row = (k) => { if (!map.has(k)) map.set(k, { month: k, sales: 0, tax: 0, expenses: 0, count: 0 }); return map.get(k); };
  for (const e of sales) { const r = row(e.day.slice(0, 7)); r.sales = r2(r.sales + e.net); r.tax = r2(r.tax + e.tax); r.count++; }
  for (const x of expenses) { const d = dayOf(x.spent_on); if (!d) continue; const r = row(d.slice(0, 7)); r.expenses = r2(r.expenses + num(x.amount)); }
  return [...map.values()].sort((a, b) => b.month.localeCompare(a.month)).map((r) => ({ ...r, profit: r2(r.sales - r.expenses) }));
}

function yearSummary(sales, expenses, s, year) {
  const ys = sales.filter((e) => e.day.startsWith(year + '-'));
  const yx = expenses.filter((x) => dayOf(x.spent_on).startsWith(year + '-'));
  const net = r2(ys.reduce((n, e) => n + e.net, 0));
  const spent = r2(yx.reduce((n, x) => n + num(x.amount), 0));
  const profit = r2(net - spent);
  const seEarnings = r2(Math.max(0, profit) * SE_FACTOR);
  const seApplies = seEarnings >= SE_LINE;
  const byCat = {}; for (const x of yx) byCat[x.category] = r2((byCat[x.category] || 0) + num(x.amount));
  const miles = r2(yx.filter((x) => x.category === 'mileage').reduce((n, x) => n + num(x.miles), 0));
  return { year, sales: net, salesTax: r2(ys.reduce((n, e) => n + e.tax, 0)), expenses: spent, profit, seEarnings, seApplies,
    seTax: seApplies ? r2(seEarnings * SE_RATE) : 0, toSEline: Math.max(0, Math.ceil((SE_LINE / SE_FACTOR - Math.max(0, profit)) * 100 - 1e-6) / 100),
    setAside: r2(Math.max(0, profit) * s.setAsidePct / 100), byCat, miles, count: ys.length };
}

// Friday money day. A week runs Saturday through Friday.
function weekEnding(today) {
  const d = parseDay(today); const back = (d.getDay() + 1) % 7; // days since last Saturday
  const from = addDays(today, -back); return { from, to: addDays(from, 6) };
}
function splitAmounts(base, s) {
  const total = splitTotal(s) || 100; let given = 0;
  return s.split.map((b, i) => {
    const last = i === s.split.length - 1;
    const amount = last && total === 100 ? r2(base - given) : r2(base * b.pct / total);
    given = r2(given + amount); return { ...b, amount };
  });
}
function moneyDay(sales, s, today) {
  const cur = weekEnding(today);
  const last = { from: addDays(cur.from, -7), to: addDays(cur.from, -1) };
  const sum = (w) => { const ws = sales.filter((e) => e.day >= w.from && e.day <= w.to); return { ...w, count: ws.length, received: r2(ws.reduce((n, e) => n + e.received, 0)), tax: r2(ws.reduce((n, e) => n + e.tax, 0)), base: r2(ws.reduce((n, e) => n + e.net, 0)) }; };
  // On Friday the week ending today is the one to move; otherwise last Friday's week.
  const isFriday = parseDay(today).getDay() === 5;
  const move = sum(isFriday ? cur : last), sofar = sum(cur);
  return { move: { ...move, buckets: splitAmounts(move.base, s) }, sofar, isFriday, nextFriday: cur.to };
}

function build({ raw, exclusions = [], expenses = [], settings, today }) {
  const s = normalize(settings);
  const left = new Map(exclusions.map((x) => [x.sale_key, x]));
  const all = saleEntries(raw).map((e) => withTax(e, s));
  const sales = all.filter((e) => !left.has(e.key));
  const leftOut = all.filter((e) => left.has(e.key)).map((e) => ({ ...e, exclusion: left.get(e.key) }));
  const year = String(today).slice(0, 4);
  return { s, all, sales, leftOut, quarters: quarters(sales, today), months: months(sales, expenses), year: yearSummary(sales, expenses, s, year),
    money: moneyDay(sales, s, today), estimatedCount: sales.filter((e) => e.estimated).length, recordedCount: sales.filter((e) => !e.estimated && e.tax > 0).length };
}

function mount() {
  const root = document.getElementById('tax-root');
  if (!root || root.dataset.mounted) return;
  root.dataset.mounted = 'true';
  const PA = window.PA;
  let settings = normalize(null), raw = {}, exclusions = [], expenses = [], problems = [], busy = false, posNote = '', ready = { exclusions: true, expenses: true }, showAll = false;
  const rows = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
  async function token() {
    const { data, error } = await PA.db.auth.getSession();
    if (error || !data?.session?.access_token) throw Error('Sign in again.');
    return data.session.access_token;
  }
  async function getJson(url) {
    const r = await fetch(url, { cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer ' + await token() } });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(Error(typeof d?.error === 'string' ? d.error : 'unavailable'), { status: r.status });
    return d;
  }
  const missing = (e) => /schema cache|does not exist|relation .* does not exist/i.test(e?.message || '');

  async function load() {
    if (busy) return; busy = true; problems = []; posNote = '';
    say('Loading…');
    const src = {};
    let fullPos = null;
    await Promise.all([
      getJson(SEASONAL + '/dashboard').then((d) => { src.christmas = d?.online || []; src.register = d?.pos || []; }).catch((e) => problems.push('Christmas shop and in-person sales: ' + e.message)),
      getJson(REG + '/sales').then((d) => { if (Array.isArray(d)) fullPos = d; }).catch(() => { posNote = 'In-person sales from before Dec 1 aren\'t included yet. They show up once the register sales list is turned on.'; }),
      Promise.all([rows(PA.db.from('customer_orders').select('id,customer_name,title,item_quantity,item_subtotal').limit(2000)), rows(PA.db.from('customer_order_payments').select('id,order_id,amount,received_on,created_at').limit(5000))])
        .then(([o, p]) => { src.website = o; src.websitePayments = p; }).catch((e) => problems.push('Website orders: ' + (e.message || 'unavailable'))),
      Promise.all([rows(PA.db.from('business_invoices').select('id,invoice_number,customer_name,line_items,total,tax_amount').limit(2000)), rows(PA.db.from('invoice_payments').select('id,invoice_id,amount,received_on,created_at').limit(5000))])
        .then(([i, p]) => { src.invoices = i; src.invoicePayments = p; }).catch((e) => problems.push('Invoices: ' + (e.message || 'unavailable'))),
      rows(PA.db.from('manual_business_orders').select('id,customer_name,title,quantity,status,internal_notes,created_at').limit(2000))
        .then((m) => { src.manual = m; }).catch((e) => problems.push('Orders you added: ' + (e.message || 'unavailable'))),
      rows(PA.db.from('cc_expenses').select('*').order('spent_on', { ascending: false }).limit(5000))
        .then((x) => { expenses = x; ready.expenses = true; }).catch((e) => { ready.expenses = false; problems.push('Expenses: ' + (missing(e) ? 'not set up yet' : (e.message || 'unavailable'))); }),
      rows(PA.db.from('cc_sale_exclusions').select('*').limit(5000))
        .then((x) => { exclusions = x; ready.exclusions = true; }).catch((e) => { ready.exclusions = false; if (!missing(e)) problems.push('Left-out sales: ' + (e.message || 'unavailable')); }),
      rows(PA.db.from('cc_pricing').select('value').eq('key', 'tax')).then((x) => { settings = normalize(x[0]?.value); }).catch(() => { settings = normalize(null); }),
    ]);
    if (fullPos) src.register = fullPos;
    raw = src; busy = false; if (root.isConnected) draw();
  }
  const say = (t) => { const s = root.querySelector('.tx-status'); if (s) s.textContent = t; };

  function draw() {
    const today = ymd(new Date());
    const m = build({ raw, exclusions, expenses, settings, today });
    const s = m.s, y = m.year, md = m.money;
    const qRows = m.quarters.slice(0, 6);
    const statusText = (q) => q.status === 'open' ? 'Quarter still going' : q.status === 'late' ? 'Was due ' + niceDay(q.due) : q.status === 'soon' ? 'Due in ' + q.daysLeft + ' day' + (q.daysLeft === 1 ? '' : 's') : 'Due ' + niceDay(q.due);
    const list = showAll ? m.all : m.all.filter((e) => e.day.startsWith(y.year + '-') || e.day >= qRows[qRows.length - 1]?.from);
    const yearCats = Object.entries(y.byCat).sort((a, b) => b[1] - a[1]);
    const recentExp = expenses.slice(0, 25);
    root.innerHTML = `
      <div class="mn-head"><h2>Taxes</h2><button type="button" class="btn ghost sm" data-tx="refresh">Refresh</button></div>
      <p class="owner-mini">What you owe New York in sales tax each quarter, what to set aside for income tax, and your Friday money split. Only you can see this.</p>
      <p class="tx-status owner-mini" role="status"></p>
      ${problems.length ? `<div class="owner-flag owner-load-issue" role="alert"><strong>Some numbers may be missing:</strong><ul>${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}
      ${posNote ? `<p class="owner-flag">${esc(posNote)}</p>` : ''}
      ${m.estimatedCount ? `<div class="owner-flag tx-warn" role="note"><strong>${m.estimatedCount} sale${m.estimatedCount === 1 ? ' has' : 's have'} no sales tax recorded.</strong> The amounts below are estimates at your rates (${s.clothingRate}% on clothing under $${s.clothingLimit}, ${s.fullRate}% on everything else), ${s.noTaxMethod === 'on_top' ? 'counted on top of what you took in' : 'counted as already inside your prices'}. Your register is charging 0% tax, so it adds none today.</div>` : ''}

      <section class="mn-card" aria-label="Sales tax by quarter">
        <h3>Sales tax by quarter</h3>
        <div class="tx-table" role="table">
          <div class="tx-tr tx-th" role="row"><span role="columnheader">Quarter</span><span role="columnheader">Sales</span><span role="columnheader">Tax to send</span><span role="columnheader">Return</span></div>
          ${qRows.map((q) => `<div class="tx-tr tx-${q.status}" role="row"><span role="cell"><strong>${esc(q.label)}</strong><small>${q.count} sale${q.count === 1 ? '' : 's'}</small></span><span role="cell">${usd(q.net)}<small>before tax</small></span><span role="cell"><strong>${usd(q.tax)}</strong><small>${q.estimated > 0 ? (q.recorded > 0 ? usd(q.recorded) + ' recorded + ' : '') + usd(q.estimated) + ' estimated' : q.tax > 0 ? 'recorded' : 'nothing yet'}</small></span><span role="cell">${esc(statusText(q))}<small>covers ${esc(shortDay(q.from))} – ${esc(niceDay(q.to))}</small></span></div>`).join('')}
        </div>
        <p class="owner-mini">You file even in a quarter with no sales. Clothing and footwear under $110 an item is taxed at ${s.clothingRate}% in Suffolk; everything else at ${s.fullRate}%. Sales shipped to another county use that county's rate.</p>
      </section>

      <section class="mn-card" aria-label="Friday money day">
        <div class="mn-head"><h3>Friday money day</h3><small class="owner-mini">${md.isFriday ? 'Today is money day' : 'Next money day: ' + esc(niceDay(md.nextFriday))}</small></div>
        <p class="owner-mini">Week of ${esc(shortDay(md.move.from))} – ${esc(shortDay(md.move.to))}: ${usd(md.move.received)} came in, ${usd(md.move.tax)} is sales tax to keep aside, so <strong>${usd(md.move.base)}</strong> gets split.</p>
        ${md.move.buckets.map((b) => `<div class="mn-line"><span>${esc(b.name)} <small>${b.pct}%</small></span><strong>${usd(b.amount)}</strong></div>`).join('')}
        <p class="owner-mini">This week so far (${esc(shortDay(md.sofar.from))} – ${esc(shortDay(md.sofar.to))}): ${usd(md.sofar.base)} after sales tax, from ${md.sofar.count} sale${md.sofar.count === 1 ? '' : 's'}.</p>
      </section>

      <section class="mn-card" aria-label="Income tax">
        <h3>Income tax for ${esc(y.year)}</h3>
        <div class="mn-line"><span>Sales <small>after sales tax · ${y.count} sale${y.count === 1 ? '' : 's'}</small></span><strong>${usd(y.sales)}</strong></div>
        <div class="mn-line"><span>− Expenses</span><strong>${usd(y.expenses)}</strong></div>
        <div class="mn-line"><span>= Profit</span><strong>${usd(y.profit)}</strong></div>
        <p class="owner-flag ${y.seApplies ? 'tx-warn' : ''}">${y.seApplies ? `Your profit is past the $400 line, so self-employment tax applies: about ${usd(y.seTax)} (15.3% of ${usd(y.seEarnings)}), on top of any income tax.` : `Self-employment tax starts once 92.35% of your profit reaches $400. You're ${usd(y.toSEline)} of profit away.`}</p>
        <div class="mn-line tx-big"><span>Set aside for income tax <small>${s.setAsidePct}% of profit</small></span><strong>${usd(y.setAside)}</strong></div>
      </section>

      <section class="mn-card" aria-label="Month by month">
        <h3>Month by month</h3>
        <div class="tx-table" role="table"><div class="tx-tr tx-th" role="row"><span role="columnheader">Month</span><span role="columnheader">Sales</span><span role="columnheader">Expenses</span><span role="columnheader">Profit</span></div>
        ${m.months.length ? m.months.slice(0, 12).map((r) => { const d = parseDay(r.month + '-01'); return `<div class="tx-tr" role="row"><span role="cell"><strong>${MONTHS[d.getMonth()]} ${d.getFullYear()}</strong></span><span role="cell">${usd(r.sales)}</span><span role="cell">${usd(r.expenses)}</span><span role="cell"><strong>${usd(r.profit)}</strong></span></div>`; }).join('') : '<p class="owner-mini">No sales or expenses yet.</p>'}
        </div>
      </section>

      <section class="mn-card" aria-label="Expenses">
        <div class="mn-head"><h3>Expenses that lower your taxes</h3>${ready.expenses ? `<span class="mn-head-btns">${window.PersenReceipts ? '<button type="button" class="btn ghost sm" data-rr="add">📥 Add a receipt</button>' : ''}<button type="button" class="btn primary sm" data-tx="add-exp">+ Expense</button><button type="button" class="btn ghost sm" data-tx="add-miles">🚗 Log miles</button></span>` : ''}</div>
        <div class="tx-form-box"></div>
        ${yearCats.length ? `<div class="mn-cats">${yearCats.map(([k, v]) => `<span class="mn-cat">${esc(CAT_LABEL[k] || k)} <strong>${usd(v)}</strong></span>`).join('')}</div>` : ''}
        ${y.miles ? `<p class="owner-mini">${y.miles} business miles in ${esc(y.year)}.</p>` : ''}
        <div class="mn-list">${recentExp.length ? recentExp.map((e) => `<div class="mn-exp"><div><strong>${usd(num(e.amount))}</strong> · ${esc(CAT_LABEL[e.category] || e.category)}${e.vendor ? ' · ' + esc(e.vendor) : ''}<small>${esc(e.spent_on)}${e.miles ? ' · ' + esc(e.miles) + ' miles' : ''}${e.note ? ' · ' + esc(e.note) : ''}</small></div><div class="mn-exp-btns"><button type="button" class="btn ghost sm" data-tx="del-exp" data-id="${esc(e.id)}">Delete</button></div></div>`).join('') : (ready.expenses ? '<p class="owner-mini">No expenses logged yet. Blanks, transfers, ink, packaging, shipping, fees, samples, equipment and business miles all lower what you owe, so log each one with its receipt.</p>' : '')}</div>
      </section>

      <section class="mn-card" aria-label="Sales counted">
        <div class="mn-head"><h3>Sales counted</h3><button type="button" class="btn ghost sm" data-tx="toggle-all">${showAll ? 'Show recent' : 'Show all'}</button></div>
        <p class="owner-mini">If a payment failed, got refunded, was cancelled or was a test, tap Leave out and pick why. It stays on record but stops counting toward sales, tax and your split.</p>
        ${ready.exclusions ? '' : '<p class="owner-flag">Leaving sales out isn\'t set up yet.</p>'}
        <div class="mn-list">${list.length ? list.map((e) => { const x = exclusions.find((z) => z.sale_key === e.key); return `<div class="mn-exp tx-sale${x ? ' tx-out' : ''}" data-key="${esc(e.key)}"><div><strong>${usd(e.received)}</strong> · ${SOURCE_LABEL[e.source] || esc(e.source)} · ${esc(e.label)}<small>${esc(e.day)} · tax ${usd(e.tax)}${e.estimated ? ' (estimated)' : ''}${x ? ' · Left out: ' + esc(REASON_LABEL[x.reason] || x.reason) + (x.note ? ' · ' + esc(x.note) : '') : ''}</small></div>${ready.exclusions ? `<div class="mn-exp-btns">${x ? `<button type="button" class="btn ghost sm" data-tx="include" data-key="${esc(e.key)}">Count it again</button>` : `<button type="button" class="btn ghost sm" data-tx="exclude" data-key="${esc(e.key)}">Leave out</button>`}</div>` : ''}<div class="tx-why"></div></div>`; }).join('') : '<p class="owner-mini">No sales yet.</p>'}</div>
      </section>

      <details class="mn-card mn-settings">
        <summary><strong>Change rates and your split</strong> <small>${esc(s.split.map((b) => b.pct + '% ' + b.name.toLowerCase()).join(' · '))}</small></summary>
        <form class="mn-set" data-tx-form="settings">
          <h4>Friday split (must add up to 100%)</h4>
          ${s.split.map((b) => `<div class="mn-bucket"><label class="ao-field"><span class="form-label">Name</span><input class="field" name="name_${b.id}" maxlength="60" required value="${esc(b.name)}"></label><label class="ao-field"><span class="form-label">%</span><input class="field" name="pct_${b.id}" type="number" inputmode="decimal" step="0.5" min="0" max="100" required value="${b.pct}"></label></div>`).join('')}
          <p class="owner-mini tx-pct" aria-live="polite">Now: <strong>${splitTotal(s)}%</strong></p>
          <h4>Taxes</h4>
          <label class="ao-field"><span class="form-label">Income tax set-aside (% of profit)</span><input class="field" name="setAsidePct" type="number" step="1" min="0" max="100" required value="${s.setAsidePct}"></label>
          <label class="ao-field"><span class="form-label">Clothing under the limit (% sales tax)</span><input class="field" name="clothingRate" type="number" step="0.001" min="0" max="20" required value="${s.clothingRate}"></label>
          <label class="ao-field"><span class="form-label">Everything else (% sales tax)</span><input class="field" name="fullRate" type="number" step="0.001" min="0" max="20" required value="${s.fullRate}"></label>
          <label class="ao-field"><span class="form-label">Clothing limit per item ($)</span><input class="field" name="clothingLimit" type="number" step="1" min="0" max="10000" required value="${s.clothingLimit}"></label>
          <label class="ao-field"><span class="form-label">Sales with no tax recorded</span><select class="field" name="noTaxMethod"><option value="on_top"${s.noTaxMethod === 'on_top' ? ' selected' : ''}>Owe tax on top of what I took in</option><option value="included"${s.noTaxMethod === 'included' ? ' selected' : ''}>Tax was included in my prices</option></select></label>
          <label class="ao-field"><span class="form-label">Mileage rate ($ a mile)</span><input class="field" name="mileRate" type="number" step="0.005" min="0" max="5" required value="${s.mileRate}"></label>
          <button type="submit" class="btn primary">Save</button>
        </form>
      </details>
      <p class="owner-mini">Rates from the NY Tax Department (Suffolk 8.75% since Mar 1, 2025; clothing under $110 at 4.75%). This page keeps your records straight; it isn't tax advice.</p>`;
  }

  function expForm(kind) {
    const box = root.querySelector('.tx-form-box'); if (!box) return;
    const miles = kind === 'miles';
    box.innerHTML = `<form class="mn-card mn-expform ao-form" data-tx-form="${miles ? 'miles' : 'expense'}">
      <h4>${miles ? 'Log business miles' : 'Add an expense'}</h4>
      ${miles ? `<label class="ao-field"><span class="form-label">Miles *</span><input class="field" name="miles" type="number" inputmode="decimal" step="0.1" min="0.1" max="10000" required></label><p class="owner-mini">Counted at $${settings.mileRate} a mile. Note where you drove and why, like a pickup at the supplier.</p>`
        : `<label class="ao-field"><span class="form-label">Amount ($) *</span><input class="field" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="100000" required></label>
      <label class="ao-field"><span class="form-label">What was it for? *</span><select class="field" name="category" required>${CATEGORIES.filter(([k]) => k !== 'mileage').map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <label class="ao-field"><span class="form-label">Where (store or company)</span><input class="field" name="vendor" maxlength="120"></label>`}
      <label class="ao-field"><span class="form-label">Date *</span><input class="field" name="spent_on" type="date" required value="${esc(ymd(new Date()))}"></label>
      <label class="ao-field"><span class="form-label">Note${miles ? ' *' : ''}</span><input class="field" name="note" maxlength="500"${miles ? ' required' : ''}></label>
      <div class="ao-actions"><button type="submit" class="btn primary">Save</button><button type="button" class="btn ghost" data-tx="cancel">Cancel</button></div>
    </form>`;
    box.querySelector('input').focus();
  }
  function whyForm(key) {
    const row = [...root.querySelectorAll('.tx-sale')].find((el) => el.dataset.key === key); if (!row) return;
    row.querySelector('.tx-why').innerHTML = `<form class="ao-form tx-whyform" data-tx-form="exclude" data-key="${esc(key)}">
      <label class="ao-field"><span class="form-label">Why leave it out? *</span><select class="field" name="reason" required><option value="">Pick a reason</option>${REASONS.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <label class="ao-field"><span class="form-label">Note</span><input class="field" name="note" maxlength="300"></label>
      <div class="ao-actions"><button type="submit" class="btn primary sm">Leave it out</button><button type="button" class="btn ghost sm" data-tx="cancel-why">Cancel</button></div></form>`;
    row.querySelector('select').focus();
  }

  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-tx]'); if (!b || !root.contains(b)) return;
    const act = b.dataset.tx;
    if (act === 'refresh') return load();
    if (act === 'toggle-all') { showAll = !showAll; return draw(); }
    if (act === 'add-exp') return expForm('expense');
    if (act === 'add-miles') return expForm('miles');
    if (act === 'cancel') { root.querySelector('.tx-form-box').innerHTML = ''; return; }
    if (act === 'cancel-why') { b.closest('.tx-why').innerHTML = ''; return; }
    if (act === 'exclude') return whyForm(b.dataset.key);
    if (act === 'include') {
      const x = exclusions.find((z) => z.sale_key === b.dataset.key); if (!x || busy) return;
      busy = true; b.disabled = true;
      const { error } = await PA.db.from('cc_sale_exclusions').delete().eq('id', x.id);
      busy = false;
      if (error) { b.disabled = false; return say('Could not count it again: ' + error.message); }
      exclusions = exclusions.filter((z) => z.id !== x.id); draw(); say('That sale counts again.');
    }
    if (act === 'del-exp') {
      const e = expenses.find((x) => x.id === b.dataset.id); if (!e || busy) return;
      if (!confirm('Delete the ' + usd(num(e.amount)) + ' expense from ' + e.spent_on + '?')) return;
      busy = true; b.disabled = true;
      const { error } = await PA.db.from('cc_expenses').delete().eq('id', e.id);
      busy = false;
      if (error) { b.disabled = false; return say('Could not delete: ' + error.message); }
      expenses = expenses.filter((x) => x.id !== e.id); draw(); say('Expense deleted.');
    }
  });
  root.addEventListener('input', (ev) => {
    const f = ev.target.closest('[data-tx-form="settings"]'); if (!f) return;
    const t = settings.split.reduce((n, b) => n + num(f.elements['pct_' + b.id].value), 0);
    const p = f.querySelector('.tx-pct strong'); if (p) p.textContent = r2(t) + '%';
  });
  root.addEventListener('submit', async (ev) => {
    const f = ev.target.closest('[data-tx-form]'); if (!f) return;
    ev.preventDefault(); if (busy || !f.reportValidity()) return;
    const btn = f.querySelector('[type="submit"]'), kind = f.dataset.txForm;
    if (kind === 'exclude') {
      const key = f.dataset.key, e = build({ raw, exclusions, expenses, settings, today: ymd(new Date()) }).all.find((z) => z.key === key);
      const reason = f.elements.reason.value;
      if (!e || !REASON_LABEL[reason]) return say('Pick why this sale is left out.');
      busy = true; btn.disabled = true;
      const { data, error } = await PA.db.from('cc_sale_exclusions').insert({ sale_key: key, reason, note: f.elements.note.value.trim() || null, amount: e.received, sale_day: e.day }).select('*');
      busy = false; btn.disabled = false;
      if (error || !data?.length) return say('Could not leave it out: ' + (error?.message || 'no change was made'));
      exclusions = [...exclusions, data[0]]; draw(); say('Left out: ' + REASON_LABEL[reason] + '.');
      return;
    }
    if (kind === 'expense' || kind === 'miles') {
      const miles = kind === 'miles' ? r2(f.elements.miles.value) : null;
      const row = kind === 'miles'
        ? { amount: r2(miles * settings.mileRate), category: 'mileage', miles, spent_on: f.elements.spent_on.value, vendor: null, note: (f.elements.note.value.trim() + ' (' + miles + ' mi × $' + settings.mileRate + ')').slice(0, 500) }
        : { amount: r2(f.elements.amount.value), category: f.elements.category.value, spent_on: f.elements.spent_on.value, vendor: f.elements.vendor.value.trim() || null, note: f.elements.note.value.trim() || null };
      if (!(row.amount > 0) || !CAT_LABEL[row.category] || !/^\d{4}-\d{2}-\d{2}$/.test(row.spent_on)) return say('Check the amount, type and date.');
      busy = true; btn.disabled = true;
      const { data, error } = await PA.db.from('cc_expenses').insert(row).select('*');
      busy = false; btn.disabled = false;
      if (error || !data?.length) return say('Could not save: ' + (error?.message || 'no change was made'));
      expenses = [{ ...row, ...data[0] }, ...expenses].sort((a, b) => String(b.spent_on).localeCompare(String(a.spent_on)));
      draw(); say(kind === 'miles' ? miles + ' miles saved as ' + usd(row.amount) + '.' : 'Expense saved.');
      return;
    }
    const next = normalize({
      setAsidePct: f.elements.setAsidePct.value, clothingRate: f.elements.clothingRate.value, fullRate: f.elements.fullRate.value,
      clothingLimit: f.elements.clothingLimit.value, noTaxMethod: f.elements.noTaxMethod.value, mileRate: f.elements.mileRate.value,
      split: settings.split.map((b) => ({ id: b.id, name: f.elements['name_' + b.id].value.trim(), pct: f.elements['pct_' + b.id].value })),
    });
    if (splitTotal(next) !== 100) return say('Your Friday split must add up to 100%. Right now it is ' + splitTotal(next) + '%.');
    busy = true; btn.disabled = true;
    const { error } = await PA.db.from('cc_pricing').upsert({ key: 'tax', value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    busy = false; btn.disabled = false;
    if (error) return say('Could not save: ' + error.message);
    settings = next; draw(); say('Saved.');
  });
  draw(); load();
}
window.PersenTax = { DEFAULTS, CATEGORIES, REASONS, normalize, lineRate, saleRate, saleEntries, withTax, quarterOf, quarters, months, yearSummary, weekEnding, moneyDay, splitAmounts, build, mount };
})();
