/* Soundside site traffic (Jan 1 2027). For the website repo (persenapparel/website), not the Command Center.
   First-party and privacy-friendly: saves page views and a few actions to your own Supabase table
   site_analytics_events. No cookies, no IP address, no name or email, no ad trackers. A visit id is a
   random number kept only for this browser tab, and it changes after 30 quiet minutes.
   Browsers that send "Do Not Track" or "Global Privacy Control" send nothing.

   Setup, before this file loads:
     window.SOUNDSIDE_TRACK = { url: '<Supabase project URL>', key: '<publishable anon key>', detail: false };
   detail:false  sends only what the live table takes today (page_view, quote_started, design_lab_opened).
   detail:true   after 20270101_02_site_traffic.sql is applied: source, campaign, phone/computer, language, more actions.
   cfToken       optional Cloudflare Web Analytics token from Luke's own Cloudflare account; adds Cloudflare's cookieless beacon.

   Use:
     SoundsideTrack.event('add_to_cart', { label: 'Hoodie', value_cents: 2900 });
     SoundsideTrack.attribution()  -> { landing, referrer, utm_source, utm_medium, utm_campaign, first_seen }
     Put that object in quote_requests.design_summary.attribution when a quote or order is sent, so
     Command Center > Reports can show which page each request came from. */
(function () {
  'use strict';
  var CFG = window.SOUNDSIDE_TRACK || {};
  var OFF = navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true;
  var OLD = ['page_view', 'quote_started', 'design_lab_opened'];
  var ALL = OLD.concat(['quote_sent', 'design_saved', 'add_to_cart', 'checkout_started', 'order_sent', 'group_order_started', 'team_store_joined',
    'drop_alert_joined', 'web_design_quote_sent', 'phone_click', 'email_click', 'instagram_click', 'review_click', 'language_switch', 'search_page_view']);
  var OWN = /(^|\.)(soundsideprintco\.com|persenapparel\.com|pages\.dev|localhost)$/;
  function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); })); }
  function store(k, v) { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k) || 'null'); sessionStorage.setItem(k, JSON.stringify(v)); } catch (_) { return null; } }
  // Paths only: no query string, no hash. Private links (team stores, approvals, random codes) keep their folder only.
  function cleanPath(p) {
    p = String(p || '/').split(/[?#]/)[0].replace(/[^a-zA-Z0-9/_-]/g, '').replace(/\/{2,}/g, '/') || '/';
    p = p.split('/').map(function (seg) { return seg.length >= 12 && /\d/.test(seg) || /^[0-9a-f]{8}-/i.test(seg) ? '_' : seg; }).join('/');
    return (p.charAt(0) === '/' ? p : '/' + p).slice(0, 100);
  }
  function clean(v, max) { v = String(v || '').replace(/[^A-Za-z0-9 _.+-]/g, '').trim().slice(0, max || 60); return v || null; }
  function session() {
    var s = store('ss_visit'), now = Date.now();
    if (!s || now - s.last > 30 * 60000) {
      var q = new URLSearchParams(location.search), ref = '';
      try { ref = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch (_) {}
      s = { id: uuid(), landing: cleanPath(location.pathname), referrer: ref && !OWN.test(ref) ? ref.replace(/[^a-z0-9.-]/g, '').slice(0, 100) : null,
        utm_source: clean(q.get('utm_source')), utm_medium: clean(q.get('utm_medium')), utm_campaign: clean(q.get('utm_campaign')), first_seen: new Date().toISOString() };
    }
    s.last = now; store('ss_visit', s); return s;
  }
  function device() { var w = Math.min(screen.width || 0, screen.height || 0) || innerWidth; return w < 600 ? 'phone' : w < 1000 ? 'tablet' : 'desktop'; }
  function send(type, extra) {
    if (OFF || !CFG.url || !CFG.key) return;
    if ((CFG.detail ? ALL : OLD).indexOf(type) < 0) return;
    var s = session(), row = { event_type: type, page_path: cleanPath(location.pathname), session_id: s.id };
    if (CFG.detail) {
      row.landing_path = s.landing; row.referrer_host = s.referrer; row.utm_source = s.utm_source; row.utm_medium = s.utm_medium; row.utm_campaign = s.utm_campaign;
      row.device = device(); row.lang = /^es/i.test(document.documentElement.lang || '') ? 'es' : 'en';
      if (extra && extra.label) row.event_label = String(extra.label).replace(/[^A-Za-z0-9 _./-]/g, '').trim().slice(0, 60) || null;
      if (extra && extra.value_cents != null) row.value_cents = Math.max(0, Math.min(10000000, Math.round(Number(extra.value_cents) || 0)));
    }
    try {
      fetch(CFG.url.replace(/\/$/, '') + '/rest/v1/site_analytics_events', { method: 'POST', keepalive: true,
        headers: { apikey: CFG.key, Authorization: 'Bearer ' + CFG.key, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) }).catch(function () {});
    } catch (_) {}
  }
  var lastPath = '';
  function pageView() { var p = cleanPath(location.pathname); if (p === lastPath) return; lastPath = p; send('page_view'); }
  ['pushState', 'replaceState'].forEach(function (m) { var o = history[m]; history[m] = function () { var r = o.apply(this, arguments); setTimeout(pageView, 0); return r; }; });
  addEventListener('popstate', pageView);
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (/^tel:/i.test(h)) send('phone_click'); else if (/^mailto:/i.test(h)) send('email_click');
    else if (/instagram\.com/i.test(h)) send('instagram_click'); else if (/g\.page|google\.com\/maps|search\.google\.com\/local/i.test(h)) send('review_click');
  }, true);
  if (CFG.cfToken && !OFF && /^[a-f0-9]{16,64}$/i.test(CFG.cfToken)) {
    var b = document.createElement('script'); b.defer = true; b.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    b.setAttribute('data-cf-beacon', JSON.stringify({ token: CFG.cfToken })); document.head.appendChild(b);
  }
  window.SoundsideTrack = Object.freeze({
    event: send,
    attribution: function () { if (OFF) return null; var s = session(); return { landing: s.landing, referrer: s.referrer, utm_source: s.utm_source, utm_medium: s.utm_medium, utm_campaign: s.utm_campaign, first_seen: s.first_seen }; },
    _cleanPath: cleanPath
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pageView); else pageView();
})();
