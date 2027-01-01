// Customer messages after an order moves (Jan 1 2027, preview branch). SWITCHED OFF and NOT DEPLOYED.
// Two messages, each with its own switch:
//  - review: an email asking for a Google review, when an order is marked picked up.
//  - ready_text: a text that the order is ready, only for website orders where the customer ticked the texts box.
// Nothing is sent unless ALL of these are true:
//  1. the secret CUSTOMER_MESSAGES_ENABLED is "true" (Luke adds it in Supabase himself, never in chat),
//  2. the owner switched that message on in the Command Center (site_content customer_messages_v1),
//  3. the sender is set up: Resend secrets for email, or a texting service's secrets for texts,
//  4. the same message was not already sent for that order (cc_customer_messages, script not applied).
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const goodEmail = (e) => /^[^@\s]{1,64}@[^@\s]{1,189}\.[^@\s]{2,}$/.test(String(e || '').trim());
const goodPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 10 ? '+1' + d : d.length === 11 && d[0] === '1' ? '+' + d : ''; };
const goodReviewLink = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' && /(^|\.)(google\.com|g\.page|goo\.gl)$/i.test(x.hostname) ? x.href : ''; } catch { return ''; } };
const escHtml = (s) => String(s).replace(/[&<>"']/g, (k) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[k]));

export function reviewEmail(name, link, business = 'Soundside Print Co.') {
  const first = clip(String(name || '').split(/\s+/)[0], 40);
  const hi = first ? 'Hi ' + first + ',' : 'Hi,';
  const text = `${hi}\n\nThanks for picking up your order from ${business}. If you have a minute, a quick Google review helps a small Long Island shop more than anything:\n\n${link}\n\nThanks again,\nLuke\n${business}`;
  const html = `<p>${escHtml(hi)}</p><p>Thanks for picking up your order from ${escHtml(business)}. If you have a minute, a quick Google review helps a small Long Island shop more than anything.</p><p><a href="${escHtml(link)}">Leave a Google review</a></p><p>Thanks again,<br>Luke<br>${escHtml(business)}</p>`;
  return { subject: 'Thanks for your order from ' + business, text, html };
}
export function readyText(label, business = 'Soundside Print Co.') {
  return clip(`${business}: your order${label ? ' ' + clip(label, 30) : ''} is ready for pickup. Reply STOP to stop texts.`, 160);
}

export function makeHandler(deps) {
  const { env, userFromAuth, isOwner, getSetting, getReviewLink, getWebsiteOrder, alreadySent, logSent, fetchImpl } = deps;
  return async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'POST only' });
    if (env('CUSTOMER_MESSAGES_ENABLED') !== 'true') return json(200, { enabled: false, message: 'Customer messages are switched off.' });
    const user = await userFromAuth(req.headers.get('Authorization') || '');
    if (!user || !(await isOwner(user.id))) return json(403, { error: 'Owner only' });
    let body; try { body = await req.json(); } catch { return json(400, { error: 'Bad request' }); }
    const action = body.action, kind = clip(body.kind, 20), id = clip(body.id, 64);
    if (!['review', 'ready_text'].includes(action) || !kind || !id) return json(400, { error: 'Bad request' });
    const setting = (await getSetting()) || {};
    if (!(setting[action] && setting[action].enabled === true)) return json(200, { enabled: false, message: 'This message is switched off in the Command Center.' });
    if (await alreadySent(action, kind, id)) return json(200, { enabled: true, sent: false, reason: 'already_sent' });
    try {
      if (action === 'review') {
        const link = goodReviewLink(await getReviewLink());
        if (!link) return json(409, { error: 'Add your Google review link first.' });
        const to = String(body.email || '').trim();
        if (!goodEmail(to)) return json(200, { enabled: true, sent: false, reason: 'no_email' });
        const key = env('RESEND_TRANSACTIONAL_API_KEY'), from = env('RESEND_RECEIPTS_FROM');
        if (!key || !from) return json(409, { error: 'Email sending is not set up.' });
        const m = reviewEmail(body.name, link);
        const r = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'content-type': 'application/json', 'Idempotency-Key': 'review-' + kind + '-' + id }, body: JSON.stringify({ from, to: [to], subject: m.subject, text: m.text, html: m.html }) });
        if (!r.ok) return json(502, { error: 'The email service said no.' });
        await logSent(action, kind, id, to);
        return json(200, { enabled: true, sent: true });
      }
      // ready_text: website orders only, and only when the customer ticked the texts box on that order.
      if (kind !== 'website') return json(200, { enabled: true, sent: false, reason: 'no_consent' });
      const order = await getWebsiteOrder(id);
      if (!order || order.sms_consent !== true) return json(200, { enabled: true, sent: false, reason: 'no_consent' });
      const to = goodPhone(order.customer_phone);
      if (!to) return json(200, { enabled: true, sent: false, reason: 'no_phone' });
      const sid = env('TWILIO_ACCOUNT_SID'), tok = env('TWILIO_AUTH_TOKEN'), from = env('TWILIO_FROM_NUMBER');
      if (!sid || !tok || !from) return json(409, { error: 'Texting is not set up.' });
      const form = new URLSearchParams({ To: to, From: from, Body: readyText(body.label) });
      const r = await fetchImpl('https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json', { method: 'POST', headers: { Authorization: 'Basic ' + btoa(sid + ':' + tok), 'content-type': 'application/x-www-form-urlencoded' }, body: form.toString() });
      if (!r.ok) return json(502, { error: 'The texting service said no.' });
      await logSent(action, kind, id, to.slice(0, -4).replace(/\d/g, '•') + to.slice(-4));
      return json(200, { enabled: true, sent: true });
    } catch (e) { return json(502, { error: clip(e?.message || e, 200) }); }
  };
}
