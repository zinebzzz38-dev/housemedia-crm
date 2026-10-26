import type { LucideIcon } from "lucide-react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  badge,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  badge?: string;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-surface px-6 py-14 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
        <Icon aria-hidden className="size-6" />
      </span>
      <h2 className="mt-4 text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
      {badge && <ComingSoonBadge label={badge} className="mt-4" />}
    </div>
  );
}

export function ComingSoonBadge({
  label,
  className = "",
}: {
  label: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 ${className}`}
    >
      {label}
    </span>
  );
}

/** A button for an action that isn't available yet. Visible so the layout is final, but disabled. */
export function DisabledAction({
  icon: Icon,
  label,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      disabled
      title={hint}
      className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-medium text-on-brand opacity-50"
    >
      <Icon aria-hidden className="size-4" />
      {label}
    </button>
  );
}
