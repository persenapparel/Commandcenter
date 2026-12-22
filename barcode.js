'use strict';
/* Persen barcodes (Dec 22, 2026). Code 128 (set B), the kind every USB/Bluetooth scanner and most
   phone scanner apps read. Pure functions: modules() for tests, svg() for labels. No libraries. */
(function (root) {
  // Bar/space widths for values 0-106 (106 = stop, 7 widths). Standard Code 128 table.
  const P = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 ' +
    '123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 ' +
    '111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
    '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 ' +
    '141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 ' +
    '124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 ' +
    '311141 411131 211412 211214 211232 2331112').split(' ');
  const START_B = 104, STOP = 106;
  // Only plain printable letters, digits and - . / space, up to 40 characters.
  const OK = /^[A-Za-z0-9 .\-\/]{1,40}$/;
  function values(text) {
    const s = String(text ?? '');
    if (!OK.test(s)) throw new Error('A barcode can only hold letters, numbers, spaces, - . / (1 to 40).');
    const v = [START_B, ...[...s].map((c) => c.charCodeAt(0) - 32)];
    const check = v.reduce((sum, x, i) => sum + x * (i === 0 ? 1 : i), 0) % 103;
    return [...v, check, STOP];
  }
  // A string of 1 (bar) and 0 (space), one character per module, without quiet zones.
  function modules(text) {
    let out = '';
    for (const val of values(text)) {
      [...P[val]].forEach((w, i) => { out += (i % 2 ? '0' : '1').repeat(Number(w)); });
    }
    return out;
  }
  // An SVG that scales to its box. quiet = blank modules each side (scanners need 10).
  function svg(text, { height = 40, quiet = 10, label = '' } = {}) {
    const m = modules(text), w = m.length + quiet * 2;
    let rects = '', x = 0;
    while (x < m.length) {
      if (m[x] === '1') { let n = 1; while (m[x + n] === '1') n++; rects += `<rect x="${x + quiet}" y="0" width="${n}" height="${height}"/>`; x += n; } else x++;
    }
    const safe = String(label || text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<svg class="pa-barcode" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${safe}" shape-rendering="crispEdges"><rect width="${w}" height="${height}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
  }
  const api = Object.freeze({ modules, svg, values, OK });
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PersenBarcode = api;
})(typeof window !== 'undefined' ? window : globalThis);
