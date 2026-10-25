"use server";

import { refresh } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { requireActiveUser } from "@/lib/auth";
import { CLIENT_STATUSES, COUNTRY_CODES } from "@/lib/crm";
import { dbErrorKey } from "@/lib/db-errors";
import { type ActionState, EMAIL_PATTERN, isHttpUrl, oneOf, text, UUID_PATTERN } from "@/lib/forms";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

// Every action re-checks the session and writes as the signed-in user: RLS, column privileges and the client triggers
// (supabase/migrations/20261025120000_delivery_clients.sql) decide. Conversion copies nothing here — the database
// copies the lead's data inside the INSERT.

function normalizeUrl(value: string | null) {
  if (!value) return null;
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return isHttpUrl(withProtocol) ? withProtocol : undefined;
}

function parsePublicFields(form: FormData) {
  const fieldErrors: Record<string, string> = {};
  const name = text(form, "name", 200);
  if (!name) fieldErrors.name = "required";
  const website = normalizeUrl(text(form, "website", 500));
  if (website === undefined) fieldErrors.website = "urlInvalid";
  const country = text(form, "country_code", 2)?.toUpperCase() ?? null;
  return {
    fieldErrors,
    values: {
      name: name ?? "",
      city: text(form, "city", 100),
      country_code: country && (COUNTRY_CODES as readonly string[]).includes(country) ? country : null,
      website: website ?? null,
    },
  };
}

function clientId(form: FormData) {
  const id = text(form, "client_id", 36);
  return id && UUID_PATTERN.test(id) ? id : null;
}

export async function convertLead(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const lead = text(form, "lead_id", 36);
  if (!lead || !UUID_PATTERN.test(lead)) return { error: "invalidInput" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("convert_lead_to_client", { lead });
  const row = data?.[0];
  if (error || !row) return { error: dbErrorKey(error) };

  const locale = await getLocale();
  return redirect({ href: `/clients/${row.client_id}?notice=${row.created ? "created" : "exists"}`, locale });
}

export async function createStandaloneClient(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const { values, fieldErrors } = parsePublicFields(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  // created_by is stamped by the database (no client privilege), so it is left out of the row.
  const { data, error } = await supabase
    .from("clients")
    .insert(values as Omit<TablesInsert<"clients">, "created_by"> as TablesInsert<"clients">)
    .select("id")
    .single();
  if (error || !data) return { error: dbErrorKey(error) };

  const locale = await getLocale();
  return redirect({ href: `/clients/${data.id}?notice=created`, locale });
}

export async function updateClient(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const id = clientId(form);
  if (!id) return { error: "invalidInput" };
  const { values, fieldErrors } = parsePublicFields(form);
  if (Object.keys(fieldErrors).length) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clients")
    .update({ ...values, status: oneOf(text(form, "status"), CLIENT_STATUSES) ?? "active" })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "clientSaved" };
}

export async function updateClientPrivate(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const id = clientId(form);
  if (!id) return { error: "invalidInput" };
  const email = text(form, "email", 320)?.toLowerCase() ?? null;
  if (email && !EMAIL_PATTERN.test(email)) return { fieldErrors: { email: "emailInvalid" } };
  const phone = text(form, "phone", 40);
  if (phone && !/^[+\d][\d\s()-]{4,39}$/.test(phone)) return { fieldErrors: { phone: "phoneInvalid" } };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("client_private")
    .update({ contact_name: text(form, "contact_name", 200), email, phone, notes: text(form, "notes", 5000) })
    .eq("client_id", id)
    .select("client_id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "clientSaved" };
}

export async function setClientArchived(_prev: ActionState, form: FormData): Promise<ActionState> {
  await requireActiveUser();
  const id = clientId(form);
  if (!id) return { error: "invalidInput" };
  const archive = form.get("archive") === "1";

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clients")
    .update({ archived_at: archive ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: archive ? "clientArchived" : "clientRestored" };
}
