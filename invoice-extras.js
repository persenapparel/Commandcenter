'use strict';
/* Invoice extras (Dec 17, 2026):
   - Deposit / payment on command: record money received on an invoice at any time, even before the
     customer signs online. Uses the database function cc_record_deposit (owner only), which still
     refuses more than the balance. The usual "Record payment" form after signing is unchanged.
   - Send to production: put an invoice on the Production line now, without waiting for the
     customer's online signature. Sets production_stage to 'approved'. "Take out" undoes it while
     the customer still hasn't signed and work hasn't moved on.
   - Pickup signature: the customer signs on this screen when they collect the order. Saved with
     cc_record_pickup (owner only) as a picture, with their name and time, and the order moves to Done.
   - Settle a past order (Dec 20): for an old invoice the customer never signed, record what they paid,
     forgive the rest with a reason, and close it. Owner PIN. Uses cc_settle_past_order, which keeps the
     invoice as approved, logs who did it and why, and keeps it locked afterwards.
   - Tips (Dec 21): the deposit / payment dialog takes an optional tip. When the customer hands over
     more than they owe, "Count the extra as a tip" moves the difference into the tip. The payment is
     saved as usual and the tip goes in cc_invoice_tips (cc_record_payment_tip), so the invoice total,
     balance, receipt balance and sales never include it.
   - Stock on hand (Dec 22): estimates and invoices show what Stock already has for their lines
     (stock-match.js). It only reads Stock. Nothing is held or taken out.
   All text is escaped before it reaches the page. */
