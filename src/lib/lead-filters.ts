import { COUNTRY_CODES, LEAD_SERVICES, LEAD_SOURCES, LEAD_STAGES, type LeadService, type LeadSource, type LeadStage } from "./crm";
import { oneOf, UUID_PATTERN } from "./forms";

export const LEAD_SORTS = ["created", "updated", "name", "follow_up", "stage"] as const;
export const FOLLOW_UP_FILTERS = ["overdue", "today", "upcoming", "none"] as const;
export const PAGE_SIZE = 20;

export type LeadFilters = {
  q: string;
  stage: LeadStage | null;
  owner: string | null;
  source: LeadSource | null;
  country: string | null;
  city: string;
  service: LeadService | null;
  followUp: (typeof FOLLOW_UP_FILTERS)[number] | null;
  archived: boolean;
  sort: (typeof LEAD_SORTS)[number];
  page: number;
};

type Params = Record<string, string | string[] | undefined>;

function first(params: Params, key: string) {
  const value = params[key];
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/** Parses untrusted URL search params into known values; anything unknown is ignored. */
export function parseLeadFilters(params: Params): LeadFilters {
  const owner = first(params, "owner");
  const country = first(params, "country").toUpperCase();
  const page = Number.parseInt(first(params, "page"), 10);
  return {
    q: first(params, "q").slice(0, 100),
    stage: oneOf(first(params, "stage"), LEAD_STAGES),
    owner: UUID_PATTERN.test(owner) ? owner : null,
    source: oneOf(first(params, "source"), LEAD_SOURCES),
    country: /^[A-Z]{2}$/.test(country) ? country : null,
    city: first(params, "city").slice(0, 100),
    service: oneOf(first(params, "service"), LEAD_SERVICES),
    followUp: oneOf(first(params, "followUp"), FOLLOW_UP_FILTERS),
    archived: first(params, "archived") === "1",
    sort: oneOf(first(params, "sort"), LEAD_SORTS) ?? "created",
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 10_000) : 1,
  };
}

export const KNOWN_COUNTRIES: readonly string[] = COUNTRY_CODES;
