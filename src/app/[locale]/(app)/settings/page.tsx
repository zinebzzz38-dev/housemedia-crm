import { ChevronRight, Languages, MessageSquareText, SunMoon, UserCircle, UserCog, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ComingSoonBadge } from "@/components/empty-state";
import { SubmitButton } from "@/components/form-controls";
import { LanguageSwitcher } from "@/components/language-switcher";
import { PageHeader } from "@/components/page-header";
import { ThemeOptions } from "@/components/theme-control";
import { buttonStyles, inputStyles, Skeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { updateProfile } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title") };
}

const languageNames = { en: "English", ar: "العربية" } as const;

export default async function SettingsPage() {
  const [t, common, locale] = await Promise.all([getTranslations("Settings"), getTranslations("Common"), getLocale()]);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="space-y-4">
        <Suspense fallback={<Skeleton className="h-28 w-full" />}>
          <ProfileAndTeam />
        </Suspense>

        <SettingsCard icon={Languages} title={t("language.title")} description={t("language.description")}>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-slate-500">
              {t("language.current")}:{" "}
              <span className="font-medium text-slate-900">{languageNames[locale as keyof typeof languageNames]}</span>
            </span>
            <LanguageSwitcher />
          </div>
        </SettingsCard>

        <SettingsCard icon={SunMoon} title={t("appearance.title")} description={t("appearance.description")}>
          <div className="w-full sm:w-72">
            <ThemeOptions layout="cards" />
          </div>
        </SettingsCard>

        <SettingsCard icon={MessageSquareText} title={t("templates.title")} description={t("templates.description")}>
          <ComingSoonBadge label={common("comingSoon")} />
        </SettingsCard>
      </div>
    </>
  );
}

async function ProfileAndTeam() {
  const [user, t, common] = await Promise.all([requireActiveUser(), getTranslations("Settings"), getTranslations("Common")]);
  return (
    <>
      <SettingsCard icon={UserCircle} title={t("profile.title")} description={t("profile.description", { email: user.email })}>
        <ActionForm action={updateProfile} className="flex flex-col gap-2 sm:flex-row sm:items-center" messageClassName="sm:max-w-60">
          <label htmlFor="full_name" className="sr-only">{t("profile.name")}</label>
          <input id="full_name" name="full_name" defaultValue={user.fullName} maxLength={200} placeholder={t("profile.name")} className={`${inputStyles} sm:w-56`} />
          <SubmitButton variant="secondary">{common("save")}</SubmitButton>
        </ActionForm>
      </SettingsCard>

      <SettingsCard icon={UserCog} title={t("team.title")} description={user.isAdmin ? t("team.description") : t("team.adminOnly")}>
        {user.isAdmin && (
          <Link href="/settings/team" className={buttonStyles.secondary}>
            {t("team.manage")}
            <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
          </Link>
        )}
      </SettingsCard>
    </>
  );
}

function SettingsCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex gap-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
          <Icon aria-hidden className="size-5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          <p className="mt-0.5 max-w-xl text-sm text-slate-500">{description}</p>
        </div>
      </div>
      {children && <div className="shrink-0 sm:ms-4">{children}</div>}
    </section>
  );
}
