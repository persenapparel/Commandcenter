'use strict';
/* Persen stock helpers (Dec 22, 2026). Pure functions only, no page or database code.
   - sizeOf: one spelling for every size ("Medium", "XXL", "Youth M" -> "M", "2XL", "YM").
   - parseCount: turns a pasted count into rows. Two ways to write a line:
       Gildan 64000 Softstyle Tee, Black, M, 12          (product, color, size, how many)
       Eagles Hoodie, Navy, S 3, M 5, L 2                (product, color, then size + how many)
     Commas or tabs (pasting from a spreadsheet works). A header row is skipped.
     The same product, color and size twice are added together, and the preview says so.
   - matchOrder: for each line of an estimate or invoice, what Stock already has that fits.
     "exact": the style number (like 64000) or the product's own words, plus color and size.
     "close": the same kind of garment (hoodie, tee...) in that color and size, but nothing ties it to the style.
     It only reads. Nothing is held or taken out of stock. */
(function (root) {
  const ADULT = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
  const YOUTH = ['YXS', 'YS', 'YM', 'YL', 'YXL'];
  const SIZES = [...YOUTH, ...ADULT, 'OS'];
  const BASE = { XS: 'XS', XSM: 'XS', XSMALL: 'XS', EXTRASMALL: 'XS', S: 'S', SM: 'S', SML: 'S', SMALL: 'S', M: 'M', MD: 'M', MED: 'M', MEDIUM: 'M', L: 'L', LG: 'L', LRG: 'L', LARGE: 'L', XL: 'XL', XLG: 'XL', XLARGE: 'XL', EXTRALARGE: 'XL', XXL: '2XL', '2XL': '2XL', '2X': '2XL', XXLARGE: '2XL', XXXL: '3XL', '3XL': '3XL', '3X': '3XL', XXXXL: '4XL', '4XL': '4XL', '4X': '4XL', XXXXXL: '5XL', '5XL': '5XL', '5X': '5XL' };
  const ONE = ['OS', 'OSFA', 'OSFM', 'ONESIZE', 'ONESIZEFITSALL', 'ADJUSTABLE'];
  function sizeOf(v) {
    let s = String(v ?? '').trim().toUpperCase().replace(/[\s\-_.()]+/g, '');
    if (!s) return '';
    if (ONE.includes(s)) return 'OS';
    s = s.replace(/^ADULT/, '');
    let youth = false;
    const y = s.match(/^(YOUTH|YTH|KIDS?|Y)(.+)$/);
    if (y && BASE[y[2]]) { youth = true; s = y[2]; }
    else { const t = s.match(/^(.+?)(YOUTH|YTH)$/); if (t && BASE[t[1]]) { youth = true; s = t[1]; } }
    const b = BASE[s];
    if (!b) return '';
    if (!youth) return b;
    return YOUTH.includes('Y' + b) ? 'Y' + b : '';
  }

  const clean = (x) => String(x ?? '').replace(/\s+/g, ' ').trim();
  const key = (...parts) => parts.map((p) => clean(p).toLowerCase()).join('|');
  const WHOLE = /^(0|[1-9][0-9]{0,6})$/;

  // Returns { rows: [{product, color, size, quantity, line}], problems: ['Line 3: ...'], merged: ['...'] }
  function parseCount(text, { max = 2000 } = {}) {
    const rows = [], problems = [], merged = [], seen = new Map();
    const lines = String(text ?? '').split(/\r?\n/);
    lines.forEach((raw, i) => {
      const n = i + 1, line = raw.trim();
      if (!line || line.startsWith('#')) return;
      const cells = (line.includes('\t') ? line.split('\t') : line.split(',')).map(clean);
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (rows.length === 0 && problems.length === 0 && /^(product|item|style|name)$/i.test(cells[0] || '')) return; // header row
      const product = cells[0] || '', color = cells[1] || '';
      if (!product) { problems.push(`Line ${n}: the product name is missing.`); return; }
      if (product.length > 140) { problems.push(`Line ${n}: the product name is longer than 140 letters.`); return; }
      if (cells.length < 3) { problems.push(`Line ${n}: write it as product, color, size, how many.`); return; }
      if (!color) { problems.push(`Line ${n}: the color is missing. Write "None" if it has no color.`); return; }
      if (color.length > 60) { problems.push(`Line ${n}: the color is longer than 60 letters.`); return; }
      const pairs = [];
      if (cells.length === 4 && WHOLE.test(cells[3]) && sizeOf(cells[2])) pairs.push([cells[2], cells[3]]);
      else {
        for (const c of cells.slice(2)) {
          const m = c.match(/^(.+?)\s*[:=x×]?\s*(\d+)$/i);
          if (!m || !sizeOf(m[1]) || !WHOLE.test(m[2])) { problems.push(`Line ${n}: "${c}" isn't a size and a number (like M 5).`); return; }
          pairs.push([m[1], m[2]]);
        }
      }
      for (const [s, q] of pairs) {
        const size = sizeOf(s), quantity = Number(q);
        if (!size) { problems.push(`Line ${n}: "${s}" isn't a size this page knows.`); return; }
        if (!WHOLE.test(String(q)) || quantity > 1000000) { problems.push(`Line ${n}: "${q}" isn't a whole number.`); return; }
        const k = key(product, color, size);
        if (seen.has(k)) {
          const r = seen.get(k); r.quantity += quantity;
          merged.push(`${r.product} ${r.color} ${size}: lines ${r.line} and ${n} added together (${r.quantity}).`);
        } else {
          const r = { product, color, size, quantity, line: n }; seen.set(k, r); rows.push(r);
        }
      }
    });
    if (rows.length > max) problems.push(`That's ${rows.length} sizes in one paste. Save ${max} or fewer at a time.`);
    return { rows, problems, merged };
  }

  // ---------- matching an order to stock ----------
  const COLORS = ['black', 'white', 'navy', 'red', 'royal', 'blue', 'green', 'forest', 'kelly', 'grey', 'gray', 'heather', 'charcoal', 'maroon', 'cardinal', 'purple', 'orange', 'yellow', 'gold', 'pink', 'brown', 'tan', 'sand', 'natural', 'cream', 'ivory', 'olive', 'military', 'teal', 'sky', 'carolina', 'lime', 'mint', 'burgundy', 'coral', 'silver', 'ash', 'sport', 'camo'];
  const KINDS = [
    ['hoodie', /\b(hoodies?|hoody|hooded|hood)\b|\b18500\b/],
    ['crewneck', /\b(crew ?necks?|crews?|crewneck sweatshirts?)\b|\b18000\b/],
    ['quarterzip', /\b(quarter ?zip|1\/4 ?zip|q ?zip)\b/],
    ['longsleeve', /\b(long ?sleeves?|l\/s|ls tee)\b/],
    ['tank', /\b(tanks?|tank tops?|sleeveless)\b/],
    ['polo', /\bpolos?\b/],
    ['hat', /\b(hats?|caps?|beanies?|trucker)\b/],
    ['jacket', /\b(jackets?|windbreakers?|coats?)\b/],
    ['shorts', /\bshorts\b/],
    ['pants', /\b(pants|joggers?|sweatpants)\b/],
    ['jersey', /\bjerseys?\b/],
    ['tee', /\b(t-?shirts?|tees?|shirts?)\b|\b(64000|5000|3001|3600)\b/]
  ];
  // One kind per text: the first that fits wins, so "long sleeve tee" is a long sleeve, not a tee.
  function kindOf(text) { const t = String(text ?? '').toLowerCase(); for (const [k, re] of KINDS) if (re.test(t)) return k; return ''; }
  const STOP = new Set(['the', 'and', 'with', 'for', 'of', 'a', 'an', 'in', 'on', 'custom', 'blank', 'blanks', 'adult', 'youth', 'unisex', 'mens', 'womens', 'ladies', 'kids', 'shirt', 'shirts', 'tee', 'tees', 't-shirt', 't-shirts', 'tshirt', 'hoodie', 'hoodies', 'hooded', 'sweatshirt', 'sweatshirts', 'crewneck', 'crew', 'neck', 'long', 'sleeve', 'short', 'heavy', 'blend', 'softstyle', 'cotton', 'gildan', 'bella', 'canvas', 'next', 'level', 'comfort', 'colors', 'jerzees', 'hanes', 'champion', 'independent', 'trading', 'team', 'performance', 'pullover', 'front', 'back', 'left', 'chest', 'logo', 'design', 'print', 'printed', 'style', 'fee', 'extra']);
  const words = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9/]+/g, ' ').split(' ').filter(Boolean);
  const styleNums = (t) => [...new Set((String(t ?? '').match(/\b\d{3,6}\b/g) || []))];
  const nameWords = (t) => words(t).filter((w) => w.length >= 3 && !STOP.has(w) && !COLORS.includes(w) && !/^\d+$/.test(w) && !sizeOf(w));
  const SKIP_LINE = /\b(fees?|setup|set-up|shipping|delivery|digiti[sz]ing|discount|deposit|rush|art ?work|design charge|tax)\b/i;
  const has = (text, phrase) => new RegExp('(^|[^a-z])' + phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)', 'i').test(text);

  function colorFit(stockColor, text) {
    const c = clean(stockColor).toLowerCase();
    if (!c || c === 'none' || c === 'unspecified') return 'unknown';
    if (has(text, c)) return 'full';
    const parts = words(c).filter((w) => COLORS.includes(w));
    if (parts.length && parts.some((w) => has(text, w))) return 'part';
    return 'no';
  }
  const orderColors = (text) => COLORS.filter((w) => has(text, w));

  // items: an invoice's line_items. stock: stock_items rows ({product_name, color, size, quantity}).
  // Returns { lines: [{index, name, size, need, matches:[{product,color,size,have,level}], have, level, colorOnOrder}], need, have }
  function matchOrder(items, stock) {
    const rows = (stock || []).filter((r) => Number(r.quantity) > 0 && clean(r.product_name));
    const lines = [];
    (Array.isArray(items) ? items : []).forEach((it, index) => {
      const name = clean(it?.name), desc = clean(it?.description);
      const text = (name + ' ' + desc).toLowerCase();
      const need = Math.max(0, Math.floor(Number(it?.quantity) || 0));
      if (!name || !need || SKIP_LINE.test(name)) return;
      const size = sizeOf(it?.size);
      const lineKind = kindOf(text), lineNums = styleNums(text), lineWords = new Set(nameWords(text)), colorsOnOrder = orderColors(text);
      const matches = [];
      for (const r of rows) {
        const rSize = sizeOf(r.size) || clean(r.size).toUpperCase();
        if (size && rSize !== size) continue;
        const fit = colorFit(r.color, text);
        if (fit === 'no' && colorsOnOrder.length) continue;
        const pText = r.product_name;
        const byStyle = styleNums(pText).some((x) => lineNums.includes(x));
        const pKind = kindOf(pText);
        const sameKind = !!pKind && pKind === lineKind;
        // Product words: every word of the product's own name is on the order line, or every one of
        // the line's own words is in the product name ("Eagles hoodie" fits "Rocky Point Eagles Hoodie",
        // but "Rocky Point Fishing hoodie" doesn't, because "fishing" isn't in it).
        const pWords = nameWords(pText);
        const byWords = pWords.length > 0 && lineWords.size > 0 && (pWords.every((w) => lineWords.has(w)) || [...lineWords].every((w) => pWords.includes(w)));
        const kindOk = sameKind || !pKind || !lineKind;
        const isBlank = (r.inventory_type || 'blanks') === 'blanks';
        let level = '';
        if (byStyle) level = 'exact';
        else if (byWords && kindOk && (fit === 'full' || fit === 'unknown' || !colorsOnOrder.length)) level = 'exact';
        else if (isBlank && sameKind && (fit === 'full' || fit === 'part')) level = 'close';
        if (!level) continue;
        matches.push({ product: clean(r.product_name), color: clean(r.color), size: rSize, have: Number(r.quantity) || 0, level });
      }
      matches.sort((a, b) => (a.level === b.level ? 0 : a.level === 'exact' ? -1 : 1) || b.have - a.have || a.product.localeCompare(b.product) || SIZES.indexOf(a.size) - SIZES.indexOf(b.size));
      const best = matches.length ? matches[0].level : '';
      const have = matches.filter((m) => m.level === best).reduce((n, m) => n + m.have, 0);
      lines.push({ index, name, size, need, matches, have, level: best, colorOnOrder: colorsOnOrder.length > 0 });
    });
    const counted = lines.filter((l) => l.matches.length);
    return {
      lines,
      need: lines.reduce((n, l) => n + l.need, 0),
      have: counted.reduce((n, l) => n + Math.min(l.need, l.have), 0),
      anyExact: lines.some((l) => l.level === 'exact')
    };
  }

  const api = Object.freeze({ SIZES, ADULT, YOUTH, sizeOf, parseCount, matchOrder, kindOf });
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PersenStockMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
