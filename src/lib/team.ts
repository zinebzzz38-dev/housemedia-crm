import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export type TeamMember = { id: string; full_name: string; email: string | null; status: string };

/** Team members the caller can see (RLS), active first. Used for owner / assignee pickers and filters. */
export async function getTeam(supabase: SupabaseClient<Database>): Promise<TeamMember[]> {
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, status")
    .neq("status", "pending")
    .order("full_name");
  return (data ?? []).sort((a, b) => Number(b.status === "active") - Number(a.status === "active"));
}

export function personLabel(person: { full_name?: string | null; email?: string | null } | null | undefined) {
  if (!person) return "—";
  return person.full_name?.trim() || person.email || "—";
}
