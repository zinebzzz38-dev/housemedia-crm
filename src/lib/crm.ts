import type { BadgeTone } from "@/components/ui";
import { Constants, type Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];
export type LeadStage = Enums["lead_stage"];
export type LeadSource = Enums["lead_source"];
export type LeadService = Enums["lead_service"];
export type FollowUpType = Enums["follow_up_type"];
export type FollowUpStatus = Enums["follow_up_status"];
export type FollowUpPriority = Enums["follow_up_priority"];
export type ActivityKind = Enums["lead_activity_kind"];
export type AppRole = Enums["app_role"];

export const LEAD_STAGES = Constants.public.Enums.lead_stage;
export const LEAD_SOURCES = Constants.public.Enums.lead_source;
export const LEAD_SERVICES = Constants.public.Enums.lead_service;
export const FOLLOW_UP_TYPES = Constants.public.Enums.follow_up_type;
export const FOLLOW_UP_STATUSES = Constants.public.Enums.follow_up_status;
export const FOLLOW_UP_PRIORITIES = Constants.public.Enums.follow_up_priority;
export const APP_ROLES = Constants.public.Enums.app_role;
export const CLIENT_STATUSES = Constants.public.Enums.client_status;
export type ClientStatus = Enums["client_status"];

export const OPEN_STAGES: LeadStage[] = ["new", "contacted", "interested", "meeting", "proposal", "negotiation"];

/** Gulf markets first; any other ISO 3166 code can be stored. Labels come from Intl.DisplayNames. */
export const COUNTRY_CODES = ["SA", "AE", "KW", "QA", "BH", "OM", "EG", "JO"] as const;

export const stageTone: Record<LeadStage, BadgeTone> = {
  new: "slate",
  contacted: "sky",
  interested: "indigo",
  meeting: "violet",
  proposal: "amber",
  negotiation: "orange",
  won: "emerald",
  lost: "rose",
};

export const stageDot: Record<LeadStage, string> = {
  new: "bg-slate-400",
  contacted: "bg-sky-500",
  interested: "bg-indigo-500",
  meeting: "bg-violet-500",
  proposal: "bg-amber-500",
  negotiation: "bg-orange-500",
  won: "bg-emerald-500",
  lost: "bg-rose-500",
};

export const clientStatusTone: Record<ClientStatus, BadgeTone> = {
  active: "emerald",
  paused: "amber",
  former: "slate",
};

export const followUpStatusTone: Record<FollowUpStatus, BadgeTone> = {
  pending: "slate",
  in_progress: "sky",
  completed: "emerald",
  cancelled: "rose",
};

export const priorityTone: Record<FollowUpPriority, BadgeTone> = {
  low: "slate",
  normal: "brand",
  high: "rose",
};

/** Escapes a user search term for a LIKE pattern (the value is sent as a parameter, never as SQL). */
export function likePattern(term: string) {
  const cleaned = term.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "").trim();
  return `%${cleaned}%`;
}

export function countryName(code: string | null | undefined, locale: string) {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
