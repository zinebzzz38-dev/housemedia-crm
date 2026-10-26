import { LogOut } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { signOut } from "@/app/[locale]/(auth)/actions";
import { getCurrentUser } from "@/lib/auth";

export async function UserMenu() {
  const [user, t, roles] = await Promise.all([getCurrentUser(), getTranslations("Auth"), getTranslations("Roles")]);
  if (!user) return null;

  const primaryRole = (["admin", "strategist", "project_manager", "member"] as const).find((r) => user.roles.includes(r)) ?? "member";

  return (
    <div className="flex items-center gap-2">
      <div className="hidden text-end leading-tight sm:block">
        <p className="max-w-40 truncate text-sm font-medium text-slate-900">{user.fullName || user.email}</p>
        <p className="text-xs text-slate-500">{roles(primaryRole)}</p>
      </div>
      <form action={signOut}>
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-surface px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50"
        >
          <LogOut aria-hidden className="size-4 text-slate-500 rtl:rotate-180" />
          <span className="sr-only sm:not-sr-only">{t("signOut")}</span>
        </button>
      </form>
    </div>
  );
}
