import { connection } from "next/server";
import { CalendarClock } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { FollowUpItem, type FollowUpRow } from "@/components/follow-up-item";
import { PageHeader } from "@/components/page-header";
import { Alert, Card, EmptyPanel, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { oneOf } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import { todayRange } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("FollowUps");
  return { title: t("title") };
}

const VIEWS = ["open", "overdue", "today", "upcoming", "completed"] as const;
const LIMIT = 100;

export default async function FollowUpsPage({ searchParams }: PageProps<"/[locale]/follow-ups">) {
  const t = await getTranslations("FollowUps");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<PageSkeleton />}>
        <FollowUpsView searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function FollowUpsView({ searchParams }: { searchParams: PageProps<"/[locale]/follow-ups">["searchParams"] }) {
  // Uses the current time: render at request time.
  await connection();
  const [user, params, supabase, t] = await Promise.all([
    requireActiveUser(),
    searchParams,
    createClient(),
    getTranslations("FollowUps"),
  ]);
  const view = oneOf(typeof params.view === "string" ? params.view : null, VIEWS) ?? "open";
  const everyone = params.scope === "all";
  const grouped = params.group === "lead";

  const now = new Date();
  const { start, end } = todayRange(now);
  let query = supabase
    .from("follow_ups")
    .select("*, assignee:profiles!follow_ups_assigned_to_fkey(full_name, email), lead:leads(id, company_name, owner_id)", { count: "exact" });
  if (!everyone) query = query.eq("assigned_to", user.id);
  if (view === "completed") {
    query = query.eq("status", "completed").order("completed_at", { ascending: false });
  } else {
    query = query.in("status", ["pending", "in_progress"]).order("due_at", { ascending: true });
    if (view === "overdue") query = query.lt("due_at", now.toISOString());
    if (view === "today") query = query.gte("due_at", start).lt("due_at", end);
    if (view === "upcoming") query = query.gte("due_at", end);
  }
  const [{ data, count, error }, team] = await Promise.all([query.limit(LIMIT), getTeam(supabase)]);
  const rows = (data ?? []) as FollowUpRow[];
  const activeTeam = team.filter((m) => m.status === "active").map((m) => ({ id: m.id, label: personLabel(m) }));

  const hrefWith = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams();
    const merged = { view: view === "open" ? null : view, scope: everyone ? "all" : null, group: grouped ? "lead" : null, ...changes };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const search = next.toString();
    return search ? `/follow-ups?${search}` : "/follow-ups";
  };

  const canManage = (row: FollowUpRow) =>
    user.isLeadManager || user.isProjectManager || row.lead?.owner_id === user.id || row.created_by === user.id;

  const renderItem = (row: FollowUpRow, showLead: boolean) => (
    <FollowUpItem
      key={row.id}
      item={row}
      now={now}
      canChangeStatus={row.assigned_to === user.id || canManage(row)}
      canManage={canManage(row)}
      team={activeTeam}
      showLead={showLead}
    />
  );

  const groups = new Map<string, { name: string; rows: FollowUpRow[] }>();
  if (grouped) {
    for (const row of rows) {
      const key = row.lead?.id ?? row.lead_id;
      const group = groups.get(key) ?? { name: row.lead?.company_name ?? "—", rows: [] };
      group.rows.push(row);
      groups.set(key, group);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav aria-label={t("viewsLabel")} className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-surface p-1 text-sm">
          {VIEWS.map((v) => (
            <Link key={v} href={hrefWith({ view: v === "open" ? null : v })} aria-current={view === v ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 font-medium ${view === v ? "bg-brand-600 text-on-brand" : "text-slate-600 hover:bg-slate-100"}`}>
              {t(`views.${v}`)}
            </Link>
          ))}
        </nav>
        <nav aria-label={t("scopeLabel")} className="inline-flex rounded-lg border border-slate-200 bg-surface p-1 text-sm">
          <Link href={hrefWith({ scope: null })} aria-current={!everyone ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 font-medium ${!everyone ? "bg-slate-800 text-slate-50 dark:bg-slate-300 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100"}`}>
            {t("scopeMine")}
          </Link>
          <Link href={hrefWith({ scope: "all" })} aria-current={everyone ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 font-medium ${everyone ? "bg-slate-800 text-slate-50 dark:bg-slate-300 dark:text-slate-900" : "text-slate-600 hover:bg-slate-100"}`}>
            {t("scopeAll")}
          </Link>
        </nav>
        <Link href={hrefWith({ group: grouped ? null : "lead" })} className="text-sm font-medium text-brand-700 hover:underline">
          {grouped ? t("ungroup") : t("groupByLead")}
        </Link>
      </div>

      {error ? (
        <Alert>{t("loadError")}</Alert>
      ) : rows.length === 0 ? (
        <EmptyPanel icon={CalendarClock} title={t(`empty.${view}`)} description={t("emptyDescription")} />
      ) : grouped ? (
        <div className="space-y-4">
          {[...groups.entries()].map(([leadId, group]) => (
            <Card key={leadId} title={<Link href={`/leads/${leadId}`} className="hover:text-brand-700 hover:underline">{group.name}</Link>} bodyClassName="px-5 py-1">
              <ul className="divide-y divide-slate-100">{group.rows.map((r) => renderItem(r, false))}</ul>
            </Card>
          ))}
        </div>
      ) : (
        <Card bodyClassName="px-5 py-1">
          <ul className="divide-y divide-slate-100">{rows.map((r) => renderItem(r, true))}</ul>
        </Card>
      )}
      {(count ?? 0) > LIMIT && <p className="mt-3 text-xs text-slate-500">{t("limited", { shown: LIMIT, total: count ?? 0 })}</p>}
    </>
  );
}
