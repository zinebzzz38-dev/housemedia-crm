import { connection } from "next/server";
import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Alert, Badge, buttonStyles, EmptyPanel, inputStyles, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { CLIENT_STATUSES, clientStatusTone, countryName, likePattern } from "@/lib/crm";
import { oneOf } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Clients");
  return { title: t("title") };
}

export default async function ClientsPage({ searchParams }: PageProps<"/[locale]/clients">) {
  const t = await getTranslations("Clients");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<PageSkeleton />}>
        <ClientList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

// Display limit; the list says when it is cut and search finds the rest.
const LIST_LIMIT = 200;

async function ClientList({ searchParams }: { searchParams: PageProps<"/[locale]/clients">["searchParams"] }) {
  await connection();
  const [user, params, supabase, t, locale] = await Promise.all([
    requireActiveUser(),
    searchParams,
    createClient(),
    getTranslations("Clients"),
    getLocale(),
  ]);
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const status = oneOf(typeof params.status === "string" ? params.status : null, CLIENT_STATUSES);
  const archived = params.archived === "1";

  // RLS returns every client to a manager and, from D-2 on, only their clients to a team member.
  let query = supabase.from("clients").select("id, name, city, country_code, status, archived_at, source_lead_id", { count: "exact" }).order("name").limit(LIST_LIMIT);
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (q) query = query.ilike("name", likePattern(q));
  if (status) query = query.eq("status", status);
  const { data, error, count } = await query;
  const rows = data ?? [];

  return (
    <>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <form className="flex flex-1 flex-wrap gap-2" role="search">
          <label htmlFor="client-q" className="sr-only">{t("search")}</label>
          <input id="client-q" name="q" type="search" defaultValue={q} placeholder={t("search")} maxLength={100}
            className={`${inputStyles} min-w-0 flex-1 sm:max-w-xs`} />
          <label htmlFor="client-status" className="sr-only">{t("fields.status")}</label>
          <select id="client-status" name="status" defaultValue={status ?? ""} className={`${inputStyles} w-auto`}>
            <option value="">{t("allStatuses")}</option>
            {CLIENT_STATUSES.map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="archived" value="1" defaultChecked={archived} className="size-4 accent-brand-600" />
            {t("showArchived")}
          </label>
          <button type="submit" className={buttonStyles.secondary}>{t("apply")}</button>
        </form>
        {user.isAdmin && (
          <Link href="/clients/new" className={buttonStyles.primary}>
            <Plus aria-hidden className="size-4" />
            {t("newClient")}
          </Link>
        )}
      </div>

      {error ? (
        <Alert>{t("loadError")}</Alert>
      ) : rows.length === 0 ? (
        <EmptyPanel
          icon={Building2}
          title={q || status || archived ? t("noMatches") : t("emptyTitle")}
          description={user.isAdmin ? t("emptyManager") : t("emptyMember")}
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/clients/${c.id}`} className="block h-full rounded-xl border border-slate-200 bg-surface p-4 hover:border-brand-200">
                <p className="font-medium text-slate-900">{c.name}</p>
                <p className="mt-0.5 text-sm text-slate-500">{[c.city, countryName(c.country_code, locale)].filter(Boolean).join(" · ") || "—"}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  <Badge tone={clientStatusTone[c.status]}>{t(`statuses.${c.status}`)}</Badge>
                  {c.archived_at && <Badge>{t("archived")}</Badge>}
                  {c.source_lead_id && <Badge tone="brand">{t("fromLead")}</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!error && count !== null && count > rows.length && (
        <p className="mt-3 text-xs text-slate-500">{t("truncated", { shown: rows.length, total: count })}</p>
      )}
    </>
  );
}
