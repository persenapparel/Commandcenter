import { destinationKey, verifyDestinationRequest } from '../_shared/pos-estimate-destination.mjs';
import { commandCenterEstimate } from '../_shared/showroom-estimate-model.mjs';

const project = 'https://icxeuhkqxxhdkfdappio.supabase.co';
const number = /^(EST|INV)-POS-[A-F0-9]{48}$/;
const columns = 'id,invoice_number,document_type,status,customer_name,customer_email,customer_organization,line_items,subtotal,shipping,tax_amount,discount_type,discount_value,discount_amount,total,public_notes,created_at';

Deno.serve(async req => {
 const reply = (status: number, body: unknown) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
 if (req.method !== 'POST' || !req.headers.has('X-Persen-Signature') || !req.headers.has('X-Persen-Timestamp')) {
  return reply(403, {error: 'Request denied'});
 }
 const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if (Deno.env.get('SUPABASE_URL') !== project || !serviceKey) return reply(503, {error: 'Estimate destination unavailable'});

 try {
  const raw = await req.text();
  if (raw.length > 65000) return reply(413, {error: 'Request too large'});
  const key = await destinationKey(project, serviceKey);
  if (!await verifyDestinationRequest(key, raw, req.headers)) return reply(403, {error: 'Request denied'});
  const body = JSON.parse(raw);
  const base = project + '/rest/v1/business_invoices';
  const headers = {apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json'};
  const dbRequest = (url: string, options: RequestInit) => fetch(url, {...options, redirect: 'error', signal: AbortSignal.timeout(8000)});
  if (body?.action === 'status') {
   const schema = await dbRequest(base + '?limit=0&select=' + columns, {headers});
   return schema.ok ? reply(200, {ready: true}) : reply(503, {error: 'Estimate destination unavailable'});
  }
  if (body?.action !== 'save' || !number.test(body.invoice_number)) return reply(400, {error: 'Invalid estimate request'});
  // INV-POS numbers are register invoices: saved as Draft; the owner approves them with the PIN in Command Center.
  const kind = body.invoice_number.startsWith('INV-') ? 'Invoice' : 'Estimate';
  if ((body.document_kind ?? 'Estimate') !== kind) return reply(400, {error: 'Invalid estimate request'});

  const record = {...commandCenterEstimate(body.estimate), document_type: kind};
  const write = await dbRequest(base + '?on_conflict=invoice_number', {
   method: 'POST',
   headers: {...headers, Prefer: 'resolution=ignore-duplicates,return=minimal'},
   body: JSON.stringify({...record, invoice_number: body.invoice_number}),
  });
  if (!write.ok) throw new Error('Save failed');

  const read = await dbRequest(base + '?invoice_number=eq.' + body.invoice_number + '&select=' + columns, {headers});
  if (!read.ok) throw new Error('Read failed');
  const rows = await read.json();
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('Estimate not confirmed');
  return reply(200, rows[0]);
 } catch {
  return reply(503, {error: 'Estimate destination unavailable'});
 }
});
