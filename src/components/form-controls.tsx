"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/lib/forms";
import { Alert, buttonStyles } from "./ui";

/** A submit button that shows a spinner and disables itself while its form is submitting. */
export function SubmitButton({
  children,
  variant = "primary",
  className = "",
  pendingLabel,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof buttonStyles;
  pendingLabel?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      {...props}
      disabled={pending || props.disabled}
      aria-busy={pending}
      className={`${buttonStyles[variant]} ${className}`}
    >
      {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}

/** The error or success message of a Server Action result. */
export function ActionMessage({ state }: { state: ActionState }) {
  const errors = useTranslations("Errors");
  const feedback = useTranslations("Feedback");
  if (state.error) return <Alert>{errors(state.error as never)}</Alert>;
  if (state.ok && state.message) return <Alert tone="success">{feedback(state.message as never)}</Alert>;
  return null;
}

/** Field error text from a Server Action result. */
export function useFieldError(state: ActionState) {
  const errors = useTranslations("Errors");
  return (name: string) => {
    const key = state.fieldErrors?.[name];
    return key ? errors(key as never) : undefined;
  };
}

/**
 * A button that asks for confirmation in a modal dialog before submitting its form.
 * Keyboard accessible: the dialog traps focus (native <dialog>), Escape cancels.
 */
export function ConfirmSubmit({
  label,
  title,
  description,
  confirmLabel,
  variant = "danger",
  className = "",
  formAction,
  children,
}: {
  label: React.ReactNode;
  title: string;
  description?: string;
  confirmLabel: string;
  variant?: keyof typeof buttonStyles;
  className?: string;
  formAction?: (formData: FormData) => void;
  /** Extra fields shown in the dialog (e.g. a reason), submitted with the form. */
  children?: React.ReactNode;
}) {
  const t = useTranslations("Common");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { pending } = useFormStatus();

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} disabled={pending} className={`${buttonStyles[variant]} ${className}`}>
        {pending && <Loader2 aria-hidden className="size-4 animate-spin" />}
        {label}
      </button>
      <dialog
        ref={dialogRef}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/40"
      >
        <div className="p-5">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {description && <p className="mt-1.5 text-sm text-slate-600">{description}</p>}
          {children && <div className="mt-4">{children}</div>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button type="button" onClick={() => dialogRef.current?.close()} className={buttonStyles.secondary}>
            {t("cancel")}
          </button>
          {/* Closing first is fine: the button stays in the form, so the click still submits it. */}
          <button type="submit" formAction={formAction} onClick={() => dialogRef.current?.close()} className={buttonStyles[variant === "danger" ? "danger" : "primary"]}>
            {confirmLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}
