// @ts-nocheck
// Command Center: customer messages after an order moves (Jan 1 2027). SWITCHED OFF and NOT DEPLOYED.
// Logic is in handler.js. Secrets (names only, Luke adds them himself): CUSTOMER_MESSAGES_ENABLED ("true" to
// turn on), RESEND_TRANSACTIONAL_API_KEY and RESEND_RECEIPTS_FROM (already used by owner alerts), and for texts
// TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER (only if Luke picks that texting service).
// Needs supabase/storefront-migrations/20270101_01_customer_messages.sql applied first (not applied).
import { createClient } from "npm:@supabase/supabase-js@2";
import { makeHandler } from "./handler.js";
const url = Deno.env.get("SUPABASE_URL") || "";
const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = url && service ? createClient(url, service, { auth: { persistSession: false } }) : null;
const content = async (key) => { if (!admin) return null; const r = await admin.from("site_content").select("value").eq("key", key).maybeSingle(); return r.data?.value ?? null; };
Deno.serve(makeHandler({
  env: (n) => Deno.env.get(n),
  fetchImpl: fetch,
  userFromAuth: async (auth) => { if (!url || !anon) return null; const c = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } }); const { data } = await c.auth.getUser(); return data?.user || null; },
  isOwner: async (id) => { if (!admin) return false; const r = await admin.from("admin_users").select("user_id").eq("user_id", id).maybeSingle(); return !!r.data; },
  getSetting: async () => { try { return JSON.parse((await content("customer_messages_v1")) || "{}"); } catch { return {}; } },
  getReviewLink: async () => String((await content("v54_google_reviews")) || ""),
  getWebsiteOrder: async (id) => { if (!admin) return null; const r = await admin.from("customer_orders").select("id,customer_phone,sms_consent").eq("id", id).maybeSingle(); return r.data || null; },
  alreadySent: async (action, kind, id) => { if (!admin) return true; const r = await admin.from("cc_customer_messages").select("id").eq("action", action).eq("order_kind", kind).eq("order_id", id).maybeSingle(); if (r.error) return true; return !!r.data; },
  logSent: async (action, kind, id, to) => { if (admin) await admin.from("cc_customer_messages").insert({ action, order_kind: kind, order_id: id, sent_to: to }); },
}));
