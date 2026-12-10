// @ts-nocheck
// Command Center: manage a customer's login account (Dec 10, owner approved).
// Only signed-in owner/staff (admin_users) can call it, and only from the Command Center.
// Actions: status, create (or link the existing account with the same email), send_link
// (password set/reset email, sent only when the owner clicks), update_email, disable, enable.
// Owner/staff accounts can never be changed here.
import { createClient } from "npm:@supabase/supabase-js@2";

const STOREFRONT = "https://persenapparel.com/?auth_callback=1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/;
export const allowedOrigin = (o) => {
  try {
    const u = new URL(String(o || ""));
    if (u.protocol !== "https:") return null;
    return u.host === "admin.persenapparel.com" || u.host === "commandcenter-4yg.pages.dev" ||
      /^[a-z0-9-]+\.commandcenter-4yg\.pages\.dev$/.test(u.host) ? u.origin : null;
  } catch { return null; }
};
const cors = (origin) => ({
  "Access-Control-Allow-Origin": origin || "https://admin.persenapparel.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const reply = (origin, status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });
const view = (u) => u ? ({
  user_id: u.id, email: u.email || "", created_at: u.created_at || null, last_sign_in_at: u.last_sign_in_at || null,
  email_confirmed_at: u.email_confirmed_at || null, disabled: !!(u.banned_until && Date.parse(u.banned_until) > Date.now()),
}) : null;

Deno.serve(async (req) => {
  const origin = allowedOrigin(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return origin ? new Response("ok", { headers: cors(origin) }) : new Response("forbidden", { status: 403 });
  if (!origin) return reply(null, 403, { ok: false, error: "Not allowed from this website." });
  if (req.method !== "POST") return reply(origin, 405, { ok: false, error: "POST only." });
  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) return reply(origin, 503, { ok: false, error: "Account service is not configured." });
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/.test(auth)) return reply(origin, 401, { ok: false, error: "Sign in first." });
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: me } = await asCaller.auth.getUser();
  if (!me?.user) return reply(origin, 401, { ok: false, error: "Sign in first." });
  const { data: staff } = await admin.from("admin_users").select("user_id").eq("user_id", me.user.id).maybeSingle();
  if (!staff) return reply(origin, 403, { ok: false, error: "Owner or staff account required." });

  let body; try { body = await req.json(); } catch { return reply(origin, 400, { ok: false, error: "Bad request." }); }
  const action = String(body?.action || "");
  const contactId = String(body?.contact_id || "");
  if (!UUID.test(contactId)) return reply(origin, 400, { ok: false, error: "Choose a customer." });
  const { data: contact } = await admin.from("customer_contacts").select("id,full_name,email,phone,account_user_id").eq("id", contactId).maybeSingle();
  if (!contact) return reply(origin, 404, { ok: false, error: "Customer not found." });
  const isStaff = async (id) => !!(await admin.from("admin_users").select("user_id").eq("user_id", id).maybeSingle()).data;
  const getUser = async (id) => id ? (await admin.auth.admin.getUserById(id)).data?.user || null : null;

  try {
    if (action === "status") {
      const u = await getUser(contact.account_user_id);
      return reply(origin, 200, { ok: true, account: view(u) });
    }
    if (action === "create") {
      if (contact.account_user_id && await getUser(contact.account_user_id)) return reply(origin, 409, { ok: false, error: "This customer already has an account." });
      const email = String(contact.email || "").trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 200) return reply(origin, 400, { ok: false, error: "Add a valid email to this customer first." });
      const { data: existing } = await admin.from("customer_account_directory").select("user_id").eq("email", email).maybeSingle();
      let userId = existing?.user_id || null, linked = false;
      if (userId) {
        if (await isStaff(userId)) return reply(origin, 409, { ok: false, error: "That email belongs to an owner/staff login. Use a different email." });
        const { data: other } = await admin.from("customer_contacts").select("id").eq("account_user_id", userId).neq("id", contact.id).maybeSingle();
        if (other) return reply(origin, 409, { ok: false, error: "That account is already linked to another customer." });
        linked = true;
      } else {
        const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true,
          user_metadata: { full_name: String(contact.full_name || "").slice(0, 120), phone: String(contact.phone || "").slice(0, 40), created_by_owner: true } });
        if (error) throw error;
        userId = data.user.id;
      }
      const { error: linkError } = await admin.from("customer_contacts").update({ account_user_id: userId, updated_at: new Date().toISOString() }).eq("id", contact.id);
      if (linkError) throw linkError;
      return reply(origin, 200, { ok: true, linked, account: view(await getUser(userId)) });
    }
    const u = await getUser(contact.account_user_id);
    if (!u) return reply(origin, 409, { ok: false, error: "This customer has no account yet. Create one first." });
    if (await isStaff(u.id)) return reply(origin, 409, { ok: false, error: "Owner/staff logins can't be changed here." });
    if (action === "send_link") {
      const { error } = await createClient(url, anon, { auth: { persistSession: false } }).auth.resetPasswordForEmail(u.email, { redirectTo: STOREFRONT });
      if (error) throw error;
      return reply(origin, 200, { ok: true, sent_to: u.email });
    }
    if (action === "update_email") {
      const email = String(body?.email || "").trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 200) return reply(origin, 400, { ok: false, error: "Enter a valid email." });
      const { data: taken } = await admin.from("customer_account_directory").select("user_id").eq("email", email).maybeSingle();
      if (taken && taken.user_id !== u.id) return reply(origin, 409, { ok: false, error: "Another account already uses that email." });
      const { data, error } = await admin.auth.admin.updateUserById(u.id, { email, email_confirm: true });
      if (error) throw error;
      await admin.from("customer_contacts").update({ email, updated_at: new Date().toISOString() }).eq("id", contact.id);
      return reply(origin, 200, { ok: true, account: view(data.user) });
    }
    if (action === "disable" || action === "enable") {
      const { data, error } = await admin.auth.admin.updateUserById(u.id, { ban_duration: action === "disable" ? "876000h" : "none" });
      if (error) throw error;
      return reply(origin, 200, { ok: true, account: view(data.user) });
    }
    return reply(origin, 400, { ok: false, error: "Unknown action." });
  } catch (err) {
    console.error("cc-customer-account", action, err?.message || err);
    return reply(origin, 500, { ok: false, error: "The account service had a problem. Nothing else was changed; try again." });
  }
});
