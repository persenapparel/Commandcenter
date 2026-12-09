// @ts-nocheck
// Persen Apparel: emails the owner when a new quote request or online order arrives.
// Called every 2 minutes by pg_cron (see supabase/storefront-migrations). It only READS the order
// tables and writes to public.owner_order_alerts, so it can never stop an order from saving.
// Needs edge secrets RESEND_TRANSACTIONAL_API_KEY and RESEND_RECEIPTS_FROM (same as the holiday shop).
// Optional OWNER_ALERT_TO (default service@persenapparel.com).

const MAX_ATTEMPTS = 5;
const LOOKBACK_HOURS = 72;

export const escapeHTML = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (x, n) => String(x ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);
const replyTo = (x) => { const v = String(x ?? "").trim(); return v.length <= 200 && /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test(v) ? v : undefined; };
const money = (v) => v == null || v === "" || !Number.isFinite(Number(v)) ? "" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v));

export function buildEmail(source, row, adminUrl) {
  const ref = String(row.id).slice(0, 8).toUpperCase();
  const lines = source === "quote"
    ? [
      ["Customer", row.name], ["Email", row.email], ["Phone", row.contact_phone],
      ["What", row.category], ["Quantity", row.quantity], ["Design", row.design_summary],
      ["Details", String(row.details ?? "").slice(0, 1500)],
    ]
    : [
      ["Customer", row.customer_name], ["Email", row.customer_email], ["Phone", row.customer_phone],
      ["Item", row.limited_item_title || row.title], ["Size", row.item_size], ["Quantity", row.item_quantity],
      ["Subtotal", money(row.item_subtotal)], ["Payment", row.payment_status], ["Fulfillment", row.fulfillment],
      ["Customer notes", String(row.customer_notes ?? "").slice(0, 1500)],
    ];
  const shown = lines.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
  const what = source === "quote" ? clip(row.category, 60) || "Custom request" : clip(row.limited_item_title || row.title, 60) || "Order";
  const who = clip(source === "quote" ? row.name : row.customer_name, 50);
  const subject = (source === "quote" ? "New quote request" : "New order") + ": " + what + (who ? " from " + who : "") + " #" + ref;
  const heading = source === "quote" ? "New quote request" : "New online order";
  const text = heading + " #" + ref + "\n\n" + shown.map(([k, v]) => k + ": " + String(v)).join("\n") +
    "\n\nOpen Command Center to review and print: " + adminUrl + "\n\nPersen Apparel · automatic alert";
  const html = '<div style="font:15px Arial,sans-serif;color:#0c2547;max-width:560px">' +
    "<h2 style=\"margin:0 0 12px\">" + escapeHTML(heading) + " #" + escapeHTML(ref) + "</h2>" +
    '<table style="border-collapse:collapse;width:100%">' +
    shown.map(([k, v]) => '<tr><td style="padding:6px 10px 6px 0;color:#566;vertical-align:top;white-space:nowrap">' + escapeHTML(k) +
      '</td><td style="padding:6px 0;white-space:pre-wrap">' + escapeHTML(v) + "</td></tr>").join("") +
    "</table>" +
    '<p style="margin-top:18px"><a href="' + escapeHTML(adminUrl) + '" style="background:#0c2547;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open Command Center</a></p>' +
    '<p style="color:#789;font-size:12px">Persen Apparel · automatic alert</p></div>';
  const contact = clip(source === "quote" ? (row.contact_phone || row.email) : (row.customer_phone || row.customer_email), 40);
  const sms = clip((source === "quote" ? "Persen: new quote - " : "Persen: new order - ") + what +
    (who ? " from " + who : "") + (contact ? " " + contact : "") + " #" + ref, 150);
  return { subject, text, html, sms };
}

// Email-to-text addresses (e.g. 6315550123@vtext.com). Comma separated; anything else is ignored.
export const textTargets = (raw) => String(raw || "").split(",").map((x) => x.trim().toLowerCase())
  .filter((x) => /^\d{10,11}@[a-z0-9.-]+\.[a-z]{2,}$/.test(x)).slice(0, 3);

