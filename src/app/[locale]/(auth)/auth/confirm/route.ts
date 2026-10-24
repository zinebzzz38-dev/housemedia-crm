import type { EmailOtpType } from "@supabase/supabase-js";
import { hasLocale } from "next-intl";
import { type NextRequest, NextResponse } from "next/server";
import { routing } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";

const ALLOWED_TYPES: EmailOtpType[] = ["invite", "recovery", "email"];

// Landing point of invitation (and future password-reset) emails. Verifying the token confirms the email;
// for an invitation, the database then activates the account only if an open, unexpired invitation from an
// active admin exists (trigger on auth.users). Submitting this link is never enough by itself.
export async function GET(request: NextRequest, { params }: RouteContext<"/[locale]/auth/confirm">) {
  const { locale: requested } = await params;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type") as EmailOtpType | null;

  if (tokenHash && type && ALLOWED_TYPES.includes(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      const next = type === "email" ? `/${locale}` : `/${locale}/auth/set-password`;
      return NextResponse.redirect(new URL(next, request.url));
    }
  }
  return NextResponse.redirect(new URL(`/${locale}/login?error=link`, request.url));
}
