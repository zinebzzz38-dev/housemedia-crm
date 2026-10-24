import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv } from "./env";

// Auth admin API client (secret key). Server-only, and used for one thing: sending invitation emails after
// the signed-in admin has created the invitation under RLS. It is never used to read or write CRM tables
// (the secret key has no write access to them anyway).
export function createAuthAdminClient() {
  const { url } = getSupabaseEnv();
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!secretKey) return null;

  return createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }).auth.admin;
}
