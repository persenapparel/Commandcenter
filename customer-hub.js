/* Customers hub: one place for every customer.
 * Adds to the Customers screen in admin.js: a progress stage, a login account panel
 * (cc-customer-account edge function), private files (bucket "customer-files"), notes you
 * can edit or delete, and a full page per customer at #customer=<id>.
 * Uses admin.js globals: data, view, selectedContactId, owner, authUser, safe, d, msg,
 * refresh, render, crmLower. Uses its own data-hub* attributes so admin.js handlers ignore them.
 */
(() => {
  const STAGES = [['new', 'New'], ['quoted', 'Quoted'], ['approved', 'Approved'], ['in_production', 'In production'], ['ready', 'Ready'], ['completed', 'Completed'], ['on_hold', 'On hold']];
  const stageName = (k) => (STAGES.find((s) => s[0] === k) || STAGES[0])[1];
  const BUCKET = 'customer-files';
  const MAX_FILE = 25 * 1024 * 1024;
  const files = {};        // contactId -> {rows, error} | 'loading'
  const accounts = {};     // contactId -> {account, error} | 'loading'
  let editingNote = '';
  let createFor = '';      // email of a customer just added with "create login" ticked
  let busy = false;

  const accountFor = (c) => {
    const list = data.accounts || [];
    return (c.account_user_id && list.find((a) => a.user_id === c.account_user_id))
      || (c.email && list.find((a) => crmLower(a.email) === crmLower(c.email))) || null;
  };
  const size = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

  async function callAccount(contactId, action, extra = {}) {
    const { data: out, error } = await PA.db.functions.invoke('cc-customer-account', { body: { action, contact_id: contactId, ...extra } });
    if (error) {
      let text = error.message || 'Account service error';
      try { const j = await error.context?.json?.(); if (j?.error) text = j.error; } catch { /* keep message */ }
      throw Error(text);
    }
    if (!out?.ok) throw Error(out?.error || 'Account service error');
    return out;
  }

  /* ---------- pieces used by admin.js ---------- */
  function stageBadge(c) { return `<span class="hub-stage hub-stage-${safe(c.stage || 'new')}">${safe(stageName(c.stage))}</span>`; }
  function accountBadge(c) { const a = accountFor(c); return a ? '<span class="hub-acct on">Account</span>' : '<span class="hub-acct off">No account</span>'; }

  function stageFilter(current) {
    return `<div class="hub-filter" role="group" aria-label="Filter by progress">${[['', 'All'], ...STAGES].map(([k, t]) => `<button type="button" class="${current === k ? 'active' : ''}" data-hub="filter" data-id="${k}"${current === k ? ' aria-pressed="true"' : ' aria-pressed="false"'}>${t}</button>`).join('')}</div>`;
  }

  function unlinkedAccounts() {
    const list = (data.accounts || []).filter((a) => !data.contacts.some((c) => c.account_user_id === a.user_id || (c.email && crmLower(c.email) === crmLower(a.email))));
    if (!list.length) return '';
    return `<details class="hub-unlinked"><summary>Website accounts with no customer record (${list.length})</summary><ul>${list.map((a) => `<li><span><strong>${safe(a.email || 'No email')}</strong><small>Joined ${d(a.created_at)} · last sign-in ${a.last_sign_in_at ? d(a.last_sign_in_at) : 'never'}</small></span><button type="button" class="btn ghost sm" data-click="create-account-contact" data-id="${safe(a.user_id)}">Make customer record</button></li>`).join('')}</ul></details>`;
  }

  function panels(c) {
    const a = accountFor(c);
    return `<div class="hub-top"><div class="hub-card"><label class="form-label" for="hub-stage">PROGRESS</label><select id="hub-stage" class="select" data-hub-change="stage" data-id="${safe(c.id)}">${STAGES.map(([k, t]) => `<option value="${k}"${(c.stage || 'new') === k ? ' selected' : ''}>${t}</option>`).join('')}</select><div class="hub-steps" aria-hidden="true">${STAGES.filter((s) => s[0] !== 'on_hold').map(([k], i, arr) => `<i class="${arr.findIndex((s) => s[0] === (c.stage || 'new')) >= i ? 'on' : ''}"></i>`).join('')}</div></div>
<div class="hub-card" id="hub-account" aria-live="polite">${accountPanel(c, a)}</div></div>
<div class="hub-card hub-files" id="hub-files">${filesPanel(c)}</div>`;
  }

  function accountPanel(c, a) {
    const st = accounts[c.id];
    const live = st && st !== 'loading' ? st.account : undefined;
    const has = live !== undefined ? !!live : !!a;
    const email = live?.email || a?.email || '';
    if (!has) {
      return `<span class="eyebrow">LOGIN ACCOUNT</span><h3>No account yet</h3><p class="owner-mini">${c.email ? 'Create a login for ' + safe(c.email) + '. Nothing is emailed until you press “Send login link”.' : 'Add an email in Details first.'}</p>${st?.error ? `<p class="hub-err">${safe(st.error)}</p>` : ''}<button type="button" class="btn primary sm" data-hub="acct-create" data-id="${safe(c.id)}"${c.email ? '' : ' disabled'}>Create account</button>`;
    }
    const disabled = !!live?.disabled;
    return `<span class="eyebrow">LOGIN ACCOUNT</span><h3>${safe(email)} ${disabled ? '<span class="hub-acct off">Turned off</span>' : '<span class="hub-acct on">Active</span>'}</h3><p class="owner-mini">Created ${d(live?.created_at || a?.created_at)} · last sign-in ${(live?.last_sign_in_at || a?.last_sign_in_at) ? d(live?.last_sign_in_at || a?.last_sign_in_at) : 'never'}${st === 'loading' ? ' · checking…' : ''}</p>${st?.error ? `<p class="hub-err">${safe(st.error)}</p>` : ''}
<div class="owner-actions"><button type="button" class="btn ghost sm" data-hub="acct-link" data-id="${safe(c.id)}">Send login link</button><button type="button" class="btn ghost sm" data-hub="acct-email" data-id="${safe(c.id)}">Change login email</button>${disabled ? `<button type="button" class="btn ghost sm" data-hub="acct-enable" data-id="${safe(c.id)}">Turn account back on</button>` : `<button type="button" class="btn ghost sm" data-hub="acct-disable" data-id="${safe(c.id)}">Turn account off</button>`}</div>
<p class="owner-mini">The login link lets them set their own password. Passwords are never shown here.</p>`;
  }

  function filesPanel(c) {
    const st = files[c.id];
    const rows = st && st !== 'loading' ? st.rows || [] : [];
    return `<div class="owner-row"><div><span class="eyebrow">FILES</span><h3>Artwork, mockups and documents${st && st !== 'loading' && !st.error ? ' (' + rows.length + ')' : ''}</h3></div></div>
<form data-hub-form="upload" data-id="${safe(c.id)}" class="hub-upload"><input type="file" name="file" required aria-label="Choose a file to upload"><input class="field" name="note" maxlength="500" placeholder="Note (optional), e.g. final logo"><button class="btn primary sm">Upload</button></form><p class="owner-mini">Private to staff. Up to 25 MB each.</p>
${st === 'loading' || !st ? '<p class="owner-mini">Loading files…</p>' : st.error ? `<p class="hub-err">Files could not load: ${safe(st.error)}</p>` : rows.length ? `<ul class="hub-file-list">${rows.map((f) => `<li><span><strong>${safe(f.file_name)}</strong><small>${size(Number(f.size_bytes || 0))} · ${d(f.created_at)}${f.note ? ' · ' + safe(f.note) : ''}</small></span><span><button type="button" class="btn ghost sm" data-hub="file-open" data-id="${safe(f.id)}" data-contact="${safe(c.id)}">Open</button><button type="button" class="btn ghost sm hub-del" data-hub="file-delete" data-id="${safe(f.id)}" data-contact="${safe(c.id)}">Delete</button></span></li>`).join('')}</ul>` : '<p>No files yet.</p>'}`;
  }

  function notes(c, list) {
    return `<div class="crm-related hub-notes"><h4>Notes and conversations (${list.length})</h4>${list.length ? `<ul>${list.slice(0, 50).map((a) => editingNote === a.id
      ? `<li><form data-hub-form="note-edit" data-id="${safe(a.id)}" class="owner-input-grid"><div><label class="form-label">CHANNEL</label><select class="select" name="channel">${options(CHANNELS, a.channel || 'Other')}</select></div><div><label class="form-label">DATE</label><input class="field" type="date" name="occurred_on" value="${safe(String(a.occurred_at || '').slice(0, 10))}"></div><div class="wide"><textarea class="textarea" name="summary" rows="3" maxlength="2000" required>${safe(a.summary)}</textarea></div><div class="wide"><button class="btn primary sm">Save note</button> <button type="button" class="btn ghost sm" data-hub="note-cancel">Cancel</button></div></form></li>`
      : `<li class="hub-note"><span><strong>${safe(a.channel)} · ${d(a.occurred_at)}</strong> — ${safe(a.summary)}</span><span class="hub-note-actions"><button type="button" class="btn ghost sm" data-hub="note-edit" data-id="${safe(a.id)}">Edit</button><button type="button" class="btn ghost sm hub-del" data-hub="note-delete" data-id="${safe(a.id)}">Delete</button></span></li>`).join('')}</ul>${list.length > 50 ? '<p>Showing the 50 most recent.</p>' : ''}` : '<p>No notes yet. Add one above.</p>'}</div>`;
  }

  /* ---------- loading ---------- */
  async function loadFiles(id, force) {
    if (!force && files[id]) return;
    files[id] = 'loading';
    try {
      const { data: rows, error } = await PA.db.from('customer_files').select('*').eq('contact_id', id).order('created_at', { ascending: false });
      if (error) throw error;
      files[id] = { rows: Array.isArray(rows) ? rows : [] };
    } catch (e) { files[id] = { error: String(e.message || e).slice(0, 200) }; }
    paint(id);
  }
  async function loadAccount(id, force) {
    if (!force && accounts[id]) return;
    const c = data.contacts.find((x) => x.id === id);
    if (!c || (!c.account_user_id && !accountFor(c))) { accounts[id] = { account: null }; return; }
    accounts[id] = 'loading';
    try { accounts[id] = { account: (await callAccount(id, 'status')).account }; }
    catch (e) { accounts[id] = { account: undefined, error: 'Could not check the account: ' + e.message }; }
    paint(id);
  }
  function paint(id) {
    if (view !== 'contacts' || selectedContactId !== id) return;
    const c = data.contacts.find((x) => x.id === id); if (!c) return;
    const acc = document.getElementById('hub-account'); if (acc) acc.innerHTML = accountPanel(c, accountFor(c));
    const fl = document.getElementById('hub-files'); if (fl) fl.innerHTML = filesPanel(c);
  }

  /* ---------- page address: #customer=<id> ---------- */
  const hashId = () => (/^#customer=([\w-]{1,64})$/.exec(location.hash) || [])[1] || '';
  function afterRender() {
    const id = view === 'contacts' ? selectedContactId : '';
    if (id) {
      if (hashId() !== id) history.pushState(null, '', '#customer=' + id);
      loadFiles(id); loadAccount(id);
      const c = data.contacts.find((x) => x.id === id);
      if (createFor && c && crmLower(c.email) === createFor) { createFor = ''; if (!accountFor(c)) accountAction(c.id, 'create'); }
    } else if (hashId()) history.replaceState(null, '', location.pathname + location.search);
  }
  window.addEventListener('popstate', () => {
    if (!owner) return;
    const id = hashId();
    if (id && data.contacts.some((c) => c.id === id)) { view = 'contacts'; selectedContactId = id; render(); window.scrollTo(0, 0); }
    else if (view === 'contacts' && selectedContactId) { selectedContactId = ''; render(); }
  });
  if (hashId()) { view = 'contacts'; selectedContactId = hashId(); }

  /* ---------- actions ---------- */
  async function accountAction(id, action, extra) {
    if (busy) return; busy = true;
    const prev = accounts[id]; accounts[id] = 'loading'; paint(id);
    try {
      const out = await callAccount(id, action, extra);
      if (out.account !== undefined) accounts[id] = { account: out.account }; else accounts[id] = prev && prev !== 'loading' ? prev : undefined;
      msg(action === 'create' ? (out.linked ? 'Linked to their existing website account.' : 'Account created. Send them a login link when ready.')
        : action === 'send_link' ? 'Login link sent to ' + out.sent_to + '.'
          : action === 'update_email' ? 'Login email changed.' : action === 'disable' ? 'Account turned off. They can’t sign in.' : 'Account turned back on.');
      if (action === 'create' || action === 'update_email') { await refresh(); return; }
    } catch (e) { accounts[id] = { ...(prev && prev !== 'loading' ? prev : {}), error: e.message }; msg('Account: ' + e.message); }
    finally { busy = false; paint(id); }
  }

  // Tapping "Customers" in the menu always shows the list.
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-click="view"][data-id="contacts"]')) { selectedContactId = ''; editingNote = ''; }
  }, true);

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-hub]');
    if (!b || !owner || b.disabled) return;
    const id = b.dataset.id || '', act = b.dataset.hub;
    if (act === 'filter') { api.stage = id; render(); return; }
    if (act === 'note-edit') { editingNote = id; render(); document.querySelector('[data-hub-form="note-edit"] textarea')?.focus(); return; }
    if (act === 'note-cancel') { editingNote = ''; render(); return; }
    if (act === 'note-delete') {
      if (!confirm('Delete this note? This cannot be undone.')) return;
      b.disabled = true;
      try { const { data: rows, error } = await PA.db.from('customer_activities').delete().eq('id', id).select('id'); if (error) throw error; if (Array.isArray(rows) && !rows.length) throw Error('not allowed'); msg('Note deleted.'); await refresh(); }
      catch (err) { b.disabled = false; msg('Could not delete the note: ' + err.message); }
      return;
    }
    if (act === 'acct-create') return accountAction(id, 'create');
    if (act === 'acct-link') { const c = data.contacts.find((x) => x.id === id); if (confirm('Email a login link to ' + (accounts[id]?.account?.email || accountFor(c)?.email || c?.email || 'this customer') + '?')) accountAction(id, 'send_link'); return; }
    if (act === 'acct-disable') { if (confirm('Turn this login off? They won’t be able to sign in until you turn it back on. Their orders stay.')) accountAction(id, 'disable'); return; }
    if (act === 'acct-enable') return accountAction(id, 'enable');
    if (act === 'acct-email') {
      const cur = accounts[id]?.account?.email || '';
      const next = (prompt('New login email for this customer:', cur) || '').trim();
      if (!next || crmLower(next) === crmLower(cur)) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) { msg('That email doesn’t look right.'); return; }
      return accountAction(id, 'update_email', { email: next });
    }
    if (act === 'file-open') {
      const row = (files[b.dataset.contact]?.rows || []).find((f) => f.id === id); if (!row) return;
      const win = window.open('', '_blank');
      try { const { data: s, error } = await PA.db.storage.from(BUCKET).createSignedUrl(row.storage_path, 300); if (error) throw error; if (win) win.location = s.signedUrl; else location.href = s.signedUrl; }
      catch (err) { win?.close(); msg('Could not open the file: ' + err.message); }
      return;
    }
    if (act === 'file-delete') {
      const cid = b.dataset.contact, row = (files[cid]?.rows || []).find((f) => f.id === id); if (!row) return;
      if (!confirm('Delete "' + row.file_name + '"? This cannot be undone.')) return;
      b.disabled = true;
      try {
        const { data: rows, error } = await PA.db.from('customer_files').delete().eq('id', id).select('id');
        if (error) throw error; if (Array.isArray(rows) && !rows.length) throw Error('not allowed');
        const r = await PA.db.storage.from(BUCKET).remove([row.storage_path]);
        msg(r?.error ? 'File removed from the list (storage clean-up failed: ' + r.error.message + ').' : 'File deleted.');
      } catch (err) { msg('Could not delete the file: ' + err.message); }
      await loadFiles(cid, true);
    }
  }, true);

  document.addEventListener('change', async (e) => {
    const s = e.target.closest('[data-hub-change="stage"]');
    if (!s || !owner) return;
    s.disabled = true;
    try { await PA.checked(PA.db.from('customer_contacts').update({ stage: s.value, updated_at: new Date().toISOString() }).eq('id', s.dataset.id)); msg('Progress set to ' + stageName(s.value) + '.'); await refresh(); }
    catch (err) { s.disabled = false; msg('Could not change progress: ' + err.message); }
  });

  document.addEventListener('submit', async (e) => {
    const nc = e.target.closest('[data-form="new-contact"]');
    if (nc) { createFor = nc.elements.create_account?.checked ? crmLower(nc.elements.email?.value) : ''; return; }
    const form = e.target.closest('[data-hub-form]');
    if (!form || !owner) return;
    e.preventDefault(); e.stopPropagation();
    if (form.dataset.saving) return; form.dataset.saving = '1';
    const btns = [...form.querySelectorAll('button')]; btns.forEach((x) => { x.disabled = true; });
    try {
      const f = new FormData(form);
      if (form.dataset.hubForm === 'note-edit') {
        const summary = String(f.get('summary') || '').trim().slice(0, 2000); if (!summary) throw Error('Write the note first');
        const day = f.get('occurred_on');
        await PA.checked(PA.db.from('customer_activities').update({ summary, channel: String(f.get('channel') || 'Other'), ...(day ? { occurred_at: day + 'T12:00:00Z' } : {}) }).eq('id', form.dataset.id));
        editingNote = ''; msg('Note saved.'); await refresh(); return;
      }
      if (form.dataset.hubForm === 'upload') {
        const id = form.dataset.id, file = f.get('file');
        if (!(file instanceof File) || !file.size) throw Error('Choose a file');
        if (file.size > MAX_FILE) throw Error('That file is over 25 MB');
        const clean = file.name.replace(/[^\w.\-]+/g, '_').slice(-120) || 'file';
        const path = id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)) + '-' + clean;
        const up = await PA.db.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (up.error) throw up.error;
        const ins = await PA.db.from('customer_files').insert({ contact_id: id, storage_path: path, file_name: file.name.slice(0, 200), content_type: (file.type || '').slice(0, 120) || null, size_bytes: file.size, note: String(f.get('note') || '').trim().slice(0, 500) || null });
        if (ins.error) { await PA.db.storage.from(BUCKET).remove([path]); throw ins.error; }
        msg('Uploaded ' + file.name + '.'); form.reset();
        await loadFiles(id, true);
      }
    } catch (err) { msg('Could not save: ' + err.message); }
    finally { delete form.dataset.saving; btns.forEach((x) => { x.disabled = false; }); }
  }, true);

  const api = { stage: '', STAGES, stageName, stageBadge, accountBadge, stageFilter, unlinkedAccounts, panels, notes, afterRender, accountFor };
  window.PersenCustomerHub = api;
})();
