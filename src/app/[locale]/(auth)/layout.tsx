import { useTranslations } from "next-intl";
import { HouseMediaLogo } from "@/components/house-media-logo";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeMenu } from "@/components/theme-control";

// Sign-in, password reset, invitation and account-status pages: no CRM navigation. The full logo (monogram and
// wordmark) introduces every page here, so the header only holds the theme and language controls.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = useTranslations("Brand");
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 items-center justify-end gap-2 border-b border-slate-200 bg-surface px-4 sm:px-6">
        <ThemeMenu />
        <LanguageSwitcher />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <div className="mb-6 flex flex-col items-center gap-2" dir="ltr">
            <HouseMediaLogo variant="full" className="h-24 sm:h-28" />
            <span className="text-sm font-medium tracking-wide text-slate-500">{t("product")}</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
