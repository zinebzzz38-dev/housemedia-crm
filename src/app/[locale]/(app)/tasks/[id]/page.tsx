import { connection } from "next/server";
import { ArrowLeft, ExternalLink, Link2, MessageSquare, Pencil, X } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/action-form";
import { TaskFields } from "@/components/delivery-fields";
import { SubmitButton } from "@/components/form-controls";
import { Badge, buttonStyles, Card, Field, inputStyles, PageSkeleton } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { availableTaskActions, dateOnly, TASK_LINK_KINDS, taskStatusTone, type TaskStatus } from "@/lib/delivery";
import { UUID_PATTERN } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";
import { getTeam, personLabel } from "@/lib/team";
import { todayRange } from "@/lib/time";
import { addTaskComment, addTaskLink, removeTaskLink, runTaskAction, updateTask } from "../../projects/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Tasks");
  return { title: t("detailTitle") };
}

export default function TaskPage({ params }: PageProps<"/[locale]/tasks/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TaskDetail params={params} />
    </Suspense>
  );
}

type Person = { full_name: string; email: string | null } | null;

async function TaskDetail({ params }: Pick<PageProps<"/[locale]/tasks/[id]">, "params">) {
  await connection();
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) notFound();
  const user = await requireActiveUser();
  const supabase = await createClient();

  const { data: task } = await supabase
    .from("tasks")
    .select(`id, title, kind, status, due_date, brief, assigned_to, blocked_reason, delivery_url, changes_source,
      assignee:profiles!tasks_assigned_to_fkey(full_name, email),
      project:projects(id, name, client:clients(id, name))`)
    .eq("id", id)
    .maybeSingle();
  // RLS: a task the user may not see is indistinguishable from one that does not exist.
  if (!task) notFound();

  const [{ data: links }, { data: events }, team, t, format] = await Promise.all([
    supabase.from("task_links").select("id, kind, label, url, added_at, adder:profiles!task_links_added_by_fkey(full_name, email)")
      .eq("task_id", id).is("removed_at", null).order("added_at"),
    supabase.from("task_events").select("id, kind, body, details, created_at, actor:profiles!task_events_actor_id_fkey(full_name, email)")
      .eq("task_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }),
    getTeam(supabase),
    getTranslations("Tasks"),
    getFormatter(),
  ]);

  const isOwner = task.assigned_to === user.id;
  const isManager = user.isAdmin;
  const actions = availableTaskActions(task.status, { isManager, isOwner });
  const canEditLinks = isManager || isOwner;
  const names = new Map(team.map((m) => [m.id, personLabel(m)]));
  const activeTeam = team.filter((m) => m.status === "active").map((m) => ({ id: m.id, label: personLabel(m) }));
  const today = todayRange(new Date()).start.slice(0, 10);
  const open = task.status !== "delivered" && task.status !== "cancelled";
  const overdue = open && task.due_date !== null && task.due_date < today;

  const describe = (e: { kind: string; details: unknown }) => {
    const d = (e.details ?? {}) as Record<string, string>;
    switch (e.kind) {
      case "status_changed":
        return t("events.statusChanged", { from: t(`statuses.${d.from as TaskStatus}`), to: t(`statuses.${d.to as TaskStatus}`) });
      case "reassigned":
        return t("events.reassigned", { to: names.get(d.to) ?? "—" });
      case "links_changed":
        return t(d.action === "removed" ? "events.linkRemoved" : "events.linkAdded", { kind: t(`linkKinds.${d.kind as "reference" | "draft"}`) });
      case "comment":
        return t("events.comment");
      default:
        return t(`events.${e.kind}` as never);
    }
  };

  return (
    <>
      {task.project && (
        <nav aria-label={t("breadcrumb")} className="mb-4 flex flex-wrap items-center gap-1 text-sm text-slate-500">
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
          {task.project.client && <><Link href={`/clients/${task.project.client.id}`} className="hover:text-slate-900">{task.project.client.name}</Link><span aria-hidden>›</span></>}
          <Link href={`/projects/${task.project.id}`} className="hover:text-slate-900">{task.project.name}</Link>
        </nav>
      )}

      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{task.title}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-500">
          <Badge tone={taskStatusTone[task.status]}>{t(`statuses.${task.status}`)}</Badge>
          <span>{t(`kinds.${task.kind}`)}</span>
          <span>· {t("assignedTo", { name: personLabel(task.assignee as Person) })}</span>
          {task.due_date && (
            <span className={overdue ? "font-medium text-rose-700" : undefined}>
              · {t("due", { date: format.dateTime(dateOnly(task.due_date), { dateStyle: "medium", timeZone: "UTC" }) })}
              {overdue && <> ({t("overdue")})</>}
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={t("brief")}>
            <p className="text-sm whitespace-pre-line text-slate-700">{task.brief || <span className="text-slate-400">{t("noBrief")}</span>}</p>
          </Card>

          <Card title={<span className="inline-flex items-center gap-1.5"><Link2 aria-hidden className="size-4 text-slate-400" />{t("links")}</span>}>
            {(links ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">{t("noLinks")}</p>
            ) : (
              <ul className="space-y-2">
                {(links ?? []).map((link) => (
                  <li key={link.id} className="flex items-start justify-between gap-2 text-sm">
                    <span className="min-w-0">
                      <Badge tone={link.kind === "draft" ? "amber" : "slate"}>{t(`linkKinds.${link.kind}`)}</Badge>{" "}
                      <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 break-all text-brand-700 hover:underline">
                        {link.label || link.url}
                        <ExternalLink aria-hidden className="size-3 shrink-0" />
                      </a>
                      <span className="block text-xs text-slate-400">{personLabel(link.adder as Person)} · {format.dateTime(new Date(link.added_at), { dateStyle: "medium" })}</span>
                    </span>
                    {canEditLinks && (
                      <ActionForm action={removeTaskLink}>
                        <input type="hidden" name="link_id" value={link.id} />
                        <button type="submit" className={buttonStyles.ghost} aria-label={t("removeLink", { link: link.label || link.url })}>
                          <X aria-hidden className="size-4" />
                        </button>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEditLinks && (
              <ActionForm action={addTaskLink} resetOnSuccess className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-[8rem_1fr_1fr_auto] sm:items-end">
                <input type="hidden" name="task_id" value={task.id} />
                <Field label={t("fields.linkKind")} htmlFor="link-kind">
                  <select id="link-kind" name="kind" defaultValue="reference" className={inputStyles}>
                    {TASK_LINK_KINDS.map((k) => <option key={k} value={k}>{t(`linkKinds.${k}`)}</option>)}
                  </select>
                </Field>
                <Field label={t("fields.linkLabel")} htmlFor="link-label">
                  <input id="link-label" name="label" maxLength={200} className={inputStyles} />
                </Field>
                <Field label={t("fields.linkUrl")} htmlFor="link-url" required>
                  <input id="link-url" name="url" type="url" required maxLength={2000} dir="ltr" placeholder="https://" className={inputStyles} />
                </Field>
                <SubmitButton variant="secondary">{t("addLink")}</SubmitButton>
              </ActionForm>
            )}
            <p className="mt-3 text-xs text-slate-500">{t("linksHint")}</p>
          </Card>

          <Card title={<span className="inline-flex items-center gap-1.5"><MessageSquare aria-hidden className="size-4 text-slate-400" />{t("history")}</span>}>
            {(isManager || isOwner) && (
              <ActionForm action={addTaskComment} resetOnSuccess className="mb-5">
                <input type="hidden" name="task_id" value={task.id} />
                <label htmlFor="comment-body" className="sr-only">{t("addComment")}</label>
                <textarea id="comment-body" name="body" rows={2} maxLength={5000} placeholder={t("commentPlaceholder")} className={inputStyles} />
                <div className="mt-2 flex justify-end"><SubmitButton variant="secondary">{t("addComment")}</SubmitButton></div>
              </ActionForm>
            )}
            {(events ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">{t("noHistory")}</p>
            ) : (
              <ol className="relative space-y-4 border-s border-slate-200 ps-4">
                {(events ?? []).map((e) => (
                  <li key={e.id} className="relative">
                    <span aria-hidden className="absolute -start-[1.3rem] top-1.5 size-2 rounded-full bg-slate-300" />
                    <p className="text-sm text-slate-900"><span className="font-medium">{personLabel(e.actor as Person)}</span> {describe(e)}</p>
                    {e.body && <p className="mt-0.5 text-sm whitespace-pre-line text-slate-600">{e.body}</p>}
                    <p className="mt-0.5 text-xs text-slate-400">{format.dateTime(new Date(e.created_at), { dateStyle: "medium", timeStyle: "short" })}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title={t("nextStep")}>
            {actions.length === 0 ? (
              <p className="text-sm text-slate-500">{isManager || isOwner ? t(`waiting.${task.status}`) : t("readOnly")}</p>
            ) : (
              <div className="space-y-3">
                {actions.map((action) => (
                  <ActionForm key={action} action={runTaskAction} className="space-y-2">
                    <input type="hidden" name="task_id" value={task.id} />
                    <input type="hidden" name="action" value={action} />
                    {action === "submit" && (
                      <Field label={t("noteOptional")} htmlFor={`note-${action}`}>
                        <textarea id={`note-${action}`} name="note" rows={2} maxLength={5000} className={inputStyles} />
                      </Field>
                    )}
                    <SubmitButton className="w-full">{t(`actions.${action}`)}</SubmitButton>
                  </ActionForm>
                ))}
              </div>
            )}
          </Card>

          {isManager && (
            <Card title={<span className="inline-flex items-center gap-1.5"><Pencil aria-hidden className="size-4 text-slate-400" />{t("editTask")}</span>}>
              <ActionForm action={updateTask} className="space-y-3">
                <input type="hidden" name="task_id" value={task.id} />
                <TaskFields initial={task} team={activeTeam} idPrefix="edit-task" />
                <SubmitButton variant="secondary" className="w-full">{t("save")}</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
