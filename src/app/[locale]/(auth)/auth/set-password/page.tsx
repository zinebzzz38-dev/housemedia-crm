import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { SetPasswordForm } from "./set-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth");
  return { title: t("setPasswordTitle") };
}

// Reached from an invitation link (the session was created by /auth/confirm). The proxy requires a session.
export default function SetPasswordPage() {
  const t = useTranslations("Auth");
  return (
    <div className="rounded-xl border border-slate-200 bg-surface p-6 shadow-xs sm:p-8">
      <h1 className="text-xl font-semibold text-slate-900">{t("setPasswordTitle")}</h1>
      <p className="mt-1 text-sm text-slate-500">{t("setPasswordDescription")}</p>
      <SetPasswordForm />
    </div>
  );
}
