// @ts-nocheck
// Command Center: Stripe Connect for web design clients (Dec 31). SWITCHED OFF and NOT DEPLOYED.
// Logic is in handler.js. Secrets (names only, Luke adds them himself): STRIPE_CONNECT_ENABLED ("true"
// to turn on), STRIPE_SECRET_KEY, CC_SITE_URL (optional). Needs supabase/storefront-migrations/
// 20261231_01_web_clients_connect.sql applied first (not applied).
import { createClient } from "npm:@supabase/supabase-js@2";
import { makeHandler } from "./handler.js";
const url = Deno.env.get("SUPABASE_URL") || "";
const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = url && service ? createClient(url, service, { auth: { persistSession: false } }) : null;
Deno.serve(makeHandler({
  env: (n) => Deno.env.get(n),
  fetchImpl: fetch,
  userFromAuth: async (auth) => { if (!url || !anon) return null; const c = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } }); const { data } = await c.auth.getUser(); return data?.user || null; },
  isOwner: async (id) => { if (!admin) return false; const r = await admin.from("admin_users").select("user_id").eq("user_id", id).maybeSingle(); return !!r.data; },
  getClient: async (id) => { if (!admin) return null; const r = await admin.from("cc_web_clients").select("*").eq("id", id).maybeSingle(); return r.data || null; },
  saveClient: async (id, patch) => { if (admin) await admin.from("cc_web_clients").update(patch).eq("id", id); },
}));
