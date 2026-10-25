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
export type TaskAction = "start" | "submit";

export function availableTaskActions(status: TaskStatus, role: { isManager: boolean; isOwner: boolean }): TaskAction[] {
  const actor = role.isManager || role.isOwner;
  if (!actor) return [];
  if (status === "todo") return ["start"];
  if (status === "in_progress") return ["submit"];
  return [];
}

/** A `date` column ("2030-02-20") as a Date at noon UTC, so it shows the same calendar day in every time zone. */
export function dateOnly(value: string): Date {
  return new Date(`${value}T12:00:00Z`);
}
