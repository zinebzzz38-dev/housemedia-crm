import { AlertTriangle, CalendarClock } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { todayRange } from "@/lib/time";

/** A due date with an overdue / today indicator (computed in the team's time zone). */
export async function DueLabel({ iso, now, done = false }: { iso: string | null; now: Date; done?: boolean }) {
  const [format, t] = await Promise.all([getFormatter(), getTranslations("FollowUps")]);
  if (!iso) return <span className="text-slate-500">—</span>;

  const due = new Date(iso);
  const { start, end } = todayRange(now);
  const overdue = !done && due < now;
  const today = !overdue && due >= new Date(start) && due < new Date(end);
  const label = format.dateTime(due, { dateStyle: "medium", timeStyle: "short" });

  if (overdue) {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-rose-700">
        <AlertTriangle aria-hidden className="size-3.5" />
        <span>{label}</span>
        <span className="sr-only">({t("overdue")})</span>
      </span>
    );
  }
  if (today && !done) {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-amber-700">
        <CalendarClock aria-hidden className="size-3.5" />
        <span>{label}</span>
        <span className="sr-only">({t("dueToday")})</span>
      </span>
    );
  }
  return <span className="text-slate-600">{label}</span>;
}
