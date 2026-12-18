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
const STAGE_LABEL = { waiting: '✍️ Waiting for approval', new: 'To make', making: 'Making', ready: 'Ready', done: 'Done', cancelled: 'Cancelled' };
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

// A charge on the invoice that is not a garment to make, like "2XL fee", "Setup fee" or "Shipping".
const FEE_WORDS = /\b(fees?|surcharge|upcharge|setup|set-up|shipping|delivery|rush|discount|tax|deposit|digitizing)\b/i;
function isFeeLine(x) { return FEE_WORDS.test(String(x?.name || '')); }
// Sizes per garment, e.g. "White hoodie: M 2 · XXL 2". Only lines that carry a size.
const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', 'XXXL', '3XL', '4XL', '5XL'];
function sizesOf(o) {
  const groups = new Map();
  for (const l of o.lines || []) {
    if (l.fee || !l.size || !(Number(l.qty) > 0)) continue;
    const g = l.garment || l.name, m = groups.get(g) || new Map();
    m.set(l.size, (m.get(l.size) || 0) + Number(l.qty)); groups.set(g, m);
  }
  const rank = (s) => { const i = SIZE_ORDER.indexOf(String(s).toUpperCase().replace(/\s+/g, '')); return i < 0 ? 99 : i; };
  return [...groups].map(([g, m]) => { const parts = [...m].sort((a, b) => rank(a[0]) - rank(b[0]) || String(a[0]).localeCompare(String(b[0]))); return { garment: g, sizes: parts, total: parts.reduce((n, p) => n + p[1], 0) }; });
}
// What the invoice says about a line beyond its name: the color / garment description and the design (print placement).
function lineDetail(x) {
  const name = String(x.name || '').trim().toLowerCase(), desc = String(x.description || '').trim(), design = String(x.design || '').trim();
  return [desc && desc.toLowerCase() !== name ? desc : '', design ? 'Design: ' + design : ''].filter(Boolean).join(' · ').slice(0, 300);
}
// Notes on the invoice that help when making it (customer-facing notes minus the deposit line, then your private notes).
function invoiceNotes(inv) {
  const pub = String(inv.public_notes || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^deposit\s*:/i.test(l)).join(' · ');
  const priv = String(inv.internal_notes || '').trim();
  return [pub && 'Invoice notes: ' + pub, priv && 'Private notes: ' + priv].filter(Boolean).join('\n').slice(0, 1200);
}
// Signed invoices and estimates are orders too: their production step lives in production_stage.
const INV_STAGE = { approved: 'new', printing: 'making', ready: 'ready', picked_up: 'done', shipped: 'done' };
function fromInvoice(inv, payments, waiting, unsigned = waiting) {
  const est = inv.document_type === 'Estimate', total = Number(inv.total || 0);
  const paid = Math.round((payments || []).filter((p) => p.invoice_id === inv.id).reduce((n, p) => n + Number(p.amount || 0), 0) * 100) / 100;
  const st = inv.production_stage || 'approved';
  // Fee lines (like a 2XL fee) stay in the list so saved progress keeps its place, but they are not pieces to make.
  const lines = (Array.isArray(inv.line_items) ? inv.line_items : []).map((x) => {
    const fee = isFeeLine(x), desc = String(x.description || '').trim();
    return { name: [x.name || x.description, x.color, x.size && 'Size ' + x.size].filter(Boolean).join(' ') || 'Item', qty: fee ? 0 : Number(x.quantity) || 1, detail: fee ? '' : lineDetail(x), fee,
      size: fee ? '' : String(x.size || '').trim(), garment: [desc && desc.toLowerCase() !== String(x.name || '').trim().toLowerCase() ? desc : x.name || 'Item', x.color].filter(Boolean).join(' ') };
  });
  return { kind: 'invoice', id: inv.id, number: inv.invoice_number || '', created: inv.created_at, name: inv.customer_name || inv.customer_organization, phone: inv.customer_phone, email: inv.customer_email,
    what: lines.filter((l) => !l.fee).map((l) => l.name + ' ×' + l.qty).join(', ') || (est ? 'Estimate' : 'Invoice'), total: total || null,
    paidText: est ? (unsigned ? 'Estimate' : 'Estimate (signed)') : paid >= total && total > 0 ? 'Paid' : paid > 0 ? 'Paid ' + usd(paid) + ' of ' + usd(total) : 'Not paid yet',
    pay: est ? '' : paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid', owed: est ? 0 : Math.max(0, total - paid),
    fulfillment: inv.due_date ? 'Due ' + inv.due_date : '', status: waiting ? (inv.status === 'Draft' ? 'Draft' : 'Not signed yet') : st === 'shipped' ? 'Shipped' : st === 'picked_up' ? 'Picked up' : unsigned ? 'Not signed online' : '', stage: waiting ? 'waiting' : INV_STAGE[st] || 'new',
    notes: invoiceNotes(inv), received: 0, lines, raw: inv };
}
// The same few facts for every kind of order, so one list can show them side by side.
function linesOf(o) {
  const r = o.raw || {};
  if (o.lines) return o.lines;
  if (o.kind === 'christmas' || o.kind === 'regorder') return (Array.isArray(r.items) ? r.items : []).filter((l) => l && !(!l.stock_id && String(l.name).toLowerCase() === 'shipping')).map((l) => ({ name: [l.name, l.color, l.size].filter(Boolean).join(' '), qty: Number(l.qty) || 1, size: String(l.size || '').trim(), garment: [l.name, l.color].filter(Boolean).join(' ') }));
  if (o.kind === 'website') return [{ name: [r.limited_item_title || r.title, r.item_size && 'Size ' + r.item_size].filter(Boolean).join(' ') || 'Order item', qty: Number(r.item_quantity) || 1 }];
  if (o.kind === 'manual') return [{ name: r.title || 'Order', qty: Number(r.quantity) || 1 }];
  return [];
}
function payOf(o) {
  if (o.pay !== undefined) return o.pay;
  const r = o.raw || {};
  if (o.kind === 'register' || o.kind === 'regorder') return 'paid';
  if (o.kind === 'christmas') return Number(r.paid) >= Number(r.total) && Number(r.total) > 0 ? 'paid' : Number(r.paid) > 0 ? 'partial' : 'unpaid';
  if (o.kind === 'website') return !o.total ? '' : o.received >= o.total ? 'paid' : o.received > 0 ? 'partial' : 'unpaid';
  if (o.kind === 'manual') return /^Paid$/.test(o.paidText) ? 'paid' : /Not paid/.test(o.paidText) ? 'unpaid' : '';
  return '';
}
function shipOf(o) {
  const r = o.raw || {};
  if (o.kind === 'christmas') return r.fulfillment === 'shipping' ? 'Ship' : r.fulfillment === 'delivery' ? 'Delivery' : 'Pickup';
  if (o.kind === 'regorder') return r.fulfillment === 'shipping' ? 'Ship' : 'Pickup';
  if (o.kind === 'website' && r.fulfillment) return /ship/i.test(r.fulfillment) ? 'Ship' : /deliver/i.test(r.fulfillment) ? 'Delivery' : 'Pickup';
  return '';
}
function finish(o) {
  o.lines = linesOf(o); o.pay = payOf(o); o.ship = shipOf(o);
  if (o.owed === undefined) o.owed = o.pay === 'paid' || !o.total ? 0 : Math.max(0, Number(o.total) - (Number(o.received) || 0));
  if (!o.number) o.number = o.kind === 'regorder' && o.raw?.order_number ? o.raw.order_number : o.kind === 'manual' && String(o.created || '') >= NEW_NUMBERS ? shortNumber(o.id) : '#' + String(o.id).slice(0, 8).toUpperCase();
  o.pieces = o.lines.reduce((n, l) => n + (Number(l.qty) || 0), 0);
  return o;
}

