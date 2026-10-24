"use server";

import { refresh } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import {
  COUNTRY_CODES, FOLLOW_UP_PRIORITIES, FOLLOW_UP_STATUSES, FOLLOW_UP_TYPES, LEAD_SERVICES, LEAD_SOURCES,
  LEAD_STAGES, type LeadService,
} from "@/lib/crm";
import { dbErrorKey } from "@/lib/db-errors";
import { type ActionState, EMAIL_PATTERN, isHttpUrl, list, oneOf, text, UUID_PATTERN } from "@/lib/forms";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { localInputToIso } from "@/lib/time";

// Every action re-checks the session (requireActiveUser) and then writes as the signed-in user, so RLS and
// the database guards decide what is allowed. Identity fields (created_by, sourced_by for non-managers,
// archived_by, completed_by, ...) are never taken from the form; the database stamps them.

const SOCIAL_FIELDS = ["website", "instagram_url", "tiktok_url", "snapchat_url", "x_url", "linkedin_url"] as const;

function normalizeUrl(value: string | null) {
  if (!value) return null;
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return isHttpUrl(withProtocol) ? withProtocol : undefined;
}

function parseLeadForm(form: FormData) {
  const fieldErrors: Record<string, string> = {};
  const company_name = text(form, "company_name", 200);
  if (!company_name) fieldErrors.company_name = "required";

  const email = text(form, "email", 320)?.toLowerCase() ?? null;
  if (email && !EMAIL_PATTERN.test(email)) fieldErrors.email = "emailInvalid";

  const phone = text(form, "phone", 40);
  if (phone && !/^[+\d][\d\s()-]{4,39}$/.test(phone)) fieldErrors.phone = "phoneInvalid";

  const countryInput = text(form, "country_code", 2)?.toUpperCase() ?? null;
  const country_code = countryInput && (COUNTRY_CODES as readonly string[]).includes(countryInput) ? countryInput : null;

  const links: Record<(typeof SOCIAL_FIELDS)[number], string | null> = {
    website: null, instagram_url: null, tiktok_url: null, snapchat_url: null, x_url: null, linkedin_url: null,
  };
  for (const field of SOCIAL_FIELDS) {
    const value = normalizeUrl(text(form, field, 500));
    if (value === undefined) fieldErrors[field] = "urlInvalid";
    else links[field] = value;
  }

  const values = {
    company_name: company_name ?? "",
    contact_name: text(form, "contact_name", 200),
    email,
    phone,
    country_code,
    city: text(form, "city", 100),
    ...links,
    source: oneOf(text(form, "source"), LEAD_SOURCES),
    services: list(form, "services").filter((s): s is LeadService => (LEAD_SERVICES as readonly string[]).includes(s)),
    notes: text(form, "notes", 5000),
  };
  return { values, fieldErrors };
}

// created_by is stamped by the database from the session; clients have no privilege to send it. The generated
// Insert types list it as required, so rows are built without it and cast.
type LeadInsert = Omit<TablesInsert<"leads">, "created_by">;
type FollowUpInsert = Omit<TablesInsert<"follow_ups">, "created_by">;
const asLeadInsert = (row: LeadInsert) => row as TablesInsert<"leads">;
const asFollowUpInsert = (row: FollowUpInsert) => row as TablesInsert<"follow_ups">;

function optionalUuid(form: FormData, name: string) {
  const value = text(form, name, 36);
  return value && UUID_PATTERN.test(value) ? value : null;
}

export async function createLead(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireActiveUser();
  const { values, fieldErrors } = parseLeadForm(form);

  const stage = oneOf(text(form, "stage"), LEAD_STAGES) ?? "new";
  // Only managers may choose another owner or credit someone else; the database enforces this too.
  const owner_id = user.isLeadManager ? optionalUuid(form, "owner_id") ?? user.id : user.id;
  const sourced_by = user.isLeadManager ? optionalUuid(form, "sourced_by") ?? user.id : user.id;

  const followUpInput = text(form, "follow_up_at", 16);
  const followUpAt = followUpInput ? localInputToIso(followUpInput) : null;
  if (followUpInput && !followUpAt) fieldErrors.follow_up_at = "dateInvalid";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leads")
    .insert(asLeadInsert({ ...values, stage, owner_id, sourced_by }))
    .select("id")
    .single();
  if (error || !data) return { error: dbErrorKey(error) };

  if (followUpAt) {
    const t = await getTranslations("Leads.form");
    const { error: followUpError } = await supabase.from("follow_ups").insert(asFollowUpInsert({
      lead_id: data.id,
      title: t("firstFollowUpTitle"),
      type: oneOf(text(form, "follow_up_type"), FOLLOW_UP_TYPES) ?? "call",
      due_at: followUpAt,
      assigned_to: owner_id,
    }));
    if (followUpError) {
      // The lead exists; send the user to it with a notice rather than losing it.
      const locale = await getLocale();
      return redirect({ href: `/leads/${data.id}?notice=followUpFailed`, locale });
    }
  }

  const locale = await getLocale();
  return redirect({ href: `/leads/${data.id}`, locale });
}

