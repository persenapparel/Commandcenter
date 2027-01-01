// Command Center > Reports (Jan 1 2027): sales, products, customers, towns, the quote funnel,
// where quotes come from, site traffic, money owed and profit. Read-only: this page never writes.
// Math lives in reports-core.js (unit tested). Site traffic uses the owner-only database summary
// cc_site_traffic() when it exists, and falls back to the raw page-view events before that.
window.PersenReports = (() => {
  'use strict';
  const C = () => window.PersenReportsCore;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usd0 = n => '$' + Math.round(Number(n || 0)).toLocaleString('en-US');
  const int = n => Number(n || 0).toLocaleString('en-US');
  const pct = n => n == null ? '—' : n + '%';
  const TABS = [['summary', 'Summary'], ['sales', 'Sales'], ['products', 'Products'], ['customers', 'Customers'], ['towns', 'Towns'], ['quotes', 'Quotes & funnel'], ['traffic', 'Site traffic'], ['owed', 'Owed & profit']];
  const KEY = 'cc_reports_v1';
  let state = Object.assign({ tab: 'summary', preset: '30d', from: '', to: '', group: 'auto', drafts: true }, (() => { try { return JSON.parse(sessionStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } })());
  let chartW = 720, rows = null, issues = {}, traffic = new Map(), trafficMode = '', tables = {}, loading = false;
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ tab: state.tab, preset: state.preset, from: state.from, to: state.to, group: state.group, drafts: state.drafts })); } catch (_) {} };

  // ---------- loading (own queries, paged, so reports are not cut at the 300 most recent rows) ----------
  async function all(table, select, order, filter) {
    const out = [];
    for (let page = 0; page < 20; page++) {
      let q = PA.db.from(table).select(select);
      if (filter) q = filter(q);
      if (order) q = q.order(order, { ascending: false });
      const r = await q.range(page * 1000, page * 1000 + 999);
      if (r.error) throw r.error;
      out.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    return out;
  }
  const missing = e => /does not exist|schema cache|PGRST20[25]|42P01|42883|Could not find/i.test(String(e?.message || e) + ' ' + (e?.code || ''));
  async function safe(key, label, fn, fallback) { try { return await fn(); } catch (e) { if (!missing(e)) issues[key] = label; return fallback; } }
  async function load() {
    issues = {};
    const [invoices, payments, orderPayments, quotes, contacts, expenses, tips, writeoffs, pricing] = await Promise.all([
      safe('invoices', 'Invoices', () => all('business_invoices', 'id,invoice_number,customer_name,customer_email,customer_organization,contact_id,line_items,subtotal,tax_amount,total,status,document_type,due_date,created_at,public_notes', 'created_at'), []),
      safe('payments', 'Invoice payments', () => all('invoice_payments', 'id,invoice_id,amount,method,received_on,created_at', 'received_on'), []),
      safe('orderPayments', 'Order payments', () => all('customer_order_payments', 'id,order_id,amount,method,received_on,created_at', 'received_on'), []),
      safe('quotes', 'Quote requests', () => all('quote_requests', 'id,name,email,category,quantity,status,created_at,design_summary', 'created_at'), []),
      safe('contacts', 'Customers', () => all('customer_contacts', 'id,full_name,email,organization,address,created_at', 'created_at'), []),
      safe('expenses', 'Expenses', () => all('cc_expenses', 'id,amount,category,vendor,spent_on,created_at', 'spent_on'), []),
      safe('tips', 'Tips', () => all('cc_invoice_tips', 'invoice_id,amount,received_on,recorded_at', 'recorded_at'), []),
      safe('writeoffs', 'Settled orders', () => all('cc_invoice_writeoffs', 'invoice_id,amount,settled_on', 'settled_on'), []),
      safe('pricing', 'Job costs', () => all('cc_pricing', 'key,value', null, q => q.eq('key', 'job_costs')), [])
    ]);
    const jc = (pricing[0] && pricing[0].value) || {};
    rows = { invoices, payments, orderPayments, quotes, contacts, expenses, tips, writeoffs, jobCosts: typeof jc === 'object' ? jc : {} };
  }
  async function loadTraffic(r) {
    const k = r.from + '-' + r.to;
    if (traffic.has(k)) return traffic.get(k);
    let t = null;
    try {
      const res = await PA.db.rpc('cc_site_traffic', { p_from: new Date(r.from).toISOString(), p_to: new Date(Math.min(r.to, r.from + 799 * 86400000)).toISOString() });
      if (res.error || !res.data || !res.data.totals) throw res.error || new Error('does not exist');
      t = res.data; trafficMode = 'detail';
    } catch (e) {
      if (!missing(e)) { issues.traffic = 'Site traffic'; }
      const ev = await safe('traffic', 'Site traffic', () => all('site_analytics_events', '*', 'occurred_at', q => q.gte('occurred_at', new Date(r.from).toISOString()).lt('occurred_at', new Date(r.to).toISOString())), []);
      t = C().trafficFromEvents(ev, r); trafficMode = 'basic';
    }
    traffic.set(k, t);
    return t;
  }

  // ---------- small drawing helpers ----------
  function range() {
    if (state.preset === 'custom' && state.from && state.to) { const r = C().customRange(state.from, state.to); if (r) return r; }
    return C().presetRange(state.preset === 'custom' ? '30d' : state.preset);
  }
  const groupFor = r => state.group === 'auto' ? C().autoGroup(r) : state.group;
  function delta(now, before, money) {
    const c = C().change(now, before);
    if (c == null) return `<small class="rp-delta up">new vs ${money ? usd0(before) : int(before)}</small>`;
    if (c === 0) return `<small class="rp-delta">same as before</small>`;
    return `<small class="rp-delta ${c > 0 ? 'up' : 'down'}" title="Before: ${money ? usd(before) : int(before)}"><span aria-hidden="true">${c > 0 ? '▲' : '▼'}</span> ${Math.abs(c)}% vs previous</small>`;
  }
  const tile = (label, value, sub = '', go = '') => `<div class="rp-tile"${go ? ` data-rp-tab="${go}" role="button" tabindex="0"` : ''}><span>${esc(label)}</span><strong>${value}</strong>${sub}</div>`;
  // Column chart with a hover tip on each column. Single series, navy. The table below it has the numbers.
  function columns(data, key, fmt, label) {
    if (!data.length) return '<p class="owner-mini">Nothing in this range.</p>';
    const max = Math.max(1, ...data.map(d => Number(d[key]) || 0)), W = chartW, H = chartW < 500 ? 170 : 190, pad = 44, bw = (W - pad) / data.length, gap = Math.min(4, bw * 0.25);
    const ticks = [0, 0.5, 1].map(f => ({ y: H - 22 - f * (H - 40), v: max * f }));
    const every = Math.ceil(data.length / (W < 500 ? 4 : 8));
    return `<figure class="rp-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}" preserveAspectRatio="none">${ticks.map(t => `<line x1="${pad}" x2="${W}" y1="${t.y}" y2="${t.y}" class="rp-grid"/><text x="${pad - 4}" y="${t.y + 4}" class="rp-axis" text-anchor="end">${esc(fmt(t.v, true))}</text>`).join('')}${data.map((d, i) => {
      const v = Number(d[key]) || 0, h = v ? Math.max(2, (v / max) * (H - 40)) : 0, x = pad + i * bw + gap / 2, y = H - 22 - h;
      return `<g class="rp-col" data-tip="${esc(d.bucket || d.label)}: ${esc(fmt(v))}"><rect x="${pad + i * bw}" y="0" width="${bw}" height="${H - 22}" class="rp-hit"/>${h ? `<path d="M${x},${H - 22}V${y + Math.min(4, h)}q0,-${Math.min(4, h)} ${Math.min(4, (bw - gap) / 2)},-${Math.min(4, h)}H${x + bw - gap - Math.min(4, (bw - gap) / 2)}q${Math.min(4, (bw - gap) / 2)},0 ${Math.min(4, (bw - gap) / 2)},${Math.min(4, h)}V${H - 22}Z" class="rp-bar"/>` : ''}${i % every === 0 ? `<text x="${x + (bw - gap) / 2}" y="${H - 6}" class="rp-axis" text-anchor="middle">${esc(String(d.bucket || d.label).replace(/^Wk of \d{4}-/, '').replace(/^\d{4}-(\d{2}-\d{2})$/, '$1'))}</text>` : ''}</g>`;
    }).join('')}</svg></figure>`;
  }
  function ranked(list, key, valKey, fmt, max = 10) {
    const top = list.slice(0, max), m = Math.max(1, ...top.map(x => Number(x[valKey]) || 0));
    return top.length ? `<div class="rp-ranked">${top.map(x => `<div class="rp-rank" data-tip="${esc(x[key])}: ${esc(fmt(x[valKey]))}"><span>${esc(x[key])}</span><div class="rp-track"><i style="width:${(100 * (Number(x[valKey]) || 0)) / m}%"></i></div><strong>${esc(fmt(x[valKey]))}</strong></div>`).join('')}</div>` : '<p class="owner-mini">Nothing in this range.</p>';
  }
  // A table with a CSV button. cols: [{key,label,fmt?,value?,num?}]
  function table(id, title, list, cols, opts = {}) {
    tables[id] = { list, cols, title };
    const shown = opts.limit ? list.slice(0, opts.limit) : list;
    return `<div class="rp-table-wrap"><div class="rp-table-head"><h3>${esc(title)}</h3><button type="button" class="btn ghost sm" data-rp-csv="${id}">Download CSV</button></div>${list.length ? `<div class="rp-scroll"><table class="rp-table"><thead><tr>${cols.map(c => `<th${c.num ? ' class="num"' : ''} scope="col">${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${shown.map(r => `<tr>${cols.map(c => { const v = c.value ? c.value(r) : r[c.key]; return `<td${c.num ? ' class="num"' : c.nowrap ? ' class="nw"' : ''}>${c.fmt ? c.fmt(v, r) : esc(v)}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>${opts.limit && list.length > opts.limit ? `<p class="owner-mini">Showing ${opts.limit} of ${list.length}. The CSV has all of them.</p>` : ''}` : '<p class="owner-mini">Nothing in this range.</p>'}</div>`;
  }
  const yes = v => v ? 'Yes' : '—';
  const money = v => usd(v);

  // ---------- tabs ----------
  function summary(r, prev, f, t) {
    const T = r.totals, P = prev.totals, tt = t && t.totals;
    return `<div class="rp-tiles">
      ${tile('Sales (invoiced)', usd0(T.invoiced), delta(T.invoiced, P.invoiced, true), 'sales')}
      ${tile('Money collected', usd0(T.collected), delta(T.collected, P.collected, true), 'sales')}
      ${tile('Orders', int(T.orders), delta(T.orders, P.orders), 'sales')}
      ${tile('Average order', usd0(T.aov), delta(T.aov, P.aov, true), 'sales')}
      ${tile('Customers', int(T.customers), `<small class="rp-delta">${T.newCustomers} new · ${T.returningCustomers} coming back</small>`, 'customers')}
      ${tile('Owed to you now', usd0(T.owed), `<small class="rp-delta">${T.owedInvoices} invoice${T.owedInvoices === 1 ? '' : 's'}</small>`, 'owed')}
      ${tile('Site visits', tt ? int(tt.sessions) : '—', tt ? `<small class="rp-delta">${int(tt.page_views)} page views</small>` : '', 'traffic')}
      ${tile('Quote to paid', f.overall == null ? '—' : f.overall + '%', `<small class="rp-delta">${f.steps[2].count} quotes · ${f.steps[4].count} paid</small>`, 'quotes')}
    </div>
    <div class="rp-card"><h3>Sales by ${r.group}</h3>${columns(r.overTime, 'invoiced', (v, s) => s ? usd0(v) : usd(v), 'Sales by ' + r.group)}</div>
    <div class="rp-grid2"><div class="rp-card"><h3>Top products</h3>${ranked(r.types, 'type', 'revenue', usd0, 6)}</div><div class="rp-card"><h3>Top customers</h3>${ranked(r.customers, 'name', 'revenue', usd0, 6)}</div>
    <div class="rp-card"><h3>Where quotes came from</h3>${ranked(f.bySource, 'source', 'quotes', int, 6)}</div><div class="rp-card"><h3>Towns</h3>${ranked(r.towns.filter(x => !x.town.startsWith('Unknown')), 'town', 'revenue', usd0, 6)}</div></div>`;
  }
  function sales(r) {
    return `<div class="rp-grid2"><div class="rp-card"><h3>Invoiced by ${r.group}</h3>${columns(r.overTime, 'invoiced', (v, s) => s ? usd0(v) : usd(v), 'Invoiced by ' + r.group)}</div><div class="rp-card"><h3>Collected by ${r.group}</h3>${columns(r.overTime, 'collected', (v, s) => s ? usd0(v) : usd(v), 'Collected by ' + r.group)}</div></div>
    <div class="rp-tiles">${tile('Sales (invoiced)', usd(r.totals.invoiced))}${tile('Collected', usd(r.totals.collected))}${tile('Tips', usd(r.totals.tips))}${tile('Pieces sold', int(r.totals.units))}</div>
    ${table('sales', 'Sales by ' + r.group, r.overTime, [{ key: 'bucket', label: r.group === 'month' ? 'Month' : r.group === 'week' ? 'Week' : 'Day' }, { key: 'orders', label: 'Orders', num: 1 }, { key: 'invoiced', label: 'Invoiced', num: 1, fmt: money }, { key: 'collected', label: 'Collected', num: 1, fmt: money }])}`;
  }
  function products(r) {
    return `<div class="rp-card"><h3>Sales by product type</h3>${ranked(r.types, 'type', 'revenue', usd0, 20)}</div>
    ${table('types', 'Product types', r.types, [{ key: 'type', label: 'Type' }, { key: 'qty', label: 'Pieces', num: 1, fmt: int }, { key: 'invoices', label: 'Orders', num: 1 }, { key: 'revenue', label: 'Sales', num: 1, fmt: money }, { label: 'Avg per piece', num: 1, value: x => x.qty ? x.revenue / x.qty : 0, fmt: money }])}
    ${table('items', 'Every item sold', r.items, [{ key: 'name', label: 'Item' }, { key: 'type', label: 'Type' }, { key: 'qty', label: 'Pieces', num: 1, fmt: int }, { key: 'invoices', label: 'Orders', num: 1 }, { key: 'revenue', label: 'Sales', num: 1, fmt: money }], { limit: 50 })}
    <p class="owner-mini">Types come from the words on each invoice line (hoodie, tee, hat…). Fees like 2XL show under Fees &amp; extras.</p>`;
  }
  function customers(r) {
    const T = r.totals;
    return `<div class="rp-tiles">${tile('Customers', int(T.customers))}${tile('New', int(T.newCustomers))}${tile('Coming back', int(T.returningCustomers), `<small class="rp-delta">${T.repeatRate}% of customers</small>`)}${tile('Average order', usd(T.aov))}</div>
    ${table('customers', 'Customers in this range', r.customers, [{ key: 'name', label: 'Customer' }, { key: 'organization', label: 'Group' }, { key: 'town', label: 'Town' }, { key: 'orders', label: 'Orders', num: 1 }, { key: 'lifetimeOrders', label: 'All-time orders', num: 1 }, { key: 'revenue', label: 'Sales', num: 1, fmt: money }, { key: 'paid', label: 'Paid', num: 1, fmt: money }, { key: 'balance', label: 'Owes', num: 1, fmt: money }, { label: 'New or back', value: x => x.returning ? 'Coming back' : 'New' }], { limit: 100 })}`;
  }
  function towns(r, f, t) {
    const tp = C().townPages(t);
    return `<div class="rp-grid2"><div class="rp-card"><h3>Sales by town</h3>${ranked(r.towns, 'town', 'revenue', usd0, 15)}</div><div class="rp-card"><h3>Visits to town pages</h3>${ranked(tp, 'town', 'sessions', int, 15)}</div></div>
    ${table('towns', 'Sales by town', r.towns, [{ key: 'town', label: 'Town' }, { key: 'customers', label: 'Customers', num: 1 }, { key: 'orders', label: 'Orders', num: 1 }, { key: 'revenue', label: 'Sales', num: 1, fmt: money }])}
    ${table('town-pages', 'Town pages on the site', tp, [{ key: 'town', label: 'Town' }, { key: 'path', label: 'Page' }, { key: 'sessions', label: 'Visits that started here', num: 1 }])}
    ${table('town-quotes', 'Quotes from people who landed on a town page', f.byTown, [{ key: 'town', label: 'Town page' }, { key: 'quotes', label: 'Quotes', num: 1 }, { key: 'invoiced', label: 'Invoiced', num: 1 }, { key: 'paid', label: 'Paid', num: 1 }, { key: 'revenue', label: 'Paid sales', num: 1, fmt: money }])}
    <p class="owner-mini">A customer's town comes from the address on their customer record. Customers with no address show as Unknown.</p>`;
  }
  function quotes(f) {
    const max = Math.max(1, ...f.steps.map(s => s.count || 0));
    return `<div class="rp-card"><h3>From visit to paid</h3><div class="rp-funnel">${f.steps.map(s => `<div class="rp-step" data-tip="${esc(s.step)}: ${s.count == null ? 'not counted yet' : int(s.count)}"><span>${esc(s.step)}</span><div class="rp-track"><i style="width:${s.count == null ? 0 : (100 * s.count) / max}%"></i></div><strong>${s.count == null ? '—' : int(s.count)}</strong><small>${s.fromPrevious == null ? '' : s.fromPrevious + '% of the step before'}</small></div>`).join('')}</div>
    <p class="owner-mini">Overall: ${f.overall == null ? '—' : f.overall + '%'} of the first step ended up paid.${f.avgDaysToInvoice == null ? '' : ` Quotes that became invoices took ${f.avgDaysToInvoice} days on average.`} A quote counts as invoiced when the same customer got an invoice within 90 days.</p></div>
    ${table('by-kind', 'By kind of request', f.byKind, [{ key: 'kind', label: 'Kind' }, { key: 'quotes', label: 'Requests', num: 1 }, { key: 'invoiced', label: 'Invoiced', num: 1 }, { key: 'paid', label: 'Paid', num: 1 }, { key: 'closeRate', label: 'Close rate', num: 1, fmt: pct }, { key: 'revenue', label: 'Paid sales', num: 1, fmt: money }])}
    ${table('by-source', 'Where requests came from', f.bySource, [{ key: 'source', label: 'Source' }, { key: 'quotes', label: 'Requests', num: 1 }, { key: 'invoiced', label: 'Invoiced', num: 1 }, { key: 'paid', label: 'Paid', num: 1 }, { key: 'closeRate', label: 'Close rate', num: 1, fmt: pct }, { key: 'revenue', label: 'Paid sales', num: 1, fmt: money }])}
    ${table('quote-list', 'Every request in this range', f.rows, [{ key: 'created', label: 'Date', nowrap: 1 }, { key: 'name', label: 'Name' }, { key: 'kind', label: 'Kind' }, { key: 'source', label: 'Source' }, { key: 'landing', label: 'First page' }, { key: 'invoice', label: 'Invoice', nowrap: 1 }, { key: 'invoiced', label: 'Invoiced', fmt: yes }, { key: 'paid', label: 'Paid', fmt: yes }, { key: 'revenue', label: 'Amount', num: 1, fmt: v => v ? usd(v) : '—' }], { limit: 60 })}
    <p class="owner-mini">"Not recorded" means the request came in before the site started saving where visitors came from.</p>`;
  }
  function site(t) {
    if (!t) return '<p class="owner-mini">Site traffic did not load.</p>';
    const T = t.totals || {}, src = C().trafficSources(t);
    const basic = trafficMode !== 'detail';
    return `${basic ? `<div class="owner-flag rp-note">Basic mode: pages, visits and quote starts only. Where visitors came from, phone vs computer, campaigns and clicks start showing after the site traffic update is turned on and the website sends the extra detail.</div>` : ''}
    <div class="rp-tiles">${tile('Visits', int(T.sessions))}${tile('Page views', int(T.page_views))}${tile('Pages per visit', T.sessions ? (T.page_views / T.sessions).toFixed(1) : '—')}${tile('Visits that started a quote', T.sessions ? Math.round(100 * (T.sessions_with_quote_start || 0) / T.sessions) + '%' : '—', `<small class="rp-delta">${int(T.sessions_with_quote_start)} visits</small>`)}</div>
    <div class="rp-card"><h3>Visits by day</h3>${columns((t.daily || []).map(d => ({ bucket: d.day, sessions: d.sessions })), 'sessions', v => int(Math.round(v)), 'Visits by day')}</div>
    <div class="rp-grid2"><div class="rp-card"><h3>How people found the site</h3>${ranked(src, 'source', 'sessions', int, 10)}</div><div class="rp-card"><h3>Top pages</h3>${ranked(t.pages || [], 'path', 'views', int, 10)}</div>
    <div class="rp-card"><h3>Phone or computer</h3>${ranked(t.devices || [], 'device', 'sessions', int, 4)}</div><div class="rp-card"><h3>Language</h3>${ranked((t.langs || []).map(l => ({ ...l, lang: l.lang === 'es' ? 'Spanish' : l.lang === 'en' ? 'English' : 'Not recorded' })), 'lang', 'sessions', int, 3)}</div></div>
    ${table('pages', 'Pages', t.pages || [], [{ key: 'path', label: 'Page' }, { key: 'views', label: 'Views', num: 1, fmt: int }, { key: 'sessions', label: 'Visits', num: 1, fmt: int }], { limit: 40 })}
    ${table('landings', 'First page of each visit', t.landings || [], [{ key: 'path', label: 'Page' }, { key: 'sessions', label: 'Visits', num: 1, fmt: int }, { label: 'Source', value: x => C().sourceOf({ landing: x.path }) }], { limit: 40 })}
    ${table('quote-pages', 'First page of visits that sent a quote or order', t.quote_pages || [], [{ key: 'landing', label: 'Page' }, { key: 'sessions', label: 'Visits', num: 1 }])}
    ${table('referrers', 'Sites that sent visitors', t.referrers || [], [{ key: 'host', label: 'Site' }, { key: 'sessions', label: 'Visits', num: 1, fmt: int }], { limit: 40 })}
    ${table('campaigns', 'Campaign links (flyers, QR codes, ads)', t.campaigns || [], [{ key: 'source', label: 'Source' }, { key: 'medium', label: 'Type' }, { key: 'campaign', label: 'Campaign' }, { key: 'sessions', label: 'Visits', num: 1 }])}
    ${table('events', 'Things people did', (t.events || []).map(e => ({ ...e, label: EVENT_NAMES[e.type] || e.type })), [{ key: 'label', label: 'Action' }, { key: 'count', label: 'Times', num: 1, fmt: int }, { key: 'sessions', label: 'Visits', num: 1, fmt: int }])}
    ${(t.labels || []).length ? table('labels', 'Details (which product, which button)', t.labels.map(e => ({ ...e, action: EVENT_NAMES[e.type] || e.type })), [{ key: 'action', label: 'Action' }, { key: 'label', label: 'Detail' }, { key: 'count', label: 'Times', num: 1 }], { limit: 40 }) : ''}
    <div class="rp-card rp-cf"><h3>Cloudflare Web Analytics (optional, later)</h3><p>These numbers come from the website itself and are saved in your own database: no ad trackers and no names. Cloudflare Web Analytics can be added on top from your Cloudflare account (Analytics &amp; Logs &gt; Web Analytics &gt; Add a site). It is free, uses no cookies, and its numbers stay in Cloudflare. Ad blockers can hide some visits from both.</p></div>`;
  }
  const EVENT_NAMES = { page_view: 'Viewed a page', quote_started: 'Opened the quote form', design_lab_opened: 'Opened the Design Lab', quote_sent: 'Sent a quote request', design_saved: 'Saved a design', add_to_cart: 'Added to cart', checkout_started: 'Started checkout', order_sent: 'Sent a shop order', group_order_started: 'Started a group order', team_store_joined: 'Joined a team store', drop_alert_joined: 'Joined drop alerts', web_design_quote_sent: 'Sent a web design request', phone_click: 'Tapped the phone number', email_click: 'Tapped the email', instagram_click: 'Tapped Instagram', review_click: 'Tapped reviews', language_switch: 'Switched language', search_page_view: 'Viewed a search page' };
  function owed(r) {
    const T = r.totals;
    return `<div class="rp-tiles">${tile('Owed to you now', usd(T.owed), `<small class="rp-delta">${T.owedInvoices} invoices, any date</small>`)}${tile('Gross profit', T.costedJobs ? usd(T.grossProfit) : '—', `<small class="rp-delta">${T.costedJobs ? `${T.costedJobs} job${T.costedJobs === 1 ? '' : 's'} with a cost · ${T.margin}% margin` : 'Add job costs in Pricing'}</small>`)}${tile('Expenses logged', usd(T.expenses))}${tile('Collected minus expenses', usd(T.netAfterExpenses))}</div>
    ${table('aging', 'How long money has been owed', r.aging, [{ key: 'label', label: 'Past the due date' }, { key: 'invoices', label: 'Invoices', num: 1 }, { key: 'amount', label: 'Amount', num: 1, fmt: money }])}
    ${table('owed', 'Invoices with money owed', r.owed, [{ key: 'number', label: 'Invoice', nowrap: 1 }, { key: 'customer', label: 'Customer' }, { key: 'status', label: 'Status' }, { key: 'created', label: 'Made', nowrap: 1 }, { key: 'due', label: 'Due', nowrap: 1 }, { key: 'days', label: 'Days', num: 1 }, { key: 'total', label: 'Total', num: 1, fmt: money }, { key: 'balance', label: 'Owes', num: 1, fmt: money }])}
    ${table('expenses', 'Expenses by category', r.expensesByCategory, [{ key: 'category', label: 'Category' }, { key: 'amount', label: 'Amount', num: 1, fmt: money }])}
    <p class="owner-mini">Profit counts only jobs with a cost saved in Pricing, before tax. Drafts count as sales unless you turn them off above. This page reads your records and changes nothing.</p>`;
  }

  // ---------- page ----------
  function controls(r) {
    const g = state.group;
    return `<form class="rp-filters" data-rp-form><label>Dates <select name="preset">${C().PRESETS.map(([k, l]) => `<option value="${k}"${state.preset === k ? ' selected' : ''}>${l}</option>`).join('')}<option value="custom"${state.preset === 'custom' ? ' selected' : ''}>Pick dates…</option></select></label>
    ${state.preset === 'custom' ? `<label>From <input type="date" name="from" value="${esc(state.from || C().ymd(r.from))}"></label><label>To <input type="date" name="to" value="${esc(state.to || C().ymd(r.to - 86400000))}"></label>` : ''}
    <label>Group by <select name="group">${[['auto', 'Automatic'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']].map(([k, l]) => `<option value="${k}"${g === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="rp-check"><input type="checkbox" name="drafts"${state.drafts ? ' checked' : ''}> Count draft invoices</label>
    <span class="rp-range">${esc(C().ymd(r.from))} to ${esc(C().ymd(r.to - 86400000))}</span>
    <span class="rp-actions"><button type="button" class="btn ghost sm" data-rp-refresh>Refresh</button><button type="button" class="btn ghost sm" data-rp-print>Print</button></span></form>`;
  }
  async function draw() {
    const root = document.getElementById('rp-root'); if (!root) return;
    if (!rows) { root.innerHTML = '<p class="owner-mini">Loading your numbers…</p>'; return; }
    tables = {};
    chartW = Math.max(300, Math.min(1100, (root.clientWidth || 720) - 34));
    const r = range(), prevR = C().previousRange(r), group = groupFor(r);
    const t = await loadTraffic(r);
    const built = C().build(rows, r, { includeDrafts: state.drafts, group }), prev = C().build(rows, prevR, { includeDrafts: state.drafts, group });
    const f = C().funnel(rows, r, t);
    const body = { summary: () => summary(built, prev, f, t), sales: () => sales(built), products: () => products(built), customers: () => customers(built), towns: () => towns(built, f, t), quotes: () => quotes(f), traffic: () => site(t), owed: () => owed(built) }[state.tab] || (() => '');
    const iss = Object.values(issues);
    root.innerHTML = `${controls(r)}<nav class="rp-tabs" role="tablist" aria-label="Report">${TABS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${state.tab === k}" class="${state.tab === k ? 'active' : ''}" data-rp-tab="${k}">${l}</button>`).join('')}</nav>${iss.length ? `<div class="owner-flag">Some numbers are missing because these did not load: ${esc(iss.join(', '))}. Refresh to try again.</div>` : ''}<div class="rp-body" role="tabpanel">${body()}</div>`;
  }
  function download(id) {
    const tb = tables[id]; if (!tb) return;
    const csv = C().toCSV(tb.list, tb.cols.map(c => ({ label: c.label, key: c.key, value: c.value })));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'soundside-' + tb.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + C().ymd(range().from) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  let wired = false, tip = null;
  function wire() {
    if (wired) return; wired = true;
    document.addEventListener('click', e => {
      const tab = e.target.closest('[data-rp-tab]'); if (tab && tab.closest('#rp-root')) { state.tab = tab.dataset.rpTab; save(); draw(); return; }
      const csv = e.target.closest('[data-rp-csv]'); if (csv) { download(csv.dataset.rpCsv); return; }
      if (e.target.closest('[data-rp-print]')) { window.print(); return; }
      if (e.target.closest('[data-rp-refresh]')) { rows = null; traffic.clear(); draw(); load().then(draw); }
    });
    document.addEventListener('keydown', e => { const tab = e.target.closest && e.target.closest('.rp-tile[data-rp-tab]'); if (tab && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); state.tab = tab.dataset.rpTab; save(); draw(); } });
    document.addEventListener('change', e => {
      const form = e.target.closest('[data-rp-form]'); if (!form) return;
      const fd = new FormData(form);
      state.preset = fd.get('preset'); state.group = fd.get('group'); state.drafts = !!fd.get('drafts');
      if (state.preset === 'custom') { state.from = fd.get('from') || state.from || C().ymd(C().presetRange('30d').from); state.to = fd.get('to') || state.to || C().ymd(Date.now()); }
      save(); draw();
    });
    document.addEventListener('pointermove', e => {
      const el = e.target.closest && e.target.closest('#rp-root [data-tip]');
      if (!tip) { tip = document.createElement('div'); tip.className = 'rp-tip'; tip.setAttribute('aria-hidden', 'true'); document.body.appendChild(tip); }
      if (!el) { tip.style.display = 'none'; return; }
      tip.textContent = el.dataset.tip; tip.style.display = 'block';
      const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + 12), y = Math.max(8, e.clientY - tip.offsetHeight - 10);
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    });
  }
  function view() { return `<section class="owner-section rp-wrap"><div class="owner-row"><div><h2>How the business is doing</h2><p>Sales, customers, towns, quotes and site visits for any dates. Every table downloads as a CSV.</p></div></div><div id="rp-root"><p class="owner-mini">Loading your numbers…</p></div></section>`; }
  async function mount(opts = {}) { wire(); if (opts.tab) { state.tab = opts.tab; save(); } if (!rows && !loading) { loading = true; try { await load(); } finally { loading = false; } } await draw(); }
  return Object.freeze({ view, mount, _state: () => state, _set: o => { Object.assign(state, o); save(); return draw(); } });
})();
