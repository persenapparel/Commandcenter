// Reports math for Command Center > Reports (Jan 1 2027).
// Pure functions only: no database, no page. The Reports page (reports.js) loads the rows and
// calls these. Unit tests: tests/reports-core.test.mjs
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PersenReportsCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const cents = n => Math.round(num(n) * 100) / 100;
  const low = v => String(v || '').trim().toLowerCase();
  const ms = v => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : NaN; };
  // A date-only string ("2026-12-23") means that calendar day at local noon, so time zones never move it.
  const dayMs = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(v + 'T12:00:00').getTime() : ms(v);
  const pad = n => String(n).padStart(2, '0');
  const ymd = t => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

  // ---------- date ranges ----------
  const PRESETS = [
    ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['month', 'This month'],
    ['last-month', 'Last month'], ['quarter', 'This quarter'], ['ytd', 'This year'], ['last-year', 'Last year'], ['all', 'All time']
  ];
  function presetRange(key, now = Date.now()) {
    const today = startOfDay(now), end = today + DAY, d = new Date(today);
    const label = (PRESETS.find(p => p[0] === key) || [, 'Custom'])[1];
    const r = (from, to) => ({ key, label, from, to });
    if (key === '7d') return r(end - 7 * DAY, end);
    if (key === '30d') return r(end - 30 * DAY, end);
    if (key === '90d') return r(end - 90 * DAY, end);
    if (key === 'month') return r(new Date(d.getFullYear(), d.getMonth(), 1).getTime(), end);
    if (key === 'last-month') return r(new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), new Date(d.getFullYear(), d.getMonth(), 1).getTime());
    if (key === 'quarter') return r(new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1).getTime(), end);
    if (key === 'ytd') return r(new Date(d.getFullYear(), 0, 1).getTime(), end);
    if (key === 'last-year') return r(new Date(d.getFullYear() - 1, 0, 1).getTime(), new Date(d.getFullYear(), 0, 1).getTime());
    return r(new Date(2024, 0, 1).getTime(), end);
  }
  function customRange(fromYmd, toYmd) {
    const from = new Date(fromYmd + 'T00:00:00').getTime(), to = new Date(toYmd + 'T00:00:00').getTime() + DAY;
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return null;
    return { key: 'custom', label: fromYmd + ' to ' + toYmd, from, to };
  }
  // The same length of time just before the range, for "vs previous" numbers.
  const previousRange = r => ({ key: 'prev', label: 'previous period', from: r.from - (r.to - r.from), to: r.from });
  const inRange = (t, r) => Number.isFinite(t) && t >= r.from && t < r.to;

  function bucketOf(t, group) {
    const d = new Date(t);
    if (group === 'month') return d.getFullYear() + '-' + pad(d.getMonth() + 1);
    if (group === 'week') { const s = startOfDay(t) - ((d.getDay() + 6) % 7) * DAY; return 'Wk of ' + ymd(s); }
    return ymd(t);
  }
  // Every bucket in the range, in order, so empty days still show as zero.
  function buckets(r, group) {
    const out = [], seen = new Set();
    const step = group === 'month' ? 27 * DAY : group === 'week' ? DAY : DAY;
    const last = Math.min(r.to, r.from + 800 * DAY);
    for (let t = startOfDay(r.from); t < last; t += step) {
      const k = bucketOf(t + 12 * 3600000, group);
      if (!seen.has(k)) { seen.add(k); out.push(k); }
    }
    return out;
  }
  function autoGroup(r) { const days = (r.to - r.from) / DAY; return days <= 45 ? 'day' : days <= 200 ? 'week' : 'month'; }

  // ---------- what kind of thing was sold ----------
  const TYPES = [
    ['Hoodies', /hood/], ['Zip-ups', /\bzip/], ['Crewnecks', /crew ?neck|sweatshirt|\bcrew\b/], ['Long sleeves', /long ?sleeve|\bls\b/],
    ['Tanks', /tank/], ['Polos', /polo/], ['Jerseys', /jersey/], ['Hats', /\bhat|cap\b|beanie|trucker/], ['Sweatpants', /sweatpant|jogger|shorts/],
    ['Jackets', /jacket|quarter ?zip|1\/4 zip/], ['Bags & towels', /tote|bag|towel|blanket/], ['Business cards', /business card/],
    ['Signs & banners', /sign|banner|yard|decal|sticker/], ['Patches & embroidery', /patch|embroider/], ['Web design', /web ?site|web design|hosting/],
    ['T-shirts', /t-?shirt|\btee|\bshirt/], ['Fees & extras', /fee|rush|setup|shipping|delivery|tip|extra|upcharge/]
  ];
  function productType(name) { const s = low(name); for (const [t, re] of TYPES) if (re.test(s)) return t; return 'Other'; }

  // ---------- Long Island towns (for "sales by town", from the customer's address) ----------
  const TOWNS = ['Port Jefferson Station','Port Jefferson','Mount Sinai','Miller Place','Rocky Point','Shoreham','Wading River','Sound Beach','Ridge','Coram','Middle Island',
    'Selden','Centereach','Lake Grove','Stony Brook','Setauket','East Setauket','Smithtown','St. James','Saint James','Kings Park','Commack','Hauppauge','Nesconset',
    'Ronkonkoma','Lake Ronkonkoma','Holbrook','Holtsville','Medford','Farmingville','Patchogue','East Patchogue','Bellport','Shirley','Mastic Beach','Mastic',
    'Manorville','Riverhead','Calverton','Yaphank','Bohemia','Sayville','Bayport','Blue Point','Oakdale','Islip','East Islip','Central Islip','Bay Shore','Brentwood',
    'Deer Park','Babylon','West Babylon','Lindenhurst','Amityville','Copiague','Huntington Station','Huntington','Northport','East Northport','Greenlawn','Centerport',
    'Cold Spring Harbor','Melville','Dix Hills','Elwood','Massapequa','Farmingdale','Bethpage','Levittown','Hicksville','Syosset','Plainview','Oyster Bay',
    'Glen Cove','Garden City','Hempstead','Freeport','Merrick','Bellmore','Wantagh','Seaford','Long Beach','Rockville Centre','Valley Stream','Mineola',
    'Westbury','Great Neck','Manhasset','Port Washington','Southampton','East Hampton','Hampton Bays','Westhampton','Mattituck','Southold','Greenport','Montauk'];
  const TOWN_RE = TOWNS.slice().sort((a, b) => b.length - a.length).map(t => [t === 'Saint James' ? 'St. James' : t === 'Lake Ronkonkoma' ? 'Ronkonkoma' : t, new RegExp('\\b' + t.replace(/[.]/g, '\\.?').replace(/ /g, '\\s+') + '\\b', 'i')]);
  function townOf(text) { const s = String(text || ''); if (!s.trim()) return ''; for (const [t, re] of TOWN_RE) if (re.test(s)) return t; return ''; }
  function townFromPath(path) {
    const m = /^\/(?:es\/)?areas\/([a-z0-9-]+)/.exec(String(path || ''));
    if (!m) return '';
    const slug = m[1];
    return TOWNS.find(t => t.toLowerCase().replace(/[.]/g, '').replace(/\s+/g, '-') === slug) || slug.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  }

  // ---------- quotes: kind and where they came from ----------
  function summaryOf(q) { const d = q && q.design_summary; return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; }
  const KIND_LABELS = { shop_order: 'Shop order', group_order: 'Group order', kit_order: 'Kit order', reorder: 'Reorder', web_design_quote: 'Web design', spirit_store: 'Spirit store' };
  function quoteKind(q) {
    const k = summaryOf(q).kind; if (KIND_LABELS[k]) return KIND_LABELS[k];
    const c = low(q && q.category);
    if (/web design/.test(c)) return 'Web design';
    if (/jersey/.test(c)) return 'Jerseys';
    if (/reorder/.test(c)) return 'Reorder';
    if (/shop/.test(c)) return 'Shop order';
    return 'Custom design';
  }
  const SEARCH = /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|search\.brave|startpage)\./;
  const SOCIAL = /(^|\.)(instagram|facebook|fb|tiktok|t|x|twitter|threads|pinterest|linkedin|youtube|nextdoor)\.(com|co|net)$/;
  const SERVICE_PAGES = /^\/(es\/)?(custom-t-shirts|custom-hoodies|custom-hats|sports|business|business-cards|signs-and-banners|web-design|screen-printing-alternative)(\/|$)/;
  // Source of a visit from its first page and where it came from. Used for quotes and for site visits.
  function sourceOf({ landing, referrer, utm_source, utm_medium } = {}) {
    const ref = low(referrer), l = String(landing || '');
    if (utm_source) return /cpc|paid|ads?$/.test(low(utm_medium)) ? 'Paid ad' : 'Campaign link';
    if (/^\/(es\/)?areas\//.test(l)) return SEARCH.test(ref) ? 'Search → town page' : 'Town page';
    if (SERVICE_PAGES.test(l)) return SEARCH.test(ref) ? 'Search → service page' : 'Service page';
    if (SEARCH.test(ref)) return 'Search (Google, Bing…)';
    if (SOCIAL.test(ref)) return 'Social media';
    if (ref && !/soundsideprintco\.com$|persenapparel\.com$/.test(ref)) return 'Other website';
    if (/^\/es(\/|$)/.test(l)) return 'Spanish pages';
    return 'Direct or unknown';
  }
  function quoteSource(q) {
    const a = summaryOf(q).attribution;
    if (!a || typeof a !== 'object') return { source: 'Not recorded', landing: '', town: '' };
    const landing = String(a.landing || a.landing_path || '');
    return { source: sourceOf({ landing, referrer: a.referrer || a.referrer_host, utm_source: a.utm_source, utm_medium: a.utm_medium }), landing, town: townFromPath(landing) };
  }

  // ---------- money ----------
  function isSale(inv, includeDrafts = true) {
    if (!inv || inv.document_type === 'Estimate' || inv.status === 'Void') return false;
    return includeDrafts || inv.status !== 'Draft';
  }
  function paidOn(inv, payments) { return payments.filter(p => p.invoice_id === inv.id).reduce((a, p) => a + num(p.amount), 0); }
  function balance(inv, payments, writeoffs = []) {
    const off = writeoffs.filter(w => w.invoice_id === inv.id).reduce((a, w) => a + num(w.amount), 0) + num(inv.written_off);
    return Math.max(0, cents(num(inv.total) - off - paidOn(inv, payments)));
  }
  const custKey = x => x.contact_id ? 'c:' + x.contact_id : low(x.customer_email || x.email) ? 'e:' + low(x.customer_email || x.email) : 'n:' + low(x.customer_name || x.name || 'Unknown');

  // Build one joined picture of the business for a date range. data = rows from the database.
  function build(data, range, opts = {}) {
    const includeDrafts = opts.includeDrafts !== false;
    const group = opts.group || autoGroup(range);
    const invoicesAll = (data.invoices || []).filter(i => isSale(i, includeDrafts));
    const payments = data.payments || [], orderPayments = data.orderPayments || [], tips = data.tips || [], writeoffs = data.writeoffs || [];
    const contacts = data.contacts || [], byContact = new Map(contacts.map(c => [c.id, c]));
    const contactByEmail = new Map(contacts.filter(c => c.email).map(c => [low(c.email), c]));
    const contactFor = x => byContact.get(x.contact_id) || contactByEmail.get(low(x.customer_email || x.email)) || null;
    const jobCosts = data.jobCosts || {};
    const invoices = invoicesAll.filter(i => inRange(ms(i.created_at), range));

    // sales over time
    const keys = buckets(range, group), series = new Map(keys.map(k => [k, { bucket: k, invoiced: 0, collected: 0, orders: 0 }]));
    const slot = t => { const k = bucketOf(t, group); if (!series.has(k)) series.set(k, { bucket: k, invoiced: 0, collected: 0, orders: 0 }); return series.get(k); };
    for (const i of invoices) { const s = slot(ms(i.created_at)); s.invoiced += num(i.total); s.orders += 1; }
    const collectedRows = payments.map(p => ({ t: dayMs(p.received_on || p.created_at), amount: num(p.amount) }))
      .concat(orderPayments.map(p => ({ t: dayMs(p.received_on || p.created_at), amount: num(p.amount) })))
      .filter(p => inRange(p.t, range));
    for (const p of collectedRows) slot(p.t).collected += p.amount;
    const tipTotal = tips.filter(t => inRange(dayMs(t.received_on || t.recorded_at), range)).reduce((a, t) => a + num(t.amount), 0);
    const overTime = [...series.values()].map(s => ({ ...s, invoiced: cents(s.invoiced), collected: cents(s.collected) }));

    // products
    const items = new Map(), types = new Map();
    for (const i of invoices) for (const li of Array.isArray(i.line_items) ? i.line_items : []) {
      const name = String(li.name || li.description || 'Item').trim().slice(0, 80) || 'Item', q = num(li.quantity) || 0, rev = q * num(li.unit_price);
      const type = productType(name + ' ' + (li.description || ''));
      const it = items.get(low(name)) || { name, type, qty: 0, revenue: 0, invoices: new Set() };
      it.qty += q; it.revenue += rev; it.invoices.add(i.id); items.set(low(name), it);
      const ty = types.get(type) || { type, qty: 0, revenue: 0, invoices: new Set() };
      ty.qty += q; ty.revenue += rev; ty.invoices.add(i.id); types.set(type, ty);
    }
    const fin = m => [...m.values()].map(x => ({ ...x, revenue: cents(x.revenue), invoices: x.invoices.size })).sort((a, b) => b.revenue - a.revenue);

    // customers (all-time history so we know who is new and who is coming back)
    const firstSeen = new Map(), allCount = new Map();
    for (const i of invoicesAll) { const k = custKey(i), t = ms(i.created_at); allCount.set(k, (allCount.get(k) || 0) + 1); if (!firstSeen.has(k) || t < firstSeen.get(k)) firstSeen.set(k, t); }
    const customers = new Map();
    for (const i of invoices) {
      const k = custKey(i), c = contactFor(i);
      const row = customers.get(k) || { key: k, name: (c && c.full_name) || i.customer_name || i.customer_email || 'Unknown', organization: (c && c.organization) || i.customer_organization || '', email: low((c && c.email) || i.customer_email), town: townOf(c && c.address), orders: 0, revenue: 0, paid: 0, balance: 0, last: 0, lifetimeOrders: allCount.get(k) || 0, firstOrder: firstSeen.get(k) || 0 };
      row.orders += 1; row.revenue += num(i.total); row.paid += paidOn(i, payments); row.balance += balance(i, payments, writeoffs); row.last = Math.max(row.last, ms(i.created_at));
      customers.set(k, row);
    }
    const customerRows = [...customers.values()].map(c => ({ ...c, revenue: cents(c.revenue), paid: cents(c.paid), balance: cents(c.balance), returning: c.firstOrder < range.from || c.lifetimeOrders > c.orders, repeat: c.lifetimeOrders >= 2 })).sort((a, b) => b.revenue - a.revenue);
    const newCustomers = customerRows.filter(c => !c.returning).length, returningCustomers = customerRows.length - newCustomers;

    // towns
    const towns = new Map();
    for (const c of customerRows) { const t = c.town || 'Unknown (no address)'; const r = towns.get(t) || { town: t, customers: 0, orders: 0, revenue: 0 }; r.customers += 1; r.orders += c.orders; r.revenue += c.revenue; towns.set(t, r); }
    const townRows = [...towns.values()].map(t => ({ ...t, revenue: cents(t.revenue) })).sort((a, b) => (a.town.startsWith('Unknown') ? 1 : 0) - (b.town.startsWith('Unknown') ? 1 : 0) || b.revenue - a.revenue);

    // balances owed (all open invoices, not only this range) and aging
    const now = opts.now || Date.now();
    const open = invoicesAll.filter(i => i.status !== 'Draft' || includeDrafts).map(i => ({ inv: i, bal: balance(i, payments, writeoffs) })).filter(x => x.bal > 0);
    const aging = [['0–30 days', 0, 30], ['31–60 days', 31, 60], ['61–90 days', 61, 90], ['Over 90 days', 91, 1e9]].map(([label, a, b]) => {
      const rows = open.filter(x => { const d = Math.floor((now - ms(x.inv.due_date || x.inv.created_at)) / DAY); return d >= a && d <= b || (a === 0 && d < 0); });
      return { label, invoices: rows.length, amount: cents(rows.reduce((s, x) => s + x.bal, 0)) };
    });
    const owedRows = open.map(({ inv, bal }) => ({ number: inv.invoice_number || '', customer: inv.customer_name || inv.customer_email || 'Unknown', status: inv.status, created: ymd(ms(inv.created_at)), due: inv.due_date || '', total: cents(inv.total), balance: bal, days: Math.max(0, Math.floor((now - ms(inv.due_date || inv.created_at)) / DAY)) })).sort((a, b) => b.days - a.days);

    // profit where the job cost is known (Pricing > job costs), and expenses logged in Money
    const costed = invoices.filter(i => jobCosts[i.id] != null);
    const costedRevenue = costed.reduce((a, i) => a + num(i.total) - num(i.tax_amount), 0), costedCost = costed.reduce((a, i) => a + num(jobCosts[i.id]), 0);
    const expenses = (data.expenses || []).filter(e => inRange(dayMs(e.spent_on || e.created_at), range));
    const expenseTotal = expenses.reduce((a, e) => a + num(e.amount), 0);
    const expenseByCat = [...expenses.reduce((m, e) => m.set(e.category || 'Other', (m.get(e.category || 'Other') || 0) + num(e.amount)), new Map())].map(([category, amount]) => ({ category, amount: cents(amount) })).sort((a, b) => b.amount - a.amount);

    const invoiced = invoices.reduce((a, i) => a + num(i.total), 0), collected = collectedRows.reduce((a, p) => a + p.amount, 0);
    const totals = {
      invoiced: cents(invoiced), collected: cents(collected), tips: cents(tipTotal), orders: invoices.length,
      aov: invoices.length ? cents(invoiced / invoices.length) : 0, units: fin(types).reduce((a, t) => a + t.qty, 0),
      customers: customerRows.length, newCustomers, returningCustomers,
      repeatRate: customerRows.length ? Math.round(100 * returningCustomers / customerRows.length) : 0,
      owed: cents(open.reduce((a, x) => a + x.bal, 0)), owedInvoices: open.length,
      costedJobs: costed.length, costedRevenue: cents(costedRevenue), costedCost: cents(costedCost), grossProfit: cents(costedRevenue - costedCost),
      margin: costedRevenue > 0 ? Math.round(100 * (costedRevenue - costedCost) / costedRevenue) : null,
      expenses: cents(expenseTotal), netAfterExpenses: cents(collected - expenseTotal)
    };
    return { range, group, totals, overTime, items: fin(items), types: fin(types), customers: customerRows, towns: townRows, aging, owed: owedRows, expensesByCategory: expenseByCat };
  }

  // ---------- quote funnel: visit → quote started → quote sent → invoiced → paid ----------
  // A quote counts as invoiced when an invoice for the same customer (contact, email, or the website
  // order tag) was made within 90 days after it. It counts as paid when that invoice has no balance left.
  function funnel(data, range, traffic) {
    const quotes = (data.quotes || []).filter(q => inRange(ms(q.created_at), range));
    const invoices = (data.invoices || []).filter(i => i.document_type !== 'Estimate' && i.status !== 'Void');
    const payments = data.payments || [], writeoffs = data.writeoffs || [];
    const matchInvoice = q => {
      const tag = String(q.id || '').slice(0, 8), email = low(q.email), t = ms(q.created_at);
      return invoices.filter(i => {
        const it = ms(i.created_at);
        if (tag && String(i.public_notes || '').includes(tag)) return true;
        return email && low(i.customer_email) === email && it >= t - DAY && it <= t + 90 * DAY;
      }).sort((a, b) => ms(a.created_at) - ms(b.created_at))[0] || null;
    };
    const rows = quotes.map(q => {
      const inv = matchInvoice(q), src = quoteSource(q);
      const paid = !!inv && (inv.status === 'Paid' || balance(inv, payments, writeoffs) === 0);
      return { id: q.id, created: ymd(ms(q.created_at)), name: q.name || q.email || 'Unknown', kind: quoteKind(q), status: q.status || '', source: src.source, landing: src.landing, town: src.town, invoiced: !!inv, paid, revenue: inv ? cents(inv.total) : 0, invoice: inv ? inv.invoice_number || '' : '' };
    });
    const t = traffic && traffic.totals ? traffic.totals : null;
    const steps = [
      { step: 'Site visits', count: t ? num(t.sessions) : null },
      { step: 'Started a quote', count: t ? num(t.sessions_with_quote_start) : null },
      { step: 'Sent a quote or order', count: rows.length },
      { step: 'Got an invoice', count: rows.filter(r => r.invoiced).length },
      { step: 'Paid', count: rows.filter(r => r.paid).length }
    ];
    for (let i = 0; i < steps.length; i++) {
      const prev = steps.slice(0, i).reverse().find(s => s.count != null && s.count > 0);
      steps[i].fromPrevious = steps[i].count != null && prev ? Math.round(100 * steps[i].count / prev.count) : null;
    }
    const first = steps.find(s => s.count != null && s.count > 0);
    const overall = first && steps[4].count != null ? Math.round(1000 * steps[4].count / first.count) / 10 : null;
    const group = key => [...rows.reduce((m, r) => { const g = m.get(r[key]) || { [key]: r[key], quotes: 0, invoiced: 0, paid: 0, revenue: 0 }; g.quotes++; if (r.invoiced) g.invoiced++; if (r.paid) { g.paid++; g.revenue += r.revenue; } return m.set(r[key], g); }, new Map()).values()]
      .map(g => ({ ...g, revenue: cents(g.revenue), closeRate: g.quotes ? Math.round(100 * g.paid / g.quotes) : 0 })).sort((a, b) => b.quotes - a.quotes);
    const avgDays = (() => { const d = rows.filter(r => r.invoiced).map(r => { const q = quotes.find(x => x.id === r.id), i = matchInvoice(q); return (ms(i.created_at) - ms(q.created_at)) / DAY; }); return d.length ? Math.round(10 * d.reduce((a, b) => a + b, 0) / d.length) / 10 : null; })();
    return { steps, overall, rows, byKind: group('kind'), bySource: group('source'), byTown: group('town').filter(g => g.town), avgDaysToInvoice: avgDays };
  }

  // ---------- site traffic ----------
  // Same shape as the database summary cc_site_traffic(), built from raw events. Used before the
  // Jan 1 traffic update is applied (old events only have page, type and visit id).
  function trafficFromEvents(events, range) {
    const ev = (events || []).filter(e => inRange(ms(e.occurred_at), range)).sort((a, b) => ms(a.occurred_at) - ms(b.occurred_at));
    const sessions = new Map();
    for (const e of ev) if (!sessions.has(e.session_id)) sessions.set(e.session_id, e);
    const count = (arr, f) => [...arr.reduce((m, x) => { const k = f(x); return m.set(k, (m.get(k) || 0) + 1); }, new Map())];
    const sessOf = (arr, f) => [...arr.reduce((m, x) => { const k = f(x); if (!m.has(k)) m.set(k, new Set()); m.get(k).add(x.session_id); return m; }, new Map())].map(([k, s]) => [k, s.size]);
    const views = ev.filter(e => e.event_type === 'page_view');
    const sent = new Set(ev.filter(e => ['quote_sent', 'web_design_quote_sent', 'order_sent'].includes(e.event_type)).map(e => e.session_id));
    const daily = new Map();
    for (const e of ev) {
      const k = ymd(ms(e.occurred_at)); const d = daily.get(k) || { day: k, page_views: 0, s: new Set(), quote_started: 0, quote_sent: 0 };
      if (e.event_type === 'page_view') d.page_views++;
      if (e.event_type === 'quote_started') d.quote_started++;
      if (['quote_sent', 'web_design_quote_sent', 'order_sent'].includes(e.event_type)) d.quote_sent++;
      d.s.add(e.session_id); daily.set(k, d);
    }
    const firsts = [...sessions.values()];
    return {
      from: range.from, to: range.to, fromEvents: true,
      totals: { events: ev.length, page_views: views.length, sessions: sessions.size, sessions_with_quote_start: new Set(ev.filter(e => e.event_type === 'quote_started').map(e => e.session_id)).size, sessions_with_quote_sent: sent.size },
      daily: [...daily.values()].map(d => ({ day: d.day, page_views: d.page_views, sessions: d.s.size, quote_started: d.quote_started, quote_sent: d.quote_sent })).sort((a, b) => a.day < b.day ? -1 : 1),
      events: sessOf(ev, e => e.event_type).map(([type, s]) => ({ type, count: ev.filter(e => e.event_type === type).length, sessions: s })).sort((a, b) => b.count - a.count),
      pages: sessOf(views, e => e.page_path).map(([path, s]) => ({ path, views: views.filter(e => e.page_path === path).length, sessions: s })).sort((a, b) => b.views - a.views).slice(0, 100),
      landings: count(firsts, e => e.landing_path || e.page_path).map(([path, sessions]) => ({ path, sessions })).sort((a, b) => b.sessions - a.sessions).slice(0, 100),
      referrers: count(firsts, e => e.referrer_host || '(direct)').map(([host, sessions]) => ({ host, sessions })).sort((a, b) => b.sessions - a.sessions),
      campaigns: count(firsts.filter(e => e.utm_source), e => [e.utm_source, e.utm_medium || '', e.utm_campaign || ''].join('|')).map(([k, sessions]) => { const [source, medium, campaign] = k.split('|'); return { source, medium: medium || null, campaign: campaign || null, sessions }; }),
      devices: count(firsts, e => e.device || 'unknown').map(([device, sessions]) => ({ device, sessions })),
      langs: count(firsts, e => e.lang || 'unknown').map(([lang, sessions]) => ({ lang, sessions })),
      labels: [],
      quote_pages: count(firsts.filter(e => sent.has(e.session_id)), e => e.landing_path || e.page_path).map(([landing, sessions]) => ({ landing, sessions }))
    };
  }
  // Group visits by source (search, town page, social...) from the landing page and referrer lists.
  function trafficSources(traffic) {
    if (!traffic) return [];
    const m = new Map();
    const add = (k, n) => m.set(k, (m.get(k) || 0) + n);
    if (traffic.fromEvents || !(traffic.referrers || []).some(r => r.host !== '(direct)')) {
      for (const l of traffic.landings || []) add(sourceOf({ landing: l.path }), num(l.sessions));
    } else {
      for (const r of traffic.referrers || []) add(r.host === '(direct)' ? 'Direct or unknown' : sourceOf({ referrer: r.host }), num(r.sessions));
    }
    return [...m].map(([source, sessions]) => ({ source, sessions })).sort((a, b) => b.sessions - a.sessions);
  }
  function townPages(traffic) {
    return (traffic && traffic.landings || []).map(l => ({ town: townFromPath(l.path), path: l.path, sessions: num(l.sessions) })).filter(x => x.town).sort((a, b) => b.sessions - a.sessions);
  }

  // ---------- CSV ----------
  function toCSV(rows, columns) {
    const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [columns.map(c => cell(c.label)).join(','), ...rows.map(r => columns.map(c => cell(typeof c.value === 'function' ? c.value(r) : r[c.key])).join(','))].join('\r\n') + '\r\n';
  }
  const change = (now, before) => before > 0 ? Math.round(100 * (now - before) / before) : now > 0 ? null : 0;

  return Object.freeze({ PRESETS, presetRange, customRange, previousRange, inRange, bucketOf, buckets, autoGroup, productType, TOWNS, townOf, townFromPath, quoteKind, sourceOf, quoteSource, isSale, balance, build, funnel, trafficFromEvents, trafficSources, townPages, toCSV, change, ymd });
});
