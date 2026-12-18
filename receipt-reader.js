'use strict';
/* Persen Command Center: 📥 Add a receipt (Dec 17, 2026).
   Drop in a supply receipt (the Ninja Transfers order email pasted or saved as PDF, or any PDF or text receipt)
   and the app reads it: each item, shipping, tax and the total. It then suggests which orders each item is for:
   blanks by garment, color and size against what the open orders need; a gang sheet split over the orders it
   covers by how much print space each takes. You check the suggestion and save with one tap. Anything not used
   by an order stays as extra stock. Every cent adds up to the receipt total.
   A photo can't be read here: it is kept with the expense, and you type only the total (or send it to Claude).
   The receipt file is kept privately (bucket expense-receipts, owner only).
   Data: cc_expenses (+ receipt_ref, receipt_path, source, needs_review), cc_expense_items, cc_expense_links.
   All text is escaped before it reaches the page. */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; if (root) root.PersenReceipts = api; })(typeof window !== 'undefined' ? window : null, function () {
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[k]));
  const num = (x) => { const n = Number(String(x ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  const usd = (n) => '$' + num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const MONEY = '\\$\\s*(-?[0-9][0-9,]*\\.[0-9]{2})';

  // ---------- reading the receipt ----------
  const SIZE_ALIAS = { XXS: 'XXS', XS: 'XS', S: 'S', SM: 'S', SMALL: 'S', M: 'M', MD: 'M', MED: 'M', MEDIUM: 'M', L: 'L', LG: 'L', LARGE: 'L', XL: 'XL', XXL: '2XL', '2XL': '2XL', '2X': '2XL', XXXL: '3XL', '3XL': '3XL', '3X': '3XL', '4XL': '4XL', '5XL': '5XL', YXS: 'YXS', YS: 'YS', YM: 'YM', YL: 'YL', YXL: 'YXL', OS: 'ONE', OSFA: 'ONE', 'ONE SIZE': 'ONE' };
  const normSize = (z) => SIZE_ALIAS[String(z || '').trim().toUpperCase().replace(/\s+/g, ' ')] || '';
  const COLORS = ['white', 'black', 'navy', 'royal', 'red', 'maroon', 'cardinal', 'forest', 'kelly', 'irish green', 'military green', 'olive', 'sand', 'tan', 'natural', 'cream', 'ash', 'sport grey', 'dark heather', 'heather', 'charcoal', 'graphite', 'grey', 'gray', 'silver', 'light blue', 'carolina blue', 'sapphire', 'purple', 'pink', 'light pink', 'safety pink', 'orange', 'safety orange', 'gold', 'yellow', 'daisy', 'brown', 'chocolate', 'teal', 'mint', 'lime', 'burgundy'];
  function colorOf(text) {
    const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z ]+/g, ' ') + ' ';
    const found = COLORS.filter((c) => t.includes(' ' + c + ' ')).sort((a, b) => b.length - a.length)[0] || '';
    return found === 'gray' ? 'grey' : found;
  }
  // What kind of garment: hoodie, crew, long sleeve, tee, quarter-zip, ... (so a hoodie is never matched to a tee).
  function kindOf(text) {
    const t = String(text || '').toLowerCase();
    if (/quarter[- ]?zip|1\/4[- ]?zip/.test(t)) return 'quarterzip';
    if (/full[- ]?zip|zip[- ]?up|zip hood/.test(t)) return 'zip';
    if (/hood|g185|18500/.test(t)) return 'hoodie';
    if (/crew\s*neck|crewneck|\bcrew\b|g180\b|18000/.test(t)) return 'crew';
    if (/long[- ]?sleeve|\bl\/s\b|\bls\b|tt11l|g240|2400/.test(t)) return 'longsleeve';
    if (/jacket|windbreaker|88183/.test(t)) return 'jacket';
    if (/apron/.test(t)) return 'apron';
    if (/beanie|toque/.test(t)) return 'beanie';
    if (/\bhat\b|\bcap\b|trucker|snapback/.test(t)) return 'hat';
    if (/sweatshirt|fleece/.test(t)) return 'crew';
    if (/t-?shirt|\btee\b|tshirt|64000|g640|\b5000\b|g500|tt11\b|performance/.test(t)) return 'tee';
    return '';
  }
  const STYLE_RE = /\b([A-Z]{1,4}\d{2,5}[A-Z]?|\d{4,5}[A-Z]?)\b/g;
  const stylesIn = (text) => [...String(text || '').toUpperCase().matchAll(STYLE_RE)].map((m) => m[1]);

  // Text of a receipt -> { vendor, ref, date, items, subtotal, shipping, tax, discount, total }.
  // Built around the Ninja Transfers order email ("Name × 2", then "BLACK / M" or "20 Feet / VIVID AF", then "$27.54");
  // other receipts with "Subtotal / Shipping / Tax / Total" lines still give their totals.
  function parseReceipt(raw) {
    const text = String(raw || '').replace(/\r/g, '').replace(/\u00a0/g, ' ');
    const lines = text.split('\n').map((l) => l.replace(/\[[^\]]*\]\t?/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const vendor = /ninja\s*transfers/i.test(text) ? 'Ninja Transfers' : /s\s*&\s*s activewear|ssactivewear/i.test(text) ? 'S&S Activewear' : /sanmar/i.test(text) ? 'SanMar' : /amazon/i.test(text) ? 'Amazon' : /jiffy/i.test(text) ? 'Jiffy Shirts' : '';
    const refM = /\b(NT-\d{5,})\b/.exec(text) || /order\s*(?:number|no\.?|#)\s*:?\s*#?\s*([A-Z0-9][A-Z0-9-]{3,30})/i.exec(text);
    const ref = refM ? refM[1].toUpperCase() : '';
    const dateM = /(?:order date|date ordered|order placed|date)\s*:?\s*([A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}|\d{1,2}\/\d{1,2}\/\d{2,4}|\d{4}-\d{2}-\d{2})/i.exec(text);
    let date = '';
    if (dateM) { const t = Date.parse(dateM[1].replace(/\./, '')); if (Number.isFinite(t)) { const d = new Date(t); date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); } }
    const amt = (label) => { const m = new RegExp('^\\s*(?:' + label + ')\\b[^$\\n]{0,30}' + MONEY, 'im').exec(lines.join('\n')); return m ? num(m[1]) : null; };
    const subtotal = amt('sub-?total'), shipping = amt('shipping(?: & handling)?|delivery|freight'), tax = amt('tax(?:es)?|sales tax'),
      discount = amt('discount|savings|promo'), total = amt('(?:order |grand )?total(?! savings)');
    // Items: "<name> × <qty>" (or " x 2"), then option lines, then the line price.
    const items = [];
    for (let i = 0; i < lines.length; i++) {
      const m = /^(.{3,200}?)\s+[×xX]\s*(\d{1,5})$/.exec(lines[i]);
      if (!m || /^(subtotal|shipping|tax|total)/i.test(m[1])) continue;
      const opts = []; let price = null, j = i + 1;
      for (; j < lines.length && j <= i + 6; j++) {
        const pm = new RegExp('^' + MONEY + '$').exec(lines[j]);
        if (pm) { price = num(pm[1]); break; }
        if (/[×]\s*\d+$/.test(lines[j])) break;
        if (!/^reorder this design|^\(?https?:|^style #/i.test(lines[j])) opts.push(lines[j]);
      }
      if (price == null) continue;
      i = j;
      const name = m[1].trim(), qty = Math.max(1, parseInt(m[2], 10)), opt = opts.join(' · ');
      const all = name + ' ' + opt;
      let type = 'supplies', color = '', size = '', gang = false, ft = 0, kind = '';
      if (/gang\s*sheet/i.test(all)) { type = 'transfers'; gang = true; const f = /(\d{1,3})\s*(?:feet|foot|ft)\b/i.exec(all); ft = f ? Number(f[1]) : 0; }
      else if (/\bdtf\b|transfer|patch|vinyl/i.test(all)) type = 'transfers';
      else {
        const cs = /^([A-Za-z][A-Za-z .'-]{1,40}?)\s*\/\s*([A-Za-z0-9 ]{1,9})$/.exec(opts.find((o) => /\//.test(o)) || '');
        if (cs && normSize(cs[2])) { color = colorOf(cs[1]) || cs[1].trim().toLowerCase(); size = normSize(cs[2]); }
        kind = kindOf(name);
        if (size || kind) type = 'blanks';
      }
      items.push({ name, options: opt, qty, price: r2(price), unit: r2(price / qty), type, color, size, kind, gang, ft, styles: stylesIn(name) });
    }
    const itemsSum = r2(items.reduce((n, x) => n + x.price, 0));
    const tot = total != null ? total : subtotal != null ? r2(subtotal + (shipping || 0) + (tax || 0) - (discount || 0)) : itemsSum || null;
    return { vendor, ref, date, items, itemsSum, subtotal, shipping, tax, discount, total: tot, ok: tot != null && tot > 0,
      checked: subtotal == null || !items.length || Math.abs(itemsSum - subtotal) < 0.02 };
  }

  // ---------- what the open orders need ----------
  // Orders come from PersenAllOrders.loadAll(): { kind, id, number, name, created, stage, lines:[{qty,size,garment,name,detail,fee}] }.
  const refOf = (o) => o.kind + ':' + o.id;
  const labelOf = (o) => [o.number, o.name].filter(Boolean).join(' · ').slice(0, 90) || 'Order';
  const OPEN = ['new', 'making'];
  function needs(orders) {
    const out = [];
    for (const o of orders || []) {
      if (!OPEN.includes(o.stage) && o.stage !== 'waiting') continue;
      for (const l of o.lines || []) {
        if (l.fee || !(Number(l.qty) > 0)) continue;
        const text = [l.garment, l.name, l.detail].filter(Boolean).join(' ');
        out.push({ ref: refOf(o), order: o, size: normSize(l.size), color: colorOf(text), kind: kindOf(text), styles: stylesIn(text), qty: Number(l.qty), waiting: o.stage === 'waiting' });
      }
    }
    return out;
  }
  // Blanks: give each receipt line to the orders that need that garment, color and size (oldest order first).
  // An order whose color isn't written down can still match, after orders whose color matches. Leftovers stay as stock.
  function matchBlanks(items, orders, skipRefs = new Set()) {
    const want = needs(orders).filter((n) => !skipRefs.has(n.ref)).map((n) => ({ ...n, left: n.qty }));
    return items.map((it) => {
      if (it.type !== 'blanks' || !it.size) return [];
      const fit = want.filter((n) => n.left > 0 && n.size === it.size && (!it.kind || !n.kind || n.kind === it.kind) && (!n.color || !it.color || n.color === it.color))
        .map((n) => ({ n, score: (n.color && n.color === it.color ? 4 : 0) + (n.kind && n.kind === it.kind ? 2 : 0) + (n.styles.some((s) => it.styles.includes(s)) ? 3 : 0) - (n.waiting ? 5 : 0) }))
        .filter((x) => x.score >= 2)
        .sort((a, b) => b.score - a.score || Date.parse(a.n.order.created) - Date.parse(b.n.order.created));
      let left = it.qty; const uses = new Map();
      for (const { n } of fit) { if (left <= 0) break; const q = Math.min(left, n.left); n.left -= q; left -= q; uses.set(n.ref, (uses.get(n.ref) || 0) + q); }
      return [...uses].map(([ref, qty]) => ({ ref, qty }));
    });
  }
  // Print space one order takes on a gang sheet: pieces × each print's size (from the design text, or Pricing's placements).
  function printArea(o, placements = [], gap = 0.5) {
    const P = (id, w, h) => placements.find((p) => p.id === id) || { w, h };
    const spot = (part) => {
      const t = part.toLowerCase(), wh = /(\d+(?:\.\d+)?)\s*["”]?\s*[x×]\s*(\d+(?:\.\d+)?)/.exec(t);
      if (wh) return { w: Number(wh[1]), h: Number(wh[2]) };
      if (/sleeve/.test(t)) return P('sleeve', 3, 11);
      if (/neck|tag/.test(t)) return P('back-neck', 3, 3);
      if (/oversiz|jumbo/.test(t)) return /back/.test(t) ? P('back-big', 12, 16) : P('front-big', 12, 14);
      if (/left chest|right chest|\bchest\b|pocket|small logo/.test(t)) return P('front', 4.5, 4.5);
      if (/back/.test(t)) return P('back', 10, 10);
      if (/front|center/.test(t)) return P('front-full', 10, 10);
      return null;
    };
    let total = 0;
    for (const l of o.lines || []) {
      if (l.fee || !(Number(l.qty) > 0)) continue;
      const d = String(l.detail || '').replace(/^.*design:\s*/i, '');
      const parts = d.split(/\s*(?:\+|,|&|\band\b|\s-\s|\/)\s*/i).map(spot).filter(Boolean);
      const each = (parts.length ? parts : [P('front', 4.5, 4.5)]).reduce((n, p) => n + (num(p.w) + gap) * (num(p.h) + gap), 0);
      total += Number(l.qty) * each;
    }
    return total;
  }
  // Split a cost in cents by weights, so the parts always add up exactly.
  function shareCents(cost, weights) {
    const C = Math.round(num(cost) * 100), sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
    if (!(sum > 0)) return weights.map(() => 0);
    const raw = weights.map((w) => (C * Math.max(0, w)) / sum), cents = raw.map(Math.floor);
    let left = C - cents.reduce((a, b) => a + b, 0);
    raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0 && weights[i] > 0) { cents[i]++; left--; } });
    return cents.map((c) => c / 100);
  }
  // Which orders a gang sheet probably covers: the orders that got blanks on this receipt, plus open orders
  // made within 3 weeks before it that have no transfer cost yet. You can tick others or untick these.
  function gangGuess(orders, blanksRefs, { date, costed = new Set() } = {}) {
    const t = Date.parse((date || new Date().toISOString().slice(0, 10)) + 'T23:59:59'), from = t - 21 * 864e5;
    return (orders || []).filter((o) => OPEN.includes(o.stage) && o.kind !== 'register' && (blanksRefs.has(refOf(o)) || (!costed.has(refOf(o)) && Date.parse(o.created) >= from && Date.parse(o.created) <= t + 864e5))).map(refOf);
  }

  // The whole plan: receipt lines -> items with "used for" orders; shipping, tax and fees shared by value.
  // picks: { blanks: [[{ref,qty}], ...] per receipt item, gang: [ref, ...] } (from the suggestion or as changed by you).
  function plan(receipt, orders, picks, { placements = [], gap = 0.5 } = {}) {
    const byRef = new Map((orders || []).map((o) => [refOf(o), o]));
    const items = [];
    receipt.items.forEach((it, i) => {
      if (it.gang) {
        const refs = (picks.gang || []).filter((r) => byRef.has(r));
        const areas = refs.map((r) => printArea(byRef.get(r), placements, gap));
        const costs = shareCents(it.price, areas);
        refs.forEach((r, k) => { if (costs[k] > 0) { const o = byRef.get(r), pcs = Math.max(1, (o.lines || []).filter((l) => !l.fee).reduce((n, l) => n + (Number(l.qty) || 0), 0)); items.push({ name: (it.name + (it.ft ? ' ' + it.ft + ' ft' : '') + ': ' + labelOf(o)).slice(0, 200), type: 'transfers', qty: pcs, unit: costs[k] / pcs, value: costs[k], uses: [{ ref: r, qty: pcs }] }); } });
        const used = r2(costs.reduce((a, b) => a + b, 0));
        if (r2(it.price - used) > 0) items.push({ name: (it.name + ' (not given to an order)').slice(0, 200), type: 'transfers', qty: 1, unit: r2(it.price - used), value: r2(it.price - used), uses: [] });
        return;
      }
      const uses = ((picks.blanks || [])[i] || []).filter((u) => u.ref && num(u.qty) > 0).map((u) => ({ ref: u.ref, qty: Math.round(num(u.qty)) }));
      items.push({ name: [it.name, it.options].filter(Boolean).join(' · ').slice(0, 200), type: it.type, qty: it.qty, unit: it.unit, value: it.price, uses });
    });
    return { items, ...breakdown(receipt.total, items) };
  }
  // Fees (receipt total − items) are shared by each item's value; each item's cost goes to its orders by how many they used.
  function breakdown(total, items) {
    const T = r2(total), vals = items.map((x) => r2(x.value != null ? x.value : x.qty * x.unit)), itemsTotal = r2(vals.reduce((a, b) => a + b, 0));
    const fees = r2(T - itemsTotal), feeParts = fees > 0 ? shareCents(fees, vals) : vals.map(() => 0);
    const perOrder = {}; let toOrders = 0, over = false;
    items.forEach((x, i) => {
      const withFees = r2(vals[i] + feeParts[i]), q = Math.max(1, x.qty), usedQty = x.uses.reduce((n, u) => n + u.qty, 0);
      if (usedQty > q) over = true;
      const parts = shareCents(withFees, [...x.uses.map((u) => u.qty), Math.max(0, q - usedQty)]);
      x.withFees = withFees;
      x.uses.forEach((u, k) => { u.cost = parts[k]; perOrder[u.ref] = r2((perOrder[u.ref] || 0) + parts[k]); toOrders = r2(toOrders + parts[k]); });
    });
    return { total: T, itemsTotal, fees, perOrder, toOrders, stock: r2(T - toOrders), over: over || fees < -0.01 };
  }
  // The first suggestion for a receipt.
  function suggest(receipt, orders, { costed = new Set(), costedBlanks = new Set() } = {}) {
    const blanks = matchBlanks(receipt.items, orders, costedBlanks);
    const blanksRefs = new Set(blanks.flat().map((u) => u.ref));
    const gang = receipt.items.some((x) => x.gang) ? gangGuess(orders, blanksRefs, { date: receipt.date, costed }) : [];
    return { blanks, gang };
  }

  // ---------- the screen ----------
  async function pdfText(file) {
    const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; let out = '';
    for (let p = 1; p <= Math.min(pdf.numPages, 10); p++) {
      const c = await (await pdf.getPage(p)).getTextContent(); let y = null;
      for (const t of c.items) { const ty = Math.round(t.transform?.[5] ?? 0); if (y !== null && Math.abs(ty - y) > 2) out += '\n'; else if (y !== null) out += ' '; out += t.str; y = ty; }
      out += '\n';
    }
    return out;
  }
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const CATS = [['blanks', 'Blanks'], ['transfers', 'Transfers'], ['supplies', 'Supplies'], ['shipping', 'Shipping'], ['equipment', 'Equipment'], ['other', 'Other']];

  function dlgEl() {
    let d = document.getElementById('rr-dialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'rr-dialog'; d.className = 'wf-dialog wf-wide rr-dialog'; document.body.append(d); }
    return d;
  }
  async function open(opts = {}) {
    if (typeof document === 'undefined') return;
    const db = window.PA?.db; if (!db) return alert('Not connected. Refresh the page.');
    const d = dlgEl();
    d.innerHTML = `<form method="dialog" class="wf-form" novalidate><h2>📥 Add a receipt</h2>
      <p class="owner-mini">Upload the receipt (PDF, or the order email saved as PDF), or paste the order email below. The app reads it and suggests which orders it's for.</p>
      <label class="rr-drop"><input type="file" name="file" accept="application/pdf,image/*,.txt,.eml,text/plain"><span>📄 Choose the receipt or take a photo</span></label>
      <label class="ao-field"><span class="form-label">Or paste the email</span><textarea class="field" name="paste" rows="4" placeholder="Open the Ninja Transfers order email, select all, copy, paste here"></textarea></label>
      <p class="rr-msg owner-mini" role="status"></p>
      <div class="wf-actions"><button type="button" class="btn primary" data-rr-read>Read it</button><button type="button" class="btn ghost" data-rr-cancel>Cancel</button></div></form>`;
    if (!d.open) d.showModal();
    const f = d.querySelector('form'), say = (t) => { f.querySelector('.rr-msg').textContent = t; };
    f.addEventListener('click', (e) => { if (e.target.closest('[data-rr-cancel]')) d.close(); });
    const go = async () => {
      const file = f.elements.file.files?.[0] || null, pasted = f.elements.paste.value.trim();
      if (!file && !pasted) return say('Choose the receipt, or paste the email.');
      if (file && file.size > 10 * 1024 * 1024) return say('That file is over 10 MB.');
      try {
        say('Reading…');
        let text = pasted;
        if (file && /pdf$/i.test(file.type || file.name)) text = await pdfText(file);
        else if (file && /^text\/|\.eml$|\.txt$/i.test(file.type + ' ' + file.name)) text = await file.text();
        const receipt = text ? parseReceipt(text) : null;
        await review({ receipt, file, opts });
      } catch (err) { say('Could not read it: ' + (err?.message || err) + '. You can paste the email instead.'); }
    };
    f.querySelector('[data-rr-read]').addEventListener('click', go);
    f.elements.file.addEventListener('change', () => { if (f.elements.file.files?.length) go(); });
  }

  async function review({ receipt, file, opts }) {
    const db = window.PA.db, d = dlgEl();
    let orders = [];
    try { orders = (await window.PersenAllOrders?.loadAll(false))?.orders || []; } catch (_) { orders = []; }
    const recent = Date.now() - 120 * 864e5;
    orders = orders.filter((o) => o.kind !== 'register' && o.stage !== 'cancelled' && (o.stage !== 'done' || Date.parse(o.created) >= recent));
    let settings = null; try { const { data: rows } = await db.from('cc_pricing').select('key,value').eq('key', 'settings'); settings = window.PersenPricing?.normalize?.(rows?.[0]?.value || {}) || null; } catch (_) { /* default sizes */ }
    const placements = settings?.placements || [], gap = num(settings?.ninja?.gap ?? 0.5) || 0.5;
    let links = [], dupe = null;
    try { const { data: l } = await db.from('cc_expense_links').select('order_kind,order_ref,item_type').limit(5000); links = l || []; } catch (_) { links = []; }
    if (receipt?.ref) { try { const { data: x } = await db.from('cc_expenses').select('id,spent_on,amount').eq('receipt_ref', receipt.ref).limit(1); dupe = x?.[0] || null; } catch (_) { dupe = null; } }
    const costed = new Set(links.filter((l) => l.item_type === 'transfers').map((l) => l.order_kind + ':' + l.order_ref));
    const costedBlanks = new Set(links.filter((l) => l.item_type === 'blanks').map((l) => l.order_kind + ':' + l.order_ref));
    const photo = !receipt && file && /^image\//.test(file.type);
    const rc = receipt && receipt.ok ? receipt : { vendor: '', ref: '', date: '', items: [], total: null, ok: false };
    const picks = receipt?.ok ? suggest(rc, orders, { costed, costedBlanks }) : { blanks: [], gang: [] };
    const choices = orders.map((o) => ({ ref: refOf(o), label: labelOf(o) + (o.what ? ' · ' + String(o.what).slice(0, 50) : '') }));
    const optList = (sel) => '<option value="">📦 Extra stock</option>' + choices.map((c) => `<option value="${esc(c.ref)}"${c.ref === sel ? ' selected' : ''}>${esc(c.label)}</option>`).join('');
    const dominant = () => { const by = {}; rc.items.forEach((x) => { by[x.type] = (by[x.type] || 0) + x.price; }); return Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || 'supplies'; };
    const itemRow = (it, i) => it.gang
      ? `<div class="wf-item rr-item" data-i="${i}"><div class="rr-line"><strong>${esc(it.name)}${it.ft ? ' · ' + it.ft + ' ft' : ''}</strong><span>${usd(it.price)}</span></div>
          <p class="owner-mini">Which orders are on this sheet? It's split by how much print space each takes.</p>
          <div class="rr-gang">${choices.map((c) => `<label class="tl-check"><input type="checkbox" data-gang value="${esc(c.ref)}"${picks.gang.includes(c.ref) ? ' checked' : ''}> ${esc(c.label)} <strong class="rr-share" data-ref="${esc(c.ref)}"></strong></label>`).join('') || '<span class="owner-mini">No open orders.</span>'}</div></div>`
      : `<div class="wf-item rr-item" data-i="${i}"><div class="rr-line"><strong>${esc(it.qty)} × ${esc(it.name)}</strong>${it.options ? `<small>${esc(it.options)}</small>` : ''}<span>${usd(it.price)}</span></div>
          <div class="wf-uses">${(picks.blanks[i]?.length ? picks.blanks[i] : [{ ref: '', qty: it.qty }]).map((u) => useRow(u)).join('')}</div>
          <button type="button" class="btn ghost sm" data-rr-add>+ Split with another order</button></div>`;
    const useRow = (u) => `<div class="wf-use rr-use"><span aria-hidden="true">↳</span><select class="field" data-ref aria-label="For which order">${optList(u.ref)}</select><input class="field" data-qty type="number" min="0" step="1" inputmode="numeric" value="${esc(u.qty)}" aria-label="How many"><strong class="wf-use-cost" aria-live="polite"></strong></div>`;
    d.innerHTML = `<form method="dialog" class="wf-form" novalidate><h2>📥 ${photo ? 'Photo receipt' : 'Check this receipt'}</h2>
      ${dupe ? `<p class="owner-flag">This receipt (${esc(rc.ref)}) was already added on ${esc(dupe.spent_on)} for ${usd(dupe.amount)}. Saving again would count it twice.</p>` : ''}
      ${photo ? `<p class="owner-mini">I can't read photos here, so the photo is saved with the expense. Type the total and pick what it was for. (Or send the photo to Claude in chat, and it fills everything in.)</p>` : !receipt?.ok ? `<p class="owner-flag">I couldn't find a total on that receipt. Type it below, or paste the order email instead.</p>` : !receipt.checked ? `<p class="owner-flag">The items add up to ${usd(receipt.itemsSum)}, but the receipt's subtotal is ${usd(receipt.subtotal)}. Check the items before saving.</p>` : ''}
      <div class="wf-sup-top"><label class="ao-field"><span class="form-label">From</span><input class="field" name="vendor" maxlength="120" value="${esc(rc.vendor)}"></label>
        <label class="ao-field"><span class="form-label">Date</span><input class="field" type="date" name="date" value="${esc(rc.date || today())}"></label>
        <label class="ao-field"><span class="form-label">Total paid ($)</span><input class="field" type="number" min="0.01" step="0.01" name="total" value="${rc.total ? esc(r2(rc.total).toFixed(2)) : ''}"${rc.ok ? ' readonly' : ''}></label>
        <label class="ao-field"><span class="form-label">What it was</span><select class="field" name="category">${CATS.map(([k, t]) => `<option value="${k}"${k === (rc.items.length ? dominant() : 'supplies') ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
      ${rc.ref ? `<p class="owner-mini">Order ${esc(rc.ref)}${rc.shipping ? ' · shipping ' + usd(rc.shipping) : ''}${rc.tax ? ' · tax ' + usd(rc.tax) : ''} (shared over the items by value)</p>` : ''}
      ${rc.items.length ? `<div class="wf-items">${rc.items.map(itemRow).join('')}</div>` : `<label class="ao-field"><span class="form-label">For which order (optional)</span><select class="field" name="oneRef">${optList(opts.order ? opts.order.kind + ':' + opts.order.id : '')}</select></label>`}
      <div class="wf-bd-sum" aria-live="polite"></div><p class="wf-error" role="alert"></p>
      <div class="wf-actions"><button type="submit" class="btn primary">✓ Save receipt</button><button type="button" class="btn ghost" data-rr-cancel>Cancel</button></div></form>`;
    if (!d.open) d.showModal();
    const f = d.querySelector('form'), err = f.querySelector('.wf-error');
    const currentPicks = () => ({ blanks: rc.items.map((it, i) => it.gang ? [] : [...f.querySelectorAll(`.rr-item[data-i="${i}"] .rr-use`)].map((u) => ({ ref: u.querySelector('[data-ref]').value, qty: num(u.querySelector('[data-qty]').value) }))), gang: [...f.querySelectorAll('[data-gang]:checked')].map((x) => x.value) });
    const currentPlan = () => {
      const total = r2(f.elements.total.value);
      if (rc.items.length) return plan({ ...rc, total }, orders, currentPicks(), { placements, gap });
      const one = f.elements.oneRef?.value || ''; const items = [{ name: (f.elements.vendor.value || 'Receipt').slice(0, 200), type: f.elements.category.value === 'equipment' ? 'other' : f.elements.category.value, qty: 1, unit: total, value: total, uses: one ? [{ ref: one, qty: 1 }] : [] }];
      return { items, ...breakdown(total, items) };
    };
    const paint = () => {
      const p = currentPlan(); let k = 0;
      rc.items.forEach((it, i) => {
        const box = f.querySelector(`.rr-item[data-i="${i}"]`); if (!box) return;
        if (it.gang) { f.querySelectorAll('.rr-share').forEach((s) => { const c = p.items.filter((x) => x.type === 'transfers' && x.uses[0]?.ref === s.dataset.ref && x.name.startsWith(it.name)).reduce((n, x) => n + x.uses[0].cost, 0); s.textContent = c ? usd(c) : ''; }); return; }
        const pi = p.items.find((x, j) => j >= k && x.name.startsWith(it.name)); if (pi) k = p.items.indexOf(pi) + 1;
        [...box.querySelectorAll('.rr-use')].forEach((u) => { const ref = u.querySelector('[data-ref]').value, use = pi?.uses.find((x) => x.ref === ref); u.querySelector('.wf-use-cost').textContent = use ? usd(use.cost) : ref ? '' : 'stock'; });
      });
      const per = Object.entries(p.perOrder).map(([ref, c]) => `<span>${esc((choices.find((x) => x.ref === ref)?.label || ref).slice(0, 60))}</span><strong>${usd(c)}</strong>`).join('');
      f.querySelector('.wf-bd-sum').innerHTML = p.total > 0 ? `<div class="wf-bd-grid"><span>Receipt total</span><strong>${usd(p.total)}</strong>${per}<span>📦 Extra stock</span><strong>${usd(p.stock)}</strong></div>${p.over ? '<p class="wf-bad">More pieces are given to orders than the receipt has, or the items cost more than the total.</p>' : ''}` : '';
    };
    f.addEventListener('input', paint); f.addEventListener('change', paint);
    f.addEventListener('click', (e) => {
      if (e.target.closest('[data-rr-cancel]')) { d.close(); return; }
      const add = e.target.closest('[data-rr-add]'); if (add) { add.previousElementSibling.insertAdjacentHTML('beforeend', useRow({ ref: '', qty: '' })); paint(); }
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.textContent = '';
      const btn = f.querySelector('[type=submit]'); if (btn.disabled) return; btn.disabled = true;
      try { const msg = await save(); if (msg) { err.textContent = msg; return; } d.close(); } catch (x) { err.textContent = x.message || String(x); } finally { btn.disabled = false; }
    });
    paint();
    async function save() {
      const p = currentPlan(), date = f.elements.date.value;
      if (!(p.total > 0) || p.total > 100000) return 'Type the total paid.';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Pick the date.';
      if (p.over) return 'Check the numbers: more is given to orders than the receipt has.';
      if (dupe && !confirm('This receipt was already added. Save it again anyway?')) return 'Not saved.';
      let path = null;
      if (file) {
        const ext = (/\.([a-z0-9]{2,5})$/i.exec(file.name || '')?.[1] || (file.type.split('/')[1] || 'bin')).toLowerCase().slice(0, 5);
        path = date.slice(0, 7) + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)) + '.' + ext;
        const { error: up } = await db.storage.from('expense-receipts').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (up) path = null; // the expense still saves; the file just isn't kept
      }
      const refs = Object.keys(p.perOrder), lbl = (r) => choices.find((c) => c.ref === r)?.label.split(' · ').slice(0, 2).join(' ') || 'order';
      const note = ((rc.ref ? 'Order ' + rc.ref + '. ' : '') + (refs.length ? 'For ' + refs.map(lbl).join(', ') : 'Extra stock')).slice(0, 500);
      const row = { spent_on: date, amount: p.total, category: f.elements.category.value, vendor: f.elements.vendor.value.trim().slice(0, 120) || null, note };
      let ins = await db.from('cc_expenses').insert({ ...row, receipt_ref: rc.ref || null, receipt_path: path, source: 'upload' }).select('id');
      if (ins.error && /receipt_ref|receipt_path|source|column/i.test(ins.error.message)) ins = await db.from('cc_expenses').insert(row).select('id');
      if (ins.error) throw Error(ins.error.message);
      const expId = ins.data?.[0]?.id; if (!expId) throw Error('The expense was not confirmed. Refresh and check.');
      try {
        const rowsIn = p.items.map((x, i) => ({ expense_id: expId, name: x.name.slice(0, 200), item_type: ['blanks', 'transfers', 'supplies', 'shipping'].includes(x.type) ? x.type : 'other', quantity: Math.max(1, Math.round(x.qty)), unit_cost: Math.round((x.value != null ? x.value / Math.max(1, x.qty) : x.unit) * 10000) / 10000, sort: i }));
        const { data: made, error: e1 } = await db.from('cc_expense_items').insert(rowsIn).select('id');
        if (e1) throw Error(e1.message); if (!Array.isArray(made) || made.length !== rowsIn.length) throw Error('The items were not confirmed.');
        const ln = []; p.items.forEach((x, i) => x.uses.forEach((u) => { const [kind, ...rest] = u.ref.split(':'); ln.push({ expense_id: expId, item_id: made[i].id, order_kind: kind, order_ref: rest.join(':'), order_label: (choices.find((c) => c.ref === u.ref)?.label || 'Order').slice(0, 200), item_type: rowsIn[i].item_type, quantity: Math.round(u.qty), cost: u.cost }); }));
        if (ln.length) { const { error: e2 } = await db.from('cc_expense_links').insert(ln); if (e2) throw Error(e2.message); }
      } catch (x) { await db.from('cc_expenses').delete().eq('id', expId); if (path) await db.storage.from('expense-receipts').remove([path]); throw Error('Not saved: ' + (x.message || x)); }
      window.PersenCC?.toast?.('Receipt saved: ' + usd(p.toOrders) + ' to ' + refs.length + ' order' + (refs.length === 1 ? '' : 's') + (p.stock > 0 ? ', ' + usd(p.stock) + ' extra stock' : '') + '.');
      try { await window.PersenWorkflow?.reload?.(); } catch (_) { /* refresh catches up */ }
      try { await window.PersenCC?.refresh?.(); } catch (_) { /* fine */ }
      try { opts.after?.(); } catch (_) { /* fine */ }
      return '';
    }
  }

  // Money page buttons: 📎 open the saved receipt; ✓ confirm one Claude added.
  if (typeof document !== 'undefined') {
    document.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rr]'); if (!b) return;
      const db = window.PA?.db; if (!db) return;
      if (b.dataset.rr === 'add') { e.preventDefault(); open(); return; }
      if (b.dataset.rr === 'view') {
        const path = b.dataset.path || ''; if (!/^[0-9]{4}-[0-9]{2}\/[A-Za-z0-9-]+\.[a-z0-9]{2,5}$/.test(path)) return;
        const w = window.open('', '_blank');
        const { data, error } = await db.storage.from('expense-receipts').createSignedUrl(path, 120);
        if (error || !data?.signedUrl) { if (w) w.close(); window.PersenCC?.toast?.('Could not open the receipt.'); return; }
        if (w) w.location.href = data.signedUrl; else window.location.assign(data.signedUrl);
      }
      if (b.dataset.rr === 'ok') {
        b.disabled = true;
        const { error } = await db.from('cc_expenses').update({ needs_review: false }).eq('id', b.dataset.id);
        if (error) { b.disabled = false; window.PersenCC?.toast?.('Not saved: ' + error.message); return; }
        window.PersenCC?.toast?.('Thanks, marked as checked.'); try { await window.PersenCC?.refresh?.(); } catch (_) { /* fine */ }
      }
    });
  }

  return Object.freeze({ parseReceipt, normSize, colorOf, kindOf, needs, matchBlanks, printArea, shareCents, gangGuess, plan, breakdown, suggest, open });
});
