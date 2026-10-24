import "server-only";
import { connection } from "next/server";
import { getLocale } from "next-intl/server";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

export type AppRole = Database["public"]["Enums"]["app_role"];
export type AccountStatus = Database["public"]["Enums"]["account_status"];

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  status: AccountStatus;
  roles: AppRole[];
  isAdmin: boolean;
  /** Admin or strategist: sees and manages every lead (mirrors private.is_lead_manager()). */
  isLeadManager: boolean;
  isProjectManager: boolean;
};

// The signed-in user, verified on the server (getClaims validates the JWT) and read once per request.
// Roles and status come from the database, never from the token or user metadata. These flags only shape
// the UI; every read and write is authorized again by RLS.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // Validating the session compares the token's expiry with the current time (Date.now() inside
  // supabase.auth.getClaims), so this can only run at request time, never while prerendering.
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return null;

  const [{ data: profile }, { data: roleRows }] = await Promise.all([
    supabase.from("profiles").select("id, email, full_name, status").eq("id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId),
  ]);
  if (!profile) return null;

  const roles = (roleRows ?? []).map((r) => r.role);
  const active = profile.status === "active";
  return {
    id: profile.id,
    email: profile.email ?? "",
    fullName: profile.full_name,
    status: profile.status,
    roles,
    isAdmin: active && roles.includes("admin"),
    isLeadManager: active && (roles.includes("admin") || roles.includes("strategist")),
    isProjectManager: active && roles.includes("project_manager"),
  };
});

/** For pages and actions inside the CRM: a signed-in, active account, or a redirect. */
export async function requireActiveUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  const locale = await getLocale();
  if (!user) return redirect({ href: "/login", locale });
  if (user.status !== "active") return redirect({ href: "/account", locale });
  return user;
}

export function displayName(person: { full_name?: string | null; email?: string | null } | null | undefined) {
  if (!person) return "—";
  return person.full_name?.trim() || person.email || "—";
}
