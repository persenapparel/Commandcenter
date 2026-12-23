'use strict';
/* Quote request details (Dec 23, 2026).
   The Quote requests page used to show a Design Lab request as a small box of raw code under
   "Show design summary". This file turns a request into a readable panel: each garment, its size,
   color and quantity, every print location with its words and fonts, and the pictures.

   Pictures: from Dec 23 the website saves a preview of each printed side and any logo or photo the
   customer added in the private "quote-artwork" storage bucket, in a folder named after the customer's
   user id, and lists the paths in design_summary[i].files. The panel shows them through short-lived
   signed links. Older requests only recorded that a picture existed, never the picture itself; the panel
   says so plainly instead of showing nothing.

   - items(designSummary): the list of designs in a request ([] for jersey or other shapes)
   - pictureList(quote): the safe picture paths of a request (only inside that customer's own folder)
   - panel(quote, safe): the panel HTML (safe = the page's HTML escaper)
   - loadPictures(rootElement, db): fills <img data-quote-img> with signed links (browser only) */
(function (root) {
  const BUCKET = 'quote-artwork';
  const SIDES = { front: 'Front', back: 'Back', leftSleeve: 'Left sleeve', rightSleeve: 'Right sleeve' };
  const FONTS = { manrope: 'Bold sans', script: 'Script', serif: 'Serif', mono: 'Block', display: 'Display' };
  const PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9._-]{1,120}\.(png|jpe?g|webp)$/i;

  function items(ds) {
    if (Array.isArray(ds)) return ds.filter((x) => x && typeof x === 'object' && x.product);
    if (ds && typeof ds === 'object' && ds.product && ds.layers) return [ds];
    return [];
  }

  function validPath(path, userId) {
    const p = String(path || '');
    if (!PATH_RE.test(p) || p.includes('..')) return false;
    return !!userId && p.split('/')[0].toLowerCase() === String(userId).toLowerCase();
  }

  function filesOf(item, userId) {
    const list = Array.isArray(item && item.files) ? item.files : [];
    return list
      .filter((f) => f && validPath(f.path, userId))
      .map((f) => ({ path: String(f.path), kind: f.kind === 'artwork' ? 'artwork' : 'preview', side: SIDES[f.side] ? f.side : '' }));
  }

  function pictureList(q) {
    return items(q && q.design_summary).flatMap((it) => filesOf(it, q && q.user_id).map((f) => f.path));
  }

  function hex(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : ''; }

  function layerLines(item, safe) {
    const layers = item.layers && typeof item.layers === 'object' ? item.layers : {};
    const out = [];
    for (const [side, label] of Object.entries(SIDES)) {
      const list = Array.isArray(layers[side]) ? layers[side] : [];
      if (!list.length) continue;
      const parts = list.map((l) => {
        if (l && l.type === 'text') return `“${safe(String(l.text || '').slice(0, 60))}” <span class="qd-muted">(${safe(FONTS[l.font] || l.font || 'text')})</span>`;
        const w = Number(l && l.originalWidth) || 0, h = Number(l && l.originalHeight) || 0;
        return `a picture${w && h ? ` <span class="qd-muted">(${w}×${h} px)</span>` : ''}`;
      });
      out.push(`<li><b>${label}:</b> ${parts.join(', ')}</li>`);
    }
    return out;
  }

  function hasArtworkLayer(item) {
    const layers = item.layers && typeof item.layers === 'object' ? item.layers : {};
    return Object.values(layers).some((l) => Array.isArray(l) && l.some((x) => x && x.type !== 'text'));
  }

  function picturesHtml(item, userId, safe) {
    const files = filesOf(item, userId);
    if (files.length) {
      return `<div class="qd-pics">${files.map((f) => `<figure class="qd-pic"><a data-quote-link="${safe(f.path)}" target="_blank" rel="noopener noreferrer"><img data-quote-img="${safe(f.path)}" alt="${safe((f.kind === 'artwork' ? 'Customer picture' : 'Design preview') + (f.side ? ', ' + SIDES[f.side] : ''))}"></a><figcaption>${f.kind === 'artwork' ? 'Their picture' : 'Preview'}${f.side ? ' · ' + SIDES[f.side] : ''}</figcaption></figure>`).join('')}</div>`;
    }
    if (hasArtworkLayer(item)) return '<p class="qd-note">The customer added a picture to this design, but the website did not send pictures before Dec 23, so it was never saved. Ask them to email it.</p>';
    return '<p class="qd-note qd-calm">No picture came with this design. It is words only, listed above.</p>';
  }

  function itemHtml(item, i, userId, safe) {
    const color = hex(item.color);
    const lines = layerLines(item, safe);
    return `<div class="qd-item"><h4>${i + 1}. ${safe(item.product)} · Size ${safe(item.size || '?')} · Qty ${safe(Number(item.quantity) || 1)}</h4>`
      + `<p class="qd-row">${color ? `<span class="qd-swatch" style="background:${color}"></span>` : ''}Color ${safe(color || item.color || 'not set')}${item.blank_reference ? ` · Blank: ${safe(item.blank_reference)}` : ''}</p>`
      + (lines.length ? `<ul class="qd-layers">${lines.join('')}</ul>` : '<p class="qd-note">Nothing was placed on this garment.</p>')
      + picturesHtml(item, userId, safe) + '</div>';
  }

  function panel(q, safe) {
    const list = items(q && q.design_summary);
    const contact = [q.email ? `<a href="mailto:${encodeURIComponent(q.email)}">${safe(q.email)}</a>` : '', q.contact_phone ? `<a href="tel:${safe(String(q.contact_phone).replace(/[^0-9+]/g, ''))}">${safe(q.contact_phone)}</a>` : '', q.sms_consent ? 'OK to text' : ''].filter(Boolean).join(' · ');
    const designs = list.length
      ? list.map((it, i) => itemHtml(it, i, q.user_id, safe)).join('')
      : (q.design_summary ? `<details class="qd-raw"><summary>Show the raw request data</summary><pre class="owner-detail">${safe(JSON.stringify(q.design_summary, null, 2))}</pre></details>` : '<p class="qd-note qd-calm">This request came from the quote form, not the Design Lab, so it has no garment layout or pictures.</p>');
    return `<div class="qd-panel" id="quote-detail-${safe(q.id)}" role="region" aria-label="Quote request details"><h3>Full request</h3>`
      + `<p class="qd-row"><b>${safe(q.name || 'Customer')}</b>${contact ? ' · ' + contact : ''}</p>`
      + `<p class="qd-row qd-muted">${safe(q.category || '')} · Qty ${safe(q.quantity)} · Sent ${safe(new Date(q.created_at).toLocaleString())}</p>`
      + (q.details ? `<div class="owner-detail">${safe(q.details)}</div>` : '')
      + designs + '</div>';
  }

  const cache = new Map();
  async function loadPictures(el, db) {
    if (!el || !db || !db.storage) return;
    const imgs = [...el.querySelectorAll('img[data-quote-img]')].filter((img) => !img.getAttribute('src'));
    for (const img of imgs) {
      const path = img.dataset.quoteImg;
      let hit = cache.get(path);
      if (!hit || hit.until < Date.now()) {
        try {
          const r = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
          if (r.error || !r.data || !r.data.signedUrl) throw new Error(r.error ? r.error.message : 'no link');
          hit = { url: r.data.signedUrl, until: Date.now() + 50 * 60 * 1000 };
          cache.set(path, hit);
        } catch (err) {
          const note = document.createElement('span'); note.className = 'qd-note'; note.textContent = 'Picture did not load: ' + err.message;
          img.replaceWith(note); continue;
        }
      }
      img.src = hit.url;
      const a = img.closest('a[data-quote-link]'); if (a) a.href = hit.url;
    }
  }

  const api = Object.freeze({ BUCKET, items, validPath, pictureList, panel, loadPictures });
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PersenQuoteDetails = api;
})(typeof window !== 'undefined' ? window : globalThis);
