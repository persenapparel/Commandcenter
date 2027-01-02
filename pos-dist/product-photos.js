/* Product photos on the register's quick tiles. Uses the same public photos as the online Christmas shop
   (holiday-store catalog + media). Read-only: no sign-in token, no customer data, no writes.
   Each photo is downloaded once and kept in memory for this tab, so redrawing the cart costs nothing.
   If anything fails (offline, outside the season, other origin), tiles keep their emoji icons. */
(() => {
'use strict';
const byStock = new Map();   // stock id -> photo key
const blobs = new Map();     // photo key -> object URL
let started = false; const listeners = [];
const KEY = /^[a-z0-9-]{1,70}$/;
function base() {
  const url = window.PERSEN_CONFIG?.supabaseUrl;
  return typeof url === 'string' && /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ? url + '/functions/v1/holiday-store' : null;
}
async function get(url, ms) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: ctl.signal }); if (!r.ok) throw Error('HTTP ' + r.status); return r; }
  finally { clearTimeout(timer); }
}
async function load() {
  if (started) return; started = true;
  const b = base(); if (!b) return;
  try {
    const list = await (await get(b + '/catalog', 8000)).json();
    if (!Array.isArray(list)) return;
    for (const v of list.slice(0, 500)) if (v && typeof v.id === 'string' && KEY.test(v.photo || '')) byStock.set(v.id, v.photo);
    const keys = [...new Set(byStock.values())].slice(0, 40);
    await Promise.all(keys.map(async (k) => {
      try {
        const r = await get(b + '/media/' + k, 10000);
        const type = r.headers.get('content-type') || '';
        if (!/^image\/(webp|jpeg|png)$/.test(type)) return;
        const blob = await r.blob(); if (blob.size > 0 && blob.size < 3e6) blobs.set(k, URL.createObjectURL(blob));
      } catch (_) { /* keep the icon */ }
    }));
  } catch (_) { return; }
  if (blobs.size) for (const fn of listeners) { try { fn(); } catch (_) { /* never break the register */ } }
}
// Photo for a product group: the first variant (in the given order) that has one.
function photoFor(stockIds) { for (const id of stockIds || []) { const k = byStock.get(id); if (k && blobs.has(k)) return blobs.get(k); } return null; }
function onReady(fn) { if (typeof fn === 'function') listeners.push(fn); }
window.PersenPOSPhotos = Object.freeze({ load, photoFor, onReady });
})();