// ---------- plan: priority, needed-by, outsourced, estimated dates ----------
// Saved in cc_order_meta (one row per order). Turnaround days live in cc_pricing key 'production'.
const DEF_TURN = Object.freeze({ inhouse: { new: 3, making: 2 }, outsourced: { new: 7, making: 7 }, ship: 4 });
const PRIORITY = { rush: { label: '🔥 Rush', rank: 0 }, high: { label: '⬆ High', rank: 1 }, normal: { label: 'Normal', rank: 2 } };
const clampDays = (v, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n <= 60 ? n : d; };
function normTurn(v) {
  const x = v && typeof v === 'object' ? v : {};
  return { inhouse: { new: clampDays(x.inhouse?.new, DEF_TURN.inhouse.new), making: clampDays(x.inhouse?.making, DEF_TURN.inhouse.making) },
    outsourced: { new: clampDays(x.outsourced?.new, DEF_TURN.outsourced.new), making: clampDays(x.outsourced?.making, DEF_TURN.outsourced.making) },
    ship: clampDays(x.ship, DEF_TURN.ship) };
}
const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
// Add working days (Mon–Fri).
function addBiz(date, days) {
  const d = dayStart(date); let n = Math.max(0, Math.ceil(Number(days) || 0));
  while (n > 0) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) n--; }
  return d;
}
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const shortDay = (d) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const parseDay = (v) => { if (!v) return null; const t = new Date(String(v).length === 10 ? v + 'T12:00:00' : v); return Number.isNaN(t.getTime()) ? null : dayStart(t); };
// When will it be ready (and arrive, if shipped)? Counted from when the order entered its current step.
function etaOf(o, meta, turn, now = new Date()) {
  if (!['new', 'making', 'ready'].includes(o.stage)) return null;
  const t = meta.outsourced ? turn.outsourced : turn.inhouse, today = dayStart(now);
  const start = (meta.stage === o.stage && meta.stage_at) || (o.stage === 'new' ? o.created : (o.raw?.updated_at || o.created)) || now;
  let ready = o.stage === 'ready' ? today : addBiz(start, o.stage === 'new' ? t.new + t.making : t.making);
  const late = o.stage !== 'ready' && ready < today, wasDue = ready;
  if (late) ready = today;
  const arrives = o.ship === 'Ship' ? addBiz(ready, turn.ship) : null;
  const needed = parseDay(meta.needed_by);
  const risk = !!needed && (arrives || ready) > needed;
  return { ready, late, wasDue, arrives, needed, risk };
}
function etaText(e) {
  if (!e) return '';
  const parts = [];
  if (e.late) parts.push('⚠ Late — was due ' + shortDay(e.wasDue));
  else parts.push(e.ready.getTime() === dayStart(new Date()).getTime() ? 'Ready today' : 'Ready ~' + shortDay(e.ready));
  if (e.arrives) parts.push('Arrives ~' + shortDay(e.arrives));
  if (e.needed) parts.push((e.risk ? '⚠ ' : '') + 'Needed by ' + shortDay(e.needed));
  return parts.join(' · ');
}
let metaState = { ready: false, map: new Map(), turn: normTurn(null) };
async function loadMeta() {
  const PA = window.PA, map = new Map();
  try {
    const { data, error } = await PA.db.from('cc_order_meta').select('*').limit(5000);
    if (error) throw error;
    for (const r of data || []) map.set(r.order_kind + ':' + r.order_ref, r);
    let turn = normTurn(null);
    try { const { data: p } = await PA.db.from('cc_pricing').select('key,value').eq('key', 'production'); const row = (p || []).find((x) => x.key === 'production'); if (row) turn = normTurn(row.value); } catch (_) { /* defaults */ }
    metaState = { ready: true, map, turn };
  } catch (_) { metaState = { ready: false, map, turn: metaState.turn }; }
}
async function saveMeta(o, patch) {
  const row = { order_kind: o.kind, order_ref: String(o.id), ...patch, updated_at: new Date().toISOString() };
  const { error } = await window.PA.db.from('cc_order_meta').upsert(row, { onConflict: 'order_kind,order_ref' });
  if (error) throw error;
  const k = o.kind + ':' + o.id, merged = { priority: 'normal', outsourced: false, ...(metaState.map.get(k) || {}), ...row };
  metaState.map.set(k, merged);
  o.meta = merged; o.eta = etaOf(o, merged, metaState.turn);
  return merged;
}
// Remember when an order moved to a new step, so the estimate counts from that day.
async function trackStages(orders) {
  if (!metaState.ready) return;
  const now = new Date().toISOString();
  const rowsToSave = orders.filter((o) => o.kind !== 'register' && o.stage !== 'waiting' && (o.meta.stage ? o.meta.stage !== o.stage : ['making', 'ready'].includes(o.stage)))
    .map((o) => ({ order_kind: o.kind, order_ref: String(o.id), stage: o.stage, stage_at: now, updated_at: now })).slice(0, 200);
  if (!rowsToSave.length) return;
  try {
    const { error } = await window.PA.db.from('cc_order_meta').upsert(rowsToSave, { onConflict: 'order_kind,order_ref' });
    if (error) return;
    for (const r of rowsToSave) { const k = r.order_kind + ':' + r.order_ref; metaState.map.set(k, { priority: 'normal', outsourced: false, ...(metaState.map.get(k) || {}), ...r }); }
  } catch (_) { /* estimates fall back to the order dates */ }
}
function applyMeta(o) {
  o.meta = { priority: 'normal', outsourced: false, ...(metaState.map.get(o.kind + ':' + o.id) || {}) };
  o.eta = etaOf(o, o.meta, metaState.turn);
  return o;
}
// Open orders: rush first, then late, then the soonest ready date.
function workSort(a, b) {
  const pa = PRIORITY[a.meta?.priority]?.rank ?? 2, pb = PRIORITY[b.meta?.priority]?.rank ?? 2;
  if (pa !== pb) return pa - pb;
  const la = a.eta?.late || a.eta?.risk ? 0 : 1, lb = b.eta?.late || b.eta?.risk ? 0 : 1;
  if (la !== lb) return la - lb;
  const ra = a.eta ? (a.eta.needed && a.eta.needed < a.eta.ready ? a.eta.needed : a.eta.ready).getTime() : Infinity;
  const rb = b.eta ? (b.eta.needed && b.eta.needed < b.eta.ready ? b.eta.needed : b.eta.ready).getTime() : Infinity;
  if (ra !== rb) return ra - rb;
  return String(a.created || '').localeCompare(String(b.created || ''));
}

