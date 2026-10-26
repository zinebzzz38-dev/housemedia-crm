import { connection } from "next/server";
import { ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { DueLabel } from "@/components/due-label";
import { PageHeader } from "@/components/page-header";
import { Alert, Badge, buttonStyles, EmptyPanel, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { countryName, likePattern, stageTone } from "@/lib/crm";
import { PAGE_SIZE, parseLeadFilters, type LeadFilters as Filters } from "@/lib/lead-filters";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import { todayRange } from "@/lib/time";
import { LeadFilters } from "./lead-filters";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Leads");
  return { title: t("title") };
}

export default async function LeadsPage({ searchParams }: PageProps<"/[locale]/leads">) {
  const t = await getTranslations("Leads");
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Link href="/leads/new" className={buttonStyles.primary}>
            <Plus aria-hidden className="size-4" />
            {t("addLead")}
          </Link>
        }
      />
      <Suspense fallback={<PageSkeleton />}>
        <LeadsResults searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function LeadsResults({ searchParams }: { searchParams: PageProps<"/[locale]/leads">["searchParams"] }) {
  // Uses the current time: render at request time.
  await connection();
  const [, filters, supabase, t, stages, sources, format, locale] = await Promise.all([
    requireActiveUser(),
    searchParams.then(parseLeadFilters),
    createClient(),
    getTranslations("Leads"),
    getTranslations("Pipeline.stages"),
    getTranslations("Leads.sources"),
    getFormatter(),
    getLocale(),
  ]);

  const [team, result] = await Promise.all([getTeam(supabase), queryLeads(supabase, filters)]);
  const owners = team.map((m) => ({ id: m.id, label: personLabel(m) }));
  const now = new Date();

  return (
    <>
      <LeadFilters owners={owners} />
      {result.error ? (
        <Alert>{t("loadError")}</Alert>
      ) : result.rows.length === 0 ? (
        <EmptyPanel
          icon={Users}
          title={hasFilters(filters) ? t("noMatchesTitle") : t("emptyTitle")}
          description={hasFilters(filters) ? t("noMatchesDescription") : t("emptyDescription")}
        >
          {!hasFilters(filters) && (
            <Link href="/leads/new" className={buttonStyles.primary}>
              <Plus aria-hidden className="size-4" />
              {t("addLead")}
            </Link>
          )}
        </EmptyPanel>
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-500" aria-live="polite">
            {t("resultCount", { count: result.count })}
          </p>
          <div className="relative overflow-x-auto rounded-xl border border-slate-200 bg-surface">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.company")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.contact")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.stage")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.owner")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.source")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.lastActivity")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.nextFollowUp")}</th>
                  <th scope="col" className="px-4 py-2.5 text-start">{t("columns.created")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Link href={`/leads/${lead.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {lead.company_name}
                      </Link>
                      <p className="text-xs text-slate-500">
                        {[lead.city, countryName(lead.country_code, locale)].filter(Boolean).join(" · ") || "—"}
                      </p>
                      {lead.archived_at && <Badge>{t("archived")}</Badge>}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-slate-700">{lead.contact_name ?? "—"}</p>
                      <p className="text-xs text-slate-500" dir="ltr">{lead.email ?? lead.phone ?? ""}</p>
                    </td>
                    <td className="px-4 py-3"><Badge tone={stageTone[lead.stage]}>{stages(lead.stage)}</Badge></td>
                    <td className="px-4 py-3 text-slate-700">{personLabel(lead.owner)}</td>
                    <td className="px-4 py-3 text-slate-600">{lead.source ? sources(lead.source) : "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{format.relativeTime(new Date(lead.last_activity_at), now)}</td>
                    <td className="px-4 py-3"><DueLabel iso={lead.next_follow_up_at} now={now} /></td>
                    <td className="px-4 py-3 text-slate-600">{format.dateTime(new Date(lead.created_at), { dateStyle: "medium" })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination filters={filters} total={result.count} />
        </>
      )}
    </>
  );
}

function hasFilters(f: Filters) {
  return Boolean(f.q || f.stage || f.owner || f.source || f.country || f.city || f.service || f.followUp || f.archived);
}

type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

async function queryLeads(supabase: SupabaseServer, f: Filters) {
  let query = supabase
    .from("leads")
    .select(
      "id, company_name, contact_name, email, phone, city, country_code, stage, source, archived_at, last_activity_at, next_follow_up_at, created_at, owner:profiles!leads_owner_id_fkey(full_name, email)",
      { count: "exact" },
    );

  query = f.archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  if (f.q) query = query.ilike("search_text", likePattern(f.q));
  if (f.stage) query = query.eq("stage", f.stage);
  if (f.owner) query = query.eq("owner_id", f.owner);
  if (f.source) query = query.eq("source", f.source);
  if (f.country) query = query.eq("country_code", f.country);
  if (f.city) query = query.ilike("city", likePattern(f.city));
  if (f.service) query = query.contains("services", [f.service]);
  if (f.followUp) {
    const now = new Date();
    const { start, end } = todayRange(now);
    if (f.followUp === "overdue") query = query.lt("next_follow_up_at", now.toISOString());
    if (f.followUp === "today") query = query.gte("next_follow_up_at", start).lt("next_follow_up_at", end);
    if (f.followUp === "upcoming") query = query.gte("next_follow_up_at", now.toISOString());
    if (f.followUp === "none") query = query.is("next_follow_up_at", null);
  }

  if (f.sort === "updated") query = query.order("updated_at", { ascending: false });
  else if (f.sort === "name") query = query.order("company_name", { ascending: true });
  else if (f.sort === "follow_up") query = query.order("next_follow_up_at", { ascending: true, nullsFirst: false });
  else if (f.sort === "stage") query = query.order("stage", { ascending: true });
  query = query.order("created_at", { ascending: false }).order("id");

  const from = (f.page - 1) * PAGE_SIZE;
  const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
  return { rows: data ?? [], count: count ?? 0, error };
}

async function Pagination({ filters, total }: { filters: Filters; total: number }) {
  const t = await getTranslations("Leads");
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;

  const hrefFor = (page: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({
      q: filters.q, stage: filters.stage, owner: filters.owner, source: filters.source, country: filters.country,
      city: filters.city, service: filters.service, followUp: filters.followUp,
      archived: filters.archived ? "1" : null, sort: filters.sort === "created" ? null : filters.sort,
      page: page > 1 ? String(page) : null,
    })) {
      if (value) params.set(key, value);
    }
    const search = params.toString();
    return search ? `/leads?${search}` : "/leads";
  };

  return (
    <nav aria-label={t("pagination")} className="mt-4 flex items-center justify-between text-sm">
      <p className="text-slate-500">{t("pageOf", { page: filters.page, pages })}</p>
      <div className="flex gap-2">
        {filters.page > 1 ? (
          <Link href={hrefFor(filters.page - 1)} className={buttonStyles.secondary}>
            <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
            {t("previous")}
          </Link>
        ) : null}
        {filters.page < pages ? (
          <Link href={hrefFor(filters.page + 1)} className={buttonStyles.secondary}>
            {t("next")}
            <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}
