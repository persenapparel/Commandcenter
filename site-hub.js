// Website hub (Jan 1 2027): one page that shows every feature of the Soundside site, what is waiting,
// and which page in Command Center handles it. Read-only: it only counts rows and opens other pages.
window.PersenSiteHub = (() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd0 = n => '$' + Math.round(Number(n || 0)).toLocaleString('en-US');
  const DAY = 86400000;
  let s = null;
  const missing = e => /does not exist|schema cache|PGRST20[25]|42P01|Could not find/i.test(String(e?.message || e) + ' ' + (e?.code || ''));
  async function rows(table, select, f) {
    try { let q = PA.db.from(table).select(select); if (f) q = f(q); const r = await q.limit(1000); if (r.error) throw r.error; return r.data || []; }
    catch (e) { return missing(e) ? 'off' : null; }
  }
  async function load() {
    const cc = window.PersenCC ? PersenCC.data() : {};
    const since = new Date(Date.now() - 7 * DAY).toISOString();
    const [groups, proofs, approvals, gifts, credits, affiliates, drops, traffic] = await Promise.all([
      rows('group_orders', 'id,title,status,closes_on,created_at'),
      rows('proofs', 'id,title,status,created_at,responded_at', q => q.order('created_at', { ascending: false })),
      rows('design_approvals', 'id,title,status,approver_label,created_at,decided_at', q => q.order('created_at', { ascending: false })),
      rows('gift_cards', 'id,balance,active'),
      rows('referral_credits', 'id,status,amount'),
      rows('affiliates', 'id,status'),
      rows('drop_alert_signups', 'id,unsubscribed_at'),
      rows('site_analytics_events', 'session_id', q => q.gte('occurred_at', since).eq('event_type', 'page_view'))
    ]);
    const content = Object.fromEntries((cc.content || []).map(r => [r.key, r.value]));
    const json = k => { try { return typeof content[k] === 'string' ? JSON.parse(content[k]) : content[k]; } catch (_) { return null; } };
    s = { quotes: cc.quotes || [], groups, proofs, approvals, gifts, credits, affiliates, drops, traffic, json };
  }
  const kindOf = q => window.PersenReportsCore ? PersenReportsCore.quoteKind(q) : '';
  function card(go, title, count, note, state) {
    return `<button type="button" class="hub-card" data-click="view" data-id="${go}"><b>${esc(title)}</b><strong>${count}</strong><small>${note}</small>${state ? `<span class="hub-state ${state[0]}">${esc(state[1])}</span>` : ''}</button>`;
  }
  const n = (v, f) => v === 'off' ? '—' : v == null ? '—' : f(v);
  function draw() {
    const el = document.getElementById('hub-root'); if (!el) return;
    if (!s) { el.innerHTML = '<p class="owner-mini">Counting…</p>'; return; }
    const q = s.quotes, isNew = x => (x.status || 'New') === 'New';
    const by = k => q.filter(x => kindOf(x) === k);
    const shop = q.filter(x => ['Shop order', 'Kit order'].includes(kindOf(x)));
    const custom = q.filter(x => ['Custom design', 'Jerseys', 'Reorder'].includes(kindOf(x)));
    const web = by('Web design');
    const spirit = (s.json('spirit_stores_v1') || []);
    const cm = s.json('customer_messages_v1') || {}, cmOn = Object.values(cm).some(v => v && v.enabled === true), pay = s.json('stripe_connect_v1') || {};
    const rating = s.json('google_rating_v1'), ig = s.json('instagram_posts_v1');
    const off = v => v === 'off';
    const wait = (v, st) => Array.isArray(v) ? v.filter(x => x.status === st).length : v;
    const visits = Array.isArray(s.traffic) ? new Set(s.traffic.map(e => e.session_id)).size : s.traffic;
    const pending = [
      ...(Array.isArray(s.proofs) ? s.proofs.filter(p => p.status === 'Waiting').map(p => ({ t: p.created_at, what: 'Proof waiting on the customer', title: p.title })) : []),
      ...(Array.isArray(s.proofs) ? s.proofs.filter(p => p.status === 'Changes requested').map(p => ({ t: p.responded_at || p.created_at, what: 'Customer asked for changes to a proof', title: p.title })) : []),
      ...(Array.isArray(s.approvals) ? s.approvals.filter(p => p.status === 'Waiting').map(p => ({ t: p.created_at, what: 'Design sent for approval' + (p.approver_label ? ' (' + p.approver_label + ')' : ''), title: p.title })) : [])
    ].sort((a, b) => String(b.t).localeCompare(String(a.t))).slice(0, 10);
    el.innerHTML = `<div class="hub-section"><h3>Orders and requests from the site</h3><div class="hub-grid">
      ${card('quotes', 'Shop orders', shop.filter(isNew).length + ' new', `${shop.length} in the inbox. Turn one into a draft invoice from Quote requests.`)}
      ${card('quotes', 'Quote requests', custom.filter(isNew).length + ' new', `${custom.length} custom, jersey and reorder requests. Pictures open inside each one.`)}
      ${card('quotes', 'Web design requests', web.filter(isNew).length + ' new', `${web.length} businesses asking about a website.`)}
      ${card('quotes', 'Group orders & team stores', n(s.groups, g => g.filter(x => x.status === 'Open').length + ' open'), off(s.groups) ? 'Turns on after the group order update.' : `Who has paid sits under Quote requests.`)}
      ${card('quotes', 'Proofs', n(s.proofs, p => wait(p, 'Waiting') + ' waiting'), off(s.proofs) ? 'Turns on after the proofs update.' : `${Array.isArray(s.proofs) ? wait(s.proofs, 'Changes requested') : 0} asked for changes. Send a proof from a quote request.`)}
      ${card('quotes', 'Design approvals', n(s.approvals, a => wait(a, 'Waiting') + ' waiting'), 'Customers share a design with a coach or boss to approve. You see the answer here.')}
    </div></div>
    <div class="hub-section"><h3>Customers and rewards</h3><div class="hub-grid">
      ${card('rewards', 'Gift cards', n(s.gifts, g => g.filter(x => x.active).length + ' active'), Array.isArray(s.gifts) ? usd0(s.gifts.filter(x => x.active).reduce((a, x) => a + Number(x.balance || 0), 0)) + ' left on active cards.' : 'Turns on after the rewards update.')}
      ${card('rewards', 'Referrals', n(s.credits, c => wait(c, 'Owed') + ' owed'), 'Credits you owe to customers who sent a friend.')}
      ${card('rewards', 'Affiliates', n(s.affiliates, a => wait(a, 'Pending') + ' to review'), Array.isArray(s.affiliates) ? `${wait(s.affiliates, 'Approved')} approved.` : 'Turns on after the rewards update.')}
      ${card('customer-messages', 'Drop alert list', n(s.drops, d => d.filter(x => !x.unsubscribed_at).length + ' people'), 'Emails of people who want to hear about new drops.')}
      ${card('customer-messages', 'Review emails & ready texts', cmOn ? 'On' : 'Off', cmOn ? 'Switched on in Messages & drop alerts.' : 'Switched off until you turn them on.', cmOn ? ['on', 'On'] : ['off', 'Off'])}
      ${card('spirit', 'Team & spirit stores', Array.isArray(spirit) ? spirit.length + ' stores' : '—', 'Private stores that open only from their own link.')}
    </div></div>
    <div class="hub-section"><h3>The site itself</h3><div class="hub-grid">
      ${card('analytics', 'Site visits (7 days)', n(visits, v => Number(v).toLocaleString('en-US')), 'Pages, sources, town pages and what people clicked.')}
      ${card('reports', 'Reports', '📈', 'Sales, customers, towns and quotes for any dates.')}
      ${card('shop-prices', 'Shop & prices', '🏷️', 'Prices on the web shop and Design Lab.')}
      ${card('social', 'Reviews & Instagram', rating ? '★ ' + esc(rating.rating || rating.stars || '') : '—', Array.isArray(ig) ? ig.length + ' Instagram posts on the site.' : 'Google rating badge and Instagram posts.')}
      ${card('gallery', 'Gallery & directory', '🖼️', 'Before and after, photo wall and the business directory.')}
      ${card('client-payments', 'Client payments', pay.enabled ? 'On' : 'Off', 'For web design clients. Switched off.', pay.enabled ? ['on', 'On'] : ['off', 'Off'])}
    </div></div>
    ${pending.length ? `<div class="hub-section"><h3>Waiting on someone</h3><div class="rp-table-wrap"><div class="rp-scroll"><table class="rp-table"><thead><tr><th>When</th><th>What</th><th>Title</th></tr></thead><tbody>${pending.map(p => `<tr><td>${esc(String(p.t || '').slice(0, 10))}</td><td>${esc(p.what)}</td><td>${esc(p.title || '')}</td></tr>`).join('')}</tbody></table></div></div></div>` : ''}`;
  }
  function view() { return `<section class="owner-section"><div class="owner-row"><div><span class="eyebrow">SOUNDSIDE SITE</span><h2>Everything the website does</h2><p>What is waiting and where to handle it. Tap a card to open its page.</p></div></div><div id="hub-root"><p class="owner-mini">Counting…</p></div></section>`; }
  async function mount() { draw(); await load(); draw(); }
  return Object.freeze({ view, mount });
})();
