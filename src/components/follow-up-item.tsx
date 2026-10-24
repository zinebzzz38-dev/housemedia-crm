import { Pencil } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { setFollowUpStatus, updateFollowUp } from "@/app/[locale]/(app)/leads/actions";
import { Link } from "@/i18n/navigation";
import { FOLLOW_UP_PRIORITIES, FOLLOW_UP_STATUSES, FOLLOW_UP_TYPES, followUpStatusTone, priorityTone, type FollowUpPriority, type FollowUpStatus, type FollowUpType } from "@/lib/crm";
import { personLabel } from "@/lib/team";
import { isoToLocalInput } from "@/lib/time";
import { ActionForm } from "./action-form";
import { DueLabel } from "./due-label";
import { SubmitButton } from "./form-controls";
import { Badge, Field, inputStyles } from "./ui";

export type FollowUpRow = {
  id: string;
  lead_id: string;
  title: string;
  description: string | null;
  type: FollowUpType;
  priority: FollowUpPriority;
  status: FollowUpStatus;
  due_at: string;
  assigned_to: string;
  created_by: string;
  completed_at: string | null;
  assignee: { full_name: string; email: string | null } | null;
  lead?: { id: string; company_name: string; owner_id: string } | null;
};

/**
 * One follow-up. The assignee (and managers) can change its status; managers of the lead can edit and
 * reassign it. These flags only decide which controls are shown; the database enforces the same rules.
 */
export async function FollowUpItem({
  item,
  now,
  canChangeStatus,
  canManage,
  team,
  showLead = false,
}: {
  item: FollowUpRow;
  now: Date;
  canChangeStatus: boolean;
  canManage: boolean;
  team: { id: string; label: string }[];
  showLead?: boolean;
}) {
  const [t, types, statuses, priorities, common] = await Promise.all([
    getTranslations("FollowUps"),
    getTranslations("FollowUps.types"),
    getTranslations("FollowUps.statuses"),
    getTranslations("FollowUps.priorities"),
    getTranslations("Common"),
  ]);
  const done = item.status === "completed" || item.status === "cancelled";

  return (
    <li className="py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className={`text-sm font-medium ${done ? "text-slate-500 line-through" : "text-slate-900"}`}>{item.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            <Badge tone={followUpStatusTone[item.status]}>{statuses(item.status)}</Badge>
            <span>{types(item.type)}</span>
            {item.priority !== "normal" && <Badge tone={priorityTone[item.priority]}>{priorities(item.priority)}</Badge>}
            <DueLabel iso={item.due_at} now={now} done={done} />
            <span>{t("assignedTo", { name: personLabel(item.assignee) })}</span>
            {showLead && item.lead && (
              <Link href={`/leads/${item.lead.id}`} className="font-medium text-brand-700 hover:underline">
                {item.lead.company_name}
              </Link>
            )}
          </div>
          {item.description && <p className="mt-1.5 text-sm whitespace-pre-line text-slate-600">{item.description}</p>}
        </div>

        {canChangeStatus && (
          <ActionForm action={setFollowUpStatus} className="flex shrink-0 items-center gap-2" messageClassName="sm:max-w-56">
            <input type="hidden" name="follow_up_id" value={item.id} />
            <label className="sr-only" htmlFor={`status-${item.id}`}>{t("status")}</label>
            <select id={`status-${item.id}`} name="status" defaultValue={item.status} className={`${inputStyles} w-36 py-1.5`}>
              {FOLLOW_UP_STATUSES.map((s) => <option key={s} value={s}>{statuses(s)}</option>)}
            </select>
            <SubmitButton variant="secondary" className="py-1.5">{common("update")}</SubmitButton>
          </ActionForm>
        )}
      </div>

      {canManage && (
        <details className="group mt-2">
          <summary className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
            <Pencil aria-hidden className="size-3" />
            {t("editOrReassign")}
          </summary>
          <ActionForm action={updateFollowUp} className="mt-3 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
            <input type="hidden" name="follow_up_id" value={item.id} />
            <Field label={t("fields.title")} htmlFor={`title-${item.id}`} required>
              <input id={`title-${item.id}`} name="title" defaultValue={item.title} maxLength={200} required className={inputStyles} />
            </Field>
            <Field label={t("fields.dueAt")} htmlFor={`due-${item.id}`} required>
              <input id={`due-${item.id}`} name="due_at" type="datetime-local" defaultValue={isoToLocalInput(item.due_at)} required className={inputStyles} />
            </Field>
            <Field label={t("fields.type")} htmlFor={`type-${item.id}`}>
              <select id={`type-${item.id}`} name="type" defaultValue={item.type} className={inputStyles}>
                {FOLLOW_UP_TYPES.map((ty) => <option key={ty} value={ty}>{types(ty)}</option>)}
              </select>
            </Field>
            <Field label={t("fields.priority")} htmlFor={`priority-${item.id}`}>
              <select id={`priority-${item.id}`} name="priority" defaultValue={item.priority} className={inputStyles}>
                {FOLLOW_UP_PRIORITIES.map((p) => <option key={p} value={p}>{priorities(p)}</option>)}
              </select>
            </Field>
            <Field label={t("fields.assignee")} htmlFor={`assignee-${item.id}`} hint={t("assigneeHint")} className="sm:col-span-2">
              <select id={`assignee-${item.id}`} name="assigned_to" defaultValue={item.assigned_to} className={inputStyles}>
                {team.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </Field>
            <Field label={t("fields.description")} htmlFor={`desc-${item.id}`} className="sm:col-span-2">
              <textarea id={`desc-${item.id}`} name="description" rows={2} maxLength={5000} defaultValue={item.description ?? ""} className={inputStyles} />
            </Field>
            <div className="sm:col-span-2">
              <SubmitButton>{common("save")}</SubmitButton>
            </div>
          </ActionForm>
        </details>
      )}
    </li>
  );
}
