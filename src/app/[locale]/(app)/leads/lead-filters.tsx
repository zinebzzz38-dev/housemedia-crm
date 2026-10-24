"use client";

import { Search, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { inputStyles } from "@/components/ui";
import { usePathname, useRouter } from "@/i18n/navigation";
import { COUNTRY_CODES, countryName, LEAD_SERVICES, LEAD_SOURCES, LEAD_STAGES } from "@/lib/crm";
import { FOLLOW_UP_FILTERS, LEAD_SORTS } from "@/lib/lead-filters";

type Option = { id: string; label: string };

const selectStyles = `${inputStyles} py-1.5`;

// Filter state lives in the URL, so it survives refresh, back/forward and pagination. Every change runs
// a new database query on the server (RLS applies), never a filter over data already in the browser.
export function LeadFilters({ owners }: { owners: Option[] }) {
  const t = useTranslations("Leads.filters");
  const stages = useTranslations("Pipeline.stages");
  const sources = useTranslations("Leads.sources");
  const services = useTranslations("Leads.services");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [city, setCity] = useState(params.get("city") ?? "");
  const lastPushed = useRef({ q: params.get("q") ?? "", city: params.get("city") ?? "" });

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    next.delete("page"); // any filter change starts from the first page
    const search = next.toString();
    startTransition(() => router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false }));
  }

  // Debounce free-text inputs.
  useEffect(() => {
    if (query === lastPushed.current.q && city === lastPushed.current.city) return;
    const timer = setTimeout(() => {
      lastPushed.current = { q: query, city };
      update({ q: query.trim() || null, city: city.trim() || null });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, city]);

  const active: { key: string; label: string }[] = [];
  const stage = params.get("stage");
  if (params.get("q")) active.push({ key: "q", label: `“${params.get("q")}”` });
  if (stage && (LEAD_STAGES as readonly string[]).includes(stage)) active.push({ key: "stage", label: stages(stage as never) });
  const owner = owners.find((o) => o.id === params.get("owner"));
  if (owner) active.push({ key: "owner", label: owner.label });
  const source = params.get("source");
  if (source && (LEAD_SOURCES as readonly string[]).includes(source)) active.push({ key: "source", label: sources(source as never) });
  if (params.get("country")) active.push({ key: "country", label: countryName(params.get("country"), locale) ?? "" });
  if (params.get("city")) active.push({ key: "city", label: params.get("city")! });
  const service = params.get("service");
  if (service && (LEAD_SERVICES as readonly string[]).includes(service)) active.push({ key: "service", label: services(service as never) });
  const followUp = params.get("followUp");
  if (followUp && (FOLLOW_UP_FILTERS as readonly string[]).includes(followUp)) active.push({ key: "followUp", label: t(`followUp.${followUp}` as never) });
  if (params.get("archived") === "1") active.push({ key: "archived", label: t("archivedOnly") });

  function clearAll() {
    setQuery("");
    setCity("");
    lastPushed.current = { q: "", city: "" };
    const sort = params.get("sort");
    startTransition(() => router.replace(sort ? `${pathname}?sort=${sort}` : pathname, { scroll: false }));
  }

  return (
    <div className="mb-4 space-y-3" aria-busy={isPending}>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("searchPlaceholder")}
          aria-label={t("searchPlaceholder")}
          maxLength={100}
          className={`${inputStyles} ps-9`}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <select aria-label={t("stage")} value={params.get("stage") ?? ""} onChange={(e) => update({ stage: e.target.value || null })} className={selectStyles}>
          <option value="">{t("allStages")}</option>
          {LEAD_STAGES.map((s) => <option key={s} value={s}>{stages(s)}</option>)}
        </select>
        <select aria-label={t("owner")} value={params.get("owner") ?? ""} onChange={(e) => update({ owner: e.target.value || null })} className={selectStyles}>
          <option value="">{t("allOwners")}</option>
          {owners.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        <select aria-label={t("source")} value={params.get("source") ?? ""} onChange={(e) => update({ source: e.target.value || null })} className={selectStyles}>
          <option value="">{t("allSources")}</option>
          {LEAD_SOURCES.map((s) => <option key={s} value={s}>{sources(s)}</option>)}
        </select>
        <select aria-label={t("service")} value={params.get("service") ?? ""} onChange={(e) => update({ service: e.target.value || null })} className={selectStyles}>
          <option value="">{t("allServices")}</option>
          {LEAD_SERVICES.map((s) => <option key={s} value={s}>{services(s)}</option>)}
        </select>
        <select aria-label={t("country")} value={params.get("country") ?? ""} onChange={(e) => update({ country: e.target.value || null })} className={selectStyles}>
          <option value="">{t("allCountries")}</option>
          {COUNTRY_CODES.map((c) => <option key={c} value={c}>{countryName(c, locale)}</option>)}
        </select>
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder={t("city")}
          aria-label={t("city")}
          maxLength={100}
          className={selectStyles}
        />
        <select aria-label={t("followUpLabel")} value={params.get("followUp") ?? ""} onChange={(e) => update({ followUp: e.target.value || null })} className={selectStyles}>
          <option value="">{t("anyFollowUp")}</option>
          {FOLLOW_UP_FILTERS.map((f) => <option key={f} value={f}>{t(`followUp.${f}`)}</option>)}
        </select>
        <select aria-label={t("status")} value={params.get("archived") === "1" ? "1" : ""} onChange={(e) => update({ archived: e.target.value || null })} className={selectStyles}>
          <option value="">{t("activeOnly")}</option>
          <option value="1">{t("archivedOnly")}</option>
        </select>
        <select aria-label={t("sort")} value={params.get("sort") ?? "created"} onChange={(e) => update({ sort: e.target.value === "created" ? null : e.target.value })} className={selectStyles}>
          {LEAD_SORTS.map((s) => <option key={s} value={s}>{t(`sorts.${s}`)}</option>)}
        </select>
      </div>

      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">{t("active")}</span>
          {active.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                if (f.key === "q") setQuery("");
                if (f.key === "city") setCity("");
                lastPushed.current = { q: f.key === "q" ? "" : query, city: f.key === "city" ? "" : city };
                update({ [f.key]: null });
              }}
              className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
              aria-label={t("removeFilter", { filter: f.label })}
            >
              {f.label}
              <X aria-hidden className="size-3" />
            </button>
          ))}
          <button type="button" onClick={clearAll} className="text-xs font-medium text-slate-600 underline-offset-2 hover:underline">
            {t("clearAll")}
          </button>
        </div>
      )}
    </div>
  );
}
