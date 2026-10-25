"use server";

import { refresh } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { dbErrorKey } from "@/lib/db-errors";
import { PROJECT_STATUSES, TASK_KINDS, TASK_LINK_KINDS } from "@/lib/delivery";
import { type ActionState, isHttpUrl, oneOf, text, UUID_PATTERN } from "@/lib/forms";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

// Every action re-checks the session and writes as the signed-in user: RLS, column privileges and the task guard
// (supabase/migrations/20261025130000_delivery_projects_tasks.sql) decide. Identity columns (created_by, added_by,
// actor_id) are stamped by the database and never sent.

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function id(form: FormData, name: string) {
  const value = text(form, name, 36);
  return value && UUID_PATTERN.test(value) ? value : null;
}

function date(form: FormData, name: string, fieldErrors: Record<string, string>) {
  const value = text(form, name, 10);
  if (!value) return null;
  if (!DATE.test(value) || Number.isNaN(Date.parse(value))) {
    fieldErrors[name] = "dateInvalid";
    return null;
  }
  return value;
}

function projectFields(form: FormData) {
  const fieldErrors: Record<string, string> = {};
  const name = text(form, "name", 200);
  if (!name) fieldErrors.name = "required";
  const start_date = date(form, "start_date", fieldErrors);
  const due_date = date(form, "due_date", fieldErrors);
  if (start_date && due_date && due_date < start_date) fieldErrors.due_date = "dueBeforeStart";
  return { fieldErrors, values: { name: name ?? "", brief: text(form, "brief", 10000), start_date, due_date } };
}

export async function createProject(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const clientId = id(form, "client_id");
  if (!clientId) return { error: "invalidInput" };
  const { values, fieldErrors } = projectFields(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .insert({ ...values, client_id: clientId } as Omit<TablesInsert<"projects">, "created_by"> as TablesInsert<"projects">)
    .select("id")
    .single();
  if (error || !data) return { error: dbErrorKey(error) };
  const locale = await getLocale();
  return redirect({ href: `/projects/${data.id}`, locale });
}

export async function updateProject(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const projectId = id(form, "project_id");
  if (!projectId) return { error: "invalidInput" };
  const { values, fieldErrors } = projectFields(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .update({ ...values, status: oneOf(text(form, "status"), PROJECT_STATUSES) ?? "active" })
    .eq("id", projectId)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "projectSaved" };
}

function taskFields(form: FormData) {
  const fieldErrors: Record<string, string> = {};
  const title = text(form, "title", 200);
  if (!title) fieldErrors.title = "required";
  const kind = oneOf(text(form, "kind"), TASK_KINDS);
  if (!kind) fieldErrors.kind = "required";
  const assigned_to = id(form, "assigned_to");
  if (!assigned_to) fieldErrors.assigned_to = "required";
  const due_date = date(form, "due_date", fieldErrors);
  return { fieldErrors, values: { title: title ?? "", kind: kind ?? "other", assigned_to: assigned_to ?? "", due_date, brief: text(form, "brief", 10000) } };
}

export async function createTask(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const projectId = id(form, "project_id");
  if (!projectId) return { error: "invalidInput" };
  const { values, fieldErrors } = taskFields(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase
    .from("tasks")
    .insert({ ...values, project_id: projectId } as Omit<TablesInsert<"tasks">, "created_by"> as TablesInsert<"tasks">);
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "taskCreated" };
}

export async function updateTask(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const taskId = id(form, "task_id");
  if (!taskId) return { error: "invalidInput" };
  const { values, fieldErrors } = taskFields(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase.from("tasks").update(values).eq("id", taskId).select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "taskSaved" };
}

export async function runTaskAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const taskId = id(form, "task_id");
  const action = text(form, "action", 30);
  if (!taskId || !action) return { error: "invalidInput" };
  const note = text(form, "note", 5000) ?? undefined;
  const url = text(form, "url", 2000) ?? "";
  const source = oneOf(text(form, "source"), ["internal", "client"] as const);

  // Inputs the database requires are checked here first so the form can point at the field.
  const needsNote = ["request_changes", "client_approved", "client_changes", "correct_link", "reopen", "cancel"].includes(action);
  if (needsNote && !note) return { fieldErrors: { note: "required" } };
  if ((action === "deliver" || action === "correct_link") && !isHttpUrl(url)) return { fieldErrors: { url: "urlInvalid" } };
  if (action === "reopen" && !source) return { fieldErrors: { source: "required" } };

  const supabase = await createClient();
  const call = () => {
    switch (action) {
      case "start":
      case "resume": return supabase.rpc("start_task", { task: taskId });
      case "submit": return supabase.rpc("submit_task", { task: taskId, note });
      case "send_to_client": return supabase.rpc("review_task", { task: taskId, decision: "send_to_client", note });
      case "approve_without_client": return supabase.rpc("review_task", { task: taskId, decision: "approve_without_client", note });
      case "request_changes": return supabase.rpc("review_task", { task: taskId, decision: "request_changes", note });
      case "client_approved": return supabase.rpc("record_client_decision", { task: taskId, decision: "approved", note: note! });
      case "client_changes": return supabase.rpc("record_client_decision", { task: taskId, decision: "changes_requested", note: note! });
      case "deliver": return supabase.rpc("deliver_task", { task: taskId, url, note });
      case "correct_link": return supabase.rpc("set_delivery_link", { task: taskId, url, reason: note! });
      case "reopen": return supabase.rpc("reopen_task", { task: taskId, source: source!, reason: note! });
      case "cancel": return supabase.rpc("cancel_task", { task: taskId, reason: note! });
      default: return null;
    }
  };
  const request = call();
  if (!request) return { error: "invalidInput" };
  const { error } = await request;
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "taskUpdated" };
}

export async function setTaskBlocked(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const taskId = id(form, "task_id");
  if (!taskId) return { error: "invalidInput" };
  const clear = form.get("clear") === "1";
  const reason = text(form, "reason", 500);
  if (!clear && !reason) return { fieldErrors: { reason: "required" } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_task_blocked", { task: taskId, reason: clear ? "" : reason! });
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: clear ? "blockerCleared" : "blockerSet" };
}

export async function addTaskLink(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const taskId = id(form, "task_id");
  if (!taskId) return { error: "invalidInput" };
  const url = text(form, "url", 2000);
  if (!url || !isHttpUrl(url)) return { fieldErrors: { url: "urlInvalid" } };

  const supabase = await createClient();
  const { error } = await supabase.from("task_links").insert({
    task_id: taskId,
    kind: oneOf(text(form, "kind"), TASK_LINK_KINDS) ?? "reference",
    label: text(form, "label", 200),
    url,
  } as Omit<TablesInsert<"task_links">, "added_by"> as TablesInsert<"task_links">);
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "linkAdded" };
}

export async function removeTaskLink(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const linkId = id(form, "link_id");
  if (!linkId) return { error: "invalidInput" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_links")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", linkId)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "linkRemoved" };
}

export async function addTaskComment(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const taskId = id(form, "task_id");
  const body = text(form, "body", 5000);
  if (!taskId) return { error: "invalidInput" };
  if (!body) return { fieldErrors: { body: "required" } };

  const supabase = await createClient();
  const { error } = await supabase.from("task_events").insert({ task_id: taskId, kind: "comment", body });
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "commentAdded" };
}
