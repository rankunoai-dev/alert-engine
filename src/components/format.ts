/** Display helpers shared by server and client components. */
export function formatDateTime(iso: string | Date | null | undefined, timeZone?: string): string {
  if (!iso) return "—";
  const date = typeof iso === "string" ? new Date(iso) : iso;
  try {
    return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function formatDuration(startIso: string, endIso: string | null): string {
  if (!endIso) return "—";
  const s = Math.max(0, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export const CRON_PRESETS = [
  { value: "0 9 * * *", label: "Daily at 09:00" },
  { value: "0 9 * * 1-5", label: "Weekdays at 09:00" },
  { value: "0 9 * * 1", label: "Weekly, Monday 09:00" },
  { value: "0 9 1 * *", label: "Monthly, 1st at 09:00" },
  { value: "0 */6 * * *", label: "Every 6 hours" },
];

export function describeCron(expr: string): string {
  return CRON_PRESETS.find((p) => p.value === expr)?.label ?? expr;
}
