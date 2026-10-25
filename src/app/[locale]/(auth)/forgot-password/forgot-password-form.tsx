"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { ActionMessage, SubmitButton, useFieldError } from "@/components/form-controls";
import { Field, inputStyles } from "@/components/ui";
import type { ActionState } from "@/lib/forms";
import { requestPasswordReset } from "../actions";

export function ForgotPasswordForm() {
  const t = useTranslations("Auth");
  const [state, action] = useActionState(requestPasswordReset, {} as ActionState);
  const fieldError = useFieldError(state);

  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      <div role="status" aria-live="polite">
        <ActionMessage state={state} />
      </div>
      <Field label={t("email")} htmlFor="email" error={fieldError("email")} required>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          aria-invalid={Boolean(fieldError("email"))}
          aria-describedby={fieldError("email") ? "email-error" : undefined}
          className={inputStyles}
          dir="ltr"
        />
      </Field>
      <SubmitButton className="w-full" pendingLabel={t("sendingLink")}>
        {t("sendResetLink")}
      </SubmitButton>
    </form>
  );
}
