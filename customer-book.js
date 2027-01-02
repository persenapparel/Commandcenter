/* Customer book (Jan 2 2027): everyone you've sold to or quoted, on one list, with what they've spent,
 * when they last ordered and when you last heard from them, plus a Reach out list.
 * - Adds a panel to the top of Customers and a summary + full history to each customer page.
 * - People are matched by email and phone (customer-book-core.js). Saved customer records are never
 *   merged or deleted here: possible duplicates are only listed so you can open them and decide.
 * - Orders from the Christmas shop, website and register come from All Orders (same owner-only reads).
 * - The only writes: "Save as customer" (adds one customer record) and "I reached out" (adds one note).
 *   Nothing is ever sent to a customer. Email, Call and Text open your own phone or mail app.
 * Uses admin.js globals: data, view, owner, selectedContactId, safe, d, usd, msg, refresh, render, PA.
 */
(() => {
  'use strict';
  const C = window.PersenCustomerBookCore;
  if (!C) return;
  const TABS = [['everyone', 'Everyone'], ['reach', 'Reach out'], ['quiet', 'Quiet quotes'], ['unsaved', 'Not saved yet'], ['dups', 'Possible duplicates']];
  const CH = ['Text', 'Phone', 'Email', 'Instagram', 'In person', 'Other'];
  const ICON = { invoice: '🧾', estimate: '📝', quote: '💬', christmas: '🎄', website: '🌐', manual: '✍️', regorder: '📦', note: '🗒️', message: '✉️' };
  const state = { tab: 'everyone', search: '', open: '', showAll: false, orders: null, problems: [], loading: false, busy: false, loadedAt: 0 };
  let cache = null, cacheSig = '';

  const when = (t) => (t ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
  const money = (n) => C.money(n);
  const telOf = (p) => (p.phone ? p.phone : '');

  function book() {
    const D = data || {};
    const sig = [D.contacts, D.invoices, D.payments, D.quotes, D.activities, D.messages, state.orders].map((a) => (Array.isArray(a) ? a.length + ':' + (a[0]?.id || '') : '-')).join('|') + '|' + state.loadedAt;
    if (cache && sig === cacheSig) return cache;
    cache = C.build({ contacts: D.contacts, invoices: D.invoices, payments: D.payments, quotes: D.quotes, activities: D.activities, messages: D.messages, orders: state.orders || [] });
    cacheSig = sig;
    return cache;
  }
  const personFor = (contactId) => book().people.find((p) => p.contactIds.includes(contactId)) || null;

  async function loadOrders(force) {
    if (state.loading || !window.PersenAllOrders?.loadAll) return;
    if (!force && state.orders && Date.now() - state.loadedAt < 60000) return;
    state.loading = true;
    try { const r = await window.PersenAllOrders.loadAll(force); state.orders = r.orders || []; state.problems = r.problems || []; }
    catch (e) { state.problems = ['Other orders: ' + (e.message || 'could not load')]; state.orders = state.orders || []; }
    finally { state.loading = false; state.loadedAt = Date.now(); }
    paint();
  }
  function paint() {
    if (view !== 'contacts') return;
    const root = document.getElementById('cust-book-root');
    if (root) root.outerHTML = section();
    const s = document.getElementById('cust-book-summary');
    if (s && selectedContactId) { const c = (data.contacts || []).find((x) => x.id === selectedContactId); if (c) s.outerHTML = summary(c); }
  }

  /* ---------- pieces ---------- */
  function contactLinks(p) {
    const tel = telOf(p);
    return `${p.email ? `<a class="btn ghost sm" href="mailto:${encodeURIComponent(p.email)}">Email</a>` : ''}${tel ? `<a class="btn ghost sm" href="tel:${safe(tel)}">Call</a><a class="btn ghost sm" href="sms:${safe(tel)}">Text</a>` : ''}`;
  }
  function openBtn(p, label = 'Open') {
    return p.contactId ? `<button type="button" class="btn ghost sm" data-cb="go" data-id="${safe(p.contactId)}">${label}</button>`
      : `<button type="button" class="btn ghost sm" data-cb="open" data-key="${safe(p.key)}" aria-expanded="${state.open === p.key}">${state.open === p.key ? 'Hide' : 'See orders'}</button>`;
  }
  function saveBtn(p) { return p.contactId ? '' : `<button type="button" class="btn primary sm" data-cb="save" data-key="${safe(p.key)}">Save as customer</button>`; }
  function reachedForm(p, label = 'I reached out') {
    if (!p.contactId) return '';
    return `<form class="cb-reached" data-cb-form="reached" data-id="${safe(p.contactId)}"><label class="sr-only" for="cb-ch-${safe(p.key)}">How</label><select id="cb-ch-${safe(p.key)}" class="select" name="channel">${CH.map((c) => `<option>${c}</option>`).join('')}</select><button class="btn ghost sm">${label}</button></form>`;
  }
  function line(it) {
    const amt = it.total != null && it.kind !== 'note' && it.kind !== 'message' ? ' · ' + money(it.total) + (it.isOrder && it.paid < it.total && it.kind === 'invoice' ? ' (' + money(it.paid) + ' paid)' : '') : '';
    const text = it.kind === 'note' ? safe(it.raw?.summary || '') : safe(it.what || C.KIND[it.kind] || '');
    return `<li><span class="cb-ic" aria-hidden="true">${ICON[it.kind] || '•'}</span><span><strong>${safe(C.KIND[it.kind] || 'Record')}</strong> · ${when(it.at)}${amt}${it.status && it.kind !== 'note' ? ' · ' + safe(it.status) : ''}<small>${text}</small></span></li>`;
  }
  function timeline(p, limit = 25) {
    const list = p.timeline;
    if (!list.length) return '<p class="owner-mini">Nothing on file yet.</p>';
    return `<ul class="cb-timeline">${list.slice(0, limit).map(line).join('')}</ul>${list.length > limit ? `<p class="owner-mini">Showing the ${limit} most recent of ${list.length}.</p>` : ''}`;
  }
  function tiles(p) {
    return `<div class="cb-tiles"><div><span>Spent</span><strong>${money(p.spend)}</strong></div><div><span>Orders</span><strong>${p.orderCount}</strong></div><div><span>Last order</span><strong>${p.lastOrder ? when(p.lastOrder) : 'None yet'}</strong><small>${p.lastOrder ? C.ago(p.daysSinceOrder) : ''}</small></div><div><span>Last contact</span><strong>${p.lastContact ? when(p.lastContact) : 'None yet'}</strong><small>${p.lastContact ? C.ago(p.daysSinceContact) + ' · ' + safe(C.KIND[p.lastContactKind] || '') : ''}</small></div>${p.owed > 0 ? `<div class="cb-owed"><span>Still owed</span><strong>${money(p.owed)}</strong></div>` : ''}</div>`;
  }
  function detail(p) {
    return `<div class="cb-detail" id="cb-detail-${safe(p.key)}">${tiles(p)}<p class="owner-mini">${[p.email, p.phone && C.prettyPhone(p.phone)].filter(Boolean).map(safe).join(' · ')}</p>${timeline(p, 15)}<div class="owner-actions">${saveBtn(p)}${contactLinks(p)}</div>${p.contactId ? '' : '<p class="owner-mini">Saving adds a customer record with this name, email and phone so you can keep notes, files and follow-ups. Nothing is sent to them.</p>'}</div>`;
  }

  /* ---------- tabs ---------- */
  function everyone(b) {
    const term = String(state.search || '').trim().toLowerCase(), digits = term.replace(/\D/g, '');
    const hit = (p) => !term || [p.name, p.organization, ...p.emails].join(' ').toLowerCase().includes(term) || (digits.length >= 3 && /^[\d\s().+-]+$/.test(term) && p.phones.some((x) => x.includes(digits)));
    const rows = b.people.filter(hit), shown = state.showAll || term ? rows : rows.slice(0, 25);
    return `<label class="form-label" for="cb-search">FIND A CUSTOMER</label><input class="field" id="cb-search" type="search" autocomplete="off" value="${safe(state.search)}" placeholder="Name, email, phone or team">
<div class="cb-table" role="table" aria-label="Customers by money spent"><div class="cb-tr cb-th" role="row"><span role="columnheader">Customer</span><span role="columnheader">Orders</span><span role="columnheader">Spent</span><span role="columnheader">Last order</span><span role="columnheader">Last contact</span><span role="columnheader"><span class="sr-only">Open</span></span></div>
${shown.map((p) => `<div class="cb-tr" role="row"><span role="cell" class="cb-name"><strong>${safe(p.name)}</strong>${p.contactId ? '' : ' <span class="cb-tag">Not saved</span>'}${p.contactIds.length > 1 ? ' <span class="cb-tag cb-warn">Possible duplicate</span>' : ''}<small>${safe(p.organization || p.email || C.prettyPhone(p.phone) || '')}</small></span><span role="cell" data-label="Orders">${p.orderCount}</span><span role="cell" data-label="Spent">${money(p.spend)}</span><span role="cell" data-label="Last order">${p.lastOrder ? when(p.lastOrder) : '—'}</span><span role="cell" data-label="Last contact">${p.lastContact ? C.ago(p.daysSinceContact) : '—'}</span><span role="cell">${openBtn(p)}</span></div>${state.open === p.key ? detail(p) : ''}`).join('') || '<p class="crm-empty">No one matches that.</p>'}</div>
${!term && rows.length > shown.length ? `<button type="button" class="btn ghost sm" data-cb="all">Show all ${rows.length}</button>` : ''}`;
  }
  function reach(b) {
    const o = b.options;
    if (!b.reachOut.length) return `<p>No one is due. Customers land here when their last order was ${o.quietDays}+ days ago and you haven't logged a note with them in ${o.contactedDays} days.</p>`;
    return `<p class="owner-mini">Bought before, no order in ${o.quietDays}+ days, no note from you in ${o.contactedDays} days. Biggest spenders first. Tap "I reached out" after you message them and they leave the list for ${o.contactedDays} days.</p><ul class="cb-cards">${b.reachOut.map(({ person: p, reason }) => `<li class="cb-card"><div><strong>${safe(p.name)}</strong>${p.contactId ? '' : ' <span class="cb-tag">Not saved</span>'}<small>${safe(reason)} · ${money(p.spend)} spent over ${p.orderCount} order${p.orderCount === 1 ? '' : 's'} · last contact ${C.ago(p.daysSinceContact)}</small></div><div class="owner-actions">${contactLinks(p)}${openBtn(p)}${reachedForm(p)}${saveBtn(p)}</div>${state.open === p.key ? detail(p) : ''}</li>`).join('')}</ul>`;
  }
  function quiet(b) {
    const o = b.options;
    if (!b.quietQuotes.length) return `<p>No quotes have gone quiet. A quote lands here when it's ${o.quoteQuietDays}+ days old, isn't closed, and no order or note followed it.</p>`;
    return `<p class="owner-mini">Website quotes and sent estimates with no order after them, biggest first. Estimates without a price sort last.</p><ul class="cb-cards">${b.quietQuotes.map(({ person: p, quote: q, value, days }) => `<li class="cb-card"><div><strong>${safe(p.name)}</strong> · ${value != null ? money(value) : 'No price yet'}<small>${safe(C.KIND[q.kind])} · ${safe(q.what)} · ${when(q.at)} · quiet ${days} days${q.status ? ' · ' + safe(q.status) : ''}</small></div><div class="owner-actions">${contactLinks(p)}${q.kind === 'quote' ? `<button type="button" class="btn ghost sm" data-cb="quote" data-id="${safe(q.id)}">Open quote</button>` : ''}${openBtn(p, 'Open customer')}${reachedForm(p, 'I followed up')}${saveBtn(p)}</div>${state.open === p.key ? detail(p) : ''}</li>`).join('')}</ul>`;
  }
  function unsaved(b) {
    if (!b.notSaved.length) return '<p>Everyone who ordered or asked for a quote has a customer record.</p>';
    return `<p class="owner-mini">These people ordered or asked for a quote, but have no customer record yet. Save one to keep notes, files and follow-ups with them.</p><ul class="cb-cards">${b.notSaved.map((p) => `<li class="cb-card"><div><strong>${safe(p.name)}</strong><small>${[p.email, p.phone && C.prettyPhone(p.phone)].filter(Boolean).map(safe).join(' · ')} · ${p.orderCount} order${p.orderCount === 1 ? '' : 's'}, ${money(p.spend)} spent${p.quotes.length ? ' · ' + p.quotes.length + ' quote' + (p.quotes.length === 1 ? '' : 's') : ''}</small></div><div class="owner-actions">${openBtn(p)}${saveBtn(p)}</div>${state.open === p.key ? detail(p) : ''}</li>`).join('')}</ul>`;
  }
  function dups(b) {
    if (!b.duplicates.length) return '<p>No possible duplicates found.</p>';
    const rec = (c) => `<li><span><strong>${safe(c.full_name || '(no name)')}</strong><small>${[c.email, c.phone, c.organization].filter(Boolean).map(safe).join(' · ') || 'No contact details'} · added ${d(c.created_at)}</small></span><button type="button" class="btn ghost sm" data-cb="go" data-id="${safe(c.id)}">Open</button></li>`;
    const per = (p) => `<li><span><strong>${safe(p.name)}</strong><small>${[...p.emails, ...p.phones.map(C.prettyPhone)].map(safe).join(' · ') || 'No contact details'} · ${p.orderCount} order${p.orderCount === 1 ? '' : 's'}</small></span>${openBtn(p)}</li>`;
    return `<p class="owner-mini">Nothing here is merged or deleted. Open each one and decide; you can move details over and delete the extra record yourself.</p><ul class="cb-cards">${b.duplicates.map((g) => `<li class="cb-card"><div><strong>${safe(g.reason)}</strong></div><ul class="cb-dup">${g.kind === 'records' ? g.people[0].contactIds.map((id) => (data.contacts || []).find((c) => c.id === id)).filter(Boolean).map(rec).join('') : g.people.map(per).join('')}</ul></li>`).join('')}</ul>`;
  }

  function section() {
    if (!owner) return '';
    queueMicrotask(() => loadOrders(false));
    const b = book(), counts = { everyone: b.people.length, reach: b.reachOut.length, quiet: b.quietQuotes.length, unsaved: b.notSaved.length, dups: b.duplicates.length };
    const total = b.people.reduce((n, p) => n + p.spend, 0);
    const body = state.tab === 'reach' ? reach(b) : state.tab === 'quiet' ? quiet(b) : state.tab === 'unsaved' ? unsaved(b) : state.tab === 'dups' ? dups(b) : everyone(b);
    return `<section class="owner-section cb-wrap" id="cust-book-root" aria-label="Customer book"><div class="owner-row"><div><span class="eyebrow">CUSTOMER BOOK</span><h2>Everyone you've sold to</h2><p class="owner-mini">${b.people.length} people · ${money(total)} spent in total · matched by email and phone across invoices, quotes, website, Christmas shop and register orders.${state.loading ? ' Loading more orders…' : ''}</p></div><button type="button" class="btn ghost sm" data-cb="reload">Refresh</button></div>
${state.problems.length ? `<p class="hub-err" role="status">Some orders didn't load, so totals may be low: ${state.problems.map(safe).join('; ')}</p>` : ''}
<div class="cb-tabs" role="tablist" aria-label="Customer lists">${TABS.map(([k, t]) => `<button type="button" role="tab" data-cb="tab" data-id="${k}" aria-selected="${state.tab === k}" class="${state.tab === k ? 'active' : ''}${k === 'reach' && counts.reach ? ' cb-hot' : ''}">${t} <span>${counts[k]}</span></button>`).join('')}</div>
<div class="cb-body" role="tabpanel">${body}</div></section>`;
  }

  // On a customer's page: their numbers, every order and quote from every place, and duplicate warnings.
  function summary(c) {
    if (!owner || !c) return '';
    queueMicrotask(() => loadOrders(false));
    const p = personFor(c.id);
    if (!p) return '<section class="crm-related" id="cust-book-summary"></section>';
    const others = p.contactIds.filter((id) => id !== c.id).map((id) => (data.contacts || []).find((x) => x.id === id)).filter(Boolean);
    return `<div class="cb-summary" id="cust-book-summary" aria-label="Customer summary">${others.length ? `<p class="cb-dupnote" role="note">Possible duplicate: ${others.map((o) => `<button type="button" class="linkish" data-cb="go" data-id="${safe(o.id)}">${safe(o.full_name || o.email || 'another record')}</button>`).join(', ')} shares an email or phone with this customer. Nothing was merged.</p>` : ''}${tiles(p)}
<details class="cb-all" open><summary>Everything with ${safe(c.full_name || 'this customer')} (${p.timeline.length})${state.loading ? ' · loading more…' : ''}</summary>${timeline(p, 40)}<p class="owner-mini">Matched by email${p.emails.length > 1 ? 's' : ''} ${p.emails.map(safe).join(', ') || '—'}${p.phones.length ? ' and phone ' + p.phones.map(C.prettyPhone).map(safe).join(', ') : ''}. Walk-in register sales have no name, so they aren't here.</p></details></div>`;
  }

  function afterRender() { /* search is handled by the input listener below */ }
  document.addEventListener('input', (e) => {
    const s = e.target;
    if (!s || s.id !== 'cb-search' || !owner) return;
    state.search = s.value;
    const pos = s.selectionStart;
    paint();
    const n = document.getElementById('cb-search');
    if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (_) { /* ok */ } }
  });
  const repaint = () => { paint(); afterRender(); };

  async function saveCustomer(key, btn) {
    const p = book().byKey.get(key);
    if (!p || p.contactId || state.busy) return;
    const existing = (data.contacts || []).find((c) => (p.email && C.emailOf(c.email) === p.email) || (p.phone && C.phoneOf(c.phone) === p.phone));
    if (existing) { msg('Already saved as ' + (existing.full_name || 'a customer') + '.'); return; }
    state.busy = true; if (btn) btn.disabled = true;
    try {
      const row = { full_name: String(p.name || p.email || 'Customer').slice(0, 150), email: (p.email || '').slice(0, 250), phone: p.phone ? C.prettyPhone(p.phone) : '', organization: String(p.organization || '').slice(0, 160) };
      const res = await PA.db.from('customer_contacts').insert(row).select('id');
      if (res.error) throw res.error;
      const id = Array.isArray(res.data) ? res.data[0]?.id : res.data?.id;
      if (!id) throw Error('the database did not save it');
      msg('Saved ' + row.full_name + ' as a customer.');
      await refresh();
      selectedContactId = id; render(); window.scrollTo({ top: 0 });
    } catch (e) { msg('Not saved: ' + (e.message || e)); if (btn) btn.disabled = false; }
    finally { state.busy = false; }
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cb]');
    if (!b || !owner || b.disabled) return;
    const act = b.dataset.cb;
    if (act === 'tab') { state.tab = b.dataset.id || 'everyone'; state.open = ''; repaint(); return; }
    if (act === 'open') { state.open = state.open === b.dataset.key ? '' : b.dataset.key; repaint(); return; }
    if (act === 'go') { selectedContactId = b.dataset.id || ''; render(); document.getElementById('crm-record')?.scrollIntoView({ block: 'start' }); return; }
    if (act === 'all') { state.showAll = true; repaint(); return; }
    if (act === 'reload') { loadOrders(true); refresh(); return; }
    if (act === 'save') { saveCustomer(b.dataset.key, b); return; }
    if (act === 'quote') { view = 'quotes'; selectedContactId = ''; try { openQuote = b.dataset.id; } catch (_) { /* older admin.js */ } render(); window.scrollTo({ top: 0 }); }
  }, true);

  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-cb-form="reached"]');
    if (!f || !owner) return;
    e.preventDefault(); e.stopPropagation();
    if (f.dataset.saving) return; f.dataset.saving = '1';
    const btn = f.querySelector('button'); if (btn) btn.disabled = true;
    const channel = CH.includes(f.elements.channel?.value) ? f.elements.channel.value : 'Other';
    try {
      await PA.checked(PA.db.from('customer_activities').insert({ contact_id: f.dataset.id, channel, summary: 'Reached out (' + channel.toLowerCase() + ') from the reach-out list.', occurred_at: new Date().toISOString() }));
      msg('Noted. They leave the list for ' + C.DEFAULTS.contactedDays + ' days.');
      await refresh();
    } catch (err) { msg('Could not save the note: ' + (err.message || err)); if (btn) btn.disabled = false; }
    finally { delete f.dataset.saving; }
  }, true);

  window.PersenCustomerBook = Object.freeze({ section, summary, afterRender, book, reload: () => loadOrders(true) });
})();
