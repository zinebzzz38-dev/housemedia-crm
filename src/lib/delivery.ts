import type { BadgeTone } from "@/components/ui";
import { Constants, type Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];
export type TaskStatus = Enums["task_status"];
export type TaskKind = Enums["task_kind"];
export type ProjectStatus = Enums["project_status"];
export type TaskLinkKind = Enums["task_link_kind"];

export const TASK_KINDS = Constants.public.Enums.task_kind;
export const TASK_STATUSES = Constants.public.Enums.task_status;
export const PROJECT_STATUSES = Constants.public.Enums.project_status;
export const TASK_LINK_KINDS = Constants.public.Enums.task_link_kind;

/** Tasks that still need work (not delivered, not cancelled). */
export const OPEN_TASK_STATUSES: TaskStatus[] = ["todo", "in_progress", "internal_review", "changes_requested", "client_review", "approved"];

export const taskStatusTone: Record<TaskStatus, BadgeTone> = {
  todo: "slate",
  in_progress: "sky",
  internal_review: "violet",
  changes_requested: "amber",
  client_review: "indigo",
  approved: "emerald",
  delivered: "brand",
  cancelled: "rose",
};

export const projectStatusTone: Record<ProjectStatus, BadgeTone> = {
  active: "emerald",
  on_hold: "amber",
  completed: "brand",
  cancelled: "slate",
};

/** Task actions offered in the UI. The database guard enforces the same rules (design 08 §4.2). */
export type TaskAction =
  | "start" | "resume" | "submit"
  | "send_to_client" | "approve_without_client" | "request_changes"
  | "client_approved" | "client_changes"
  | "deliver" | "correct_link" | "reopen" | "cancel";

export const OPEN_STATUSES: TaskStatus[] = OPEN_TASK_STATUSES;

export function availableTaskActions(status: TaskStatus, role: { isManager: boolean; isOwner: boolean }): TaskAction[] {
  const actions: TaskAction[] = [];
  const actor = role.isManager || role.isOwner;
  if (actor) {
    if (status === "todo") actions.push("start");
    if (status === "changes_requested") actions.push("resume");
    if (status === "in_progress") actions.push("submit");
    if (status === "approved") actions.push("deliver");
    if (status === "delivered") actions.push("correct_link");
  }
  if (role.isManager) {
    if (status === "internal_review") actions.push("send_to_client", "approve_without_client", "request_changes");
    if (status === "client_review") actions.push("client_approved", "client_changes");
    if (status === "approved" || status === "delivered") actions.push("reopen");
    if (OPEN_TASK_STATUSES.includes(status)) actions.push("cancel");
  }
  return actions;
}

/** Inputs each action needs (the database requires the same ones). */
export const ACTION_INPUTS: Record<TaskAction, { note?: "required" | "optional"; url?: boolean; source?: boolean; confirm?: boolean }> = {
  start: {},
  resume: {},
  submit: { note: "optional" },
  send_to_client: { note: "optional" },
  approve_without_client: { note: "optional" },
  request_changes: { note: "required" },
  client_approved: { note: "required" },
  client_changes: { note: "required" },
  deliver: { url: true, note: "optional" },
  correct_link: { url: true, note: "required" },
  reopen: { note: "required", source: true, confirm: true },
  cancel: { note: "required", confirm: true },
};

/** A `date` column ("2030-02-20") as a Date at noon UTC, so it shows the same calendar day in every time zone. */
export function dateOnly(value: string): Date {
  return new Date(`${value}T12:00:00Z`);
}
