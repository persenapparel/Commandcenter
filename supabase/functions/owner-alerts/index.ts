// @ts-nocheck
// Persen Apparel owner alerts. Runs on the POS / Christmas shop project every 2 minutes (pg_cron).
//  - New Christmas shop order  -> phone alert (ntfy app) (the shop already emails).
//  - New website quote request or online order (storefront project) -> email + phone alert.
// It only READS orders, so it can never block or slow a checkout.
// Uses the email secrets the Christmas shop already has (RESEND_TRANSACTIONAL_API_KEY, RESEND_RECEIPTS_FROM).

const MAX_ATTEMPTS = 5;
const OWNER_EMAIL = "service@persenapparel.com";
// Phone alerts go to the free ntfy app; the private topic name is kept in the database vault.
const NTFY_URL = "https://ntfy.sh/";
const ADMIN_URL = "https://admin.persenapparel.com/";
const STOREFRONT_URL = "https://icxeuhkqxxhdkfdappio.supabase.co";
// Public "publishable" key, the same one the storefront website serves in config.js.
const STOREFRONT_PUBLIC_KEY = "sb_publishable_c1AgR8hkmf4eTVq8uPVy3Q_6DeuExsS";

export const escapeHTML = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (x, n) => String(x ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, n);
const replyTo = (x) => { const v = String(x ?? "").trim(); return v.length <= 200 && /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test(v) ? v : undefined; };
const dollars = (v) => v == null || v === "" || !Number.isFinite(Number(v)) ? "" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const textTargets = (raw) => String(raw || "").split(",").map((x) => x.trim().toLowerCase())
  .filter((x) => /^\d{10,11}@[a-z0-9.-]+\.[a-z]{2,}$/.test(x)).slice(0, 3);

export function buildMessage(source, row) {
  const ref = String(row.id).slice(0, 8).toUpperCase();
  if (source === "christmas") {
    const pay = row.method === "venmo" ? "Venmo" : row.method === "cash" ? "cash" : clip(row.method, 20);
    const sms = clip("Persen: new Christmas order " + ref + " - " + (clip(row.name, 40) || "customer") + ", " +
      dollars(Number(row.total) / 100) + " " + pay + ", " + clip(row.fulfillment, 20) +
      (row.items ? ". " + clip(row.items, 60) : ""), 155);
    return { sms };
  }
  const lines = source === "quote"
    ? [["Customer", row.name], ["Email", row.email], ["Phone", row.contact_phone], ["What", row.category],
      ["Quantity", row.quantity], ["Design", row.design_summary], ["Details", row.details]]
    : [["Customer", row.customer_name], ["Email", row.customer_email], ["Phone", row.customer_phone],
      ["Item", row.limited_item_title || row.title], ["Size", row.item_size], ["Quantity", row.item_quantity],
      ["Subtotal", dollars(row.item_subtotal)], ["Payment", row.payment_status], ["Fulfillment", row.fulfillment],
      ["Customer notes", row.customer_notes]];
  const shown = lines.filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
  const what = source === "quote" ? clip(row.category, 60) || "Custom request" : clip(row.limited_item_title || row.title, 60) || "Order";
  const who = clip(source === "quote" ? row.name : row.customer_name, 50);
  const subject = (source === "quote" ? "New quote request" : "New order") + ": " + what + (who ? " from " + who : "") + " #" + ref;
  const heading = source === "quote" ? "New quote request" : "New online order";
  const text = heading + " #" + ref + "\n\n" + shown.map(([k, v]) => k + ": " + String(v)).join("\n") +
    "\n\nOpen Command Center to review and print: " + ADMIN_URL + "\n\nPersen Apparel · automatic alert";
  const html = '<div style="font:15px Arial,sans-serif;color:#0c2547;max-width:560px">' +
    '<h2 style="margin:0 0 12px">' + escapeHTML(heading) + " #" + escapeHTML(ref) + "</h2>" +
    '<table style="border-collapse:collapse;width:100%">' +
    shown.map(([k, v]) => '<tr><td style="padding:6px 10px 6px 0;color:#566;vertical-align:top;white-space:nowrap">' + escapeHTML(k) +
      '</td><td style="padding:6px 0;white-space:pre-wrap">' + escapeHTML(v) + "</td></tr>").join("") + "</table>" +
    '<p style="margin-top:18px"><a href="' + ADMIN_URL + '" style="background:#0c2547;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Open Command Center</a></p>' +
    '<p style="color:#789;font-size:12px">Persen Apparel · automatic alert</p></div>';
  const sms = clip((source === "quote" ? "Persen: new quote - " : "Persen: new order - ") + what + (who ? " from " + who : "") +
    " #" + ref + ". Details in your email.", 155);
  return { subject, text, html, sms, replyTo: replyTo(source === "quote" ? row.email : row.customer_email) };
}