window.PersenExtras = (() => {
  const CC = () => window.PersenCC;
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[k]));
  const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  const r2 = (n) => Math.round(num(n) * 100) / 100;
  const usd = (n) => '$' + r2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const when = (d) => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const METHODS = ['Cash', 'Check', 'Bank transfer', 'Card (external)', 'Other'];
  const STAGE_NAME = { approved: 'Approved', printing: 'Printing', ready: 'Ready', picked_up: 'Picked up', shipped: 'Shipped' };
  const NEEDS_DB = 'This needs the new database update switched on first.';

  const data = () => CC()?.data?.() || {};
  const doc = (id) => (data().invoices || []).find((x) => x.id === id) || null;
  const kindOf = (inv) => ((inv.document_type || 'Invoice') === 'Estimate' ? 'Estimate' : 'Invoice');
  const agreementFor = (inv) => (data().agreements || []).find((a) => a.invoice_id === inv.id && a.status !== 'Voided') || null;
  const signed = (inv) => agreementFor(inv)?.status === 'Fully Signed';
  const paid = (inv) => r2((data().payments || []).filter((p) => p.invoice_id === inv.id).reduce((n, p) => n + num(p.amount), 0));
  const forgiven = (inv) => r2(inv.written_off);
  const settled = (inv) => forgiven(inv) > 0;
  const balance = (inv) => r2(Math.max(0, num(inv.total) - forgiven(inv) - paid(inv)));
  const deposit = (inv) => window.PersenTools?.deposit?.(inv, paid(inv)) || null;
  const tipsFor = (inv) => (Array.isArray(data().tips) ? data().tips : []).filter((t) => t.invoice_id === inv.id);
  const tipped = (inv) => r2(tipsFor(inv).reduce((n, t) => n + num(t.amount), 0));
  const cents2 = (raw) => Math.abs(Number(raw) - r2(raw)) < 1e-9;
  const items = (inv) => (Array.isArray(inv.line_items) ? inv.line_items : []).map((l) => [l.name || l.description || l.item, l.size, num(l.quantity || l.qty) ? '×' + num(l.quantity || l.qty) : ''].filter(Boolean).join(' ')).filter(Boolean).join(', ');
  const pickups = () => (Array.isArray(data().pickups) ? data().pickups : []);
  const pickupFor = (inv) => pickups().filter((p) => p.invoice_id === inv.id).sort((a, b) => String(b.signed_at).localeCompare(String(a.signed_at)))[0] || null;
  const inProduction = (inv) => !!inv.production_stage;
  const finished = (inv) => inv.production_stage === 'picked_up' || inv.production_stage === 'shipped';

  // ---------- buttons other screens show ----------
  // Extra buttons for the main row of an estimate / invoice.
  function buttons(inv) {
    if (!inv || inv.status === 'Void') return '';
    const id = esc(inv.id), out = [];
    if (inProduction(inv)) out.push(`<span class="px-chip">🏭 ${esc(STAGE_NAME[inv.production_stage] || 'In production')}</span>`);
    else if (!signed(inv)) out.push(`<button type="button" class="btn ghost sm" data-px="push" data-id="${id}">🏭 Send to production</button>`);
    if (kindOf(inv) === 'Invoice' && balance(inv) > 0) out.push(`<button type="button" class="btn ghost sm" data-px="deposit" data-id="${id}">💵 Record deposit</button>`);
    if (canSettle(inv)) out.push(`<button type="button" class="btn ghost sm" data-px="settle" data-id="${id}">🧾 Settle past order</button>`);
    if (tipped(inv) > 0) out.push(`<span class="px-chip" title="Kept apart from the invoice total and sales">💝 ${esc(usd(tipped(inv)))} tip</span>`);
    if (settled(inv)) out.push(`<span class="px-chip" title="${esc(inv.settlement?.reason || '')}">🧾 Settled · ${esc(usd(forgiven(inv)))} forgiven</span>`);
    if (inProduction(inv) && !finished(inv)) out.push(`<button type="button" class="btn ghost sm" data-px="pickup" data-id="${id}">✍️ Pickup signature</button>`);
    if (pickupFor(inv)) out.push(`<button type="button" class="btn ghost sm" data-px="view-pickup" data-id="${id}">✍️ See pickup signature</button>`);
    const st = stockChip(inv); if (st) out.push(st);
    return out.join('');
  }
  // Note shown on a Production line card.
  function cardNote(inv) {
    const p = pickupFor(inv), bits = [];
    if (!signed(inv)) bits.push('<span class="px-tag">Not signed online</span>');
    if (p) bits.push(`<span class="px-tag ok">✍️ Signed by ${esc(p.signer_name)}</span>`);
    return bits.length ? `<div class="px-tags">${bits.join('')}</div>` : '';
  }

  // ---------- dialog ----------
  function dialog() { let d = document.getElementById('px-dialog'); if (!d) { d = document.createElement('dialog'); d.id = 'px-dialog'; d.className = 'pd-dialog px-dialog'; d.setAttribute('aria-labelledby', 'px-title'); document.body.append(d); } return d; }
  function show(html) { const d = dialog(); d.innerHTML = `<form method="dialog" class="pd-close-row"><button class="btn ghost sm" aria-label="Close">✕</button></form><div class="pd-body">${html}</div>`; if (!d.open) d.showModal(); d.querySelector('[autofocus]')?.focus(); }
  function close() { const d = document.getElementById('px-dialog'); if (d?.open) d.close(); }
  async function rpc(name, args) {
    const { data: out, error } = await window.PA.db.rpc(name, args);
    if (error) { const m = String(error.message || error); if (/Could not find the function|does not exist|PGRST202/i.test(m)) throw Error(NEEDS_DB); throw Error(m.replace(/^.*?ERROR:\s*/, '')); }
    if (out && out.ok === false) throw Error(out.error || 'It did not save.');
    return out;
  }
  const head = (inv) => `<p>${esc(inv.customer_name || 'No name')} · ${esc(kindOf(inv))} ${esc(inv.invoice_number)} · Total <strong>${usd(inv.total)}</strong></p>${items(inv) ? `<p class="owner-mini">${esc(items(inv))}</p>` : ''}`;

  // ---------- deposit ----------
  function depositView(inv) {
    const dep = deposit(inv), bal = balance(inv), suggest = dep && !dep.met ? Math.min(dep.due, bal) : bal;
    const terms = dep ? (dep.met ? `The ${dep.pct}% deposit (${usd(dep.amount)}) is already paid.` : `This invoice asks for a ${dep.pct}% deposit: ${usd(dep.due)} still due before production.`) : 'This invoice has no deposit set, so the amount starts at the full balance.';
    return `<h2 id="px-title">Record a deposit or payment</h2>${head(inv)}
    <p>Paid so far <strong>${usd(paid(inv))}</strong> · Still owed <strong>${usd(bal)}</strong></p>
    <p class="owner-mini">${esc(terms)}</p>
    ${signed(inv) ? '' : '<div class="owner-flag">The customer hasn\'t signed online yet. You can still record money they gave you. It shows on their receipt and in Money right away.</div>'}
    <form id="px-deposit" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">
      <div class="pd-grid">
        <label><span>Toward the invoice $</span><input name="amount" type="number" min="0.01" step="0.01" value="${suggest > 0 ? suggest.toFixed(2) : ''}" required autofocus></label>
        <label><span>Tip $ (optional)</span><input name="tip" type="number" min="0" step="0.01" placeholder="0.00" inputmode="decimal"></label>
        <label><span>How they paid</span><select name="method">${METHODS.map((m) => `<option${m === 'Cash' ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        <label><span>Day you got it</span><input name="received_on" type="date" value="${today()}" max="${today()}" required></label>
      </div>
      <label><span>Note (check #, Venmo name…)</span><input name="notes" maxlength="500" value="Deposit"></label>
      <p class="pd-total" id="px-deposit-sum" role="status">${depositSummary(inv, suggest > 0 ? suggest.toFixed(2) : '', '').html}</p>
      <div class="pd-actions"><button type="submit" class="btn primary">💵 Save deposit</button></div>
    </form>`;
  }
  // What the owner is about to record, as safe HTML (only numbers and fixed words), plus the extra over
  // the balance, if any, so the dialog can offer to count it as a tip.
  function depositSummary(inv, amountText, tipText) {
    const bal = balance(inv), a = String(amountText ?? '').trim(), t = String(tipText ?? '').trim();
    const amount = a === '' ? 0 : r2(a), tip = t === '' ? 0 : r2(t);
    if (!(amount > 0)) return { html: '', extra: 0 };
    const extra = r2(amount - bal);
    if (extra > 0) return { extra, html: `That's ${usd(extra)} more than the ${usd(bal)} still owed. <button type="button" class="linklike" data-px="tip-extra" data-id="${esc(inv.id)}">Count the extra ${usd(extra)} as a tip</button>` };
    if (tip > 0) return { extra: 0, html: `They gave you ${usd(amount + tip)}: ${usd(amount)} toward the invoice and a ${usd(tip)} tip. The tip isn't added to the invoice total or your sales.${amount < bal ? ' Still owed after this: ' + usd(bal - amount) + '.' : ''}` };
    return { extra: 0, html: amount < bal ? 'Still owed after this: ' + usd(bal - amount) + '.' : 'This pays it in full.' };
  }
  function checkDeposit(inv, v) {
    const a = String(v.amount ?? '').trim(), t = String(v.tip ?? '').trim(), bal = balance(inv);
    const amount = r2(a), tip = t === '' ? 0 : r2(t);
    if (a === '' || !(amount > 0)) return 'Enter an amount above $0.';
    if (!cents2(a)) return 'Use dollars and cents only.';
    if (amount > bal + 0.004) return 'That is ' + usd(amount - bal) + ' more than the ' + usd(bal) + ' still owed. Count the extra as a tip, or lower the amount.';
    if (t !== '' && !(Number(t) >= 0)) return 'Enter the tip as a dollar amount, or leave it empty.';
    if (t !== '' && !cents2(t)) return 'Use dollars and cents only for the tip.';
    if (tip > amount) return 'The tip is more than the payment itself. Check the two amounts.';
    if (tip > 10000) return 'That tip is too large. Check the amount.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.received_on || '')) return 'Pick the day you got the money.';
    return '';
  }
  async function saveDeposit(f, inv) {
    const v = { amount: f.elements.amount.value, tip: f.elements.tip?.value ?? '', received_on: f.elements.received_on.value };
    const bad = checkDeposit(inv, v); if (bad) throw Error(bad);
    const amount = r2(v.amount), tip = String(v.tip).trim() === '' ? 0 : r2(v.tip);
    const args = { p_id: inv.id, p_amount: amount, p_method: f.elements.method.value, p_received_on: v.received_on, p_notes: f.elements.notes.value.slice(0, 500) };
    const out = tip > 0 ? await rpc('cc_record_payment_tip', { ...args, p_tip: tip }) : await rpc('cc_record_deposit', args);
    close(); CC().toast(usd(amount) + ' recorded on ' + inv.invoice_number + (tip > 0 ? ', plus a ' + usd(tip) + ' tip' : '') + '. Still owed ' + usd(out?.balance ?? Math.max(0, balance(inv) - amount)) + '.');
    await CC().refresh();
  }
  // "Count the extra as a tip": the invoice gets exactly what is owed, the rest goes to the tip.
  function extraToTip(inv) {
    const f = document.getElementById('px-deposit'); if (!f) return;
    const bal = balance(inv), amount = r2(f.elements.amount.value), extra = r2(amount - bal);
    if (!(extra > 0)) return;
    const tip = r2((String(f.elements.tip.value).trim() === '' ? 0 : r2(f.elements.tip.value)) + extra);
    f.elements.amount.value = bal.toFixed(2); f.elements.tip.value = tip.toFixed(2);
    paintDeposit(f, inv);
  }
  function paintDeposit(f, inv) { const o = document.getElementById('px-deposit-sum'); if (o) o.innerHTML = depositSummary(inv, f.elements.amount.value, f.elements.tip?.value).html; }

  // ---------- settle a past order ----------
  // Only an old invoice the customer never signed, that still has something owed.
  const canSettle = (inv) => kindOf(inv) === 'Invoice' && inv.status !== 'Void' && inv.status !== 'Paid' && !signed(inv) && !settled(inv) && balance(inv) > 0;
  function settleView(inv) {
    const bal = balance(inv), before = paid(inv);
    return `<h2 id="px-title">Settle a past order</h2>${head(inv)}
    <p>For an old order that was settled in person: record what they paid, forgive the rest, and close the invoice.</p>
    <p>Paid so far <strong>${usd(before)}</strong> · Still owed <strong>${usd(bal)}</strong></p>
    <div class="owner-flag">The invoice stays exactly as approved. The forgiven amount and your reason are kept with it, the customer is no longer asked to sign, and it can't be edited after this.</div>
    <form id="px-settle" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">
      <div class="pd-grid">
        <label><span>They paid $ (not counting the ${esc(usd(before))} already recorded)</span><input name="amount" type="number" min="0" max="${(bal - 0.01).toFixed(2)}" step="0.01" required autofocus></label>
        <label><span>How they paid</span><select name="method">${METHODS.map((m) => `<option${m === 'Cash' ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        <label><span>Day they paid</span><input name="received_on" type="date" max="${today()}" required></label>
      </div>
      <label><span>Why the rest is forgiven</span><input name="reason" minlength="10" maxlength="500" placeholder="e.g. Paid $180 at pickup, rest forgiven as a family discount" required></label>
      <p class="pd-total" id="px-settle-sum" role="status"></p>
      <label class="pd-pin"><span>Your approval PIN</span><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" required></label>
      <div class="pd-actions"><button type="submit" class="btn primary">🧾 Settle and close</button></div>
    </form>`;
  }
  // What the owner is about to record, in words. Returns '' while the amount can't be settled.
  function settleSummary(inv, amountText) {
    const raw = String(amountText ?? '').trim(); if (raw === '') return '';
    const amount = r2(raw), bal = balance(inv), rest = r2(bal - amount);
    if (!(amount >= 0) || rest <= 0) return '';
    return usd(paid(inv) + amount) + ' paid, ' + usd(rest) + ' forgiven. This closes the invoice.';
  }
  function checkSettle(inv, v) {
    const raw = String(v.amount ?? '').trim(), amount = r2(raw), bal = balance(inv);
    if (raw === '' || !(Number(raw) >= 0)) return 'Enter what they paid (0 if they paid nothing more).';
    if (Math.abs(Number(raw) - amount) > 1e-9) return 'Use dollars and cents only.';
    if (amount >= bal) return amount === bal ? 'That pays it in full, so nothing is forgiven. Use Record deposit instead.' : 'That is more than the ' + usd(bal) + ' still owed.';
    if (paid(inv) + amount <= 0) return 'Enter what they paid. If they paid nothing, void the invoice instead.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.received_on || '') || v.received_on > today()) return 'Pick the day they paid. It can\'t be in the future.';
    if (String(v.reason || '').trim().length < 10) return 'Say why the rest is forgiven (at least 10 characters).';
    if (!/^[0-9]{4,8}$/.test(String(v.pin || '').trim())) return 'Enter your PIN (numbers only).';
    return '';
  }
  async function saveSettle(f, inv) {
    const v = { amount: f.elements.amount.value, received_on: f.elements.received_on.value, reason: f.elements.reason.value, pin: f.elements.pin.value };
    const bad = checkSettle(inv, v); if (bad) throw Error(bad);
    const amount = r2(v.amount);
    let out;
    try { out = await rpc('cc_settle_past_order', { p_id: inv.id, p_paid: amount, p_method: f.elements.method.value, p_received_on: v.received_on, p_reason: v.reason.trim().slice(0, 500), p_pin: v.pin.trim() }); }
    finally { f.elements.pin.value = ''; }
    close(); CC().toast(inv.invoice_number + ' settled: ' + usd(out?.paid_total ?? paid(inv) + amount) + ' paid, ' + usd(out?.written_off ?? balance(inv) - amount) + ' forgiven.');
    await CC().refresh();
  }

  // ---------- send to production ----------
  function pushView(inv) {
    const dep = deposit(inv);
    return `<h2 id="px-title">Send ${esc(kindOf(inv).toLowerCase())} ${esc(inv.invoice_number)} to production?</h2>${head(inv)}
    <p>It goes on the Production line under Approved now, so you can start printing.${signed(inv) ? '' : ' The customer hasn\'t signed online yet. They can still sign later, and nothing is sent to them.'}</p>
    ${dep && !dep.met ? `<div class="owner-flag">The ${dep.pct}% deposit isn't recorded yet: ${usd(dep.due)} still due. <button type="button" class="linklike" data-px="deposit" data-id="${esc(inv.id)}">Record it first</button></div>` : ''}
    <div class="pd-actions"><button type="button" class="btn primary" data-px="push-go" data-id="${esc(inv.id)}" autofocus>🏭 Send to production</button></div>`;
  }
  async function setStage(inv, stage, only) {
    let q = window.PA.db.from('business_invoices').update({ production_stage: stage, updated_at: new Date().toISOString() }).eq('id', inv.id);
    q = only === null ? q.is('production_stage', null) : q.eq('production_stage', only);
    const { data: rows, error } = await q.select('id');
    if (error) throw Error(String(error.message || error));
    if (!rows || rows.length !== 1) throw Error('The change was not confirmed. Refresh and check it.');
    if (stage === 'picked_up' || stage === 'ready') void window.PersenCustomerMessages?.after({ kind: 'invoice', id: inv.id, stage, email: inv.customer_email || '', name: inv.customer_name || '', label: inv.invoice_number || '' });
  }
  async function push(inv) {
    if (inProduction(inv)) { close(); CC().toast(inv.invoice_number + ' is already in production.'); return; }
    await setStage(inv, 'approved', null);
    close(); CC().toast(kindOf(inv) + ' ' + inv.invoice_number + ' is on the Production line.');
    await CC().refresh();
  }
  async function unpush(inv) {
    if (signed(inv)) throw Error('The customer signed this, so it stays on the Production line.');
    if (inv.production_stage !== 'approved') throw Error('Move it back to Approved first.');
    if (!confirm('Take ' + inv.invoice_number + ' off the Production line? It goes back to waiting for the customer to sign.')) return;
    await setStage(inv, null, 'approved');
    CC().toast(inv.invoice_number + ' taken off the Production line.');
    await CC().refresh();
  }

  // ---------- pickup signature ----------
  function pickupView(inv) {
    const bal = kindOf(inv) === 'Invoice' ? balance(inv) : 0;
    return `<h2 id="px-title">Pickup signature</h2>${head(inv)}
    ${bal > 0 ? `<div class="owner-flag">${esc(inv.customer_name || 'The customer')} still owes <strong>${usd(bal)}</strong>. <button type="button" class="linklike" data-px="deposit" data-id="${esc(inv.id)}">Record a payment first</button></div>` : ''}
    <form id="px-pickup" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">
      <label><span>Name of the person picking up</span><input name="signer_name" maxlength="150" value="${esc(inv.customer_name || '')}" required></label>
      <div class="px-pad-wrap">
        <p class="px-pad-text">I picked up my order from Persen Apparel.</p>
        <canvas class="px-pad" width="900" height="300" aria-label="Sign here with your finger or mouse" role="img"></canvas>
        <div class="px-pad-line" aria-hidden="true">✕ Sign above</div>
      </div>
      <div class="pd-actions"><button type="button" class="btn ghost sm" data-px="clear-pad">Clear signature</button></div>
      <label><span>Note (optional)</span><input name="note" maxlength="500" placeholder="e.g. picked up by their mom"></label>
      <div class="pd-actions"><button type="submit" class="btn primary">✍️ Save signature & mark picked up</button></div>
    </form>`;
  }
  // Drawing pad. Strokes are kept as points so the picture is redrawn crisp at a fixed size.
  let pad = null;
  function startPad() {
    const c = document.querySelector('#px-dialog .px-pad'); if (!c) { pad = null; return; }
    const ctx = c.getContext('2d'), strokes = []; let cur = null;
    const paint = () => {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.strokeStyle = '#0b1b33'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const s of strokes) { ctx.beginPath(); s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]); ctx.stroke(); }
    };
    const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); c.setPointerCapture?.(e.pointerId); cur = [at(e)]; strokes.push(cur); paint(); });
    c.addEventListener('pointermove', (e) => { if (!cur) return; e.preventDefault(); cur.push(at(e)); paint(); });
    const end = () => { cur = null; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end); c.addEventListener('pointerleave', end);
    paint();
    pad = {
      clear() { strokes.length = 0; paint(); },
      points: () => strokes.reduce((n, s) => n + s.length, 0),
      png: () => c.toDataURL('image/png'),
    };
  }
  async function savePickup(f, inv) {
    const name = f.elements.signer_name.value.trim();
    if (!name) throw Error('Type the name of the person picking up.');
    if (!pad || pad.points() < 8) throw Error('Ask them to sign in the box first.');
    await rpc('cc_record_pickup', { p_id: inv.id, p_signer_name: name.slice(0, 150), p_signature: pad.png(), p_note: f.elements.note.value.slice(0, 500) });
    close(); CC().toast('Signed by ' + name + '. ' + inv.invoice_number + ' is marked picked up.');
    await CC().refresh();
  }
  async function viewPickup(inv) {
    const p = pickupFor(inv); if (!p) throw Error('No pickup signature saved for this one yet.');
    show(`<h2 id="px-title">Pickup signature</h2>${head(inv)}<p>Loading…</p>`);
    const { data: row, error } = await window.PA.db.from('cc_pickup_signatures').select('signature').eq('id', p.id).maybeSingle();
    if (error) throw Error(String(error.message || error));
    const img = row && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(row.signature || '') ? row.signature : '';
    show(`<h2 id="px-title">Pickup signature</h2>${head(inv)}
      <figure class="px-sig">${img ? `<img src="${img}" alt="Signature of ${esc(p.signer_name)}">` : '<p class="owner-mini">The picture did not load.</p>'}
      <figcaption><strong>${esc(p.signer_name)}</strong> · ${esc(when(p.signed_at))}${p.note ? ' · ' + esc(p.note) : ''}</figcaption></figure>`);
  }

  // ---------- stock on hand for an order ----------
  // Stock rows with their type (blanks / sales) from the Stock products list.
  function stockRows() {
    const types = new Map((data().stockCatalog || []).map((c) => [String(c.name || '').trim().toLowerCase(), c.inventory_type]));
    return (data().stock || []).map((r) => ({ ...r, inventory_type: types.get(String(r.product_name || '').trim().toLowerCase()) || 'blanks' }));
  }
  function stockFor(inv) {
    const SM = window.PersenStockMatch; if (!SM || !inv) return null;
    return SM.matchOrder(inv.line_items, stockRows());
  }
  function stockChip(inv) {
    if (inv.status === 'Void' || finished(inv) || settled(inv)) return '';
    const m = stockFor(inv); if (!m || !m.lines.some((l) => l.matches.length)) return '';
    const exact = m.lines.filter((l) => l.level === 'exact'), need = m.need;
    const have = exact.reduce((n, l) => n + Math.min(l.need, l.have), 0);
    const label = exact.length ? `📦 In stock: ${have} of ${need}` : '📦 Similar blanks in stock';
    return `<button type="button" class="btn ghost sm" data-px="stock" data-id="${esc(inv.id)}" title="What Stock already has for this order">${esc(label)}</button>`;
  }
  function stockView(inv) {
    const m = stockFor(inv) || { lines: [] };
    const rows = m.lines.map((l) => {
      const what = esc(l.name) + (l.size ? ' · ' + esc(l.size) : '') + ' · needs ' + l.need;
      if (!l.matches.length) return `<li><strong>${what}</strong><br><span class="owner-mini">Nothing in Stock fits this line.</span></li>`;
      const word = l.level === 'exact' ? (l.have >= l.need ? '✅ Enough in Stock' : `🟡 Stock has ${l.have} of ${l.need}`) : '🔎 Maybe: same kind of blank in this color';
      const list = l.matches.filter((x) => x.level === l.level).slice(0, 8).map((x) => `${esc(x.product)} · ${esc(x.color || 'no color')} · ${esc(x.size)}: <strong>${x.have}</strong>`).join('<br>');
      return `<li><strong>${what}</strong><br>${word}<br><span class="owner-mini">${list}</span></li>`;
    }).join('');
    const skipped = (inv.line_items || []).length - m.lines.length;
    return `<h2 id="px-title">What's already in Stock</h2>${head(inv)}
      <ul class="px-stock">${rows || '<li>No garment lines to check.</li>'}</ul>
      <p class="owner-mini">Matched by style number or product name, color and size. "Maybe" means the same kind of blank (like a hoodie) in that color, with nothing tying it to the style. This only reads Stock: nothing is held or taken out.${skipped > 0 ? ' Fee and shipping lines are skipped.' : ''}</p>
      <div class="pd-actions"><button type="button" class="btn ghost sm" data-px="open-stock" data-id="${esc(inv.id)}">Open Stock</button></div>`;
  }

  // ---------- wiring ----------
  async function onClick(b) {
    const a = b.dataset.px;
    if (a === 'clear-pad') { pad?.clear(); return; }
    const inv = doc(b.dataset.id); if (!inv) throw Error('Not found. Refresh and try again.');
    if (a === 'deposit') { if (kindOf(inv) !== 'Invoice') throw Error('Make it an invoice first. Estimates cannot take payments.'); show(depositView(inv)); return; }
    if (a === 'tip-extra') { extraToTip(inv); return; }
    if (a === 'push') { show(pushView(inv)); return; }
    if (a === 'settle') { if (!canSettle(inv)) throw Error('Only an unsigned invoice that still has something owed can be settled this way.'); show(settleView(inv)); return; }
    if (a === 'push-go') return push(inv);
    if (a === 'unpush') return unpush(inv);
    if (a === 'pickup') { show(pickupView(inv)); startPad(); return; }
    if (a === 'view-pickup') return viewPickup(inv);
    if (a === 'stock') { show(stockView(inv)); return; }
    if (a === 'open-stock') { close(); CC().go('stock'); return; }
  }
  let busy = false;
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-px]'); if (!b) return; e.preventDefault();
    if (busy && b.dataset.px !== 'clear-pad') return; busy = true; b.disabled = true;
    try { await onClick(b); } catch (err) { const m = String(err?.message || err).slice(0, 220); CC()?.toast(m); const f = document.querySelector('#px-dialog[open] form.pd-form'); if (f) shownError(f, m); }
    finally { busy = false; if (document.body.contains(b)) b.disabled = false; }
  });
  function shownError(f, m) { const box = f.querySelector('.pd-err') || f.insertAdjacentElement('afterbegin', Object.assign(document.createElement('p'), { className: 'pd-err', role: 'alert' })); box.textContent = m; }
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('#px-deposit,#px-pickup,#px-settle'); if (!f) return; e.preventDefault(); if (busy) return; busy = true;
    const s = f.querySelector('[type=submit]'); if (s) s.disabled = true;
    try { const inv = doc(f.dataset.id); if (!inv) throw Error('Not found. Refresh and try again.'); await (f.id === 'px-deposit' ? saveDeposit(f, inv) : f.id === 'px-settle' ? saveSettle(f, inv) : savePickup(f, inv)); }
    catch (err) { const m = String(err?.message || err).slice(0, 220); CC()?.toast(m); shownError(f, m); }
    finally { busy = false; if (s && document.body.contains(s)) s.disabled = false; }
  });

  document.addEventListener('input', (e) => {
    const d = e.target.closest?.('#px-deposit'); if (d) { const inv = doc(d.dataset.id); if (inv) paintDeposit(d, inv); return; }
    const f = e.target.closest?.('#px-settle'); if (!f) return;
    const inv = doc(f.dataset.id), o = document.getElementById('px-settle-sum'); if (inv && o) o.textContent = settleSummary(inv, f.elements.amount.value);
  });

  return Object.freeze({ buttons, cardNote, pickupFor, signed, _test: { balance, deposit, canSettle, settleSummary, checkSettle, tipped, depositSummary, checkDeposit, stockFor, stockChip } });
})();
