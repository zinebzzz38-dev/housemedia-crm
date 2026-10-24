import { connection } from "next/server";
import { Activity, CalendarClock, Handshake, Plus, Rocket } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { DueLabel } from "@/components/due-label";
import { PageHeader } from "@/components/page-header";
import { Alert, buttonStyles, Card, EmptyPanel, Skeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { LEAD_STAGES, stageDot } from "@/lib/crm";
import { createClient } from "@/lib/supabase/server";
import { personLabel } from "@/lib/team";
import { todayRange } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Dashboard");
  const meta = await getTranslations("Metadata");
  // The layout's title template only applies to child routes, so set the full title here.
  return { title: { absolute: `${t("title")} · ${meta("title")}` } };
}

export default async function DashboardPage() {
  const t = await getTranslations("Dashboard");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense
        fallback={
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}
            </div>
            <Skeleton className="h-64" />
          </div>
        }
      >
        <DashboardContent />
      </Suspense>
    </>
  );
}

type Person = { full_name: string; email: string | null } | null;

async function DashboardContent() {
  // Uses the current time: render at request time.
  await connection();
  const [user, supabase, t, stages, format] = await Promise.all([
    requireActiveUser(),
    createClient(),
    getTranslations("Dashboard"),
    getTranslations("Pipeline.stages"),
    getFormatter(),
  ]);

  const now = new Date();
  const { start, end } = todayRange(now);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

  // Every figure is a query run as the signed-in user, so it only counts what RLS lets them see.
  const [activeLeads, newLeads, dueToday, overdue, stageCounts, meetings, myToday, recent] = await Promise.all([
    supabase.from("leads").select("id", { count: "exact", head: true }).is("archived_at", null),
    supabase.from("leads").select("id", { count: "exact", head: true }).gte("created_at", weekAgo),
    supabase.from("follow_ups").select("id", { count: "exact", head: true })
      .eq("assigned_to", user.id).in("status", ["pending", "in_progress"]).gte("due_at", start).lt("due_at", end),
    supabase.from("follow_ups").select("id", { count: "exact", head: true })
      .eq("assigned_to", user.id).in("status", ["pending", "in_progress"]).lt("due_at", now.toISOString()),
    supabase.rpc("lead_stage_counts"),
    supabase.from("follow_ups")
      .select("id, title, due_at, lead:leads(id, company_name), assignee:profiles!follow_ups_assigned_to_fkey(full_name, email)")
      .eq("type", "meeting").in("status", ["pending", "in_progress"]).gte("due_at", now.toISOString()).lt("due_at", weekAhead)
      .order("due_at").limit(5),
    supabase.from("follow_ups")
      .select("id, title, due_at, lead:leads(id, company_name)")
      .eq("assigned_to", user.id).in("status", ["pending", "in_progress"]).lt("due_at", end)
      .order("due_at").limit(8),
    supabase.from("lead_activities")
      .select("id, kind, body, created_at, lead:leads(id, company_name), actor:profiles!lead_activities_actor_id_fkey(full_name, email)")
      .order("created_at", { ascending: false }).limit(8),
  ]);

  const failed = [activeLeads, newLeads, dueToday, overdue, stageCounts, meetings, myToday, recent].some((r) => r.error);
  const totalVisible = (stageCounts.data ?? []).reduce((sum, row) => sum + Number(row.total), 0);

  if (!failed && totalVisible === 0 && (activeLeads.count ?? 0) === 0) {
    return (
      <EmptyPanel icon={Rocket} title={t("onboardingTitle")} description={t("onboardingDescription")}>
        <Link href="/leads/new" className={buttonStyles.primary}>
          <Plus aria-hidden className="size-4" />
          {t("addFirstLead")}
        </Link>
      </EmptyPanel>
    );
  }

  const metrics = [
    { label: t("metrics.activeLeads"), value: activeLeads.count, href: "/leads" },
    { label: t("metrics.newThisWeek"), value: newLeads.count, href: "/leads?sort=created" },
    { label: t("metrics.dueToday"), value: dueToday.count, href: "/follow-ups?view=today" },
    { label: t("metrics.overdue"), value: overdue.count, href: "/follow-ups?view=overdue", alert: (overdue.count ?? 0) > 0 },
  ];
  const maxStage = Math.max(1, ...(stageCounts.data ?? []).map((r) => Number(r.total)));

  return (
    <div className="space-y-6">
      {failed && <Alert>{t("loadError")}</Alert>}
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {metrics.map((m) => (
          <Link key={m.label} href={m.href} className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-brand-200">
            <dt className="text-sm font-medium text-slate-500">{m.label}</dt>
            <dd className={`mt-2 text-3xl font-semibold ${m.alert ? "text-rose-600" : "text-slate-900"}`}>{m.value ?? "—"}</dd>
          </Link>
        ))}
      </dl>
      <p className="-mt-3 text-xs text-slate-500">{t("scopeNote")}</p>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("byStage")}>
          <ul className="space-y-2.5">
            {LEAD_STAGES.map((stage) => {
              const total = Number(stageCounts.data?.find((r) => r.stage === stage)?.total ?? 0);
              return (
                <li key={stage}>
                  <Link href={`/leads?stage=${stage}`} className="group grid grid-cols-[7rem_1fr_2.5rem] items-center gap-3 text-sm">
                    <span className="flex items-center gap-2 text-slate-700 group-hover:text-slate-900">
                      <span aria-hidden className={`size-2 rounded-full ${stageDot[stage]}`} />
                      {stages(stage)}
                    </span>
                    <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <span className={`block h-full rounded-full ${stageDot[stage]}`} style={{ width: `${(total / maxStage) * 100}%` }} />
                    </span>
                    <span className="text-end font-medium text-slate-900 tabular-nums">{total}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title={<span className="inline-flex items-center gap-1.5"><CalendarClock aria-hidden className="size-4 text-slate-400" />{t("todayTitle")}</span>}
          actions={<Link href="/follow-ups" className="text-xs font-medium text-brand-700 hover:underline">{t("viewAll")}</Link>}>
          {(myToday.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">{t("todayEmpty")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(myToday.data ?? []).map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{f.title}</p>
                    {f.lead && <Link href={`/leads/${f.lead.id}`} className="text-xs text-brand-700 hover:underline">{f.lead.company_name}</Link>}
                  </div>
                  <span className="shrink-0 text-xs"><DueLabel iso={f.due_at} now={now} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="inline-flex items-center gap-1.5"><Handshake aria-hidden className="size-4 text-slate-400" />{t("meetingsTitle")}</span>}>
          {(meetings.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">{t("meetingsEmpty")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(meetings.data ?? []).map((m) => (
                <li key={m.id} className="py-2.5 text-sm">
                  <p className="font-medium text-slate-900">{m.title}</p>
                  <p className="text-xs text-slate-500">
                    {format.dateTime(new Date(m.due_at), { dateStyle: "medium", timeStyle: "short" })}
                    {m.lead && <> · <Link href={`/leads/${m.lead.id}`} className="text-brand-700 hover:underline">{m.lead.company_name}</Link></>}
                    {" · "}{personLabel(m.assignee as Person)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={<span className="inline-flex items-center gap-1.5"><Activity aria-hidden className="size-4 text-slate-400" />{t("activityTitle")}</span>}>
          {(recent.data ?? []).length === 0 ? (
            <p className="text-sm text-slate-500">{t("activityEmpty")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {(recent.data ?? []).map((a) => (
                <li key={a.id} className="py-2.5 text-sm">
                  <p className="text-slate-900">
                    <span className="font-medium">{personLabel(a.actor as Person)}</span>{" "}
                    {t(`activityKinds.${a.kind}`)}
                    {a.lead && <> · <Link href={`/leads/${a.lead.id}`} className="text-brand-700 hover:underline">{a.lead.company_name}</Link></>}
                  </p>
                  <p className="text-xs text-slate-400">{format.relativeTime(new Date(a.created_at), now)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
