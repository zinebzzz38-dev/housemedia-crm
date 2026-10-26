import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Auth");
  return { title: t("signInTitle") };
}

export default function LoginPage() {
  const t = useTranslations("Auth");
  return (
    <div className="rounded-xl border border-slate-200 bg-surface p-6 shadow-xs sm:p-8">
      <h1 className="text-xl font-semibold text-slate-900">{t("signInTitle")}</h1>
      <p className="mt-1 text-sm text-slate-500">{t("signInDescription")}</p>
      <Suspense>
        <LoginForm />
      </Suspense>
      <p className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500">{t("noSignUp")}</p>
    </div>
  );
}
