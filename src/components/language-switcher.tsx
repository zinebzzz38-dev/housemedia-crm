"use client";

import { Languages } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";

const buttonClass =
  "inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-surface px-3 py-1.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60";

// The current pathname is request data on dynamic routes, so the working button streams in behind a
// boundary; the fallback looks the same but is disabled until then.
export function LanguageSwitcher() {
  return (
    <Suspense fallback={<SwitcherButton disabled />}>
      <ActiveSwitcher />
    </Suspense>
  );
}

function ActiveSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const nextLocale = locale === "en" ? "ar" : "en";

  return (
    <SwitcherButton
      disabled={isPending}
      onClick={() => startTransition(() => router.replace(pathname, { locale: nextLocale }))}
    />
  );
}

function SwitcherButton({ disabled, onClick }: { disabled?: boolean; onClick?: () => void }) {
  const t = useTranslations("Language");
  const locale = useLocale();
  return (
    <button
      type="button"
      lang={locale === "en" ? "ar" : "en"}
      aria-label={t("switchToLabel")}
      disabled={disabled}
      onClick={onClick}
      className={buttonClass}
    >
      <Languages aria-hidden className="size-4 text-slate-500" />
      {t("switchTo")}
    </button>
  );
}
