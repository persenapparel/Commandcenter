'use strict';
/* Persen Stock: boxes, barcodes, labels and the at-a-glance strip (Dec 22, 2026).
   Used by inventory-hub.js (the Stock page). Database: stock_boxes, stock_items.barcode / box_id and
   stock_box_set_items (supabase/storefront-migrations/20261222_02_stock_boxes.sql).
   - Every product + color + size has one barcode (PA000123), made by the database. Every box has one (BX0001).
   - Scan box: a USB or Bluetooth scanner types the code and presses Enter. The item or box opens.
   - Labels print on a 30-per-page sheet (2⅝" × 1") or a label printer (2¼" × 1¼"). Box labels print one per page.
   Pure helpers (facts, findCode, labelSheet, boxLabel) work without a page, for tests. */
(function (root) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const key = (s) => String(s ?? '').trim().toLowerCase();
  const B = () => root.PersenBarcode || (typeof require === 'function' ? require('./barcode.js') : null);
  const day = (d) => { const t = Date.parse(d); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };
  const SIZE_ORDER = ['YXS', 'YS', 'YM', 'YL', 'YXL', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', 'OS'];
  const bySize = (a, b) => String(a.product_name).localeCompare(String(b.product_name)) || String(a.color).localeCompare(String(b.color)) || SIZE_ORDER.indexOf(String(a.size).toUpperCase()) - SIZE_ORDER.indexOf(String(b.size).toUpperCase());

  // ---------- at a glance ----------
  // stock: stock_items rows; catalog: inventory_catalog rows; boxes: stock_boxes rows.
  function facts(stock, catalog, boxes) {
    const type = new Map((catalog || []).map((c) => [key(c.name), c.inventory_type]));
    const rows = (stock || []).filter((r) => String(r.product_name || '').trim());
    const n = (r) => Math.max(0, Number(r.quantity) || 0);
    const pieces = rows.reduce((t, r) => t + n(r), 0);
    const blanks = rows.filter((r) => (type.get(key(r.product_name)) || 'blanks') === 'blanks').reduce((t, r) => t + n(r), 0);
    const low = rows.filter((r) => n(r) > 0 && n(r) <= (Number(r.reorder_at) || 0)).sort((a, b) => n(a) - n(b) || bySize(a, b));
    const out = rows.filter((r) => n(r) === 0);
    const loose = rows.filter((r) => n(r) > 0 && !r.box_id);
    const last = rows.reduce((m, r) => (r.updated_at && r.updated_at > m ? r.updated_at : m), '');
    const top = [...rows].sort((a, b) => n(b) - n(a))[0];
    return {
      pieces, blanks, finished: pieces - blanks,
      products: new Set(rows.map((r) => key(r.product_name))).size,
      sizes: rows.filter((r) => n(r) > 0).length,
      boxes: (boxes || []).length, loose: loose.length, low, out: out.length, last,
      most: top && n(top) > 0 ? top : null
    };
  }
  function factsHtml(f) {
    const tile = (big, small, extra = '') => `<span class="sb-fact${extra}"><strong>${esc(big)}</strong><small>${esc(small)}</small></span>`;
    const lowList = f.low.slice(0, 4).map((r) => `${esc(r.product_name)} ${esc(r.color)} ${esc(r.size)}: ${Number(r.quantity) || 0}`).join(' · ');
    return `<div class="sb-facts" role="region" aria-label="Stock at a glance">
      ${tile(f.pieces.toLocaleString('en-US'), 'pieces on hand')}
      ${tile(f.blanks.toLocaleString('en-US') + ' / ' + f.finished.toLocaleString('en-US'), 'blanks / finished')}
      ${tile(f.products, 'products · ' + f.sizes + ' sizes')}
      ${tile(f.boxes, f.loose ? 'boxes · ' + f.loose + ' sizes not boxed' : 'boxes')}
      ${tile(f.low.length, 'running low' + (f.out ? ' · ' + f.out + ' out' : ''), f.low.length ? ' warn' : '')}
      ${tile(f.last ? day(f.last) : 'Never', 'last counted')}
    </div>${lowList ? `<p class="sb-low">Running low: ${lowList}${f.low.length > 4 ? ` and ${f.low.length - 4} more` : ''}.</p>` : ''}${f.most ? `<p class="sb-low">Most on hand: ${esc(f.most.product_name)} ${esc(f.most.color)} ${esc(f.most.size)} (${Number(f.most.quantity)}).</p>` : ''}`;
  }

  // ---------- scanning ----------
  // What a scanned or typed code points at: {kind:'item', row, box} | {kind:'box', box, rows} | null
  function findCode(code, stock, boxes) {
    const c = String(code ?? '').trim().toUpperCase().replace(/\s+/g, '');
    if (!c) return null;
    const box = (boxes || []).find((b) => String(b.code).toUpperCase() === c);
    if (box) return { kind: 'box', box, rows: (stock || []).filter((r) => r.box_id === box.id).sort(bySize) };
    const row = (stock || []).find((r) => String(r.barcode || '').toUpperCase() === c);
    if (row) return { kind: 'item', row, box: (boxes || []).find((b) => b.id === row.box_id) || null };
    return null;
  }

  // ---------- labels ----------
  const LABEL_CSS = {
    sheet: '@page{size:letter;margin:0.5in 0.19in}body{margin:0}.sheet{display:grid;grid-template-columns:repeat(3,2.625in);grid-auto-rows:1in;column-gap:0.125in}.lab{width:2.625in;height:1in;padding:0.06in 0.12in}',
    roll: '@page{size:2.25in 1.25in;margin:0}body{margin:0}.sheet{display:block}.lab{width:2.25in;height:1.25in;padding:0.06in 0.1in;page-break-after:always;break-after:page}'
  };
  function labelHtml(r) {
    const code = String(r.barcode || '');
    let bars = '';
    try { bars = code ? B().svg(code, { height: 30 }) : ''; } catch (_) { bars = ''; }
    return `<div class="lab"><div class="p">${esc(r.product_name)}</div><div class="v">${esc(r.color)} · ${esc(String(r.size).toUpperCase())}</div>${bars}<div class="c">${esc(code)}</div></div>`;
  }
  // rows: stock rows. copies: 'one' (one label per size) or 'each' (one per piece). size: 'sheet' | 'roll'.
  function labelSheet(rows, { copies = 'one', size = 'sheet', max = 600 } = {}) {
    const list = [];
    for (const r of [...(rows || [])].filter((x) => x.barcode).sort(bySize)) {
      const k = copies === 'each' ? Math.max(1, Number(r.quantity) || 0) : 1;
      for (let i = 0; i < k && list.length < max; i++) list.push(r);
    }
    const css = LABEL_CSS[size] || LABEL_CSS.sheet;
    return {
      count: list.length,
      html: `<!doctype html><html><head><meta charset="utf-8"><title>Stock labels</title><style>${css}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#000}.lab{overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}.p{font-size:8pt;line-height:1.1;max-height:2.2em;overflow:hidden}.v{font-size:11pt;font-weight:700}.pa-barcode{width:100%;height:0.32in;display:block}.c{font:8pt monospace;text-align:center;letter-spacing:.08em}</style></head><body><div class="sheet">${list.map(labelHtml).join('')}</div></body></html>`
    };
  }
  // One page per box: name, where it is, its code, and what's in it.
  function boxLabel(boxes, stock) {
    const pages = (boxes || []).map((b) => {
      const rows = (stock || []).filter((r) => r.box_id === b.id && Number(r.quantity) > 0).sort(bySize);
      const pieces = rows.reduce((t, r) => t + (Number(r.quantity) || 0), 0);
      let bars = ''; try { bars = B().svg(b.code, { height: 60 }); } catch (_) { bars = ''; }
      const lines = rows.slice(0, 18).map((r) => `<li>${esc(r.product_name)} · ${esc(r.color)} · ${esc(String(r.size).toUpperCase())} <b>${Number(r.quantity)}</b></li>`).join('');
      return `<section class="box"><h1>${esc(b.name)}</h1>${b.location ? `<p class="loc">${esc(b.location)}</p>` : ''}${bars}<p class="code">${esc(b.code)}</p><p class="sum">${pieces} pieces · ${rows.length} sizes</p><ul>${lines}</ul>${rows.length > 18 ? `<p>…and ${rows.length - 18} more. Scan the code to see all.</p>` : ''}</section>`;
    });
    return `<!doctype html><html><head><meta charset="utf-8"><title>Box labels</title><style>@page{size:letter;margin:0.5in}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#000;margin:0}.box{page-break-after:always;break-after:page;border:3px solid #000;border-radius:12px;padding:0.35in;height:4.8in}h1{font-size:40pt;margin:0 0 4pt;line-height:1}.loc{font-size:14pt;margin:0 0 10pt}.pa-barcode{width:4.5in;height:0.9in;display:block}.code{font:16pt monospace;letter-spacing:.15em;margin:4pt 0}.sum{font-size:12pt;font-weight:700;margin:6pt 0}ul{columns:2;font-size:10pt;margin:0;padding-left:14pt}</style></head><body>${pages.join('')}</body></html>`;
  }
  function print(html) {
    if (root.PersenThermal?.printHere) return root.PersenThermal.printHere(html);
    const w = root.open?.('', '_blank'); if (w) { w.document.write(html); w.document.close(); w.focus(); w.print(); }
    return !!w;
  }

  const api = Object.freeze({ facts, factsHtml, findCode, labelSheet, boxLabel, print, bySize, esc });
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PersenStockBoxes = api;
})(typeof window !== 'undefined' ? window : globalThis);
