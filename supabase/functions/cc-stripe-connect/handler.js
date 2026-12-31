// Stripe Connect for web design clients (Dec 31 2026, preview branch). SWITCHED OFF and NOT DEPLOYED.
// It stays off until BOTH: the secret STRIPE_CONNECT_ENABLED is "true" and STRIPE_SECRET_KEY is set
// (Luke adds both himself in Supabase, never in chat). While off it answers {enabled:false} and calls
// nothing. Standard accounts only: each client owns their own Stripe account and money goes straight
// to them. No platform fee is set anywhere (application_fee is never sent).
export const STRIPE_API = 'https://api.stripe.com/v1';
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const form = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(String(v))).join('&');

export function makeHandler(deps) {
  const { env, userFromAuth, isOwner, getClient, saveClient, fetchImpl } = deps;
  const on = () => env('STRIPE_CONNECT_ENABLED') === 'true' && !!env('STRIPE_SECRET_KEY');
  async function stripe(path, body, account) {
    const headers = { Authorization: 'Bearer ' + env('STRIPE_SECRET_KEY'), 'content-type': 'application/x-www-form-urlencoded' };
    if (account) headers['Stripe-Account'] = account;
    const r = await fetchImpl(STRIPE_API + path, { method: body ? 'POST' : 'GET', headers, body: body ? form(body) : undefined });
    const data = await r.json();
    if (!r.ok) throw new Error(data?.error?.message || 'Stripe error');
    return data;
  }
  return async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'POST only' });
    if (!on()) return json(200, { enabled: false, message: 'Stripe Connect is switched off.' });
    const user = await userFromAuth(req.headers.get('Authorization') || '');
    if (!user || !(await isOwner(user.id))) return json(403, { error: 'Owner only' });
    let body; try { body = await req.json(); } catch { return json(400, { error: 'Bad request' }); }
    const client = body.client_id ? await getClient(String(body.client_id)) : null;
    if (!client) return json(404, { error: 'Client not found' });
    const site = env('CC_SITE_URL') || 'https://admin.persenapparel.com';
    try {
      if (body.action === 'onboard') {
        let acct = client.stripe_account_id;
        if (!acct) { acct = (await stripe('/accounts', { type: 'standard', email: client.contact_email || undefined, 'business_profile[name]': client.business_name || undefined })).id; await saveClient(client.id, { stripe_account_id: acct }); }
        const link = await stripe('/account_links', { account: acct, refresh_url: site + '/#/client-payments', return_url: site + '/#/client-payments', type: 'account_onboarding' });
        return json(200, { enabled: true, url: link.url });
      }
      if (body.action === 'status') {
        if (!client.stripe_account_id) return json(200, { enabled: true, connected: false });
        const a = await stripe('/accounts/' + encodeURIComponent(client.stripe_account_id));
        await saveClient(client.id, { charges_enabled: !!a.charges_enabled });
        return json(200, { enabled: true, connected: true, charges_enabled: !!a.charges_enabled });
      }
      if (body.action === 'checkout') {
        const cents = Math.round(Number(body.amount_cents));
        if (!client.stripe_account_id || !client.charges_enabled) return json(409, { error: 'This client has not finished Stripe sign-up.' });
        if (!Number.isFinite(cents) || cents < 50 || cents > 10000000) return json(400, { error: 'Bad amount' });
        const s = await stripe('/checkout/sessions', { mode: 'payment', 'line_items[0][quantity]': 1, 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][unit_amount]': cents, 'line_items[0][price_data][product_data][name]': String(body.description || 'Payment').slice(0, 120), success_url: String(body.success_url || site), cancel_url: String(body.cancel_url || site) }, client.stripe_account_id);
        return json(200, { enabled: true, url: s.url });
      }
      return json(400, { error: 'Unknown action' });
    } catch (e) { return json(502, { error: String(e.message || e).slice(0, 200) }); }
  };
}
