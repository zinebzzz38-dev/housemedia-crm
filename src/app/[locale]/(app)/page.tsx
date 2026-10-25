import { connection } from "next/server";
import { AlertOctagon, CalendarClock, ClipboardList, Inbox, PackageCheck } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { DueLabel } from "@/components/due-label";
import { PageHeader } from "@/components/page-header";
import { Alert, Badge, Card, Skeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { dateOnly, OPEN_TASK_STATUSES, type TaskStatus, taskStatusTone } from "@/lib/delivery";
import { createClient } from "@/lib/supabase/server";
import { personLabel } from "@/lib/team";
import { todayRange } from "@/lib/time";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("MyWork");
  const meta = await getTranslations("Metadata");
  // The layout's title template only applies to child routes, so set the full title here.
  return { title: { absolute: `${t("title")} · ${meta("title")}` } };
}

export default async function MyWorkPage() {
  const t = await getTranslations("MyWork");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense
        fallback={
          <div className="space-y-6">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        }
      >
        <MyWorkContent />
      </Suspense>
    </>
  );
}

type Person = { full_name: string; email: string | null } | null;
type TaskRow = {
  id: string;
  title: string;
  status: TaskStatus;
  due_date: string | null;
  blocked_reason: string | null;
  changes_source: "internal" | "client" | null;
  assignee: Person;
  project: { id: string; name: string; client: { id: string; name: string } | null } | null;
};

const TASK_COLUMNS = `id, title, status, due_date, blocked_reason, changes_source,
  assignee:profiles!tasks_assigned_to_fkey(full_name, email),
  project:projects(id, name, client:clients(id, name))`;

// Display limits (design 08 §8). The headings show the true totals, and a note says when a list is cut.
const MY_TASKS_LIMIT = 200;
const QUEUE_LIMIT = 50;

const GROUPS = ["overdue", "blocked", "changesRequested", "dueThisWeek", "later"] as const;
type Group = (typeof GROUPS)[number];

/** Each task goes in the first group that applies, in the order of design 08 §8. Dates are Asia/Riyadh days. */
function groupOf(task: TaskRow, today: string, weekEnd: string): Group {
  if (task.due_date && task.due_date < today) return "overdue";
  if (task.blocked_reason) return "blocked";
  if (task.status === "changes_requested") return "changesRequested";
  if (task.due_date && task.due_date <= weekEnd) return "dueThisWeek";
  return "later";
}

