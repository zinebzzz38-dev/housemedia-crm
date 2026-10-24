// The team works in Saudi Arabia and the Gulf. Dates are stored as timestamptz (UTC) and shown in this zone;
// "today" and "overdue" are computed in it too. next-intl formats with it (src/i18n/request.ts).
export const APP_TIME_ZONE = "Asia/Riyadh";

function offsetMinutes(timeZone: string, at: Date) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const match = part?.match(/GMT([+-])(\d{2}):?(\d{2})?/);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -minutes : minutes;
}

/** "2026-10-20T14:30" (a datetime-local value in APP_TIME_ZONE) -> ISO string in UTC, or null if invalid. */
export function localInputToIso(value: string | null | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const asUtc = new Date(`${value}:00Z`);
  if (Number.isNaN(asUtc.getTime())) return null;
  return new Date(asUtc.getTime() - offsetMinutes(APP_TIME_ZONE, asUtc) * 60_000).toISOString();
}

/** ISO timestamp -> datetime-local value in APP_TIME_ZONE (for editing). */
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  const shifted = new Date(date.getTime() + offsetMinutes(APP_TIME_ZONE, date) * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** Start and end (exclusive) of the current day in APP_TIME_ZONE, as ISO strings. */
export function todayRange(now: Date) {
  const local = isoToLocalInput(now.toISOString()).slice(0, 10);
  const start = localInputToIso(`${local}T00:00`)!;
  const end = new Date(new Date(start).getTime() + 24 * 60 * 60 * 1000).toISOString();
  return { start, end };
}
