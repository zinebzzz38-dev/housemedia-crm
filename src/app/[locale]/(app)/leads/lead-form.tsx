"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { ActionMessage, SubmitButton, useFieldError } from "@/components/form-controls";
import { buttonStyles, Field, inputStyles } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { COUNTRY_CODES, countryName, FOLLOW_UP_TYPES, LEAD_SERVICES, LEAD_SOURCES, LEAD_STAGES } from "@/lib/crm";
import type { ActionState } from "@/lib/forms";

export type LeadFormValues = {
  company_name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  country_code: string | null;
  city: string | null;
  website: string | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  snapchat_url: string | null;
  x_url: string | null;
  linkedin_url: string | null;
  source: string | null;
  services: string[];
  notes: string | null;
  owner_id: string;
  sourced_by?: string | null;
};

type Person = { id: string; label: string };

export function LeadForm({
  mode,
  action,
  initial,
  team,
  canAssign,
  currentUserId,
  cancelHref,
}: {
  mode: "create" | "edit";
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  initial?: LeadFormValues;
  team: Person[];
  /** Admins and strategists: may choose the owner and who sourced the lead. */
  canAssign: boolean;
  currentUserId: string;
  cancelHref: string;
}) {
  const t = useTranslations("Leads.form");
  const common = useTranslations("Common");
  const stages = useTranslations("Pipeline.stages");
  const sources = useTranslations("Leads.sources");
  const services = useTranslations("Leads.services");
  const types = useTranslations("FollowUps.types");
  const locale = useLocale();
  const [state, formAction] = useActionState(action, {} as ActionState);
  const fieldError = useFieldError(state);

  const input = (name: keyof LeadFormValues, label: string, opts: { type?: string; ltr?: boolean; required?: boolean; placeholder?: string } = {}) => {
    const error = fieldError(name);
    const value = initial?.[name];
    return (
      <Field label={label} htmlFor={name} error={error} required={opts.required}>
        <input
          id={name}
          name={name}
          type={opts.type ?? "text"}
          defaultValue={typeof value === "string" ? value : ""}
          required={opts.required}
          placeholder={opts.placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${name}-error` : undefined}
          dir={opts.ltr ? "ltr" : undefined}
          className={inputStyles}
        />
      </Field>
    );
  };

  return (
    <form action={formAction} className="space-y-6" noValidate>
      <ActionMessage state={state} />

      <fieldset className="rounded-xl border border-slate-200 bg-surface p-5">
        <legend className="px-1 text-sm font-semibold text-slate-900">{t("company")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("company_name", t("companyName"), { required: true })}
          {input("contact_name", t("contactName"))}
          {input("email", t("email"), { type: "email", ltr: true })}
          {input("phone", t("phone"), { type: "tel", ltr: true, placeholder: "+966 5x xxx xxxx" })}
          <Field label={t("country")} htmlFor="country_code">
            <select id="country_code" name="country_code" defaultValue={initial?.country_code ?? "SA"} className={inputStyles}>
              <option value="">{common("none")}</option>
              {COUNTRY_CODES.map((c) => <option key={c} value={c}>{countryName(c, locale)}</option>)}
            </select>
          </Field>
          {input("city", t("city"))}
        </div>
      </fieldset>

      <fieldset className="rounded-xl border border-slate-200 bg-surface p-5">
        <legend className="px-1 text-sm font-semibold text-slate-900">{t("online")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {input("website", t("website"), { ltr: true, placeholder: "example.com" })}
          {input("instagram_url", "Instagram", { ltr: true, placeholder: "instagram.com/…" })}
          {input("tiktok_url", "TikTok", { ltr: true, placeholder: "tiktok.com/@…" })}
          {input("snapchat_url", "Snapchat", { ltr: true, placeholder: "snapchat.com/add/…" })}
          {input("x_url", "X", { ltr: true, placeholder: "x.com/…" })}
          {input("linkedin_url", "LinkedIn", { ltr: true, placeholder: "linkedin.com/company/…" })}
        </div>
      </fieldset>

      <fieldset className="rounded-xl border border-slate-200 bg-surface p-5">
        <legend className="px-1 text-sm font-semibold text-slate-900">{t("sales")}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("source")} htmlFor="source">
            <select id="source" name="source" defaultValue={initial?.source ?? ""} className={inputStyles}>
              <option value="">{common("none")}</option>
              {LEAD_SOURCES.map((s) => <option key={s} value={s}>{sources(s)}</option>)}
            </select>
          </Field>

          {mode === "create" && (
            <Field label={t("stage")} htmlFor="stage">
              <select id="stage" name="stage" defaultValue="new" className={inputStyles}>
                {LEAD_STAGES.filter((s) => s !== "won" && s !== "lost").map((s) => <option key={s} value={s}>{stages(s)}</option>)}
              </select>
            </Field>
          )}

          {canAssign ? (
            <Field label={t("owner")} htmlFor="owner_id" hint={t("ownerHint")}>
              <select id="owner_id" name="owner_id" defaultValue={initial?.owner_id ?? currentUserId} className={inputStyles}>
                {team.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </Field>
          ) : (
            <Field label={t("owner")} htmlFor="owner_static" hint={mode === "create" ? t("ownerSelf") : t("ownerManagersOnly")}>
              <input id="owner_static" readOnly value={team.find((p) => p.id === (initial?.owner_id ?? currentUserId))?.label ?? ""} className={`${inputStyles} bg-slate-50`} />
            </Field>
          )}

          {mode === "create" && canAssign && (
            <Field label={t("sourcedBy")} htmlFor="sourced_by" hint={t("sourcedByHint")}>
              <select id="sourced_by" name="sourced_by" defaultValue={currentUserId} className={inputStyles}>
                {team.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </Field>
          )}

          <fieldset className="sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium text-slate-700">{t("services")}</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {LEAD_SERVICES.map((s) => (
                <label key={s} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 has-checked:border-brand-500 has-checked:bg-brand-50">
                  <input type="checkbox" name="services" value={s} defaultChecked={initial?.services.includes(s)} className="size-4 accent-brand-600" />
                  {services(s)}
                </label>
              ))}
            </div>
          </fieldset>

          <Field label={t("notes")} htmlFor="notes" className="sm:col-span-2">
            <textarea id="notes" name="notes" rows={4} maxLength={5000} defaultValue={initial?.notes ?? ""} className={inputStyles} />
          </Field>
        </div>
      </fieldset>

      {mode === "create" && (
        <fieldset className="rounded-xl border border-slate-200 bg-surface p-5">
          <legend className="px-1 text-sm font-semibold text-slate-900">{t("firstFollowUp")}</legend>
          <p className="mb-3 text-sm text-slate-500">{t("firstFollowUpHint")}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("followUpAt")} htmlFor="follow_up_at" error={fieldError("follow_up_at")}>
              <input id="follow_up_at" name="follow_up_at" type="datetime-local" className={inputStyles} />
            </Field>
            <Field label={t("followUpType")} htmlFor="follow_up_type">
              <select id="follow_up_type" name="follow_up_type" defaultValue="call" className={inputStyles}>
                {FOLLOW_UP_TYPES.map((ty) => <option key={ty} value={ty}>{types(ty)}</option>)}
              </select>
            </Field>
          </div>
        </fieldset>
      )}

      <div className="flex justify-end gap-2">
        <Link href={cancelHref} className={buttonStyles.secondary}>{common("cancel")}</Link>
        <SubmitButton pendingLabel={common("saving")}>{mode === "create" ? t("create") : t("save")}</SubmitButton>
      </div>
    </form>
  );
}