function addDays(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function MyWorkContent() {
  // Uses the current time: render at request time.
  await connection();
  const [user, supabase, t] = await Promise.all([requireActiveUser(), createClient(), getTranslations("MyWork")]);

  const now = new Date();
  const today = todayRange(now).start.slice(0, 10);
  const weekEnd = addDays(today, 6);

  // Every list is a query run as the signed-in user; RLS decides what they can see.
  const [mine, review, ready, followUps] = await Promise.all([
    supabase.from("tasks").select(TASK_COLUMNS, { count: "exact" }).eq("assigned_to", user.id).in("status", OPEN_TASK_STATUSES)
      .order("due_date", { ascending: true, nullsFirst: false }).order("created_at").limit(MY_TASKS_LIMIT),
    user.isAdmin
      ? supabase.from("tasks").select(TASK_COLUMNS, { count: "exact" }).in("status", ["internal_review", "client_review"])
        .order("updated_at", { ascending: true }).limit(QUEUE_LIMIT)
      : Promise.resolve({ data: [], error: null, count: 0 }),
    user.isAdmin
      ? supabase.from("tasks").select(TASK_COLUMNS, { count: "exact" }).eq("status", "approved")
        .order("approved_at", { ascending: true }).limit(QUEUE_LIMIT)
      : Promise.resolve({ data: [], error: null, count: 0 }),
    supabase.from("follow_ups").select("id, title, due_at, lead:leads(id, company_name)")
      .eq("assigned_to", user.id).in("status", ["pending", "in_progress"]).order("due_at").limit(8),
  ]);
  const failed = [mine, review, ready, followUps].some((r) => r.error);

  const myTasks = (mine.data ?? []) as unknown as TaskRow[];
  const grouped = new Map<Group, TaskRow[]>(GROUPS.map((g) => [g, []]));
  for (const task of myTasks) grouped.get(groupOf(task, today, weekEnd))!.push(task);
  const reviewTasks = (review.data ?? []) as unknown as TaskRow[];
  const readyTasks = (ready.data ?? []) as unknown as TaskRow[];

  return (
    <div className="space-y-6">
      {failed && <Alert>{t("loadError")}</Alert>}

      {user.isAdmin && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title={<span className="inline-flex items-center gap-1.5"><Inbox aria-hidden className="size-4 text-slate-400" />{t("waitingForMe", { count: review.count ?? reviewTasks.length })}</span>}>
            <TaskList tasks={reviewTasks} today={today} showAssignee empty={t("waitingEmpty")} />
            <Truncated shown={reviewTasks.length} total={review.count} />
          </Card>
          <Card title={<span className="inline-flex items-center gap-1.5"><PackageCheck aria-hidden className="size-4 text-slate-400" />{t("readyToDeliver", { count: ready.count ?? readyTasks.length })}</span>}>
            <TaskList tasks={readyTasks} today={today} showAssignee empty={t("readyEmpty")} />
            <Truncated shown={readyTasks.length} total={ready.count} />
          </Card>
        </div>
      )}

      <Card title={<span className="inline-flex items-center gap-1.5"><ClipboardList aria-hidden className="size-4 text-slate-400" />{t("myTasks", { count: mine.count ?? myTasks.length })}</span>}>
        {myTasks.length === 0 ? (
          <p className="text-sm text-slate-500">{t("noTasks")}</p>
        ) : (
          <div className="space-y-5">
            {GROUPS.filter((g) => grouped.get(g)!.length > 0).map((g) => (
              <section key={g} aria-labelledby={`group-${g}`}>
                <h3 id={`group-${g}`} className={`mb-1 text-xs font-semibold tracking-wide uppercase ${g === "overdue" || g === "blocked" ? "text-rose-700" : "text-slate-500"}`}>
                  {t(`groups.${g}`)} ({grouped.get(g)!.length})
                </h3>
                <TaskList tasks={grouped.get(g)!} today={today} empty="" />
              </section>
            ))}
            <Truncated shown={myTasks.length} total={mine.count} />
          </div>
        )}
      </Card>

      <Card title={<span className="inline-flex items-center gap-1.5"><CalendarClock aria-hidden className="size-4 text-slate-400" />{t("myFollowUps")}</span>}
        actions={<Link href="/follow-ups" className="text-xs font-medium text-brand-700 hover:underline">{t("viewAll")}</Link>}>
        {(followUps.data ?? []).length === 0 ? (
          <p className="text-sm text-slate-500">{t("noFollowUps")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {(followUps.data ?? []).map((f) => (
              <li key={f.id} className="flex flex-col gap-1 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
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
    </div>
  );
}

async function Truncated({ shown, total }: { shown: number; total: number | null }) {
  if (total === null || total <= shown) return null;
  const t = await getTranslations("MyWork");
  return <p className="mt-3 text-xs text-slate-500">{t("truncated", { shown, total })}</p>;
}

async function TaskList({ tasks, today, showAssignee = false, empty }: { tasks: TaskRow[]; today: string; showAssignee?: boolean; empty: string }) {
  const [t, tasksT, format] = await Promise.all([getTranslations("MyWork"), getTranslations("Tasks"), getFormatter()]);
  if (tasks.length === 0) return empty ? <p className="text-sm text-slate-500">{empty}</p> : null;

  return (
    <ul className="divide-y divide-slate-100">
      {tasks.map((task) => {
        const overdue = task.due_date !== null && task.due_date < today;
        return (
          <li key={task.id} className="py-2.5">
            <Link href={`/tasks/${task.id}`} className="group block rounded-md text-sm">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-slate-900 group-hover:text-brand-700 group-hover:underline">{task.title}</span>
                <Badge tone={taskStatusTone[task.status]}>
                  {task.status === "changes_requested" && task.changes_source
                    ? tasksT("changesFrom", { source: tasksT(`sources.${task.changes_source}`) })
                    : tasksT(`statuses.${task.status}`)}
                </Badge>
                {task.blocked_reason && <Badge tone="rose"><AlertOctagon aria-hidden className="size-3" />{tasksT("blocked")}</Badge>}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500">
                {task.project?.client?.name}{task.project && <> · {task.project.name}</>}
                {showAssignee && <> · {personLabel(task.assignee)}</>}
                {task.due_date && (
                  <span className={overdue ? "font-medium text-rose-700" : undefined}>
                    {" · "}{t("due", { date: format.dateTime(dateOnly(task.due_date), { dateStyle: "medium", timeZone: "UTC" }) })}
                  </span>
                )}
              </span>
              {task.blocked_reason && <span className="mt-0.5 block text-xs text-rose-700">{tasksT("blockedBecause", { reason: task.blocked_reason })}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