export async function makeContext(env, fetchImpl = fetch, now = new Date()) {
  const base = String(env.SUPABASE_URL || "").replace(/\/$/, "");
  const service = env.SUPABASE_SERVICE_ROLE_KEY || "";
  const key = env.RESEND_TRANSACTIONAL_API_KEY || "", from = env.RESEND_RECEIPTS_FROM || "";
  const to = env.OWNER_ALERT_TO || "service@persenapparel.com";
  const adminUrl = env.OWNER_ALERT_ADMIN_URL || "https://admin.persenapparel.com/";
  if (!base.startsWith("https://") || !service) return { status: 503, body: { error: "Database access not configured" } };

  const headers = { apikey: service, authorization: "Bearer " + service, "content-type": "application/json" };
  async function db(path, init = {}) {
    const r = await fetchImpl(base + "/rest/v1" + path, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw Error("Database request failed: " + r.status);
    return r.status === 204 ? [] : r.json();
  }
  return { db, key, from, to, adminUrl, base, now };
}

export async function handle(req, env, fetchImpl = fetch, now = new Date()) {
  const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const ctx = await makeContext(env, fetchImpl, now);
  if (ctx.status) return respond(ctx.body, ctx.status);
  const { db, key, from, to, adminUrl } = ctx;

  const secret = req.headers.get("x-owner-alert-secret") || "";
  if (secret.length < 32) return respond({ error: "Forbidden" }, 403);
  try {
    const ok = await db("/rpc/owner_alert_check_secret", { method: "POST", body: JSON.stringify({ p_secret: secret }) });
    if (ok !== true) return respond({ error: "Forbidden" }, 403);
  } catch { return respond({ error: "Forbidden" }, 403); }

  // Without the email key nothing is claimed, so alerts wait and go out once it is added.
  if (!key || !from) return respond({ error: "Email not configured", waiting: true }, 503);

  const since = encodeURIComponent(new Date(now.getTime() - LOOKBACK_HOURS * 3600e3).toISOString());
  let attempted = 0, sent = 0, failed = 0;
  try {
    const quotes = await db("/quote_requests?select=id,name,email,contact_phone,category,quantity,design_summary,details,created_at&created_at=gte." + since + "&order=created_at.asc&limit=25");
    const orders = await db("/customer_orders?select=id,title,limited_item_title,item_size,item_quantity,item_subtotal,payment_status,fulfillment,customer_name,customer_email,customer_phone,customer_notes,created_at&created_at=gte." + since + "&order=created_at.asc&limit=25");
    const candidates = [...quotes.map((r) => ["quote", r]), ...orders.map((r) => ["order", r])];
    if (!candidates.length) return respond({ attempted, sent, failed });

    const ids = candidates.map(([, r]) => r.id).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    const known = await db("/owner_order_alerts?select=source,source_id,status,attempts&source_id=in.(" + ids.join(",") + ")");
    const state = new Map(known.map((k) => [k.source + ":" + k.source_id, k]));

    for (const [source, row] of candidates) {
      if (!/^[0-9a-f-]{36}$/i.test(row.id)) continue;
      const prior = state.get(source + ":" + row.id);
      let claimed = [];
      if (!prior) {
        claimed = await db("/owner_order_alerts?on_conflict=source,source_id", {
          method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
          body: JSON.stringify({ source, source_id: row.id, status: "sending", attempts: 1 }),
        });
      } else if (prior.status === "failed" && prior.attempts < MAX_ATTEMPTS) {
        claimed = await db("/owner_order_alerts?source=eq." + source + "&source_id=eq." + row.id + "&status=eq.failed&attempts=eq." + prior.attempts, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ status: "sending", attempts: prior.attempts + 1 }),
        });
      }
      if (!Array.isArray(claimed) || claimed.length !== 1) continue;
      attempted++;
      const where = "/owner_order_alerts?source=eq." + source + "&source_id=eq." + row.id + "&status=eq.sending";
      try {
        const mail = buildEmail(source, row, adminUrl);
        const r = await fetchImpl("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: "Bearer " + key, "content-type": "application/json", "Idempotency-Key": "owner-alert-" + source + "-" + row.id },
          body: JSON.stringify({ from, to: [to], reply_to: replyTo(source === "quote" ? row.email : row.customer_email), subject: mail.subject, text: mail.text, html: mail.html }),
          signal: AbortSignal.timeout(12000),
        });
        const out = await r.json().catch(() => ({}));
        if (!r.ok || typeof out.id !== "string") throw Error("Email provider rejected request: " + r.status);
        // Text is a bonus: it never makes the alert count as failed, and is never resent.
        for (const target of textTargets(env.OWNER_ALERT_TEXT_TO)) {
          await fetchImpl("https://api.resend.com/emails", {
            method: "POST",
            headers: { authorization: "Bearer " + key, "content-type": "application/json", "Idempotency-Key": "owner-text-" + source + "-" + row.id + "-" + target },
            body: JSON.stringify({ from, to: [target], subject: "Persen", text: mail.sms }),
            signal: AbortSignal.timeout(12000),
          }).catch(() => {});
        }
        await db(where, { method: "PATCH", body: JSON.stringify({ status: "sent", sent_at: new Date().toISOString(), provider_id: out.id.slice(0, 150), last_error: null }) });
        sent++;
      } catch (err) {
        failed++;
        await db(where, { method: "PATCH", body: JSON.stringify({ status: "failed", last_error: String(err?.message || "Send failed").slice(0, 180) }) }).catch(() => {});
      }
    }
    return respond({ attempted, sent, failed });
  } catch (err) {
    return respond({ error: "Alert check failed", detail: String(err?.message || "Unknown").slice(0, 140), attempted, sent, failed }, 503);
  }
}

if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve((req) => handle(req, Deno.env.toObject()));
}
