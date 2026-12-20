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
    if (settled(inv)) out.push(`<span class="px-chip" title="${esc(inv.settlement?.reason || '')}">🧾 Settled · ${esc(usd(forgiven(inv)))} forgiven</span>`);
    if (inProduction(inv) && !finished(inv)) out.push(`<button type="button" class="btn ghost sm" data-px="pickup" data-id="${id}">✍️ Pickup signature</button>`);
    if (pickupFor(inv)) out.push(`<button type="button" class="btn ghost sm" data-px="view-pickup" data-id="${id}">✍️ See pickup signature</button>`);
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
        <label><span>Amount $</span><input name="amount" type="number" min="0.01" max="${bal.toFixed(2)}" step="0.01" value="${suggest > 0 ? suggest.toFixed(2) : ''}" required autofocus></label>
        <label><span>How they paid</span><select name="method">${METHODS.map((m) => `<option${m === 'Cash' ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        <label><span>Day you got it</span><input name="received_on" type="date" value="${today()}" max="${today()}" required></label>
      </div>
      <label><span>Note (check #, Venmo name…)</span><input name="notes" maxlength="500" value="Deposit"></label>
      <div class="pd-actions"><button type="submit" class="btn primary">💵 Save deposit</button></div>
    </form>`;
  }
  async function saveDeposit(f, inv) {
    const amount = r2(f.elements.amount.value);
    if (!(amount > 0)) throw Error('Enter an amount above $0.');
    if (amount > balance(inv) + 0.004) throw Error('That is more than the ' + usd(balance(inv)) + ' still owed.');
    const day = f.elements.received_on.value; if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw Error('Pick the day you got the money.');
    const out = await rpc('cc_record_deposit', { p_id: inv.id, p_amount: amount, p_method: f.elements.method.value, p_received_on: day, p_notes: f.elements.notes.value.slice(0, 500) });
    close(); CC().toast(usd(amount) + ' recorded on ' + inv.invoice_number + '. Still owed ' + usd(out?.balance ?? Math.max(0, balance(inv) - amount)) + '.');
    await CC().refresh();
  }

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

  // ---------- wiring ----------
  async function onClick(b) {
    const a = b.dataset.px;
    if (a === 'clear-pad') { pad?.clear(); return; }
    const inv = doc(b.dataset.id); if (!inv) throw Error('Not found. Refresh and try again.');
    if (a === 'deposit') { if (kindOf(inv) !== 'Invoice') throw Error('Make it an invoice first. Estimates cannot take payments.'); show(depositView(inv)); return; }
    if (a === 'push') { show(pushView(inv)); return; }
    if (a === 'settle') { if (!canSettle(inv)) throw Error('Only an unsigned invoice that still has something owed can be settled this way.'); show(settleView(inv)); return; }
    if (a === 'push-go') return push(inv);
    if (a === 'unpush') return unpush(inv);
    if (a === 'pickup') { show(pickupView(inv)); startPad(); return; }
    if (a === 'view-pickup') return viewPickup(inv);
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
    const f = e.target.closest?.('#px-settle'); if (!f) return;
    const inv = doc(f.dataset.id), o = document.getElementById('px-settle-sum'); if (inv && o) o.textContent = settleSummary(inv, f.elements.amount.value);
  });

  return Object.freeze({ buttons, cardNote, pickupFor, signed, _test: { balance, deposit, canSettle, settleSummary, checkSettle } });
})();
