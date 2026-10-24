"use server";

import { refresh } from "next/cache";
import { requireActiveUser } from "@/lib/auth";
import { dbErrorKey } from "@/lib/db-errors";
import { type ActionState, text } from "@/lib/forms";
import { createClient } from "@/lib/supabase/server";

// A user updates their own display name. RLS allows only their own row; status and other fields have no
// client privilege or are guarded.
export async function updateProfile(_prev: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireActiveUser();
  const fullName = text(form, "full_name", 200) ?? "";

  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update({ full_name: fullName }).eq("id", user.id).select("id");
  if (error) return { error: dbErrorKey(error) };
  if (!data?.length) return { error: "notAllowed" };
  refresh();
  return { ok: true, message: "profileSaved" };
}
