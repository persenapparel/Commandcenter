// Register orders: public tracking (order number + phone), customer account linking,
// and the owner's list/update screen in Command Center.
// Accounts (customers and the owner) are verified by the storefront project, like holiday-store.
// Dec 19, 2026: added owner-only GET /sales (every register sale with its tax and refunds) for the Taxes page.
// Everything else is the deployed version 1, unchanged.
const prod = 'https://icxeuhkqxxhdkfdappio.supabase.co';
const prodKey = 'sb_publishable_c1AgR8hkmf4eTVq8uPVy3Q_6DeuExsS';
const db = Deno.env.get('SUPABASE_URL') || '';
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const h = {apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json'};
const NUM = /^PA-[0-9]{4,9}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUS = ['received', 'ready', 'shipped', 'picked_up', 'cancelled'];
const fail = (code: number, message: string) => Object.assign(new Error(message), {code});
const digits = (v: unknown) => String(v ?? '').replace(/[^0-9]/g, '');
const samePhone = (a: unknown, b: unknown) => {const x = digits(a).slice(-10), y = digits(b).slice(-10); return x.length >= 7 && x === y;};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'}});
async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(db + '/rest/v1/' + path, {...init, headers: {...h, ...(init.headers || {})}, redirect: 'error', signal: AbortSignal.timeout(10000)});
  if (!r.ok) throw fail(503, 'Order service temporarily unavailable.');
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
async function hash(v: string) {const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)); return Array.from(new Uint8Array(d), x => x.toString(16).padStart(2, '0')).join('');}
async function limit(part: string) {
  const ok = await rest('rpc/holiday_rate', {method: 'POST', body: JSON.stringify({p_bucket: await hash(service + '|pos-orders|' + part)})});
  if (ok !== true) throw fail(429, 'Too many attempts. Try again in 15 minutes.');
}
async function identity(req: Request, owner = false) {
  const token = req.headers.get('authorization') || '';
  if (!/^Bearer [A-Za-z0-9._~-]{1,8192}$/.test(token)) throw fail(401, 'Please sign in.');
  const a = {apikey: prodKey, Authorization: token};
  const r = await fetch(prod + '/auth/v1/user', {headers: a, signal: AbortSignal.timeout(8000)});
  if (!r.ok) throw fail(401, 'Please sign in again.');
  const u = await r.json();
  if (!u?.id || !u.email || !u.email_confirmed_at || u.is_anonymous) throw fail(403, 'Verify your account email first.');
  if (owner) {
    const x = await fetch(prod + '/rest/v1/admin_users?select=user_id&user_id=eq.' + encodeURIComponent(u.id), {headers: a, signal: AbortSignal.timeout(8000)});
    if (!x.ok || !(await x.json()).some((row: {user_id: string}) => row.user_id === u.id)) throw fail(403, 'Owner access required.');
  }
  return u as {id: string, email: string};
}
async function body(req: Request) {
  if (!req.headers.get('content-type')?.includes('application/json')) throw fail(415, 'Send JSON.');
  const raw = await req.text(); if (raw.length > 8000) throw fail(413, 'Request too large.');
  try {return JSON.parse(raw);} catch {throw fail(400, 'Invalid request.');}
}
// What a customer may see. Never the full phone, email or internal ids.
const view = (o: Record<string, unknown>) => ({
  order_number: o.order_number, created_at: o.created_at, status: o.status, fulfillment: o.fulfillment,
  shipping_cents: o.shipping_cents, total_cents: o.total_cents, carrier: o.carrier ?? null, tracking_number: o.tracking_number ?? null,
  items: (Array.isArray(o.items) ? o.items : []).map((i: Record<string, unknown>) => ({name: i.name, color: i.color || '', size: i.size || '', qty: i.qty, unit_cents: i.unit_cents})),
  linked: !!o.customer_id,
});
// Register sales for the owner's Taxes page: amounts, items and refunds only (no customer email or phone).
async function sales() {
  const [rows, refunds, returns] = await Promise.all([
    rest('pos_sales?select=id,created_at,subtotal_cents,discount_cents,tax_cents,total_cents,payment_method,snapshot&order=created_at.desc&limit=5000'),
    rest('pos_manual_refunds?select=sale_id,amount_cents&limit=5000'),
    rest('pos_merchandise_returns?select=sale_id&limit=5000'),
  ]);
  const refunded = new Map<string, number>();
  for (const f of (refunds || []) as {sale_id: string, amount_cents: number}[]) refunded.set(f.sale_id, (refunded.get(f.sale_id) || 0) + (Number(f.amount_cents) || 0));
  const back = new Set(((returns || []) as {sale_id: string}[]).map(r => r.sale_id));
  return ((rows || []) as Record<string, unknown>[]).map(s => {
    const snap = (s.snapshot && typeof s.snapshot === 'object' ? s.snapshot : {}) as Record<string, unknown>;
    return {
      id: s.id, created_at: s.created_at, subtotal_cents: s.subtotal_cents, discount_cents: s.discount_cents, tax_cents: s.tax_cents, total_cents: s.total_cents,
      payment_method: s.payment_method, refund_cents: refunded.get(String(s.id)) || 0, returned: back.has(String(s.id)),
      items: (Array.isArray(snap.items) ? snap.items : []).map((i: Record<string, unknown>) => ({name: i.name, color: i.color || '', size: i.size || '', qty: i.qty, unit_cents: i.unit_cents, taxable: i.taxable !== false})),
    };
  });
}
async function find(number: unknown, phone: unknown) {
  if (typeof number !== 'string' || !NUM.test(number.trim().toUpperCase())) throw fail(400, 'Enter the order number from your receipt (like PA-1001).');
  const rows = await rest('pos_orders?select=*&order_number=eq.' + encodeURIComponent(number.trim().toUpperCase()));
  const o = Array.isArray(rows) ? rows[0] : null;
  if (!o || !samePhone(o.phone, phone)) throw fail(404, 'No order matches that number and phone.');
  return o;
}
async function execute(req: Request) {
  const path = new URL(req.url).pathname.split('/pos-orders').pop()!.replace(/^\/+|\/+$/g, '');
  if (req.method === 'POST' && path === 'track') {
    const b = await body(req);
    const ip = (req.headers.get('x-forwarded-for') || 'direct').split(',').at(-1)!.trim();
    await limit('track|' + ip);
    return reply(view(await find(b.order_number, b.phone)));
  }
  if (req.method === 'POST' && path === 'link') {
    const u = await identity(req), b = await body(req);
    await limit('link|' + u.id);
    const o = await find(b.order_number, b.phone);
    if (o.customer_id && o.customer_id !== u.id) throw fail(409, 'This order is already saved to another account.');
    if (!o.customer_id) await rest('pos_orders?id=eq.' + o.id + '&customer_id=is.null', {method: 'PATCH', headers: {Prefer: 'return=minimal'}, body: JSON.stringify({customer_id: u.id, updated_at: new Date().toISOString()})});
    return reply({...view(o), linked: true});
  }
  if (req.method === 'GET' && path === 'mine') {
    const u = await identity(req);
    const rows = await rest('pos_orders?select=*&order=created_at.desc&limit=100&customer_id=eq.' + u.id);
    return reply((rows || []).map(view));
  }
  if (req.method === 'GET' && path === 'list') {
    await identity(req, true);
    return reply(await rest('pos_orders?select=id,order_number,created_at,updated_at,status,fulfillment,customer_name,phone,email,address,shipping_cents,total_cents,items,note,carrier,tracking_number,customer_id,sale_id&order=created_at.desc&limit=300'));
  }
  if (req.method === 'GET' && path === 'sales') {
    await identity(req, true);
    return reply(await sales());
  }
  if (req.method === 'POST' && path === 'update') {
    await identity(req, true);
    const b = await body(req);
    if (!UUID.test(b.id || '')) throw fail(400, 'Choose an order.');
    const change: Record<string, unknown> = {updated_at: new Date().toISOString()};
    if (b.status !== undefined) {if (!STATUS.includes(b.status)) throw fail(400, 'Choose a status.'); change.status = b.status;}
    if (b.carrier !== undefined) {if (b.carrier !== null && !['USPS', 'UPS', 'FedEx', 'Other'].includes(b.carrier)) throw fail(400, 'Choose a carrier.'); change.carrier = b.carrier;}
    if (b.tracking_number !== undefined) {
      const t = b.tracking_number === null || b.tracking_number === '' ? null : String(b.tracking_number).trim();
      if (t !== null && !/^[A-Za-z0-9-]{5,64}$/.test(t)) throw fail(400, 'Check the tracking number.'); change.tracking_number = t;
    }
    if (b.note !== undefined) {if (typeof b.note !== 'string' || b.note.length > 300) throw fail(400, 'Note is too long.'); change.note = b.note.trim();}
    const rows = await rest('pos_orders?id=eq.' + b.id, {method: 'PATCH', headers: {Prefer: 'return=representation'}, body: JSON.stringify(change)});
    if (!Array.isArray(rows) || rows.length !== 1) throw fail(404, 'Order not found.');
    return reply(rows[0]);
  }
  throw fail(404, 'Page unavailable.');
}
Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const cors: Record<string, string> = {'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization,content-type,apikey,x-client-info', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'};
  if (/^https:\/\/(?:[a-z0-9-]+\.)*persenapparel\.com$/.test(origin)) cors['Access-Control-Allow-Origin'] = origin;
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
  let res: Response;
  try {res = await execute(req);} catch (e) {const x = e as {code?: number, message?: string}; res = reply({error: x.code ? x.message : 'Order service temporarily unavailable.'}, x.code || 503);}
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
});
