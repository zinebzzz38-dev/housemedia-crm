"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { ActionMessage, SubmitButton, useFieldError } from "@/components/form-controls";
import { Alert, Field, inputStyles } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import type { ActionState } from "@/lib/forms";
import { signIn } from "../actions";

export function LoginForm() {
  const t = useTranslations("Auth");
  const errors = useTranslations("Errors");
  const params = useSearchParams();
  const [state, action] = useActionState(signIn, {} as ActionState);
  const fieldError = useFieldError(state);
  const linkError = params.get("error") === "link";

  return (
    <form action={action} className="mt-6 space-y-4" noValidate>
      {linkError && !state.error && <Alert>{errors("invalidLink")}</Alert>}
      <ActionMessage state={state} />
      <input type="hidden" name="next" value={params.get("next") ?? ""} />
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
      <Field label={t("password")} htmlFor="password" error={fieldError("password")} required>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={Boolean(fieldError("password"))}
          aria-describedby={fieldError("password") ? "password-error" : undefined}
          className={inputStyles}
          dir="ltr"
        />
      </Field>
      <SubmitButton className="w-full" pendingLabel={t("signingIn")}>
        {t("signIn")}
      </SubmitButton>
      <p className="text-center text-sm">
        <Link href="/forgot-password" className="font-medium text-brand-700 hover:underline">{t("forgotLink")}</Link>
      </p>
    </form>
  );
}
