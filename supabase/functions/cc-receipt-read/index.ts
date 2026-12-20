// @ts-nocheck
// Command Center: read a receipt photo with AI (makeover phase 1, Dec 20). NOT DEPLOYED.
// The logic and its rules are in handler.js; this file only connects the real services.
// Secrets it needs (names only): SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (all set
// by Supabase), ANTHROPIC_API_KEY (optional: without it the function answers configured:false and
// nothing is sent to any AI service), RECEIPT_MODEL (optional, default claude-opus-5-5).
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";
import { BUCKET, makeHandler } from "./handler.js";

const url = Deno.env.get("SUPABASE_URL") || "";
const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = url && service ? createClient(url, service, { auth: { persistSession: false } }) : null;
let claude = null;

const nyToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

Deno.serve(makeHandler({
  env: (name) => Deno.env.get(name),
  today: nyToday,
  userFromAuth: async (auth) => {
    if (!url || !anon) return null;
    const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data } = await asCaller.auth.getUser();
    return data?.user || null;
  },
  mayKeepBooks: async (id) => {
    if (!admin) return false;
    const owner = await admin.from("admin_users").select("user_id").eq("user_id", id).maybeSingle();
    if (owner.data) return true;
    const books = await admin.from("cc_bookkeepers").select("user_id").eq("user_id", id).maybeSingle();
    return !!books.data;
  },
  download: async (path) => {
    if (!admin) return null;
    const { data, error } = await admin.storage.from(BUCKET).download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  },
  callClaude: async (request) => {
    claude ??= new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY"), timeout: 60_000 });
    return claude.beta.messages.create(request);
  },
}));
