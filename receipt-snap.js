/* Snap a receipt (makeover phase 1, Dec 20).
   One photo (or PDF) → saved privately in the 'expense-receipts' bucket → read by the cc-receipt-read
   server function → a card with the fields filled in → check and tap Save.
   If receipt reading isn't switched on, or it can't read the photo, the card opens empty so the person
   types the total; the photo is still kept with the expense. Owners save expenses as checked; a
   bookkeeper's expenses wait for the owner's "Looks right". Text is always set safely. */
(() => {
'use strict';
const BUCKET = 'expense-receipts';
const CATEGORIES = [['blanks', 'Blank shirts / S&S'], ['transfers', 'DTF / transfers'], ['supplies', 'Supplies (ink, film, tape)'], ['equipment', 'Equipment'], ['shipping', 'Shipping / postage'], ['fees', 'Fees (Square, Venmo, website)'], ['other', 'Other']];
const CAT_LABEL = Object.fromEntries(CATEGORIES);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const usd = (n) => '$' + r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ymd = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const loose = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Same amount, within a week, and the same store (or no store on one of them): probably logged twice.
function findDuplicate(expenses, row) {
  const day = (v) => Date.parse(String(v || '') + 'T12:00:00Z');
  const t = day(row.spent_on), v = loose(row.vendor);
  return (expenses || []).find((e) => e && e.id !== row.id && r2(e.amount) === r2(row.amount) &&
    Math.abs(day(e.spent_on) - t) <= 7 * 86400000 && (!v || !loose(e.vendor) || loose(e.vendor) === v)) || null;
}

// The card's starting values from the server's reading (or empty when there is none).
function fromReading(reading, today) {
  const r = reading || null;
  const unsure = new Set(r ? r.unsure || [] : []);
  const lines = r && Array.isArray(r.lines) ? r.lines : [];
  const extras = [];
  if (r && r.tax > 0) extras.push('tax ' + usd(r.tax));
  if (r && r.shipping > 0) extras.push('shipping ' + usd(r.shipping));
  return {
    amount: r && r.total > 0 ? r2(r.total) : '',
    spent_on: r && r.date ? r.date : today,
    vendor: r ? r.vendor || '' : '',
    category: r && CAT_LABEL[r.category] ? r.category : 'blanks',
    note: lines.length ? lines.slice(0, 3).map((l) => (l.quantity ? l.quantity + ' × ' : '') + l.description).join(', ') + (lines.length > 3 ? ' and ' + (lines.length - 3) + ' more' : '') : '',
    summary: [lines.length ? lines.length + ' line' + (lines.length > 1 ? 's' : '') : '', ...extras].filter(Boolean).join(' · '),
    unsure,
  };
}

// What is kept of the reading with the expense (for the order breakdown later). Small and plain.
function keepReading(reading) {
  if (!reading) return null;
  const { vendor, date, total, tax, shipping, category, lines, unsure } = reading;
  return { vendor, date, total, tax, shipping, category, lines: (lines || []).slice(0, 60), unsure, read_at: new Date().toISOString() };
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

function overlay(html) {
  const wrap = document.createElement('div');
  wrap.className = 'rs-overlay';
  wrap.innerHTML = `<div class="rs-card" role="dialog" aria-modal="true" aria-label="Snap a receipt">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-rs="close"]')) close(); });
  return { wrap, card: wrap.firstElementChild, close };
}

function cardForm(v, { photo, note, mode }) {
  const mark = (f) => (v.unsure.has(f) ? ' rs-unsure' : '');
  const hint = (f) => (v.unsure.has(f) ? '<small class="rs-hint">Check this</small>' : '');
  return `<form class="rs-form ao-form" data-rs-form>
    <div class="rs-top"><h3>${mode === 'bookkeeper' ? 'Log this receipt' : 'Check and save'}</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div>
    ${note ? `<p class="rs-note">${esc(note)}</p>` : ''}
    ${photo ? `<p class="owner-mini">🧾 Receipt saved privately with this expense.</p>` : ''}
    <label class="ao-field${mark('total')}"><span class="form-label">Total paid ($) *</span><input class="field" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="100000" required value="${esc(v.amount)}">${hint('total')}</label>
    <label class="ao-field${mark('date')}"><span class="form-label">Date *</span><input class="field" name="spent_on" type="date" required value="${esc(v.spent_on)}">${hint('date')}</label>
    <label class="ao-field${mark('vendor')}"><span class="form-label">Store or company</span><input class="field" name="vendor" maxlength="120" value="${esc(v.vendor)}">${hint('vendor')}</label>
    <label class="ao-field${mark('category')}"><span class="form-label">What was it for? *</span><select class="field" name="category" required>${CATEGORIES.map(([k, t]) => `<option value="${k}"${v.category === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${hint('category')}</label>
    <label class="ao-field"><span class="form-label">Note</span><input class="field" name="note" maxlength="500" value="${esc(v.note)}"></label>
    ${v.summary ? `<p class="owner-mini">Read from the receipt: ${esc(v.summary)}.</p>` : ''}
    <p class="rs-status owner-mini" aria-live="polite"></p>
    <div class="ao-actions"><button type="submit" class="btn primary">Save</button><button type="button" class="btn ghost" data-rs="close">Cancel</button></div>
  </form>`;
}

/* open({ db, mode: 'owner' | 'bookkeeper', expenses: () => [...], onSaved(row) })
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
    const ui = overlay('<div class="rs-top"><h3>Reading the receipt…</h3><button type="button" class="btn ghost sm" data-rs="close" aria-label="Close">✕</button></div><p class="owner-mini">This takes a few seconds.</p>');
    const today = ymd(new Date());
    let path = null, reading = null, note = '';
    try {
      const prepared = await shrink(file);
      if (!prepared) throw Object.assign(new Error('That file type can\'t be read. Use a photo (JPG, PNG) or a PDF.'), { friendly: true });
      const { data: who } = await db.auth.getUser();
      if (!who?.user?.id) throw Object.assign(new Error('Sign in again.'), { friendly: true });
      const p = who.user.id + '/' + fileName(prepared.ext);
      const up = await db.storage.from(BUCKET).upload(p, prepared.blob, { contentType: prepared.type, upsert: false });
      if (up.error) throw Object.assign(new Error(/bucket/i.test(up.error.message || '') ? 'Receipt photos aren\'t switched on yet.' : 'Couldn\'t save the photo: ' + up.error.message), { friendly: true });
      path = p;
      const res = await db.functions.invoke('cc-receipt-read', { body: { path } });
      const out = res.data || null;
      if (res.error || !out?.ok) note = 'Couldn\'t read it automatically. Type the total.';
      else if (!out.configured) note = 'Automatic reading isn\'t switched on yet. Type the total.';
      else if (!out.reading) note = out.error || 'Couldn\'t read this receipt. Type the total.';
      else reading = out.reading;
    } catch (e) {
      note = e.friendly ? e.message + ' You can still type the expense.' : 'Something went wrong with the photo. You can still type the expense.';
    }
    if (!ui.wrap.isConnected) return;
    fillCard(ui, opts, mode, { path, reading, note, today });
  }
}

// Type an expense by hand: the same card, no photo.
function typeIn(opts) {
  const mode = opts.mode === 'bookkeeper' ? 'bookkeeper' : 'owner';
  const ui = overlay('');
  fillCard(ui, opts, mode, { path: null, reading: null, note: '', today: ymd(new Date()) });
}

function fillCard(ui, opts, mode, { path, reading, note, today }) {
  const db = opts.db;
  const v = fromReading(reading, today);
  ui.card.innerHTML = cardForm(v, { photo: !!path, note, mode });
  const form = ui.card.querySelector('[data-rs-form]');
  (form.querySelector('.rs-unsure input, .rs-unsure select') || form.elements.amount).focus();
  let saving = false;
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault(); if (saving || !form.reportValidity()) return;
    const say = (t) => { form.querySelector('.rs-status').textContent = t; };
    const row = {
      amount: r2(form.elements.amount.value), category: form.elements.category.value, spent_on: form.elements.spent_on.value,
      vendor: form.elements.vendor.value.trim() || null, note: form.elements.note.value.trim() || null,
      receipt_path: path, source: path ? 'receipt' : 'manual', ai_reading: keepReading(reading), checked: mode === 'owner',
    };
    if (!(row.amount > 0) || !CAT_LABEL[row.category] || !/^\d{4}-\d{2}-\d{2}$/.test(row.spent_on)) return say('Check the total, type and date.');
    const dup = findDuplicate(typeof opts.expenses === 'function' ? opts.expenses() : [], row);
    if (dup && !confirm('This looks like the ' + usd(dup.amount) + (dup.vendor ? ' ' + dup.vendor : '') + ' expense from ' + dup.spent_on + '. Save it again anyway?')) return say('Not saved.');
    saving = true; const btn = form.querySelector('[type="submit"]'); btn.disabled = true; say('Saving…');
    const { data, error } = await db.from('cc_expenses').insert(row).select('*');
    saving = false; btn.disabled = false;
    if (error || !data?.length) return say('Couldn\'t save: ' + (error?.message || 'no change was made') + '.');
    ui.close();
    opts.onSaved?.({ ...row, ...data[0] });
  });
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

window.PersenReceipts = Object.freeze({ open, typeIn, view, findDuplicate, fromReading, keepReading, CATEGORIES });
})();
