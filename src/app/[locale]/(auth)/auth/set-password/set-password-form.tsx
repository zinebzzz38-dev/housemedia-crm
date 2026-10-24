"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { ActionMessage, SubmitButton, useFieldError } from "@/components/form-controls";
import { Field, inputStyles } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import { setPassword } from "../../actions";

export function SetPasswordForm() {
  const t = useTranslations("Auth");
  const [state, action] = useActionState(setPassword, {} as ActionState);
  const fieldError = useFieldError(state);

  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <ActionMessage state={state} />
      <Field label={t("newPassword")} htmlFor="password" error={fieldError("password")} hint={t("passwordHint")} required>
        <input id="password" name="password" type="password" autoComplete="new-password" required minLength={10}
          aria-invalid={Boolean(fieldError("password"))} className={inputStyles} dir="ltr" />
      </Field>
      <Field label={t("confirmPassword")} htmlFor="confirm" error={fieldError("confirm")} required>
        <input id="confirm" name="confirm" type="password" autoComplete="new-password" required
          aria-invalid={Boolean(fieldError("confirm"))} className={inputStyles} dir="ltr" />
      </Field>
      <SubmitButton className="w-full">{t("savePassword")}</SubmitButton>
    </form>
  );
}
