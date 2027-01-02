/* Snap a receipt (makeover phase 1, Dec 20; quick logging, Jan 2).
   One photo (or PDF) → saved privately in the 'expense-receipts' bucket → read by the cc-receipt-read
   server function → a card with the fields filled in → check and tap Save.
   Jan 2: a 📸 button on every page (phone bottom bar, menu, Home), tax and "paid with" fields, the same
   photo snapped twice is caught before it is read again, the duplicate check works from every page,
   past expenses fill in the type of expense for a store you've used before, a cancelled snap's photo is
   removed, and a "Snap another" note after each save. The phone's home-screen shortcut opens ?snap=1.
   If receipt reading isn't switched on, or it can't read the photo, the card opens empty so the person
   types the total; the photo is still kept with the expense. Owners save expenses as checked; a
   bookkeeper's expenses wait for the owner's "Looks right". Text is always set safely. */
(() => {
'use strict';
const BUCKET = 'expense-receipts';
const CATEGORIES = [['blanks', 'Blank shirts / S&S'], ['transfers', 'DTF / transfers'], ['supplies', 'Supplies (ink, film, tape)'], ['equipment', 'Equipment'], ['shipping', 'Shipping / postage'], ['fees', 'Fees (Square, Venmo, website)'], ['other', 'Other']];
const CAT_LABEL = Object.fromEntries(CATEGORIES);
const PAID_WITH = [['card', 'Card'], ['cash', 'Cash'], ['venmo', 'Venmo'], ['paypal', 'PayPal'], ['cashapp', 'Cash App'], ['zelle', 'Zelle'], ['check', 'Check'], ['bank', 'Bank transfer'], ['other', 'Other']];
const PAID_LABEL = Object.fromEntries(PAID_WITH);
const NEW_COLUMNS = ['tax', 'paid_with', 'receipt_hash']; // added by storefront migration 20270102_01_quick_expense
const LAST_PAID = 'pa_rs_paid_with';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const usd = (n) => '$' + r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const loose = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const lastPaid = () => { try { const v = localStorage.getItem(LAST_PAID); return PAID_LABEL[v] ? v : ''; } catch (_) { return ''; } };
const rememberPaid = (v) => { try { if (PAID_LABEL[v]) localStorage.setItem(LAST_PAID, v); } catch (_) { /* private mode */ } };

// Same amount, within a week, and the same store (or no store on one of them): probably logged twice.
function findDuplicate(expenses, row) {
  const day = (v) => Date.parse(String(v || '') + 'T12:00:00Z');
  const t = day(row.spent_on), v = loose(row.vendor);
  return (expenses || []).find((e) => e && e.id !== row.id && r2(e.amount) === r2(row.amount) &&
    Math.abs(day(e.spent_on) - t) <= 7 * 86400000 && (!v || !loose(e.vendor) || loose(e.vendor) === v)) || null;
}

// The type of expense used last time at this store ("Ninja" → transfers). '' when there's no match.
function guessCategory(expenses, vendor) {
  const v = loose(vendor);
  if (v.length < 3) return '';
  const same = (e) => { const w = loose(e.vendor); return w && (w === v || (v.length >= 5 && w.length >= 5 && (w.startsWith(v) || v.startsWith(w)))); };
  const hit = (expenses || []).filter((e) => e && CAT_LABEL[e.category] && same(e))
    .sort((a, b) => String(b.spent_on || '').localeCompare(String(a.spent_on || '')))[0];
  return hit ? hit.category : '';
}

// Store names used before, most recent first (for the suggestions under "Store or company").
function pastVendors(expenses) {
  const seen = new Set(), out = [];
  for (const e of [...(expenses || [])].sort((a, b) => String(b?.spent_on || '').localeCompare(String(a?.spent_on || '')))) {
    const name = String(e?.vendor || '').trim(), k = loose(name);
    if (name && !seen.has(k)) { seen.add(k); out.push(name); }
    if (out.length >= 60) break;
  }
  return out;
}

// The card's starting values from the server's reading (or empty when there is none).
// ctx: { expenses: past expenses (for the store's usual type), paid: the last "paid with" used here }.
function fromReading(reading, today, ctx = {}) {
  const r = reading || null;
  const unsure = new Set(r ? r.unsure || [] : []);
  const lines = r && Array.isArray(r.lines) ? r.lines : [];
  const vendor = r ? r.vendor || '' : '';
  let category = r && CAT_LABEL[r.category] ? r.category : 'blanks', learned = false;
  if (!r || unsure.has('category')) {
    const g = guessCategory(ctx.expenses, vendor);
    if (g) { category = g; learned = true; unsure.delete('category'); }
  }
  const readPaid = r && PAID_LABEL[r.paid_with] ? r.paid_with : '';
  return {
    amount: r && r.total > 0 ? r2(r.total) : '',
    spent_on: r && r.date ? r.date : today,
    vendor,
    category,
    learned,
    tax: r && r.tax > 0 && (!(r.total > 0) || r.tax <= r.total) ? r2(r.tax) : '',
    paid_with: readPaid || (PAID_LABEL[ctx.paid] ? ctx.paid : ''),
    note: lines.length ? lines.slice(0, 3).map((l) => (l.quantity ? l.quantity + ' × ' : '') + l.description).join(', ') + (lines.length > 3 ? ' and ' + (lines.length - 3) + ' more' : '') : '',
    summary: [lines.length ? lines.length + ' line' + (lines.length > 1 ? 's' : '') : '', r && r.shipping > 0 ? 'shipping ' + usd(r.shipping) : ''].filter(Boolean).join(' · '),
    unsure,
  };
}

// What is kept of the reading with the expense (for the order breakdown later). Small and plain.
function keepReading(reading) {
  if (!reading) return null;
  const { vendor, date, total, tax, shipping, category, paid_with, lines, unsure } = reading;
  return { vendor, date, total, tax, shipping, category, paid_with, lines: (lines || []).slice(0, 60), unsure, read_at: new Date().toISOString() };
}

// The photo's fingerprint (SHA-256, hex). null where the browser can't make one.
async function fingerprint(file) {
  try {
    const d = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch (_) { return null; }
}

// Save (insert, or update when id is given). Until the Jan 2 database change is applied, the three new
// columns don't exist yet: then it saves again without them and keeps tax and "paid with" in the note.
async function saveRow(db, row, id) {
  const write = (r) => (id ? db.from('cc_expenses').update(r).eq('id', id).select('*') : db.from('cc_expenses').insert(r).select('*'));
  let res = await write(row);
  const msg = res.error?.message || '';
  if (res.error && /column|schema cache/i.test(msg) && NEW_COLUMNS.some((c) => msg.includes(c))) {
    const plain = { ...row };
    NEW_COLUMNS.forEach((c) => delete plain[c]);
    const extra = [row.tax > 0 ? 'tax ' + usd(row.tax) : '', PAID_LABEL[row.paid_with] ? 'paid by ' + PAID_LABEL[row.paid_with] : ''].filter(Boolean).join(', ');
    if (extra && !String(plain.note || '').includes(extra)) plain.note = ((plain.note ? plain.note + ' · ' : '') + extra).slice(0, 500);
    res = await write(plain);
  }
  return res;
}

// Recent expenses from the database, so the duplicate checks work from any page (and for a bookkeeper).
async function recent(db, extra) {
  let rows = [];
  try {
    const { data, error } = await db.from('cc_expenses').select('*').order('spent_on', { ascending: false }).limit(400);
    if (!error && Array.isArray(data)) rows = data;
  } catch (_) { /* offline: the page's own list below still counts */ }
  const have = new Set(rows.map((r) => r.id));
  return [...rows, ...(Array.isArray(extra) ? extra : []).filter((e) => e && !have.has(e.id))];
}
async function sameReceipt(db, list, hash) {
  if (!hash) return null;
  const inList = list.find((e) => e && e.receipt_hash === hash);
  if (inList) return inList;
  try {
    const { data, error } = await db.from('cc_expenses').select('*').eq('receipt_hash', hash).limit(1);
    if (!error && Array.isArray(data)) return data.find((e) => e && e.receipt_hash === hash) || null;
  } catch (_) { /* column not there yet */ }
  return null;
}

async function shrink(file) {
  if (!file) return null;
  if (file.type === 'application/pdf') return file.size <= 10 * 1024 * 1024 ? { blob: file, ext: 'pdf', type: 'application/pdf' } : null;
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    if (blob && blob.size) return { blob, ext: 'jpg', type: 'image/jpeg' };
  } catch (_) { /* fall through: send the original if it is a type the reader takes */ }
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
  return ext && file.size <= 5 * 1024 * 1024 ? { blob: file, ext, type: file.type } : null;
}

function fileName(ext) {
  const a = new Uint32Array(2); crypto.getRandomValues(a);
  return ymd(new Date()).replace(/-/g, '') + '-' + a[0].toString(36) + a[1].toString(36) + '.' + ext;
}

const LOADING = '<div class="rs-top"><h3>Reading the receipt…</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div><p class="owner-mini">This takes a few seconds.</p>';

function overlay(html, onClose) {
  const wrap = document.createElement('div');
  wrap.className = 'rs-overlay';
  wrap.innerHTML = `<div class="rs-card" role="dialog" aria-modal="true" aria-label="Snap a receipt">${html}</div>`;
  document.body.appendChild(wrap);
  let closed = false;
  const closers = [];
  const close = () => { if (closed) return; closed = true; wrap.remove(); document.removeEventListener('keydown', onKey); onClose?.(); closers.forEach((f) => f()); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-rs="close"]')) close(); });
  return { wrap, card: wrap.firstElementChild, close, onClose: (f) => closers.push(f) };
}

// A short note at the bottom after a save, with "Snap another" (and "Which orders?" for blanks / transfers).
function toast(row, { again, link } = {}) {
  document.querySelector('.rs-toast')?.remove();
  const t = document.createElement('div');
  t.className = 'rs-toast'; t.setAttribute('role', 'status');
  t.innerHTML = `<span class="rs-toast-text">✓ Saved <strong>${esc(usd(row.amount))}</strong>${row.vendor ? ' at ' + esc(row.vendor) : ''}</span>
    ${link ? '<button type="button" class="btn ghost sm" data-rs-toast="link">🔗 Which orders?</button>' : ''}
    ${again ? '<button type="button" class="btn primary sm" data-rs-toast="again">📸 Snap another</button>' : ''}
    <button type="button" class="rs-toast-x" data-rs-toast="x" aria-label="Close">✕</button>`;
  document.body.appendChild(t);
  const timer = setTimeout(() => t.remove(), 9000);
  t.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rs-toast]'); if (!b) return;
    clearTimeout(timer); t.remove();
    if (b.dataset.rsToast === 'again') again?.();
    if (b.dataset.rsToast === 'link') link?.();
  });
}

