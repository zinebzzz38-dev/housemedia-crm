import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ForgotPasswordForm } from "./forgot-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth");
  return { title: t("forgotTitle") };
}

// Public page. The emailed link goes to /auth/confirm (type=recovery), which signs the user in and opens
// /auth/set-password. The link is built by the email template from the Supabase Site URL, never from request headers.
export default function ForgotPasswordPage() {
  const t = useTranslations("Auth");
  return (
    <div className="rounded-xl border border-slate-200 bg-surface p-6 shadow-xs sm:p-8">
      <h1 className="text-xl font-semibold text-slate-900">{t("forgotTitle")}</h1>
      <p className="mt-1 text-sm text-slate-500">{t("forgotDescription")}</p>
      <ForgotPasswordForm />
      <p className="mt-6 border-t border-slate-100 pt-4 text-sm">
        <Link href="/login" className="font-medium text-brand-700 hover:underline">{t("backToSignIn")}</Link>
      </p>
    </div>
  );
}
