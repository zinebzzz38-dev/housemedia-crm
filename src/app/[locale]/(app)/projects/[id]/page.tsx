import { connection } from "next/server";
import { ArrowLeft, ListPlus, Pencil } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { ProjectFields, TaskFields } from "@/components/delivery-fields";
import { SubmitButton } from "@/components/form-controls";
import { Badge, Card, EmptyPanel, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { dateOnly, projectStatusTone, TASK_STATUSES, taskStatusTone } from "@/lib/delivery";
import { UUID_PATTERN } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import { createTask, updateProject } from "../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Projects");
  return { title: t("detailTitle") };
}

export default function ProjectPage({ params }: PageProps<"/[locale]/projects/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ProjectDetail params={params} />
    </Suspense>
  );
}

type Person = { full_name: string; email: string | null } | null;

async function ProjectDetail({ params }: Pick<PageProps<"/[locale]/projects/[id]">, "params">) {
  await connection();
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();
  const user = await requireActiveUser();
  const supabase = await createClient();

  const { data: project } = await supabase
    .from("projects")
    .select("id, name, brief, status, start_date, due_date, client:clients(id, name, archived_at)")
    .eq("id", id)
    .maybeSingle();
  if (!project) notFound();

  const [{ data: tasks }, team, t, tasksT, format] = await Promise.all([
    supabase.from("tasks").select("id, title, kind, status, due_date, blocked_reason, assignee:profiles!tasks_assigned_to_fkey(full_name, email)")
      .eq("project_id", id).order("due_date", { ascending: true, nullsFirst: false }).order("created_at"),
    user.isAdmin ? getTeam(supabase) : Promise.resolve([]),
    getTranslations("Projects"),
    getTranslations("Tasks"),
    getFormatter(),
  ]);
  const activeTeam = team.filter((m) => m.status === "active").map((m) => ({ id: m.id, label: personLabel(m) }));
  const closed = project.status === "completed" || project.status === "cancelled" || Boolean(project.client?.archived_at);
  const rows = tasks ?? [];

  return (
    <>
      {project.client && (
        <Link href={`/clients/${project.client.id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {project.client.name}
        </Link>
      )}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{project.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <Badge tone={projectStatusTone[project.status]}>{t(`statuses.${project.status}`)}</Badge>
          {project.due_date && <span>{t("due", { date: format.dateTime(dateOnly(project.due_date), { dateStyle: "medium", timeZone: "UTC" }) })}</span>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={t("brief")}>
            <p className="text-sm whitespace-pre-line text-slate-700">{project.brief || <span className="text-slate-500">{t("noBrief")}</span>}</p>
          </Card>

          <Card title={tasksT("title")} bodyClassName="p-0">
            {rows.length === 0 ? (
              <div className="p-5"><EmptyPanel icon={ListPlus} title={tasksT("emptyTitle")} description={user.isAdmin ? tasksT("emptyManager") : undefined} /></div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {[...rows].sort((a, b) => TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status)).map((task) => (
                  <li key={task.id}>
                    <Link href={`/tasks/${task.id}`} className="flex flex-col gap-1 px-5 py-3 hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-slate-900">{task.title}</span>
                        <span className="text-xs text-slate-500">{tasksT(`kinds.${task.kind}`)} · {personLabel(task.assignee as Person)}</span>
                      </span>
                      <span className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-slate-500">
                        {task.blocked_reason && <Badge tone="rose">{tasksT("blocked")}</Badge>}
                        <Badge tone={taskStatusTone[task.status]}>{tasksT(`statuses.${task.status}`)}</Badge>
                        {task.due_date && <span>{format.dateTime(dateOnly(task.due_date), { dateStyle: "medium", timeZone: "UTC" })}</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {user.isAdmin && !closed && (
              <details className="border-t border-slate-100 px-5 py-4">
                <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-brand-700">
                  <ListPlus aria-hidden className="size-4" />
                  {tasksT("addTask")}
                </summary>
                <ActionForm action={createTask} resetOnSuccess className="mt-3 space-y-3">
                  <input type="hidden" name="project_id" value={project.id} />
                  <TaskFields team={activeTeam} idPrefix="new-task" />
                  <SubmitButton>{tasksT("create")}</SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>
        </div>

        {user.isAdmin && (
          <div>
            <Card title={<span className="inline-flex items-center gap-1.5"><Pencil aria-hidden className="size-4 text-slate-400" />{t("edit")}</span>}>
              <ActionForm action={updateProject} className="space-y-3">
                <input type="hidden" name="project_id" value={project.id} />
                <ProjectFields initial={project} withStatus />
                <SubmitButton variant="secondary" className="w-full">{t("save")}</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