function cardForm(v, { photo, note, mode, vendors }) {
  const mark = (f) => (v.unsure.has(f) ? ' rs-unsure' : '');
  const hint = (f) => (v.unsure.has(f) ? '<small class="rs-hint">Check this</small>' : '');
  return `<form class="rs-form ao-form" data-rs-form novalidate>
    <div class="rs-top"><h3>${mode === 'bookkeeper' ? 'Log this receipt' : 'Check and save'}</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div>
    ${note ? `<p class="rs-note">${esc(note)}</p>` : ''}
    ${photo ? `<p class="owner-mini">🧾 Receipt photo saved privately with this expense.</p>` : ''}
    <label class="ao-field rs-total${mark('total')}"><span class="form-label">Total paid ($) *</span><input class="field" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="100000" required value="${esc(v.amount)}">${hint('total')}</label>
    <label class="ao-field${mark('vendor')}"><span class="form-label">Store or company</span><input class="field" name="vendor" maxlength="120" autocomplete="off" list="rs-vendors" value="${esc(v.vendor)}">${hint('vendor')}</label>
    <datalist id="rs-vendors">${(vendors || []).map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
    <div class="rs-two">
      <label class="ao-field${mark('date')}"><span class="form-label">Date *</span><input class="field" name="spent_on" type="date" required value="${esc(v.spent_on)}">${hint('date')}</label>
      <label class="ao-field${mark('category')}"><span class="form-label">What was it for? *</span><select class="field" name="category" required>${CATEGORIES.map(([k, t]) => `<option value="${k}"${v.category === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${hint('category')}<small class="rs-learned"${v.learned ? '' : ' hidden'}>Same as last time at this store</small></label>
    </div>
    <div class="rs-two">
      <label class="ao-field${mark('paid_with')}"><span class="form-label">Paid with</span><select class="field" name="paid_with"><option value="">Not sure</option>${PAID_WITH.map(([k, t]) => `<option value="${k}"${v.paid_with === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${hint('paid_with')}</label>
      <label class="ao-field${mark('tax')}"><span class="form-label">Sales tax ($)</span><input class="field" name="tax" type="number" inputmode="decimal" step="0.01" min="0" max="100000" placeholder="0.00" value="${esc(v.tax)}">${hint('tax')}</label>
    </div>
    <label class="ao-field"><span class="form-label">Note</span><input class="field" name="note" maxlength="500" value="${esc(v.note)}"></label>
    ${v.summary ? `<p class="owner-mini">Read from the receipt: ${esc(v.summary)}.</p>` : ''}
    <p class="rs-status owner-mini" aria-live="polite"></p>
    <div class="ao-actions rs-actions"><button type="submit" class="btn primary rs-save">Save</button><button type="button" class="btn ghost" data-rs="close">Cancel</button></div>
  </form>`;
}

/* open({ db, mode: 'owner' | 'bookkeeper', expenses: () => [...], onSaved(row), offerLink })
   Must be called from a tap: it opens the phone's camera / file picker right away. */
function open(opts) {
  const db = opts.db, mode = opts.mode === 'bookkeeper' ? 'bookkeeper' : 'owner';
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/*,application/pdf'; input.hidden = true;
  document.body.appendChild(input);
  input.addEventListener('change', () => { const f = input.files && input.files[0]; input.remove(); if (f) void run(f); }, { once: true });
  input.addEventListener('cancel', () => input.remove(), { once: true });
  input.click();

  async function run(file) {
    const st = { path: null, saved: false };
    const drop = () => { if (st.path && !st.saved) { const p = st.path; st.path = null; void Promise.resolve().then(() => db.storage.from(BUCKET).remove([p])).catch(() => {}); } };
    const ui = overlay(LOADING, drop);
    const today = ymd(new Date());
    let reading = null, note = '';
    const [hash, list] = await Promise.all([fingerprint(file), recent(db, typeof opts.expenses === 'function' ? opts.expenses() : [])]);
    const same = await sameReceipt(db, list, hash);
    if (same) {
      if (!ui.wrap.isConnected) return;
      const again = await new Promise((res) => {
        ui.card.innerHTML = `<div class="rs-top"><h3>Already logged</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div>
          <p class="rs-note">You saved this exact receipt on ${esc(same.spent_on)}: ${esc(usd(same.amount))}${same.vendor ? ' at ' + esc(same.vendor) : ''}.</p>
          <div class="ao-actions rs-actions"><button type="button" class="btn primary" data-rs="close">Skip it</button><button type="button" class="btn ghost" data-rs-again>Log it again anyway</button></div>`;
        ui.card.querySelector('[data-rs-again]').addEventListener('click', () => res(true), { once: true });
        ui.onClose(() => res(false));
      });
      if (!again || !ui.wrap.isConnected) return;
      ui.card.innerHTML = LOADING;
    }
    try {
      const prepared = await shrink(file);
      if (!prepared) throw Object.assign(new Error('That file type can\'t be read. Use a photo (JPG, PNG) or a PDF.'), { friendly: true });
      const { data: who } = await db.auth.getUser();
      if (!who?.user?.id) throw Object.assign(new Error('Sign in again.'), { friendly: true });
      const p = who.user.id + '/' + fileName(prepared.ext);
      const up = await db.storage.from(BUCKET).upload(p, prepared.blob, { contentType: prepared.type, upsert: false });
      if (up.error) throw Object.assign(new Error(/bucket/i.test(up.error.message || '') ? 'Receipt photos aren\'t switched on yet.' : 'Couldn\'t save the photo: ' + up.error.message), { friendly: true });
      st.path = p;
      if (!ui.wrap.isConnected) return drop(); // closed while uploading
      const res = await db.functions.invoke('cc-receipt-read', { body: { path: p } });
      const out = res.data || null;
      if (res.error || !out?.ok) note = 'Couldn\'t read it automatically. Type the total; the photo is saved.';
      else if (!out.configured) note = 'Automatic reading isn\'t switched on yet, so type the total. The photo is still saved with the expense.';
      else if (!out.reading) note = (out.error || 'Couldn\'t read this receipt.') + ' The photo is still saved.';
      else reading = out.reading;
    } catch (e) {
      note = e.friendly ? e.message + ' You can still type the expense.' : 'Something went wrong with the photo. You can still type the expense.';
    }
    if (!ui.wrap.isConnected) return;
    fillCard(ui, opts, mode, { st, reading, note, today, hash, list });
  }
}

// Type an expense by hand: the same card, no photo.
async function typeIn(opts) {
  const mode = opts.mode === 'bookkeeper' ? 'bookkeeper' : 'owner';
  const ui = overlay('<p class="owner-mini">Loading…</p>');
  const list = await recent(opts.db, typeof opts.expenses === 'function' ? opts.expenses() : []);
  if (!ui.wrap.isConnected) return;
  fillCard(ui, opts, mode, { st: { path: null, saved: false }, reading: null, note: '', today: ymd(new Date()), hash: null, list });
}

function fillCard(ui, opts, mode, { st, reading, note, today, hash, list }) {
  const db = opts.db;
  const v = fromReading(reading, today, { expenses: list, paid: lastPaid() });
  ui.card.innerHTML = cardForm(v, { photo: !!st.path, note, mode, vendors: pastVendors(list) });
  const form = ui.card.querySelector('[data-rs-form]');
  const el = form.elements, btn = form.querySelector('.rs-save');
  const say = (t, warn) => { const s = form.querySelector('.rs-status'); s.textContent = t; s.classList.toggle('rs-warn', !!warn); };
  const label = () => { const a = r2(el.amount.value); btn.textContent = form.dataset.dup ? 'Save anyway' : a > 0 ? 'Save ' + usd(a) : 'Save'; };
  label();
  (form.querySelector('.rs-unsure input, .rs-unsure select') || (v.amount ? btn : el.amount)).focus();
  // A store typed by hand picks its usual type, until the type is changed by hand.
  let catTouched = !!reading && !v.unsure.has('category') && !v.learned;
  el.category.addEventListener('change', () => { catTouched = true; form.querySelector('.rs-learned').hidden = true; });
  el.vendor.addEventListener('input', () => {
    if (catTouched) return;
    const g = guessCategory(list, el.vendor.value);
    if (g) { el.category.value = g; form.querySelector('.rs-learned').hidden = false; }
  });
  form.addEventListener('input', (e) => { if (e.target.name !== 'note' && form.dataset.dup) { delete form.dataset.dup; say(''); } label(); });
  let saving = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (saving) return;
    if (!form.checkValidity()) { form.reportValidity(); return say('Fill in the total, date and what it was for.', true); }
    const tax = el.tax.value === '' ? null : r2(el.tax.value);
    const row = {
      amount: r2(el.amount.value), category: el.category.value, spent_on: el.spent_on.value,
      vendor: el.vendor.value.trim() || null, note: el.note.value.trim() || null,
      tax: tax > 0 ? tax : null, paid_with: PAID_LABEL[el.paid_with.value] ? el.paid_with.value : null,
      receipt_path: st.path, receipt_hash: st.path && hash ? hash : null,
      source: st.path ? 'receipt' : 'manual', ai_reading: keepReading(reading), checked: mode === 'owner',
    };
    if (!(row.amount > 0) || !CAT_LABEL[row.category] || !/^\d{4}-\d{2}-\d{2}$/.test(row.spent_on)) return say('Check the total, type and date.', true);
    if (row.tax != null && row.tax > row.amount) return say('The tax can\'t be more than the total.', true);
    const dup = findDuplicate(list, row);
    if (dup && form.dataset.dup !== String(dup.id)) {
      form.dataset.dup = String(dup.id); label();
      return say('This looks like the ' + usd(dup.amount) + (dup.vendor ? ' ' + dup.vendor : '') + ' expense from ' + dup.spent_on + '. Tap "Save anyway" to keep both.', true);
    }
    saving = true; btn.disabled = true; say('Saving…');
    const { data, error } = await saveRow(db, row);
    saving = false; btn.disabled = false;
    if (error || !data?.length) return say('Couldn\'t save: ' + (error?.message || 'no change was made') + '.', true);
    st.saved = true; rememberPaid(row.paid_with);
    const saved = { ...row, ...data[0] };
    ui.close();
    opts.onSaved?.(saved);
    document.dispatchEvent(new CustomEvent('cc:expense-saved', { detail: saved }));
    const W = window.PersenWorkflow;
    toast(saved, {
      again: () => open(opts),
      link: mode === 'owner' && opts.offerLink && W && ['blanks', 'transfers'].includes(saved.category) ? () => void W.reload().then(() => W.linkExpense(saved.id)) : null,
    });
  });
}

// From anywhere in the Command Center (bottom bar, menu, Home): snap without opening Money first.
function quick(opts = {}) {
  return open({ db: opts.db || window.PA?.db, mode: opts.mode || 'owner', expenses: opts.expenses || (() => []), onSaved: opts.onSaved, offerLink: true });
}

// The home-screen shortcut (?snap=1) can't open the camera by itself (phones need a tap), so it shows one big button.
function prompt(opts = {}) {
  const ui = overlay(`<div class="rs-top"><h3>Log an expense</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div>
    <div class="rs-prompt"><button type="button" class="btn primary rs-snap" data-rs-go="snap">📸 Take a photo of the receipt</button><button type="button" class="btn ghost" data-rs-go="type">Type it instead</button></div>`);
  ui.card.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rs-go]'); if (!b) return;
    ui.close();
    const o = { db: opts.db || window.PA?.db, mode: opts.mode || 'owner', expenses: opts.expenses || (() => []), onSaved: opts.onSaved, offerLink: opts.mode !== 'bookkeeper' };
    if (b.dataset.rsGo === 'snap') open(o); else void typeIn(o);
  });
  return ui;
}

// ?snap=1 (the phone shortcut): once the owner's dashboard or the bookkeeper screen is showing, ask once.
function launchFromUrl() {
  let wanted = false;
  try { wanted = new URLSearchParams(location.search).get('snap') === '1'; } catch (_) { return; }
  if (!wanted) return;
  let stop = null;
  const tryNow = () => {
    const owner = document.querySelector('.cc-bottom, #cc-menu'), books = document.querySelector('[data-bk="snap"]');
    if (!window.PA?.db || (!owner && !books)) return false;
    try { const u = new URL(location.href); u.searchParams.delete('snap'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (_) { /* keep going */ }
    prompt({ mode: books && !owner ? 'bookkeeper' : 'owner' });
    return true;
  };
  if (tryNow()) return;
  const mo = new MutationObserver(() => { if (tryNow()) { mo.disconnect(); clearTimeout(stop); } });
  mo.observe(document.documentElement, { childList: true, subtree: true });
  stop = setTimeout(() => mo.disconnect(), 120000);
}

// Show a saved receipt (a link that works for 5 minutes, never public).
async function view(db, path) {
  const ui = overlay('<div class="rs-top"><h3>Receipt</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div><p class="owner-mini">Loading…</p>');
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 300);
  if (!ui.wrap.isConnected) return;
  const body = ui.card.querySelector('p');
  if (error || !data?.signedUrl) { body.textContent = 'Couldn\'t open the receipt: ' + (error?.message || 'not found') + '.'; return; }
  const url = data.signedUrl;
  if (/\.pdf$/i.test(path)) { body.innerHTML = `<a class="btn primary sm" target="_blank" rel="noopener noreferrer" href="${esc(url)}">Open the PDF</a>`; return; }
  const img = document.createElement('img'); img.className = 'rs-img'; img.alt = 'Receipt photo'; img.src = url;
  body.replaceWith(img);
}

// A short line for lists: "tax $2.35 · paid by Card".
const extras = (e) => [e && e.tax > 0 ? 'tax ' + usd(e.tax) : '', e && PAID_LABEL[e.paid_with] ? 'paid by ' + PAID_LABEL[e.paid_with] : ''].filter(Boolean).join(' · ');

if (typeof document !== 'undefined' && typeof location !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', launchFromUrl, { once: true }); else launchFromUrl();
}
window.PersenReceipts = Object.freeze({ open, typeIn, quick, prompt, view, saveRow, extras, findDuplicate, guessCategory, pastVendors, fromReading, keepReading, fingerprint, CATEGORIES, PAID_WITH });
})();
