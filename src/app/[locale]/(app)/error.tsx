"use client";

import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { buttonStyles } from "@/components/ui";
import { Link } from "@/i18n/navigation";

// Unexpected failures inside the CRM (for example the database is unreachable). In production the message is a
// generic one; the digest matches the server log entry, so it is shown as a reference to quote.
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("ErrorPage");
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-center py-20 text-center">
      <AlertTriangle aria-hidden className="size-8 text-amber-500" />
      <h1 className="mt-3 text-2xl font-semibold text-slate-900">{t("title")}</h1>
      <p className="mt-2 max-w-md text-sm text-slate-500">{t("description")}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => retry()} className={buttonStyles.primary}>{t("retry")}</button>
        <Link href="/" className={buttonStyles.secondary}>{t("home")}</Link>
      </div>
      {digest && <p className="mt-4 text-xs text-slate-500" dir="ltr">{t("reference", { digest })}</p>}
    </div>
  );
}
