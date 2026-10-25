"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { ActionMessage, SubmitButton, useFieldError } from "@/components/form-controls";
import { Field, inputStyles } from "@/components/ui";
import { CLIENT_STATUSES, COUNTRY_CODES, countryName } from "@/lib/crm";
import type { ActionState } from "@/lib/forms";

export type ClientFormValues = {
  id?: string;
  name: string;
  city: string | null;
  country_code: string | null;
  website: string | null;
  status?: string;
};

/** Public client fields (no contact data: that lives in the manager-only private block). */
export function ClientForm({
  action,
  initial,
  submitLabel,
  showStatus = false,
  disabled = false,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  initial?: ClientFormValues;
  submitLabel: string;
  showStatus?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("Clients");
  const common = useTranslations("Common");
  const locale = useLocale();
  const [state, formAction] = useActionState(action, {} as ActionState);
  const fieldError = useFieldError(state);

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <ActionMessage state={state} />
      {initial?.id && <input type="hidden" name="client_id" value={initial.id} />}
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
        <Field label={t("fields.name")} htmlFor="name" error={fieldError("name")} required className="sm:col-span-2">
          <input id="name" name="name" defaultValue={initial?.name ?? ""} maxLength={200} required
            aria-invalid={Boolean(fieldError("name"))} className={inputStyles} />
        </Field>
        <Field label={t("fields.city")} htmlFor="city">
          <input id="city" name="city" defaultValue={initial?.city ?? ""} maxLength={100} className={inputStyles} />
        </Field>
        <Field label={t("fields.country")} htmlFor="country_code">
          <select id="country_code" name="country_code" defaultValue={initial?.country_code ?? "SA"} className={inputStyles}>
            <option value="">{common("none")}</option>
            {COUNTRY_CODES.map((c) => <option key={c} value={c}>{countryName(c, locale)}</option>)}
          </select>
        </Field>
        <Field label={t("fields.website")} htmlFor="website" error={fieldError("website")}>
          <input id="website" name="website" defaultValue={initial?.website ?? ""} maxLength={500} dir="ltr"
            placeholder="example.com" aria-invalid={Boolean(fieldError("website"))} className={inputStyles} />
        </Field>
        {showStatus && (
          <Field label={t("fields.status")} htmlFor="status">
            <select id="status" name="status" defaultValue={initial?.status ?? "active"} className={inputStyles}>
              {CLIENT_STATUSES.map((s) => <option key={s} value={s}>{t(`statuses.${s}`)}</option>)}
            </select>
          </Field>
        )}
      </fieldset>
      {!disabled && (
        <div className="flex justify-end">
          <SubmitButton pendingLabel={common("saving")}>{submitLabel}</SubmitButton>
        </div>
      )}
    </form>
  );
}
