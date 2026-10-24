"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { requireActiveUser } from "@/lib/auth";
import { APP_ROLES } from "@/lib/crm";
import { dbErrorKey } from "@/lib/db-errors";
import { type ActionState, EMAIL_PATTERN, oneOf, text, UUID_PATTERN } from "@/lib/forms";
import { createAuthAdminClient } from "@/lib/supabase/admin";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

// Account administration. Every write goes through the signed-in admin's session, so RLS and the account
// guards (admin-only, last-admin protection, no return to pending) decide. The secret key is used for one
// step only: asking the Auth server to send the invitation email, after the database accepted the invitation.

async function siteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function inviteMember(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireActiveUser();
  if (!user.isAdmin) return { error: "notAllowed" };

  const email = text(form, "email", 320)?.toLowerCase() ?? "";
  const role = oneOf(text(form, "role"), APP_ROLES) ?? "member";
  if (!EMAIL_PATTERN.test(email)) return { fieldErrors: { email: "emailInvalid" } };

  const supabase = await createClient();

  // An existing active or deactivated account is managed below, not re-invited. A pending account (invited
  // earlier, never accepted) can be invited again.
  const { data: existing } = await supabase.from("profiles").select("status").eq("email", email).maybeSingle();
  if (existing && existing.status !== "pending") return { error: "accountExists" };

  const { data: open } = await supabase
    .from("account_invitations")
    .select("id, expires_at")
    .eq("email", email)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .maybeSingle();
  if (open) {
    if (new Date(open.expires_at) > new Date()) return { error: "invitationExists" };
    // An expired invitation still blocks a new one until it is revoked.
    const { error } = await supabase.from("account_invitations").update({ revoked_at: new Date().toISOString() }).eq("id", open.id);
    if (error) return { error: dbErrorKey(error) };
  }

  // invited_by is stamped by the database; it also refuses anyone who is not an active admin.
  const { data: invitation, error } = await supabase
    .from("account_invitations")
    // invited_by has no client privilege (the guard sets it), so it is left out of the row.
    .insert({ email, invited_role: role } as Omit<TablesInsert<"account_invitations">, "invited_by"> as TablesInsert<"account_invitations">)
    .select("id")
    .single();
  if (error || !invitation) return { error: dbErrorKey(error) };

  const authAdmin = createAuthAdminClient();
  const revoke = () =>
    supabase.from("account_invitations").update({ revoked_at: new Date().toISOString() }).eq("id", invitation.id);
  if (!authAdmin) {
    await revoke();
    return { error: "inviteEmailUnavailable" };
  }

  const locale = await getLocale();
  const { error: inviteError } = await authAdmin.inviteUserByEmail(email, {
    redirectTo: `${await siteOrigin()}/${locale}/auth/confirm`,
  });
  if (inviteError) {
    await revoke();
    if (inviteError.code === "email_exists" || inviteError.status === 422) return { error: "accountExists" };
    if (inviteError.status === 429) return { error: "emailRateLimited" };
    return { error: "inviteFailed" };
  }

  refresh();
  return { ok: true, message: "invitationSent" };
}

export async function revokeInvitation(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const id = text(form, "invitation_id", 36);
  if (!id || !UUID_PATTERN.test(id)) return { error: "invalidInput" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("account_invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "invitationRevoked" };
}

export async function setRole(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const userId = text(form, "user_id", 36);
  const role = oneOf(text(form, "role"), APP_ROLES);
  const enabled = form.get("enabled") === "1";
  if (!userId || !UUID_PATTERN.test(userId) || !role || role === "member") return { error: "invalidInput" };

  const supabase = await createClient();
  if (enabled) {
    // granted_by is stamped by the database from the session.
    const { error } = await supabase.from("user_roles").insert({ user_id: userId, role });
    if (error) return { error: dbErrorKey(error) };
  } else {
    const { data, error } = await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", role).select("role");
    if (error) return { error: dbErrorKey(error) };
    if (!data?.length) return { error: "notAllowed" };
  }
  refresh();
  return { ok: true, message: "rolesUpdated" };
}

export async function setAccountStatus(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const userId = text(form, "user_id", 36);
  const status = oneOf(text(form, "status"), ["active", "deactivated"] as const);
  if (!userId || !UUID_PATTERN.test(userId) || !status) return { error: "invalidInput" };

  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update({ status }).eq("id", userId).select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: status === "active" ? "accountActivated" : "accountDeactivated" };
}