export async function handle(req, env, fetchImpl = fetch) {
  const respond = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const base = String(env.SUPABASE_URL || "").replace(/\/$/, "");
  const service = env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base.startsWith("https://") || !service) return respond({ error: "Database access not configured" }, 503);
  const headers = { apikey: service, authorization: "Bearer " + service, "content-type": "application/json" };
  async function db(path, init = {}) {
    const r = await fetchImpl(base + "/rest/v1" + path, { ...init, headers: { ...headers, ...(init.headers || {}) }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw Error("Database request failed: " + r.status);
    return r.status === 204 ? [] : r.json();
  }
  const secret = req.headers.get("x-owner-alert-secret") || "";
  if (secret.length < 32) return respond({ error: "Forbidden" }, 403);
  try {
    if (await db("/rpc/owner_alert_check_secret", { method: "POST", body: JSON.stringify({ p_secret: secret }) }) !== true) return respond({ error: "Forbidden" }, 403);
  } catch { return respond({ error: "Forbidden" }, 403); }

  const key = env.RESEND_TRANSACTIONAL_API_KEY || "", from = env.RESEND_RECEIPTS_FROM || "";
  if (!key || !from) return respond({ error: "Email not configured", waiting: true }, 503);
  const emailTo = env.OWNER_ALERT_TO || OWNER_EMAIL;
  const texts = textTargets(env.OWNER_ALERT_TEXT_TO);
  let topic = "";
  try { const t = await db("/rpc/owner_alert_push_topic", { method: "POST", body: "{}" }); if (typeof t === "string" && /^[a-z0-9-]{20,64}$/.test(t)) topic = t; } catch { /* no push */ }
  const push = async (title, message, tags) => {
    const r = await fetchImpl(NTFY_URL + topic, { method: "POST", headers: { Title: title, Tags: tags, Priority: "high" }, body: message, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw Error("Phone alert rejected: " + r.status);
    return "ntfy";
  };
  // Every phone channel (push first, then any email-to-text address); throws only if none worked.
  const phone = async (title, message, tags, idemBase) => {
    let okCount = 0, last = "No phone alert set";
    if (topic) { try { await push(title, message, tags); okCount++; } catch (e) { last = e.message; } }
    for (const t of texts) { try { await send(t, { subject: "Persen", text: message }, idemBase + "-" + t); okCount++; } catch (e) { last = e.message; } }
    if (!okCount) throw Error(last);
    return "phone";
  };
  const send = async (to, payload, idem) => {
    const r = await fetchImpl("https://api.resend.com/emails", {
      method: "POST", headers: { authorization: "Bearer " + key, "content-type": "application/json", "Idempotency-Key": idem },
      body: JSON.stringify({ from, to: [to], ...payload }), signal: AbortSignal.timeout(12000),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || typeof out.id !== "string") throw Error("Email provider rejected request: " + r.status);
    return out.id;
  };

  // One-off test text, only for a caller that passed the secret check.
  const body = await req.json().catch(() => ({}));
  if (body && body.test === true) {
    try {
      await phone("Persen test alert", "New order alerts are working. You'll get one of these for every order.", "white_check_mark", "owner-text-test-" + new Date().toISOString().slice(0, 16));
      return respond({ test: "sent" });
    } catch (e) { return respond({ test: "failed", detail: String(e.message).slice(0, 120) }, 502); }
  }

  const candidates = [], problems = [];
  try { for (const row of await db("/rpc/owner_alerts_recent_christmas", { method: "POST", body: "{}" })) candidates.push(["christmas", row]); }
  catch (e) { problems.push("christmas: " + e.message); }
  try {
    const token = await db("/rpc/owner_alert_storefront_token", { method: "POST", body: "{}" });
    if (typeof token !== "string" || token.length < 32) throw Error("storefront link not set");
    const r = await fetchImpl(STOREFRONT_URL + "/rest/v1/rpc/owner_alert_feed", {
      method: "POST", headers: { apikey: STOREFRONT_PUBLIC_KEY, "content-type": "application/json" },
      body: JSON.stringify({ p_token: token }), signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw Error("storefront feed " + r.status);
    const feed = await r.json();
    for (const row of feed.quotes || []) candidates.push(["quote", row]);
    for (const row of feed.orders || []) candidates.push(["order", row]);
  } catch (e) { problems.push("storefront: " + e.message); }

  let attempted = 0, sent = 0, failed = 0;
  const ids = candidates.map(([, r]) => r.id).filter((id) => UUID.test(id));
  if (ids.length) {
    let known = [];
    try { known = await db("/owner_alerts_log?select=source,source_id,status,attempts&source_id=in.(" + ids.join(",") + ")"); }
    catch (e) { return respond({ error: "Alert log unavailable", problems: [...problems, e.message] }, 503); }
    const state = new Map(known.map((k) => [k.source + ":" + k.source_id, k]));
    for (const [source, row] of candidates) {
      if (!UUID.test(row.id)) continue;
      const prior = state.get(source + ":" + row.id);
      let claimed = [];
      try {
        if (!prior) claimed = await db("/owner_alerts_log?on_conflict=source,source_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: JSON.stringify({ source, source_id: row.id, status: "sending", attempts: 1 }) });
        else if (prior.status === "failed" && prior.attempts < MAX_ATTEMPTS) claimed = await db("/owner_alerts_log?source=eq." + source + "&source_id=eq." + row.id + "&status=eq.failed&attempts=eq." + prior.attempts, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "sending", attempts: prior.attempts + 1 }) });
      } catch { continue; }
      if (!Array.isArray(claimed) || claimed.length !== 1) continue;
      attempted++;
      const where = "/owner_alerts_log?source=eq." + source + "&source_id=eq." + row.id + "&status=eq.sending";
      try {
        const m = buildMessage(source, row);
        let providerId = "";
        if (source === "christmas") {
          // The phone alert is the only new channel here, so it must succeed (retries otherwise).
          providerId = await phone("New Christmas order", m.sms, "christmas_tree", "owner-text-" + source + "-" + row.id);
        } else {
          providerId = await send(emailTo, { subject: m.subject, text: m.text, html: m.html, reply_to: m.replyTo }, "owner-alert-" + source + "-" + row.id);
          await phone(source === "quote" ? "New quote request" : "New order", m.sms, "shopping_bags", "owner-text-" + source + "-" + row.id).catch(() => {});
        }
        await db(where, { method: "PATCH", body: JSON.stringify({ status: "sent", sent_at: new Date().toISOString(), provider_id: providerId.slice(0, 150), last_error: null }) });
        sent++;
      } catch (err) {
        failed++;
        await db(where, { method: "PATCH", body: JSON.stringify({ status: "failed", last_error: String(err?.message || "Send failed").slice(0, 180) }) }).catch(() => {});
      }
    }
  }
  return respond({ attempted, sent, failed, problems });
}

if (typeof Deno !== "undefined" && Deno.serve) {
  Deno.serve((req) => handle(req, Deno.env.toObject()));
}
