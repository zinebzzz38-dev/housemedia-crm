import { getTranslations } from "next-intl/server";
import { PROJECT_STATUSES, TASK_KINDS } from "@/lib/delivery";
import { Field, inputStyles } from "./ui";

/** Project fields for create / edit forms (inside an ActionForm). */
export async function ProjectFields({
  initial,
  withStatus = false,
  idPrefix = "project",
}: {
  initial?: { name: string; brief: string | null; status?: string; start_date: string | null; due_date: string | null };
  withStatus?: boolean;
  idPrefix?: string;
}) {
  const t = await getTranslations("Projects");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t("fields.name")} htmlFor={`${idPrefix}-name`} required className="sm:col-span-2">
        <input id={`${idPrefix}-name`} name="name" defaultValue={initial?.name ?? ""} maxLength={200} required className={inputStyles} />
      </Field>
      <Field label={t("fields.startDate")} htmlFor={`${idPrefix}-start`}>
        <input id={`${idPrefix}-start`} name="start_date" type="date" defaultValue={initial?.start_date ?? ""} className={inputStyles} />
      </Field>
      <Field label={t("fields.dueDate")} htmlFor={`${idPrefix}-due`}>
        <input id={`${idPrefix}-due`} name="due_date" type="date" defaultValue={initial?.due_date ?? ""} className={inputStyles} />
      </Field>
      {withStatus && (
        <Field label={t("fields.status")} htmlFor={`${idPrefix}-status`}>
          <select id={`${idPrefix}-status`} name="status" defaultValue={initial?.status ?? "active"} className={inputStyles}>
            {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}
          </select>
        </Field>
      )}
      <Field label={t("fields.brief")} htmlFor={`${idPrefix}-brief`} hint={t("briefHint")} className="sm:col-span-2">
        <textarea id={`${idPrefix}-brief`} name="brief" rows={4} defaultValue={initial?.brief ?? ""} maxLength={10000} className={inputStyles} />
      </Field>
    </div>
  );
}

/** Task fields for create / edit forms (inside an ActionForm). */
export async function TaskFields({
  initial,
  team,
  idPrefix = "task",
}: {
  initial?: { title: string; kind: string; assigned_to: string; due_date: string | null; brief: string | null };
  team: { id: string; label: string }[];
  idPrefix?: string;
}) {
  const t = await getTranslations("Tasks");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t("fields.title")} htmlFor={`${idPrefix}-title`} required className="sm:col-span-2">
        <input id={`${idPrefix}-title`} name="title" defaultValue={initial?.title ?? ""} maxLength={200} required className={inputStyles} />
      </Field>
      <Field label={t("fields.kind")} htmlFor={`${idPrefix}-kind`} required>
        <select id={`${idPrefix}-kind`} name="kind" defaultValue={initial?.kind ?? "design"} className={inputStyles}>
          {TASK_KINDS.map((k) => <option key={k} value={k}>{t(`kinds.${k}`)}</option>)}
        </select>
      </Field>
      <Field label={t("fields.dueDate")} htmlFor={`${idPrefix}-due`}>
        <input id={`${idPrefix}-due`} name="due_date" type="date" defaultValue={initial?.due_date ?? ""} className={inputStyles} />
      </Field>
      <Field label={t("fields.assignee")} htmlFor={`${idPrefix}-assignee`} required className="sm:col-span-2">
        <select id={`${idPrefix}-assignee`} name="assigned_to" defaultValue={initial?.assigned_to ?? ""} required className={inputStyles}>
          <option value="" disabled>{t("chooseAssignee")}</option>
          {team.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </Field>
      <Field label={t("fields.brief")} htmlFor={`${idPrefix}-brief`} hint={t("briefHint")} className="sm:col-span-2">
        <textarea id={`${idPrefix}-brief`} name="brief" rows={4} defaultValue={initial?.brief ?? ""} maxLength={10000} className={inputStyles} />
      </Field>
    </div>
  );
}