// ---------- loading (shared by the Orders page and Home) ----------
async function token() {
  const PA = window.PA;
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
const signedDoc = (a) => a?.status === 'Fully Signed'; // same rule as the Production board and Drafts & approvals
let cache = null, inflight = null, contactsCache = [];
async function loadAll(force) {
  if (!force && cache && Date.now() - cache.at < 60000) return cache;
  if (inflight) return inflight;
  inflight = (async () => {
    const PA = window.PA, next = [], problems = [];
    await Promise.all([
      loadMeta(),
      (async () => { const d = await regOrders('list'); for (const o of Array.isArray(d) ? d : []) next.push(fromRegisterOrder(o)); })().catch((e) => problems.push('Register orders: ' + e.message)),
      (async () => { const d = await seasonal('dashboard'); for (const o of d.online || []) next.push(fromChristmas(o)); for (const p of d.pos || []) next.push(fromRegister(p)); })().catch((e) => problems.push('Christmas shop: ' + e.message)),
      (async () => { const [o, pay] = await Promise.all([rows(PA.db.from('customer_orders').select('*').order('created_at', { ascending: false }).limit(300)), rows(PA.db.from('customer_order_payments').select('order_id,amount'))]); for (const x of o) next.push(fromWebsite(x, pay)); })().catch((e) => problems.push('Website orders: ' + (e.message || 'unavailable'))),
      (async () => { const [m, c] = await Promise.all([rows(PA.db.from('manual_business_orders').select('*').order('created_at', { ascending: false }).limit(300)), rows(PA.db.from('customer_contacts').select('id,full_name,phone,email').limit(1000))]); contactsCache = c; for (const x of m) next.push(fromManual(x, c)); })().catch((e) => problems.push('Your added orders: ' + (e.message || 'unavailable'))),
    ]);
    const d = window.PersenCC?.data?.() || {};
    for (const inv of d.invoices || []) {
      if (inv.status === 'Void') continue;
      const a = (d.agreements || []).find((x) => x.invoice_id === inv.id && x.status !== 'Voided');
      // Not signed yet = Waiting for approval, unless the owner pressed Send to production (production_stage set).
      next.push(fromInvoice(inv, d.payments, !signedDoc(a) && !inv.production_stage, !signedDoc(a)));
    }
    const orders = next.map(finish).map(applyMeta).sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
    await trackStages(orders); orders.forEach(applyMeta);
    cache = { at: Date.now(), orders, problems, planReady: metaState.ready };
    return cache;
  })();
  try { return await inflight; } finally { inflight = null; }
}
// Counts for Home and the top of the Orders page.
function workCounts(orders) {
  const open = orders.filter((o) => ['new', 'making', 'ready'].includes(o.stage));
  const owed = orders.filter((o) => o.stage !== 'cancelled' && o.stage !== 'waiting' && (o.pay === 'unpaid' || o.pay === 'partial'));
  return { make: open.filter((o) => o.stage === 'new').length, making: open.filter((o) => o.stage === 'making').length,
    pickup: open.filter((o) => o.stage === 'ready' && o.ship !== 'Ship').length, ship: open.filter((o) => o.stage === 'ready' && o.ship === 'Ship').length,
    unpaid: owed.length, owed: Math.round(owed.reduce((n, o) => n + (Number(o.owed) || 0), 0) * 100) / 100,
    late: open.filter((o) => o.eta && (o.eta.late || o.eta.risk)).length, rush: open.filter((o) => o.meta?.priority === 'rush').length,
    waiting: orders.filter((o) => o.stage === 'waiting').length, open: open.length };
}

// ---------- packing slips (one page per order, items with tick boxes; private notes never printed) ----------
const escH = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function slipHtml(list) {
  const page = (o) => {
    const r = o.raw || {}, addr = r.address || '';
    const note = o.kind === 'christmas' && r.gift_message ? 'Gift message: ' + r.gift_message : o.kind === 'website' && r.customer_notes ? 'Customer notes: ' + r.customer_notes : '';
    return `<section class="slip"><header><div><h1>PACKING SLIP</h1><p>Persen Apparel</p></div><div class="num"><strong>${escH(o.number)}</strong><br>${escH(when(o.created))}</div></header>
      <div class="to"><div><h2>Customer</h2><p><strong>${escH(o.name || 'Customer')}</strong>${o.phone ? '<br>' + escH(o.phone) : ''}${o.email ? '<br>' + escH(o.email) : ''}</p></div>
      <div><h2>${o.ship === 'Ship' ? 'Ship to' : o.ship ? escH(o.ship) : 'Delivery'}</h2><p>${o.ship === 'Ship' ? escH(addr || 'Address on the order') : o.ship ? 'Customer picks up' : '—'}</p></div></div>
      <table><thead><tr><th>✓</th><th>Item</th><th>Qty</th></tr></thead><tbody>${(o.lines.filter((l) => !l.fee).length ? o.lines.filter((l) => !l.fee) : [{ name: o.what, qty: '' }]).map((l) => `<tr><td class="box">☐</td><td>${escH(l.name)}${l.detail ? '<br><small>' + escH(l.detail) + '</small>' : ''}</td><td>${escH(l.qty)}</td></tr>`).join('')}</tbody></table>
      <p class="pcs">${o.pieces ? o.pieces + ' piece' + (o.pieces === 1 ? '' : 's') : ''}</p>${note ? `<p class="note">${escH(note)}</p>` : ''}<footer>Thank you for your order!</footer></section>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><title>Packing slips</title><style>
    body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0}.slip{padding:28px;page-break-after:always;max-width:720px;margin:auto}
    header{display:flex;justify-content:space-between;border-bottom:2px solid #111;padding-bottom:10px}h1{margin:0;font-size:22px}h2{font-size:12px;text-transform:uppercase;color:#555;margin:0 0 4px}
    .num{text-align:right}.to{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:18px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;border-bottom:1px solid #ccc;padding:8px}
    .box{width:28px;font-size:18px}.pcs{font-weight:bold}.note{border:1px dashed #999;padding:8px}footer{margin-top:24px;color:#555}
  </style></head><body>${list.map(page).join('')}</body></html>`;
}
function printSlips(list) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open(); w.document.write(slipHtml(list)); w.document.close();
  w.focus(); setTimeout(() => { try { w.print(); } catch (_) {} }, 300);
  return true;
}

// One print to the Epson: job ticket, packing slip and receipt, one page (one cut) each.
async function printBundle(o) {
  const T = window.PersenThermal, CC = window.PersenCC;
  if (!T?.orderBundle) { alert('Receipt printing did not load. Refresh the page.'); return false; }
  const html = T.orderBundle(o, { paper: CC?.paper?.() || 80 });
  try { if (CC?.print) await CC.print('ticket', ('Order ' + (o.number || o.name || '')).slice(0, 120), html); else T.printHere(html); return true; }
  catch (err) { alert('Could not print: ' + (err?.message || err)); return false; }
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

const FILTER_TEST = {
  active: (o) => ['new', 'making', 'ready'].includes(o.stage), make: (o) => o.stage === 'new', making: (o) => o.stage === 'making',
  ready: (o) => o.stage === 'ready', pickup: (o) => o.stage === 'ready' && o.ship !== 'Ship', ship: (o) => o.stage === 'ready' && o.ship === 'Ship',
  unpaid: (o) => o.stage !== 'cancelled' && o.stage !== 'waiting' && (o.pay === 'unpaid' || o.pay === 'partial'), waiting: (o) => o.stage === 'waiting', done: (o) => o.stage === 'done', all: () => true,
  late: (o) => ['new', 'making', 'ready'].includes(o.stage) && !!o.eta && (o.eta.late || o.eta.risk),
  rush: (o) => ['new', 'making', 'ready'].includes(o.stage) && o.meta?.priority === 'rush',
};
const PAY_LABEL = { paid: 'Paid', partial: 'Partly paid', unpaid: 'Unpaid' };
// ---------- work progress (pieces made, checklist) ----------
function defaultSteps(o) {
  return (o.meta?.outsourced ? ['Blanks ready', 'Art sent to the supplier', 'Back from the supplier', 'Checked for quality', 'Packed']
    : ['Blanks ready', 'Transfers / artwork ready', 'Pressed / printed', 'Checked for quality', 'Packed']).map((t) => ({ t, done: false }));
}
function stepsOf(o) { const s = o.meta?.progress?.steps; return Array.isArray(s) && s.length ? s : defaultSteps(o); }
const pieceKey = (l, i) => i + ':' + String(l.name || '').slice(0, 60);
function progressOf(o) {
  const pd = o.meta?.progress?.pieces || {};
  const total = (o.lines || []).reduce((n, l) => n + (Number(l.qty) || 0), 0);
  const done = (o.lines || []).reduce((n, l, i) => n + Math.min(Number(l.qty) || 0, Math.max(0, Number(pd[pieceKey(l, i)]) || 0)), 0);
  const st = stepsOf(o), sd = st.filter((x) => x.done).length;
  const parts = []; if (total) parts.push(done / total); if (st.length) parts.push(sd / st.length);
  const pct = parts.length ? Math.round((parts.reduce((a, b) => a + b, 0) / parts.length) * 100) : 0;
  return { total, done, steps: st.length, stepsDone: sd, pct, any: done > 0 || sd > 0, complete: pct === 100 };
}
const noteTime = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };

// Text for "Send update": where the order is and the estimated date.
function updateText(o, p) {
  const first = String(o.name || '').trim().split(/\s+/)[0] || 'there';
  if (o.stage === 'done') return 'Hi ' + first + ', thank you for your Persen Apparel order ' + o.number + '! Let us know if you need anything.';
  if (o.stage === 'ready') return 'Hi ' + first + ', your Persen Apparel order ' + o.number + ' is ' + (o.ship === 'Ship' ? 'packed and shipping out soon' : 'ready for pickup') + '! Thank you!';
  const e = o.eta, d = e ? (e.arrives ? 'should arrive around ' + shortDay(e.arrives) : 'should be ready around ' + shortDay(e.late ? addBiz(new Date(), 1) : e.ready)) : 'will be ready soon';
  const made = p && p.total && p.done ? ' (' + p.done + ' of ' + p.total + ' pieces done)' : '';
  return 'Hi ' + first + ', a quick update on your Persen Apparel order ' + o.number + ': it is ' + (o.stage === 'making' ? 'being made now' + made : 'in line to be made') + ' and ' + d + '. Thank you!';
}
let preset = null, api = null;
function readView() { try { const v = localStorage.getItem('pa_orders_view'); return v === 'details' || v === 'board' ? v : 'compact'; } catch { return 'compact'; } }

function mount() {
  const root = document.getElementById('all-orders-root');
  if (!root || root.dataset.mounted) return;
  root.dataset.mounted = 'true';
  const PA = window.PA;
  let orders = [], problems = [], planReady = false, filter = preset?.filter || 'active', channel = preset?.channel || 'any', query = '', busy = false, layout = readView();
  const startCreate = !!preset?.create;
  const picked = new Set();
  const key = (o) => o.kind + ':' + o.id;
  const pending = new Map(); // Christmas actions keep their request id until the result is certain

  const status = E('p', 'Loading orders…', 'ao-status-line'); status.setAttribute('role', 'status');
  const head = E('div', null, 'ao-head');
  const title = E('h2', 'Orders'); title.className = 'ao-title sr-only';
  const addBtn = E('button', '+ Create order', 'btn primary sm'); addBtn.type = 'button';
  const rcBtn = E('button', '📥 Add a receipt', 'btn ghost sm'); rcBtn.type = 'button'; rcBtn.title = 'Upload a supply receipt (Ninja email, PDF or photo). The app splits it across the orders it was for.';
  const supBtn = E('button', '🛒 Log supplies', 'btn ghost sm'); supBtn.type = 'button'; supBtn.title = 'Blanks and transfers you bought: sizes, how many, cost. The app works out the cost per order.';
  const views = E('div', null, 'ao-views'); views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'View');
  for (const [k, label] of [['compact', '☰ List'], ['board', '▦ Board']]) { const b = E('button', label, 'ao-view'); b.type = 'button'; b.dataset.aoLayout = k; views.append(b); }
  const turnBtn = E('button', '⚙', 'btn ghost sm'); turnBtn.type = 'button'; turnBtn.setAttribute('aria-label', 'Turnaround times'); turnBtn.title = 'Turnaround times';
  const refresh = E('button', '↻', 'btn ghost sm'); refresh.type = 'button'; refresh.setAttribute('aria-label', 'Refresh'); refresh.title = 'Refresh';
  head.append(title, addBtn, rcBtn, supBtn, views, turnBtn, refresh);
  const work = E('div'); work.hidden = true; // (older layout: tiles; the tabs below carry the counts now)
  const tabs = E('div', null, 'ao-chips'); tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Show');
  const TABS = [['active', 'Open'], ['waiting', '✍️ Waiting'], ['rush', '🔥 Rush'], ['late', '⚠ Late'], ['unpaid', '💵 Unpaid'], ['done', 'Done'], ['all', 'All']];
  const MORE_TABS = { make: '🧵 To make', making: '🖨 Making', ready: '📦 Ready', pickup: '🛍 Ready for pickup', ship: '📦 To ship' };
  const tools = E('div', null, 'ao-tools');
  const search = E('input'); search.type = 'search'; search.className = 'field ao-search'; search.placeholder = 'Search name, phone, item or order #'; search.setAttribute('aria-label', 'Search orders');
  const chan = E('select'); chan.className = 'field ao-channel'; chan.setAttribute('aria-label', 'Where the order came from');
  for (const [k, label] of [['any', 'All channels'], ['regorder', 'Register orders'], ['christmas', 'Christmas shop'], ['website', 'Website'], ['invoice', 'Invoices & estimates'], ['manual', 'Added by you'], ['register', 'In person']]) { const op = E('option', label); op.value = k; chan.append(op); }
  chan.value = channel;
  tools.append(search, chan);
  const bulk = E('div', null, 'ao-bulk'); bulk.hidden = true; bulk.setAttribute('role', 'region'); bulk.setAttribute('aria-label', 'Selected orders');
  const sales = E('section', null, 'ao-sales'); sales.setAttribute('aria-label', 'Sales totals');
  const salesBox = E('details', null, 'ao-sales-box'); salesBox.append(E('summary', '📈 Sales totals'), sales);
  const formBox = E('div'); formBox.hidden = true;
  const list = E('div', null, 'ao-list');
  root.replaceChildren(head, tabs, tools, bulk, status, formBox, list, salesBox);
  queueMicrotask(() => root.append(sheet));
  let pendingOpen = preset?.open || null; preset = null;
  api = { open: (k) => { const o = orders.find((x) => key(x) === k); if (o) openSheet(o); return !!o; } };

  async function load() {
    if (busy) return; busy = true; status.textContent = 'Loading orders…';
    const got = await loadAll(true);
    if (!root.isConnected) return;
    orders = got.orders; problems = got.problems; planReady = !!got.planReady;
    const keys = new Set(orders.map(key)); for (const k of [...picked]) if (!keys.has(k)) picked.delete(k);
    busy = false; draw(); drawSheet();
    if (pendingOpen) { const k = pendingOpen; pendingOpen = null; if (!api.open(k)) status.textContent = 'That order is not here any more. Tap ↻ to refresh.'; }
  }

  function visible() {
    const q = query.trim().toLowerCase(), qd = digits(q), test = layout === 'board' ? (o) => o.stage !== 'cancelled' && (o.stage !== 'done' || Date.parse(o.created) > Date.now() - 14 * 864e5) : FILTER_TEST[filter] || FILTER_TEST.active;
    const out = orders.filter((o) => {
      if (!test(o)) return false;
      if (channel !== 'any' && o.kind !== channel) return false;
      if (!q) return true;
      const hay = [o.name, o.what, o.email, o.status, o.number, String(o.id).slice(0, 8)].join(' ').toLowerCase();
      return hay.includes(q) || (qd.length >= 3 && digits(o.phone).includes(qd));
    });
    return layout === 'board' || !['all', 'done', 'unpaid'].includes(filter) ? out.sort(workSort) : out;
  }

  function draw() {
    const c = workCounts(orders), cnt = { active: c.open, waiting: c.waiting, rush: c.rush, late: c.late, unpaid: c.unpaid };
    const tabList = TABS.filter(([k]) => !['rush', 'late'].includes(k) || cnt[k] || filter === k);
    if (MORE_TABS[filter]) tabList.splice(1, 0, [filter, MORE_TABS[filter]]);
    tabs.replaceChildren(...tabList.map(([k, label]) => { const b = E('button', label + (cnt[k] != null ? ' ' + cnt[k] : ''), 'ao-chip' + ((k === 'rush' || k === 'late') && cnt[k] ? ' ao-chip-bad' : '')); b.type = 'button'; b.dataset.filter = k; b.setAttribute('aria-pressed', String(k === filter)); return b; }));
    for (const b of views.children) b.setAttribute('aria-pressed', String(b.dataset.aoLayout === (layout === 'board' ? 'board' : 'compact')));
    tabs.hidden = layout === 'board';
    const shown = visible();
    title.textContent = 'Orders (' + orders.length + ')';
    const tot = salesTotals(orders);
    const tile = (label, x) => { const d = E('div', null, 'ao-tile'); d.append(E('span', label, 'ao-tile-label'), E('strong', usd(x.amount), 'ao-tile-amount'), E('span', x.count + ' paid order' + (x.count === 1 ? '' : 's'), 'ao-tile-sub')); return d; };
    sales.replaceChildren(tile('Today', tot.today), tile('Last 7 days', tot.week), tile('This month', tot.month), tile('🎄 Christmas shop (all)', tot.christmas),
      E('p', 'Money received: paid orders and in-person sales, less refunds. Unpaid orders are not counted.' + (problems.length ? ' Some orders did not load, so these may be low.' : ''), 'ao-sales-note'));
    const todo = c.make + c.making + c.pickup + c.ship;
    status.textContent = (problems.length ? '⚠ Some orders could not load: ' + problems.join(' · ') + '. ' : '') + todo + ' order(s) to do.';
    list.className = layout === 'board' ? 'ao-list ao-board' : 'ao-list';
    if (layout === 'board') {
      list.replaceChildren(...[['new', '🧵 To make'], ['making', '🖨 Making'], ['ready', '📦 Ready'], ['done', '🎉 Done (last 2 weeks)']].map(([st, label]) => {
        const col = E('section', null, 'ao-col'); col.setAttribute('aria-label', label);
        const inCol = shown.filter((o) => o.stage === st);
        col.append(E('h3', label + ' (' + inCol.length + ')'), ...(inCol.length ? inCol.map(card) : [E('p', 'Nothing here.', 'owner-mini')]));
        return col;
      }));
    } else list.replaceChildren(...(shown.length ? shown.map(card) : [E('div', filter === 'active' ? 'Nothing to do right now. Tap "All" to see every order.' : filter === 'waiting' ? 'Nothing waiting for approval.' : 'No orders match.', 'owner-empty')]));
    drawBulk();
  }

  function button(label, cls, fn) { const b = E('button', label, 'btn ' + (cls || 'ghost') + ' sm'); b.type = 'button'; b.addEventListener('click', fn); return b; }
  const kindLabel = (o) => o.kind === 'invoice' ? (o.raw.document_type === 'Estimate' ? '📄 Estimate' : '📄 Invoice') : KIND_LABEL[o.kind];
  function stageText(o) {
    if (o.stage === 'ready') return o.ship === 'Ship' ? 'Packed · to ship' : o.ship === 'Delivery' ? 'Ready to deliver' : 'Ready for pickup';
    return STAGE_LABEL[o.stage];
  }

  function badgesFor(o) {
    const badges = E('span', null, 'ao-badges');
    if (o.meta && o.meta.priority !== 'normal' && PRIORITY[o.meta.priority]) badges.append(E('span', PRIORITY[o.meta.priority].label, 'ao-pill ao-pri-' + o.meta.priority));
    if (o.pay) badges.append(E('span', PAY_LABEL[o.pay], 'ao-pill ao-pay-' + o.pay));
    badges.append(E('span', stageText(o) + (o.status && !['Ready', 'Received', STAGE_LABEL[o.stage]].includes(o.status) && o.stage !== 'ready' ? ' · ' + o.status : ''), 'ao-pill ao-pill-' + o.stage));
    if (o.ship) badges.append(E('span', o.ship === 'Ship' ? '🚚 Ship' : o.ship === 'Delivery' ? '🚗 Delivery' : '🛍 Pickup', 'ao-pill ao-ship'));
    return badges;
  }
  function card(o) {
    const k = key(o), open = layout === 'details';
    const a = E('article', null, 'ao-card ao-' + o.stage + (o.meta?.priority === 'rush' && ['new', 'making', 'ready'].includes(o.stage) ? ' ao-rush' : '')); a.dataset.key = k;
    const row = E('div', null, 'ao-rowmain');
    const pick = E('input'); pick.type = 'checkbox'; pick.className = 'ao-pick'; pick.checked = picked.has(k); pick.setAttribute('aria-label', 'Select order ' + o.number);
    pick.addEventListener('change', () => { if (pick.checked) picked.add(k); else picked.delete(k); drawBulk(); });
    const sum = E('button', null, 'ao-open'); sum.type = 'button'; sum.setAttribute('aria-label', 'Open order ' + o.number + ' · ' + (o.name || 'Customer'));
    const num = E('span', null, 'ao-num'); num.append(E('strong', o.number), E('small', kindLabel(o) + (o.created ? ' · ' + when(o.created) : '')));
    const who = E('span', null, 'ao-cust'); who.append(E('strong', (o.name || 'Customer') + (o.total != null ? ' — ' + usd(o.total) : ''), 'ao-name'), E('small', o.what, 'ao-what'));
    if (o.eta) who.append(E('small', etaText(o.eta), 'ao-eta' + (o.eta.late || o.eta.risk ? ' ao-eta-late' : '')));
    if (o.meta?.outsourced) who.append(E('small', '🏭 Outsourced' + (o.meta.outsource_note ? ' · ' + o.meta.outsource_note : ''), 'ao-eta'));
    const p = progressOf(o);
    if (['new', 'making', 'ready'].includes(o.stage) && o.kind !== 'register' && p.any) {
      const pr = E('span', null, 'ao-prog'); const bar = E('span', null, 'ao-bar ao-bar-sm'); const fill = E('i'); fill.style.width = p.pct + '%'; bar.append(fill);
      pr.append(bar, E('small', p.pct + '%' + (p.total ? ' · ' + p.done + '/' + p.total + ' pcs' : ''))); who.append(pr);
    }
    sum.append(num, who, badgesFor(o));
    sum.addEventListener('click', () => openSheet(o));
    const quick = E('div', null, 'ao-quick');
    const first = open ? null : actionsFor(o).find((b) => b.classList.contains('primary'));
    if (first) quick.append(first);
    row.append(pick, sum, quick);
    a.append(row);
    if (!open) return a;
    const det = E('div', null, 'ao-detail');
    if (o.lines.length) { const ul = E('ul', null, 'ao-lines'); for (const l of o.lines) if (!l.fee) ul.append(E('li', l.name + ' ×' + l.qty + (l.detail ? ' · ' + l.detail : ''))); det.append(ul); }
    const facts = [o.paidText, o.fulfillment].filter(Boolean).join(' · ');
    if (facts) det.append(E('p', facts, 'ao-facts'));
    if (o.notes) det.append(E('p', o.notes, 'ao-notes'));
    if (o.kind !== 'register' && ['new', 'making', 'ready'].includes(o.stage)) det.append(planBox(o));
    const contact = E('div', null, 'ao-actions');
    const ph = goodPhone(o.phone), em = goodEmail(o.email);
    if (ph) { const c = E('a', '📞 Call', 'btn ghost sm'); c.href = 'tel:' + ph; const t = E('a', '💬 Text', 'btn ghost sm'); t.href = 'sms:' + ph; contact.append(c, t);
      if (o.eta || o.stage === 'ready') { const u = E('a', '📣 Send update', 'btn ghost sm'); u.href = 'sms:' + ph + '?&body=' + encodeURIComponent(updateText(o)); contact.append(u); } }
    if (em) { const m = E('a', '✉️ Email', 'btn ghost sm'); m.href = 'mailto:' + em + '?subject=' + encodeURIComponent('Your Persen Apparel order ' + o.number); contact.append(m); }
    if (o.kind !== 'register') contact.append(button('📦 Packing slip', 'ghost', () => { if (!printSlips([o])) status.textContent = 'Allow pop-ups for this site to print packing slips.'; }));
    if (o.kind !== 'register') contact.append(button('🖨 Ticket + slip + receipt', 'primary', () => printBundle(o)));
    if (window.PersenReceiptPrint && o.kind !== 'register') contact.append(button('🧾 Print', 'ghost', () => window.PersenReceiptPrint.open(o.kind === 'website' ? 'order' : o.kind === 'manual' ? 'manual-order' : o.kind === 'invoice' ? 'invoice' : 'christmas', o.raw)));
    if (contact.children.length) det.append(contact);
    const acts = actionsFor(o);
    if (acts.length) { const r = E('div', null, 'ao-actions ao-status'); r.append(...acts); det.append(r); }
    a.append(det);
    return a;
  }

  // ---------- several orders at once ----------
  function drawBulk() {
    const sel = orders.filter((o) => picked.has(key(o)));
    bulk.hidden = !sel.length;
    if (!sel.length) { bulk.replaceChildren(); return; }
    bulk.replaceChildren(E('strong', sel.length + ' selected'),
      button('📦 Print packing slips', 'primary', () => { if (!printSlips(sel.filter((o) => o.kind !== 'register'))) status.textContent = 'Allow pop-ups for this site to print packing slips.'; }),
      button('🖨 Making', 'ghost', () => bulkMove(sel, 'making')), button('✅ Ready', 'ghost', () => bulkMove(sel, 'ready')), button('🎉 Done', 'ghost', () => bulkMove(sel, 'done')),
      button('🔥 Rush', 'ghost', () => bulkPlan(sel, { priority: 'rush' })), button('Normal priority', 'ghost', () => bulkPlan(sel, { priority: 'normal' })),
      button('Clear', 'ghost', () => { picked.clear(); draw(); }));
  }
  // What one bulk step means for each kind. Christmas orders and shipped register orders need their own screens (payment, tracking).
  function stepFor(o, step) {
    if (o.stage === 'waiting') return null; // not signed yet: approve it first
    if (o.kind === 'website' || o.kind === 'manual') return { table: o.kind === 'website' ? 'customer_orders' : 'manual_business_orders', status: { making: 'In production', ready: 'Ready for pickup', done: 'Completed' }[step] };
    if (o.kind === 'invoice') return { stage: { making: 'printing', ready: 'ready', done: o.ship === 'Ship' ? 'shipped' : 'picked_up' }[step] };
    if (o.kind === 'regorder' && o.raw.status !== 'cancelled') {
      if (step === 'ready' && o.raw.status === 'received') return { reg: 'ready' };
      if (step === 'done' && o.raw.fulfillment !== 'shipping' && ['received', 'ready'].includes(o.raw.status)) return { reg: 'picked_up' };
    }
    return null;
  }
  async function bulkMove(sel, step) {
    if (busy) return;
    const can = sel.filter((o) => stepFor(o, step)), skip = sel.length - can.length;
    const word = { making: 'Making', ready: 'Ready', done: 'Done' }[step];
    if (!can.length) { status.textContent = 'None of the selected orders can be moved to ' + word + ' from here. Christmas orders and shipping need their own buttons.'; return; }
    if (!window.confirm('Move ' + can.length + ' order' + (can.length === 1 ? '' : 's') + ' to ' + word + '?' + (skip ? ' (' + skip + ' skipped: Christmas orders, shipping and in-person sales use their own buttons.)' : ''))) return;
    busy = true; status.textContent = 'Saving…';
    let ok = 0; const bad = [];
    for (const o of can) {
      const s = stepFor(o, step);
      try {
        if (s.reg) { const saved = await regOrders('update', { id: o.raw.id, status: s.reg }); if (!saved || saved.id !== o.raw.id) throw Error('not confirmed'); }
        else {
          const q = s.stage ? PA.db.from('business_invoices').update({ production_stage: s.stage }).eq('id', o.id) : PA.db.from(s.table).update({ status: s.status }).eq('id', o.id);
          const { data, error } = await q.select('id'); if (error) throw error; if (!data || data.length !== 1) throw Error('not confirmed');
        }
        if (s.stage) { const inv = (window.PersenCC?.data?.().invoices || []).find((x) => x.id === o.id); if (inv) inv.production_stage = s.stage; }
        ok++; picked.delete(key(o));
      } catch (e) { bad.push(o.number + ' (' + (e.message || 'error') + ')'); }
    }
    busy = false; await load();
    status.textContent = 'Saved ' + ok + '.' + (bad.length ? ' Not saved: ' + bad.join(', ') + '.' : '') + ' ' + status.textContent;
  }

  // ---------- order screen: everything about one order, check things off as you make them ----------
  const sheet = E('dialog', null, 'ao-sheet'); sheet.setAttribute('aria-label', 'Order');
  let sheetKey = null, saving = Promise.resolve();
  sheet.addEventListener('close', () => { sheetKey = null; });
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });
  function openSheet(o) { sheetKey = key(o); drawSheet(); if (!sheet.open) { if (typeof sheet.showModal === 'function') sheet.showModal(); else sheet.setAttribute('open', ''); } }
  function section(title, ...kids) { const s = E('section', null, 'ao-sec'); s.append(E('h3', title), ...kids); return s; }
  // A section that folds away; it stays open or closed as you left it.
  const folds = (() => { try { return new Set(JSON.parse(localStorage.getItem('pa_order_folds') || '[]')); } catch { return new Set(); } })();
  function fold(id, title, sub, ...kids) {
    const d = E('details', null, 'ao-sec ao-fold'); d.dataset.fold = id; d.open = folds.has(id);
    const sm = E('summary'); sm.append(E('strong', title)); if (sub) sm.append(E('small', sub, 'ao-fold-sub')); d.append(sm, ...kids);
    d.addEventListener('toggle', () => { if (d.open) folds.add(id); else folds.delete(id); try { localStorage.setItem('pa_order_folds', JSON.stringify([...folds])); } catch {} });
    return d;
  }
  // Change progress or notes right away on screen, then save in the background (in order).
  function keep(o, patch, msg) {
    o.meta = { ...o.meta, ...patch }; o.eta = etaOf(o, o.meta, metaState.turn);
    draw(); drawSheet();
    if (!planReady) { setSheetNote('⚠ Not saved: progress and notes are not switched on yet (needs a one-time database update).'); return; }
    setSheetNote('Saving…');
    saving = saving.then(() => saveMeta(o, patch)).then(() => setSheetNote(msg || 'Saved ✓'), (e) => setSheetNote('⚠ Not saved: ' + (e.message || 'error') + '. Tap Refresh to check.'));
  }
  function setSheetNote(t) { const n = sheet.querySelector('.ao-sheet-status'); if (n) n.textContent = t; }
  function drawSheet() {
    if (!sheetKey) return;
    const o = orders.find((x) => key(x) === sheetKey);
    if (!o) { sheet.close(); return; }
    const scroll = sheet.scrollTop, prevNote = sheet.querySelector('.ao-sheet-status')?.textContent || '';
    const body = E('div', null, 'ao-card ao-sheet-body ao-' + o.stage);
    const top = E('div', null, 'ao-sheet-top');
    const head = E('div'); head.append(E('h2', o.number + ' · ' + (o.name || 'Customer')), E('p', kindLabel(o) + (o.created ? ' · ' + when(o.created) : '') + (o.total != null ? ' · ' + usd(o.total) : ''), 'ao-sub'));
    const close = E('button', '✕', 'btn ghost sm ao-sheet-close'); close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.addEventListener('click', () => sheet.close());
    top.append(head, close);
    body.append(top, badgesFor(o));
    const status = E('p', prevNote, 'ao-sheet-status owner-mini'); status.setAttribute('role', 'status'); body.append(status);
    const open = ['new', 'making', 'ready'].includes(o.stage) && o.kind !== 'register';
    const can = planReady;
    // Progress
    if (open) {
      const p = progressOf(o), bar = E('div', null, 'ao-bar'); const fill = E('i'); fill.style.width = p.pct + '%'; bar.append(fill);
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(p.pct)); bar.setAttribute('aria-label', 'Progress');
      const txt = [p.pct + '% done', p.total ? p.done + ' of ' + p.total + ' pieces' : '', p.steps ? p.stepsDone + ' of ' + p.steps + ' steps' : ''].filter(Boolean).join(' · ');
      const prog = E('div', null, 'ao-progress'); prog.append(E('strong', txt), bar);
      if (o.eta) prog.append(E('p', '📅 ' + etaText(o.eta), 'ao-eta' + (o.eta.late || o.eta.risk ? ' ao-eta-late' : '')));
      if (p.complete && o.stage !== 'ready') prog.append(E('p', '✅ Everything is checked off. Tap the Ready button below.', 'ao-hint'));
      else if (p.any && o.stage === 'new') prog.append(E('p', 'Started? Tap "Making" below so the dates count from today.', 'ao-hint'));
      if (!can) prog.append(E('p', 'Checking things off needs a one-time database update before it saves.', 'owner-mini'));
      body.append(prog);
    }
    // Next step buttons
    const acts = actionsFor(o);
    if (acts.length) { const r = E('div', null, 'ao-actions ao-status'); r.append(...acts); body.append(r); }
    const ph = goodPhone(o.phone), em = goodEmail(o.email);
    const contact = E('div', null, 'ao-actions ao-mini-acts');
    if (ph) { const c = E('a', '📞 Call', 'btn ghost sm'); c.href = 'tel:' + ph; contact.append(c); }
    if (o.kind !== 'register') contact.append(button('📦 Packing slip', 'ghost', () => { if (!printSlips([o])) setSheetNote('Allow pop-ups for this site to print packing slips.'); }));
    if (o.kind !== 'register') contact.append(button('🖨 Ticket + slip + receipt', 'primary', () => printBundle(o)));
    if (window.PersenReceiptPrint && o.kind !== 'register') contact.append(button('🧾 Print', 'ghost', () => window.PersenReceiptPrint.open(o.kind === 'website' ? 'order' : o.kind === 'manual' ? 'manual-order' : o.kind === 'invoice' ? 'invoice' : 'christmas', o.raw)));
    if (contact.children.length) body.append(contact);
    // What's in the order: pieces with counters
    const pd = { ...(o.meta?.progress?.pieces || {}) };
    const list = E('div', null, 'ao-pieces');
    (o.lines.length ? o.lines : [{ name: o.what, qty: 0 }]).forEach((l, i) => {
      const k = pieceKey(l, i), qty = Number(l.qty) || 0, done = Math.min(qty, Math.max(0, Number(pd[k]) || 0));
      const row = E('div', null, 'ao-piece' + (qty && done >= qty ? ' ao-piece-done' : ''));
      const nm = E('span', null, 'ao-piece-name'); nm.append(l.name + (qty ? ' ×' + qty : ''));
      if (l.fee) nm.append(E('small', 'Charge on the invoice, not a piece to make', 'ao-piece-detail'));
      if (l.detail) nm.append(E('small', l.detail, 'ao-piece-detail'));
      row.append(nm);
      if (open && qty) {
        const set = (n) => keep(o, { progress: { ...(o.meta.progress || {}), pieces: { ...(o.meta.progress?.pieces || {}), [k]: Math.max(0, Math.min(qty, n)) } } });
        const minus = button('−', 'ghost', () => set(done - 1)); minus.setAttribute('aria-label', 'One less done: ' + l.name);
        const plus = button('+', 'ghost', () => set(done + 1)); plus.setAttribute('aria-label', 'One more done: ' + l.name);
        const all = button(done >= qty ? '✓ Done' : '✓ All', done >= qty ? 'primary' : 'ghost', () => set(done >= qty ? 0 : qty)); all.setAttribute('aria-label', (done >= qty ? 'Undo all: ' : 'All done: ') + l.name);
        const count = E('strong', done + ' / ' + qty, 'ao-piece-count'); count.setAttribute('aria-live', 'polite');
        const ctl = E('span', null, 'ao-piece-ctl'); ctl.append(minus, count, plus, all);
        if (!can) for (const b of [minus, plus, all]) b.disabled = true;
        row.append(ctl);
      }
      list.append(row);
    });
    const facts = [o.paidText, o.fulfillment, o.raw?.address && o.ship === 'Ship' ? 'Ship to ' + o.raw.address : ''].filter(Boolean);
    const what = section('🧵 What to make', list);
    const sizes = sizesOf(o);
    if (sizes.length) { const sz = E('div', null, 'ao-sizes'); sz.append(E('strong', '📏 Sizes')); for (const g of sizes) sz.append(E('p', g.garment + ': ' + g.sizes.map(([s, n]) => s + ' ' + n).join(' · ') + ' (' + g.total + ' total)')); what.insertBefore(sz, list); }
    if (facts.length) what.append(E('p', facts.join(' · '), 'ao-facts'));
    if (o.notes) what.append(E('p', o.notes, 'ao-notes'));
    body.append(what);
    if (o.stage === 'waiting') what.append(E('p', 'Not signed yet. Once you and the customer have both signed, it moves to "To make" and you can check things off.', 'ao-hint'));
    // Checklist
    if (open) {
      const steps = stepsOf(o).map((x) => ({ ...x }));
      const ul = E('div', null, 'ao-steps');
      steps.forEach((st, i) => {
        const lab = E('label', null, 'ao-check ao-step' + (st.done ? ' ao-step-done' : ''));
        const cb = E('input'); cb.type = 'checkbox'; cb.checked = !!st.done; cb.disabled = !can;
        cb.addEventListener('change', () => { steps[i] = { ...steps[i], done: cb.checked, at: cb.checked ? new Date().toISOString() : null }; keep(o, { progress: { ...(o.meta.progress || {}), steps } }); });
        const rm = button('✕', 'ghost', () => { steps.splice(i, 1); keep(o, { progress: { ...(o.meta.progress || {}), steps } }); }); rm.setAttribute('aria-label', 'Remove step: ' + st.t); rm.disabled = !can;
        lab.append(cb, document.createTextNode(' ' + st.t + (st.done && st.at ? ' · ' + noteTime(st.at) : '')));
        const r = E('div', null, 'ao-step-row'); r.append(lab, rm); ul.append(r);
      });
      const add = E('form', null, 'ao-add'); const inp = E('input'); inp.className = 'field'; inp.maxLength = 80; inp.placeholder = 'Add a step, e.g. Sleeve print'; inp.setAttribute('aria-label', 'New step'); inp.disabled = !can;
      const ab = E('button', '+ Add step', 'btn ghost sm'); ab.type = 'submit'; ab.disabled = !can; add.append(inp, ab);
      add.addEventListener('submit', (e) => { e.preventDefault(); const t = inp.value.trim(); if (!t) return; steps.push({ t, done: false }); keep(o, { progress: { ...(o.meta.progress || {}), steps } }); });
      what.append(E('h4', '✅ Steps', 'ao-subhead'), ul, add);
      const pri = PRIORITY[o.meta?.priority]?.label || 'Normal';
      body.append(fold('plan', '📌 Priority & dates', [pri, o.meta?.outsourced ? '🏭 Outsourced' : '', o.eta ? etaText(o.eta) : ''].filter(Boolean).join(' · '), planBox(o)));
    }
    // Send the customer an update
    if (o.kind !== 'register') {
      const p = progressOf(o);
      const msgBox = E('textarea'); msgBox.className = 'textarea'; msgBox.rows = 3; msgBox.maxLength = 600; msgBox.setAttribute('aria-label', 'Message to the customer');
      msgBox.value = updateText(o, p);
      const row = E('div', null, 'ao-actions');
      const logIt = (how) => { if (planReady) keep(o, { notes: [{ at: new Date().toISOString(), kind: 'update', text: how + ': ' + msgBox.value.trim() }, ...(o.meta.notes || [])].slice(0, 300) }, 'Update logged in the notes ✓'); };
      const smsA = E('a', '💬 Text it', 'btn primary sm'), mailA = E('a', '✉️ Email it', 'btn ghost sm');
      const refreshLinks = () => { if (ph) smsA.href = 'sms:' + ph + '?&body=' + encodeURIComponent(msgBox.value); if (em) mailA.href = 'mailto:' + em + '?subject=' + encodeURIComponent('Your Persen Apparel order ' + o.number) + '&body=' + encodeURIComponent(msgBox.value); };
      msgBox.addEventListener('input', refreshLinks); refreshLinks();
      if (ph) { smsA.addEventListener('click', () => logIt('Texted')); row.append(smsA); }
      if (em) { mailA.addEventListener('click', () => logIt('Emailed')); row.append(mailA); }
      row.append(button('📋 Copy', 'ghost', async () => { try { await navigator.clipboard.writeText(msgBox.value); logIt('Copied'); } catch (_) { msgBox.select(); } }));
      const lastUp = (o.meta?.notes || []).find((n) => n.kind === 'update');
      body.append(fold('update', '📣 Update the customer', lastUp ? 'Last sent ' + noteTime(lastUp.at) : ph ? 'Text' + (em ? ' or email' : '') : em ? 'Email' : 'Copy and send', ...(ph || em ? [] : [E('p', 'No phone or email on this order. Copy the message and send it yourself.', 'owner-mini')]), msgBox, row));
    }
    // Notes
    const notes = Array.isArray(o.meta?.notes) ? o.meta.notes : [];
    const nf = E('form', null, 'ao-add'); const nt = E('textarea'); nt.className = 'textarea'; nt.rows = 2; nt.maxLength = 1000; nt.placeholder = 'Add a note (only you see this)'; nt.setAttribute('aria-label', 'New note'); nt.disabled = !planReady;
    const nb = E('button', '+ Add note', 'btn ghost sm'); nb.type = 'submit'; nb.disabled = !planReady; nf.append(nt, nb);
    nf.addEventListener('submit', (e) => { e.preventDefault(); const t = nt.value.trim(); if (!t) return; keep(o, { notes: [{ at: new Date().toISOString(), kind: 'note', text: t }, ...notes].slice(0, 300) }, 'Note saved ✓'); });
    const nl = E('ul', null, 'ao-notes-list');
    for (const n of notes.slice(0, 50)) { const li = E('li', null, n.kind === 'update' ? 'ao-note-update' : ''); li.append(E('small', (n.kind === 'update' ? '📣 ' : '📝 ') + noteTime(n.at)), E('span', n.text)); nl.append(li); }
    body.append(fold('notes', '📝 Notes', notes.length ? notes.length + ' · ' + String(notes[0].text).slice(0, 40) : 'None yet', nf, nl));
    // Costs & profit (from expense breakdowns)
    const costBox = E('div', null, 'ao-costs'); costBox.append(E('p', 'Loading costs…', 'owner-mini'));
    const addCost = button('🛒 Add blanks & transfers for this order', 'primary', () => window.PersenWorkflow?.suppliesDialog?.({ order: { kind: o.kind, id: o.id }, after: () => drawSheet() }));
    const addLeft = button('💵 Charge leftover stock here', 'ghost', () => window.PersenWorkflow?.chargeDialog?.({ order: { kind: o.kind, id: o.id }, after: () => drawSheet() }));
    addLeft.hidden = true; addLeft.dataset.x = 'charge-left';
    const costFold = fold('costs', '💵 Costs & profit', '', costBox, addCost, addLeft); body.append(costFold);
    const costSub = (t) => { const sm = costFold.querySelector('summary'); sm.querySelector('.ao-fold-sub')?.remove(); sm.append(E('small', t, 'ao-fold-sub')); };
    (async () => {
      const W = window.PersenWorkflow; if (!W?.orderCosts) { costBox.replaceChildren(E('p', 'Costs did not load.', 'owner-mini')); return; }
      await W.ensureExtra();
      const c = W.orderCosts(o.kind, o.id);
      addLeft.hidden = !(W.stockLeft?.() > 0);
      if (!c.lines.length) { costSub('No costs yet'); costBox.replaceChildren(E('p', 'No costs yet. Tap the button below and enter the blanks and transfers you bought for this order; the app works out the cost.', 'owner-mini')); return; }
      const ul = E('ul', null, 'ao-cost-lines'); for (const l of c.lines) { const li = E('li', l.charged ? l.name + ' — ' + usd(l.cost) : l.name + ' ×' + l.qty + ' — ' + usd(l.cost)); if (l.charged) { const rm = button('Remove', 'ghost', () => W.removeCharge(l.id, () => drawSheet())); rm.classList.add('sm'); li.append(' ', rm); } ul.append(li); }
      const profit = o.total != null ? Math.round((o.total - c.total) * 100) / 100 : null;
      costSub('Cost ' + usd(c.total) + (profit != null ? ' · Profit ' + usd(profit) : ''));
      costBox.replaceChildren(ul, E('p', 'Cost ' + usd(c.total) + (profit != null ? ' · Profit ' + usd(profit) + (o.total > 0 ? ' (' + Math.round((profit / o.total) * 100) + '%)' : '') : ''), 'ao-profit' + (profit != null && profit < 0 ? ' ao-eta-late' : '')));
    })().catch(() => costBox.replaceChildren(E('p', 'Costs did not load.', 'owner-mini')));
    sheet.replaceChildren(body);
    sheet.scrollTop = scroll;
  }

  // ---------- plan: priority, needed-by, outsourced ----------
  function planBox(o) {
    const box = E('div', null, 'ao-plan');
    if (!planReady) { box.append(E('p', 'Priority and dates are not switched on yet (needs a one-time database update).', 'owner-mini')); return box; }
    const pri = E('div', null, 'ao-seg'); pri.setAttribute('role', 'group'); pri.setAttribute('aria-label', 'Priority');
    for (const k of ['normal', 'high', 'rush']) { const b = button(PRIORITY[k].label, 'ghost', () => setPlan(o, { priority: k })); b.dataset.pri = k; b.setAttribute('aria-pressed', String(o.meta.priority === k)); pri.append(b); }
    const need = E('input'); need.type = 'date'; need.className = 'field'; need.name = 'needed_by'; need.value = o.meta.needed_by || '';
    need.addEventListener('change', () => setPlan(o, { needed_by: need.value || null }));
    const out = E('input'); out.type = 'checkbox'; out.name = 'outsourced'; out.checked = !!o.meta.outsourced;
    const outL = E('label', null, 'ao-check'); outL.append(out, document.createTextNode(' Outsourced (someone else makes it, takes longer)'));
    const note = E('input'); note.className = 'field'; note.name = 'outsource_note'; note.maxLength = 200; note.placeholder = 'Who makes it, e.g. Harsh embroidery'; note.value = o.meta.outsource_note || ''; note.hidden = !out.checked; note.setAttribute('aria-label', 'Who makes it');
    out.addEventListener('change', () => { note.hidden = !out.checked; setPlan(o, { outsourced: out.checked }); });
    note.addEventListener('change', () => setPlan(o, { outsource_note: note.value.trim().slice(0, 200) || null }));
    const row = E('div', null, 'ao-plan-row'); row.append(field('Needed by', need), outL);
    box.append(E('span', 'Priority', 'form-label'), pri, row, note);
    if (o.eta) box.append(E('p', '📅 ' + etaText(o.eta), 'ao-eta' + (o.eta.late || o.eta.risk ? ' ao-eta-late' : '')));
    return box;
  }
  async function setPlan(o, patch) {
    if (busy) return; busy = true; status.textContent = 'Saving…';
    try { await saveMeta(o, patch); busy = false; draw(); status.textContent = 'Saved. ' + status.textContent; }
    catch (e) { busy = false; status.textContent = 'Not saved: ' + (e.message || 'error') + '.'; }
  }
  async function bulkPlan(sel, patch) {
    if (busy) return;
    if (!planReady) { status.textContent = 'Priority is not switched on yet (needs a one-time database update).'; return; }
    busy = true; status.textContent = 'Saving…'; let ok = 0;
    for (const o of sel) { if (o.kind === 'register') continue; try { await saveMeta(o, patch); ok++; } catch (_) { /* counted below */ } }
    busy = false; picked.clear(); draw(); status.textContent = 'Saved ' + ok + ' of ' + sel.length + '. ' + status.textContent;
  }
  function openTurnaround() {
    if (!planReady) { status.textContent = 'Turnaround times are not switched on yet (needs a one-time database update).'; return; }
    const t = metaState.turn, f = E('form', null, 'owner-section ao-form');
    const num = (name, v) => { const i = E('input'); i.type = 'number'; i.min = '0'; i.max = '60'; i.step = '1'; i.required = true; i.name = name; i.className = 'field'; i.value = String(v); i.inputMode = 'numeric'; return i; };
    const save = E('button', 'Save', 'btn primary'); save.type = 'submit';
    const cancel = E('button', 'Cancel', 'btn ghost'); cancel.type = 'button'; cancel.addEventListener('click', () => { formBox.hidden = true; formBox.replaceChildren(); });
    const btns = E('div', null, 'ao-actions'); btns.append(save, cancel);
    f.append(E('h3', 'Turnaround (working days, Mon–Fri)'),
      E('p', 'Used for "Ready ~" and "Arrives ~". Each estimate counts from the day the order reached its current step. Outsourced orders use the longer times.', 'owner-mini'),
      field('In-house: days before you start', num('in_new', t.inhouse.new)), field('In-house: days to make it', num('in_making', t.inhouse.making)),
      field('Outsourced: days before it goes out (order blanks, send art)', num('out_new', t.outsourced.new)), field('Outsourced: days at the supplier', num('out_making', t.outsourced.making)),
      field('Shipping: days in the mail', num('ship', t.ship)), btns);
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); if (busy || !f.reportValidity()) return;
      const v = (n) => f.elements[n].value;
      const value = normTurn({ inhouse: { new: v('in_new'), making: v('in_making') }, outsourced: { new: v('out_new'), making: v('out_making') }, ship: v('ship') });
      busy = true; save.disabled = true; status.textContent = 'Saving…';
      try {
        const { error } = await PA.db.from('cc_pricing').upsert({ key: 'production', value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        if (error) throw error;
        metaState.turn = value; orders.forEach(applyMeta);
        busy = false; formBox.hidden = true; formBox.replaceChildren(); draw(); status.textContent = 'Turnaround saved. ' + status.textContent;
      } catch (e) { busy = false; save.disabled = false; status.textContent = 'Not saved: ' + (e.message || 'error'); }
    });
    formBox.replaceChildren(f); formBox.hidden = false; formBox.scrollIntoView({ block: 'nearest' });
  }

  async function setStage(o, stage) {
    if (busy || !uuid.test(o.id) || !['approved', 'printing', 'ready', 'picked_up', 'shipped'].includes(stage)) return;
    busy = true; status.textContent = 'Saving…';
    try {
      const { data, error } = await PA.db.from('business_invoices').update({ production_stage: stage }).eq('id', o.id).select('id');
      if (error) throw error; if (!data || data.length !== 1) throw Error('The change was not confirmed.');
      const inv = (window.PersenCC?.data?.().invoices || []).find((x) => x.id === o.id); if (inv) inv.production_stage = stage;
      busy = false; await load(); status.textContent = 'Saved. ' + status.textContent;
    } catch (e) { busy = false; status.textContent = 'Not saved: ' + (e.message || 'error') + '. Refresh to check.'; }
  }

  function actionsFor(o) {
    if (o.kind === 'register') return [];
    if (o.kind === 'invoice') {
      const docPage = o.raw.document_type === 'Estimate' ? 'estimates' : 'invoices';
      if (o.stage === 'waiting') return [button('✍️ Open ' + (docPage === 'estimates' ? 'estimate' : 'invoice') + ' to send, sign or approve', 'primary', () => { sheet.close(); window.PersenCC?.go(docPage); })];
      const st = o.raw.production_stage || 'approved', out = [];
      if (st === 'approved') out.push(button('🖨 Start making', 'primary', () => setStage(o, 'printing')));
      if (st === 'printing') out.push(button('📦 Ready', 'primary', () => setStage(o, 'ready')));
      if (st === 'ready') out.push(button('🎉 Picked up', 'primary', () => setStage(o, 'picked_up')), button('🚚 Shipped', 'primary', () => setStage(o, 'shipped')));
      if (st !== 'approved') out.push(button('↩ Back a step', 'ghost', () => setStage(o, { printing: 'approved', ready: 'printing', picked_up: 'ready', shipped: 'ready' }[st])));
      const page = docPage;
      if (o.pay === 'unpaid' || o.pay === 'partial') out.push(button('💵 Record payment', 'ghost', () => { sheet.close(); window.PersenCC?.go(page); }));
      out.push(button('📄 Open ' + (page === 'estimates' ? 'estimate' : 'invoice'), 'ghost', () => { sheet.close(); window.PersenCC?.go(page); }));
      return out;
    }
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
        if (r.fulfillment === 'shipping') out.push(button('🚚 Add tracking (Christmas Store)', 'ghost', () => { sheet.close(); window.PersenCC?.go('seasonal-tracker'); }));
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
    if (o.kind === 'website') out.push(button('💵 Payments (Website orders)', 'ghost', () => { sheet.close(); window.PersenCC?.go('orders'); }));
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
    if (next === 'Cancelled' && !window.confirm('Cancel the order for ' + (o.name || 'this customer') + '?')) return;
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
  views.addEventListener('click', (e) => { const b = e.target.closest('[data-ao-layout]'); if (!b) return; layout = b.dataset.aoLayout; try { localStorage.setItem('pa_orders_view', layout); } catch {} draw(); });
  turnBtn.addEventListener('click', () => openTurnaround());
  search.addEventListener('input', () => { query = search.value; draw(); });
  chan.addEventListener('change', () => { channel = chan.value; draw(); });
  const pickFilter = (e) => { const b = e.target.closest('[data-filter]'); if (!b) return; filter = b.dataset.filter; draw(); };
  tabs.addEventListener('click', pickFilter);
  supBtn.addEventListener('click', () => window.PersenWorkflow?.suppliesDialog?.({ after: () => load() }));
  rcBtn.addEventListener('click', () => { if (window.PersenReceipts?.open) window.PersenReceipts.open({ after: () => load() }); else alert('Receipt upload did not load. Refresh the page.'); });
  load();
  if (startCreate) openForm(null);
}
// Open the Orders page on one tab (used by Home).
function show(filter, channel, create) { preset = { filter: FILTER_TEST[filter] ? filter : 'active', channel: channel || 'any', create: !!create }; window.PersenCC?.go('all-orders'); }
// Open one order's screen from anywhere (Home, Customers, approvals, transactions).
function open(kind, id) {
  const k = kind + ':' + id, root = document.getElementById('all-orders-root');
  if (root?.dataset.mounted && root.isConnected && api?.open(k)) return;
  preset = { filter: 'all', channel: 'any', open: k }; window.PersenCC?.go('all-orders');
}
window.PersenAllOrders = { printBundle, sizesOf, isFeeLine, open, progressOf, stepsOf, salesTotals, mount, parseNotes, buildNotes, loadAll, workCounts, show, slipHtml, fromInvoice, finish, etaOf, addBiz, normTurn, updateText, workSort };
})();
  // Orders made in the Command Center from Dec 15 2026 get a short number like PA-52608 (fixed for each order).
  // Older orders, website and Christmas orders keep the reference they already have (it is in the customer's emails).
  const NEW_NUMBERS = '2026-12-15';
  const shortNumber = (id) => 'PA-' + (10000 + parseInt(String(id).replace(/-/g, '').slice(0, 8), 16) % 90000);