export async function updateLead(leadId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireActiveUser();
  if (!UUID_PATTERN.test(leadId)) return { error: "leadNotFound" };
  const { values, fieldErrors } = parseLeadForm(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const changes: typeof values & { owner_id?: string } = { ...values };
  const owner = optionalUuid(form, "owner_id");
  if (user.isLeadManager && owner) changes.owner_id = owner;

  const { data, error } = await supabase.from("leads").update(changes).eq("id", leadId).select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "leadNotFound" };

  const locale = await getLocale();
  return redirect({ href: `/leads/${leadId}?notice=saved`, locale });
}

// ---- Detail-page actions (small forms) ----------------------------------------------------------------

export async function changeStage(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  const stage = oneOf(text(form, "stage"), LEAD_STAGES);
  if (!lead || !stage) return { error: "invalidInput" };

  const supabase = await createClient();
  const { error } = await supabase.rpc("change_lead_stage", {
    lead,
    new_stage: stage,
    note: text(form, "note", 1000) ?? undefined,
  });
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "stageChanged" };
}

export async function setArchived(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  if (!lead) return { error: "invalidInput" };
  const archive = form.get("archive") === "1";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leads")
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq("id", lead)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "leadNotFound" };
  refresh();
  return { ok: true, message: archive ? "archived" : "restored" };
}

export async function confirmContract(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  if (!lead) return { error: "invalidInput" };

  const supabase = await createClient();
  // The database allows this only for an active admin on a won lead, and stamps who confirmed it.
  const { data, error } = await supabase
    .from("leads")
    .update({ contract_confirmed_at: new Date().toISOString() })
    .eq("id", lead)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "leadNotFound" };
  refresh();
  return { ok: true, message: "contractConfirmed" };
}

export async function addCollaborator(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  const userId = optionalUuid(form, "user_id");
  if (!lead || !userId) return { error: "invalidInput" };

  const supabase = await createClient();
  const { error } = await supabase.from("lead_collaborators").insert({ lead_id: lead, user_id: userId });
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "collaboratorAdded" };
}

export async function removeCollaborator(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  const userId = optionalUuid(form, "user_id");
  if (!lead || !userId) return { error: "invalidInput" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lead_collaborators")
    .delete()
    .eq("lead_id", lead)
    .eq("user_id", userId)
    .select("user_id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "collaboratorRemoved" };
}

export async function addNote(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  const body = text(form, "body", 5000);
  if (!lead) return { error: "invalidInput" };
  if (!body) return { fieldErrors: { body: "required" } };

  const supabase = await createClient();
  const { error } = await supabase.from("lead_activities").insert({ lead_id: lead, kind: "note", body });
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "noteAdded" };
}

// ---- Follow-ups ----------------------------------------------------------------------------------------

export async function createFollowUp(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireActiveUser();
  const lead = optionalUuid(form, "lead_id");
  if (!lead) return { error: "invalidInput" };

  const fieldErrors: Record<string, string> = {};
  const title = text(form, "title", 200);
  if (!title) fieldErrors.title = "required";
  const dueAt = localInputToIso(text(form, "due_at", 16));
  if (!dueAt) fieldErrors.due_at = "dateInvalid";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.from("follow_ups").insert(asFollowUpInsert({
    lead_id: lead,
    title: title!,
    description: text(form, "description", 5000),
    type: oneOf(text(form, "type"), FOLLOW_UP_TYPES) ?? "call",
    priority: oneOf(text(form, "priority"), FOLLOW_UP_PRIORITIES) ?? "normal",
    due_at: dueAt!,
    assigned_to: optionalUuid(form, "assigned_to") ?? user.id,
  }));
  if (error) return { error: dbErrorKey(error) };
  refresh();
  return { ok: true, message: "followUpCreated" };
}

export async function setFollowUpStatus(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const id = optionalUuid(form, "follow_up_id");
  const status = oneOf(text(form, "status"), FOLLOW_UP_STATUSES);
  if (!id || !status) return { error: "invalidInput" };

  const supabase = await createClient();
  const { data, error } = await supabase.from("follow_ups").update({ status }).eq("id", id).select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "followUpNotAllowed" };
  refresh();
  return { ok: true, message: "followUpUpdated" };
}

export async function updateFollowUp(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const id = optionalUuid(form, "follow_up_id");
  if (!id) return { error: "invalidInput" };

  const fieldErrors: Record<string, string> = {};
  const title = text(form, "title", 200);
  if (!title) fieldErrors.title = "required";
  const dueAt = localInputToIso(text(form, "due_at", 16));
  if (!dueAt) fieldErrors.due_at = "dateInvalid";
  const assignee = optionalUuid(form, "assigned_to");
  if (!assignee) fieldErrors.assigned_to = "required";
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("follow_ups")
    .update({
      title: title!,
      description: text(form, "description", 5000),
      type: oneOf(text(form, "type"), FOLLOW_UP_TYPES) ?? "call",
      priority: oneOf(text(form, "priority"), FOLLOW_UP_PRIORITIES) ?? "normal",
      due_at: dueAt!,
      assigned_to: assignee!,
    })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "followUpNotAllowed" };
  refresh();
  return { ok: true, message: "followUpUpdated" };
}
