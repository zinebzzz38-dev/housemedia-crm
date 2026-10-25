"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { EMAIL_PATTERN, type ActionState, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

// Only same-site, locale-relative paths are accepted as a post-login destination.
function safeNext(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  return value;
}

export async function signIn(_prev: ActionState, form: FormData): Promise<ActionState> {
  const email = text(form, "email", 320)?.toLowerCase() ?? "";
  const password = typeof form.get("password") === "string" ? (form.get("password") as string) : "";

  const fieldErrors: Record<string, string> = {};
  if (!EMAIL_PATTERN.test(email)) fieldErrors.email = "emailInvalid";
  if (!password) fieldErrors.password = "required";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // Never echo the password or the raw Auth error.
    if (error.code === "invalid_credentials") return { error: "invalidCredentials" };
    if (error.code === "email_not_confirmed") return { error: "emailNotConfirmed" };
    if (error.status === 429) return { error: "rateLimited" };
    return { error: "signInFailed" };
  }

  const locale = await getLocale();
  return redirect({ href: safeNext(text(form, "next", 500)), locale });
}

// The answer is the same whether or not an account exists for the address, so the form cannot be used to
// discover team members. Supabase Auth rate-limits the emails.
export async function requestPasswordReset(_prev: ActionState, form: FormData): Promise<ActionState> {
  const email = text(form, "email", 320)?.toLowerCase() ?? "";
  if (!EMAIL_PATTERN.test(email)) return { fieldErrors: { email: "emailInvalid" } };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error?.status === 429) return { error: "rateLimited" };
  return { ok: true, message: "resetLinkSent" };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const locale = await getLocale();
  return redirect({ href: "/login", locale });
}

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{10,72}$/;

export async function setPassword(_prev: ActionState, form: FormData): Promise<ActionState> {
  const password = typeof form.get("password") === "string" ? (form.get("password") as string) : "";
  const confirm = typeof form.get("confirm") === "string" ? (form.get("confirm") as string) : "";

  if (!PASSWORD_RULE.test(password)) return { fieldErrors: { password: "passwordRules" } };
  if (password !== confirm) return { fieldErrors: { confirm: "passwordMismatch" } };

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return { error: "sessionExpired" };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "weak_password") return { fieldErrors: { password: "passwordRules" } };
    if (error.code === "same_password") return { fieldErrors: { password: "samePassword" } };
    if (error.code === "reauthentication_needed") return { error: "reauthNeeded" };
    return { error: "generic" };
  }

  const locale = await getLocale();
  return redirect({ href: "/", locale });
}
