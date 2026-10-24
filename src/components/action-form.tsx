"use client";

import { useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/lib/forms";
import { ActionMessage } from "./form-controls";

/**
 * A form bound to a Server Action that returns ActionState. Shows the action's error or success message.
 * Nothing is updated optimistically: the page re-renders from the database after a successful action, so a
 * change the database rejected is never shown as done.
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
  messageClassName = "mt-2",
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  messageClassName?: string;
}) {
  const [state, formAction] = useActionState(action, {} as ActionState);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);

  // Small forms have no per-field slots: show the first field error as the message.
  const firstFieldError = state.fieldErrors ? Object.values(state.fieldErrors)[0] : undefined;
  const shown: ActionState = state.error || !firstFieldError ? state : { error: firstFieldError };

  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {(shown.error || (shown.ok && shown.message)) && (
        <div className={messageClassName}>
          <ActionMessage state={shown} />
        </div>
      )}
    </form>
  );
}
