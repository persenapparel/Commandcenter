// Customer book math for Command Center > Customers (Jan 2 2027).
// Pure functions only: no database, no page. customer-book.js loads the rows and calls build().
// One person = every record that shares an email address or a phone number (last 10 digits).
// Nothing here merges or deletes saved customer records: two saved records for one person are
// only reported as a possible duplicate for the owner to decide. Unit tests: tests/customer-book-core.test.mjs
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PersenCustomerBookCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const cents = n => Math.round(num(n) * 100) / 100;
  const low = v => String(v ?? '').trim().toLowerCase();
  const ms = v => { if (!v) return NaN; const s = String(v); const t = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T12:00:00').getTime() : new Date(s).getTime(); return Number.isFinite(t) ? t : NaN; };
  const emailOf = v => { const e = low(v); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : ''; };
  const phoneOf = v => { let d = String(v ?? '').replace(/\D/g, ''); if (d.length === 11 && d[0] === '1') d = d.slice(1); return d.length === 10 ? d : ''; };
  const nameOf = v => low(v).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const WALK_IN = /^(walk-?in( customer)?|guest|customer|unknown|n\/?a)$/;

  const DEFAULTS = Object.freeze({ quietDays: 60, contactedDays: 30, quoteQuietDays: 7, quoteWindowDays: 90 });
  const KIND = Object.freeze({
    invoice: 'Invoice', estimate: 'Estimate', quote: 'Website quote', christmas: 'Christmas shop', website: 'Website order',
    manual: 'Added by you', regorder: 'Register order', note: 'Note', message: 'Inbox message'
  });

  // Union-find over string ids.
  function groups() {
    const parent = new Map();
    const find = x => { if (!parent.has(x)) parent.set(x, x); let r = x; while (parent.get(r) !== r) r = parent.get(r); let y = x; while (parent.get(y) !== r) { const n = parent.get(y); parent.set(y, r); y = n; } return r; };
    const join = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(y, x); };
    return { find, join };
  }

  // data: { contacts, invoices, payments, quotes, orders (from All Orders: christmas/website/manual/regorder), activities, messages, tasks }
  function build(data = {}, opts = {}) {
    const o = { ...DEFAULTS, ...opts }, now = num(opts.now) || Date.now();
    const contacts = data.contacts || [], invoices = data.invoices || [], payments = data.payments || [];
    const quotes = data.quotes || [], orders = data.orders || [], activities = data.activities || [], messages = data.messages || [];
    const U = groups(), items = [];
    // Each item: { ref, kind, id, at, name, email, phone, contactId, total, paid, isOrder, status, what, raw }
    const add = it => {
      it.email = emailOf(it.email); it.phone = phoneOf(it.phone); it.nameKey = nameOf(it.name);
      const ids = [];
      if (it.contactId) ids.push('c:' + it.contactId);
      if (it.email) ids.push('e:' + it.email);
      if (it.phone) ids.push('p:' + it.phone);
      it.ids = ids; items.push(it); return it;
    };

    for (const c of contacts) add({ kind: 'contact', id: c.id, contactId: c.id, at: ms(c.created_at), name: c.full_name, email: c.email, phone: c.phone, raw: c });
    const paidBy = new Map();
    for (const p of payments) if (p.invoice_id) paidBy.set(p.invoice_id, num(paidBy.get(p.invoice_id)) + num(p.amount));
    for (const i of invoices) {
      if (i.status === 'Void') continue;
      const est = i.document_type === 'Estimate', paid = cents(paidBy.get(i.id));
      add({ kind: est ? 'estimate' : 'invoice', id: i.id, contactId: i.contact_id || '', at: ms(i.created_at), name: i.customer_name, email: i.customer_email,
        total: cents(i.total), paid: est ? 0 : paid, isOrder: !est && (i.status !== 'Draft' || paid > 0), status: i.status || '',
        what: (est ? 'Estimate ' : 'Invoice ') + (i.invoice_number || ''), raw: i });
    }
    for (const q of quotes) {
      const s = q.design_summary && typeof q.design_summary === 'object' ? q.design_summary : {};
      const est = num(s.estimated_total);
      add({ kind: 'quote', id: q.id, at: ms(q.created_at), name: q.name, email: q.email, phone: q.contact_phone, total: est > 0 ? cents(est) : null,
        status: q.status || 'New', what: [q.category, q.quantity ? 'qty ' + q.quantity : ''].filter(Boolean).join(' · ') || 'Quote request', raw: q });
    }
    for (const x of orders) {
      if (!x || x.kind === 'register' || x.kind === 'invoice') continue; // walk-in sales have no customer; invoices come from the invoice rows
      const cancelled = x.stage === 'cancelled' || /cancel|expired/i.test(String(x.status || ''));
      const paid = x.kind === 'regorder' ? (cancelled ? 0 : num(x.total)) : num(x.received);
      add({ kind: KIND[x.kind] ? x.kind : 'website', id: x.id, at: ms(x.created), name: WALK_IN.test(low(x.name)) ? '' : x.name, email: x.email, phone: x.phone,
        contactId: x.raw?.contact_id || '', total: x.total == null ? null : cents(x.total), paid: cents(paid), isOrder: !cancelled, status: x.status || '', what: x.what || KIND[x.kind] || 'Order', raw: x });
    }
    const contactIds = new Set(contacts.map(c => c.id));
    for (const a of activities) if (contactIds.has(a.contact_id)) add({ kind: 'note', id: a.id, contactId: a.contact_id, at: ms(a.occurred_at), what: a.channel || 'Note', status: '', raw: a, contact: true });
    for (const m of messages) add({ kind: 'message', id: m.id, at: ms(m.created_at), name: m.name, email: m.email, phone: m.phone, what: 'Inbox message', raw: m, contact: true });

    for (const it of items) for (let k = 1; k < it.ids.length; k++) U.join(it.ids[0], it.ids[k]);
    // Items with no email, phone or record: attach by exact name when exactly one person already has that name.
    const nameToRoots = new Map();
    for (const it of items) if (it.ids.length && it.nameKey) { const r = U.find(it.ids[0]); const set = nameToRoots.get(it.nameKey) || new Set(); set.add(r); nameToRoots.set(it.nameKey, set); }
    for (const it of items) {
      if (it.ids.length) continue;
      const set = it.nameKey ? nameToRoots.get(it.nameKey) : null;
      if (set && set.size === 1) it.ids = [[...set][0]];
      else if (it.nameKey) it.ids = ['n:' + it.nameKey];
    }

    const people = new Map();
    for (const it of items) {
      if (!it.ids.length) continue;
      const key = U.find(it.ids[0]);
      let p = people.get(key);
      if (!p) { p = { key, items: [], contactIds: [], emails: new Set(), phones: new Set(), names: new Map() }; people.set(key, p); }
      p.items.push(it);
      if (it.kind === 'contact') p.contactIds.push(it.id);
      if (it.email) p.emails.add(it.email);
      if (it.phone) p.phones.add(it.phone);
      if (it.name && String(it.name).trim()) { const n = String(it.name).trim(); p.names.set(n, (p.names.get(n) || 0) + (it.kind === 'contact' ? 100 : 1)); }
    }

    const list = [...people.values()].map(p => finishPerson(p, contacts, now, o));
    const byKey = new Map(list.map(p => [p.key, p]));
    list.sort((a, b) => b.spend - a.spend || (b.lastOrder || 0) - (a.lastOrder || 0) || a.name.localeCompare(b.name));
    return { people: list, byKey, reachOut: reachOut(list, now, o), quietQuotes: quietQuotes(list, invoices, now, o), duplicates: duplicates(list), notSaved: list.filter(p => !p.contactIds.length && p.orders.length + p.quotes.length > 0), options: o, now };
  }

  function finishPerson(p, contacts, now, o) {
    const contact = p.contactIds.length ? contacts.find(c => c.id === p.contactIds[0]) : null;
    const name = (contact && contact.full_name) || [...p.names.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || [...p.emails][0] || 'Unknown';
    const timeline = p.items.filter(it => it.kind !== 'contact').sort((a, b) => (b.at || 0) - (a.at || 0));
    const orders = timeline.filter(it => it.isOrder);
    const quotes = timeline.filter(it => it.kind === 'quote' || it.kind === 'estimate');
    const spend = cents(orders.reduce((n, it) => n + num(it.paid), 0));
    const billed = cents(orders.reduce((n, it) => n + num(it.total), 0));
    const owed = cents(orders.filter(it => it.kind === 'invoice').reduce((n, it) => n + Math.max(0, num(it.total) - num(it.paid)), 0));
    const lastOrder = orders.length ? Math.max(...orders.map(it => it.at || 0)) || null : null;
    const firstOrder = orders.length ? Math.min(...orders.map(it => it.at || Infinity)) : null;
    // Last contact: a note or conversation you logged, an inbox message, a quote they sent, or an order.
    const touch = timeline.filter(it => it.contact || it.kind === 'quote' || it.isOrder || (it.kind === 'estimate' && it.status !== 'Draft'));
    const last = touch.length ? touch.reduce((a, b) => ((b.at || 0) > (a.at || 0) ? b : a)) : null;
    const lastNote = timeline.filter(it => it.kind === 'note').reduce((a, b) => (!a || (b.at || 0) > (a.at || 0) ? b : a), null);
    return {
      key: p.key, name, nameKeys: [...new Set([nameOf(name), ...p.contactIds.map(id => nameOf((contacts.find(c => c.id === id) || {}).full_name))].filter(Boolean))], contactId: p.contactIds[0] || '', contactIds: p.contactIds.slice(), contact,
      emails: [...p.emails], phones: [...p.phones], email: (contact && emailOf(contact.email)) || [...p.emails][0] || '', phone: (contact && phoneOf(contact.phone)) || [...p.phones][0] || '',
      organization: (contact && contact.organization) || p.items.map(it => it.raw?.customer_organization).find(Boolean) || '',
      timeline, orders, quotes, spend, billed, owed, orderCount: orders.length, lastOrder, firstOrder,
      lastContact: last ? last.at || null : null, lastContactKind: last ? last.kind : '', lastNoteAt: lastNote ? lastNote.at : null,
      daysSinceOrder: lastOrder ? Math.floor((now - lastOrder) / DAY) : null,
      daysSinceContact: last && last.at ? Math.floor((now - last.at) / DAY) : null
    };
  }

  // People who bought before, haven't ordered in quietDays, and haven't heard from you in contactedDays.
  function reachOut(list, now, o) {
    return list.filter(p => p.orderCount > 0 && p.lastOrder && now - p.lastOrder >= o.quietDays * DAY
      && !(p.lastNoteAt && now - p.lastNoteAt < o.contactedDays * DAY)
      && !p.timeline.some(it => (it.kind === 'quote' || it.kind === 'message') && it.at && now - it.at < o.contactedDays * DAY)
      && (p.email || p.phone))
      .map(p => ({ person: p, reason: 'Last order ' + p.daysSinceOrder + ' days ago', value: p.spend }))
      .sort((a, b) => b.value - a.value || b.person.daysSinceOrder - a.person.daysSinceOrder);
  }

  // Quotes that went quiet: a website quote or a sent estimate older than quoteQuietDays, with no invoice
  // after it for the same person, no note logged since, and not closed out.
  const CLOSED = /declin|lost|closed|cancel|convert|invoiced|won|done|complete|archiv|spam/i;
  function quietQuotes(list, invoices, now, o) {
    const out = [];
    for (const p of list) {
      for (const q of p.quotes) {
        if (!q.at || now - q.at < o.quoteQuietDays * DAY || now - q.at > 365 * DAY) continue;
        if (CLOSED.test(q.status)) continue;
        if (q.kind === 'estimate' && q.status === 'Draft') continue;
        if (q.kind === 'estimate' && invoices.some(i => i.source_estimate_id === q.id && i.status !== 'Void')) continue;
        if (q.kind === 'quote' && invoices.some(i => i.source_jersey_quote_id === q.id && i.status !== 'Void')) continue;
        const later = p.orders.some(it => it.at && it.at >= q.at - DAY && it.at <= q.at + o.quoteWindowDays * DAY);
        if (later) continue;
        if (p.lastNoteAt && p.lastNoteAt > q.at) continue;
        out.push({ person: p, quote: q, value: q.total, days: Math.floor((now - q.at) / DAY) });
      }
    }
    return out.sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.days - b.days);
  }

  // Possible duplicates: one person with two or more saved records, or two people with the same name.
  function duplicates(list) {
    const out = [];
    for (const p of list) if (p.contactIds.length > 1) out.push({ kind: 'records', reason: p.contactIds.length + ' saved records share an email or phone', people: [p] });
    const byName = new Map();
    for (const p of list) for (const k of p.nameKeys) { if (!k || k.indexOf(' ') < 0) continue; const arr = byName.get(k) || []; if (!arr.includes(p)) arr.push(p); byName.set(k, arr); }
    for (const arr of byName.values()) if (arr.length > 1) out.push({ kind: 'name', reason: 'Same name, different email or phone', people: arr });
    return out;
  }

  const money = n => '$' + num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ago = days => days == null ? 'never' : days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 60 ? days + ' days ago' : Math.round(days / 30.4) + ' months ago';
  const prettyPhone = d => d && d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : d || '';

  return Object.freeze({ DEFAULTS, KIND, build, emailOf, phoneOf, nameOf, money, ago, prettyPhone });
});
