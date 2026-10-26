import { Clock, UserX } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { SubmitButton } from "@/components/form-controls";
import { Skeleton } from "@/components/ui";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Account");
  return { title: t("title") };
}

// Where signed-in accounts that are not active land: pending (awaiting activation) or deactivated.
export default function AccountPage() {
  return (
    <Suspense fallback={<Skeleton className="h-48 w-full" />}>
      <AccountStatus />
    </Suspense>
  );
}

async function AccountStatus() {
  const [user, locale, t] = await Promise.all([getCurrentUser(), getLocale(), getTranslations("Account")]);
  // The proxy only lets signed-in sessions reach this page. A session without a profile (or one whose
  // profile cannot be read) has no access: show that here rather than redirecting to /login, which the
  // proxy would send straight back (a redirect loop).
  if (user?.status === "active") return redirect({ href: "/", locale });

  const pending = user?.status === "pending";
  const Icon = pending ? Clock : UserX;
  return (
    <div className="rounded-xl border border-slate-200 bg-surface p-6 text-center shadow-xs sm:p-8">
      <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <Icon aria-hidden className="size-6" />
      </span>
      <h1 className="mt-4 text-lg font-semibold text-slate-900">{pending ? t("pendingTitle") : t("deactivatedTitle")}</h1>
      <p className="mt-2 text-sm text-slate-500">{pending ? t("pendingDescription") : t("deactivatedDescription")}</p>
      {user?.email && <p className="mt-4 text-sm text-slate-600" dir="ltr">{user.email}</p>}
      <form action={signOut} className="mt-6">
        <SubmitButton variant="secondary">{t("signOut")}</SubmitButton>
      </form>
    </div>
  );
}
