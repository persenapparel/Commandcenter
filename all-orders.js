/* All Orders: every order in one list (Christmas shop, website, manual, in-person register).
   Reads through the same owner-only connections as the other screens and saves with the same
   actions, so no new database permissions are involved. Customer text is always set as text. */
(() => {
'use strict';
const SEASONAL = '/api/seasonal-store';
const REG_ORDERS = '/api/register-orders';
const REG_STATUS = { received: 'Received', ready: 'Ready', shipped: 'Shipped', picked_up: 'Picked up', cancelled: 'Cancelled' };
const STATUSES = ['Received', 'Artwork review', 'Awaiting proof', 'Approved', 'In production', 'Ready for pickup', 'Shipped', 'Completed', 'Cancelled'];
const E = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
const usd = (n) => (n == null || !Number.isFinite(Number(n))) ? '—' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
const digits = (v) => String(v || '').replace(/\D/g, '');
const goodPhone = (v) => { const d = digits(v); return d.length === 10 || (d.length === 11 && d[0] === '1') ? d : ''; };
const goodEmail = (v) => { const x = String(v || '').trim(); return x.length <= 200 && /^[^\s@<>"',]+@[^\s@<>"',]+\.[^\s@<>"',]+$/.test(x) ? x : ''; };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Manual orders keep phone, email, price and payment in the first lines of their notes.
const NOTE_KEYS = ['Phone', 'Email', 'Price', 'Paid'];
function parseNotes(text) {
  const out = { rest: [] };
  for (const line of String(text || '').split('\n')) {
    const m = /^(Phone|Email|Price|Paid): (.*)$/.exec(line);
    if (m && out[m[1]] === undefined) out[m[1]] = m[2].trim(); else out.rest.push(line);
  }
  out.rest = out.rest.join('\n').trim();
  return out;
}
function buildNotes(f) {
  const head = [];
  if (f.phone) head.push('Phone: ' + f.phone);
  if (f.email) head.push('Email: ' + f.email);
  if (f.price !== '') head.push('Price: ' + usd(f.price));
  head.push('Paid: ' + (f.paid ? 'Yes' : 'No'));
  return (head.join('\n') + (f.notes ? '\n' + f.notes : '')).slice(0, 2500);
}

function stageOf(kind, status) {
  if (kind === 'christmas') return { reserved: 'new', confirmed: 'making', ready: 'ready', fulfilled: 'done', shipped: 'done', cancelled: 'cancelled', expired: 'cancelled' }[status] || 'new';
  if (kind === 'register') return 'done';
  if (kind === 'regorder') return { received: 'new', ready: 'ready', shipped: 'done', picked_up: 'done', cancelled: 'cancelled' }[status] || 'new';
  if (status === 'In production') return 'making';
  if (status === 'Ready for pickup') return 'ready';
  if (status === 'Shipped' || status === 'Completed') return 'done';
  if (status === 'Cancelled') return 'cancelled';
  return 'new';
}
const STAGE_LABEL = { new: 'New', making: 'Making / packing', ready: 'Ready', done: 'Done', cancelled: 'Cancelled' };
const KIND_LABEL = { christmas: '🎄 Christmas shop', website: '🌐 Website', manual: '✍️ Added by you', register: '🧾 In person', regorder: '📦 Register order' };

function fromChristmas(o) {
  const items = (Array.isArray(o.items) ? o.items : []).map((l) => [l.name, l.color, l.size].filter(Boolean).join(' ') + ' ×' + l.qty).join(', ');
  const paid = Number(o.paid) >= Number(o.total) && Number(o.total) > 0;
  let status = { reserved: paid ? 'Paid, needs confirming' : 'Waiting for payment', confirmed: 'Paid', ready: 'Ready', fulfilled: 'Picked up', shipped: 'Shipped', cancelled: 'Cancelled', expired: 'Expired (never paid)' }[o.status] || o.status;
  return { kind: 'christmas', id: o.id, created: o.created_at, name: o.contact_name, phone: o.phone, email: o.email,
    what: items || 'Christmas order', total: Number(o.total) / 100, paidText: paid ? 'Paid · ' + (o.method === 'venmo' ? 'Venmo' : o.method) : 'Not paid yet · ' + (o.method === 'venmo' ? 'Venmo' : o.method),
    fulfillment: o.fulfillment === 'shipping' ? 'Shipping' : o.fulfillment === 'delivery' ? 'Delivery' : 'Pickup', status, stage: stageOf('christmas', o.status),
    notes: o.gift_message ? 'Gift message: ' + o.gift_message : '', received: Math.max(0, Number(o.paid || 0) - Number(o.refunded || 0)) / 100, raw: o };
}
function fromWebsite(o, payments) {
  const paid = payments.filter((p) => p.order_id === o.id).reduce((n, p) => n + Number(p.amount || 0), 0);
  const total = Number(o.item_subtotal || 0);
  return { kind: 'website', id: o.id, created: o.created_at, name: o.customer_name, phone: o.customer_phone, email: o.customer_email,
    what: [o.limited_item_title || o.title, o.item_size && 'Size ' + o.item_size, o.item_quantity && '×' + o.item_quantity].filter(Boolean).join(' '),
    total: total || null, paidText: total ? (paid >= total ? 'Paid' : paid > 0 ? 'Paid ' + usd(paid) + ' of ' + usd(total) : 'Not paid yet') : '',
    fulfillment: o.fulfillment || '', status: o.status, stage: stageOf('website', o.status), notes: o.customer_notes ? 'Customer notes: ' + o.customer_notes : '', received: paid, raw: o };
}
function fromManual(o, contacts) {
  const n = parseNotes(o.internal_notes); const c = contacts.find((x) => x.id === o.contact_id) || {};
  const price = n.Price ? Number(String(n.Price).replace(/[^0-9.]/g, '')) : null;
  return { kind: 'manual', id: o.id, created: o.created_at, name: o.customer_name, phone: n.Phone || c.phone, email: n.Email || c.email,
    what: o.title + (o.quantity > 1 ? ' ×' + o.quantity : ''), total: Number.isFinite(price) ? price : null,
    paidText: n.Paid === 'Yes' ? 'Paid' : n.Paid === 'No' ? 'Not paid yet' : '', fulfillment: o.due_date ? 'Due ' + o.due_date : '',
    status: o.status, stage: stageOf('manual', o.status), notes: n.rest, received: n.Paid === 'Yes' && Number.isFinite(price) ? price : 0, raw: o };
}
function fromRegister(p) {
  return { kind: 'register', id: p.id, created: p.created_at, name: 'Walk-in customer', what: 'Register sale' + (p.returned ? ' (returned)' : ''),
    total: Number(p.total) / 100, paidText: 'Paid in person' + (p.method ? ' · ' + p.method : ''), fulfillment: '', status: p.returned ? 'Returned' : 'Paid', stage: 'done', notes: '', received: Math.max(0, Number(p.net ?? (Number(p.total || 0) - Number(p.refund || 0)))) / 100, raw: p };
}

// Register orders (sold at the register for pickup or shipping). The sale itself is counted as an
// in-person sale, so these carry no extra money (received 0) to avoid counting it twice.
function fromRegisterOrder(o) {
  const items = (Array.isArray(o.items) ? o.items : []).filter((l) => !(l && !l.stock_id && String(l.name).toLowerCase() === 'shipping')).map((l) => [l.name, l.color, l.size].filter(Boolean).join(' ') + ' ×' + l.qty).join(', ');
  return { kind: 'regorder', id: o.id, created: o.created_at, name: o.customer_name, phone: o.phone, email: o.email,
    what: o.order_number + ' · ' + (items || 'Register order'), total: Number(o.total_cents) / 100, paidText: 'Paid at the register',
    fulfillment: o.fulfillment === 'shipping' ? 'Ship to ' + o.address + ' ($8.95 paid)' : 'Pickup',
    status: REG_STATUS[o.status] || o.status, stage: stageOf('regorder', o.status),
    notes: [o.note, o.tracking_number ? 'Tracking: ' + (o.carrier ? o.carrier + ' ' : '') + o.tracking_number : '', o.customer_id ? 'Saved to the customer\'s account' : ''].filter(Boolean).join(' · '), received: 0, raw: o };
}

// Sales = money received (paid orders and register sales, less refunds), grouped by the day the order was placed.
function salesTotals(orders, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const ranges = { today: day, week: day - 6 * 864e5, month: new Date(now.getFullYear(), now.getMonth(), 1).getTime() };
  const out = {}; for (const k in ranges) out[k] = { amount: 0, count: 0 };
  out.christmas = { amount: 0, count: 0 };
  for (const o of orders) {
    const r = Number(o.received) || 0; if (r <= 0) continue;
    const t = Date.parse(o.created);
    for (const k in ranges) if (Number.isFinite(t) && t >= ranges[k] && t <= now.getTime() + 864e5) { out[k].amount += r; out[k].count++; }
    if (o.kind === 'christmas' || o.kind === 'register') { out.christmas.amount += r; out.christmas.count++; }
  }
  for (const k in out) out[k].amount = Math.round(out[k].amount * 100) / 100;
  return out;
}

function mount() {
  const root = document.getElementById('all-orders-root');
  if (!root || root.dataset.mounted) return;
  root.dataset.mounted = 'true';
  const PA = window.PA;
  let orders = [], problems = [], filter = 'active', query = '', busy = false, contacts = [];
  const pending = new Map(); // Christmas actions keep their request id until the result is certain

  const status = E('p', 'Loading all orders…', 'owner-flag'); status.setAttribute('role', 'status');
  const head = E('div', null, 'ao-head');
  const title = E('h2', 'All Orders');
  const addBtn = E('button', '+ Add an order', 'btn primary'); addBtn.type = 'button';
  const refresh = E('button', 'Refresh', 'btn ghost sm'); refresh.type = 'button';
  head.append(title, addBtn, refresh);
  const search = E('input'); search.type = 'search'; search.className = 'field ao-search'; search.placeholder = 'Search name, phone, item or order #'; search.setAttribute('aria-label', 'Search orders');
  const chips = E('div', null, 'ao-chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Show');
  const FILTERS = [['active', 'To do'], ['all', 'All'], ['regorder', 'Register orders'], ['christmas', 'Christmas'], ['website', 'Website'], ['manual', 'Added by you'], ['register', 'In person'], ['done', 'Done']];
  for (const [k, label] of FILTERS) { const b = E('button', label, 'ao-chip'); b.type = 'button'; b.dataset.filter = k; chips.append(b); }
  const sales = E('section', null, 'ao-sales'); sales.setAttribute('aria-label', 'Sales totals');
  const formBox = E('div'); formBox.hidden = true;
  const list = E('div', null, 'ao-list');
  root.replaceChildren(head, E('p', 'Every order in one place: register orders (pickup or ship), Christmas shop, website, ones you added, and in-person sales. Newest first.', 'owner-mini'), sales, search, chips, status, formBox, list);

  async function token() {
    if (!PA?.ready) throw Error('Account connection unavailable.');
    const { data, error } = await PA.db.auth.getSession();
    if (error || !data?.session?.access_token) throw Error('Sign in again to load Christmas orders.');
    return data.session.access_token;
  }
  async function seasonal(path, body) {
    const r = await fetch(SEASONAL + '/' + path, { method: body ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + await token(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data; try { data = await r.json(); } catch { data = null; }
    if (!r.ok) { const e = Error(typeof data?.error === 'string' ? data.error : 'Christmas shop unavailable.'); e.status = r.status; throw e; }
    return data;
  }
  async function regOrders(path, body) {
    const r = await fetch(REG_ORDERS + '/' + path, { method: body ? 'POST' : 'GET', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer ' + await token(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let data; try { data = await r.json(); } catch { data = null; }
    if (!r.ok) throw Error(typeof data?.error === 'string' ? data.error : 'Register orders unavailable.');
    return data;
  }
  const rows = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };

  async function load() {
    if (busy) return; busy = true; status.textContent = 'Loading all orders…';
    const next = []; problems = [];
    const jobs = [
      (async () => { const d = await regOrders('list'); for (const o of Array.isArray(d) ? d : []) next.push(fromRegisterOrder(o)); })().catch((e) => problems.push('Register orders: ' + e.message)),
      (async () => { const d = await seasonal('dashboard'); for (const o of d.online || []) next.push(fromChristmas(o)); for (const p of d.pos || []) next.push(fromRegister(p)); })().catch((e) => problems.push('Christmas shop: ' + e.message)),
      (async () => { const [o, pay] = await Promise.all([rows(PA.db.from('customer_orders').select('*').order('created_at', { ascending: false }).limit(300)), rows(PA.db.from('customer_order_payments').select('order_id,amount'))]); for (const x of o) next.push(fromWebsite(x, pay)); })().catch((e) => problems.push('Website orders: ' + (e.message || 'unavailable'))),
      (async () => { const [m, c] = await Promise.all([rows(PA.db.from('manual_business_orders').select('*').order('created_at', { ascending: false }).limit(300)), rows(PA.db.from('customer_contacts').select('id,full_name,phone,email').limit(1000))]); contacts = c; for (const x of m) next.push(fromManual(x, c)); })().catch((e) => problems.push('Your added orders: ' + (e.message || 'unavailable'))),
    ];
    await Promise.all(jobs);
    if (!root.isConnected) return;
    orders = next.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
    busy = false; draw();
  }

  function visible() {
    const q = query.trim().toLowerCase(), qd = digits(q);
    return orders.filter((o) => {
      if (filter === 'active' && !['new', 'making', 'ready'].includes(o.stage)) return false;
      if (filter === 'done' && o.stage !== 'done') return false;
      if (['christmas', 'website', 'manual', 'register', 'regorder'].includes(filter) && o.kind !== filter) return false;
      if (!q) return true;
      const hay = [o.name, o.what, o.email, o.status, String(o.id).slice(0, 8)].join(' ').toLowerCase();
      return hay.includes(q) || (qd.length >= 3 && digits(o.phone).includes(qd));
    });
  }

  function draw() {
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
    const shown = visible();
    const todo = orders.filter((o) => ['new', 'making', 'ready'].includes(o.stage)).length;
    title.textContent = 'All Orders (' + orders.length + ')';
    const tot = salesTotals(orders);
    const tile = (label, x) => { const d = E('div', null, 'ao-tile'); d.append(E('span', label, 'ao-tile-label'), E('strong', usd(x.amount), 'ao-tile-amount'), E('span', x.count + ' paid order' + (x.count === 1 ? '' : 's'), 'ao-tile-sub')); return d; };
    sales.replaceChildren(tile('Today', tot.today), tile('Last 7 days', tot.week), tile('This month', tot.month), tile('🎄 Christmas shop (all)', tot.christmas),
      E('p', 'Money received: paid orders and in-person sales, less refunds. Unpaid orders are not counted.' + (problems.length ? ' Some orders did not load, so these may be low.' : ''), 'ao-sales-note'));
    status.textContent = (problems.length ? '⚠ Some orders could not load: ' + problems.join(' · ') + '. ' : '') + todo + ' order(s) to do.';
    list.replaceChildren(...(shown.length ? shown.map(card) : [E('div', filter === 'active' ? 'Nothing to do right now. Tap "All" to see every order.' : 'No orders match.', 'owner-empty')]));
  }

  function button(label, cls, fn) { const b = E('button', label, 'btn ' + (cls || 'ghost') + ' sm'); b.type = 'button'; b.addEventListener('click', fn); return b; }

  function card(o) {
    const a = E('article', null, 'ao-card ao-' + o.stage);
    const top = E('div', null, 'ao-top');
    const who = E('div'); who.append(E('strong', (o.name || 'Customer') + (o.total != null ? ' — ' + usd(o.total) : ''), 'ao-name'), E('div', KIND_LABEL[o.kind] + ' · #' + String(o.id).slice(0, 8).toUpperCase() + (o.created ? ' · ' + when(o.created) : ''), 'ao-sub'));
    top.append(who, E('span', STAGE_LABEL[o.stage] + (o.status && o.status !== STAGE_LABEL[o.stage] ? ' · ' + o.status : ''), 'ao-pill ao-pill-' + o.stage));
    a.append(top, E('p', o.what, 'ao-what'));
    const facts = [o.paidText, o.fulfillment].filter(Boolean).join(' · ');
    if (facts) a.append(E('p', facts, 'ao-facts'));
    if (o.notes) a.append(E('p', o.notes, 'ao-notes'));
    const contact = E('div', null, 'ao-actions');
    const ph = goodPhone(o.phone), em = goodEmail(o.email);
    if (ph) { const c = E('a', '📞 Call', 'btn ghost sm'); c.href = 'tel:' + ph; const t = E('a', '💬 Text', 'btn ghost sm'); t.href = 'sms:' + ph; contact.append(c, t); }
    if (em) { const m = E('a', '✉️ Email', 'btn ghost sm'); m.href = 'mailto:' + em + '?subject=' + encodeURIComponent('Your Persen Apparel order #' + String(o.id).slice(0, 8).toUpperCase()); contact.append(m); }
    if (window.PersenReceiptPrint && o.kind !== 'register') contact.append(button('🧾 Print', 'ghost', () => window.PersenReceiptPrint.open(o.kind === 'website' ? 'order' : o.kind === 'manual' ? 'manual-order' : 'christmas', o.raw)));
    if (contact.children.length) a.append(contact);
    const acts = actionsFor(o);
    if (acts.length) { const row = E('div', null, 'ao-actions ao-status'); row.append(...acts); a.append(row); }
    return a;
  }

  function actionsFor(o) {
    if (o.kind === 'register') return [];
    if (o.kind === 'regorder') {
      const r = o.raw, ship = r.fulfillment === 'shipping', out = [];
      if (r.status === 'received') out.push(button(ship ? '📦 Packed, ready to ship' : '📦 Ready for pickup', 'primary', () => regUpdate(o, { status: 'ready' }, ship ? 'Mark ' + r.order_number + ' packed and ready to ship?' : 'Mark ' + r.order_number + ' ready for pickup?')));
      if (['received', 'ready'].includes(r.status) && ship) out.push(button('🚚 Shipped + tracking', 'primary', (ev) => {
        const card = ev?.target?.closest?.('.ao-card'); if (!card || card.querySelector('.ao-ship-form')) return;
        const f = E('form', null, 'ao-ship-form ao-actions');
        const carrier = E('select'); carrier.className = 'field'; carrier.setAttribute('aria-label', 'Carrier');
        for (const c of ['USPS', 'UPS', 'FedEx', 'Other']) { const op = E('option', c); op.value = c; carrier.append(op); }
        const track = E('input'); track.className = 'field'; track.placeholder = 'Tracking number'; track.maxLength = 64; track.setAttribute('aria-label', 'Tracking number');
        const save = E('button', 'Save as shipped', 'btn primary sm'); save.type = 'submit';
        f.append(carrier, track, save);
        f.addEventListener('submit', (e) => { e.preventDefault(); const t = track.value.trim();
          if (t && !/^[A-Za-z0-9-]{5,64}$/.test(t)) { status.textContent = 'Check the tracking number (letters, numbers and dashes).'; return; }
          void regUpdate(o, { status: 'shipped', carrier: carrier.value, tracking_number: t || null }, null); });
        card.append(f); track.focus();
      }));
      if (['received', 'ready'].includes(r.status) && !ship) out.push(button('🎉 Picked up', 'primary', () => regUpdate(o, { status: 'picked_up' }, 'Mark ' + r.order_number + ' picked up?')));
      if (['received', 'ready'].includes(r.status)) out.push(button('✖ Cancel', 'ghost', () => regUpdate(o, { status: 'cancelled' }, 'Cancel ' + r.order_number + '? Refund the sale from the register if needed.')));
      if (['shipped', 'picked_up', 'cancelled'].includes(r.status)) out.push(button('↩ Reopen', 'ghost', () => regUpdate(o, { status: 'received' }, 'Reopen ' + r.order_number + '?')));
      return out;
    }
    if (o.kind === 'christmas') {
      const r = o.raw, out = [], active = ['reserved', 'confirmed', 'ready'].includes(r.status);
      if (!uuid.test(r.id)) return out;
      const edit = button('✏️ Edit details', 'ghost', () => openChristmasForm(o));
      if (!active) return r.status === 'fulfilled' ? [edit] : out;
      const pay = r.method === 'venmo' ? 'Venmo' : 'cash';
      if (r.paid === 0 && r.total > 0) out.push(button('✅ Mark paid (' + pay + ' ' + usd(r.total / 100) + ')', 'primary', () => christmas(o, { action: 'paid', order: r.id, method: r.method, cents: r.total }, 'Did you receive ' + usd(r.total / 100) + ' by ' + pay + ' from ' + (o.name || 'this customer') + '?')));
      if (r.status === 'reserved' && (r.method !== 'venmo' || r.paid === r.total)) out.push(button('👍 Confirm order', 'primary', () => christmas(o, { action: 'confirm', order: r.id }, 'Confirm this order?')));
      if (r.status === 'confirmed') out.push(button('📦 Ready', 'primary', () => christmas(o, { action: 'ready', order: r.id }, 'Mark this order ready for ' + (r.fulfillment === 'shipping' ? 'shipping' : 'pickup') + '?')));
      if (r.status === 'ready' && r.paid === r.total && r.refunded === 0 && r.total > 0) {
        if (r.fulfillment === 'shipping') out.push(button('🚚 Add tracking (Christmas Store)', 'ghost', () => { document.querySelector('.owner-nav button[data-id="seasonal-tracker"]')?.click(); }));
        else out.push(button('🎉 Picked up', 'primary', () => christmas(o, { action: 'fulfill', order: r.id }, 'Mark this order picked up?')));
      }
      if (r.paid === 0) out.push(button('✖ Cancel order', 'ghost', () => christmas(o, { action: 'cancel', order: r.id }, 'Cancel this unpaid order and put its items back in stock?')));
      out.push(edit);
      return out;
    }
    const table = o.kind === 'website' ? 'customer_orders' : 'manual_business_orders';
    const steps = [['🛠 Making it', 'In production'], ['📦 Ready', 'Ready for pickup'], ['🎉 Done', 'Completed'], ['✖ Cancel', 'Cancelled']];
    const out = steps.filter(([, s]) => s !== o.status && !(o.stage === 'cancelled' && s !== 'Received')).map(([label, s]) => button(label, s === 'Cancelled' ? 'ghost' : 'primary', () => setStatus(o, table, s)));
    if (o.stage === 'cancelled' || o.stage === 'done') out.push(button('↩ Reopen', 'ghost', () => setStatus(o, table, 'Received')));
    if (o.kind === 'manual') out.push(button('✏️ Edit', 'ghost', () => openForm(o)));
    if (o.kind === 'website') out.push(button('💵 Payments (Orders page)', 'ghost', () => document.querySelector('.owner-nav button[data-id="orders"]')?.click()));
    return out;
  }

  async function regUpdate(o, change, question) {
    if (busy || !uuid.test(o.raw?.id || '')) return;
    if (question && !window.confirm(question)) return;
    busy = true; status.textContent = 'Saving…';
    try {
      const saved = await regOrders('update', { id: o.raw.id, ...change });
      if (!saved || saved.id !== o.raw.id) throw Error('The change was not confirmed.');
      busy = false; await load(); status.textContent = 'Saved. ' + status.textContent;
    } catch (e) { busy = false; status.textContent = 'Not saved: ' + (e.message || 'error') + '. Refresh to check.'; }
  }

  async function setStatus(o, table, next) {
    if (busy || !STATUSES.includes(next)) return;
    if (!window.confirm('Change ' + (o.name || 'this order') + ' to "' + next + '"?')) return;
    busy = true; status.textContent = 'Saving…';
    try {
      const { data, error } = await PA.db.from(table).update({ status: next }).eq('id', o.id).select('id');
      if (error) throw error;
      if (!data || data.length !== 1) throw Error('The change was not confirmed.');
      busy = false; await load(); status.textContent = 'Saved. ' + status.textContent;
    } catch (e) { busy = false; status.textContent = 'Not saved: ' + (e.message || 'error') + '. Refresh to check.'; }
  }

  async function christmas(o, change, question) {
    if (busy) return;
    const prior = pending.get(o.id);
    if (prior && JSON.stringify(prior.change) !== JSON.stringify(change)) { status.textContent = 'An earlier change to this order may still be saving. Tap Refresh to check before trying something else.'; return; }
    if (!window.confirm(question)) return;
    const req = prior || { request: crypto.randomUUID(), change };
    pending.set(o.id, req); busy = true; status.textContent = 'Saving…';
    try {
      const r = await seasonal('manage', req);
      if (!r?.ok) throw Error('Change not confirmed.');
      pending.delete(o.id); busy = false; await load(); status.textContent = 'Saved. ' + status.textContent;
    } catch (e) {
      if ([400, 401, 403, 409, 413, 415, 422].includes(e.status)) pending.delete(o.id);
      busy = false; status.textContent = 'Not saved: ' + e.message + ' Tap Refresh to check. Tapping the same button again retries safely.';
    }
  }

  function field(label, input) { const l = E('label', null, 'ao-field'); l.append(E('span', label, 'form-label'), input); return l; }
  function openForm(edit) {
    const n = edit ? parseNotes(edit.raw.internal_notes) : {};
    const f = E('form', null, 'owner-section ao-form'); f.noValidate = false;
    const mk = (type, name, value, attrs = {}) => { const i = E(type === 'textarea' ? 'textarea' : 'input'); if (type !== 'textarea') i.type = type; i.name = name; i.className = type === 'textarea' ? 'textarea' : 'field'; if (value != null) i.value = value; Object.assign(i, attrs); return i; };
    const name = mk('text', 'name', edit?.raw.customer_name, { required: true, maxLength: 150 });
    const phone = mk('tel', 'phone', n.Phone || '', { maxLength: 40, inputMode: 'tel' });
    const email = mk('email', 'email', n.Email || '', { maxLength: 200 });
    const what = mk('text', 'what', edit?.raw.title, { required: true, maxLength: 180, placeholder: 'e.g. 2 red Christmas hoodies, size M' });
    const qty = mk('number', 'qty', edit?.raw.quantity ?? 1, { min: 1, max: 100000, required: true, inputMode: 'numeric' });
    const price = mk('number', 'price', n.Price ? String(n.Price).replace(/[^0-9.]/g, '') : '', { min: 0, max: 100000, step: '0.01', inputMode: 'decimal', placeholder: '0.00' });
    const paid = mk('checkbox', 'paid'); paid.checked = n.Paid === 'Yes'; paid.className = '';
    const due = mk('date', 'due', edit?.raw.due_date || '');
    const notes = mk('textarea', 'notes', n.rest || '', { maxLength: 2000, rows: 2 });
    const paidLabel = E('label', null, 'ao-check'); paidLabel.append(paid, document.createTextNode(' Already paid'));
    const save = E('button', edit ? 'Save changes' : 'Add order', 'btn primary'); save.type = 'submit';
    const cancel = E('button', 'Cancel', 'btn ghost'); cancel.type = 'button'; cancel.addEventListener('click', () => { formBox.hidden = true; formBox.replaceChildren(); });
    const btns = E('div', null, 'ao-actions'); btns.append(save, cancel);
    f.append(E('h3', edit ? 'Edit order' : 'Add an order (Instagram, text, call, in person)'), field('Customer name *', name), field('Phone', phone), field('Email', email), field('What they ordered *', what), field('Quantity *', qty), field('Price ($)', price), paidLabel, field('Due date', due), field('Notes', notes), btns);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); if (busy || !f.reportValidity()) return;
      const p = price.value === '' ? '' : Number(price.value);
      if (p !== '' && !(p >= 0 && p <= 100000)) { status.textContent = 'Check the price.'; return; }
      if (email.value && !goodEmail(email.value)) { status.textContent = 'Check the email address.'; return; }
      const row = { customer_name: name.value.trim(), title: what.value.trim(), quantity: Number(qty.value), due_date: due.value || null,
        internal_notes: buildNotes({ phone: phone.value.trim(), email: email.value.trim(), price: p, paid: paid.checked, notes: notes.value.trim() }) };
      if (!row.customer_name || !row.title || !Number.isInteger(row.quantity) || row.quantity < 1) { status.textContent = 'Fill in the name, what they ordered and the quantity.'; return; }
      busy = true; save.disabled = true; status.textContent = 'Saving…';
      try {
        const q = edit ? PA.db.from('manual_business_orders').update(row).eq('id', edit.id) : PA.db.from('manual_business_orders').insert({ ...row, status: 'Received' });
        const { data, error } = await q.select('id');
        if (error) throw error;
        if (!data || data.length !== 1) throw Error('The order was not confirmed.');
        formBox.hidden = true; formBox.replaceChildren(); busy = false; filter = 'active'; await load(); status.textContent = (edit ? 'Order updated. ' : 'Order added. ') + status.textContent;
      } catch (e) { busy = false; save.disabled = false; status.textContent = 'Not saved: ' + (e.message || 'error'); }
    });
    formBox.replaceChildren(f); formBox.hidden = false; name.focus(); formBox.scrollIntoView({ block: 'nearest' });
  }

  // Christmas orders: correct the customer's contact details (items, prices and payment never change here).
  function openChristmasForm(o) {
    const r = o.raw, ship = r.fulfillment === 'shipping', shipped = ship && !!r.shipped_at;
    const f = E('form', null, 'owner-section ao-form');
    const mk = (type, name, value, attrs = {}) => { const i = E(type === 'textarea' ? 'textarea' : 'input'); if (type !== 'textarea') i.type = type; i.name = name; i.className = type === 'textarea' ? 'textarea' : 'field'; i.value = value || ''; Object.assign(i, attrs); return i; };
    const name = mk('text', 'name', r.contact_name, { required: true, minLength: 2, maxLength: 100 });
    const phone = mk('tel', 'phone', r.phone, { required: true, minLength: 7, maxLength: 32, inputMode: 'tel' });
    const email = mk('email', 'email', r.email, { required: true, maxLength: 254 });
    const gift = mk('textarea', 'gift', r.gift_message, { maxLength: 250, rows: 2 });
    const address = mk('text', 'address', r.address, { required: ship, minLength: 10, maxLength: 300, readOnly: shipped });
    const save = E('button', 'Save changes', 'btn primary'); save.type = 'submit';
    const cancel = E('button', 'Cancel', 'btn ghost'); cancel.type = 'button'; cancel.addEventListener('click', () => { formBox.hidden = true; formBox.replaceChildren(); });
    const btns = E('div', null, 'ao-actions'); btns.append(save, cancel);
    f.append(E('h3', 'Edit details · Christmas order #' + String(r.id).slice(0, 8).toUpperCase()),
      E('p', 'Fix the customer\'s name, phone, email' + (ship ? ', address' : '') + ' or gift message. Items, prices and payment stay the same. The customer is not emailed.', 'owner-mini'),
      field('Customer name *', name), field('Phone *', phone), field('Email *', email));
    if (ship) f.append(field(shipped ? 'Shipping address (already shipped, cannot change)' : 'Shipping address *', address));
    f.append(field('Gift message', gift), btns);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); if (busy || !f.reportValidity()) return;
      if (!goodEmail(email.value)) { status.textContent = 'Check the email address.'; return; }
      const change = { action: 'details', order: r.id, name: name.value.trim(), email: email.value.trim().toLowerCase(), phone: phone.value.trim(), gift: gift.value.trim() };
      if (ship) change.address = address.value.trim();
      await christmas(o, change, 'Save the new details for ' + change.name + '?');
      if (!pending.has(o.id) && /^Saved\./.test(status.textContent)) { formBox.hidden = true; formBox.replaceChildren(); }
    });
    formBox.replaceChildren(f); formBox.hidden = false; name.focus(); formBox.scrollIntoView({ block: 'nearest' });
  }

  addBtn.addEventListener('click', () => openForm(null));
  refresh.addEventListener('click', () => load());
  search.addEventListener('input', () => { query = search.value; draw(); });
  chips.addEventListener('click', (e) => { const b = e.target.closest('[data-filter]'); if (!b) return; filter = b.dataset.filter; draw(); });
  load();
}
window.PersenAllOrders = { salesTotals, mount, parseNotes, buildNotes };
})();
